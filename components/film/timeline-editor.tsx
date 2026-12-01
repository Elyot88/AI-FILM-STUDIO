"use client"

import {
  AudioLines,
  Copy,
  Download,
  Keyboard,
  Lock,
  LockOpen,
  Magnet,
  Maximize2,
  Play,
  Plus,
  Redo2,
  RefreshCw,
  Scissors,
  Trash2,
  Undo2,
  Volume2,
  VolumeX,
  ZoomIn,
  ZoomOut,
} from "lucide-react"
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from "react"

import { generateVoices, saveTimeline } from "@/app/actions/film"
import {
  AUDIO_TRACK_LABELS,
  AUDIO_TRACKS,
  audioMixOf,
  clipLength,
  type AudioClip,
  type AudioMix,
  type AudioTrackId,
  type AudioTrackMix,
} from "@/lib/film/schema"
import { anchorAt, clipStart, FPS, gainDb, round, smpte, type Timeline } from "@/lib/film/timeline"

import type { TimelinePlayer } from "./timeline-player"
import { Banner, jobSrc, mediaSrc, Spinner } from "./ui"
import type { Ctx } from "./workspace"

/* ------------------------------------------------------------------ */
/* État de la timeline : édition locale immédiate, enregistrement     */
/* différé, annuler / rétablir                                         */
/* ------------------------------------------------------------------ */

export type TimelineState = { clips: AudioClip[]; mix: AudioMix }

export function useTimelineState(ctx: Ctx) {
  const p = ctx.view.project
  const server = useMemo<TimelineState>(() => ({ clips: p.audioClips ?? [], mix: audioMixOf(p) }), [p])
  const [local, setLocal] = useState<TimelineState | null>(null)
  const [past, setPast] = useState<TimelineState[]>([])
  const [future, setFuture] = useState<TimelineState[]>([])
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const seq = useRef(0)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const serverRef = useRef(server)
  useEffect(() => {
    serverRef.current = server
  }, [server])
  const state = local ?? server
  const { reload } = ctx
  const projectId = p.id

  const schedule = useCallback(
    (next: TimelineState) => {
      const n = ++seq.current
      if (timer.current) clearTimeout(timer.current)
      setSaving(true)
      timer.current = setTimeout(async () => {
        // les clips supprimés ici ; ceux ajoutés entre-temps par le serveur (voix en cours) sont gardés
        const removed = serverRef.current.clips.filter((c) => !next.clips.some((x) => x.id === c.id)).map((c) => c.id)
        const r = await saveTimeline(projectId, { clips: next.clips, mix: next.mix, removed })
        if (n !== seq.current) return
        if (!r.ok) setError(r.error)
        else setError(null)
        await reload()
        if (n === seq.current) {
          setLocal(null)
          setSaving(false)
        }
      }, 350)
    },
    [projectId, reload]
  )

  const lastKey = useRef<{ key: string; at: number } | null>(null)
  /** `coalesce` : les modifications répétées d'un même réglage (curseur) ne font qu'une étape d'annulation. */
  const commit = useCallback(
    (next: TimelineState, coalesce?: string) => {
      const now = Date.now()
      const same = coalesce && lastKey.current?.key === coalesce && now - lastKey.current.at < 1500
      lastKey.current = coalesce ? { key: coalesce, at: now } : null
      if (!same) setPast((h) => [...h.slice(-99), state])
      setFuture([])
      setLocal(next)
      schedule(next)
    },
    [schedule, state]
  )
  const undo = useCallback(() => {
    const prev = past.at(-1)
    if (!prev) return
    setPast((h) => h.slice(0, -1))
    setFuture((f) => [state, ...f])
    setLocal(prev)
    schedule(prev)
  }, [past, schedule, state])
  const redo = useCallback(() => {
    const next = future[0]
    if (!next) return
    setFuture((f) => f.slice(1))
    setPast((h) => [...h, state])
    setLocal(next)
    schedule(next)
  }, [future, schedule, state])

  return { state, commit, undo, redo, canUndo: past.length > 0, canRedo: future.length > 0, saving, error }
}
export type TimelineHandle = ReturnType<typeof useTimelineState>

/* ------------------------------------------------------------------ */
/* Formes d'onde                                                       */
/* ------------------------------------------------------------------ */

const PEAKS_PER_SEC = 60
const peaksCache = new Map<string, Promise<Float32Array | null>>()

function loadPeaks(src: string): Promise<Float32Array | null> {
  const cached = peaksCache.get(src)
  if (cached) return cached
  const job = (async () => {
    try {
      const data = await (await fetch(src)).arrayBuffer()
      const Offline = window.OfflineAudioContext
      if (!Offline) return null
      const audio = await new Offline(1, 1, 44100).decodeAudioData(data)
      const n = Math.max(1, Math.ceil(audio.duration * PEAKS_PER_SEC))
      const peaks = new Float32Array(n)
      const channels = Array.from({ length: audio.numberOfChannels }, (_, i) => audio.getChannelData(i))
      const size = Math.max(1, Math.floor(audio.length / n))
      let max = 0
      for (let i = 0; i < n; i++) {
        let m = 0
        for (const ch of channels) {
          const end = Math.min(ch.length, (i + 1) * size)
          for (let k = i * size; k < end; k += 4) {
            const v = Math.abs(ch[k]!)
            if (v > m) m = v
          }
        }
        peaks[i] = m
        if (m > max) max = m
      }
      if (max > 0) for (let i = 0; i < n; i++) peaks[i] = peaks[i]! / max
      return peaks
    } catch {
      return null
    }
  })()
  peaksCache.set(src, job)
  return job
}

function Waveform({ src, trimIn, length, color }: { src: string; trimIn: number; length: number; color: string }) {
  const [peaks, setPeaks] = useState<{ src: string; data: Float32Array | null } | null>(null)
  useEffect(() => {
    let alive = true
    void loadPeaks(src).then((data) => {
      if (alive) setPeaks({ src, data })
    })
    return () => {
      alive = false
    }
  }, [src])
  const path = useMemo(() => {
    const data = peaks?.src === src ? peaks.data : null
    if (!data) return null
    const i0 = Math.max(0, Math.floor(trimIn * PEAKS_PER_SEC))
    const i1 = Math.min(data.length, Math.ceil((trimIn + length) * PEAKS_PER_SEC))
    const slice = data.subarray(i0, i1)
    if (slice.length < 2) return null
    const step = Math.max(1, Math.ceil(slice.length / 1200))
    const pts: number[] = []
    for (let i = 0; i < slice.length; i += step) {
      let m = 0
      for (let k = i; k < Math.min(slice.length, i + step); k++) m = Math.max(m, slice[k]!)
      pts.push(m)
    }
    const top = pts.map((v, i) => `L${i} ${(0.5 - v * 0.46).toFixed(3)}`).join("")
    const bottom = pts.map((v, i) => `L${pts.length - 1 - i} ${(0.5 + pts[pts.length - 1 - i]! * 0.46).toFixed(3)}`).join("")
    return { d: `M0 0.5${top}${bottom}Z`, w: Math.max(1, pts.length - 1) }
  }, [peaks, src, trimIn, length])
  if (!path) return null
  return (
    <svg className="pointer-events-none absolute inset-x-0 top-[14px] bottom-[3px] h-[calc(100%-17px)] w-full" viewBox={`0 0 ${path.w} 1`} preserveAspectRatio="none" aria-hidden>
      <path d={path.d} fill={color} fillOpacity={0.55} />
    </svg>
  )
}

/* ------------------------------------------------------------------ */
/* Constantes d'affichage                                              */
/* ------------------------------------------------------------------ */

const HEAD_W = 214
const RULER_H = 30
const V_H = 62
const A_H = 54
const SNAP_PX = 8
const MIN_LEN = 0.05

export const TRACK_COLORS: Record<AudioTrackId, string> = {
  dialogues: "#6aa7ff",
  voixoff: "#b48cff",
  ambiance: "#4cc38a",
  musique: "#e07a5f",
}

const clamp = (n: number, a: number, b: number) => Math.min(b, Math.max(a, n))

function niceStep(pps: number): number {
  for (const s of [0.5, 1, 2, 5, 10, 15, 30, 60, 120]) if (s * pps >= 64) return s
  return 300
}

function shortTc(t: number): string {
  const m = Math.floor(t / 60)
  const s = t - m * 60
  return `${m}:${s < 10 ? "0" : ""}${Number.isInteger(s) ? s : s.toFixed(1)}`
}

type DragMode = "move" | "trim-l" | "trim-r" | "fade-in" | "fade-out"
type Preview = { start: number; trimIn: number; trimOut: number; fadeIn: number; fadeOut: number; track: AudioTrackId }
type Drag = {
  id: string
  mode: DragMode
  x0: number
  y0: number
  orig: AudioClip
  origStart: number
  targets: number[]
  preview: Preview
  snap: number | null
  moved: boolean
}

function isTyping(target: EventTarget | null): boolean {
  const el = target as HTMLElement | null
  return Boolean(el && (el.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(el.tagName)))
}

async function audioDuration(file: File): Promise<number> {
  return new Promise((resolve) => {
    const url = URL.createObjectURL(file)
    const a = new Audio()
    const done = (d: number) => {
      URL.revokeObjectURL(url)
      resolve(d)
    }
    a.onloadedmetadata = () => done(Number.isFinite(a.duration) ? a.duration : 0)
    a.onerror = () => done(0)
    setTimeout(() => done(0), 8000)
    a.src = url
  })
}

/* ------------------------------------------------------------------ */
/* Éditeur                                                             */
/* ------------------------------------------------------------------ */

export function TimelineEditor({
  ctx,
  player,
  timeline,
  tl,
}: {
  ctx: Ctx
  player: TimelinePlayer
  timeline: Timeline
  tl: TimelineHandle
}) {
  const p = ctx.view.project
  const { clips, mix } = tl.state
  const scroller = useRef<HTMLDivElement>(null)
  const lanesRef = useRef<HTMLDivElement>(null)
  const [width, setWidth] = useState(900)
  const [zoom, setZoom] = useState<number | null>(null)
  const [magnet, setMagnet] = useState(true)
  const [selected, setSelected] = useState<string | null>(null)
  const [drag, setDrag] = useState<Drag | null>(null)
  const [help, setHelp] = useState(false)
  const [importing, setImporting] = useState<AudioTrackId | null>(null)
  const [importError, setImportError] = useState<string | null>(null)
  const fileInput = useRef<HTMLInputElement>(null)
  const importTrack = useRef<AudioTrackId>("ambiance")

  useEffect(() => {
    const el = scroller.current
    if (!el) return
    const ro = new ResizeObserver(() => setWidth(el.clientWidth))
    ro.observe(el)
    return () => ro.disconnect()
  }, [])

  const total = Math.max(timeline.total, 1)
  const fit = Math.max(8, (width - HEAD_W - 28) / total)
  const pps = zoom ?? fit
  const placed = useMemo(
    () => clips.map((c) => ({ clip: c, start: clipStart(c, timeline) })),
    [clips, timeline]
  )
  const orphans = placed.filter((x) => x.start === null).map((x) => x.clip)
  const contentEnd = Math.max(timeline.total, ...placed.map((x) => (x.start ?? 0) + clipLength(x.clip)))
  const laneW = Math.max(width - HEAD_W, (contentEnd + 2) * pps + 40)
  const sel = clips.find((c) => c.id === selected) ?? null

  const setClips = useCallback((next: AudioClip[], coalesce?: string) => tl.commit({ clips: next, mix }, coalesce), [tl, mix])
  const patchClip = useCallback(
    (id: string, patch: Partial<AudioClip>, coalesce?: string) => setClips(clips.map((c) => (c.id === id ? { ...c, ...patch } : c)), coalesce),
    [clips, setClips]
  )
  const setTrackMix = (track: AudioTrackId | "original", patch: Partial<AudioTrackMix>) => {
    const next: AudioMix =
      track === "original"
        ? { ...mix, original: { ...mix.original, ...patch } }
        : { ...mix, tracks: { ...mix.tracks, [track]: { ...mix.tracks[track], ...patch } } }
    tl.commit({ clips, mix: next }, "volume" in patch ? `mix-${track}` : undefined)
  }

  /** Repositionne un clip à un début absolu, en gardant son accroche (plan ou position fixe). */
  const placeAt = useCallback(
    (clip: AudioClip, start: number): Pick<AudioClip, "shotId" | "offset"> =>
      clip.shotId === null ? { shotId: null, offset: round(start) } : anchorAt(round(start), timeline),
    [timeline]
  )

  /* ---------- glisser : déplacer, couper, fondus ---------- */

  const startDrag = (e: React.PointerEvent, clip: AudioClip, mode: DragMode) => {
    if (e.button !== 0) return
    e.stopPropagation()
    setSelected(clip.id)
    if (mix.tracks[clip.track].locked) return
    const start = clipStart(clip, timeline)
    if (start === null) return
    ;(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId)
    const targets = [
      0,
      timeline.total,
      player.time,
      ...timeline.shots.flatMap((s) => [s.start, s.start + s.duration]),
      ...placed.filter((x) => x.clip.id !== clip.id && x.start !== null).flatMap((x) => [x.start!, x.start! + clipLength(x.clip)]),
    ]
    setDrag({
      id: clip.id,
      mode,
      x0: e.clientX,
      y0: e.clientY,
      orig: clip,
      origStart: start,
      targets,
      preview: { start, trimIn: clip.trimIn, trimOut: clip.trimOut, fadeIn: clip.fadeIn, fadeOut: clip.fadeOut, track: clip.track },
      snap: null,
      moved: false,
    })
  }

  const snapTo = (value: number, targets: number[], enabled: boolean): { value: number; snap: number | null } => {
    if (!enabled) return { value, snap: null }
    let best: number | null = null
    for (const t of targets) if (Math.abs(t - value) * pps <= SNAP_PX && (best === null || Math.abs(t - value) < Math.abs(best - value))) best = t
    return best === null ? { value, snap: null } : { value: best, snap: best }
  }

  const onDragMove = (e: React.PointerEvent) => {
    if (!drag) return
    const dx = (e.clientX - drag.x0) / pps
    if (!drag.moved && Math.abs(e.clientX - drag.x0) < 3 && Math.abs(e.clientY - drag.y0) < 3) return
    const o = drag.orig
    const len = clipLength(o)
    const snapping = magnet !== e.altKey
    const pv: Preview = { ...drag.preview }
    let snap: number | null = null
    if (drag.mode === "move") {
      let start = drag.origStart + dx
      const a = snapTo(start, drag.targets, snapping)
      const b = snapTo(start + len, drag.targets, snapping)
      if (a.snap !== null && (b.snap === null || Math.abs(a.value - start) <= Math.abs(b.value - (start + len)))) {
        start = a.value
        snap = a.snap
      } else if (b.snap !== null) {
        start = b.value - len
        snap = b.snap
      }
      pv.start = start
      // changement de piste en glissant verticalement
      const lanes = lanesRef.current?.getBoundingClientRect()
      if (lanes) {
        const y = e.clientY - lanes.top - RULER_H - V_H
        const i = Math.floor(y / A_H)
        const t = AUDIO_TRACKS[i]
        if (t && !mix.tracks[t].locked) pv.track = t
      }
    } else if (drag.mode === "trim-l") {
      let edge = drag.origStart + dx
      const s = snapTo(edge, drag.targets, snapping)
      edge = s.value
      snap = s.snap
      const delta = clamp(edge - drag.origStart, -o.trimIn, len - MIN_LEN)
      pv.trimIn = round(o.trimIn + delta)
      pv.start = drag.origStart + delta
    } else if (drag.mode === "trim-r") {
      let edge = drag.origStart + len + dx
      const s = snapTo(edge, drag.targets, snapping)
      edge = s.value
      snap = s.snap
      const newLen = clamp(edge - drag.origStart, MIN_LEN, o.duration - o.trimIn)
      pv.trimOut = round(o.duration - o.trimIn - newLen)
    } else if (drag.mode === "fade-in") {
      pv.fadeIn = round(clamp(o.fadeIn + dx, 0, len / 2), 2)
    } else if (drag.mode === "fade-out") {
      pv.fadeOut = round(clamp(o.fadeOut - dx, 0, len / 2), 2)
    }
    setDrag({ ...drag, preview: pv, snap, moved: true })
  }

  const endDrag = () => {
    if (!drag) return
    const d = drag
    setDrag(null)
    if (!d.moved) return
    const pv = d.preview
    const next: AudioClip = { ...d.orig, trimIn: pv.trimIn, trimOut: pv.trimOut, fadeIn: pv.fadeIn, fadeOut: pv.fadeOut, track: pv.track }
    Object.assign(next, placeAt(next, pv.start))
    setClips(clips.map((c) => (c.id === d.id ? next : c)))
  }

  /* ---------- opérations sur le clip sélectionné ---------- */

  const removeClip = useCallback(
    (id: string) => {
      setClips(clips.filter((c) => c.id !== id))
      setSelected(null)
    },
    [clips, setClips]
  )

  const newId = () => `clip-${(globalThis.crypto?.randomUUID?.() ?? Math.random().toString(36).slice(2)).replace(/-/g, "").slice(0, 12)}`

  const duplicate = useCallback(
    (clip: AudioClip) => {
      const start = clipStart(clip, timeline)
      if (start === null) return
      const copy: AudioClip = { ...clip, id: newId(), createdAt: new Date().toISOString(), line: undefined, label: `${clip.label} (copie)` }
      Object.assign(copy, placeAt(copy, start + clipLength(clip)))
      setClips([...clips, copy])
      setSelected(copy.id)
    },
    [clips, placeAt, setClips, timeline]
  )

  const split = useCallback(
    (clip: AudioClip, at: number) => {
      const start = clipStart(clip, timeline)
      if (start === null) return
      const cut = at - start
      const len = clipLength(clip)
      if (cut <= MIN_LEN || cut >= len - MIN_LEN) return
      const left: AudioClip = { ...clip, trimOut: round(clip.duration - clip.trimIn - cut), fadeOut: 0 }
      const right: AudioClip = { ...clip, id: newId(), trimIn: round(clip.trimIn + cut), fadeIn: 0, createdAt: new Date().toISOString(), line: undefined }
      Object.assign(right, placeAt(right, at))
      setClips(clips.flatMap((c) => (c.id === clip.id ? [left, right] : [c])))
      setSelected(right.id)
    },
    [clips, placeAt, setClips, timeline]
  )

  const moveTo = useCallback(
    (clip: AudioClip, start: number) => patchClip(clip.id, placeAt(clip, start)),
    [patchClip, placeAt]
  )

  const trimAt = useCallback(
    (clip: AudioClip, side: "in" | "out", at: number) => {
      const start = clipStart(clip, timeline)
      if (start === null) return
      const len = clipLength(clip)
      if (side === "in") {
        const delta = clamp(at - start, -clip.trimIn, len - MIN_LEN)
        const next = { ...clip, trimIn: round(clip.trimIn + delta) }
        patchClip(clip.id, { trimIn: next.trimIn, ...placeAt(next, start + delta) })
      } else {
        const newLen = clamp(at - start, MIN_LEN, clip.duration - clip.trimIn)
        patchClip(clip.id, { trimOut: round(clip.duration - clip.trimIn - newLen) })
      }
    },
    [patchClip, placeAt, timeline]
  )

  /* ---------- clavier (raccourcis façon After Effects) ---------- */

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (isTyping(e.target)) return
      const mod = e.ctrlKey || e.metaKey
      const frame = 1 / FPS
      const clip = clips.find((c) => c.id === selected) ?? null
      const key = e.key
      if (key === " ") {
        e.preventDefault()
        player.toggle()
      } else if (key === "Home") {
        e.preventDefault()
        player.seek(0)
      } else if (key === "End") {
        e.preventDefault()
        player.seek(timeline.total)
      } else if (key === "PageUp" || key === "PageDown") {
        e.preventDefault()
        const bounds = timeline.shots.map((s) => s.start).concat(timeline.total)
        const t = player.time
        const target = key === "PageDown" ? bounds.find((b) => b > t + 0.001) : [...bounds].reverse().find((b) => b < t - 0.001)
        player.seek(target ?? (key === "PageDown" ? timeline.total : 0))
      } else if ((key === "ArrowLeft" || key === "ArrowRight") && !mod) {
        e.preventDefault()
        const dir = key === "ArrowLeft" ? -1 : 1
        if (e.altKey && clip) {
          const start = clipStart(clip, timeline)
          if (start !== null) moveTo(clip, start + dir * frame * (e.shiftKey ? 10 : 1))
        } else player.seek(player.time + dir * (e.shiftKey ? 1 : frame))
      } else if ((key === "Delete" || key === "Backspace") && clip) {
        e.preventDefault()
        removeClip(clip.id)
      } else if (mod && (key === "z" || key === "Z")) {
        e.preventDefault()
        if (e.shiftKey) tl.redo()
        else tl.undo()
      } else if (mod && (key === "y" || key === "Y")) {
        e.preventDefault()
        tl.redo()
      } else if (mod && e.shiftKey && (key === "d" || key === "D") && clip) {
        e.preventDefault()
        split(clip, player.time)
      } else if (mod && (key === "d" || key === "D") && clip) {
        e.preventDefault()
        duplicate(clip)
      } else if (key === "[" && clip && !mod) {
        e.preventDefault()
        if (e.altKey) trimAt(clip, "in", player.time)
        else moveTo(clip, player.time)
      } else if (key === "]" && clip && !mod) {
        e.preventDefault()
        if (e.altKey) trimAt(clip, "out", player.time)
        else moveTo(clip, player.time - clipLength(clip))
      } else if ((key === "+" || key === "=") && !mod) {
        setZoom((z) => clamp((z ?? fit) * 1.4, 4, 600))
      } else if (key === "-" && !mod) {
        setZoom((z) => clamp((z ?? fit) / 1.4, 4, 600))
      } else if (key === "Escape") {
        setSelected(null)
      }
    }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [clips, duplicate, fit, moveTo, player, removeClip, selected, split, timeline, tl, trimAt])

  /* ---------- règle : lecture à la souris ---------- */

  const scrubFrom = (e: React.PointerEvent) => {
    const lane = (e.currentTarget as HTMLElement).getBoundingClientRect()
    const at = (x: number) => clamp((x - lane.left) / pps, 0, timeline.total)
    ;(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId)
    player.seek(at(e.clientX))
    const move = (ev: PointerEvent) => player.seek(at(ev.clientX))
    const up = () => {
      window.removeEventListener("pointermove", move)
      window.removeEventListener("pointerup", up)
    }
    window.addEventListener("pointermove", move)
    window.addEventListener("pointerup", up)
  }

  /* ---------- import de sons ---------- */

  const importFile = async (file: File, track: AudioTrackId, at: number) => {
    setImporting(track)
    setImportError(null)
    try {
      const form = new FormData()
      form.set("project", p.id)
      form.set("track", track)
      form.set("at", String(round(at)))
      form.set("duration", String(await audioDuration(file)))
      form.set("file", file)
      const response = await fetch("/api/film-audio", { method: "POST", body: form })
      const data = (await response.json().catch(() => ({}))) as { ok?: boolean; error?: string; clipId?: string }
      if (!response.ok || !data.ok) throw new Error(data.error ?? `Envoi refusé (${response.status})`)
      await ctx.reload()
      if (data.clipId) setSelected(data.clipId)
    } catch (caught) {
      setImportError(caught instanceof Error ? caught.message : String(caught))
    } finally {
      setImporting(null)
    }
  }

  const pickFile = (track: AudioTrackId) => {
    importTrack.current = track
    fileInput.current?.click()
  }

  /* ---------- rendu ---------- */

  const step = niceStep(pps)
  const ticks: number[] = []
  for (let t = 0; t <= contentEnd + step; t += step) ticks.push(round(t, 3))
  const minor = step / 5
  const keyframeOf = (shotId: string) => {
    const jobs = p.jobs.filter((j) => j.key === `keyframe:${shotId}` && !j.dismissed && j.status === "completed")
    return jobSrc(p, jobs.at(-1))
  }

  return (
    <section className="fs-panel overflow-hidden" aria-label="Timeline">
      {/* barre d'outils */}
      <div className="flex flex-wrap items-center gap-2 border-b border-[var(--fs-line)] px-4 py-2.5">
        <h2 className="fs-h2 mr-2">Timeline</h2>
        <CurrentTime player={player} total={timeline.total} />
        <div className="ml-auto flex flex-wrap items-center gap-1.5">
          {tl.saving ? <span className="fs-tc flex items-center gap-1.5"><Spinner /> Enregistrement…</span> : <span className="fs-tc">Enregistré</span>}
          <IconBtn label="Annuler (Ctrl+Z)" disabled={!tl.canUndo} onClick={tl.undo}><Undo2 /></IconBtn>
          <IconBtn label="Rétablir (Ctrl+Maj+Z)" disabled={!tl.canRedo} onClick={tl.redo}><Redo2 /></IconBtn>
          <span className="mx-1 h-5 w-px bg-[var(--fs-line)]" />
          <IconBtn label={magnet ? "Magnétisme activé (Alt pour l’ignorer)" : "Magnétisme désactivé"} on={magnet} onClick={() => setMagnet(!magnet)}><Magnet /></IconBtn>
          <IconBtn label="Dézoomer (-)" onClick={() => setZoom(clamp(pps / 1.4, 4, 600))}><ZoomOut /></IconBtn>
          <input aria-label="Zoom" type="range" min={0} max={100} className="w-24 accent-[var(--fs-accent)]"
            value={Math.round((Math.log(pps / 4) / Math.log(150)) * 100)}
            onChange={(e) => setZoom(4 * Math.pow(150, Number(e.target.value) / 100))} />
          <IconBtn label="Zoomer (+)" onClick={() => setZoom(clamp(pps * 1.4, 4, 600))}><ZoomIn /></IconBtn>
          <IconBtn label="Ajuster à la fenêtre" on={zoom === null} onClick={() => setZoom(null)}><Maximize2 /></IconBtn>
          <span className="mx-1 h-5 w-px bg-[var(--fs-line)]" />
          <div className="relative">
            <IconBtn label="Raccourcis clavier" on={help} onClick={() => setHelp(!help)}><Keyboard /></IconBtn>
            {help ? <Shortcuts onClose={() => setHelp(false)} /> : null}
          </div>
        </div>
      </div>

      {tl.error ? <div className="px-4 pt-3"><Banner tone="error">{tl.error}</Banner></div> : null}
      {importError ? <div className="px-4 pt-3"><Banner tone="error">{importError}</Banner></div> : null}

      <input ref={fileInput} type="file" accept="audio/*,.wav,.mp3,.ogg,.flac,.m4a" className="hidden"
        onChange={(e) => {
          const file = e.target.files?.[0]
          e.target.value = ""
          if (file) void importFile(file, importTrack.current, player.time)
        }} />

      {timeline.shots.length === 0 ? (
        <p className="px-5 py-6 text-[13px] fs-dim">La timeline se remplit dès qu’un plan vidéo est rendu.</p>
      ) : (
        <div ref={scroller} className="relative overflow-x-auto overscroll-x-contain"
          onWheel={(e) => {
            if (!(e.ctrlKey || e.metaKey)) return
            e.preventDefault()
            setZoom(clamp(pps * (e.deltaY < 0 ? 1.15 : 1 / 1.15), 4, 600))
          }}>
          <div ref={lanesRef} className="relative select-none" style={{ width: HEAD_W + laneW }}>
            {/* règle */}
            <Row head={<div className="fs-tc px-3">24 i/s · {smpte(timeline.total)}</div>} height={RULER_H}>
              <div className="absolute inset-0 cursor-col-resize bg-[var(--fs-panel-2)]" onPointerDown={scrubFrom}>
                {ticks.map((t) => (
                  <div key={t} className="absolute top-0 h-full" style={{ left: t * pps }}>
                    <div className="h-full w-px bg-[var(--fs-line-2)]" />
                    <span className="fs-mono absolute left-1 top-1 text-[10px] text-[var(--fs-dim)]">{shortTc(t)}</span>
                  </div>
                ))}
                {minor * pps >= 8
                  ? ticks.flatMap((t) => [1, 2, 3, 4].map((k) => (
                      <div key={`${t}-${k}`} className="absolute bottom-0 h-2 w-px bg-[var(--fs-line)]" style={{ left: (t + k * minor) * pps }} />
                    )))
                  : null}
                {/* zone du film (au-delà : rien n'est exporté) */}
                <div className="absolute bottom-0 h-[3px] bg-[var(--fs-accent)] opacity-60" style={{ left: 0, width: timeline.total * pps }} />
              </div>
            </Row>

            {/* V1 : plans */}
            <Row height={V_H} head={
              <TrackHead code="V1" name="Plans" sub="son des vidéos" mix={mix.original}
                onMix={(patch) => setTrackMix("original", patch)} />
            }>
              {timeline.shots.map((s) => {
                const thumb = keyframeOf(s.shotId)
                return (
                  <button key={s.shotId} type="button" title={`Plan ${s.index} · ${s.duration.toFixed(2)} s — clic : aller au début du plan`}
                    className="absolute top-1 bottom-1 overflow-hidden rounded-[6px] border border-[var(--fs-line-2)] bg-[var(--fs-panel-3)] text-left"
                    style={{
                      left: s.start * pps + 1,
                      width: Math.max(4, s.duration * pps - 2),
                      backgroundImage: thumb ? `linear-gradient(to bottom, rgba(0,0,0,.15), rgba(0,0,0,.65)), url("${thumb}")` : undefined,
                      backgroundSize: "auto 100%",
                      backgroundRepeat: "repeat-x",
                    }}
                    onClick={() => player.seek(s.start)}>
                    <span className="fs-mono absolute bottom-1 left-1.5 text-[10.5px] text-white/90 drop-shadow">P{s.index} · {s.duration.toFixed(1)} s</span>
                  </button>
                )
              })}
            </Row>

            {/* A1 à A4 */}
            {AUDIO_TRACKS.map((track) => (
              <Row key={track} height={A_H} head={
                <TrackHead code={AUDIO_TRACK_LABELS[track].code} name={AUDIO_TRACK_LABELS[track].name} color={TRACK_COLORS[track]}
                  mix={mix.tracks[track]} onMix={(patch) => setTrackMix(track, patch)}
                  onImport={() => pickFile(track)} importing={importing === track} lockable />
              }>
                <div className="absolute inset-0"
                  onPointerDown={(e) => { if (e.target === e.currentTarget) setSelected(null) }}
                  onDragOver={(e) => { if (e.dataTransfer.types.includes("Files")) e.preventDefault() }}
                  onDrop={(e) => {
                    const file = e.dataTransfer.files?.[0]
                    if (!file) return
                    e.preventDefault()
                    const lane = e.currentTarget.getBoundingClientRect()
                    void importFile(file, track, Math.max(0, (e.clientX - lane.left) / pps))
                  }} />
                {placed.filter(({ clip }) => (drag?.id === clip.id ? drag.preview.track : clip.track) === track).map(({ clip, start }) => {
                  if (start === null) return null
                  const live = drag?.id === clip.id ? drag.preview : null
                  const s = live?.start ?? start
                  const c = live ? { ...clip, ...live } : clip
                  const len = clipLength(c)
                  const color = TRACK_COLORS[track]
                  const muted = mix.tracks[clip.track].muted
                  const isSel = selected === clip.id
                  return (
                    <div key={clip.id}
                      className="group absolute top-1 bottom-1 overflow-hidden rounded-[5px] border"
                      style={{
                        left: s * pps,
                        width: Math.max(6, len * pps),
                        background: `color-mix(in srgb, ${color} ${isSel ? 30 : 18}%, var(--fs-panel))`,
                        borderColor: isSel ? "#fff" : `color-mix(in srgb, ${color} 70%, transparent)`,
                        opacity: muted ? 0.45 : 1,
                        cursor: mix.tracks[clip.track].locked ? "not-allowed" : "grab",
                        zIndex: isSel || live ? 3 : 1,
                      }}
                      title={`${clip.label}\n${smpte(s)} → ${smpte(s + len)} · ${len.toFixed(2)} s · ${gainDb(clip.volume)}`}
                      onPointerDown={(e) => startDrag(e, clip, "move")}
                      onPointerMove={onDragMove}
                      onPointerUp={endDrag}
                      onPointerCancel={endDrag}
                      onDoubleClick={() => player.seek(s)}>
                      <Waveform src={mediaSrc(p.id, clip.file)} trimIn={c.trimIn} length={len} color={color} />
                      {/* fondus */}
                      {c.fadeIn > 0 ? <svg className="pointer-events-none absolute inset-y-0 left-0 h-full" style={{ width: c.fadeIn * pps }} viewBox="0 0 1 1" preserveAspectRatio="none"><path d="M0 0 L1 0 L0 1 Z" fill="rgba(0,0,0,.45)" /></svg> : null}
                      {c.fadeOut > 0 ? <svg className="pointer-events-none absolute inset-y-0 right-0 h-full" style={{ width: c.fadeOut * pps }} viewBox="0 0 1 1" preserveAspectRatio="none"><path d="M0 0 L1 0 L1 1 Z" fill="rgba(0,0,0,.45)" /></svg> : null}
                      <span className="pointer-events-none absolute left-1.5 right-1.5 top-0.5 truncate text-[10.5px] font-medium" style={{ color }}>{clip.label}</span>
                      {/* poignées */}
                      <span className="absolute inset-y-0 left-0 w-[6px] cursor-ew-resize hover:bg-white/25" onPointerDown={(e) => startDrag(e, clip, "trim-l")} />
                      <span className="absolute inset-y-0 right-0 w-[6px] cursor-ew-resize hover:bg-white/25" onPointerDown={(e) => startDrag(e, clip, "trim-r")} />
                      <span title="Fondu d’entrée" className="absolute top-0 h-[9px] w-[9px] cursor-ew-resize rounded-sm bg-white/70 opacity-0 group-hover:opacity-100" style={{ left: Math.max(6, c.fadeIn * pps - 4) }} onPointerDown={(e) => startDrag(e, clip, "fade-in")} />
                      <span title="Fondu de sortie" className="absolute top-0 h-[9px] w-[9px] cursor-ew-resize rounded-sm bg-white/70 opacity-0 group-hover:opacity-100" style={{ right: Math.max(6, c.fadeOut * pps - 4) }} onPointerDown={(e) => startDrag(e, clip, "fade-out")} />
                    </div>
                  )
                })}
              </Row>
            ))}

            {/* limites des plans, repère de magnétisme, tête de lecture */}
            <div className="pointer-events-none absolute inset-y-0" style={{ left: HEAD_W, width: laneW }}>
              {timeline.shots.slice(1).map((s) => (
                <div key={s.shotId} className="absolute bottom-0 w-px bg-white/10" style={{ left: s.start * pps, top: RULER_H }} />
              ))}
              <div className="absolute bottom-0 w-px bg-white/30" style={{ left: timeline.total * pps, top: RULER_H }} />
              {drag?.snap !== null && drag?.snap !== undefined ? <div className="absolute inset-y-0 w-px bg-[var(--fs-info)]" style={{ left: drag.snap * pps }} /> : null}
            </div>
            <Playhead player={player} pps={pps} scroller={scroller} />
          </div>
        </div>
      )}

      {orphans.length > 0 ? (
        <div className="border-t border-[var(--fs-line)] px-4 py-3">
          <Banner tone="warn">
            <b>{orphans.length} clip{orphans.length > 1 ? "s" : ""} hors montage</b> : accroché{orphans.length > 1 ? "s" : ""} à un plan qui n’a pas encore de prise vidéo. {orphans.length > 1 ? "Ils réapparaîtront" : "Il réapparaîtra"} dès que le plan sera rendu.
            <span className="mt-2 flex flex-wrap gap-1.5">
              {orphans.map((c) => (
                <button key={c.id} className="fs-btn fs-btn-sm fs-btn-ghost" onClick={() => removeClip(c.id)} title="Supprimer ce clip"><Trash2 /> {c.label}</button>
              ))}
            </span>
          </Banner>
        </div>
      ) : null}

      {sel ? (
        <ClipInspector key={sel.id} ctx={ctx} clip={sel} timeline={timeline} player={player}
          onPatch={(patch, coalesce) => patchClip(sel.id, patch, coalesce)}
          onPlace={(start, anchored) => patchClip(sel.id, anchored ? anchorAt(round(start), timeline) : { shotId: null, offset: round(start) })}
          onDelete={() => removeClip(sel.id)}
          onDuplicate={() => duplicate(sel)}
          onSplit={() => split(sel, player.time)}
          onTrim={(side) => trimAt(sel, side, player.time)}
          onClose={() => setSelected(null)} />
      ) : (
        <p className="border-t border-[var(--fs-line)] px-4 py-2.5 text-[12px] fs-faint">
          Clique un clip pour le régler · glisse-le pour le déplacer (verticalement : changer de piste) · tire ses bords pour le couper · coins du haut : fondus · glisse un fichier audio sur une piste pour l’importer.
        </p>
      )}
    </section>
  )
}

/* ------------------------------------------------------------------ */

function Row({ head, height, children }: { head: ReactNode; height: number; children: ReactNode }) {
  return (
    <div className="flex border-b border-[var(--fs-line)]" style={{ height }}>
      <div className="sticky left-0 z-[5] flex shrink-0 items-center border-r border-[var(--fs-line)] bg-[var(--fs-panel)]" style={{ width: HEAD_W }}>
        {head}
      </div>
      <div className="relative flex-1">{children}</div>
    </div>
  )
}

function IconBtn({ label, onClick, disabled, on, children }: { label: string; onClick: () => void; disabled?: boolean; on?: boolean; children: ReactNode }) {
  return (
    <button type="button" className="fs-btn fs-btn-sm fs-btn-ghost !px-2" aria-label={label} title={label} disabled={disabled} onClick={onClick}
      style={on ? { color: "var(--fs-accent)", borderColor: "var(--fs-accent)" } : undefined}>
      {children}
    </button>
  )
}

function TrackHead({
  code,
  name,
  sub,
  color,
  mix,
  onMix,
  onImport,
  importing,
  lockable,
}: {
  code: string
  name: string
  sub?: string
  color?: string
  mix: AudioTrackMix
  onMix: (patch: Partial<AudioTrackMix>) => void
  onImport?: () => void
  importing?: boolean
  lockable?: boolean
}) {
  return (
    <div className="grid w-full gap-1 px-2.5">
      <div className="flex items-center gap-1.5">
        <span className="fs-mono rounded-[4px] px-1 text-[10.5px] font-semibold" style={{ background: color ? `color-mix(in srgb, ${color} 25%, transparent)` : "var(--fs-panel-3)", color: color ?? "var(--fs-text)" }}>{code}</span>
        <span className="truncate text-[12px] font-medium">{name}</span>
        {sub ? <span className="truncate text-[10.5px] fs-faint">{sub}</span> : null}
        <span className="ml-auto flex items-center gap-0.5">
          <button type="button" className="grid h-5 w-5 place-items-center rounded text-[10px] font-bold" title={mix.muted ? "Réactiver la piste" : "Couper la piste (muet)"}
            style={{ background: mix.muted ? "var(--fs-rec)" : "var(--fs-panel-3)", color: mix.muted ? "#fff" : "var(--fs-dim)" }}
            onClick={() => onMix({ muted: !mix.muted })}>
            {mix.muted ? <VolumeX className="h-3 w-3" /> : <Volume2 className="h-3 w-3" />}
          </button>
          <button type="button" className="grid h-5 w-5 place-items-center rounded text-[10px] font-bold" title="Solo : n’écouter que cette piste"
            style={{ background: mix.solo ? "var(--fs-accent)" : "var(--fs-panel-3)", color: mix.solo ? "var(--fs-accent-ink)" : "var(--fs-dim)" }}
            onClick={() => onMix({ solo: !mix.solo })}>S</button>
          {lockable ? (
            <button type="button" className="grid h-5 w-5 place-items-center rounded" title={mix.locked ? "Déverrouiller la piste" : "Verrouiller la piste"}
              style={{ background: "var(--fs-panel-3)", color: mix.locked ? "var(--fs-accent)" : "var(--fs-dim)" }}
              onClick={() => onMix({ locked: !mix.locked })}>
              {mix.locked ? <Lock className="h-3 w-3" /> : <LockOpen className="h-3 w-3" />}
            </button>
          ) : null}
          {onImport ? (
            <button type="button" className="grid h-5 w-5 place-items-center rounded" title="Importer un son sur cette piste (à la tête de lecture)"
              style={{ background: "var(--fs-panel-3)", color: "var(--fs-dim)" }} onClick={onImport} disabled={importing}>
              {importing ? <Spinner className="h-3 w-3" /> : <Plus className="h-3 w-3" />}
            </button>
          ) : null}
        </span>
      </div>
      <label className="flex items-center gap-1.5" title={`Volume de la piste : ${gainDb(mix.volume)}`}>
        <input type="range" min={0} max={200} step={1} value={Math.round(mix.volume * 100)} aria-label={`Volume ${name}`}
          className="h-1 flex-1 accent-[var(--fs-accent)]"
          onChange={(e) => onMix({ volume: Number(e.target.value) / 100 })} />
        <span className="fs-mono w-[52px] text-right text-[10px] fs-dim">{gainDb(mix.volume)}</span>
      </label>
    </div>
  )
}

function CurrentTime({ player, total }: { player: TimelinePlayer; total: number }) {
  const t = useSyncExternalStore(player.subscribe, player.getTime, () => 0)
  return (
    <span className="fs-mono text-[15px] tracking-tight text-[var(--fs-info)]" title="Tête de lecture / durée du film">
      {smpte(t)} <span className="text-[12px] fs-faint">/ {smpte(total)}</span>
    </span>
  )
}

function Playhead({ player, pps, scroller }: { player: TimelinePlayer; pps: number; scroller: React.RefObject<HTMLDivElement | null> }) {
  const t = useSyncExternalStore(player.subscribe, player.getTime, () => 0)
  const playing = useSyncExternalStore(player.subscribe, player.getPlaying, () => false)
  const x = HEAD_W + t * pps
  useEffect(() => {
    const el = scroller.current
    if (!el || !playing) return
    if (x > el.scrollLeft + el.clientWidth - 40) el.scrollTo({ left: x - HEAD_W - 40 })
    else if (x < el.scrollLeft + HEAD_W) el.scrollTo({ left: Math.max(0, x - HEAD_W - 40) })
  }, [x, playing, scroller])
  return (
    <div className="pointer-events-none absolute inset-y-0 z-[4]" style={{ transform: `translateX(${x}px)` }}>
      <div className="absolute top-0 h-[12px] w-[13px] -translate-x-1/2 bg-[var(--fs-accent)]" style={{ clipPath: "polygon(0 0, 100% 0, 100% 55%, 50% 100%, 0 55%)" }} />
      <div className="absolute inset-y-0 w-px bg-[var(--fs-accent)]" />
    </div>
  )
}

function Shortcuts({ onClose }: { onClose: () => void }) {
  const rows: Array<[string, string]> = [
    ["Espace", "Lecture / pause"],
    ["← / →", "Image précédente / suivante (Maj : 1 s)"],
    ["Pg↑ / Pg↓", "Plan précédent / suivant"],
    ["Début / Fin", "Début / fin du film"],
    ["Alt + ← / →", "Décaler le clip d’une image (Maj : 10)"],
    ["[ / ]", "Caler le début / la fin du clip sur la tête de lecture"],
    ["Alt + [ / ]", "Couper le début / la fin à la tête de lecture"],
    ["Ctrl + Maj + D", "Scinder le clip à la tête de lecture"],
    ["Ctrl + D", "Dupliquer le clip"],
    ["Suppr", "Supprimer le clip"],
    ["Ctrl + Z / Ctrl + Maj + Z", "Annuler / rétablir"],
    ["+ / − · Ctrl + molette", "Zoom"],
    ["Alt en glissant", "Ignorer le magnétisme"],
  ]
  return (
    <div className="absolute right-0 top-9 z-30 w-[360px] rounded-[10px] border border-[var(--fs-line-2)] bg-[var(--fs-panel-2)] p-3 shadow-2xl" role="dialog" aria-label="Raccourcis clavier">
      <div className="mb-2 flex items-center justify-between">
        <span className="fs-h3">Raccourcis (comme After Effects)</span>
        <button className="fs-btn fs-btn-sm fs-btn-ghost" onClick={onClose}>Fermer</button>
      </div>
      <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-[12px]">
        {rows.map(([k, v]) => (
          <div key={k} className="contents">
            <dt className="fs-mono text-[11px] text-[var(--fs-accent)]">{k}</dt>
            <dd className="fs-dim">{v}</dd>
          </div>
        ))}
      </dl>
    </div>
  )
}

/* ------------------------------------------------------------------ */
/* Inspecteur du clip sélectionné                                      */
/* ------------------------------------------------------------------ */

function NumField({ label, value, onCommit, step = 0.04, min, max, suffix = "s" }: {
  label: string
  value: number
  onCommit: (v: number) => void
  step?: number
  min?: number
  max?: number
  suffix?: string
}) {
  const [text, setText] = useState<string | null>(null)
  const commit = () => {
    if (text === null) return
    const v = Number(text.replace(",", "."))
    setText(null)
    if (Number.isFinite(v)) onCommit(clamp(v, min ?? -Infinity, max ?? Infinity))
  }
  return (
    <label className="grid gap-1">
      <span className="fs-label">{label}</span>
      <span className="flex items-center gap-1">
        <input className="fs-input fs-input-sm fs-mono text-[12px]" style={{ width: 92 }} inputMode="decimal" step={step}
          value={text ?? String(round(value, 2))}
          onChange={(e) => setText(e.target.value)}
          onBlur={commit}
          onKeyDown={(e) => {
            if (e.key === "Enter") (e.target as HTMLInputElement).blur()
            if (e.key === "Escape") setText(null)
          }} />
        <span className="text-[11px] fs-faint">{suffix}</span>
      </span>
    </label>
  )
}

function ClipInspector({
  ctx,
  clip,
  timeline,
  player,
  onPatch,
  onPlace,
  onDelete,
  onDuplicate,
  onSplit,
  onTrim,
  onClose,
}: {
  ctx: Ctx
  clip: AudioClip
  timeline: Timeline
  player: TimelinePlayer
  onPatch: (patch: Partial<AudioClip>, coalesce?: string) => void
  onPlace: (start: number, anchored: boolean) => void
  onDelete: () => void
  onDuplicate: () => void
  onSplit: () => void
  onTrim: (side: "in" | "out") => void
  onClose: () => void
}) {
  const p = ctx.view.project
  const start = clipStart(clip, timeline)
  const len = clipLength(clip)
  const shot = timeline.shots.find((s) => s.shotId === clip.shotId)
  const [label, setLabel] = useState(clip.label)
  const running = ctx.view.voiceRun.running
  return (
    <div className="grid gap-3 border-t border-[var(--fs-line)] bg-[var(--fs-panel-2)] px-4 py-3">
      <div className="flex flex-wrap items-center gap-2">
        <AudioLines className="h-4 w-4" style={{ color: TRACK_COLORS[clip.track] }} />
        <input className="fs-input fs-input-sm text-[13px]" style={{ width: "auto", flex: "1 1 260px", minWidth: 200 }} value={label} aria-label="Nom du clip"
          onChange={(e) => setLabel(e.target.value)}
          onBlur={() => label.trim() && label !== clip.label && onPatch({ label: label.trim().slice(0, 160) })} />
        <select className="fs-select fs-select-sm text-[12px]" style={{ width: "auto" }} value={clip.track} aria-label="Piste"
          onChange={(e) => onPatch({ track: e.target.value as AudioTrackId })}>
          {AUDIO_TRACKS.map((t) => <option key={t} value={t}>{AUDIO_TRACK_LABELS[t].code} · {AUDIO_TRACK_LABELS[t].name}</option>)}
        </select>
        <button className="fs-btn fs-btn-sm fs-btn-ghost" onClick={onClose}>Fermer</button>
      </div>
      {clip.line ? <p className="text-[13px]">« {clip.line.text} »</p> : null}
      <div className="flex flex-wrap items-end gap-4">
        <NumField label="Début" value={start ?? 0} onCommit={(v) => onPlace(v, clip.shotId !== null)} />
        <label className="grid gap-1">
          <span className="fs-label">Accroche</span>
          <select className="fs-select fs-select-sm text-[12px]" style={{ width: "auto" }} value={clip.shotId === null ? "fixe" : "plan"}
            onChange={(e) => onPlace(start ?? 0, e.target.value === "plan")}>
            <option value="plan">Suit son plan{shot ? ` (P${shot.index})` : ""}</option>
            <option value="fixe">Position fixe dans le film</option>
          </select>
        </label>
        <NumField label="Coupe début" value={clip.trimIn} min={0} max={clip.duration - clip.trimOut - MIN_LEN}
          onCommit={(v) => {
            const delta = v - clip.trimIn
            onPatch({ trimIn: round(v), offset: round(clip.offset + delta) })
          }} />
        <NumField label="Coupe fin" value={clip.trimOut} min={0} max={clip.duration - clip.trimIn - MIN_LEN} onCommit={(v) => onPatch({ trimOut: round(v) })} />
        <NumField label="Fondu entrée" value={clip.fadeIn} min={0} max={len / 2} onCommit={(v) => onPatch({ fadeIn: round(v, 2) })} />
        <NumField label="Fondu sortie" value={clip.fadeOut} min={0} max={len / 2} onCommit={(v) => onPatch({ fadeOut: round(v, 2) })} />
        <label className="grid min-w-[200px] gap-1">
          <span className="fs-label">Volume · {gainDb(clip.volume)}</span>
          <input type="range" min={0} max={200} value={Math.round(clip.volume * 100)} className="accent-[var(--fs-accent)]"
            onChange={(e) => onPatch({ volume: Number(e.target.value) / 100 }, `vol-${clip.id}`)} />
        </label>
        <span className="fs-tc pb-2">Durée {len.toFixed(2)} s · source {clip.duration.toFixed(2)} s</span>
      </div>
      <div className="flex flex-wrap items-center gap-1.5">
        <button className="fs-btn fs-btn-sm" disabled={start === null} onClick={() => { player.seek(Math.max(0, (start ?? 0) - 0.5)); player.play() }}><Play /> Écouter en contexte</button>
        <button className="fs-btn fs-btn-sm fs-btn-ghost" onClick={onSplit} title="Ctrl+Maj+D"><Scissors /> Scinder à la tête de lecture</button>
        <button className="fs-btn fs-btn-sm fs-btn-ghost" onClick={() => onTrim("in")} title="Alt+[">Couper le début ici</button>
        <button className="fs-btn fs-btn-sm fs-btn-ghost" onClick={() => onTrim("out")} title="Alt+]">Couper la fin ici</button>
        <button className="fs-btn fs-btn-sm fs-btn-ghost" onClick={onDuplicate} title="Ctrl+D"><Copy /> Dupliquer</button>
        {clip.line ? (
          <button className="fs-btn fs-btn-sm fs-btn-ghost" disabled={running || !ctx.view.env.voicestudio.running}
            title={ctx.view.env.voicestudio.running ? "Refaire cette réplique avec VoiceStudio (même place sur la timeline)" : "VoiceStudio n’est pas lancé"}
            onClick={() => ctx.act(() => generateVoices(p.id, [clip.line!.key]), "Nouvelle prise en cours…")}>
            <RefreshCw /> Nouvelle prise
          </button>
        ) : null}
        <a className="fs-btn fs-btn-sm fs-btn-ghost" href={mediaSrc(p.id, clip.file, { download: true })}><Download /> Fichier</a>
        <button className="fs-btn fs-btn-sm fs-btn-ghost ml-auto text-[var(--fs-rec)]" onClick={onDelete} title="Suppr"><Trash2 /> Supprimer</button>
      </div>
    </div>
  )
}

