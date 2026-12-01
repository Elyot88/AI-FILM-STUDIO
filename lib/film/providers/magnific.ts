import "server-only"

import type { GenTask, MediaRef } from "../plan"
import { tablePrice } from "../pricing"
import { PROVIDER_INFO } from "./catalog"
import { base64Of } from "./media-io"
import { looksLikeNoCredits, ProviderError, type Provider, type ProviderContext } from "./types"

/**
 * Magnific API (ex-API Freepik) — https://docs.magnific.com
 * Authentification : en-tête x-magnific-api-key. Tâches asynchrones :
 * POST /v1/ai/<famille>/<modèle> → data.task_id, puis GET <même chemin>/<task_id>
 * jusqu'à data.status = COMPLETED (résultats dans data.generated).
 * Pas de devis ni de clé d'idempotence documentés : coûts indicatifs et
 * aucune nouvelle soumission automatique après une erreur réseau.
 */

const BASE = () => (process.env.MAGNIFIC_API_BASE_URL?.trim() || "https://api.magnific.com").replace(/\/$/, "")
const KEY = () => process.env.MAGNIFIC_API_KEY?.trim() ?? ""

const PATHS: Record<string, string> = {
  "flux-2-pro": "/v1/ai/text-to-image/flux-2-pro",
  "wan-2-7": "/v1/ai/image-to-video/wan-2-7",
}

type Pending = { _inputs?: MediaRef[] }

function size(format: GenTask["format"]): { width: number; height: number } {
  if (format === "9:16") return { width: 720, height: 1280 }
  if (format === "3:4") return { width: 960, height: 1280 }
  return { width: 1280, height: 720 }
}

async function call(method: "GET" | "POST", path: string, body?: Record<string, unknown>) {
  if (!KEY()) throw new ProviderError("MAGNIFIC_API_KEY manquante dans .env.local.", false)
  let response: Response
  try {
    response = await fetch(`${BASE()}${path}`, {
      method,
      headers: { "x-magnific-api-key": KEY(), ...(body ? { "Content-Type": "application/json" } : {}) },
      body: body ? JSON.stringify(body) : undefined,
      cache: "no-store",
    })
  } catch (caught) {
    throw new ProviderError(`Magnific injoignable : ${caught instanceof Error ? caught.message : caught}`, true)
  }
  const text = await response.text()
  let json: unknown = null
  try {
    json = text ? JSON.parse(text) : null
  } catch {
    // réponse non JSON
  }
  if (!response.ok) {
    const message = (json as { message?: string } | null)?.message ?? text.slice(0, 200)
    if (response.status !== 429 && looksLikeNoCredits(response.status, `${message} ${text.slice(0, 400)}`))
      throw new ProviderError(`Crédits Magnific épuisés (${response.status} : ${message})`, false, response.status, "credits")
    throw new ProviderError(`Magnific ${response.status} : ${message}`, response.status === 429 || response.status >= 500, response.status)
  }
  const data = (json as { data?: { task_id?: string; status?: string; generated?: string[] } } | null)?.data
  if (!data) throw new ProviderError("Réponse Magnific inattendue.", true)
  return data
}

function publicUrl(ref: MediaRef | undefined, what: string, ctx: ProviderContext): string | undefined {
  if (!ref) return undefined
  if (ref.url?.startsWith("https://")) return ref.url
  if (ctx.placeholders) return "https://placehold.co/1280x720.png"
  throw new ProviderError(
    `Magnific vidéo exige une ${what} publique : génère les images avec Magnific ou Higgsfield (pas en local).`,
    false
  )
}

export const magnific: Provider = {
  info: PROVIDER_INFO.magnific,

  async check() {
    return KEY() ? null : "MAGNIFIC_API_KEY manquante dans .env.local (offre Business ou Enterprise)."
  },

  async prepare(task, ctx) {
    const path = PATHS[task.model]
    if (!path) throw new ProviderError(`Modèle Magnific inconnu : ${task.model}`, false)
    if (task.surface === "image") {
      // Flux 2 Pro : jusqu'à 4 images en base64 (composition Blender d'abord).
      const inputs = [task.media.layout, ...task.media.references].filter((r): r is MediaRef => Boolean(r)).slice(0, 4)
      const body: Record<string, unknown> & Pending = { prompt: task.prompt.slice(0, 4000), ...size(task.format), _inputs: inputs }
      return { provider: "magnific", model: task.model, path, body }
    }
    if (task.media.source && !task.media.start) throw new ProviderError("Magnific ne re-rend pas une vidéo : choisis le mode « images de début / fin ».", false)
    const seconds = Math.min(15, Math.max(2, Math.round(task.seconds ?? 5)))
    const body: Record<string, unknown> = {
      prompt: task.prompt.slice(0, 5000),
      start_image_url: publicUrl(task.media.start, "image de début", ctx),
      resolution: task.quality === "economique" ? "720P" : "1080P",
      duration: seconds,
      additional_settings: { prompt_extend: false },
    }
    const end = publicUrl(task.media.end, "image de fin", ctx)
    if (end) body.end_image_url = end
    return { provider: "magnific", model: task.model, path, body, seconds }
  },

  async estimate(prepared) {
    const price = tablePrice(`magnific:${prepared.model}`, prepared.seconds !== undefined ? "video" : "image", prepared.seconds)
    return { usd: price.usd, source: price.known ? "table" : "inconnu", note: "Magnific facture en crédits : prix indicatif, à vérifier sur ton tableau de bord." }
  },

  async submit(prepared, _key, ctx) {
    const { _inputs, ...rest } = prepared.body as Record<string, unknown> & Pending
    const body: Record<string, unknown> = { ...rest }
    if (_inputs?.length) {
      const names = ["input_image", "input_image_2", "input_image_3", "input_image_4"]
      for (const [i, ref] of _inputs.entries()) body[names[i]!] = await base64Of(ctx.projectId, ref)
    }
    const data = await call("POST", prepared.path, body)
    if (!data.task_id) throw new ProviderError("Magnific n'a pas renvoyé d'identifiant de tâche.", false)
    return { requestId: data.task_id, status: data.status === "IN_PROGRESS" ? "in_progress" : "queued" }
  },

  async poll(requestId, prepared) {
    const data = await call("GET", `${prepared.path}/${encodeURIComponent(requestId)}`)
    if (data.status === "COMPLETED") {
      const url = data.generated?.[0]
      return url ? { status: "completed", url } : { status: "failed", error: "Tâche terminée sans résultat." }
    }
    if (data.status === "FAILED") return { status: "failed", error: "échec de génération Magnific" }
    return { status: data.status === "IN_PROGRESS" ? "in_progress" : "queued" }
  },
}
