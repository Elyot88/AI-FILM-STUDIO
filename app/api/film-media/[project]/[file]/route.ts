import { createReadStream, promises as fs } from "node:fs"
import path from "node:path"
import { Readable } from "node:stream"

import { EXPORT_DIR, MEDIA_DIR, resolveInside } from "@/lib/film/media"

const TYPES: Record<string, string> = {
  ".mp4": "video/mp4",
  ".webm": "video/webm",
  ".mov": "video/quicktime",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".zip": "application/zip",
  ".wav": "audio/wav",
  ".mp3": "audio/mpeg",
  ".ogg": "audio/ogg",
  ".flac": "audio/flac",
  ".m4a": "audio/mp4",
}

/** Sert un média généré (studio-media) ou un export (?export=1), avec Range pour la vidéo. */
export async function GET(
  request: Request,
  { params }: { params: Promise<{ project: string; file: string }> }
) {
  const { project, file } = await params
  const url = new URL(request.url)
  const root = url.searchParams.get("export") === "1" ? EXPORT_DIR : MEDIA_DIR
  let full: string
  try {
    full = resolveInside(root, project, file)
  } catch {
    return new Response("Chemin refusé", { status: 400 })
  }
  let stat
  try {
    stat = await fs.stat(full)
  } catch {
    return new Response("Introuvable", { status: 404 })
  }
  const type = TYPES[path.extname(full).toLowerCase()] ?? "application/octet-stream"
  const headers: Record<string, string> = {
    "Content-Type": type,
    "Accept-Ranges": "bytes",
    "Cache-Control": "private, max-age=3600",
  }
  if (url.searchParams.get("download") === "1")
    headers["Content-Disposition"] = `attachment; filename="${file}"`

  const range = request.headers.get("range")
  const match = range ? /bytes=(\d*)-(\d*)/.exec(range) : null
  if (match) {
    const start = match[1] ? Number(match[1]) : 0
    const end = match[2] ? Math.min(Number(match[2]), stat.size - 1) : stat.size - 1
    if (start > end || start >= stat.size)
      return new Response(null, { status: 416, headers: { "Content-Range": `bytes */${stat.size}` } })
    const stream = Readable.toWeb(createReadStream(full, { start, end })) as ReadableStream
    return new Response(stream, {
      status: 206,
      headers: { ...headers, "Content-Range": `bytes ${start}-${end}/${stat.size}`, "Content-Length": String(end - start + 1) },
    })
  }
  const stream = Readable.toWeb(createReadStream(full)) as ReadableStream
  return new Response(stream, { headers: { ...headers, "Content-Length": String(stat.size) } })
}
