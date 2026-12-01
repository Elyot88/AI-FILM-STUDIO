/**
 * Table de prix INDICATIVE (USD), relevée en novembre 2026 sur des pages
 * publiques citant open.higgsfield.ai. Elle sert uniquement d'aperçu quand
 * l'endpoint officiel `POST /estimate/<modèle>` n'est pas joignable.
 * La production, elle, exige une estimation de l'API avant chaque soumission.
 */
export const PRICE_TABLE_DATE = "2026-11"

type Price = { perSecond?: number; perImage?: number; perGeneration?: number }

const TABLE: Record<string, Price> = {
  // vidéo, par seconde
  "kling-3-turbo": { perSecond: 0.112 },
  "kling-3-std": { perSecond: 0.126 },
  "kling-3-pro": { perSecond: 0.168 },
  "kling-3-4k": { perSecond: 0.42 },
  "kling-2.6": { perSecond: 0.07 },
  "kling-2.5": { perSecond: 0.042 },
  "seedance-2.5": { perSecond: 0.206 },
  "seedance-2": { perSecond: 0.141 },
  "seedance-2.5-edit": { perSecond: 0.206 },
  "wan-3": { perSecond: 0.2 },
  "minimax-h3": { perSecond: 0.13 },
  "pixverse-6": { perSecond: 0.115 },
  dop: { perGeneration: 0.125 },
  // Magnific : facturation en crédits, valeurs indicatives prudentes en dollars
  "magnific:wan-2-7": { perSecond: 0.15 },
  "magnific:flux-2-pro": { perImage: 0.06 },
  // images (valeurs volontairement prudentes)
  "soul-cinema": { perImage: 0.03 },
  "soul-2": { perImage: 0.03 },
  "flux-2": { perImage: 0.05 },
  "z-image-turbo": { perImage: 0.02 },
}

const FALLBACK_VIDEO = 0.25
const FALLBACK_IMAGE = 0.06

export function tablePrice(
  modelId: string,
  surface: "image" | "video",
  seconds?: number
): { usd: number; known: boolean } {
  const price = TABLE[modelId]
  if (surface === "image") {
    return { usd: price?.perImage ?? FALLBACK_IMAGE, known: Boolean(price?.perImage) }
  }
  if (price?.perGeneration) return { usd: price.perGeneration, known: true }
  return {
    usd: (price?.perSecond ?? FALLBACK_VIDEO) * (seconds ?? 5),
    known: Boolean(price?.perSecond),
  }
}

/* ------------------------------------------------------------------ */
/* Barème textuel renvoyé par Higgsfield pour certains modèles          */
/* ------------------------------------------------------------------ */

function num(value: unknown): number {
  const n = Number(value)
  return Number.isFinite(n) ? n : 0
}

/** Mégapixels de sortie (arrondis au supérieur, comme le barème). */
function outputMegapixels(body: Record<string, unknown>): number {
  const w = num(body.width)
  const h = num(body.height)
  if (w > 0 && h > 0) return Math.max(1, Math.ceil((w * h) / 1e6))
  const res = String(body.resolution ?? body.image_size ?? body.quality ?? "2k").toLowerCase()
  const k = res.match(/(\d+(?:\.\d+)?)\s*k/)
  const p = res.match(/(\d{3,4})\s*p/)
  const [a, b] = String(body.aspect_ratio ?? "1:1").split(":").map(Number)
  const ratio = a > 0 && b > 0 ? a / b : 1
  let width: number
  let height: number
  if (p) {
    // « 1080p » : le petit côté
    const short = Number(p[1])
    width = ratio >= 1 ? short * ratio : short
    height = ratio >= 1 ? short : short / ratio
  } else {
    const long = (k ? Number(k[1]) : 2) * 1024
    width = ratio >= 1 ? long : long * ratio
    height = ratio >= 1 ? long / ratio : long
  }
  return Math.max(1, Math.ceil((width * height) / 1e6))
}

/** Images d'entrée du corps de requête (références, composition…). */
function inputImages(body: Record<string, unknown>): number {
  let count = 0
  for (const [key, value] of Object.entries(body)) {
    if (Array.isArray(value)) count += value.filter((v) => typeof v === "string" && /^https?:\/\//.test(v)).length
    else if (typeof value === "string" && /image/i.test(key) && /^https?:\/\//.test(value)) count += 1
  }
  return count
}

/**
 * Chiffre un barème textuel Higgsfield, ex. « Each generated image costs $0.03 for its
 * first output megapixel, plus $0.015 for every additional output megapixel and every
 * reference image per generated output. » Renvoie null si le texte n'est pas reconnu.
 * Les tarifs sont avant remise : l'estimation est donc un plafond.
 */
export function usdFromPricingDescription(text: string, body: Record<string, unknown>, seconds?: number): number | null {
  const t = text.replace(/\s+/g, " ")
  const outputs = Math.max(1, num(body.num_images ?? body.num_outputs ?? body.batch_size ?? 1) || 1)
  const r = (usd: number) => Math.round(usd * 10000) / 10000

  const mp = t.match(/\$\s*([\d.]*\d) for (?:its|the) first (?:output )?megapixel,? plus \$\s*([\d.]*\d) for (?:every|each) additional (?:output )?megapixel( and (?:every|each) reference image)?/i)
  if (mp) {
    const first = Number(mp[1])
    const extra = Number(mp[2])
    const refs = mp[3] ? inputImages(body) : 0
    return r((first + extra * (outputMegapixels(body) - 1) + extra * refs) * outputs)
  }
  const perSecond = t.match(/\$\s*([\d.]*\d) per (?:generated )?second/i)
  if (perSecond && seconds) return r(Number(perSecond[1]) * seconds)
  const perItem = t.match(/\$\s*([\d.]*\d) (?:per|for each|for every|each) (?:generated )?(?:image|output|video|generation|request)/i)
    ?? t.match(/(?:image|video|output|generation|request) costs \$\s*([\d.]*\d)(?:[.,;]|$| each| per (?:image|video|output|generation|request))/i)
  if (perItem) return r(Number(perItem[1]) * outputs)
  return null
}
