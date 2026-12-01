import { importImage, MAX_IMPORT_BYTES } from "@/lib/film/imports"

export const dynamic = "force-dynamic"

/** Charge une image de l'utilisateur (multipart : project, key, file). */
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
  const key = String(form.get("key") ?? "")
  const file = form.get("file")
  if (!/^[a-z0-9-]{6,64}$/.test(project) || !(file instanceof File)) return Response.json({ error: "Envoi incomplet." }, { status: 400 })
  if (file.size > MAX_IMPORT_BYTES) return Response.json({ error: "Image trop lourde (30 Mo maximum)." }, { status: 413 })
  try {
    const result = await importImage(project, key, new Uint8Array(await file.arrayBuffer()), file.name || "image")
    return Response.json({ ok: true, ...result })
  } catch (caught) {
    return Response.json({ error: caught instanceof Error ? caught.message : String(caught) }, { status: 400 })
  }
}
