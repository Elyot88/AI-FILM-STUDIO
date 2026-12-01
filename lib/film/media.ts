import "server-only"

import { createWriteStream, promises as fs } from "node:fs"
import path from "node:path"
import { Readable } from "node:stream"
import { pipeline } from "node:stream/promises"
import type { ReadableStream as WebReadableStream } from "node:stream/web"

import { replaceFile } from "./fs-retry"
import type { Job } from "./schema"

export const MEDIA_DIR = path.join(process.cwd(), "studio-media")
export const EXPORT_DIR = path.join(process.cwd(), "exports")

const SAFE = /^[A-Za-z0-9._-]+$/

export function safeName(value: string): string {
  return value.replace(/[^A-Za-z0-9._-]+/g, "-").slice(0, 80)
}

function extFor(url: string, contentType: string | null, kind: Job["kind"]): string {
  const type = contentType?.split(";")[0]?.trim()
  const byType: Record<string, string> = {
    "image/png": "png",
    "image/jpeg": "jpg",
    "image/webp": "webp",
    "video/mp4": "mp4",
    "video/webm": "webm",
    "video/quicktime": "mov",
  }
  if (type && byType[type]) return byType[type]
  const fromUrl = path.extname(new URL(url).pathname).slice(1).toLowerCase()
  if (fromUrl && SAFE.test(fromUrl) && fromUrl.length <= 5) return fromUrl
  return kind === "video" ? "mp4" : "png"
}

/** Télécharge un résultat dans studio-media/<film>/ ; renvoie le nom de fichier. */
export async function downloadResult(projectId: string, job: Job, url: string): Promise<string> {
  const response = await fetch(url)
  if (!response.ok || !response.body)
    throw new Error(`Téléchargement impossible (${response.status})`)
  const ext = extFor(url, response.headers.get("content-type"), job.kind)
  const name = safeName(`${job.kind}-${job.targetId}-t${job.attempt}-v${job.variant}`) + `.${ext}`
  const dir = path.join(MEDIA_DIR, safeName(projectId))
  await fs.mkdir(dir, { recursive: true })
  const temp = path.join(dir, `${name}.part`)
  await pipeline(
    Readable.fromWeb(response.body as unknown as WebReadableStream<Uint8Array>),
    createWriteStream(temp)
  )
  await replaceFile(temp, path.join(dir, name))
  return name
}

/** Chemin absolu sûr d'un fichier média ou d'export (refuse toute sortie du dossier). */
export function resolveInside(root: string, ...parts: string[]): string {
  for (const part of parts) if (!SAFE.test(part)) throw new Error("Nom de fichier invalide")
  const full = path.resolve(root, ...parts)
  if (!full.startsWith(path.resolve(root) + path.sep)) throw new Error("Chemin refusé")
  return full
}

export function mediaUrl(projectId: string, file: string): string {
  return `/api/film-media/${encodeURIComponent(safeName(projectId))}/${encodeURIComponent(file)}`
}

/** Copie un résultat produit sur ce PC (WanGP) dans studio-media/<film>/. */
export async function copyLocalResult(projectId: string, job: Job, source: string): Promise<string> {
  const ext = (path.extname(source).slice(1).toLowerCase().match(/^[a-z0-9]{2,5}$/)?.[0]) ?? (job.kind === "video" ? "mp4" : "png")
  const name = safeName(`${job.kind}-${job.targetId}-t${job.attempt}-v${job.variant}`) + `.${ext}`
  const dir = path.join(MEDIA_DIR, safeName(projectId))
  await fs.mkdir(dir, { recursive: true })
  await fs.copyFile(source, path.join(dir, name))
  return name
}
