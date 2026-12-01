"use client"

import { setSkips } from "@/app/actions/film"
import { productionStarted } from "@/lib/film/schema"

import type { Ctx } from "./workspace"

type Which = "previs" | "references"

const TEXT: Record<Which, { title: string; skipped: string; kept: string; cost: string }> = {
  previs: {
    title: "Scènes 3D (Blender ou Unreal)",
    kept: "Blender ou Unreal Engine met chaque plan en scène (décors, caméra, blocage) ; les images finales suivent ce cadrage au plus près.",
    skipped: "Étape passée : les images de début et de fin sont générées d’après le découpage seul (mode « images de début / fin »). Le cadrage sera moins fidèle au storyboard.",
    cost: "Gratuit et local, mais demande Blender ou Unreal Engine et un peu de temps.",
  },
  references: {
    title: "Images de référence des personnages et décors",
    kept: "Une image de référence par personnage et par décor est générée d’abord, puis réutilisée dans chaque plan pour garder les mêmes visages, tenues et lieux.",
    skipped: "Étape passée : chaque image de plan est générée sans référence générée. Coût réduit, mais la ressemblance d’un plan à l’autre sera moins fiable. Les images que tu charges toi-même (espace 03) restent utilisées.",
    cost: "Quelques images de plus au budget.",
  },
}

/** Interrupteur « passer / faire » une étape facultative. */
export function StepToggle({ ctx, which, compact }: { ctx: Ctx; which: Which; compact?: boolean }) {
  const p = ctx.view.project
  const skipped = Boolean(p.skips?.[which])
  const frozen = productionStarted(p)
  const t = TEXT[which]
  const toggle = () =>
    ctx.act(
      () => setSkips(p.id, { [which]: !skipped }),
      !skipped ? `Étape passée : ${t.title.toLowerCase()}.` : `Étape reprise : ${t.title.toLowerCase()}.`
    )
  return (
    <div className={`fs-sub flex flex-wrap items-start justify-between gap-3 ${compact ? "px-3 py-2.5" : "px-4 py-3"}`} data-skipped={skipped}>
      <div className="min-w-0 max-w-2xl">
        <p className="text-[13.5px] font-medium">
          {t.title} <span className="fs-chip ml-1.5" data-tone={skipped ? "wait" : "ok"}>{skipped ? "passée" : "prévue"}</span>
        </p>
        <p className="mt-1 text-[12.5px] fs-dim">{skipped ? t.skipped : `${t.kept} ${t.cost}`}</p>
      </div>
      <button className="fs-btn fs-btn-sm" disabled={ctx.busy || frozen || (which === "previs" && ctx.view.previsRunning)} onClick={toggle}
        title={frozen ? "La production a commencé : le parcours est figé." : undefined}>
        {skipped ? "Reprendre cette étape" : "Passer cette étape"}
      </button>
    </div>
  )
}

/** Choix du parcours, visible dès la fiche du film. */
export function StepOptions({ ctx }: { ctx: Ctx }) {
  return (
    <section className="fs-panel fs-panel-pad fs-grid gap-3">
      <div>
        <h2 className="fs-h2">Parcours</h2>
        <p className="mt-1 text-[12.5px] fs-dim">
          Ces étapes sont facultatives. Les deux validations (scénario, puis budget) restent obligatoires avant toute génération.
        </p>
      </div>
      <StepToggle ctx={ctx} which="previs" compact />
      <StepToggle ctx={ctx} which="references" compact />
    </section>
  )
}
