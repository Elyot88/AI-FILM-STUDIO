import { importAudio, MAX_AUDIO_BYTES } from "@/lib/film/audio"

export const dynamic = "force-dynamic"

/** Pose un son de l'utilisateur sur une piste audio (multipart : project, track, at, duration, file). */
export async function POST(request: Request) {
  const origin = request.headers.get("origin")
  if (origin && origin !== new URL(request.url).origin) return Response.json({ error: "Requête refusée." }, { status: 403 })
  let form: FormData
  try {
    form = await request.formData()
  } catch {
    return Response.json({ error: "Envoi illisible." }, { status: 400 })
  }
  const project = String(form.get("project") ?? "")
  const track = String(form.get("track") ?? "")
  const at = Number(form.get("at") ?? 0)
  const duration = Number(form.get("duration") ?? 0)
  const file = form.get("file")
  if (!/^[a-z0-9-]{6,64}$/.test(project) || !(file instanceof File)) return Response.json({ error: "Envoi incomplet." }, { status: 400 })
  if (file.size > MAX_AUDIO_BYTES) return Response.json({ error: "Fichier trop lourd (200 Mo maximum)." }, { status: 413 })
  try {
    const result = await importAudio(project, track, new Uint8Array(await file.arrayBuffer()), file.name || "son", at, duration)
    return Response.json({ ok: true, ...result })
  } catch (caught) {
    return Response.json({ error: caught instanceof Error ? caught.message : String(caught) }, { status: 400 })
  }
}
