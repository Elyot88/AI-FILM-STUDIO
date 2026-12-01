import "server-only"

import { enginesOf, renderModeOf } from "./plan"
import { PROVIDER_INFO, type ProviderId } from "./providers/catalog"
import { wangp, wangpModels } from "./providers/wangp"
import { allShots, type FilmProject, type Job } from "./schema"
import { logEntry, mutateProject } from "./store"

/**
 * Bascule sur WanGP (local, gratuit) pour finir un film commencé avec un moteur payant,
 * par exemple quand les crédits Higgsfield ou Magnific sont épuisés.
 * Ce qui est déjà généré est gardé ; seules les générations restantes partent sur WanGP.
 * Le budget validé reste valable : la suite ne coûte plus rien.
 */

export type LocalSwitch = {
  images: boolean
  video: boolean
  imageModel?: string
  videoModel?: string
  /** image de fin pour les vidéos (sinon la vidéo part de l'image de début seule) */
  endFrames?: boolean
}

const IMAGE_KINDS: Job["kind"][] = ["character", "set", "keyframe", "endframe"]

function completed(p: FilmProject, key: string): boolean {
  return p.jobs.some((j) => j.key === key && j.variant === 0 && !j.dismissed && j.status === "completed")
}

/** Ce qui reste à générer sur chaque surface. */
export function remainingWork(p: FilmProject): { images: number; video: number } {
  if (!p.script) return { images: 0, video: 0 }
  const shots = allShots(p.script)
  const images =
    p.script.characters.filter((c) => !completed(p, `character:${c.id}`)).length +
    p.script.sets.filter((s) => !completed(p, `set:${s.id}`)).length +
    shots.filter((s) => !completed(p, `keyframe:${s.id}`)).length
  const video = shots.filter((s) => !completed(p, `video:${s.id}`)).length
  return { images, video }
}

/** Choix automatique : uniquement des modèles déjà téléchargés sur ce PC. */
export function installedChoice(): { imageModel?: string; videoModel?: string } {
  const models = wangpModels()
  return {
    imageModel: models.images.find((m) => m.installed)?.id,
    // Sans animatic Blender garantie, on préfère un modèle « images de début / fin ».
    videoModel: models.video.find((m) => m.installed && !m.restyle)?.id ?? models.video.find((m) => m.installed)?.id,
  }
}

export async function switchRemainingToLocal(projectId: string, choice: LocalSwitch, reason: string): Promise<void> {
  if (!choice.images && !choice.video) throw new Error("Choisis au moins les images ou les vidéos.")
  const problem = await wangp.check({ projectId, higgsfield: null, placeholders: false })
  if (problem) throw new Error(`WanGP n’est pas prêt : ${problem}`)
  const catalog = PROVIDER_INFO.wangp
  if (choice.imageModel && !catalog.imageModels.some((m) => m.id === choice.imageModel)) throw new Error("Modèle d’image WanGP inconnu.")
  if (choice.videoModel && !catalog.videoModels.some((m) => m.id === choice.videoModel)) throw new Error("Modèle vidéo WanGP inconnu.")

  await mutateProject(projectId, (p) => {
    if (!p.script) throw new Error("Pas de scénario.")
    const before = enginesOf(p)
    const next: { images: ProviderId; video: ProviderId; imageModel?: string } = { ...before }
    if (choice.images) {
      next.images = "wangp"
      next.imageModel = choice.imageModel ?? (before.images === "wangp" ? before.imageModel : undefined)
    }
    if (choice.video) next.video = "wangp"
    p.engines = next

    const shots = allShots(p.script)
    if (choice.video) {
      const model = catalog.videoModels.find((m) => m.id === choice.videoModel)
      const restyleOk = Boolean(model?.restyle) && renderModeOf(p) === "restyle" && shots.every((s) => p.previs?.shots[s.id])
      if (!restyleOk) p.renderMode = "images"
      for (const shot of shots) {
        if (completed(p, `video:${shot.id}`)) continue
        if (model && (restyleOk ? model.restyle : !model.restyle)) p.videoModels[shot.id] = model.id
        else delete p.videoModels[shot.id]
      }
    }
    if (typeof choice.endFrames === "boolean") p.endFrames = choice.endFrames

    // Les échecs des étapes basculées sont écartés : elles repartent avec WanGP.
    let dismissed = 0
    for (const j of p.jobs) {
      if (j.dismissed || !["failed", "nsfw", "canceled"].includes(j.status)) continue
      const switched = IMAGE_KINDS.includes(j.kind) ? choice.images : choice.video
      if (switched) {
        j.dismissed = true
        dismissed++
      }
    }
    if (p.pauseCode === "credits") {
      p.pauseCode = undefined
      p.pauseReason = undefined
    }
    const parts = [choice.images ? "images" : "", choice.video ? "vidéos" : ""].filter(Boolean).join(" et ")
    logEntry(
      p,
      "info",
      `${reason} : les ${parts} restantes passent sur WanGP (local, gratuit)${choice.imageModel ? `, images ${choice.imageModel}` : ""}${choice.videoModel ? `, vidéo ${choice.videoModel}` : ""}${dismissed ? ` ; ${dismissed} échec(s) relancé(s)` : ""}.`
    )
  })
}
