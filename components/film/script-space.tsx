"use client"

import Link from "next/link"
import { Check, History, RefreshCw, Sparkles, X } from "lucide-react"
import { useState } from "react"

import { decideScript, generateScript, regenerateSequence, restoreScript } from "@/app/actions/film"
import { allShots, type Script } from "@/lib/film/schema"

import { patchShot, totalDuration } from "./script-edit"
import { Field, Spinner, Thumb, dateFr, jobSrc, ratioOf, timecode } from "./ui"
import type { Ctx } from "./workspace"

export function ScriptSpace({ ctx }: { ctx: Ctx }) {
  const p = ctx.view.project
  const draft = ctx.draft
  const [writing, setWriting] = useState(false)
  const validated = p.validations.some((v) => v.kind === "scenario")
  const editable = !ctx.locked

  const write = async () => {
    setWriting(true)
    await ctx.act(() => generateScript(p.id), "Scénario écrit par Claude. Relis-le, modifie-le si besoin, puis valide-le.")
    setWriting(false)
  }

  if (!draft) {
    return (
      <section className="fs-panel fs-panel-pad flex flex-col items-center gap-4 py-16 text-center">
        <Sparkles className="size-8 text-[var(--fs-accent)]" />
        <h2 className="fs-h2">Claude écrit le film</h2>
        <p className="fs-dim max-w-xl text-[14px]">
          Synopsis, scénario et dialogues, personnages, décors, bible visuelle, puis découpage en séquences et plans avec un prompt par plan, la caméra et les transitions. Aucune image ni vidéo n’est générée à cette étape.
        </p>
        <button className="fs-btn fs-btn-primary fs-btn-lg" onClick={write} disabled={writing || !ctx.view.env.claude}>
          {writing ? <Spinner /> : <Sparkles />} {writing ? "Écriture en cours (1 à 3 min)…" : "Écrire le scénario"}
        </button>
        {!ctx.view.env.claude ? <p className="text-[12.5px] fs-faint">Ajoute d’abord ANTHROPIC_API_KEY dans .env.local.</p> : null}
      </section>
    )
  }

  const shots = allShots(draft)
  const total = totalDuration(draft)
  const update = (s: Script) => ctx.setDraft(s)

  return (
    <div className="fs-grid gap-6">
      <ValidationPanel ctx={ctx} validated={validated} onRewrite={write} writing={writing} />

      <div className="grid gap-6 xl:grid-cols-[1fr_1fr]">
        <section className="fs-panel fs-panel-pad fs-grid gap-4">
          <h2 className="fs-h2">Histoire</h2>
          <Field label="Logline">
            <input className="fs-input" value={draft.logline} disabled={!editable} onChange={(e) => update({ ...draft, logline: e.target.value })} />
          </Field>
          <Field label="Synopsis">
            <textarea className="fs-textarea" rows={5} value={draft.synopsis} disabled={!editable} onChange={(e) => update({ ...draft, synopsis: e.target.value })} />
          </Field>
          <div className="grid gap-4 md:grid-cols-2">
            <Field label="Twist final">
              <textarea className="fs-textarea" rows={3} value={draft.twist} disabled={!editable} onChange={(e) => update({ ...draft, twist: e.target.value })} />
            </Field>
            <Field label="Musique">
              <textarea className="fs-textarea" rows={3} value={draft.music} disabled={!editable} onChange={(e) => update({ ...draft, music: e.target.value })} />
            </Field>
          </div>
        </section>
        <section className="fs-panel fs-panel-pad fs-grid content-start gap-3">
          <div className="flex items-center justify-between">
            <h2 className="fs-h2">Scénario</h2>
            <span className="fs-tc">{shots.length} plans · {total} s</span>
          </div>
          <textarea className="fs-textarea fs-mono min-h-[360px] text-[12.5px]" value={draft.screenplay} disabled={!editable}
            onChange={(e) => update({ ...draft, screenplay: e.target.value })} />
        </section>
      </div>

      <section className="fs-grid gap-5">
        <div className="flex items-end justify-between">
          <h2 className="fs-h2">Storyboard</h2>
          <span className={`fs-tc ${Math.abs(total - p.brief.durationSec) > 2 ? "text-[var(--fs-accent)]" : ""}`}>
            durée {total} s / {p.brief.durationSec} s
          </span>
        </div>
        {draft.sequences.map((seq) => (
          <SequenceBlock key={seq.id} ctx={ctx} seqId={seq.id} />
        ))}
      </section>

      {p.scriptHistory.length ? (
        <section className="fs-panel fs-panel-pad">
          <h2 className="fs-h2 mb-3 flex items-center gap-2"><History className="size-4" /> Versions précédentes</h2>
          <ul className="fs-grid gap-1.5 text-[13px]">
            {p.scriptHistory.map((h, i) => ({ h, i })).reverse().slice(0, 8).map(({ h, i }) => (
              <li key={i} className="flex items-center justify-between gap-3">
                <span className="fs-dim">{dateFr(h.at)} — {h.script.logline.slice(0, 90)}</span>
                <button className="fs-btn fs-btn-sm" disabled={!editable || ctx.busy || ctx.dirty}
                  onClick={() => ctx.act(() => restoreScript(p.id, i), "Version restaurée.")}>Restaurer</button>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

    </div>
  )
}

function ValidationPanel({ ctx, validated, onRewrite, writing }: { ctx: Ctx; validated: boolean; onRewrite: () => void; writing: boolean }) {
  const p = ctx.view.project
  const [note, setNote] = useState("")
  const refused = [...p.validations].reverse().find((v) => v.kind === "refus-scenario")
  return (
    <section className="fs-panel fs-panel-pad" style={{ borderColor: validated ? "rgba(76,195,138,.3)" : "rgba(217,164,65,.35)" }}>
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="max-w-2xl">
          <p className="fs-eyebrow">Validation obligatoire 1</p>
          <h2 className="fs-h2 mt-1.5">{validated ? "Scénario validé" : "Lis et valide le scénario"}</h2>
          <p className="fs-dim mt-1.5 text-[13.5px]">
            {validated
              ? "Étape suivante : les scènes 3D dans Blender (gratuit), puis l'estimation et la validation du budget."
              : "Modifie les dialogues, les scènes ou régénère une séquence. Aucune génération Higgsfield ne peut démarrer avant cette validation."}
          </p>
          {refused && !validated ? <p className="mt-2 text-[12.5px] text-[#ffb3b5]">Dernier refus : {refused.note || "sans commentaire"} ({dateFr(refused.at)})</p> : null}
        </div>
        <div className="flex flex-wrap gap-2">
          <button className="fs-btn" onClick={onRewrite} disabled={writing || ctx.busy || ctx.locked || !ctx.view.env.claude}>
            {writing ? <Spinner /> : <RefreshCw />} Réécrire entièrement
          </button>
          {validated ? (
            <Link className="fs-btn fs-btn-primary" href={`/films/${p.id}?espace=scenes3d`}>Scènes 3D</Link>
          ) : null}
        </div>
      </div>
      {!ctx.locked ? (
        <div className="mt-4 flex flex-col gap-3 md:flex-row md:items-end">
          <div className="flex-1">
            <Field label="Note (optionnelle, enregistrée avec la décision)">
              <input className="fs-input" value={note} onChange={(e) => setNote(e.target.value)} placeholder="ex. Twist plus ambigu, moins de dialogues" />
            </Field>
          </div>
          <button className="fs-btn" disabled={ctx.busy || ctx.dirty}
            onClick={() => ctx.act(() => decideScript(p.id, false, note), "Scénario refusé : modifie-le ou fais-le réécrire.")}>
            <X /> Refuser
          </button>
          <button className="fs-btn fs-btn-primary" disabled={ctx.busy || ctx.dirty}
            onClick={async () => { if (await ctx.act(() => decideScript(p.id, true, note), "Validation 1 enregistrée : scénario validé.")) setNote("") }}>
            <Check /> {validated ? "Valider à nouveau" : "Valider le scénario"}
          </button>
        </div>
      ) : null}
      {ctx.dirty ? <p className="mt-2 text-[12px] text-[var(--fs-accent)]">Enregistre d’abord tes modifications.</p> : null}
    </section>
  )
}

function SequenceBlock({ ctx, seqId }: { ctx: Ctx; seqId: string }) {
  const p = ctx.view.project
  const draft = ctx.draft!
  const seq = draft.sequences.find((s) => s.id === seqId)!
  const indexOf = new Map(allShots(draft).map((s) => [s.id, s.index]))
  const [open, setOpen] = useState(false)
  const [instruction, setInstruction] = useState("")
  const [working, setWorking] = useState(false)
  const editable = !ctx.locked
  const keyframe = (shotId: string) => {
    const jobs = p.jobs.filter((j) => j.key === `keyframe:${shotId}` && j.status === "completed")
    return jobSrc(p, jobs[jobs.length - 1])
  }
  let start = 0
  for (const s of allShots(draft)) {
    if (s.id === seq.shots[0]?.id) break
    start += s.durationSec
  }

  return (
    <div className="fs-panel overflow-hidden">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--fs-line)] px-5 py-3.5">
        <div className="min-w-0">
          <p className="fs-tc">SÉQUENCE {seq.id.toUpperCase()} · {timecode(start)}</p>
          <h3 className="fs-h3 mt-0.5 text-[15px]">{seq.title}</h3>
          <p className="text-[13px] fs-dim">{seq.summary}</p>
        </div>
        {editable ? (
          <button className="fs-btn fs-btn-sm" onClick={() => setOpen((v) => !v)} disabled={!ctx.view.env.claude}>
            <RefreshCw /> Régénérer la séquence
          </button>
        ) : null}
      </div>
      {open ? (
        <div className="flex flex-col gap-2 border-b border-[var(--fs-line)] bg-[var(--fs-panel-2)] px-5 py-3 md:flex-row">
          <input className="fs-input" value={instruction} onChange={(e) => setInstruction(e.target.value)} placeholder="Consigne pour Claude : plus de tension, sans dialogue, finir sur un gros plan…" />
          <button className="fs-btn fs-btn-primary" disabled={working || ctx.busy || ctx.dirty}
            onClick={async () => {
              setWorking(true)
              const ok = await ctx.act(() => regenerateSequence(p.id, seq.id, instruction), `Séquence ${seq.id} réécrite par Claude.`)
              setWorking(false)
              if (ok) { setOpen(false); setInstruction("") }
            }}>
            {working ? <Spinner /> : <Sparkles />} Réécrire
          </button>
        </div>
      ) : null}
      <div className="grid sm:grid-cols-2 lg:grid-cols-3">
        {seq.shots.map((shot) => (
          <article key={shot.id} className="fs-grid content-start gap-3 border-r border-b border-[var(--fs-line)] bg-[var(--fs-panel)] p-4">
            <Thumb src={keyframe(shot.id)} ratio={ratioOf(p.brief.format)} letterbox={p.brief.format === "2.39:1"}
              tag={`PLAN ${indexOf.get(shot.id)} · ${shot.durationSec}s`} empty={shot.framing} />
            <div className="flex flex-wrap gap-1.5">
              <span className="fs-chip" data-plain="true">{shot.framing}</span>
              <span className="fs-chip" data-plain="true">{shot.lens}</span>
              <span className="fs-chip" data-plain="true">{shot.cameraMovement}</span>
            </div>
            <textarea className="fs-textarea min-h-[64px] text-[13px]" rows={2} value={shot.description} disabled={!editable}
              onChange={(e) => ctx.setDraft(patchShot(draft, shot.id, { description: e.target.value }))} aria-label="Description du plan" />
            <div className="grid grid-cols-[1fr_72px] gap-2">
              <input className="fs-input text-[13px]" value={shot.dialogue} placeholder="Dialogue" disabled={!editable}
                onChange={(e) => ctx.setDraft(patchShot(draft, shot.id, { dialogue: e.target.value }))} aria-label="Dialogue" />
              <input className="fs-input fs-num text-[13px]" type="number" min={3} max={10} value={shot.durationSec} disabled={!editable}
                onChange={(e) => ctx.setDraft(patchShot(draft, shot.id, { durationSec: Math.min(10, Math.max(3, Number(e.target.value) || 3)) }))} aria-label="Durée en secondes" />
            </div>
            {p.brief.narration ? (
              <input className="fs-input text-[13px]" value={shot.narration} placeholder="Voix off" disabled={!editable}
                onChange={(e) => ctx.setDraft(patchShot(draft, shot.id, { narration: e.target.value }))} />
            ) : null}
            <p className="text-[12px] fs-faint">Son : {shot.sound || "—"} · Transition : {shot.transition || "coupe"}</p>
          </article>
        ))}
      </div>
    </div>
  )
}
