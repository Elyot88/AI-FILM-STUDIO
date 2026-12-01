"use client"

import { Cpu } from "lucide-react"
import { useState } from "react"

import { setLocalFallback, switchToWangp } from "@/app/actions/film"
import { looksLikeNoCredits } from "@/lib/film/credits"
import { enginesOf } from "@/lib/film/plan"
import { PROVIDER_INFO } from "@/lib/film/providers/catalog"
import type { WangpModelState } from "@/lib/film/providers/wangp"
import { allShots, productionStarted, type FilmProject } from "@/lib/film/schema"

import { Banner, Spinner } from "./ui"
import type { Ctx } from "./workspace"

function stateLabel(m: WangpModelState): string {
  return m.installed ? " · déjà téléchargé" : m.installed === false ? " · à télécharger (plusieurs Go)" : ""
}

function remaining(p: FilmProject) {
  const ok = (key: string) => p.jobs.some((j) => j.key === key && j.variant === 0 && !j.dismissed && j.status === "completed")
  if (!p.script) return { images: 0, video: 0 }
  const shots = allShots(p.script)
  return {
    images:
      p.script.characters.filter((c) => !ok(`character:${c.id}`)).length +
      p.script.sets.filter((s) => !ok(`set:${s.id}`)).length +
      shots.filter((s) => !ok(`keyframe:${s.id}`)).length,
    video: shots.filter((s) => !ok(`video:${s.id}`)).length,
  }
}

/** Case « crédits épuisés → finir avec WanGP », modifiable à tout moment. */
export function LocalFallbackToggle({ ctx }: { ctx: Ctx }) {
  const p = ctx.view.project
  const engines = enginesOf(p)
  // Coche immédiate ; l'état enregistré revient au rechargement (clé du composant parent).
  const [on, setOn] = useState(Boolean(p.localFallback))
  if (PROVIDER_INFO[engines.images].local && PROVIDER_INFO[engines.video].local) return null
  return (
    <label className="fs-sub flex cursor-pointer items-start gap-3 px-4 py-3">
      <input type="checkbox" className="mt-1" checked={on} disabled={Boolean(ctx.view.env.wangp.problem)}
        onChange={(e) => {
          const next = e.target.checked
          setOn(next)
          void ctx.act(() => setLocalFallback(p.id, next), next ? "Si les crédits s’épuisent, la suite passera sur WanGP." : "Si les crédits s’épuisent, la production se mettra en pause.")
        }} />
      <span>
        <span className="text-[13.5px] font-medium">Si les crédits sont épuisés, finir automatiquement avec WanGP</span>
        <span className="mt-0.5 block text-[12px] fs-faint">
          {ctx.view.env.wangp.problem
            ? `WanGP n’est pas prêt : ${ctx.view.env.wangp.problem}`
            : "Ce qui est déjà généré est gardé ; la suite part en local et gratuitement, avec les modèles déjà téléchargés sur ce PC. Sinon, la production se met en pause et tu choisis."}
        </span>
      </span>
    </label>
  )
}

/** Bascule manuelle de la suite du film sur WanGP (crédits épuisés, ou par choix). */
export function LocalSwitchPanel({ ctx }: { ctx: Ctx }) {
  const p = ctx.view.project
  const { env } = ctx.view
  const engines = enginesOf(p)
  const left = remaining(p)
  const paidImages = !PROVIDER_INFO[engines.images].local && left.images > 0
  const paidVideo = !PROVIDER_INFO[engines.video].local && left.video > 0
  const firstInstalled = (list: WangpModelState[], filter: (m: WangpModelState) => boolean = () => true) =>
    list.find((m) => m.installed && filter(m))?.id ?? list.find(filter)?.id ?? ""
  const [images, setImages] = useState(paidImages)
  const [video, setVideo] = useState(paidVideo)
  const [imageModel, setImageModel] = useState(() => firstInstalled(env.wangp.models.images))
  const [videoModel, setVideoModel] = useState(() => firstInstalled(env.wangp.models.video, (m) => !m.restyle))
  const [working, setWorking] = useState(false)

  if (!productionStarted(p) || (!paidImages && !paidVideo)) return null
  const credits = p.pauseCode === "credits" || (p.status === "pause" && looksLikeNoCredits(undefined, p.pauseReason ?? ""))
  const chosenVideo = env.wangp.models.video.find((m) => m.id === videoModel)
  const chosenImage = env.wangp.models.images.find((m) => m.id === imageModel)
  // Images de fin : seulement si les images passent aussi en local (sinon elles coûteraient encore).
  const endFrames = Boolean(chosenVideo?.end) && (images || PROVIDER_INFO[engines.images].local)
  const downloads = [images && chosenImage?.installed === false ? chosenImage.label : "", video && chosenVideo?.installed === false ? chosenVideo.label : ""].filter(Boolean)

  const go = async () => {
    setWorking(true)
    await ctx.act(
      () => switchToWangp(p.id, { images, video, imageModel: images ? imageModel : undefined, videoModel: video ? videoModel : undefined, endFrames: video ? endFrames : undefined }, true),
      "La suite du film passe sur WanGP : la production reprend en local."
    )
    setWorking(false)
  }

  return (
    <section className="fs-panel fs-panel-pad fs-grid gap-3" style={credits ? { borderColor: "rgba(217,164,65,.55)" } : undefined}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="max-w-3xl">
          <h2 className="fs-h2 flex items-center gap-2"><Cpu className="size-4 text-[var(--fs-accent)]" /> Terminer avec WanGP (local, gratuit)</h2>
          <p className="mt-1.5 text-[13px] fs-dim">
            {credits ? "Crédits épuisés : " : ""}ce qui est déjà généré est gardé ; il reste {left.images} image{left.images > 1 ? "s" : ""} et {left.video} vidéo{left.video > 1 ? "s" : ""}. Choisis ce qui passe sur ta carte graphique.
          </p>
        </div>
      </div>
      {env.wangp.problem ? <Banner tone="warn">WanGP n’est pas prêt : {env.wangp.problem}</Banner> : null}
      <div className="grid gap-3 lg:grid-cols-2">
        {paidImages ? (
          <div className="fs-sub fs-grid gap-2 px-4 py-3">
            <label className="flex items-center gap-2 text-[13.5px] font-medium">
              <input type="checkbox" checked={images} onChange={(e) => setImages(e.target.checked)} /> Images restantes ({left.images}) — aujourd’hui {PROVIDER_INFO[engines.images].label}
            </label>
            <select className="fs-select py-1.5 text-[12.5px]" disabled={!images} value={imageModel} onChange={(e) => setImageModel(e.target.value)} aria-label="Modèle d’image WanGP">
              {env.wangp.models.images.map((m) => <option key={m.id} value={m.id}>{m.label}{stateLabel(m)}</option>)}
            </select>
          </div>
        ) : null}
        {paidVideo ? (
          <div className="fs-sub fs-grid gap-2 px-4 py-3">
            <label className="flex items-center gap-2 text-[13.5px] font-medium">
              <input type="checkbox" checked={video} onChange={(e) => setVideo(e.target.checked)} /> Vidéos restantes ({left.video}) — aujourd’hui {PROVIDER_INFO[engines.video].label}
            </label>
            <select className="fs-select py-1.5 text-[12.5px]" disabled={!video} value={videoModel} onChange={(e) => setVideoModel(e.target.value)} aria-label="Modèle vidéo WanGP">
              {env.wangp.models.video.map((m) => <option key={m.id} value={m.id}>{m.label}{m.restyle ? " (re-rendu de l’animatic)" : ""}{stateLabel(m)}</option>)}
            </select>
            <p className="text-[12px] fs-faint">
              {chosenVideo?.restyle
                ? "Re-rendu de l’animatic Blender (toutes les scènes 3D doivent être rendues)."
                : endFrames
                  ? "La vidéo part de l’image de début et rejoint une image de fin."
                  : "La vidéo part de l’image de début seule (pas d’image de fin à payer)."}
            </p>
          </div>
        ) : null}
      </div>
      {downloads.length ? (
        <p className="text-[12px] text-[var(--fs-accent)]">À télécharger par WanGP au premier usage : {downloads.join(", ")}. Compte plusieurs Go et un peu d’attente.</p>
      ) : null}
      <div className="flex flex-wrap items-center gap-3">
        <button className="fs-btn fs-btn-primary" disabled={working || ctx.busy || Boolean(env.wangp.problem) || (!images && !video)} onClick={() => void go()}>
          {working ? <Spinner /> : <Cpu />} {ctx.view.running ? "Basculer sur WanGP" : "Basculer sur WanGP et reprendre"}
        </button>
        <span className="text-[12px] fs-faint">Aucune dépense avec WanGP. La validation du budget reste valable.</span>
      </div>
    </section>
  )
}
