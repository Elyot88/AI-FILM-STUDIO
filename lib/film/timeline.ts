/**
 * Calcul de la timeline (partagé client / serveur) : position des plans montés et des clips audio.
 * Le film exporté = les plans qui ont une prise vidéo rendue, dans l'ordre du montage.
 */
import { allShots, clipLength, type AudioClip, type FilmProject, type Job } from "./schema"

export const FPS = 24

export type TimelineShot = {
  shotId: string
  index: number
  start: number
  duration: number
  job: Job
}

export type Timeline = { shots: TimelineShot[]; total: number }

/** Ordre de montage (ids de plans), cohérent avec le scénario. */
export function cutOrderOf(project: Pick<FilmProject, "script" | "cutOrder">): string[] {
  if (!project.script) return []
  const ids = allShots(project.script).map((s) => s.id)
  const order = project.cutOrder.filter((id) => ids.includes(id))
  return order.length === ids.length ? order : ids
}

/** Prise retenue d'un plan : la sélection, sinon la première prise terminée. */
export function selectedVideo(project: Pick<FilmProject, "jobs" | "selections">, shotId: string): Job | undefined {
  const done = project.jobs.filter((j) => j.kind === "video" && j.targetId === shotId && j.status === "completed" && j.localFile)
  const id = project.selections[shotId]
  return done.find((j) => j.id === id) ?? done[0]
}

/**
 * Plans montés et leur position. `durations` : durée réelle des fichiers vidéo (shotId -> s),
 * sinon la durée prévue au découpage.
 */
export function timelineOf(project: FilmProject, durations: Record<string, number> = {}): Timeline {
  if (!project.script) return { shots: [], total: 0 }
  const all = allShots(project.script)
  const shots: TimelineShot[] = []
  let t = 0
  for (const shotId of cutOrderOf(project)) {
    const shot = all.find((s) => s.id === shotId)
    const job = selectedVideo(project, shotId)
    if (!shot || !job) continue
    const duration = durations[shotId] && durations[shotId] > 0 ? durations[shotId] : shot.durationSec
    shots.push({ shotId, index: shot.index, start: t, duration, job })
    t += duration
  }
  return { shots, total: t }
}

/** Début absolu d'un clip, ou null s'il est accroché à un plan absent du montage. */
export function clipStart(clip: Pick<AudioClip, "shotId" | "offset">, timeline: Timeline): number | null {
  if (clip.shotId === null) return clip.offset
  const shot = timeline.shots.find((s) => s.shotId === clip.shotId)
  return shot ? shot.start + clip.offset : null
}

/** Accroche une position absolue au plan qui la contient. */
export function anchorAt(start: number, timeline: Timeline): { shotId: string | null; offset: number } {
  if (timeline.shots.length === 0) return { shotId: null, offset: start }
  const shot =
    timeline.shots.find((s) => start >= s.start && start < s.start + s.duration) ??
    (start < 0 ? timeline.shots[0]! : timeline.shots[timeline.shots.length - 1]!)
  return { shotId: shot.shotId, offset: round(start - shot.start) }
}

export function clipEnd(clip: AudioClip, timeline: Timeline): number | null {
  const s = clipStart(clip, timeline)
  return s === null ? null : s + clipLength(clip)
}

export function round(n: number, digits = 3): number {
  const f = 10 ** digits
  return Math.round(n * f) / f
}

/** Timecode façon After Effects : HH:MM:SS:FF (24 i/s). */
export function smpte(seconds: number, fps = FPS): string {
  const neg = seconds < 0
  const frames = Math.round(Math.abs(seconds) * fps)
  const f = frames % fps
  const s = Math.floor(frames / fps)
  const pad = (n: number) => String(n).padStart(2, "0")
  return `${neg ? "-" : ""}${pad(Math.floor(s / 3600))}:${pad(Math.floor(s / 60) % 60)}:${pad(s % 60)}:${pad(f)}`
}

/** Décibels d'un gain linéaire, pour l'affichage. */
export function gainDb(gain: number): string {
  if (gain <= 0.0001) return "−∞ dB"
  const db = 20 * Math.log10(gain)
  return `${db > 0 ? "+" : db < 0 ? "−" : ""}${Math.abs(db).toFixed(1)} dB`
}
