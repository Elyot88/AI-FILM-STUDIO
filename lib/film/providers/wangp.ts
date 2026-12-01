import "server-only"

import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process"
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs"
import os from "node:os"
import path from "node:path"

import { MEDIA_DIR } from "../media"
import type { GenTask, MediaRef } from "../plan"
import type { Job } from "../schema"
import { PROVIDER_INFO } from "./catalog"
import { localPathOf } from "./media-io"
import { ProviderError, type Provider, type ProviderContext } from "./types"

/**
 * WanGP (DeepBeepMeep) en local, via son API Python officielle (shared/api.py).
 * Un seul processus Python reste ouvert (modèle gardé en mémoire entre deux plans)
 * et traite les générations une par une. Coût : 0 $.
 */

export const WORKER_SCRIPT = path.join(process.cwd(), "wangp", "studio_wangp_worker.py")

export function wangpDir(): string | null {
  const candidates = [process.env.STUDIO_WANGP_DIR?.trim(), path.join(os.homedir(), "Wan2GP"), path.join(os.homedir(), "WanGP")].filter(
    (c): c is string => Boolean(c)
  )
  return candidates.find((dir) => existsSync(/*turbopackIgnore: true*/ path.join(dir, "wgp.py")) && existsSync(/*turbopackIgnore: true*/ path.join(dir, "shared", "api.py"))) ?? null
}

/* ---------------- modèles déjà téléchargés ---------------- */

function modelDefinition(dir: string, modelType: string): Record<string, unknown> | null {
  // Un fichier de finetunes/ remplace les propriétés du fichier de defaults/ du même nom.
  let merged: Record<string, unknown> | null = null
  for (const folder of ["defaults", "finetunes"]) {
    const file = path.join(dir, folder, `${modelType}.json`)
    if (!existsSync(/*turbopackIgnore: true*/ file)) continue
    try {
      const json = JSON.parse(readFileSync(/*turbopackIgnore: true*/ file, "utf8")) as { model?: Record<string, unknown> }
      merged = { ...(merged ?? {}), ...(json.model ?? {}) }
    } catch {
      // fichier illisible : ignoré
    }
  }
  return merged
}

function checkpointNames(dir: string): Set<string> {
  const names = new Set<string>()
  const root = path.join(dir, "ckpts")
  try {
    for (const entry of readdirSync(/*turbopackIgnore: true*/ root, { withFileTypes: true })) {
      if (entry.isFile()) names.add(entry.name.toLowerCase())
      else if (entry.isDirectory() && !entry.name.startsWith(".")) {
        try {
          for (const sub of readdirSync(/*turbopackIgnore: true*/ path.join(root, entry.name))) names.add(sub.toLowerCase())
        } catch {
          // dossier illisible
        }
      }
    }
  } catch {
    // pas de dossier ckpts
  }
  return names
}

function urlsOf(dir: string, modelType: string, key: "URLs" | "URLs2", depth = 0): string[] | null {
  const def = modelDefinition(dir, modelType)
  const value = def?.[key]
  if (Array.isArray(value)) return value.filter((v): v is string => typeof v === "string")
  // « URLs » peut renvoyer au fichier d'un autre modèle (ex. LTX Layout to Render → LTX distilled).
  if (typeof value === "string" && depth < 4) return urlsOf(dir, value, key, depth + 1)
  return key === "URLs2" ? [] : null
}

/** Le modèle WanGP est-il déjà téléchargé ? null si sa définition est introuvable. */
export function wangpModelInstalled(dir: string, modelType: string, names = checkpointNames(dir)): boolean | null {
  const urls = urlsOf(dir, modelType, "URLs")
  if (!urls) return null
  const present = (list: string[]) => list.length === 0 || list.some((u) => names.has(u.split("/").pop()!.toLowerCase()))
  return present(urls) && present(urlsOf(dir, modelType, "URLs2") ?? [])
}

export type WangpModelState = { id: string; label: string; installed: boolean | null; restyle?: boolean; end?: boolean }

/** Modèles WanGP du catalogue du studio, avec leur état sur ce PC. */
export function wangpModels(): { images: WangpModelState[]; video: WangpModelState[] } {
  const dir = wangpDir()
  const names = dir ? checkpointNames(dir) : new Set<string>()
  const state = (id: string) => (dir ? wangpModelInstalled(dir, id, names) : null)
  return {
    images: PROVIDER_INFO.wangp.imageModels.map((m) => ({ id: m.id, label: m.label, installed: state(m.id) })),
    video: PROVIDER_INFO.wangp.videoModels.map((m) => ({ id: m.id, label: m.label, installed: state(m.id), restyle: m.restyle, end: m.end })),
  }
}

export function wangpPython(dir: string): string {
  const configured = process.env.STUDIO_WANGP_PYTHON?.trim()
  if (configured) return configured
  const win = ["env_venv", "venv", ".venv", "env"].map((v) => path.join(dir, v, "Scripts", "python.exe"))
  const nix = ["env_venv", "venv", ".venv", "env"].map((v) => path.join(dir, v, "bin", "python"))
  return [...win, ...nix].find((p) => existsSync(/*turbopackIgnore: true*/ p)) ?? (process.platform === "win32" ? "python" : "python3")
}

/* ---------------- processus WanGP ---------------- */

type TaskState = { status: Job["status"]; files?: string[]; error?: string; progress?: number; phase?: string; step?: number; steps?: number }
type Worker = { child: ChildProcessWithoutNullStreams; ready: Promise<void>; tail: string }

const g = globalThis as typeof globalThis & { __wangp?: { worker: Worker | null; tasks: Map<string, TaskState> } }
const state = (g.__wangp ??= { worker: null, tasks: new Map() })

function startWorker(): Worker {
  const dir = wangpDir()
  if (!dir) throw new ProviderError("WanGP introuvable : renseigne STUDIO_WANGP_DIR dans .env.local (dossier contenant wgp.py).", false)
  const python = wangpPython(dir)
  const child = spawn(/*turbopackIgnore: true*/ python, ["-u", WORKER_SCRIPT, dir, path.join(MEDIA_DIR, "_wangp")], { cwd: dir, windowsHide: true })
  let resolveReady!: () => void
  let rejectReady!: (e: Error) => void
  const ready = new Promise<void>((res, rej) => {
    resolveReady = res
    rejectReady = rej
  })
  const worker: Worker = { child, ready, tail: "" }
  let buffer = ""
  child.stdout.on("data", (d: Buffer) => {
    buffer += d.toString()
    const lines = buffer.split(/\r?\n/)
    buffer = lines.pop() ?? ""
    for (const line of lines) {
      if (!line.startsWith("STUDIO_WANGP ")) {
        worker.tail = (worker.tail + line + "\n").slice(-3000)
        continue
      }
      let msg: { event: string; id?: string; files?: string[]; error?: string; progress?: number; phase?: string; step?: number | null; steps?: number | null }
      try {
        msg = JSON.parse(line.slice(13))
      } catch {
        continue
      }
      if (msg.event === "ready") resolveReady()
      else if (msg.event === "fatal") rejectReady(new Error(msg.error ?? "WanGP n'a pas démarré"))
      else if (msg.id) {
        const t = state.tasks.get(msg.id) ?? { status: "queued" as const }
        if (msg.event === "started") t.status = "in_progress"
        else if (msg.event === "progress") {
          t.status = "in_progress"
          t.progress = msg.progress
          t.phase = msg.phase
          t.step = typeof msg.step === "number" ? msg.step : undefined
          t.steps = typeof msg.steps === "number" ? msg.steps : undefined
        } else if (msg.event === "completed") {
          t.status = "completed"
          t.files = msg.files
        } else if (msg.event === "failed") {
          t.status = "failed"
          t.error = msg.error
        } else if (msg.event === "canceled") t.status = "canceled"
        state.tasks.set(msg.id, t)
      }
    }
  })
  child.stderr.on("data", (d: Buffer) => (worker.tail = (worker.tail + d.toString()).slice(-3000)))
  const onExit = (why: string) => {
    rejectReady(new Error(why))
    for (const t of state.tasks.values())
      if (t.status === "queued" || t.status === "in_progress" || t.status === "submitting") {
        t.status = "failed"
        t.error = `WanGP s'est arrêté (${why}). Relance le plan : c'est gratuit.`
      }
    if (state.worker === worker) state.worker = null
  }
  child.on("error", (e) => onExit(`impossible de lancer ${python} : ${e.message}`))
  child.on("close", (code) => onExit(`code ${code}${worker.tail ? ` — ${worker.tail.split("\n").filter(Boolean).slice(-2).join(" ")}` : ""}`))
  return worker
}

async function worker(): Promise<Worker> {
  if (!state.worker) state.worker = startWorker()
  await state.worker.ready
  return state.worker
}

export function wangpStatus(): { running: boolean; queued: number } {
  return {
    running: Boolean(state.worker),
    queued: [...state.tasks.values()].filter((t) => t.status === "queued" || t.status === "in_progress").length,
  }
}

/* ---------------- téléchargement d'un modèle à l'avance ---------------- */

export type WangpDownload = {
  model: string
  status: "queued" | "in_progress" | "completed" | "failed"
  startedAt: string
  finishedAt?: string
  error?: string
  /** octets ajoutés dans ckpts depuis le début du téléchargement */
  bytes: number
}

type DownloadEntry = WangpDownload & { taskId: string; baseline: number; measuredAt: number }
const dl = ((g as typeof g & { __wangpDownloads?: Map<string, DownloadEntry> }).__wangpDownloads ??= new Map())

function folderBytes(dir: string, depth = 0): number {
  let total = 0
  try {
    for (const entry of readdirSync(/*turbopackIgnore: true*/ dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name)
      if (entry.isFile()) {
        try {
          total += statSync(/*turbopackIgnore: true*/ full).size
        } catch {
          // fichier en cours d'écriture
        }
      } else if (entry.isDirectory() && depth < 4) total += folderBytes(full, depth + 1)
    }
  } catch {
    // dossier absent
  }
  return total
}

/** Fait télécharger un modèle par WanGP maintenant (sans générer), pour ne pas attendre au premier plan. */
export async function startWangpDownload(model: string): Promise<void> {
  const dir = wangpDir()
  if (!dir) throw new Error("WanGP n’est pas installé.")
  const known = [...PROVIDER_INFO.wangp.imageModels, ...PROVIDER_INFO.wangp.videoModels].some((m) => m.id === model)
  if (!known) throw new Error("Modèle inconnu.")
  const current = dl.get(model)
  if (current && (current.status === "queued" || current.status === "in_progress")) return
  let w: Worker
  try {
    w = await worker()
  } catch (caught) {
    throw new Error(`WanGP n'a pas démarré : ${caught instanceof Error ? caught.message : caught}`)
  }
  const taskId = `telechargement-${model}-${Date.now().toString(36)}`
  state.tasks.set(taskId, { status: "queued" })
  dl.set(model, { model, taskId, status: "queued", startedAt: new Date().toISOString(), bytes: 0, baseline: folderBytes(path.join(dir, "ckpts")), measuredAt: Date.now() })
  w.child.stdin.write(JSON.stringify({ op: "download", id: taskId, model_type: model }) + "\n")
}

/** Téléchargements demandés depuis le studio (état à jour). */
export function wangpDownloads(): WangpDownload[] {
  const dir = wangpDir()
  return [...dl.values()].map((d) => {
    const t = state.tasks.get(d.taskId)
    if (t && (d.status === "queued" || d.status === "in_progress")) {
      if (t.status === "in_progress") d.status = "in_progress"
      else if (t.status === "completed") {
        d.status = "completed"
        d.finishedAt = new Date().toISOString()
      } else if (t.status === "failed" || t.status === "canceled") {
        d.status = "failed"
        d.error = t.error ?? "Téléchargement interrompu."
        d.finishedAt = new Date().toISOString()
      }
      if (dir && Date.now() - d.measuredAt > 2500) {
        d.bytes = Math.max(0, folderBytes(path.join(dir, "ckpts")) - d.baseline)
        d.measuredAt = Date.now()
      }
    }
    return { model: d.model, status: d.status, startedAt: d.startedAt, finishedAt: d.finishedAt, error: d.error, bytes: d.bytes }
  })
}

/* ---------------- installation de WanGP ---------------- */

/** Lance l'installateur de WanGP dans une fenêtre visible (Windows). */
export function installWangp(): void {
  if (process.platform !== "win32") throw new Error("Installation automatique prévue pour Windows : suis https://github.com/deepbeepmeep/Wan2GP")
  const script = path.join(/*turbopackIgnore: true*/ process.cwd(), "INSTALLER-WANGP.bat")
  if (!existsSync(/*turbopackIgnore: true*/ script)) throw new Error("INSTALLER-WANGP.bat est introuvable dans le dossier du studio.")
  const child = spawn("cmd.exe", ["/c", "start", "\"Installation WanGP\"", "cmd", "/k", `"${script}"`], {
    detached: true,
    stdio: "ignore",
    windowsHide: false,
    windowsVerbatimArguments: true,
  })
  child.unref()
}

/* ---------------- traduction des tâches ---------------- */

function resolution(model: string, format: GenTask["format"]): string {
  const portrait = format === "9:16"
  if (model === "i2v") return portrait ? "480x832" : "832x480"
  if (model.startsWith("ltx2")) return portrait ? "704x1280" : "1280x704"
  if (format === "3:4") return "896x1152"
  return portrait ? "720x1280" : "1280x720"
}

async function pathOf(ref: MediaRef | undefined, ctx: ProviderContext): Promise<string | undefined> {
  if (!ref) return undefined
  if (!ref.file && !ref.url) return undefined
  if (ctx.placeholders && !ref.file) return "(à venir)"
  return localPathOf(ctx.projectId, ref)
}

export const wangp: Provider = {
  info: PROVIDER_INFO.wangp,

  async check() {
    const dir = wangpDir()
    if (!dir) return "WanGP introuvable : indique STUDIO_WANGP_DIR dans .env.local (dossier contenant wgp.py)."
    const py = wangpPython(dir)
    if (py.includes(path.sep) && !existsSync(/*turbopackIgnore: true*/ py)) return `Python de WanGP introuvable (${py}) : renseigne STUDIO_WANGP_PYTHON.`
    return null
  },

  async prepare(task, ctx) {
    const settings: Record<string, unknown> = {
      model_type: task.model,
      prompt: task.prompt,
      resolution: resolution(task.model, task.format),
      seed: -1,
    }
    if (task.surface === "image") {
      settings.image_mode = 1
      const refs = [task.media.layout, ...task.media.references].filter((r): r is MediaRef => Boolean(r))
      const paths = (await Promise.all(refs.map((r) => pathOf(r, ctx)))).filter((p): p is string => Boolean(p))
      if (paths.length) {
        settings.image_refs = paths
        // K : la première image (composition Blender) fixe le cadre ; I : références.
        settings.video_prompt_type = task.media.layout ? "KI" : "I"
      }
    } else if (task.media.source) {
      // LTX 2.5 Layout to Render : animatic Blender + référence d'apparence.
      settings.video_prompt_type = "VGI"
      settings.video_guide = await pathOf(task.media.source, ctx)
      const refs = [task.media.start, ...task.media.references].filter((r): r is MediaRef => Boolean(r))
      settings.image_refs = (await Promise.all(refs.map((r) => pathOf(r, ctx)))).filter(Boolean)
      settings.force_fps = "control"
      settings.video_length = `${Math.max(1, Math.round(task.seconds ?? 5))}s`
    } else {
      settings.image_start = await pathOf(task.media.start, ctx)
      const end = await pathOf(task.media.end, ctx)
      if (end) settings.image_end = end
      settings.image_prompt_type = end ? "SE" : "S"
      settings.video_length = `${Math.max(1, Math.round(task.seconds ?? 5))}s`
    }
    return { provider: "wangp", model: task.model, path: "local", body: settings, seconds: task.seconds }
  },

  async estimate() {
    return { usd: 0, source: "gratuit", note: "Génération locale WanGP" }
  },

  async submit(prepared, idempotencyKey) {
    const existing = state.tasks.get(idempotencyKey)
    if (existing && existing.status !== "failed" && existing.status !== "canceled")
      return { requestId: idempotencyKey, status: existing.status === "in_progress" ? "in_progress" : "queued" }
    let w: Worker
    try {
      w = await worker()
    } catch (caught) {
      throw new ProviderError(`WanGP n'a pas démarré : ${caught instanceof Error ? caught.message : caught}`, false)
    }
    state.tasks.set(idempotencyKey, { status: "queued" })
    w.child.stdin.write(JSON.stringify({ op: "submit", id: idempotencyKey, settings: prepared.body }) + "\n")
    return { requestId: idempotencyKey, status: "queued" }
  },

  async poll(requestId) {
    const t = state.tasks.get(requestId)
    if (!t) return { status: "failed", error: "Tâche WanGP inconnue (le studio a redémarré). Relance le plan : c'est gratuit." }
    if (t.status === "completed") {
      const file = t.files?.find((f: string) => /\.(mp4|mkv|mov|webm|png|jpe?g|webp)$/i.test(f)) ?? t.files?.[0]
      return file ? { status: "completed", localPath: file } : { status: "failed", error: "WanGP n'a produit aucun fichier" }
    }
    if (t.status === "failed" || t.status === "canceled") return { status: t.status, error: t.error }
    if (t.status !== "in_progress") return { status: "queued" }
    // WanGP donne l'avancement en % (0–100) et l'étape de débruitage.
    return { status: "in_progress", progress: typeof t.progress === "number" ? Math.max(0, Math.min(1, t.progress / 100)) : undefined, phase: t.phase, step: t.step, steps: t.steps }
  },

  async cancel(requestId) {
    state.worker?.child.stdin.write(JSON.stringify({ op: "cancel", id: requestId }) + "\n")
  },
}
