import "server-only"

import { spawn, type ChildProcess } from "node:child_process"
import { existsSync, promises as fs, readFileSync } from "node:fs"
import path from "node:path"

import { buildJob, collectShot, markPrevisDone, markPrevisFailed, stagingHash } from "./blender"
import { MEDIA_DIR, safeName } from "./media"
import { getProject, logEntry, mutateProject } from "./store"

/**
 * Prévisualisation 3D dans Unreal Engine 5, à la place de Blender (même job.json, mêmes rendus).
 * Le studio crée un petit projet Unreal par film (studio-media/<film>/unreal), lance l'éditeur
 * avec unreal/ai_film_studio_ue.py : un niveau et une séquence par plan, rendu par Movie Render Queue.
 * Le script écrit sa progression dans rendus/ue_progress.log, lu ici.
 */

export const UE_SCRIPT = path.join(/*turbopackIgnore: true*/ process.cwd(), "unreal", "ai_film_studio_ue.py")
const PROJECT_NAME = "AIFilmStudio"

const g = globalThis as typeof globalThis & { __previsRuns?: Set<string>; __unrealRuns?: Map<string, ChildProcess> }
const running = (g.__previsRuns ??= new Set())
const children = (g.__unrealRuns ??= new Map())

/* ---------------- localisation d'Unreal ---------------- */

export type UnrealInstall = { exe: string; version: string }

function versionOf(text: string): number[] {
  const m = /(\d+)\.(\d+)(?:\.(\d+))?/.exec(text)
  return m ? [Number(m[1]), Number(m[2]), Number(m[3] ?? 0)] : [0, 0, 0]
}

function editorIn(root: string): string | null {
  const exe = path.join(root, "Engine", "Binaries", "Win64", "UnrealEditor.exe")
  return existsSync(/*turbopackIgnore: true*/ exe) ? exe : null
}

let cache: { at: number; value: UnrealInstall | null } | null = null

/** Oublie la dernière détection (après une installation, « Vérifier à nouveau »). */
export function resetUnrealCache(): void {
  cache = null
}

const PROGRAM_FILES = () => [...new Set([process.env.ProgramFiles, "C:\\Program Files", "D:\\Program Files"].filter((b): b is string => Boolean(b)))]

/** Dossiers « Epic Games\UE_x.y » présents sur ce PC (installés ou non). */
async function engineFolders(): Promise<string[]> {
  const out: string[] = []
  for (const base of PROGRAM_FILES()) {
    const root = path.join(base, "Epic Games")
    try {
      for (const dir of await fs.readdir(/*turbopackIgnore: true*/ root)) if (/^UE_\d/.test(dir)) out.push(path.join(root, dir))
    } catch {
      // dossier absent
    }
  }
  return out
}

/**
 * Dossiers UE_x.y sans éditeur : restes d'une désinstallation, ou seulement des plugins
 * (Fab, RealityScan…). Ils font croire qu'Unreal est installé alors que le moteur manque.
 */
export async function partialUnrealInstalls(): Promise<string[]> {
  if (process.platform !== "win32") return []
  return (await engineFolders()).filter((dir) => !editorIn(dir)).map((dir) => path.basename(dir))
}

const LAUNCHER_PATHS = () => {
  const x86 = process.env["ProgramFiles(x86)"] ?? "C:\\Program Files (x86)"
  return [
    path.join(x86, "Epic Games", "Launcher", "Portal", "Binaries", "Win64", "EpicGamesLauncher.exe"),
    path.join(x86, "Epic Games", "Launcher", "Portal", "Binaries", "Win32", "EpicGamesLauncher.exe"),
    ...PROGRAM_FILES().map((b) => path.join(b, "Epic Games", "Launcher", "Portal", "Binaries", "Win64", "EpicGamesLauncher.exe")),
  ]
}

/** Le lanceur Epic Games (qui installe Unreal Engine) est-il présent ? */
export function epicLauncherFound(): boolean {
  return process.platform === "win32" && LAUNCHER_PATHS().some((p) => existsSync(/*turbopackIgnore: true*/ p))
}

/**
 * Ouvre l'installateur d'Unreal dans une fenêtre visible : installe le lanceur Epic Games si besoin
 * (winget), puis l'ouvre sur Unreal Engine > Bibliothèque. Le moteur lui-même s'installe dans le
 * lanceur (compte Epic requis) : ça ne peut pas se faire sans l'utilisateur.
 */
export function installUnreal(): void {
  if (process.platform !== "win32") throw new Error("Installation prévue pour Windows : installe Unreal Engine depuis https://www.unrealengine.com/download")
  const script = path.join(/*turbopackIgnore: true*/ process.cwd(), "INSTALLER-UNREAL.bat")
  if (!existsSync(/*turbopackIgnore: true*/ script)) throw new Error("INSTALLER-UNREAL.bat est introuvable dans le dossier du studio.")
  resetUnrealCache()
  const child = spawn("cmd.exe", ["/c", "start", "\"Installation Unreal Engine\"", "cmd", "/k", `"${script}"`], {
    detached: true,
    stdio: "ignore",
    windowsHide: false,
    windowsVerbatimArguments: true,
  })
  child.unref()
}

export async function findUnreal(): Promise<UnrealInstall | null> {
  if (cache && Date.now() - cache.at < 60_000) return cache.value
  const found: UnrealInstall[] = []
  const configured = process.env.STUDIO_UNREAL_PATH?.trim()
  if (configured) {
    const exe = configured.toLowerCase().endsWith(".exe") ? configured : editorIn(configured)
    if (exe && existsSync(/*turbopackIgnore: true*/ exe)) found.push({ exe, version: versionOf(exe).slice(0, 2).join(".") })
  }
  if (!found.length && process.platform === "win32") {
    // Installations connues du lanceur Epic Games
    try {
      const dat = path.join(process.env.ProgramData ?? "C:\\ProgramData", "Epic", "UnrealEngineLauncher", "LauncherInstalled.dat")
      const list = (JSON.parse(readFileSync(/*turbopackIgnore: true*/ dat, "utf8")) as { InstallationList?: Array<{ InstallLocation?: string; AppName?: string; AppVersion?: string }> }).InstallationList ?? []
      for (const item of list) {
        if (!item.InstallLocation || !/^UE_\d/.test(item.AppName ?? "")) continue
        const exe = editorIn(item.InstallLocation)
        if (exe) found.push({ exe, version: versionOf(item.AppName ?? item.AppVersion ?? "").slice(0, 2).join(".") })
      }
    } catch {
      // pas de lanceur Epic
    }
    for (const dir of await engineFolders()) {
      const exe = editorIn(dir)
      if (exe && !found.some((f) => f.exe.toLowerCase() === exe.toLowerCase())) found.push({ exe, version: versionOf(path.basename(dir)).slice(0, 2).join(".") })
    }
  }
  const usable = found.filter((f) => versionOf(f.version)[0]! >= 5)
  usable.sort((a, b) => {
    const [a1, a2] = versionOf(a.version)
    const [b1, b2] = versionOf(b.version)
    return b1! - a1! || b2! - a2!
  })
  cache = { at: Date.now(), value: usable[0] ?? null }
  return cache.value
}

/* ---------------- projet Unreal du film ---------------- */

export function unrealDir(projectId: string): string {
  return path.join(MEDIA_DIR, safeName(projectId), "unreal")
}

export function uprojectPath(projectId: string): string {
  return path.join(unrealDir(projectId), `${PROJECT_NAME}.uproject`)
}

function plansBuilt(projectId: string): boolean {
  return existsSync(/*turbopackIgnore: true*/ path.join(unrealDir(projectId), "Content", "AIFilmStudio", "Plans"))
}

const ENGINE_INI = [
  "[/Script/EngineSettings.GameMapsSettings]",
  "EditorStartupMap=/Engine/Maps/Entry",
  "GameDefaultMap=/Engine/Maps/Entry",
  "",
  "[/Script/Engine.RendererSettings]",
  "r.AllowStaticLighting=False",
  "r.DynamicGlobalIlluminationMethod=1",
  "r.ReflectionMethod=1",
  "r.GenerateMeshDistanceFields=True",
  "r.DefaultFeature.AutoExposure.ExtendDefaultLuminanceRange=True",
  "",
].join("\r\n")

async function ensureProject(projectId: string, version: string): Promise<string> {
  const dir = unrealDir(projectId)
  await fs.mkdir(path.join(dir, "Config"), { recursive: true })
  const uproject = {
    FileVersion: 3,
    EngineAssociation: version,
    Category: "",
    Description: "AI FILM STUDIO — prévisualisation",
    Plugins: [
      { Name: "PythonScriptPlugin", Enabled: true },
      { Name: "EditorScriptingUtilities", Enabled: true },
      { Name: "SequencerScripting", Enabled: true },
      { Name: "MovieRenderPipeline", Enabled: true },
    ],
  }
  const file = uprojectPath(projectId)
  // Ne pas réécrire une association de version que l'utilisateur aurait changée dans Unreal.
  if (!existsSync(/*turbopackIgnore: true*/ file)) await fs.writeFile(file, JSON.stringify(uproject, null, "\t"), "utf8")
  const ini = path.join(dir, "Config", "DefaultEngine.ini")
  if (!existsSync(/*turbopackIgnore: true*/ ini)) await fs.writeFile(ini, ENGINE_INI, "utf8")
  return file
}

/* ---------------- lancement ---------------- */

function quoteArgs(exe: string, args: string[]): { argv0: string; args: string[] } {
  // Unreal lit sa ligne de commande tel quel : « -Cle="valeur avec espaces" ».
  return { argv0: `"${exe}"`, args }
}

export async function startUnrealPrevis(projectId: string, mode: "build" | "render", shots?: string[]): Promise<void> {
  if (running.has(projectId)) throw new Error("Un rendu 3D est déjà en cours pour ce film.")
  const ue = await findUnreal()
  if (!ue) throw new Error("Unreal Engine 5 introuvable : installe-le avec le lanceur Epic Games, ou renseigne STUDIO_UNREAL_PATH dans .env.local (chemin de UnrealEditor.exe).")
  const project = await getProject(projectId)
  if (!project?.script?.staging) throw new Error("Pas de mise en place 3D.")
  if (mode === "render" && !plansBuilt(projectId)) throw new Error("Aucune scène dans le projet Unreal : construis d'abord les scènes.")

  const dir = unrealDir(projectId)
  const uproject = await ensureProject(projectId, ue.version)
  const job = { ...buildJob(project, mode, shots), outDir: path.join(dir, "rendus"), blendFile: uproject, tool: "unreal" }
  await fs.mkdir(job.outDir, { recursive: true })
  const jobFile = path.join(dir, "job.json")
  await fs.writeFile(jobFile, JSON.stringify(job, null, 1), "utf8")
  await fs.copyFile(UE_SCRIPT, path.join(dir, "ai_film_studio_ue.py"))
  const progressFile = path.join(job.outDir, "ue_progress.log")
  await fs.rm(progressFile, { force: true })
  const total = shots?.length || job.film.shots.length

  await mutateProject(projectId, (p) => {
    p.previs = {
      ...(p.previs ?? { shots: {} }),
      status: "running",
      startedAt: new Date().toISOString(),
      finishedAt: undefined,
      error: undefined,
      progress: { done: 0, total, label: "Unreal démarre (au premier lancement, compilation des shaders : plusieurs minutes)" },
      tool: "unreal",
      toolLabel: `Unreal ${ue.version}`,
      blendFile: path.basename(uproject),
      scriptFile: "unreal/ai_film_studio_ue.py",
    }
    logEntry(p, "info", `Unreal ${ue.version} : ${mode === "build" ? "construction et rendu des scènes" : "rendu depuis le projet Unreal"}.`)
  })

  const { argv0, args } = quoteArgs(ue.exe, [
    `"${uproject}"`,
    `-ExecutePythonScript="${UE_SCRIPT}"`,
    "-unattended",
    "-nosplash",
    "-nopause",
    "-NoSound",
  ])
  running.add(projectId)
  let child: ChildProcess
  try {
    child = spawn(/*turbopackIgnore: true*/ ue.exe, args, {
      argv0,
      windowsVerbatimArguments: true,
      windowsHide: false,
      stdio: "ignore",
      env: { ...process.env, STUDIO_UE_JOB: jobFile },
    })
  } catch (caught) {
    running.delete(projectId)
    throw caught
  }
  children.set(projectId, child)
  void watch(projectId, child, job.outDir, progressFile, path.join(dir, "Saved", "Logs", `${PROJECT_NAME}.log`), job.fps, mode, stagingHash(project.script))
}

/** Arrête un rendu Unreal en cours (ferme l'éditeur lancé par le studio). */
export function stopUnrealPrevis(projectId: string): boolean {
  const child = children.get(projectId)
  if (!child?.pid) return false
  kill(child)
  return true
}

function kill(child: ChildProcess) {
  if (!child.pid) return
  if (process.platform === "win32") spawn("taskkill", ["/PID", String(child.pid), "/T", "/F"], { windowsHide: true, stdio: "ignore" })
  else child.kill("SIGKILL")
}

async function readFrom(file: string, offset: number): Promise<{ text: string; size: number }> {
  try {
    const handle = await fs.open(file, "r")
    try {
      const { size } = await handle.stat()
      if (size <= offset) return { text: "", size }
      const buffer = Buffer.alloc(size - offset)
      await handle.read(buffer, 0, buffer.length, offset)
      return { text: buffer.toString("utf8"), size }
    } finally {
      await handle.close()
    }
  } catch {
    return { text: "", size: offset }
  }
}

async function logErrors(logFile: string): Promise<string> {
  try {
    const text = await fs.readFile(logFile, "utf8")
    return text
      .split(/\r?\n/)
      .filter((l) => /LogPython: Error|Error: |Fatal error|STUDIO_ERROR/.test(l))
      .slice(-4)
      .map((l) => l.replace(/^\[[^\]]*\]\[[^\]]*\]/, "").trim())
      .join(" | ")
      .slice(0, 600)
  } catch {
    return ""
  }
}

async function watch(projectId: string, child: ChildProcess, outDir: string, progressFile: string, logFile: string, fps: number, mode: string, hash: string) {
  let offset = 0
  let logOffset = 0
  let buffer = ""
  const st = {
    engineUsed: "unreal",
    ended: null as "ok" | "erreur" | null,
    endedAt: 0,
    error: null as string | null,
    failure: null as string | null,
    pythonErrorAt: 0,
    exited: false,
    exitCode: null as number | null,
  }
  const pending: Promise<void>[] = []
  child.on("exit", (code) => {
    st.exited = true
    st.exitCode = code
  })
  child.on("error", (e) => {
    st.exited = true
    st.error = `Unreal n'a pas pu démarrer : ${e.message}`
  })

  const onLine = (line: string) => {
    const progress = /^STUDIO_PROGRESS (\d+)\/(\d+) (.*)$/.exec(line)
    if (progress) {
      const label = progress[3]!
      void mutateProject(projectId, (p) => {
        if (p.previs) p.previs.progress = {
          done: Number(progress[1]),
          total: Number(progress[2]),
          label: label === "fin" ? "Encodage" : label.startsWith("construction-") ? `Construction du plan ${label.slice(13)}` : `Rendu du plan ${label}`,
        }
      }).catch(() => {})
    }
    const done = /^STUDIO_SHOT_DONE (\S+) (\d+) (\S+)$/.exec(line)
    if (done) {
      st.engineUsed = done[3]!
      const shotId = done[1]!
      pending.push(
        collectShot(projectId, outDir, shotId, fps)
          .then((shot) => mutateProject(projectId, (p) => {
            if (p.previs) p.previs.shots[shotId] = shot
          }))
          .catch((caught: unknown) => {
            st.failure = caught instanceof Error ? caught.message : String(caught)
          })
      )
    }
    const err = /^STUDIO_ERROR (.*)$/.exec(line)
    if (err) st.error = err[1]!
    const end = /^STUDIO_END (\S+)/.exec(line)
    if (end) {
      st.ended = end[1] === "ok" ? "ok" : "erreur"
      st.endedAt = Date.now()
    }
  }

  try {
    for (;;) {
      await new Promise((r) => setTimeout(r, 1500))
      const chunk = await readFrom(progressFile, offset)
      offset = chunk.size
      if (chunk.text) {
        buffer += chunk.text
        const lines = buffer.split(/\r?\n/)
        buffer = lines.pop() ?? ""
        lines.forEach(onLine)
      }
      // Erreur Python dans l'éditeur (le script n'a pas pu finir) : l'éditeur resterait ouvert.
      const log = await readFrom(logFile, logOffset)
      logOffset = log.size
      if (/LogPython: Error/.test(log.text) && !st.pythonErrorAt) st.pythonErrorAt = Date.now()
      if (st.exited) break
      if (st.pythonErrorAt && !st.ended && Date.now() - st.pythonErrorAt > 90_000) {
        st.error = st.error ?? "le script Python s'est arrêté sur une erreur dans Unreal"
        kill(child)
      }
      if (st.ended && Date.now() - st.endedAt > 180_000) kill(child) // l'éditeur ne se ferme pas tout seul
    }
    // dernières lignes écrites juste avant la fermeture
    const chunk = await readFrom(progressFile, offset)
    if (chunk.text) (buffer + chunk.text).split(/\r?\n/).forEach(onLine)
    await Promise.all(pending)
    if (st.failure) throw new Error(st.failure)
    if (st.error) throw new Error(st.error)
    if (st.ended !== "ok") throw new Error(`Unreal s'est fermé avant la fin du rendu${st.exitCode !== null ? ` (code ${st.exitCode})` : ""}`)
    await markPrevisDone(projectId, mode, hash, st.engineUsed, "Unreal")
  } catch (caught) {
    await Promise.allSettled(pending)
    const message = caught instanceof Error ? caught.message : String(caught)
    await markPrevisFailed(projectId, message, await logErrors(logFile), "Unreal")
  } finally {
    running.delete(projectId)
    children.delete(projectId)
  }
}

/** Ouvre le projet Unreal du film dans l'éditeur (pour retoucher les niveaux et séquences). */
export async function openInUnreal(projectId: string): Promise<void> {
  const ue = await findUnreal()
  if (!ue) throw new Error("Unreal Engine 5 introuvable.")
  if (!plansBuilt(projectId)) throw new Error("Aucune scène dans le projet Unreal : construis d'abord les scènes.")
  if (running.has(projectId)) throw new Error("Un rendu est en cours : attends sa fin avant d'ouvrir Unreal.")
  const file = uprojectPath(projectId)
  const child = spawn(/*turbopackIgnore: true*/ ue.exe, [`"${file}"`], { argv0: `"${ue.exe}"`, windowsVerbatimArguments: true, detached: true, stdio: "ignore", windowsHide: false })
  child.unref()
}
