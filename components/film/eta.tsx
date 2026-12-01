"use client"

import { Clock } from "lucide-react"

import type { Eta } from "@/lib/film/eta"

import type { Ctx } from "./workspace"

const PHASES: Record<string, string> = {
  loading_model: "chargement du modèle",
  encoding_text: "lecture du prompt",
  inference: "calcul",
  inference_stage_1: "débruitage, passe 1",
  inference_stage_2: "débruitage, passe 2",
  inference_stage_3: "débruitage, passe 3",
  decoding: "décodage",
  downloading_output: "enregistrement",
}

const KINDS: Record<string, string> = {
  character: "Référence personnage",
  set: "Référence décor",
  keyframe: "Image de début",
  endframe: "Image de fin",
  video: "Vidéo",
}

export function formatDuration(sec: number): string {
  if (sec < 60) return "moins d’une minute"
  const min = Math.round(sec / 60)
  if (min < 60) return `${min} min`
  const h = Math.floor(min / 60)
  const m = min % 60
  return m ? `${h} h ${String(m).padStart(2, "0")}` : `${h} h`
}

function clock(iso: string): string {
  const d = new Date(iso)
  const sameDay = d.toDateString() === new Date().toDateString()
  return d.toLocaleString("fr-FR", sameDay ? { hour: "2-digit", minute: "2-digit" } : { weekday: "short", hour: "2-digit", minute: "2-digit" })
}

/** Temps de génération restant, avec le plan en cours et son avancement. */
export function EtaPanel({ ctx, eta, planned }: { ctx: Ctx; eta: Eta; planned?: boolean }) {
  const p = ctx.view.project
  const shotIndex = (id: string) => {
    const shots = p.script?.sequences.flatMap((q) => q.shots) ?? []
    const i = shots.findIndex((s) => s.id === id)
    return i >= 0 ? i + 1 : id
  }
  if (eta.remaining === 0) return null
  return (
    <div className="fs-sub fs-grid gap-2 px-4 py-3">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <p className="flex items-center gap-2 text-[13.5px]">
          <Clock className="size-4 text-[var(--fs-accent)]" />
          <span>
            {planned ? "Durée de génération estimée" : "Temps restant estimé"} : <b className="fs-num">≈ {formatDuration(eta.remainingSec)}</b>
            {!planned && ctx.view.running ? <span className="fs-dim"> · fin vers {clock(eta.finishAt)}</span> : null}
          </span>
        </p>
        <span className="fs-tc">{eta.remaining} génération{eta.remaining > 1 ? "s" : ""} restante{eta.remaining > 1 ? "s" : ""}</span>
      </div>
      {eta.current.map((c) => (
        <div key={c.key} className="fs-grid gap-1">
          <div className="flex flex-wrap items-baseline justify-between gap-2 text-[12.5px]">
            <span>
              En cours : {KINDS[c.kind]} — plan {c.kind === "character" || c.kind === "set" ? c.targetId : shotIndex(c.targetId)}
              {c.phase ? <span className="fs-dim"> · {PHASES[c.phase] ?? c.phase}{c.step && c.steps ? ` ${c.step}/${c.steps}` : ""}</span> : null}
            </span>
            <span className="fs-tc">
              {c.progress !== undefined ? `${Math.round(c.progress * 100)} % · ` : ""}
              {c.elapsedSec !== undefined ? `depuis ${formatDuration(c.elapsedSec)} · ` : ""}encore ≈ {formatDuration(c.leftSec)}
            </span>
          </div>
          {c.progress !== undefined ? (
            <div className="fs-gauge"><span style={{ width: `${Math.round(c.progress * 100)}%`, background: "var(--fs-accent)" }} /></div>
          ) : null}
        </div>
      ))}
      <p className="text-[11.5px] fs-faint">
        {eta.measured
          ? "D’après la durée réelle des derniers plans générés sur ce PC."
          : `Estimation grossière pour ${eta.unmeasured.join(", ")} : pas encore de mesure sur ce PC. Elle s’affine dès le premier plan terminé.`}
      </p>
    </div>
  )
}
