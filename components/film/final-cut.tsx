"use client"

import {
  ArrowDown,
  ArrowUp,
  Download,
  Film,
  Package,
  Pause,
  Play,
  Plus,
  SkipBack,
  SkipForward,
  StepBack,
  StepForward,
} from "lucide-react"
import { useCallback, useEffect, useMemo, useState, useSyncExternalStore } from "react"

import { exportFilm, exportPack, requestVariant, selectVariant, setCutOrder } from "@/app/actions/film"
import { AUDIO_TRACK_LABELS, AUDIO_TRACKS, SOUND_LABELS, allShots, clipLength, trackGain, type FilmProject, type Job } from "@/lib/film/schema"
import { clipStart, smpte, timelineOf, type Timeline } from "@/lib/film/timeline"

import { TimelineEditor, useTimelineState } from "./timeline-editor"
import { TimelinePlayer } from "./timeline-player"
import { Banner, JobChip, Spinner, Thumb, dateFr, jobSrc, mediaSrc, ratioOf, timecode, usd } from "./ui"
import { VoicePanel } from "./voice-panel"
import type { Ctx } from "./workspace"

export function FinalCut({ ctx }: { ctx: Ctx }) {
  const p = ctx.view.project
  const script = p.script
  const shots = useMemo(() => (script ? allShots(script) : []), [script])
  const order = useMemo(() => {
    const ids = shots.map((s) => s.id)
    return p.cutOrder.length === ids.length && p.cutOrder.every((id) => ids.includes(id)) ? p.cutOrder : ids
  }, [p.cutOrder, shots])
  const [exporting, setExporting] = useState<"film" | "pack" | null>(null)
  const timeline = useMemo(() => timelineOf(p, ctx.view.durations), [p, ctx.view.durations])
  const tl = useTimelineState(ctx)
  const [player] = useState(() => new TimelinePlayer())
  useEffect(() => () => player.destroy(), [player])
  useEffect(() => {
    const mix = tl.state.mix
    player.setData(
      timeline.shots.map((s) => ({ shotId: s.shotId, start: s.start, duration: s.duration, src: jobSrc(p, s.job) ?? "" })),
      tl.state.clips.flatMap((c) => {
        const start = clipStart(c, timeline)
        if (start === null) return []
        return [{ id: c.id, src: mediaSrc(p.id, c.file), start, trimIn: c.trimIn, length: clipLength(c), gain: c.volume * trackGain(mix, c.track), fadeIn: c.fadeIn, fadeOut: c.fadeOut }]
      }),
      timeline.total,
      trackGain(mix, "original")
    )
  }, [player, timeline, tl.state, p])

  if (!script) return <p className="fs-dim">Le montage s’ouvre une fois le scénario écrit et les plans générés.</p>

  const variantsOf = (shotId: string): Job[] =>
    p.jobs.filter((j) => j.kind === "video" && j.targetId === shotId && j.status === "completed")
  const selected = (shotId: string): Job | undefined => {
    const id = p.selections[shotId]
    return variantsOf(shotId).find((j) => j.id === id) ?? variantsOf(shotId)[0]
  }
  const ready = timeline.shots.length
  const move = (index: number, delta: number) => {
    const next = [...order]
    const target = index + delta
    if (target < 0 || target >= next.length) return
    ;[next[index], next[target]] = [next[target]!, next[index]!]
    void ctx.act(() => setCutOrder(p.id, next))
  }
  const pending = p.jobs.some((j) => j.kind === "video" && ["submitting", "queued", "in_progress"].includes(j.status))
  const tcIns = order.reduce<number[]>((acc, id, i) => {
    const prev = i === 0 ? 0 : acc[i - 1]! + (shots.find((s) => s.id === order[i - 1])?.durationSec ?? 0)
    acc.push(prev)
    return acc
  }, [])
  const audible = tl.state.clips.filter((c) => clipStart(c, timeline) !== null)
  const perTrack = AUDIO_TRACKS.map((t) => ({ t, n: audible.filter((c) => c.track === t).length })).filter((x) => x.n > 0)

  return (
    <div className="fs-grid gap-6 [grid-template-columns:minmax(0,1fr)]">
      <nav className="flex flex-wrap gap-1.5 text-[12px]" aria-label="Sections du montage">
        <a className="fs-btn fs-btn-sm fs-btn-ghost" href="#timeline">Timeline</a>
        <a className="fs-btn fs-btn-sm fs-btn-ghost" href="#voix">Voix (VoiceStudio)</a>
        <a className="fs-btn fs-btn-sm fs-btn-ghost" href="#plans">Plans et prises</a>
      </nav>
      <div className="grid gap-6 xl:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)]">
        <Monitor p={p} player={player} timeline={timeline} />
        <section className="fs-panel fs-panel-pad fs-grid content-start gap-4">
          <h2 className="fs-h2">Export</h2>
          <p className="text-[13px] fs-dim">{ready} plan{ready > 1 ? "s" : ""} prêt{ready > 1 ? "s" : ""} sur {shots.length} · {smpte(timeline.total)}. Son : {SOUND_LABELS[p.brief.soundMode]}.</p>
          <p className="text-[13px] fs-dim">
            {audible.length
              ? <>Pistes audio mixées à l’export : {perTrack.map((x) => `${AUDIO_TRACK_LABELS[x.t].code} ${AUDIO_TRACK_LABELS[x.t].name.toLowerCase()} (${x.n})`).join(" · ")}.</>
              : <>Aucune voix ni musique sur la timeline : le film garde le son d’origine des vidéos.</>}
          </p>
          <button className="fs-btn fs-btn-primary" disabled={!ready || !!exporting || !ctx.view.env.ffmpeg || tl.saving}
            onClick={async () => { setExporting("film"); await ctx.act(() => exportFilm(p.id), "Film exporté."); setExporting(null) }}>
            {exporting === "film" ? <Spinner /> : <Film />} Exporter le film (FFmpeg)
          </button>
          {!ctx.view.env.ffmpeg ? <p className="text-[12px] text-[var(--fs-accent)]">FFmpeg introuvable : installe-le (winget install Gyan.FFmpeg) ou renseigne STUDIO_FFMPEG_PATH.</p> : null}
          <button className="fs-btn" disabled={!ready || !!exporting || tl.saving}
            onClick={async () => { setExporting("pack"); await ctx.act(() => exportPack(p.id), "Pack de séquences prêt."); setExporting(null) }}>
            {exporting === "pack" ? <Spinner /> : <Package />} Télécharger toutes les séquences (ZIP + EDL DaVinci)
          </button>
          <p className="text-[12px] fs-faint">Le pack contient les plans numérotés dans l’ordre du montage, les références, la liste des plans, un fichier <span className="fs-mono">montage.edl</span> pour DaVinci Resolve et, s’il y en a, les clips audio avec leurs positions et un mixage des pistes A1 à A4 en WAV.</p>
          <hr className="fs-rule" />
          <h3 className="fs-h3">Historique des versions</h3>
          {p.exports.length === 0 ? <p className="text-[13px] fs-dim">Aucun export.</p> : (
            <ul className="fs-grid gap-2">
              {[...p.exports].reverse().map((e) => (
                <li key={e.id} className="fs-sub flex items-center justify-between gap-3 px-3 py-2">
                  <div className="min-w-0">
                    <p className="truncate text-[13px]">{e.file}</p>
                    <p className="fs-tc">{dateFr(e.at)} · {e.shots} plans · {e.durationSec} s</p>
                  </div>
                  <a className="fs-btn fs-btn-sm" href={mediaSrc(p.id, e.file, { exportFile: true, download: true })}><Download /> Télécharger</a>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>

      {pending ? <Banner tone="info">Des plans sont encore en cours de rendu : la page se met à jour toute seule.</Banner> : null}

      <div id="timeline" className="min-w-0 scroll-mt-4">
        <TimelineEditor ctx={ctx} player={player} timeline={timeline} tl={tl} />
      </div>

      <VoicePanel ctx={ctx} timeline={timeline} player={player} />

      <section className="fs-panel overflow-hidden" id="plans">
        <div className="flex items-center justify-between px-5 py-3.5">
          <h2 className="fs-h2">Plans et prises</h2>
          <span className="fs-tc">ordre du montage · prise retenue par plan</span>
        </div>
        <ol>
          {order.map((shotId, i) => {
            const shot = shots.find((s) => s.id === shotId)!
            const seq = script.sequences.find((s) => s.id === shot.sequenceId)
            const variants = variantsOf(shotId)
            const sel = selected(shotId)
            const tcIn = tcIns[i] ?? 0
            return (
              <li key={shotId} className="grid gap-4 border-t border-[var(--fs-line)] p-4 md:grid-cols-[auto_260px_1fr]">
                <div className="flex flex-row items-center gap-1 md:flex-col">
                  <button className="fs-btn fs-btn-sm fs-btn-ghost" aria-label="Monter" disabled={i === 0 || ctx.busy} onClick={() => move(i, -1)}><ArrowUp /></button>
                  <span className="fs-num w-6 text-center text-[13px]">{i + 1}</span>
                  <button className="fs-btn fs-btn-sm fs-btn-ghost" aria-label="Descendre" disabled={i === order.length - 1 || ctx.busy} onClick={() => move(i, 1)}><ArrowDown /></button>
                </div>
                <Thumb src={jobSrc(p, sel)} video controls ratio={ratioOf(p.brief.format)} letterbox={p.brief.format === "2.39:1"} empty="Pas encore rendu" />
                <div className="fs-grid content-start gap-2.5">
                  <div className="flex flex-wrap items-center gap-3">
                    <span className="fs-tc">{timecode(tcIn)}</span>
                    <h3 className="fs-h3">Plan {shot.index}</h3>
                    <span className="fs-tc">{seq?.title} · {shot.durationSec}s · {shot.framing}</span>
                  </div>
                  <p className="text-[13px] fs-dim">{shot.description}</p>
                  {shot.dialogue ? <p className="text-[13px]">« {shot.dialogue} »</p> : null}
                  <div className="flex flex-wrap items-center gap-2">
                    {variants.map((v) => (
                      <button key={v.id} className="fs-btn fs-btn-sm" data-on={sel?.id === v.id}
                        style={sel?.id === v.id ? { borderColor: "var(--fs-accent)", color: "var(--fs-accent)" } : undefined}
                        onClick={() => ctx.act(() => selectVariant(p.id, shotId, v.id))}>
                        {v.variant === 0 ? "Prise 1" : `Variante ${v.variant + 1}`}
                      </button>
                    ))}
                    {p.jobs.filter((j) => j.kind === "video" && j.targetId === shotId && j.status !== "completed" && !j.dismissed).map((j) => <JobChip key={j.id} job={j} />)}
                    <button className="fs-btn fs-btn-sm fs-btn-ghost" disabled={ctx.busy || ctx.view.running}
                      onClick={() => ctx.act(() => requestVariant(p.id, shotId), "Variante lancée (coût vérifié contre le budget).")}
                      title="Génère une nouvelle prise depuis la même image clé, après contrôle du budget">
                      <Plus /> Variante
                    </button>
                    {sel?.localFile ? <a className="fs-btn fs-btn-sm fs-btn-ghost" href={mediaSrc(p.id, sel.localFile, { download: true })}><Download /> Plan</a> : null}
                    {sel ? <span className="fs-tc">{usd(sel.estimatedUsd, 3)}</span> : null}
                  </div>
                </div>
              </li>
            )
          })}
        </ol>
      </section>
    </div>
  )
}

function Monitor({ p, player, timeline }: { p: FilmProject; player: TimelinePlayer; timeline: Timeline }) {
  const index = useSyncExternalStore(player.subscribe, player.getShotIndex, () => 0)
  const playing = useSyncExternalStore(player.subscribe, player.getPlaying, () => false)
  const shot = timeline.shots[index] ?? null
  const src = shot ? jobSrc(p, shot.job) : undefined
  const shotId = shot?.shotId ?? null
  const attach = useCallback((el: HTMLVideoElement | null) => player.attachVideo(el, shotId), [player, shotId])
  const go = (delta: number) => {
    const target = timeline.shots[Math.max(0, Math.min(timeline.shots.length - 1, index + delta))]
    if (target) player.seek(target.start)
  }
  return (
    <section className="fs-panel overflow-hidden" aria-label="Moniteur">
      <div className={`relative bg-black ${p.brief.format === "2.39:1" ? "fs-letterbox" : ""}`} style={{ aspectRatio: ratioOf(p.brief.format), maxHeight: "62vh", marginInline: "auto" }}>
        {src ? (
          <video ref={attach} key={src} src={src} className="h-full w-full object-contain" playsInline preload="auto" onClick={() => player.toggle()} />
        ) : (
          <div className="fs-thumb-empty">Aucun plan rendu</div>
        )}
        {shot ? <span className="fs-mono pointer-events-none absolute left-2 top-2 rounded bg-black/60 px-1.5 py-0.5 text-[11px] text-white/90">P{shot.index}</span> : null}
        <MonitorTime player={player} />
      </div>
      <div className="flex flex-wrap items-center gap-1.5 border-t border-[var(--fs-line)] px-4 py-3">
        <button className="fs-btn fs-btn-sm fs-btn-ghost !px-2" aria-label="Début (Début)" title="Début du film" disabled={!shot} onClick={() => player.seek(0)}><SkipBack /></button>
        <button className="fs-btn fs-btn-sm fs-btn-ghost !px-2" aria-label="Plan précédent" title="Plan précédent (Pg↑)" disabled={!shot} onClick={() => go(-1)}><StepBack /></button>
        <button className="fs-btn fs-btn-sm" disabled={!shot} onClick={() => player.toggle()} title="Lecture / pause (Espace)">
          {playing ? <Pause /> : <Play />} {playing ? "Pause" : "Lecture"}
        </button>
        <button className="fs-btn fs-btn-sm fs-btn-ghost !px-2" aria-label="Plan suivant" title="Plan suivant (Pg↓)" disabled={!shot} onClick={() => go(1)}><StepForward /></button>
        <button className="fs-btn fs-btn-sm fs-btn-ghost !px-2" aria-label="Fin" title="Fin du film" disabled={!shot} onClick={() => player.seek(timeline.total)}><SkipForward /></button>
        <span className="fs-tc ml-2">{shot ? `Plan ${shot.index} · ${index + 1}/${timeline.shots.length}` : "—"}</span>
        <span className="fs-tc ml-auto">vidéo + pistes audio synchronisées</span>
      </div>
    </section>
  )
}

function MonitorTime({ player }: { player: TimelinePlayer }) {
  const t = useSyncExternalStore(player.subscribe, player.getTime, () => 0)
  return <span className="fs-mono pointer-events-none absolute right-2 top-2 rounded bg-black/60 px-1.5 py-0.5 text-[11px] text-[var(--fs-info)]">{smpte(t)}</span>
}
