/**
 * Catalogue des moteurs de génération (utilisable côté client et serveur).
 * Chaque étape du film choisit son moteur : images (références, images de
 * début / fin peintes d'après Blender) et vidéo.
 */

import { MODELS } from "@/generation/catalog"

import type { RenderMode } from "../schema"

export const PROVIDERS = ["higgsfield", "wangp", "magnific"] as const
export type ProviderId = (typeof PROVIDERS)[number]

export type ModelChoice = {
  id: string
  label: string
  /** accepte une image de fin (mode images) */
  end?: boolean
  /** vidéo source re-rendue (mode restyle) */
  restyle?: boolean
  /** durée min / max en secondes (vidéo) */
  min?: number
  max?: number
  note?: string
}

export type ProviderInfo = {
  id: ProviderId
  label: string
  local: boolean
  /** soumission rejouable sans double facturation */
  idempotent: boolean
  /** l'API donne le coût exact avant soumission */
  exactEstimate: boolean
  supportsRestyle: boolean
  imageModels: ModelChoice[]
  videoModels: ModelChoice[]
  description: string
}

function higgsfieldVideo(): ModelChoice[] {
  return MODELS.filter((m) => m.surface === "video")
    .filter((m) => ((m.roles.source ?? 0) >= 1 && !m.id.includes("extend")) || ((m.roles.start ?? 0) >= 1 && m.settings.duration?.type === "range" && !(m.roles.video ?? 0)))
    .map((m) => ({
      id: m.id,
      label: m.label,
      restyle: (m.roles.source ?? 0) >= 1,
      end: (m.roles.end ?? 0) >= 1,
      min: m.settings.duration?.type === "range" ? m.settings.duration.min : undefined,
      max: m.settings.duration?.type === "range" ? m.settings.duration.max : undefined,
    }))
}

function higgsfieldImages(): ModelChoice[] {
  return MODELS.filter((m) => m.surface === "image" && (m.roles.reference ?? 0) >= 2).map((m) => ({ id: m.id, label: m.label }))
}

export const PROVIDER_INFO: Record<ProviderId, ProviderInfo> = {
  higgsfield: {
    id: "higgsfield",
    label: "Higgsfield",
    local: false,
    idempotent: true,
    exactEstimate: true,
    supportsRestyle: true,
    get imageModels() {
      return higgsfieldImages()
    },
    get videoModels() {
      return higgsfieldVideo()
    },
    description: "API cloud, balance prépayée en dollars, devis exact avant chaque génération.",
  },
  wangp: {
    id: "wangp",
    label: "WanGP (local)",
    local: true,
    idempotent: true,
    exactEstimate: true,
    supportsRestyle: true,
    imageModels: [
      { id: "qwen_image_edit_plus_20B", label: "Qwen Image Edit Plus 20B (multi-références)" },
      { id: "flux2_klein_9b", label: "Flux 2 Klein 9B (rapide)" },
    ],
    videoModels: [
      { id: "ltx2_25_22B_layout_to_render", label: "LTX 2.5 Layout to Render 22B", restyle: true, min: 1, max: 20, note: "Animatic Blender + référence d'apparence" },
      { id: "i2v", label: "Wan 2.1 Image→Vidéo 480p 14B", end: true, min: 1, max: 10 },
      { id: "flf2v_720p", label: "Wan 2.1 First-Last Frame 720p 14B", end: true, min: 1, max: 10 },
      { id: "i2v_2_2", label: "Wan 2.2 Image→Vidéo 14B", end: true, min: 1, max: 10 },
      { id: "ltx2_25_22B_distilled", label: "LTX 2.5 Distilled 22B (début / fin)", end: true, min: 1, max: 20 },
    ],
    description: "Génération sur ta carte graphique avec WanGP (DeepBeepMeep). Gratuit, plus lent ; les modèles se téléchargent au premier usage.",
  },
  magnific: {
    id: "magnific",
    label: "Magnific",
    local: false,
    idempotent: false,
    exactEstimate: false,
    supportsRestyle: false,
    imageModels: [{ id: "flux-2-pro", label: "Flux 2 Pro (jusqu'à 4 images d'entrée)" }],
    videoModels: [{ id: "wan-2-7", label: "Wan 2.7 (début / fin, 720p–1080p)", end: true, min: 2, max: 15 }],
    description: "API cloud Magnific (offres Business / Enterprise), crédits. Pas de re-rendu d'animatic ni de devis : coûts indicatifs.",
  },
}

export const HIGGSFIELD_IMAGE_PRESETS = {
  economique: { reference: "z-image-turbo", keyframe: "z-image-turbo" },
  cinema: { reference: "soul-cinema", keyframe: "flux-2" },
  premium: { reference: "soul-cinema", keyframe: "flux-2" },
} as const

export const DEFAULT_VIDEO_MODEL: Record<ProviderId, Record<RenderMode, Record<"economique" | "cinema" | "premium", string>>> = {
  higgsfield: {
    restyle: { economique: "seedance-2.5-edit", cinema: "seedance-2.5-edit", premium: "seedance-2.5-edit" },
    images: { economique: "kling-2.6", cinema: "kling-3-std", premium: "kling-3-pro" },
  },
  wangp: {
    restyle: { economique: "ltx2_25_22B_layout_to_render", cinema: "ltx2_25_22B_layout_to_render", premium: "ltx2_25_22B_layout_to_render" },
    images: { economique: "i2v", cinema: "i2v", premium: "flf2v_720p" },
  },
  magnific: {
    restyle: { economique: "wan-2-7", cinema: "wan-2-7", premium: "wan-2-7" },
    images: { economique: "wan-2-7", cinema: "wan-2-7", premium: "wan-2-7" },
  },
}

export const DEFAULT_IMAGE_MODEL: Record<ProviderId, Record<"reference" | "keyframe", string>> = {
  higgsfield: { reference: "soul-cinema", keyframe: "flux-2" },
  wangp: { reference: "flux2_klein_9b", keyframe: "qwen_image_edit_plus_20B" },
  magnific: { reference: "flux-2-pro", keyframe: "flux-2-pro" },
}

export function isProvider(value: unknown): value is ProviderId {
  return typeof value === "string" && (PROVIDERS as readonly string[]).includes(value)
}
