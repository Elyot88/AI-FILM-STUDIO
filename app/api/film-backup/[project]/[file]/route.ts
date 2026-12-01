import { readBackupText } from "@/lib/film/backups"

export const dynamic = "force-dynamic"

/** Télécharge un fichier de sauvegarde (à garder ou à réimporter sur un autre PC). */
export async function GET(_request: Request, { params }: { params: Promise<{ project: string; file: string }> }) {
  const { project, file } = await params
  let text: string
  try {
    text = await readBackupText(project, file)
  } catch {
    return new Response("Sauvegarde introuvable", { status: 404 })
  }
  return new Response(text, {
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Content-Disposition": `attachment; filename="${project}-${file}"`,
      "Cache-Control": "no-store",
    },
  })
}
