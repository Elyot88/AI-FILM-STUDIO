import "server-only"

import { promises as fs } from "node:fs"
import path from "node:path"

import { replaceFile } from "./fs-retry"
import { plannedTasks } from "./plan"
import { PROVIDER_INFO, type ProviderId } from "./providers/catalog"
import { allShots, type AssetKind, type FilmProject, type Job } from "./schema"
import { DATA_DIR } from "./store"

/**
 * Estimation du temps de génération restant.
 * Chaque génération terminée enregistre sa durée réelle (par moteur, modèle et type),
 * ramenée à une image ou à une seconde de vidéo. L'estimation part de la médiane des
 * dernières mesures sur ce PC ; sans mesure, d'une valeur par défaut (estimation grossière).
 * Le plan en cours chez WanGP est extrapolé d'après son avancement réel.
 */

const FILE = path.join(DATA_DIR, "durees.json")
const KEEP = 15
/** Parallélisme du moteur de production pour les moteurs en ligne (voir production.ts). */
const CLOUD_PARALLEL = 3

type Stats = Record<string, number[]>
let cache: { at: number; stats: Stats } | null = null

const statKey = (provider: ProviderId, model: string, kind: AssetKind) => `${provider}|${model}|${kind === "video" ? "video" : "image"}`

async function loadStats(): Promise<Stats> {
  if (cache && Date.now() - cache.at < 5000) return cache.stats
  let stats: Stats = {}
  try {
    stats = JSON.parse(await fs.readFile(FILE, "utf8")) as Stats
  } catch {
    // pas encore de mesure
  }
  cache = { at: Date.now(), stats }
  return stats
}

/** Durée d'une seconde de vidéo ou d'une image, en secondes, sans mesure sur ce PC. */
function defaultUnit(provider: ProviderId, model: string, kind: AssetKind): number {
  const video = kind === "video"
  if (provider === "wangp") {
    if (!video) return model.includes("klein") ? 30 : 120
    if (model === "i2v") return 60 // Wan 2.1 480p : ~5 min pour 5 s
    if (model.startsWith("ltx2")) return model.includes("layout") ? 60 : 30
    return 240 // Wan 2.2 / FLF2V 720p, 14B : ~20 min pour 5 s
  }
  if (provider === "magnific") return video ? 40 : 60
  return video ? 40 : 45
}

function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b)
  const mid = Math.floor(sorted.length / 2)
  return sorted.length % 2 ? sorted[mid]! : (sorted[mid - 1]! + sorted[mid]!) / 2
}

function unitOf(stats: Stats, provider: ProviderId, model: string, kind: AssetKind): { sec: number; measured: boolean } {
  const samples = stats[statKey(provider, model, kind)]
  if (samples?.length) return { sec: median(samples), measured: true }
  return { sec: defaultUnit(provider, model, kind), measured: false }
}

function shotSeconds(project: FilmProject, shotId: string): number {
  const shot = project.script ? allShots(project.script).find((s) => s.id === shotId) : undefined
  return shot?.durationSec ?? 5
}

/** Enregistre la durée réelle d'une génération terminée. */
export async function recordDuration(project: FilmProject, job: Job): Promise<void> {
  if (job.imported || !job.finishedAt) return
  const provider = job.provider ?? "higgsfield"
  const start = Date.parse(job.workStartedAt ?? job.startedAt ?? job.createdAt)
  const total = (Date.parse(job.finishedAt) - start) / 1000
  if (!Number.isFinite(total) || total <= 0) return
  const unit = job.kind === "video" ? total / shotSeconds(project, job.targetId) : total
  try {
    const stats = { ...(await loadStats()) }
    const key = statKey(provider, job.model, job.kind)
    stats[key] = [...(stats[key] ?? []), Math.round(unit * 10) / 10].slice(-KEEP)
    await fs.mkdir(DATA_DIR, { recursive: true })
    const temp = `${FILE}.${process.pid}.tmp`
    await fs.writeFile(temp, JSON.stringify(stats, null, 2), "utf8")
    await replaceFile(temp, FILE)
    cache = { at: Date.now(), stats }
  } catch (caught) {
    console.error("Durée non enregistrée :", caught)
  }
}

export type Eta = {
  /** secondes restantes (0 : rien à générer) */
  remainingSec: number
  finishAt: string
  /** toutes les durées viennent de mesures faites sur ce PC */
  measured: boolean
  /** modèles encore sans mesure (estimation grossière pour eux) */
  unmeasured: string[]
  remaining: number
  current: Array<{ key: string; kind: AssetKind; targetId: string; provider: ProviderId; model: string; progress?: number; phase?: string; step?: number; steps?: number; elapsedSec?: number; leftSec: number }>
}

const ACTIVE: Job["status"][] = ["submitting", "queued", "in_progress"]
const STAGE: Record<AssetKind, number> = { character: 0, set: 0, keyframe: 1, endframe: 1, video: 2 }

export async function computeEta(project: FilmProject, now = Date.now()): Promise<Eta | null> {
  if (!project.script) return null
  const stats = await loadStats()
  const done = (key: string) => project.jobs.some((j) => j.key === key && j.variant === 0 && !j.dismissed && j.status === "completed")
  const tasks = plannedTasks(project).filter((t) => !done(t.key))
  const unmeasured = new Set<string>()
  const current: Eta["current"] = []
  // Temps par étape (références → images → vidéos) et par file : locale (une à la fois) ou en ligne (en parallèle).
  const lanes = [0, 1, 2].map(() => ({ local: 0, cloud: 0 }))

  for (const task of tasks) {
    const active = project.jobs.filter((j) => j.key === task.key && j.variant === 0 && !j.dismissed && ACTIVE.includes(j.status)).at(-1)
    const provider = active?.provider ?? task.provider
    const model = active?.model ?? task.model
    const unit = unitOf(stats, provider, model, task.kind)
    if (!unit.measured) unmeasured.add(`${PROVIDER_INFO[provider].label} · ${model}`)
    const expected = unit.sec * (task.kind === "video" ? shotSeconds(project, task.targetId) : 1)
    let left = expected
    if (active?.status === "in_progress") {
      const since = Date.parse(active.workStartedAt ?? active.startedAt ?? active.updatedAt)
      const elapsed = Math.max(0, (now - since) / 1000)
      const p = active.progress
      // Avancement réel (WanGP) : extrapolation ; sinon durée attendue moins le temps écoulé.
      left = p !== undefined && p >= 0.05 && active.workStartedAt ? (elapsed * (1 - p)) / p : Math.max(expected - elapsed, expected * 0.15)
      current.push({
        key: task.key, kind: task.kind, targetId: task.targetId, provider, model,
        progress: p, phase: active.phase, step: active.step, steps: active.steps,
        elapsedSec: Math.round(elapsed), leftSec: Math.round(left),
      })
    }
    const lane = lanes[STAGE[task.kind]]!
    if (PROVIDER_INFO[provider].local) lane.local += left
    else lane.cloud += left
  }
  const remainingSec = Math.round(lanes.reduce((sum, l) => sum + Math.max(l.local, l.cloud / CLOUD_PARALLEL), 0))
  return {
    remainingSec,
    finishAt: new Date(now + remainingSec * 1000).toISOString(),
    measured: unmeasured.size === 0,
    unmeasured: [...unmeasured],
    remaining: tasks.length,
    current,
  }
}
