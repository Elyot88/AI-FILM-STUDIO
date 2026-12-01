import { readFileSync } from "node:fs"
import path from "node:path"

export const dynamic = "force-dynamic"

/** Lu une fois au démarrage du serveur : identifie la compilation qu’il sert. */
const BUILD_ID = (() => {
  if (process.env.NODE_ENV !== "production") return "dev"
  try {
    return readFileSync(path.join(/*turbopackIgnore: true*/ process.cwd(), ".next", "BUILD_ID"), "utf8").trim()
  } catch {
    return "inconnu"
  }
})()

/**
 * Permet au lanceur Windows de reconnaître une instance du studio déjà ouverte,
 * et de savoir si elle sert la dernière compilation (sinon il la redémarre).
 */
export function GET() {
  return Response.json(
    { app: "ai-film-studio", buildId: BUILD_ID, pid: process.pid },
    { headers: { "Cache-Control": "no-store" } }
  )
}
