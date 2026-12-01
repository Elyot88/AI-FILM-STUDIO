import "server-only"

import { getModel, parseSettings } from "@/generation/catalog"
import type { GenerationPlane, MediaItem, MediaRole, ModelEntry } from "@/generation/catalog"
import { PlatformError } from "@/generation/platform"
import { toPlatform } from "@/generation/to-platform"

import type { GenTask, MediaRef } from "../plan"
import { platform } from "../platform-server"
import { tablePrice, usdFromPricingDescription } from "../pricing"
import type { FilmFormat, Quality, SoundMode } from "../schema"
import { ensureUploaded } from "../uploads"
import { PROVIDER_INFO } from "./catalog"
import { looksLikeNoCredits, ProviderError, type Provider, type ProviderContext } from "./types"

const PLACEHOLDER_IMAGE = "https://placehold.co/1280x720.png"
const PLACEHOLDER_VIDEO = "https://placehold.co/previz.mp4"

function pickAspect(model: ModelEntry, format: FilmFormat | "3:4"): string | undefined {
  const field = model.settings.aspectRatio
  if (!field || field.type !== "enum") return undefined
  const wanted = format === "2.39:1" ? ["21:9", "16:9"] : [format, "16:9"]
  return wanted.find((v) => field.values.includes(v)) ?? field.default
}

function pickResolution(model: ModelEntry, quality: Quality): string | undefined {
  const field = model.settings.resolution
  if (!field || field.type !== "enum") return undefined
  const values = field.values.filter((v) => v !== "4k")
  if (values.length === 0) return field.default
  if (quality === "economique") return values[0]
  if (quality === "premium") return values[values.length - 1]
  return values.find((v) => v === "1080p" || v === "2k") ?? values[values.length - 1]
}

export function pickDuration(model: ModelEntry, seconds: number): number | undefined {
  const field = model.settings.duration
  if (!field || field.type !== "range") return undefined
  return Math.min(field.max, Math.max(field.min, Math.round(seconds)))
}

function settingsFor(model: ModelEntry, opts: { format: FilmFormat | "3:4"; quality: Quality; seconds?: number; sound: SoundMode }) {
  const raw: Record<string, unknown> = {}
  const aspect = pickAspect(model, opts.format)
  if (aspect) raw.aspectRatio = aspect
  const resolution = pickResolution(model, opts.quality)
  if (resolution) raw.resolution = resolution
  if (opts.seconds !== undefined) {
    const d = pickDuration(model, opts.seconds)
    if (d !== undefined) raw.duration = d
  }
  const withSound = opts.sound !== "davinci"
  if (model.settings.sound) raw.sound = withSound
  if (model.settings.generateAudio) raw.generateAudio = withSound
  if (model.settings.batchSize) raw.batchSize = "1"
  if (model.settings.enhancePrompt) raw.enhancePrompt = false
  if (model.settings.multiShots) raw.multiShots = false
  return parseSettings(model, raw)
}

function media(role: MediaRole, urls: string[], kind: "image" | "video" = "image"): MediaItem[] {
  return urls.map((url, i) => ({ id: `${role}-${i}`, url, role, kind }))
}

/** URL publique d'un média : résultat distant, ou rendu local envoyé chez Higgsfield. */
async function urlOf(ref: MediaRef | undefined, ctx: ProviderContext, placeholder: string): Promise<string | null> {
  if (ref?.url?.startsWith("https://")) return ref.url
  if (ref?.file && ctx.higgsfield) return ensureUploaded(ctx.projectId, platform(ctx.higgsfield), ref.file)
  if (ctx.placeholders) return placeholder
  if (ref?.file) throw new ProviderError("Clé Higgsfield nécessaire pour envoyer les rendus locaux.", false)
  return null
}

function client(ctx: ProviderContext) {
  if (!ctx.higgsfield) throw new ProviderError("Clé Higgsfield non connectée (Paramètres).", false)
  return platform(ctx.higgsfield)
}

function wrap(caught: unknown): never {
  if (caught instanceof PlatformError) {
    const credits = caught.status !== 429 && looksLikeNoCredits(caught.status, `${caught.message} ${JSON.stringify(caught.body ?? "")}`)
    throw new ProviderError(
      credits ? `Crédits Higgsfield épuisés (${caught.message})` : caught.message,
      !credits && (caught.status === 429 || caught.status >= 500),
      caught.status,
      credits ? "credits" : undefined
    )
  }
  if (caught instanceof ProviderError) throw caught
  throw new ProviderError(caught instanceof Error ? caught.message : String(caught), true)
}

export const higgsfield: Provider = {
  info: PROVIDER_INFO.higgsfield,

  async check(ctx) {
    if (!ctx.higgsfield) return "Clé Higgsfield non connectée (Paramètres)."
    return null
  },

  async prepare(task: GenTask, ctx) {
    const model = getModel(task.model)
    const common = { quality: task.quality, sound: task.sound, format: task.format }
    let plane: GenerationPlane
    let seconds: number | undefined
    if (task.surface === "image") {
      const max = model.roles.reference ?? 0
      const urls: string[] = []
      if (task.media.layout || ((task.kind === "keyframe" || task.kind === "endframe") && task.withLayout !== false)) {
        const u = await urlOf(task.media.layout, ctx, PLACEHOLDER_IMAGE)
        if (u) urls.push(u)
      }
      for (const ref of task.media.references) {
        const u = await urlOf(ref, ctx, PLACEHOLDER_IMAGE)
        if (u) urls.push(u)
      }
      const refs = urls.slice(0, max)
      plane = {
        model: task.model,
        prompt: { text: task.prompt },
        media: refs.length ? { reference: media("reference", refs) } : {},
        settings: settingsFor(model, common),
      }
    } else if ((model.roles.source ?? 0) >= 1) {
      seconds = task.seconds
      const source = await urlOf(task.media.source, ctx, PLACEHOLDER_VIDEO)
      if (!source) throw new ProviderError("Animatic Blender manquante pour le re-rendu.", false)
      const refUrls: string[] = []
      for (const ref of [task.media.start, ...task.media.references]) {
        const u = await urlOf(ref, ctx, PLACEHOLDER_IMAGE)
        if (u) refUrls.push(u)
      }
      const refs = refUrls.slice(0, model.roles.reference ?? 0)
      plane = {
        model: task.model,
        prompt: { text: task.prompt },
        media: { source: media("source", [source], "video"), ...(refs.length ? { reference: media("reference", refs) } : {}) },
        settings: settingsFor(model, common),
      }
    } else {
      seconds = pickDuration(model, task.seconds ?? 5) ?? task.seconds
      const start = await urlOf(task.media.start, ctx, PLACEHOLDER_IMAGE)
      if (!start) throw new ProviderError("Image de début manquante.", false)
      const end = (model.roles.end ?? 0) >= 1 && task.media.end ? await urlOf(task.media.end, ctx, PLACEHOLDER_IMAGE) : null
      plane = {
        model: task.model,
        prompt: { text: task.prompt },
        media: { start: media("start", [start]), ...(end ? { end: media("end", [end]) } : {}) },
        settings: settingsFor(model, { ...common, seconds }),
      }
    }
    const { path, body } = toPlatform(plane)
    return { provider: "higgsfield", model: task.model, path, body, seconds }
  },

  async estimate(prepared, ctx) {
    const surface = prepared.seconds !== undefined ? "video" : "image"
    if (ctx.higgsfield) {
      let lastError: unknown
      // Le devis est gratuit : une erreur passagère (429, 5xx) est simplement réessayée.
      for (let attempt = 0; attempt < 3; attempt++) {
        try {
          const quote = await client(ctx).quote(prepared.path, prepared.body)
          if (quote.usd !== undefined) return { usd: quote.usd, source: "api" }
          // Certains modèles ne renvoient que leur barème en texte : on le chiffre.
          const rule = quote.description ?? ""
          const usd = usdFromPricingDescription(rule, prepared.body, prepared.seconds)
          if (usd !== null) return { usd, source: "api", note: `Calculé d’après le barème Higgsfield (avant remise) : ${rule.slice(0, 240)}` }
          const fallback = tablePrice(prepared.model, surface, prepared.seconds)
          return { usd: fallback.usd, source: fallback.known ? "table" : "inconnu", note: `Barème Higgsfield non chiffrable, prix de la table : ${rule.slice(0, 240)}` }
        } catch (caught) {
          lastError = caught
          const passing = caught instanceof PlatformError && (caught.status === 429 || caught.status >= 500)
          if (!passing || attempt === 2) break
          await new Promise((r) => setTimeout(r, 1500 * (attempt + 1)))
        }
      }
      if (!ctx.placeholders) wrap(lastError)
      const fallback = tablePrice(prepared.model, surface, prepared.seconds)
      return { usd: fallback.usd, source: fallback.known ? "table" : "inconnu", note: `API : ${lastError instanceof Error ? lastError.message : lastError}` }
    }
    const fallback = tablePrice(prepared.model, getModel(prepared.model).surface, prepared.seconds)
    return { usd: fallback.usd, source: fallback.known ? "table" : "inconnu", note: "Clé Higgsfield non connectée" }
  },

  async submit(prepared, idempotencyKey, ctx) {
    try {
      const queued = await client(ctx).submit(prepared.path, prepared.body, idempotencyKey)
      return { requestId: queued.requestId, status: queued.status === "in_progress" ? "in_progress" : "queued" }
    } catch (caught) {
      wrap(caught)
    }
  },

  async poll(requestId, _prepared, ctx) {
    try {
      const status = await client(ctx).status(requestId)
      const s = status.status
      if (s === "completed") return { status: "completed", url: status.video?.url ?? status.images?.[0]?.url }
      if (s === "failed" || s === "nsfw" || s === "canceled")
        return {
          status: s,
          error: s === "nsfw" ? "bloqué par le filtre de contenu" : s === "canceled" ? "annulé" : typeof status.error === "string" ? status.error : "échec de génération",
        }
      return { status: s === "in_progress" ? "in_progress" : "queued" }
    } catch (caught) {
      wrap(caught)
    }
  },

  async cancel(requestId, ctx) {
    await client(ctx).cancel(requestId)
  },
}
