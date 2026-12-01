import "server-only"

import { promises as fs } from "node:fs"
import path from "node:path"

import { MEDIA_DIR, resolveInside, safeName } from "./media"
import type { Platform } from "./platform-server"
import { getProject, mutateProject } from "./store"

const TYPES: Record<string, string> = { ".png": "image/png", ".jpg": "image/jpeg", ".mp4": "video/mp4" }

/**
 * Envoie un fichier local (rendu Blender) vers le stockage Higgsfield via
 * l'URL signée officielle (POST /files/generate-upload-url puis PUT) et
 * renvoie son URL publique. Les envois sont mémorisés par nom de fichier :
 * un même rendu n'est jamais renvoyé deux fois.
 */
export async function ensureUploaded(projectId: string, client: Platform, file: string): Promise<string> {
  const project = await getProject(projectId)
  const cached = project?.uploads?.[file]
  if (cached) return cached.url
  const full = resolveInside(MEDIA_DIR, safeName(projectId), file)
  const contentType = TYPES[path.extname(file).toLowerCase()]
  if (!contentType) throw new Error(`Type de fichier non envoyable : ${file}`)
  const ticket = await client.createUpload(contentType)
  const data = await fs.readFile(full)
  const response = await fetch(ticket.upload_url, {
    method: "PUT",
    // En-têtes exacts fournis par Higgsfield (Content-Type inclus) : l'URL signée en dépend.
    headers: ticket.upload_headers,
    body: data,
  })
  if (!response.ok) throw new Error(`Envoi du rendu ${file} refusé (${response.status})`)
  await mutateProject(projectId, (p) => {
    p.uploads = { ...(p.uploads ?? {}), [file]: { url: ticket.public_url, at: new Date().toISOString() } }
  })
  return ticket.public_url
}
