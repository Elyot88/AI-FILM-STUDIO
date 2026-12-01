import "server-only"

import { randomUUID } from "node:crypto"
import { promises as fs } from "node:fs"
import path from "node:path"
import { z } from "zod"

import { probe, videoDurations } from "./export"
import { replaceFile } from "./fs-retry"
import { MEDIA_DIR, safeName } from "./media"
import {
  allShots,
  AUDIO_TRACKS,
  NARRATOR,
  type AudioClip,
  type AudioTrackId,
  type FilmProject,
  type VoiceCast,
} from "./schema"
import { getProject, logEntry, mutateProject } from "./store"
import { anchorAt, round, timelineOf } from "./timeline"
import { castFor, languageCode, speakerName, voiceLines, type VoiceLine } from "./voices"
import { synthesize, voiceStudioStatus, wavDuration } from "./voicestudio"

/* ---------------- génération des voix (en arrière-plan) ---------------- */

export type VoiceRun = {
  running: boolean
  done: number
  total: number
  current: string | null
  errors: string[]
  finishedAt: string | null
}

const runs = ((globalThis as typeof globalThis & { __voiceRuns?: Map<string, VoiceRun> }).__voiceRuns ??= new Map())

export function voiceRunOf(projectId: string): VoiceRun {
  return runs.get(projectId) ?? { running: false, done: 0, total: 0, current: null, errors: [], finishedAt: null }
}

function clipLabel(project: FilmProject, line: VoiceLine): string {
  const who = speakerName(project.script, line.speaker)
  const text = line.text.length > 48 ? `${line.text.slice(0, 47)}…` : line.text
  return `${who} — ${text}`
}

/**
 * Pose (ou remplace) la voix d'une réplique sur la timeline.
 * Nouvelle prise d'une réplique déjà posée : même place, même volume, nouveau fichier.
 * Première prise : accrochée à son plan, après les répliques déjà posées sur ce plan.
 */
function placeVoice(p: FilmProject, line: VoiceLine, file: string, duration: number): void {
  p.audioClips ??= []
  const existing = p.audioClips.find((c) => c.line?.key === line.key)
  if (existing) {
    existing.file = file
    existing.duration = round(duration)
    existing.trimIn = 0
    existing.trimOut = 0
    existing.label = clipLabel(p, line)
    existing.line = { key: line.key, text: line.text, speaker: line.speaker }
    return
  }
  const sameShot = p.audioClips.filter((c) => c.shotId === line.shotId && c.track === line.track)
  const offset = sameShot.length
    ? Math.max(...sameShot.map((c) => c.offset + Math.max(0, c.duration - c.trimIn - c.trimOut))) + 0.25
    : 0.3
  p.audioClips.push({
    id: `clip-${randomUUID().slice(0, 12)}`,
    track: line.track,
    shotId: line.shotId,
    offset: round(offset),
    file,
    duration: round(duration),
    trimIn: 0,
    trimOut: 0,
    volume: 1,
    fadeIn: 0,
    fadeOut: 0.05,
    label: clipLabel(p, line),
    source: "voicestudio",
    line: { key: line.key, text: line.text, speaker: line.speaker },
    createdAt: new Date().toISOString(),
  })
}

/** Lance la génération des voix (toutes les répliques, ou celles demandées). Renvoie le nombre de répliques. */
export async function startVoiceRun(projectId: string, keys?: string[]): Promise<number> {
  if (voiceRunOf(projectId).running) throw new Error("Des voix sont déjà en cours de génération pour ce film.")
  const project = await getProject(projectId)
  if (!project?.script) throw new Error("Pas encore de scénario : rien à faire dire.")
  const lines = voiceLines(project).filter((l) => l.text && (!keys || keys.includes(l.key)))
  if (lines.length === 0) throw new Error("Aucune réplique à générer.")
  const missing = lines.filter((l) => !l.speaker)
  if (missing.length) throw new Error(`Choisis qui dit la réplique du plan ${missing[0]!.shotIndex} avant de générer.`)
  const status = await voiceStudioStatus(true)
  if (!status.running || status.problem) throw new Error(status.problem ?? "VoiceStudio ne répond pas.")

  const run: VoiceRun = { running: true, done: 0, total: lines.length, current: null, errors: [], finishedAt: null }
  let ok = 0
  runs.set(projectId, run)
  const language = languageCode(project.brief.dialogueLanguage)
  void (async () => {
    for (const line of lines) {
      run.current = `Plan ${line.shotIndex} · ${speakerName(project.script, line.speaker)}`
      try {
        // relire le film : le casting a pu changer pendant la génération
        const fresh = (await getProject(projectId)) ?? project
        const { file, duration } = await synthesize(projectId, `voix-${line.shotId}-${line.key.replace(/^.*:/, "")}`, {
          text: line.text,
          cast: castFor(fresh, line.speaker),
          language,
          direction: line.direction,
        })
        await mutateProject(projectId, (p) => placeVoice(p, line, file, duration))
        ok += 1
      } catch (caught) {
        run.errors.push(`Plan ${line.shotIndex} : ${caught instanceof Error ? caught.message : String(caught)}`)
        // VoiceStudio fermé en cours de route : inutile d'insister sur les répliques suivantes
        if (/ne répond pas|demande une clé/.test(run.errors.at(-1)!)) break
      }
      run.done += 1
    }
    run.running = false
    run.current = null
    run.finishedAt = new Date().toISOString()
    await mutateProject(projectId, (p) => {
      if (ok > 0) logEntry(p, "info", `${ok} voix générée${ok > 1 ? "s" : ""} avec VoiceStudio et posée${ok > 1 ? "s" : ""} sur la timeline.`)
      if (run.errors.length) logEntry(p, "alerte", `Voix : ${run.errors[0]}${run.errors.length > 1 ? ` (+${run.errors.length - 1})` : ""}`)
    }).catch(() => undefined)
  })()
  return lines.length
}

/* ---------------- essai de voix ---------------- */

const CastSchema = z.object({
  voice: z.string().trim().max(200).optional(),
  design: z.string().trim().max(300).optional(),
  notes: z.string().trim().max(500).optional(),
  speed: z.number().min(0.5).max(2).optional(),
  seed: z.number().int().min(0).max(2_147_483_647).optional(),
})

export function parseCast(input: unknown): VoiceCast {
  const parsed = CastSchema.safeParse(input)
  if (!parsed.success) throw new Error("Réglages de voix invalides.")
  return parsed.data
}

/** Fait dire une réplique d'essai (sa première réplique du film, sinon une phrase type). */
export async function previewVoice(projectId: string, speaker: string, cast: VoiceCast): Promise<string> {
  const project = await getProject(projectId)
  if (!project?.script) throw new Error("Film introuvable.")
  if (speaker !== NARRATOR && !project.script.characters.some((c) => c.id === speaker)) throw new Error("Personnage inconnu.")
  const first = voiceLines(project).find((l) => l.speaker === speaker && l.text)
  const lang = languageCode(project.brief.dialogueLanguage)
  const name = speakerName(project.script, speaker)
  const text = first?.text ?? (lang === "fr" || !lang ? `Bonjour, je suis ${name}. Voici ma voix pour ce film.` : `Hello, I am ${name}. This is my voice for the film.`)
  const dir = path.join(MEDIA_DIR, safeName(projectId))
  const prefix = `voix-essai-${safeName(speaker)}-`
  const old = await fs.readdir(dir).catch(() => [] as string[])
  const { file } = await synthesize(projectId, `voix-essai-${speaker}`, { text, cast, language: lang, direction: first?.direction })
  await Promise.all(old.filter((f) => f.startsWith(prefix) && f !== file).map((f) => fs.rm(path.join(dir, f), { force: true })))
  return file
}

/* ---------------- sons importés (ambiance, musique, voix enregistrée) ---------------- */

export const MAX_AUDIO_BYTES = 200 * 1024 * 1024

export function audioType(bytes: Uint8Array): "wav" | "mp3" | "ogg" | "flac" | "m4a" | null {
  const head = Buffer.from(bytes.slice(0, 12)).toString("latin1")
  if (head.startsWith("RIFF") && head.slice(8, 12) === "WAVE") return "wav"
  if (head.startsWith("ID3") || (bytes[0] === 0xff && ((bytes[1] ?? 0) & 0xe0) === 0xe0)) return "mp3"
  if (head.startsWith("OggS")) return "ogg"
  if (head.startsWith("fLaC")) return "flac"
  if (head.slice(4, 8) === "ftyp") return "m4a"
  return null
}

export async function importAudio(
  projectId: string,
  track: string,
  bytes: Uint8Array,
  originalName: string,
  at: number,
  clientDuration: number
): Promise<{ clipId: string }> {
  if (!(AUDIO_TRACKS as readonly string[]).includes(track)) throw new Error("Piste inconnue.")
  if (bytes.length > MAX_AUDIO_BYTES) throw new Error("Fichier trop lourd (200 Mo maximum).")
  const ext = audioType(bytes)
  if (!ext) throw new Error("Format non reconnu : utilise un fichier WAV, MP3, OGG, FLAC ou M4A.")
  const project = await getProject(projectId)
  if (!project) throw new Error("Film introuvable.")

  const dir = path.join(MEDIA_DIR, safeName(projectId))
  await fs.mkdir(dir, { recursive: true })
  const stem = safeName(path.parse(originalName).name).slice(0, 40) || "son"
  const file = `audio-${stem}-${Date.now().toString(36)}.${ext}`
  const temp = path.join(dir, `${file}.part`)
  await fs.writeFile(temp, bytes)
  await replaceFile(temp, path.join(dir, file))

  let duration = ext === "wav" ? (wavDuration(bytes) ?? 0) : 0
  if (!duration) duration = (await probe(path.join(dir, file))).duration
  if (!duration && Number.isFinite(clientDuration) && clientDuration > 0) duration = clientDuration
  if (!duration || duration > 3 * 3600) {
    await fs.rm(path.join(dir, file), { force: true })
    throw new Error("Durée du fichier illisible.")
  }

  const timeline = timelineOf(project, await videoDurations(project))
  const start = Math.max(0, Number.isFinite(at) ? at : 0)
  // la musique garde une position fixe dans le film ; le reste suit son plan
  const anchor = track === "musique" ? { shotId: null, offset: round(start) } : anchorAt(start, timeline)
  const clipId = `clip-${randomUUID().slice(0, 12)}`
  await mutateProject(projectId, (p) => {
    p.audioClips ??= []
    p.audioClips.push({
      id: clipId,
      track: track as AudioTrackId,
      shotId: anchor.shotId,
      offset: anchor.offset,
      file,
      duration: round(duration),
      trimIn: 0,
      trimOut: 0,
      volume: track === "musique" || track === "ambiance" ? 0.6 : 1,
      fadeIn: track === "musique" ? 0.5 : 0,
      fadeOut: track === "musique" ? 1 : 0.05,
      label: path.parse(originalName).name.slice(0, 80) || "Son importé",
      source: "import",
      createdAt: new Date().toISOString(),
    })
    logEntry(p, "info", `Son importé sur la piste ${track} : ${originalName}`)
  })
  return { clipId }
}

/* ---------------- enregistrement de la timeline ---------------- */

const FILE = /^(voix|audio)-[A-Za-z0-9._-]{1,120}\.(wav|mp3|ogg|flac|m4a)$/
const finite = (min: number, max: number) => z.number().finite().min(min).max(max)

const ClipSchema = z.object({
  id: z.string().regex(/^clip-[A-Za-z0-9-]{4,40}$/),
  track: z.enum(AUDIO_TRACKS),
  shotId: z.string().max(64).nullable(),
  offset: finite(-3600, 3 * 3600),
  file: z.string().regex(FILE),
  duration: finite(0.01, 3 * 3600),
  trimIn: finite(0, 3 * 3600),
  trimOut: finite(0, 3 * 3600),
  volume: finite(0, 4),
  fadeIn: finite(0, 60),
  fadeOut: finite(0, 60),
  label: z.string().max(160),
  source: z.enum(["voicestudio", "import"]),
  line: z.object({ key: z.string().max(80), text: z.string().max(4000), speaker: z.string().max(64) }).optional(),
  createdAt: z.string().max(40),
})

const TrackMix = z.object({ volume: finite(0, 4), muted: z.boolean(), solo: z.boolean(), locked: z.boolean().optional() })
const MixSchema = z.object({
  original: TrackMix,
  tracks: z.object(Object.fromEntries(AUDIO_TRACKS.map((t) => [t, TrackMix])) as Record<AudioTrackId, typeof TrackMix>),
})

export const TimelineStateSchema = z.object({
  clips: z.array(ClipSchema).max(1000),
  mix: MixSchema,
  /** clips supprimés dans l'éditeur ; les autres clips absents (ajoutés entre-temps par le serveur) sont gardés */
  removed: z.array(z.string().max(64)).max(1000).optional(),
})

/** Enregistre la timeline (positions, coupes, volumes, pistes). Les fichiers doivent exister dans le dossier du film. */
export async function saveTimelineState(projectId: string, input: unknown): Promise<void> {
  const parsed = TimelineStateSchema.safeParse(input)
  if (!parsed.success) throw new Error("Timeline invalide : modification refusée.")
  const { clips, mix, removed = [] } = parsed.data
  const dir = path.join(MEDIA_DIR, safeName(projectId))
  const present = new Set(await fs.readdir(dir).catch(() => [] as string[]))
  for (const c of clips) {
    if (!present.has(c.file)) throw new Error(`Fichier audio introuvable : ${c.file}`)
    if (c.trimIn + c.trimOut >= c.duration) throw new Error("Un clip ne peut pas être coupé jusqu’à disparaître.")
  }
  if (new Set(clips.map((c) => c.id)).size !== clips.length) throw new Error("Clips en double.")
  await mutateProject(projectId, (p) => {
    const shots = new Set(p.script ? allShots(p.script).map((s) => s.id) : [])
    for (const c of clips) if (c.shotId !== null && !shots.has(c.shotId)) throw new Error("Plan inconnu dans la timeline.")
    const sent = new Set(clips.map((c) => c.id))
    const added = (p.audioClips ?? []).filter((c) => !sent.has(c.id) && !removed.includes(c.id))
    p.audioClips = [...(clips as AudioClip[]), ...added]
    p.audioMix = mix
  })
}
