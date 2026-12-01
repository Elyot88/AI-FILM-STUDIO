import "server-only"

import { randomUUID } from "node:crypto"
import { promises as fs } from "node:fs"
import path from "node:path"

import { MEDIA_DIR, safeName } from "./media"
import { allShots, type AssetKind, type FilmProject, type Job } from "./schema"
import { logEntry, mutateProject } from "./store"

/**
 * Images chargées par l'utilisateur à la place d'une génération : référence d'un
 * personnage ou d'un décor, image de début ou de fin d'un plan. Elles deviennent une
 * tâche « terminée » sans moteur ni coût ; la production s'en sert comme d'une image générée.
 */

export const IMPORT_KINDS = ["character", "set", "keyframe", "endframe"] as const
export type ImportKind = (typeof IMPORT_KINDS)[number]
export const MAX_IMPORT_BYTES = 30 * 1024 * 1024

const KEY = /^(character|set|keyframe|endframe):([A-Za-z0-9_-]{1,64})$/

export function parseImportKey(key: string): { kind: ImportKind; id: string } {
  const m = key.match(KEY)
  if (!m) throw new Error("Élément inconnu.")
  return { kind: m[1] as ImportKind, id: m[2]! }
}

/** Type réel du fichier, d'après ses premiers octets (l'extension ne suffit pas). */
export function imageType(bytes: Uint8Array): "png" | "jpg" | "webp" | null {
  if (bytes.length > 8 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) return "png"
  if (bytes.length > 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return "jpg"
  if (bytes.length > 12 && String.fromCharCode(...bytes.slice(0, 4)) === "RIFF" && String.fromCharCode(...bytes.slice(8, 12)) === "WEBP") return "webp"
  return null
}

function targetExists(p: FilmProject, kind: ImportKind, id: string): boolean {
  const script = p.script
  if (!script) return false
  if (kind === "character") return script.characters.some((c) => c.id === id)
  if (kind === "set") return script.sets.some((s) => s.id === id)
  return allShots(script).some((s) => s.id === id)
}

function label(p: FilmProject, kind: ImportKind, id: string): string {
  const script = p.script!
  if (kind === "character") return `personnage ${script.characters.find((c) => c.id === id)?.name ?? id}`
  if (kind === "set") return `décor ${script.sets.find((s) => s.id === id)?.name ?? id}`
  const shot = allShots(script).find((s) => s.id === id)
  return `${kind === "keyframe" ? "image de début" : "image de fin"} du plan ${shot?.index ?? id}`
}

const ACTIVE: Job["status"][] = ["submitting", "queued", "in_progress"]

export async function importImage(projectId: string, key: string, bytes: Uint8Array, originalName: string): Promise<{ replacedVideo: boolean }> {
  const { kind, id } = parseImportKey(key)
  if (bytes.length > MAX_IMPORT_BYTES) throw new Error("Image trop lourde (30 Mo maximum).")
  const ext = imageType(bytes)
  if (!ext) throw new Error("Format non reconnu : utilise une image PNG, JPEG ou WebP.")

  const dir = path.join(MEDIA_DIR, safeName(projectId))
  await fs.mkdir(dir, { recursive: true })
  // Nom unique : un nouveau fichier n'hérite jamais d'une ancienne URL envoyée aux moteurs.
  const name = safeName(`import-${kind}-${id}-${Date.now().toString(36)}`) + `.${ext}`
  await fs.writeFile(path.join(dir, name), bytes)

  try {
    return await mutateProject(projectId, (p) => {
      if (!targetExists(p, kind, id)) throw new Error("Cet élément n’existe pas dans le scénario actuel.")
      const busy = p.jobs.find((j) => j.key === key && j.variant === 0 && !j.dismissed && ACTIVE.includes(j.status))
      if (busy) throw new Error("Une génération est en cours pour cet élément : attends qu’elle se termine.")
      // L'image précédente (générée ou chargée) est mise de côté, jamais effacée ; une image
      // générée remplacée revient si l'on retire l'image chargée.
      const previous = p.jobs.filter((j) => j.key === key && j.variant === 0 && !j.dismissed)
      const replaced = [...previous].reverse().find((j) => j.status === "completed" && !j.imported) ?? previous.find((j) => j.imported)?.imported?.replaced
      for (const j of previous) j.dismissed = true
      const now = new Date().toISOString()
      p.jobs.push({
        id: randomUUID(),
        key,
        kind: kind as AssetKind,
        targetId: id,
        attempt: p.jobs.filter((j) => j.key === key).length + 1,
        variant: 0,
        model: "import",
        path: "",
        body: {},
        idempotencyKey: randomUUID(),
        status: "completed",
        estimatedUsd: 0,
        localFile: name,
        imported: { name: originalName.slice(0, 120), replaced: typeof replaced === "string" ? replaced : replaced?.id },
        createdAt: now,
        updatedAt: now,
      })
      const videoDone = (kind === "keyframe" || kind === "endframe") && p.jobs.some((j) => j.key === `video:${id}` && !j.dismissed && j.status === "completed")
      logEntry(p, "info", `Image chargée pour le ${label(p, kind, id)} (${originalName.slice(0, 60)}).${videoDone ? " La vidéo déjà faite pour ce plan n’est pas refaite : demande une variante si besoin." : ""}`)
      return { replacedVideo: videoDone }
    })
  } catch (caught) {
    await fs.rm(path.join(dir, name), { force: true })
    throw caught
  }
}

/** Retire l'image chargée : l'élément sera de nouveau généré (ou l'ancienne image reprise). */
export async function removeImport(projectId: string, key: string): Promise<void> {
  const { kind, id } = parseImportKey(key)
  await mutateProject(projectId, (p) => {
    const current = p.jobs.filter((j) => j.key === key && j.variant === 0 && !j.dismissed)
    const imported = current.filter((j) => j.imported)
    if (!imported.length) throw new Error("Aucune image chargée pour cet élément.")
    for (const j of imported) j.dismissed = true
    // Une image générée qu'elle avait remplacée est reprise (rien n'est refait ni refacturé).
    const back = imported.map((j) => j.imported?.replaced).find(Boolean)
    const previous = back ? p.jobs.find((j) => j.id === back && j.status === "completed") : undefined
    if (previous) previous.dismissed = false
    logEntry(p, "info", `Image chargée retirée pour le ${label(p, kind, id)} : ${previous ? "l’image générée avant est reprise" : "elle sera générée"}.`)
  })
}
