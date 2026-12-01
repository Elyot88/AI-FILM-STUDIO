import "server-only"

import { spawn } from "node:child_process"
import { existsSync, promises as fs } from "node:fs"
import path from "node:path"

import { replaceFile } from "./fs-retry"
import { MEDIA_DIR, safeName } from "./media"
import type { VoiceCast } from "./schema"

/**
 * VoiceStudio (github.com/debpalash/VoiceStudio) : synthèse vocale locale et gratuite.
 * Son serveur démarre avec l'application et expose une API compatible OpenAI :
 *   GET  /v1/audio/voices  -> { voices, engines }
 *   POST /v1/audio/speech  -> octets audio (WAV)
 * En local (127.0.0.1), aucune clé n'est demandée ; VOICESTUDIO_API_KEY sinon.
 */

export const VOICESTUDIO_INSTALL_COMMAND = "irm https://voicestudio.sh/install.ps1 | iex"
export const VOICESTUDIO_RELEASES = "https://github.com/debpalash/VoiceStudio/releases/latest"

export function voiceStudioUrl(): string {
  return (process.env.VOICESTUDIO_URL?.trim() || "http://127.0.0.1:3900").replace(/\/+$/, "")
}

function headers(json = false): Record<string, string> {
  const h: Record<string, string> = {}
  const key = process.env.VOICESTUDIO_API_KEY?.trim()
  if (key) h.Authorization = `Bearer ${key}`
  if (json) h["Content-Type"] = "application/json"
  return h
}

/** Application installée sur ce PC (Windows), si on la trouve. */
export function voiceStudioExe(): string | null {
  const candidates = [
    process.env.VOICESTUDIO_EXE?.trim(),
    process.env.LOCALAPPDATA && path.join(process.env.LOCALAPPDATA, "Programs", "VoiceStudio", "VoiceStudio.exe"),
    process.env.LOCALAPPDATA && path.join(process.env.LOCALAPPDATA, "Programs", "voicestudio", "VoiceStudio.exe"),
    process.env.ProgramFiles && path.join(process.env.ProgramFiles, "VoiceStudio", "VoiceStudio.exe"),
  ].filter((p): p is string => Boolean(p))
  return candidates.find((p) => existsSync(p)) ?? null
}

/** Copie des sources de VoiceStudio (git clone), lancée avec « bun run dev ». */
export function voiceStudioSource(): string | null {
  const home = process.env.USERPROFILE || process.env.HOME
  const candidates = [
    process.env.VOICESTUDIO_DIR?.trim(),
    home && path.join(home, "voicestudio"),
    home && path.join(home, "VoiceStudio"),
  ].filter((p): p is string => Boolean(p))
  return candidates.find((d) => existsSync(path.join(d, "package.json")) && existsSync(path.join(d, "backend"))) ?? null
}

export type VsVoice = { id: string; name: string; type: string; language?: string }
export type VsStatus = {
  url: string
  running: boolean
  problem: string | null
  voices: VsVoice[]
  engines: Array<{ id: string; available: boolean }>
  exe: string | null
  source: string | null
}

function explain(caught: unknown, url: string): string {
  const text = caught instanceof Error ? `${caught.message} ${(caught as { cause?: { code?: string } }).cause?.code ?? ""}` : String(caught)
  if (/ECONNREFUSED|fetch failed|ENOTFOUND|EHOSTUNREACH|aborted|timeout/i.test(text))
    return `VoiceStudio ne répond pas sur ${url} : ouvre l’application VoiceStudio (son serveur démarre avec elle).`
  return `VoiceStudio injoignable : ${text.trim()}`
}

async function errorText(response: Response): Promise<string> {
  const raw = await response.text().catch(() => "")
  try {
    const data = JSON.parse(raw) as { detail?: unknown; error?: { message?: string } }
    if (data.error?.message) return data.error.message
    if (typeof data.detail === "string") return data.detail
    if (data.detail) return JSON.stringify(data.detail).slice(0, 300)
  } catch {
    /* texte brut */
  }
  return raw.slice(0, 300) || response.statusText
}

let cache: { at: number; status: VsStatus } | null = null
let pending: Promise<VsStatus> | null = null

/**
 * État de VoiceStudio. Réponse immédiate depuis le cache (rafraîchi en arrière-plan toutes les 5 s) :
 * sous Windows, une connexion refusée sur 127.0.0.1 met ~2 s, ce qui ralentirait chaque page.
 */
export async function voiceStudioStatus(fresh = false): Promise<VsStatus> {
  if (fresh || !cache) return refreshStatus()
  if (Date.now() - cache.at > 5000) void refreshStatus()
  return cache.status
}

function refreshStatus(): Promise<VsStatus> {
  pending ??= checkStatus().finally(() => {
    pending = null
  })
  return pending
}

async function checkStatus(): Promise<VsStatus> {
  const url = voiceStudioUrl()
  const exe = voiceStudioExe()
  const source = exe ? null : voiceStudioSource()
  let status: VsStatus
  try {
    const response = await fetch(`${url}/v1/audio/voices`, { headers: headers(), signal: AbortSignal.timeout(2500), cache: "no-store" })
    if (response.status === 401 || response.status === 403) {
      status = { url, running: true, problem: "VoiceStudio demande une clé : renseigne VOICESTUDIO_API_KEY dans .env.local.", voices: [], engines: [], exe, source }
    } else if (!response.ok) {
      status = { url, running: true, problem: `VoiceStudio (${response.status}) : ${await errorText(response)}`, voices: [], engines: [], exe, source }
    } else {
      const data = (await response.json()) as {
        voices?: Array<{ id?: string; voice_id?: string; name?: string; type?: string; language?: string }>
        engines?: Array<{ id?: string; available?: boolean }>
      }
      const voices = (data.voices ?? [])
        .filter((v) => (v.id ?? v.voice_id) && v.type !== "openai_alias")
        .map((v) => ({ id: String(v.id ?? v.voice_id), name: String(v.name ?? v.id), type: String(v.type ?? "profile"), language: v.language || undefined }))
      const engines = (data.engines ?? []).filter((e) => e.id).map((e) => ({ id: String(e.id), available: e.available !== false }))
      status = { url, running: true, problem: null, voices, engines, exe, source }
    }
  } catch (caught) {
    status = { url, running: false, problem: explain(caught, url), voices: [], engines: [], exe, source }
  }
  cache = { at: Date.now(), status }
  return status
}

/* ---------------- WAV ---------------- */

/** Durée d'un WAV (PCM ou flottant) d'après ses en-têtes ; null si illisible. */
export function wavDuration(buffer: Uint8Array): number | null {
  const b = Buffer.from(buffer.buffer, buffer.byteOffset, buffer.byteLength)
  if (b.length < 44 || b.toString("ascii", 0, 4) !== "RIFF" || b.toString("ascii", 8, 12) !== "WAVE") return null
  let pos = 12
  let byteRate = 0
  while (pos + 8 <= b.length) {
    const id = b.toString("ascii", pos, pos + 4)
    let size = b.readUInt32LE(pos + 4)
    const body = pos + 8
    if (id === "fmt ") byteRate = b.readUInt32LE(body + 8)
    if (id === "data") {
      if (!byteRate) return null
      if (size === 0 || size === 0xffffffff || body + size > b.length) size = b.length - body
      return size / byteRate
    }
    pos = body + size + (size % 2)
  }
  return null
}

/* ---------------- synthèse ---------------- */

export type SpeakOptions = {
  text: string
  cast: VoiceCast | undefined
  language?: string
  /** indication de jeu de la réplique (moteurs à consignes libres) */
  direction?: string
}

/** Fait dire un texte par VoiceStudio ; enregistre le WAV dans studio-media/<film>/. */
export async function synthesize(projectId: string, baseName: string, options: SpeakOptions): Promise<{ file: string; duration: number }> {
  const url = voiceStudioUrl()
  const cast = options.cast ?? {}
  const text = options.text.trim().slice(0, 4000)
  if (!text) throw new Error("Réplique vide.")
  const instructions = [cast.design, cast.notes, options.direction].map((s) => s?.trim()).filter(Boolean).join(", ")
  const body: Record<string, unknown> = {
    model: "omnivoice", // = moteur actif dans VoiceStudio
    input: text,
    voice: cast.voice?.trim() || "default",
    response_format: "wav",
    speed: Math.min(2, Math.max(0.5, cast.speed ?? 1)),
  }
  if (options.language) body.language = options.language
  if (instructions) body.instructions = instructions
  if (typeof cast.seed === "number") body.seed = cast.seed

  let response: Response
  try {
    // Premier appel : VoiceStudio peut charger (voire télécharger) le modèle, d'où la longue attente permise.
    response = await fetch(`${url}/v1/audio/speech`, {
      method: "POST",
      headers: headers(true),
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(15 * 60_000),
    })
  } catch (caught) {
    cache = null // l'état affiché sera revérifié tout de suite
    throw new Error(explain(caught, url))
  }
  if (response.status === 401 || response.status === 403)
    throw new Error("VoiceStudio demande une clé : renseigne VOICESTUDIO_API_KEY dans .env.local.")
  if (!response.ok) throw new Error(`VoiceStudio (${response.status}) : ${await errorText(response)}`)
  const bytes = new Uint8Array(await response.arrayBuffer())
  const duration = wavDuration(bytes)
  if (duration === null || duration <= 0) throw new Error("VoiceStudio a renvoyé un fichier audio illisible.")

  const dir = path.join(MEDIA_DIR, safeName(projectId))
  await fs.mkdir(dir, { recursive: true })
  const file = `${safeName(baseName).slice(0, 60)}-${Date.now().toString(36)}.wav`
  const temp = path.join(dir, `${file}.part`)
  await fs.writeFile(temp, bytes)
  await replaceFile(temp, path.join(dir, file))
  return { file, duration }
}

/* ---------------- installer / ouvrir ---------------- */

/** Ouvre l'application VoiceStudio installée (son serveur démarre avec elle). */
export function openVoiceStudio(): void {
  const exe = voiceStudioExe()
  if (exe) {
    const child = spawn(/*turbopackIgnore: true*/ exe, [], { detached: true, stdio: "ignore", windowsHide: false })
    child.unref()
    cache = null
    return
  }
  const source = voiceStudioSource()
  if (source && process.platform === "win32") {
    // sources : « bun run dev » dans une fenêtre visible (dépendances, serveur, puis l'application)
    const child = spawn("cmd.exe", ["/c", "start", "\"VoiceStudio\"", "/D", `"${source}"`, "cmd", "/k", "bun run dev"], {
      detached: true,
      stdio: "ignore",
      windowsHide: false,
      windowsVerbatimArguments: true,
    })
    child.unref()
    cache = null
    return
  }
  throw new Error("VoiceStudio n’est pas trouvé sur ce PC : installe-le d’abord (ou renseigne VOICESTUDIO_EXE / VOICESTUDIO_DIR).")
}

/** Lance l'installateur officiel dans une fenêtre visible (Windows). */
export function installVoiceStudio(): void {
  if (process.platform !== "win32")
    throw new Error(`Installation automatique prévue pour Windows. Ailleurs, suis ${VOICESTUDIO_RELEASES}`)
  const script = path.join(/*turbopackIgnore: true*/ process.cwd(), "INSTALLER-VOICESTUDIO.bat")
  if (!existsSync(script)) throw new Error("INSTALLER-VOICESTUDIO.bat est introuvable dans le dossier du studio.")
  // « start » ouvre une nouvelle console : l'utilisateur voit le téléchargement et l'installateur.
  const child = spawn("cmd.exe", ["/c", "start", "\"Installation VoiceStudio\"", "cmd", "/k", `"${script}"`], {
    detached: true,
    stdio: "ignore",
    windowsHide: false,
    windowsVerbatimArguments: true,
  })
  child.unref()
  cache = null
}
