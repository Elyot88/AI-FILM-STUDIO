import "server-only"

import { promises as fs } from "node:fs"
import path from "node:path"

import { replaceFile } from "./fs-retry"
import { BriefSchema, ScriptSchema, type FilmProject, type FilmStatus } from "./schema"
import { DATA_DIR } from "./store"

/**
 * Sauvegardes des films : instantanés JSON complets du projet, rangés dans
 * `studio-data/sauvegardes/<id du film>/`. Ils survivent à la suppression du film
 * et se téléchargent pour être réimportés sur un autre PC.
 * Les médias (images, vidéos) restent dans `studio-media` et ne sont pas copiés.
 */

export const BACKUP_FORMAT = "ai-film-studio/sauvegarde"
const ROOT = path.join(DATA_DIR, "sauvegardes")
const ID = /^[a-z0-9-]{6,64}$/
const FILE = /^[0-9]{8}-[0-9]{6}-[0-9]{3}-[a-z-]{3,40}\.json$/
/** Sauvegardes automatiques conservées par film (les manuelles ne sont jamais effacées). */
const KEEP_AUTO = 40

export const BACKUP_REASONS = {
  manuelle: "Sauvegarde manuelle",
  creation: "Création du film",
  "scenario-ecrit": "Scénario écrit par Claude",
  "scenario-valide": "Scénario validé",
  "mise-en-place": "Mise en place 3D écrite",
  "budget-valide": "Budget validé",
  "avant-restauration": "Avant une restauration",
  import: "Import d’une sauvegarde",
} as const
export type BackupReason = keyof typeof BACKUP_REASONS

export type BackupFile = {
  format: typeof BACKUP_FORMAT
  version: 1
  savedAt: string
  reason: BackupReason
  label: string
  project: FilmProject
}

export type BackupInfo = {
  file: string
  savedAt: string
  reason: BackupReason
  reasonLabel: string
  label: string
  title: string
  status: FilmStatus
  shots: number
  validations: string[]
  bytes: number
}

function dirOf(projectId: string) {
  if (!ID.test(projectId)) throw new Error("Identifiant de film invalide")
  return path.join(ROOT, projectId)
}

function stamp(date: Date) {
  const p = (n: number, w = 2) => String(n).padStart(w, "0")
  return `${date.getFullYear()}${p(date.getMonth() + 1)}${p(date.getDate())}-${p(date.getHours())}${p(date.getMinutes())}${p(date.getSeconds())}-${p(date.getMilliseconds(), 3)}`
}

function shotsOf(project: FilmProject) {
  return project.script?.sequences.reduce((n, q) => n + q.shots.length, 0) ?? 0
}

export async function saveBackup(project: FilmProject, reason: BackupReason, label = ""): Promise<BackupInfo> {
  const dir = dirOf(project.id)
  await fs.mkdir(dir, { recursive: true })
  const now = new Date()
  const file = `${stamp(now)}-${reason}.json`
  const content: BackupFile = {
    format: BACKUP_FORMAT,
    version: 1,
    savedAt: now.toISOString(),
    reason,
    label: label.trim().slice(0, 120),
    project,
  }
  const text = JSON.stringify(content, null, 2)
  const target = path.join(dir, file)
  await fs.writeFile(`${target}.tmp`, text, "utf8")
  await replaceFile(`${target}.tmp`, target)
  if (reason !== "manuelle") await prune(project.id)
  return infoOf(file, content, Buffer.byteLength(text))
}

/** Sauvegarde automatique : n'interrompt jamais l'action en cours si l'écriture échoue. */
export async function autoBackup(project: FilmProject | null | undefined, reason: BackupReason): Promise<void> {
  if (!project) return
  try {
    await saveBackup(project, reason)
  } catch (caught) {
    console.error("Sauvegarde automatique impossible :", caught)
  }
}

async function prune(projectId: string) {
  const all = await listBackups(projectId)
  const auto = all.filter((b) => b.reason !== "manuelle")
  for (const old of auto.slice(KEEP_AUTO)) await fs.rm(path.join(dirOf(projectId), old.file), { force: true })
}

function infoOf(file: string, content: BackupFile, bytes: number): BackupInfo {
  const p = content.project
  return {
    file,
    savedAt: content.savedAt,
    reason: content.reason,
    reasonLabel: BACKUP_REASONS[content.reason] ?? content.reason,
    label: content.label ?? "",
    title: p.brief?.title ?? "Sans titre",
    status: p.status,
    shots: shotsOf(p),
    validations: (p.validations ?? []).map((v) => v.kind),
    bytes,
  }
}

/** Sauvegardes d'un film, de la plus récente à la plus ancienne. */
export async function listBackups(projectId: string): Promise<BackupInfo[]> {
  const dir = dirOf(projectId)
  let names: string[] = []
  try {
    names = (await fs.readdir(dir)).filter((n) => FILE.test(n))
  } catch (caught) {
    if ((caught as NodeJS.ErrnoException).code === "ENOENT") return []
    throw caught
  }
  const infos = await Promise.all(
    names.map(async (name) => {
      try {
        const text = await fs.readFile(path.join(dir, name), "utf8")
        return infoOf(name, parseBackup(text), Buffer.byteLength(text))
      } catch {
        return null
      }
    })
  )
  return infos.filter((i): i is BackupInfo => i !== null).sort((a, b) => b.file.localeCompare(a.file))
}

export async function readBackupText(projectId: string, file: string): Promise<string> {
  if (!FILE.test(file)) throw new Error("Nom de sauvegarde invalide")
  return fs.readFile(path.join(dirOf(projectId), file), "utf8")
}

export async function readBackup(projectId: string, file: string): Promise<BackupFile> {
  return parseBackup(await readBackupText(projectId, file))
}

export async function removeBackup(projectId: string, file: string): Promise<void> {
  if (!FILE.test(file)) throw new Error("Nom de sauvegarde invalide")
  await fs.rm(path.join(dirOf(projectId), file), { force: true })
}

/** Lit et vérifie un fichier de sauvegarde (fiche et scénario conformes). */
export function parseBackup(text: string): BackupFile {
  let data: unknown
  try {
    data = JSON.parse(text)
  } catch {
    throw new Error("Ce fichier n’est pas une sauvegarde lisible (JSON invalide).")
  }
  const b = data as Partial<BackupFile>
  if (!b || b.format !== BACKUP_FORMAT || !b.project || typeof b.project !== "object")
    throw new Error("Ce fichier n’est pas une sauvegarde AI FILM STUDIO.")
  const brief = BriefSchema.safeParse(b.project.brief)
  if (!brief.success) throw new Error("Sauvegarde abîmée : la fiche du film est illisible.")
  if (b.project.script) {
    const script = ScriptSchema.safeParse(b.project.script)
    if (!script.success) throw new Error("Sauvegarde abîmée : le scénario est illisible.")
  }
  return {
    format: BACKUP_FORMAT,
    version: 1,
    savedAt: typeof b.savedAt === "string" ? b.savedAt : new Date().toISOString(),
    reason: (b.reason && b.reason in BACKUP_REASONS ? b.reason : "manuelle") as BackupReason,
    label: typeof b.label === "string" ? b.label : "",
    project: b.project as FilmProject,
  }
}

/** Étape de travail correspondant aux validations conservées. */
function statusFor(project: FilmProject, keepBudget: boolean): FilmStatus {
  if (keepBudget && project.validations.some((v) => v.kind === "budget")) return "budget_valide"
  if (project.validations.some((v) => v.kind === "scenario")) return "scenario_valide"
  return project.script ? "scenario" : "brouillon"
}

/**
 * Contenu créatif d'une sauvegarde (fiche, scénario, mise en place, choix de moteurs).
 * L'argent engagé, les rendus et le journal ne sont jamais repris : la validation du
 * budget est donc toujours à refaire après une restauration.
 */
export function creativeState(saved: FilmProject) {
  const validations = (saved.validations ?? []).filter((v) => v.kind === "scenario" || v.kind === "refus-scenario")
  const base = { ...saved, validations }
  return {
    brief: saved.brief,
    script: saved.script ?? null,
    scriptHistory: saved.scriptHistory ?? [],
    validations,
    videoModels: saved.videoModels ?? {},
    renderMode: saved.renderMode,
    engines: saved.engines,
    skips: saved.skips,
    voiceCast: saved.voiceCast,
    voiceLines: saved.voiceLines,
    status: statusFor(base, false),
  }
}
