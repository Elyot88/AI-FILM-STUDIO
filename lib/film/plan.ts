import {
  DEFAULT_IMAGE_MODEL,
  DEFAULT_VIDEO_MODEL,
  HIGGSFIELD_IMAGE_PRESETS,
  PROVIDER_INFO,
  type ModelChoice,
  type ProviderId,
} from "./providers/catalog"
import {
  allShots,
  type AssetKind,
  type FilmFormat,
  type FilmProject,
  type Quality,
  type RenderMode,
  type Shot,
  type SoundMode,
} from "./schema"

/**
 * Pipeline : Claude (scénario + mise en place 3D) → Blender (prévisualisation
 * locale, gratuite) → moteur de rendu final au choix (Higgsfield, WanGP local,
 * Magnific), guidé par les rendus Blender.
 *
 * Ce fichier décrit QUOI générer (tâches neutres) ; chaque fournisseur
 * (lib/film/providers/*) traduit une tâche dans le format de son API.
 *
 * Mode « restyle » : la vidéo Blender (animatic) est re-rendue (Seedance Edit,
 *   LTX Layout to Render) avec les références personnages / décor.
 * Mode « images »  : image de début (et de fin si le modèle l'accepte) peintes
 *   d'après les images Blender, puis image → vidéo.
 */

/** Fichier local (nom dans studio-media/<film>/) et/ou URL publique. */
export type MediaRef = { file?: string; url?: string }

export type GenTask = {
  key: string
  kind: AssetKind
  targetId: string
  label: string
  surface: "image" | "video"
  provider: ProviderId
  model: string
  prompt: string
  seconds?: number
  format: FilmFormat | "3:4"
  quality: Quality
  sound: SoundMode
  /** Images de début / fin : composées d'après un rendu Blender (false si les scènes 3D sont passées). */
  withLayout?: boolean
  media: {
    /** image Blender qui fixe la composition (images de début / fin) */
    layout?: MediaRef
    /** animatic Blender (mode restyle) */
    source?: MediaRef
    start?: MediaRef
    end?: MediaRef
    references: MediaRef[]
  }
}

export type TaskMedia = Partial<Omit<GenTask["media"], "references">> & { references?: MediaRef[] }

export const DEFAULT_RENDER_MODE: Record<Quality, RenderMode> = {
  economique: "images",
  cinema: "restyle",
  premium: "images",
}

export function enginesOf(project: FilmProject): { images: ProviderId; video: ProviderId; imageModel?: string } {
  return project.engines ?? { images: "higgsfield", video: "higgsfield" }
}

/** Scènes 3D Blender passées : images clés d'après le découpage seul. */
export function previsSkipped(project: FilmProject): boolean {
  return Boolean(project.skips?.previs)
}

/** Images de référence des personnages et décors passées. */
export function referencesSkipped(project: FilmProject): boolean {
  return Boolean(project.skips?.references)
}

export function renderModeOf(project: FilmProject): RenderMode {
  // Sans Blender il n'y a pas d'animatic à re-rendre : mode « images » obligatoire.
  if (previsSkipped(project)) return "images"
  const wanted = project.renderMode ?? DEFAULT_RENDER_MODE[project.brief.quality]
  return wanted === "restyle" && !PROVIDER_INFO[enginesOf(project).video].supportsRestyle ? "images" : wanted
}

export function videoModelChoices(provider: ProviderId, mode: RenderMode): ModelChoice[] {
  return PROVIDER_INFO[provider].videoModels.filter((m) => (mode === "restyle" ? m.restyle : !m.restyle))
}

export function modelLabel(id: string): string {
  for (const info of Object.values(PROVIDER_INFO)) {
    const found = [...info.videoModels, ...info.imageModels].find((m) => m.id === id)
    if (found) return found.label
  }
  return id
}

export function videoModelFor(project: FilmProject, shotId: string): string {
  const provider = enginesOf(project).video
  const mode = renderModeOf(project)
  const chosen = project.videoModels[shotId]
  if (chosen && videoModelChoices(provider, mode).some((m) => m.id === chosen)) return chosen
  return DEFAULT_VIDEO_MODEL[provider][mode][project.brief.quality]
}

export function imageModelFor(project: FilmProject, role: "reference" | "keyframe"): string {
  const { images, imageModel } = enginesOf(project)
  if (images === "higgsfield") return HIGGSFIELD_IMAGE_PRESETS[project.brief.quality][role]
  if (imageModel && PROVIDER_INFO[images].imageModels.some((m) => m.id === imageModel)) return imageModel
  return DEFAULT_IMAGE_MODEL[images][role]
}

/** Le plan a-t-il besoin d'une image de fin (mode images + modèle qui accepte une fin) ? */
export function needsEndframe(project: FilmProject, shotId: string): boolean {
  if (renderModeOf(project) !== "images") return false
  if (project.endFrames === false) return false
  const provider = enginesOf(project).video
  const model = videoModelFor(project, shotId)
  return Boolean(PROVIDER_INFO[provider].videoModels.find((m) => m.id === model)?.end)
}

function shotById(project: FilmProject, shotId: string): Shot & { index: number } {
  if (!project.script) throw new Error("Pas de scénario")
  const shot = allShots(project.script).find((s) => s.id === shotId)
  if (!shot) throw new Error(`Plan introuvable : ${shotId}`)
  return shot
}

const REFERENCE_RULE =
  "The reference images give the characters' identity and wardrobe and the set's look: keep them consistent. Compose the frame from the shot description, cinematic, photorealistic."

const LAYOUT_RULE =
  "The FIRST reference image is a grey 3D previz layout: match EXACTLY its camera angle, lens, framing, composition, horizon and the positions of every element. Replace the simple shapes and mannequins with the real set, props and characters described, photorealistic, cinematic. Other reference images give the characters' identity and the set's look."

/** Décrit un élément à générer, indépendamment du moteur. */
export function buildTask(project: FilmProject, kind: AssetKind, targetId: string, media: TaskMedia = {}): GenTask {
  const script = project.script
  if (!script) throw new Error("Pas de scénario")
  const { brief } = project
  const style = script.visualBible.stylePrompt
  const engines = enginesOf(project)
  const base = { key: `${kind}:${targetId}`, kind, targetId, quality: brief.quality, sound: brief.soundMode }
  const refs = media.references ?? []

  if (kind === "character") {
    const c = script.characters.find((x) => x.id === targetId)
    if (!c) throw new Error(`Personnage introuvable : ${targetId}`)
    return {
      ...base,
      label: `Référence personnage — ${c.name}`,
      surface: "image",
      provider: engines.images,
      model: imageModelFor(project, "reference"),
      prompt: `${c.referencePrompt}. Wardrobe: ${c.wardrobe}. Character reference, full body, neutral dark backdrop, consistent lighting. ${style}`,
      format: "3:4",
      media: { references: [] },
    }
  }
  if (kind === "set") {
    const s = script.sets.find((x) => x.id === targetId)
    if (!s) throw new Error(`Décor introuvable : ${targetId}`)
    return {
      ...base,
      label: `Référence décor — ${s.name}`,
      surface: "image",
      provider: engines.images,
      model: imageModelFor(project, "reference"),
      prompt: `${s.referencePrompt}. ${s.timeOfDay}. Empty set, no people. ${style}`,
      format: brief.format,
      media: { references: [] },
    }
  }
  const shot = shotById(project, targetId)
  const cast = script.characters.filter((c) => shot.characterIds.includes(c.id))
  if (kind === "keyframe" || kind === "endframe") {
    const castText = cast.map((c) => `${c.name}: ${c.description}, wearing ${c.wardrobe}`).join("; ")
    const withLayout = !previsSkipped(project)
    const lead = withLayout ? `${LAYOUT_RULE} ` : refs.length || !referencesSkipped(project) ? `${REFERENCE_RULE} ` : ""
    return {
      ...base,
      label: `${kind === "keyframe" ? "Image de début" : "Image de fin"} — plan ${shot.index}`,
      surface: "image",
      provider: engines.images,
      model: imageModelFor(project, "keyframe"),
      withLayout,
      prompt: `${lead}Shot: ${shot.keyframePrompt}. ${shot.framing}, ${shot.lens}.${castText ? ` Characters — ${castText}.` : ""}${kind === "endframe" ? " This is the LAST frame of the shot." : ""} ${style}`,
      format: brief.format,
      media: { layout: withLayout ? media.layout : undefined, references: refs },
    }
  }
  // vidéo
  const castText = cast.map((c) => `${c.name} (${c.description}, ${c.wardrobe})`).join("; ")
  const restyle = renderModeOf(project) === "restyle"
  return {
    ...base,
    label: `Vidéo — plan ${shot.index}`,
    surface: "video",
    provider: engines.video,
    model: videoModelFor(project, targetId),
    seconds: shot.durationSec,
    prompt: restyle
      ? `Re-render this grey 3D previz as a photorealistic cinematic shot. Keep EXACTLY the camera motion, framing, timing and the blocking of the source video; replace mannequins and simple shapes with the real characters and set from the reference images (the first reference is the finished first frame).${castText ? ` Characters: ${castText}.` : ""} Action: ${shot.motionPrompt}. ${style}`
      : `${shot.motionPrompt}. Camera: ${shot.cameraMovement}, ${shot.lens}. ${style}`,
    format: brief.format,
    media: restyle
      ? { source: media.source, start: media.start, references: refs }
      : { start: media.start, end: media.end, references: [] },
  }
}

/** Tout ce que le moteur va générer, dans l'ordre des dépendances. */
export function plannedTasks(project: FilmProject, mediaFor?: (kind: AssetKind, id: string) => TaskMedia): GenTask[] {
  const script = project.script
  if (!script) return []
  const shots = allShots(script)
  const m = (kind: AssetKind, id: string) => mediaFor?.(kind, id) ?? {}
  const withRefs = !referencesSkipped(project)
  return [
    ...(withRefs ? script.characters.map((c) => buildTask(project, "character", c.id)) : []),
    ...(withRefs ? script.sets.map((s) => buildTask(project, "set", s.id)) : []),
    ...shots.map((s) => buildTask(project, "keyframe", s.id, m("keyframe", s.id))),
    ...shots.filter((s) => needsEndframe(project, s.id)).map((s) => buildTask(project, "endframe", s.id, m("endframe", s.id))),
    ...shots.map((s) => buildTask(project, "video", s.id, m("video", s.id))),
  ]
}

/** Références d'identité d'un plan : personnages présents puis décor. */
export function referenceKeys(project: FilmProject, shotId: string): string[] {
  const shot = shotById(project, shotId)
  const keys = [...shot.characterIds.map((c) => `character:${c}`), `set:${shot.setId}`]
  // Références passées : seules les images déjà là (chargées par l'utilisateur) servent.
  return referencesSkipped(project) ? keys.filter((k) => hasImage(project, k)) : keys
}

/** Une image terminée (générée ou chargée) existe pour cet élément. */
export function hasImage(project: FilmProject, key: string): boolean {
  return project.jobs.some((j) => j.key === key && j.variant === 0 && !j.dismissed && j.status === "completed")
}

/** Image chargée par l'utilisateur pour cet élément. */
export function hasImport(project: FilmProject, key: string): boolean {
  return project.jobs.some((j) => j.key === key && j.variant === 0 && !j.dismissed && j.status === "completed" && Boolean(j.imported))
}

/**
 * Le plan a-t-il encore besoin de son rendu Blender ? Non si les scènes 3D sont passées,
 * ni (mode « images ») si ses images de début et de fin sont déjà là (chargées ou générées).
 */
export function shotNeedsPrevis(project: FilmProject, shotId: string): boolean {
  if (previsSkipped(project)) return false
  if (renderModeOf(project) === "restyle") return true
  return !(hasImage(project, `keyframe:${shotId}`) && (!needsEndframe(project, shotId) || hasImage(project, `endframe:${shotId}`)))
}

/** Médias Blender d'un plan pour l'estimation et la production. */
export function previsMedia(project: FilmProject, kind: AssetKind, shotId: string): TaskMedia {
  if (previsSkipped(project)) return {}
  const p = project.previs?.shots[shotId]
  if (!p) return {}
  if (kind === "keyframe") return { layout: { file: p.first } }
  if (kind === "endframe") return { layout: { file: p.last } }
  if (kind === "video" && renderModeOf(project) === "restyle") return { source: { file: p.animatic } }
  return {}
}
