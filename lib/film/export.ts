import "server-only"

import { spawn } from "node:child_process"
import { randomUUID } from "node:crypto"
import { promises as fs } from "node:fs"
import path from "node:path"
import { crc32 } from "node:zlib"

import { EXPORT_DIR, MEDIA_DIR, resolveInside, safeName } from "./media"
import {
  allShots,
  audioMixOf,
  AUDIO_TRACK_LABELS,
  clipLength,
  trackGain,
  type AudioClip,
  type FilmProject,
  type Job,
} from "./schema"
import { logEntry, mutateProject } from "./store"
import { clipStart, cutOrderOf, selectedVideo, smpte, timelineOf, type Timeline } from "./timeline"

/* ---------------- outils ---------------- */

export function ffmpegPath(): string {
  return process.env.STUDIO_FFMPEG_PATH?.trim() || "ffmpeg"
}

function ffprobePath(): string {
  const ff = ffmpegPath()
  if (ff === "ffmpeg") return "ffprobe"
  const dir = path.dirname(ff)
  const ext = path.extname(ff)
  return path.join(dir, `ffprobe${ext}`)
}

function run(cmd: string, args: string[]): Promise<{ code: number; stdout: string; stderr: string }> {
  return new Promise((resolve, reject) => {
    // Tableau d'arguments, pas de shell : espaces et accents sûrs sous Windows.
    const child = spawn(cmd, args, { windowsHide: true })
    let stdout = ""
    let stderr = ""
    child.stdout.on("data", (d: Buffer) => (stdout += d.toString()))
    child.stderr.on("data", (d: Buffer) => {
      stderr += d.toString()
      if (stderr.length > 20000) stderr = stderr.slice(-20000)
    })
    child.on("error", reject)
    child.on("close", (code) => resolve({ code: code ?? 1, stdout, stderr }))
  })
}

export async function ffmpegAvailable(): Promise<boolean> {
  try {
    return (await run(ffmpegPath(), ["-version"])).code === 0
  } catch {
    return false
  }
}

export async function probe(file: string): Promise<{ duration: number; hasAudio: boolean }> {
  try {
    const r = await run(ffprobePath(), [
      "-v", "error",
      "-show_entries", "format=duration:stream=codec_type",
      "-of", "json",
      file,
    ])
    const data = JSON.parse(r.stdout) as {
      format?: { duration?: string }
      streams?: Array<{ codec_type?: string }>
    }
    return {
      duration: Number(data.format?.duration) || 0,
      hasAudio: Boolean(data.streams?.some((s) => s.codec_type === "audio")),
    }
  } catch {
    return { duration: 0, hasAudio: false }
  }
}

/* ---------------- montage ---------------- */

export type CutItem = { shotId: string; index: number; job: Job; file: string }

/** Plans retenus (prise sélectionnée, sinon la première prise rendue), dans l'ordre de montage. */
export function cutList(project: FilmProject): CutItem[] {
  return timelineOf(project).shots
    .filter((s) => s.job.localFile)
    .map((s) => ({
      shotId: s.shotId,
      index: s.index,
      job: s.job,
      file: resolveInside(MEDIA_DIR, safeName(project.id), s.job.localFile!),
    }))
}

/* ---------------- durées réelles des plans ---------------- */

const durationCache = ((globalThis as typeof globalThis & { __videoDurations?: Map<string, number> }).__videoDurations ??= new Map())

/** Durée réelle (ffprobe) de la prise retenue de chaque plan monté : shotId -> secondes. */
export async function videoDurations(project: FilmProject): Promise<Record<string, number>> {
  const out: Record<string, number> = {}
  for (const shotId of cutOrderOf(project)) {
    const job = selectedVideo(project, shotId)
    if (!job?.localFile) continue
    let file: string
    try {
      file = resolveInside(MEDIA_DIR, safeName(project.id), job.localFile)
    } catch {
      continue
    }
    const stat = await fs.stat(file).catch(() => null)
    if (!stat) continue
    const key = `${file}|${stat.mtimeMs}|${stat.size}`
    let duration = durationCache.get(key)
    if (duration === undefined) {
      duration = (await probe(file)).duration
      if (duration > 0) durationCache.set(key, duration)
    }
    if (duration > 0) out[shotId] = duration
  }
  return out
}

/* ---------------- pistes audio (voix, ambiance, musique) ---------------- */

type MixClip = { clip: AudioClip; file: string; start: number; trimIn: number; length: number; gain: number }

/** Clips audibles, recalés dans la durée du film. */
async function mixClips(project: FilmProject, timeline: Timeline): Promise<MixClip[]> {
  const mix = audioMixOf(project)
  const out: MixClip[] = []
  for (const clip of project.audioClips ?? []) {
    const gain = clip.volume * trackGain(mix, clip.track)
    let start = clipStart(clip, timeline)
    if (gain <= 0.0001 || start === null) continue
    let trimIn = clip.trimIn
    let length = clipLength(clip)
    if (start < 0) {
      trimIn -= start
      length += start
      start = 0
    }
    length = Math.min(length, timeline.total - start)
    if (length <= 0.02) continue
    let file: string
    try {
      file = resolveInside(MEDIA_DIR, safeName(project.id), clip.file)
      await fs.access(file)
    } catch {
      continue
    }
    out.push({ clip, file, start, trimIn, length, gain })
  }
  return out
}

const num = (n: number) => (Math.round(n * 1000) / 1000).toString()

/** Filtres FFmpeg d'un clip : coupe, fondus, gain, puis décalage à sa place dans le film. */
function clipFilter(input: number, c: MixClip, label: string): string {
  const fadeIn = Math.min(c.clip.fadeIn, c.length / 2)
  const fadeOut = Math.min(c.clip.fadeOut, c.length / 2)
  const ms = Math.round(c.start * 1000)
  return [
    `[${input}:a]atrim=start=${num(c.trimIn)}:duration=${num(c.length)}`,
    "asetpts=PTS-STARTPTS",
    "aresample=48000",
    "aformat=sample_fmts=fltp:channel_layouts=stereo",
    `volume=${num(c.gain)}`,
    ...(fadeIn > 0.005 ? [`afade=t=in:st=0:d=${num(fadeIn)}`] : []),
    ...(fadeOut > 0.005 ? [`afade=t=out:st=${num(c.length - fadeOut)}:d=${num(fadeOut)}`] : []),
    `adelay=${ms}|${ms}[${label}]`,
  ].join(",")
}

function ffmpegError(stderr: string): Error {
  const tail = stderr.split("\n").slice(-6).join(" ")
  if (/normalize/i.test(stderr) && /amix|option/i.test(stderr))
    return new Error("Ta version de FFmpeg est trop ancienne pour mixer les voix (FFmpeg 4.4 ou plus récent requis) : winget upgrade Gyan.FFmpeg")
  return new Error(`FFmpeg a échoué : ${tail}`)
}

function frameSize(format: FilmProject["brief"]["format"]): { w: number; h: number } {
  if (format === "9:16") return { w: 1080, h: 1920 }
  if (format === "2.39:1") return { w: 1920, h: 804 }
  return { w: 1920, h: 1080 }
}

export async function renderFilm(project: FilmProject): Promise<string> {
  const items = cutList(project)
  if (items.length === 0) throw new Error("Aucun plan vidéo retenu à monter.")
  if (!(await ffmpegAvailable()))
    throw new Error("FFmpeg introuvable : installe-le (winget install Gyan.FFmpeg) ou renseigne STUDIO_FFMPEG_PATH.")

  const { w, h } = frameSize(project.brief.format)
  const probes = await Promise.all(items.map((i) => probe(i.file)))
  const durations = Object.fromEntries(items.map((item, i) => [item.shotId, probes[i]!.duration || 0]).filter(([, d]) => Number(d) > 0))
  const timeline = timelineOf(project, durations)
  const clips = await mixClips(project, timeline)
  const mix = audioMixOf(project)

  const args: string[] = ["-y", "-hide_banner"]
  for (const item of items) args.push("-i", item.file)
  for (const c of clips) args.push("-i", c.file)
  const filters: string[] = []
  items.forEach((_, i) => {
    filters.push(
      `[${i}:v]scale=${w}:${h}:force_original_aspect_ratio=increase,crop=${w}:${h},fps=24,setsar=1,format=yuv420p[v${i}]`
    )
    const p = probes[i]!
    filters.push(
      p.hasAudio
        ? `[${i}:a]aresample=48000,aformat=channel_layouts=stereo[a${i}]`
        : `anullsrc=r=48000:cl=stereo,atrim=duration=${(p.duration || 5).toFixed(3)}[a${i}]`
    )
  })
  filters.push(`${items.map((_, i) => `[v${i}][a${i}]`).join("")}concat=n=${items.length}:v=1:a=1[v][a]`)
  // son d'origine des vidéos (piste V1), puis les pistes A1 à A4 par-dessus
  filters.push(`[a]volume=${num(trackGain(mix, "original"))}[a0]`)
  clips.forEach((c, k) => filters.push(clipFilter(items.length + k, c, `c${k}`)))
  if (clips.length > 0)
    filters.push(`[a0]${clips.map((_, k) => `[c${k}]`).join("")}amix=inputs=${clips.length + 1}:duration=first:dropout_transition=0:normalize=0[aout]`)

  const dir = path.join(EXPORT_DIR, safeName(project.id))
  await fs.mkdir(dir, { recursive: true })
  const version = project.exports.filter((e) => e.kind === "film").length + 1
  const name = `${safeName(project.brief.title) || "film"}_v${version}.mp4`
  const out = path.join(dir, name)
  args.push(
    "-filter_complex", filters.join(";"),
    "-map", "[v]", "-map", clips.length > 0 ? "[aout]" : "[a0]",
    "-c:v", "libx264", "-preset", "veryfast", "-crf", "18",
    "-c:a", "aac", "-b:a", "192k",
    "-movflags", "+faststart",
    out
  )
  const r = await run(ffmpegPath(), args)
  if (r.code !== 0) throw ffmpegError(r.stderr)

  const durationSec = Math.round(probes.reduce((s, p) => s + (p.duration || 0), 0))
  await mutateProject(project.id, (p) => {
    p.exports.push({ id: randomUUID(), at: new Date().toISOString(), file: name, kind: "film", shots: items.length, durationSec })
    p.status = "termine"
    logEntry(p, "info", `Film exporté : ${name}${clips.length ? ` (${clips.length} clip${clips.length > 1 ? "s" : ""} audio mixé${clips.length > 1 ? "s" : ""})` : ""}`)
  })
  return name
}

/** Mixe les pistes A1 à A4 seules (sans le son des vidéos) en un WAV calé sur le début du film. */
async function renderAudioStem(project: FilmProject, timeline: Timeline, clips: MixClip[], out: string): Promise<boolean> {
  if (clips.length === 0 || timeline.total <= 0 || !(await ffmpegAvailable())) return false
  const args: string[] = ["-y", "-hide_banner"]
  for (const c of clips) args.push("-i", c.file)
  const filters = [`anullsrc=r=48000:cl=stereo,atrim=duration=${num(timeline.total)}[base]`]
  clips.forEach((c, k) => filters.push(clipFilter(k, c, `c${k}`)))
  filters.push(`[base]${clips.map((_, k) => `[c${k}]`).join("")}amix=inputs=${clips.length + 1}:duration=first:dropout_transition=0:normalize=0[aout]`)
  args.push("-filter_complex", filters.join(";"), "-map", "[aout]", "-c:a", "pcm_s16le", out)
  const r = await run(ffmpegPath(), args)
  if (r.code !== 0) throw ffmpegError(r.stderr)
  return true
}

/* ---------------- pack DaVinci (ZIP + EDL) ---------------- */

function tc(frames: number, fps = 24): string {
  const f = frames % fps
  const s = Math.floor(frames / fps)
  const pad = (n: number) => String(n).padStart(2, "0")
  return `${pad(Math.floor(s / 3600))}:${pad(Math.floor(s / 60) % 60)}:${pad(s % 60)}:${pad(f)}`
}

function buildEdl(title: string, clips: Array<{ name: string; seconds: number }>): string {
  const fps = 24
  let rec = 3600 * fps
  const lines = [`TITLE: ${title.replace(/[^\x20-\x7E]/g, "")}`, "FCM: NON-DROP FRAME", ""]
  clips.forEach((clip, i) => {
    const len = Math.max(1, Math.round(clip.seconds * fps))
    lines.push(
      `${String(i + 1).padStart(3, "0")}  AX       AA/V  C        ${tc(0)} ${tc(len)} ${tc(rec)} ${tc(rec + len)}`,
      `* FROM CLIP NAME: ${clip.name}`,
      ""
    )
    rec += len
  })
  return lines.join("\r\n")
}

/** ZIP « stocké » (sans compression : les vidéos sont déjà compressées). */
function dosDateTime(d = new Date()): { time: number; date: number } {
  return {
    time: (d.getHours() << 11) | (d.getMinutes() << 5) | Math.floor(d.getSeconds() / 2),
    date: ((d.getFullYear() - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate(),
  }
}

function zip(entries: Array<{ name: string; data: Buffer }>): Buffer {
  const stamp = dosDateTime()
  const locals: Buffer[] = []
  const centrals: Buffer[] = []
  let offset = 0
  for (const entry of entries) {
    const name = Buffer.from(entry.name, "utf8")
    const crc = crc32(entry.data) >>> 0
    const local = Buffer.alloc(30)
    local.writeUInt32LE(0x04034b50, 0)
    local.writeUInt16LE(20, 4)
    local.writeUInt16LE(0x0800, 6) // noms UTF-8
    local.writeUInt16LE(0, 8)
    local.writeUInt16LE(stamp.time, 10)
    local.writeUInt16LE(stamp.date, 12)
    local.writeUInt32LE(crc, 14)
    local.writeUInt32LE(entry.data.length, 18)
    local.writeUInt32LE(entry.data.length, 22)
    local.writeUInt16LE(name.length, 26)
    local.writeUInt16LE(0, 28)
    locals.push(local, name, entry.data)
    const central = Buffer.alloc(46)
    central.writeUInt32LE(0x02014b50, 0)
    central.writeUInt16LE(20, 4)
    central.writeUInt16LE(20, 6)
    central.writeUInt16LE(0x0800, 8)
    central.writeUInt16LE(0, 10)
    central.writeUInt16LE(stamp.time, 12)
    central.writeUInt16LE(stamp.date, 14)
    central.writeUInt32LE(crc, 16)
    central.writeUInt32LE(entry.data.length, 20)
    central.writeUInt32LE(entry.data.length, 24)
    central.writeUInt16LE(name.length, 28)
    central.writeUInt32LE(0, 30)
    central.writeUInt32LE(0, 34)
    central.writeUInt32LE(0, 38)
    central.writeUInt32LE(offset, 42)
    centrals.push(central, name)
    offset += 30 + name.length + entry.data.length
  }
  const centralSize = centrals.reduce((s, b) => s + b.length, 0)
  const end = Buffer.alloc(22)
  end.writeUInt32LE(0x06054b50, 0)
  end.writeUInt16LE(entries.length, 8)
  end.writeUInt16LE(entries.length, 10)
  end.writeUInt32LE(centralSize, 12)
  end.writeUInt32LE(offset, 16)
  return Buffer.concat([...locals, ...centrals, end])
}

export async function buildPack(project: FilmProject): Promise<string> {
  const items = cutList(project)
  if (items.length === 0) throw new Error("Aucun plan vidéo retenu.")
  const shots = project.script ? allShots(project.script) : []
  const entries: Array<{ name: string; data: Buffer }> = []
  const clips: Array<{ name: string; seconds: number }> = []
  for (const [i, item] of items.entries()) {
    const ext = path.extname(item.file)
    const name = `${String(i + 1).padStart(2, "0")}_plan-${item.index}${ext}`
    entries.push({ name: `plans/${name}`, data: await fs.readFile(item.file) })
    const p = await probe(item.file)
    clips.push({ name, seconds: p.duration || shots.find((s) => s.id === item.shotId)?.durationSec || 5 })
  }
  // références et images clés
  for (const job of project.jobs.filter((j) => j.status === "completed" && j.localFile && j.kind !== "video")) {
    const file = resolveInside(MEDIA_DIR, safeName(project.id), job.localFile!)
    entries.push({ name: `references/${job.localFile}`, data: await fs.readFile(file) })
  }
  entries.push({ name: "montage.edl", data: Buffer.from(buildEdl(project.brief.title, clips), "utf8") })

  // pistes audio : chaque clip, sa position, et un mixage A1–A4 calé sur le début du film
  const dir = path.join(EXPORT_DIR, safeName(project.id))
  await fs.mkdir(dir, { recursive: true })
  const timeline = timelineOf(project, Object.fromEntries(items.map((item, i) => [item.shotId, clips[i]!.seconds])))
  const audio = await mixClips(project, timeline)
  if (audio.length > 0) {
    const rows = [
      "Pistes audio du montage. Position depuis le début du film (00:00:00:00 = début ; dans DaVinci, 01:00:00:00).",
      "Le fichier audio/mix-voix-et-pistes.wav contient toutes ces pistes mixées : pose-le au début de la timeline.",
      "",
    ]
    for (const [k, c] of audio.entries()) {
      const code = AUDIO_TRACK_LABELS[c.clip.track].code
      const plain = safeName(c.clip.label.normalize("NFD").replace(/[\u0300-\u036f]/g, "")).slice(0, 40).replace(/[-.]+$/, "")
      const name = `${String(k + 1).padStart(3, "0")}_${code}_${plain || "clip"}${path.extname(c.file)}`
      entries.push({ name: `audio/${name}`, data: await fs.readFile(c.file) })
      rows.push(
        `${code}  ${smpte(c.start)} -> ${smpte(c.start + c.length)}  ${name}  (début coupé : ${num(c.trimIn)} s, gain : ${num(c.gain)})` +
          (c.clip.line ? `\r\n      « ${c.clip.line.text} »` : "")
      )
    }
    entries.push({ name: "pistes-audio.txt", data: Buffer.from(rows.join("\r\n") + "\r\n", "utf8") })
    const stem = path.join(dir, `.stem-${randomUUID()}.wav`)
    try {
      if (await renderAudioStem(project, timeline, audio, stem))
        entries.push({ name: "audio/mix-voix-et-pistes.wav", data: await fs.readFile(stem) })
    } catch {
      /* le pack reste utile sans le mixage */
    } finally {
      await fs.rm(stem, { force: true })
    }
  }
  const list = shots
    .map((s) => `Plan ${s.index} (${s.id}) — ${s.durationSec}s — ${s.framing}, ${s.cameraMovement}\r\n  ${s.description}${s.dialogue ? `\r\n  Dialogue : ${s.dialogue}` : ""}${s.sound ? `\r\n  Son : ${s.sound}` : ""}`)
    .join("\r\n\r\n")
  entries.push({ name: "liste-des-plans.txt", data: Buffer.from(`${project.brief.title}\r\n\r\n${list}\r\n`, "utf8") })

  const version = project.exports.filter((e) => e.kind === "pack").length + 1
  const name = `${safeName(project.brief.title) || "film"}_sequences_v${version}.zip`
  await fs.writeFile(path.join(dir, name), zip(entries))
  await mutateProject(project.id, (p) => {
    p.exports.push({
      id: randomUUID(),
      at: new Date().toISOString(),
      file: name,
      kind: "pack",
      shots: items.length,
      durationSec: Math.round(clips.reduce((s, c) => s + c.seconds, 0)),
    })
    logEntry(p, "info", `Pack de séquences exporté : ${name}`)
  })
  return name
}
