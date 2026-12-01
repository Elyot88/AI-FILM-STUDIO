import "server-only"

import { spawn } from "node:child_process"
import { createHash } from "node:crypto"
import { existsSync, promises as fs } from "node:fs"
import path from "node:path"

import { ffmpegPath } from "./export"
import { MEDIA_DIR, safeName } from "./media"
import { allShots, productionStarted, type FilmProject, type PrevisShot, type Script } from "./schema"
import { getProject, logEntry, mutateProject } from "./store"
import { openInUnreal, startUnrealPrevis } from "./unreal"

/**
 * Prévisualisation 3D dans Blender, en local et gratuitement.
 * Le studio écrit un job.json, lance Blender sans interface avec
 * blender/ai_film_studio.py, suit la progression, puis encode chaque plan
 * en animatic MP4 (FFmpeg) et garde la première et la dernière image.
 */

export const SCRIPT_FILE = path.join(process.cwd(), "blender", "ai_film_studio.py")

const g = globalThis as typeof globalThis & { __previsRuns?: Set<string> }
const running = (g.__previsRuns ??= new Set())

export function previsRunning(projectId: string): boolean {
  return running.has(projectId)
}

/* ---------------- localisation de Blender ---------------- */

function versionKey(dir: string): number[] {
  const m = /(\d+)\.(\d+)/.exec(dir)
  return m ? [Number(m[1]), Number(m[2])] : [0, 0]
}

export async function findBlender(): Promise<string | null> {
  const configured = process.env.STUDIO_BLENDER_PATH?.trim()
  if (configured) return existsSync(configured) ? configured : null
  if (process.platform === "win32") {
    const roots = [process.env.ProgramFiles, process.env["ProgramFiles(x86)"], process.env.LOCALAPPDATA && path.join(process.env.LOCALAPPDATA, "Programs")]
      .filter((r): r is string => Boolean(r))
    const found: string[] = []
    for (const root of roots) {
      const base = path.join(root, "Blender Foundation")
      try {
        for (const dir of await fs.readdir(base)) {
          const exe = path.join(base, dir, "blender.exe")
          if (existsSync(exe)) found.push(exe)
        }
      } catch {
        // dossier absent
      }
    }
    const steam = path.join(process.env["ProgramFiles(x86)"] ?? "C:\\Program Files (x86)", "Steam", "steamapps", "common", "Blender", "blender.exe")
    if (existsSync(steam)) found.push(steam)
    found.sort((a, b) => {
      const [a1, a2] = versionKey(path.dirname(a))
      const [b1, b2] = versionKey(path.dirname(b))
      return b1! - a1! || b2! - a2!
    })
    if (found[0]) return found[0]
  }
  return (await blenderVersion("blender")) ? "blender" : null
}

export async function blenderVersion(exe: string): Promise<string | null> {
  return new Promise((resolve) => {
    try {
      const child = spawn(exe, ["--version"], { windowsHide: true })
      let out = ""
      child.stdout.on("data", (d: Buffer) => (out += d.toString()))
      child.on("error", () => resolve(null))
      child.on("close", () => resolve(/Blender\s+([\d.]+)/.exec(out)?.[1] ?? null))
    } catch {
      resolve(null)
    }
  })
}

/* ---------------- job ---------------- */

export function stagingHash(script: Script): string {
  const shots = allShots(script).map((s) => ({ id: s.id, d: s.durationSec, set: s.setId }))
  return createHash("sha1").update(JSON.stringify({ staging: script.staging, shots })).digest("hex").slice(0, 16)
}

function frameSize(format: FilmProject["brief"]["format"]): { width: number; height: number } {
  return format === "9:16" ? { width: 720, height: 1280 } : { width: 1280, height: 720 }
}

export function previsDir(projectId: string): string {
  return path.join(MEDIA_DIR, safeName(projectId), "blender")
}

export function blendPath(projectId: string): string {
  return path.join(previsDir(projectId), `${safeName(projectId)}.blend`)
}

export type PrevisEngine = "eevee" | "workbench" | "cycles"

export function buildJob(project: FilmProject, mode: "build" | "render", shots?: string[], engineOverride?: PrevisEngine) {
  const script = project.script
  if (!script?.staging) throw new Error("Pas de mise en place 3D : génère-la d'abord.")
  const fps = Number(process.env.STUDIO_PREVIS_FPS ?? "24")
  const engine = (engineOverride ?? process.env.STUDIO_BLENDER_ENGINE ?? "eevee").toLowerCase()
  return {
    mode,
    blendFile: blendPath(project.id),
    outDir: path.join(previsDir(project.id), "rendus"),
    engine: ["eevee", "workbench", "cycles"].includes(engine) ? engine : "eevee",
    forceEngine: Boolean(engineOverride),
    fps: Number.isFinite(fps) && fps >= 6 && fps <= 30 ? Math.round(fps) : 24,
    ...frameSize(project.brief.format),
    readableLight: true,
    scale: Math.min(100, Math.max(10, Number(process.env.STUDIO_PREVIS_SCALE ?? "100") || 100)),
    shots: shots ?? [],
    film: {
      title: project.brief.title,
      characters: script.characters.map((c) => ({ id: c.id, name: c.name })),
      sets: script.sets.map((s) => ({ id: s.id, name: s.name })),
      shots: allShots(script).map((s) => ({ id: s.id, setId: s.setId, durationSec: s.durationSec })),
      staging: script.staging,
    },
  }
}

/** Écrit job.json et une copie du script à côté du .blend (utilisable à la main ou par Claude via le MCP Blender). */
export async function writeJob(project: FilmProject, mode: "build" | "render", shots?: string[], engine?: PrevisEngine) {
  const job = buildJob(project, mode, shots, engine)
  await fs.mkdir(previsDir(project.id), { recursive: true })
  const jobFile = path.join(previsDir(project.id), "job.json")
  await fs.writeFile(jobFile, JSON.stringify(job, null, 1), "utf8")
  await fs.copyFile(SCRIPT_FILE, path.join(previsDir(project.id), "ai_film_studio.py"))
  return { job, jobFile }
}

/* ---------------- encodage ---------------- */

function runFfmpeg(args: string[]): Promise<void> {
  return new Promise((resolve, reject) => {
    const child = spawn(ffmpegPath(), args, { windowsHide: true })
    let err = ""
    child.stderr.on("data", (d: Buffer) => (err = (err + d.toString()).slice(-4000)))
    child.on("error", reject)
    child.on("close", (code) => (code === 0 ? resolve() : reject(new Error(`FFmpeg : ${err.split("\n").slice(-4).join(" ")}`))))
  })
}

export async function collectShot(projectId: string, outDir: string, shotId: string, fps: number): Promise<PrevisShot> {
  const folder = path.join(outDir, `shot_${shotId}`)
  const frames = (await fs.readdir(folder)).filter((f) => /^frame_\d+\.png$/.test(f)).sort()
  if (frames.length === 0) throw new Error(`Aucune image rendue pour le plan ${shotId}`)
  const media = path.join(MEDIA_DIR, safeName(projectId))
  const stamp = Date.now().toString(36)
  const first = `previs-${safeName(shotId)}-debut-${stamp}.png`
  const last = `previs-${safeName(shotId)}-fin-${stamp}.png`
  const animatic = `previs-${safeName(shotId)}-animatic-${stamp}.mp4`
  await fs.copyFile(path.join(folder, frames[0]!), path.join(media, first))
  await fs.copyFile(path.join(folder, frames[frames.length - 1]!), path.join(media, last))
  const digits = /^frame_(\d+)\.png$/.exec(frames[0]!)![1]!.length
  await runFfmpeg([
    "-y", "-hide_banner", "-framerate", String(fps), "-start_number", String(Number(/\d+/.exec(frames[0]!)![0])),
    "-i", path.join(folder, `frame_%0${digits}d.png`),
    "-c:v", "libx264", "-pix_fmt", "yuv420p", "-crf", "20", "-preset", "veryfast",
    "-vf", "scale=trunc(iw/2)*2:trunc(ih/2)*2", "-movflags", "+faststart",
    path.join(media, animatic),
  ])
  return { first, last, animatic, frames: frames.length, renderedAt: new Date().toISOString() }
}

/* ---------------- lancement ---------------- */

/**
 * mode "build"  : reconstruit toutes les scènes depuis la mise en place de Claude (écrase le .blend)
 * mode "render" : rouvre le .blend (avec tes retouches dans Blender) et rend seulement
 */
export async function startPrevis(projectId: string, mode: "build" | "render", shots?: string[], engine?: PrevisEngine): Promise<void> {
  if (running.has(projectId)) throw new Error("Un rendu 3D est déjà en cours pour ce film.")
  const chosen = await getProject(projectId)
  if (chosen?.previsTool === "unreal") return startUnrealPrevis(projectId, mode, shots)
  const exe = await findBlender()
  if (!exe) throw new Error("Blender introuvable : installe Blender (blender.org) ou renseigne STUDIO_BLENDER_PATH dans .env.local.")
  const project = await getProject(projectId)
  if (!project?.script?.staging) throw new Error("Pas de mise en place 3D.")
  if (mode === "render" && !existsSync(blendPath(projectId))) throw new Error("Aucun fichier .blend : construis d'abord les scènes.")
  const { job, jobFile } = await writeJob(project, mode, shots, engine)
  const version = await blenderVersion(exe)
  const total = shots?.length || job.film.shots.length
  await mutateProject(projectId, (p) => {
    p.previs = {
      ...(p.previs ?? { shots: {} }),
      status: "running",
      startedAt: new Date().toISOString(),
      finishedAt: undefined,
      error: undefined,
      progress: { done: 0, total, label: mode === "build" ? "Construction des scènes" : "Rendu" },
      blenderVersion: version ?? undefined,
      tool: "blender",
      toolLabel: `Blender ${version ?? ""}`.trim(),
      blendFile: path.basename(blendPath(projectId)),
      scriptFile: "blender/ai_film_studio.py",
    }
    logEntry(p, "info", `Blender ${version ?? ""} : ${mode === "build" ? "construction et rendu des scènes" : "rendu depuis le .blend"}.`)
  })
  running.add(projectId)
  void run(projectId, exe, jobFile, job.outDir, job.fps, mode, project.script ? stagingHash(project.script) : "")
}

async function run(projectId: string, exe: string, jobFile: string, outDir: string, fps: number, mode: string, hash: string) {
  let tail = ""
  let engineUsed = ""
  const pending: Promise<void>[] = []
  let failure: string | null = null
  try {
    await new Promise<void>((resolve, reject) => {
      const child = spawn(
        exe,
        ["-b", "--factory-startup", "--python-exit-code", "1", "-P", SCRIPT_FILE, "--", jobFile],
        { windowsHide: true }
      )
      let buffer = ""
      const onLine = (line: string) => {
        tail = (tail + line + "\n").slice(-3000)
        const progress = /^STUDIO_PROGRESS (\d+)\/(\d+) (.*)$/.exec(line)
        if (progress) {
          void mutateProject(projectId, (p) => {
            if (p.previs) p.previs.progress = { done: Number(progress[1]), total: Number(progress[2]), label: progress[3] === "fin" ? "Encodage" : `Plan ${progress[3]}` }
          }).catch(() => {})
        }
        const done = /^STUDIO_SHOT_DONE (\S+) (\d+) (\S+)$/.exec(line)
        if (done) {
          engineUsed = done[3]!
          const shotId = done[1]!
          pending.push(
            collectShot(projectId, outDir, shotId, fps).then((shot) =>
              mutateProject(projectId, (p) => {
                if (!p.previs) return
                p.previs.shots[shotId] = shot
              })
            ).catch((caught: unknown) => {
              failure = caught instanceof Error ? caught.message : String(caught)
            })
          )
        }
      }
      const feed = (d: Buffer) => {
        buffer += d.toString()
        const lines = buffer.split(/\r?\n/)
        buffer = lines.pop() ?? ""
        lines.forEach(onLine)
      }
      child.stdout.on("data", feed)
      child.stderr.on("data", (d: Buffer) => (tail = (tail + d.toString()).slice(-3000)))
      child.on("error", reject)
      child.on("close", (code) => (code === 0 ? resolve() : reject(new Error(`Blender s'est arrêté (code ${code})`))))
    })
    await Promise.all(pending)
    if (failure) throw new Error(failure)
    await markPrevisDone(projectId, mode, hash, engineUsed, "Blender")
  } catch (caught) {
    await Promise.allSettled(pending)
    const message = caught instanceof Error ? caught.message : String(caught)
    const detail = tail.split("\n").filter((l) => /Error|error|Traceback|STUDIO_WARN/.test(l)).slice(-4).join(" | ")
    await markPrevisFailed(projectId, message, detail, "Blender")
  } finally {
    running.delete(projectId)
  }
}

/** Fin d'une prévisualisation réussie (Blender ou Unreal). */
export async function markPrevisDone(projectId: string, mode: string, hash: string, engineUsed: string, tool: string) {
  await mutateProject(projectId, (p) => {
    if (!p.previs) return
    p.previs.status = "done"
    p.previs.finishedAt = new Date().toISOString()
    p.previs.engine = engineUsed
    p.previs.progress = undefined
    if (mode === "build") p.previs.stagingHash = hash
    // Nouveaux rendus = nouvelles images de référence : estimation et budget à refaire.
    if (!productionStarted(p)) {
      p.estimate = null
      if (p.validations.some((v) => v.kind === "budget")) {
        p.validations = p.validations.filter((v) => v.kind !== "budget")
        p.status = "scenario_valide"
        logEntry(p, "alerte", "Validation du budget annulée : nouvelle prévisualisation.")
      }
    }
    logEntry(p, "info", `Prévisualisation ${tool} terminée (${Object.keys(p.previs.shots).length} plans, moteur ${engineUsed}).`)
  })
}

export async function markPrevisFailed(projectId: string, message: string, detail: string, tool: string) {
  await mutateProject(projectId, (p) => {
    if (!p.previs) return
    p.previs.status = "failed"
    p.previs.finishedAt = new Date().toISOString()
    p.previs.progress = undefined
    p.previs.error = `${message}${detail ? ` — ${detail}` : ""}`.slice(0, 800)
    logEntry(p, "erreur", `Prévisualisation ${tool} échouée : ${message}`)
  }).catch(() => {})
}

/** Ouvre le .blend dans Blender (interface graphique), détaché du studio. */
export async function openInBlender(projectId: string): Promise<void> {
  const project = await getProject(projectId)
  if (project?.previsTool === "unreal") return openInUnreal(projectId)
  const exe = await findBlender()
  if (!exe) throw new Error("Blender introuvable.")
  const file = blendPath(projectId)
  if (!existsSync(file)) throw new Error("Aucun fichier .blend : construis d'abord les scènes.")
  const child = spawn(exe, [file], { detached: true, stdio: "ignore", windowsHide: false })
  child.unref()
}
