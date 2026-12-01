import "server-only"

import { createHash } from "node:crypto"
import { existsSync, promises as fs } from "node:fs"
import path from "node:path"

import { MEDIA_DIR, resolveInside, safeName } from "../media"
import type { MediaRef } from "../plan"

/** Chemin absolu local d'un média (téléchargé dans studio-media/<film>/ si c'est une URL). */
export async function localPathOf(projectId: string, ref: MediaRef): Promise<string> {
  if (ref.file) return resolveInside(MEDIA_DIR, safeName(projectId), ref.file)
  if (!ref.url) throw new Error("Média manquant")
  const ext = (path.extname(new URL(ref.url).pathname).slice(1).toLowerCase().match(/^[a-z0-9]{2,5}$/)?.[0]) ?? "bin"
  const name = `entree-${createHash("sha1").update(ref.url).digest("hex").slice(0, 16)}.${ext}`
  const full = resolveInside(MEDIA_DIR, safeName(projectId), name)
  if (existsSync(full)) return full
  const response = await fetch(ref.url)
  if (!response.ok) throw new Error(`Téléchargement impossible (${response.status}) : ${ref.url.slice(0, 80)}`)
  await fs.mkdir(path.dirname(full), { recursive: true })
  await fs.writeFile(full, Buffer.from(await response.arrayBuffer()))
  return full
}

export async function base64Of(projectId: string, ref: MediaRef): Promise<string> {
  return (await fs.readFile(await localPathOf(projectId, ref))).toString("base64")
}
