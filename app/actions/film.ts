"use server"

import { randomUUID } from "node:crypto"

import {
  autoBackup,
  creativeState,
  listBackups,
  parseBackup,
  readBackup,
  removeBackup,
  saveBackup,
  type BackupInfo,
} from "@/lib/film/backups"
import { estimateProject } from "@/lib/film/budget"
import { computeEta, type Eta } from "@/lib/film/eta"
import { blenderVersion, findBlender, openInBlender, previsRunning, stagingHash, startPrevis, type PrevisEngine } from "@/lib/film/blender"
import { epicLauncherFound, findUnreal, installUnreal, partialUnrealInstalls, resetUnrealCache, stopUnrealPrevis } from "@/lib/film/unreal"
import { claudeConfigured, rewriteSequence, stageScript, writeScript } from "@/lib/film/claude"
import { buildPack, ffmpegAvailable, renderFilm, videoDurations } from "@/lib/film/export"
import { parseCast, previewVoice, saveTimelineState, startVoiceRun, voiceRunOf, type VoiceRun } from "@/lib/film/audio"
import {
  installVoiceStudio,
  openVoiceStudio,
  voiceStudioStatus,
  VOICESTUDIO_INSTALL_COMMAND,
  VOICESTUDIO_RELEASES,
} from "@/lib/film/voicestudio"
import { enginesOf, previsSkipped, renderModeOf, shotNeedsPrevis, videoModelChoices } from "@/lib/film/plan"
import { paidGenerationEnabled, readCreds } from "@/lib/film/platform-server"
import { PROVIDER_INFO, isProvider } from "@/lib/film/providers/catalog"
import { magnific } from "@/lib/film/providers/magnific"
import {
  installWangp,
  startWangpDownload,
  wangp,
  wangpDir,
  wangpDownloads,
  wangpModels,
  wangpStatus,
  type WangpDownload,
  type WangpModelState,
} from "@/lib/film/providers/wangp"
import { removeImport } from "@/lib/film/imports"
import { remainingWork, switchRemainingToLocal } from "@/lib/film/local-fallback"
import {
  addVideoVariant,
  contextFor,
  dismissFailures,
  isRunning,
  startProduction,
  stopProduction,
} from "@/lib/film/production"
import {
  BriefSchema,
  briefIssues,
  RENDER_MODES,
  ScriptSchema,
  allShots,
  SequenceSchema,
  scriptIssues,
  type FilmProject,
  type Quality,
  type RenderMode,
  type SoundMode,
} from "@/lib/film/schema"
import { productionStarted, QUALITIES, SOUND_MODES } from "@/lib/film/schema"
import {
  createProject,
  deleteProject,
  getProject,
  listProjects,
  logEntry,
  mutateProject,
  storageName,
} from "@/lib/film/store"

export type StudioEnv = {
  claude: boolean
  higgsfieldKey: boolean
  paidEnabled: boolean
  storage: "supabase" | "fichiers"
  ffmpeg: boolean
  /** version de Blender détectée, ou null */
  blender: string | null
  /** Unreal Engine 5 détecté (version), ou null */
  unreal: string | null
  /** installation d'Unreal depuis le studio */
  unrealSetup: {
    /** dossiers UE_x.y présents sans le moteur (plugins seuls, restes de désinstallation) */
    partial: string[]
    /** lanceur Epic Games présent */
    launcher: boolean
    installable: boolean
  }
  /** WanGP local : dossier détecté, et raison s'il n'est pas utilisable */
  wangp: {
    dir: string | null
    problem: string | null
    running: boolean
    queued: number
    /** modèles du catalogue et s'ils sont déjà téléchargés sur ce PC */
    models: { images: WangpModelState[]; video: WangpModelState[] }
    /** téléchargements de modèles lancés depuis le studio */
    downloads: WangpDownload[]
    /** installation possible depuis le studio (Windows) */
    installable: boolean
  }
  /** clé Magnific présente, ou raison */
  magnific: string | null
  /** VoiceStudio (voix locales) : serveur joignable, voix disponibles, application trouvée sur ce PC */
  voicestudio: {
    url: string
    running: boolean
    problem: string | null
    voices: Array<{ id: string; name: string; type: string; language?: string }>
    engines: Array<{ id: string; available: boolean }>
    installed: boolean
    /** dossier des sources (git clone) quand l'application n'est pas installée */
    source: string | null
    installCommand: string
    releases: string
    windows: boolean
  }
}

export type FilmView = {
  project: FilmProject
  running: boolean
  previsRunning: boolean
  /** la mise en place a changé depuis le dernier rendu Blender */
  previsStale: boolean
  /** raccourci « directement dans Blender » en cours (écriture puis construction) */
  fastTrack: FastTrack
  /** temps de génération restant estimé (null sans scénario) */
  eta: Eta | null
  /** durée réelle des prises retenues (shotId -> s) */
  durations: Record<string, number>
  /** génération des voix VoiceStudio en cours */
  voiceRun: VoiceRun
  env: StudioEnv
}

async function env(): Promise<StudioEnv> {
  return {
    claude: claudeConfigured(),
    higgsfieldKey: (await readCreds()) !== null,
    paidEnabled: paidGenerationEnabled(),
    storage: storageName(),
    ffmpeg: await ffmpegAvailable(),
    blender: await detectBlender(),
    unreal: (await findUnreal())?.version ?? null,
    unrealSetup: {
      partial: await partialUnrealInstalls(),
      launcher: epicLauncherFound(),
      installable: process.platform === "win32",
    },
    wangp: {
      dir: wangpDir(),
      problem: await wangp.check(contextFor("-", null)),
      ...wangpStatus(),
      models: wangpModels(),
      downloads: wangpDownloads(),
      installable: process.platform === "win32",
    },
    magnific: await magnific.check(contextFor("-", null)),
    voicestudio: await voiceEnv(),
  }
}

async function voiceEnv(fresh = false): Promise<StudioEnv["voicestudio"]> {
  const s = await voiceStudioStatus(fresh)
  return {
    url: s.url,
    running: s.running,
    problem: s.problem,
    voices: s.voices,
    engines: s.engines,
    installed: s.running || s.exe !== null || s.source !== null,
    source: s.source,
    installCommand: VOICESTUDIO_INSTALL_COMMAND,
    releases: VOICESTUDIO_RELEASES,
    windows: process.platform === "win32",
  }
}

let blenderCache: { at: number; version: string | null } | null = null
async function detectBlender(): Promise<string | null> {
  if (blenderCache && Date.now() - blenderCache.at < 60_000) return blenderCache.version
  const exe = await findBlender()
  const version = exe ? ((await blenderVersion(exe)) ?? "détecté") : null
  blenderCache = { at: Date.now(), version }
  return version
}

function message(caught: unknown): string {
  return caught instanceof Error ? caught.message : String(caught)
}

type Result<T = null> = { ok: true; data: T } | { ok: false; error: string }

async function attempt<T>(fn: () => Promise<T>): Promise<Result<T>> {
  try {
    return { ok: true, data: await fn() }
  } catch (caught) {
    return { ok: false, error: message(caught) }
  }
}

const now = () => new Date().toISOString()

/** Toute modification du scénario annule les validations déjà données. */
function invalidate(p: FilmProject, why: string) {
  if (productionStarted(p)) throw new Error("La production a commencé : le scénario est verrouillé.")
  const had = p.validations.some((v) => v.kind === "scenario" || v.kind === "budget")
  p.validations = p.validations.filter((v) => v.kind === "refus-scenario")
  p.estimate = null
  p.status = p.script ? "scenario" : "brouillon"
  if (had) logEntry(p, "alerte", `Validations annulées : ${why}`)
}

/* ---------------- lecture ---------------- */

export async function getStudioEnv(): Promise<StudioEnv> {
  return env()
}

export async function listFilms(): Promise<{ films: FilmProject[]; env: StudioEnv; running: string[] }> {
  const films = await listProjects()
  return { films, env: await env(), running: films.filter((f) => isRunning(f.id)).map((f) => f.id) }
}

export async function getFilm(id: string): Promise<Result<FilmView>> {
  return attempt(async () => {
    const project = await getProject(id)
    if (!project) throw new Error("Film introuvable")
    const stale = Boolean(project.script?.staging && project.previs?.stagingHash && project.previs.stagingHash !== stagingHash(project.script))
    return {
      project,
      running: isRunning(id),
      previsRunning: previsRunning(id),
      previsStale: stale,
      fastTrack: fastTrackOf(id),
      eta: await computeEta(project),
      durations: await videoDurations(project).catch(() => ({})),
      voiceRun: voiceRunOf(id),
      env: await env(),
    }
  })
}

/* ---------------- 01 projet ---------------- */

export async function createFilm(input: unknown): Promise<Result<string>> {
  return attempt(async () => {
    const parsed = BriefSchema.safeParse(input)
    if (!parsed.success) throw new Error(briefIssues(parsed.error))
    const id = `film-${randomUUID().slice(0, 8)}`
    const t = now()
    await createProject({
      id,
      createdAt: t,
      updatedAt: t,
      status: "brouillon",
      brief: parsed.data,
      script: null,
      scriptHistory: [],
      estimate: null,
      validations: [],
      jobs: [],
      spend: [],
      videoModels: {},
      selections: {},
      cutOrder: [],
      exports: [],
      log: [{ at: t, level: "info", message: "Film créé." }],
    })
    await autoBackup(await getProject(id), "creation")
    return id
  })
}

export async function removeFilm(id: string): Promise<Result> {
  return attempt(async () => {
    if (isRunning(id)) throw new Error("Arrête la production avant de supprimer ce film.")
    await deleteProject(id)
    return null
  })
}

export async function updateBrief(id: string, input: unknown): Promise<Result> {
  return attempt(async () => {
    const parsed = BriefSchema.safeParse(input)
    if (!parsed.success) throw new Error(briefIssues(parsed.error))
    await mutateProject(id, (p) => {
      if (productionStarted(p)) throw new Error("La production a commencé : la fiche est verrouillée.")
      p.brief = parsed.data
      if (p.validations.some((v) => v.kind === "budget")) {
        p.validations = p.validations.filter((v) => v.kind !== "budget")
        p.status = "scenario_valide"
        logEntry(p, "alerte", "Validation du budget annulée : paramètres modifiés.")
      }
      p.estimate = null
    })
    return null
  })
}

/* ---------------- 02 scénario ---------------- */

export async function generateScript(id: string): Promise<Result> {
  return attempt(async () => {
    const project = await getProject(id)
    if (!project) throw new Error("Film introuvable")
    if (productionStarted(project)) throw new Error("La production a commencé : le scénario est verrouillé.")
    const story = await writeScript(project.brief)
    let script = story
    let stagingError: string | null = null
    const withStaging = !previsSkipped(project)
    if (withStaging) {
      try {
        script = { ...story, staging: await stageScript(project.brief, story) }
      } catch (caught) {
        stagingError = message(caught)
      }
    }
    await mutateProject(id, (p) => {
      if (p.script) p.scriptHistory.push({ at: now(), script: p.script })
      invalidate(p, "nouveau scénario")
      p.script = script
      p.status = "scenario"
      p.videoModels = {}
      logEntry(p, "info", "Scénario écrit par Claude.")
      if (stagingError) logEntry(p, "alerte", `Mise en place 3D à refaire : ${stagingError}`)
      else if (withStaging) logEntry(p, "info", "Mise en place 3D écrite par Claude.")
    })
    await autoBackup(await getProject(id), "scenario-ecrit")
    return null
  })
}

export async function saveScript(id: string, input: unknown): Promise<Result> {
  return attempt(async () => {
    const parsed = ScriptSchema.safeParse(input)
    if (!parsed.success)
      throw new Error(parsed.error.issues.slice(0, 5).map((i) => `${i.path.join(".")} : ${i.message}`).join(" ; "))
    const issues = scriptIssues(parsed.data)
    if (issues.length) throw new Error(issues.join(" ; "))
    await mutateProject(id, (p) => {
      if (p.script) p.scriptHistory.push({ at: now(), script: p.script })
      invalidate(p, "scénario modifié")
      p.script = parsed.data
      p.status = "scenario"
      logEntry(p, "info", "Scénario modifié.")
    })
    return null
  })
}

export async function regenerateSequence(id: string, sequenceId: string, instruction: string): Promise<Result> {
  return attempt(async () => {
    const project = await getProject(id)
    if (!project?.script) throw new Error("Pas de scénario")
    const sequence = SequenceSchema.parse(
      await rewriteSequence(project.brief, project.script, sequenceId, instruction.slice(0, 1000))
    )
    await mutateProject(id, (p) => {
      if (!p.script) return
      p.scriptHistory.push({ at: now(), script: p.script })
      invalidate(p, "séquence régénérée")
      p.script = {
        ...p.script,
        sequences: p.script.sequences.map((s) => (s.id === sequenceId ? sequence : s)),
      }
      logEntry(p, "info", `Séquence ${sequenceId} régénérée par Claude.`)
    })
    return null
  })
}

export async function restoreScript(id: string, index: number): Promise<Result> {
  return attempt(async () => {
    await mutateProject(id, (p) => {
      const entry = p.scriptHistory[index]
      if (!entry) throw new Error("Version introuvable")
      if (p.script) p.scriptHistory.push({ at: now(), script: p.script })
      invalidate(p, "version précédente restaurée")
      p.script = entry.script
      p.status = "scenario"
    })
    return null
  })
}

/* ---------------- scènes 3D (Blender) ---------------- */

/** Claude (re)fait la mise en place 3D sans toucher à l'histoire. */
export async function stageFilm(id: string): Promise<Result> {
  return attempt(async () => {
    const project = await getProject(id)
    if (!project?.script) throw new Error("Pas de scénario")
    if (productionStarted(project)) throw new Error("La production a commencé.")
    const staging = await stageScript(project.brief, project.script)
    await mutateProject(id, (p) => {
      if (!p.script) return
      p.script = { ...p.script, staging }
      p.estimate = null
      if (p.validations.some((v) => v.kind === "budget")) {
        p.validations = p.validations.filter((v) => v.kind !== "budget")
        p.status = "scenario_valide"
      }
      logEntry(p, "info", "Mise en place 3D écrite par Claude.")
    })
    await autoBackup(await getProject(id), "mise-en-place")
    return null
  })
}

const ENGINES: PrevisEngine[] = ["eevee", "workbench", "cycles"]

export async function buildPrevis(id: string, engine: PrevisEngine = "eevee"): Promise<Result> {
  return attempt(async () => {
    const project = await getProject(id)
    if ((project && productionStarted(project))) throw new Error("La production a commencé : les rendus Blender sont figés.")
    await startPrevis(id, "build", undefined, ENGINES.includes(engine) ? engine : "eevee")
    return null
  })
}

export async function renderPrevis(id: string, shotIds?: string[], engine?: PrevisEngine): Promise<Result> {
  return attempt(async () => {
    const project = await getProject(id)
    if ((project && productionStarted(project))) throw new Error("La production a commencé : les rendus Blender sont figés.")
    await startPrevis(id, "render", shotIds, engine && ENGINES.includes(engine) ? engine : undefined)
    return null
  })
}

export async function openBlender(id: string): Promise<Result> {
  return attempt(async () => {
    await openInBlender(id)
    return null
  })
}

export async function setRenderMode(id: string, mode: RenderMode): Promise<Result> {
  return attempt(async () => {
    if (!RENDER_MODES.includes(mode)) throw new Error("Mode inconnu")
    await mutateProject(id, (p) => {
      if (productionStarted(p)) throw new Error("La production a commencé.")
      p.renderMode = mode
      p.videoModels = {}
      p.estimate = null
      if (p.validations.some((v) => v.kind === "budget")) {
        p.validations = p.validations.filter((v) => v.kind !== "budget")
        p.status = "scenario_valide"
      }
      logEntry(p, "info", `Mode de rendu Higgsfield : ${mode}.`)
    })
    return null
  })
}

export async function setEngines(
  id: string,
  engines: { images: string; video: string; imageModel?: string }
): Promise<Result> {
  return attempt(async () => {
    if (!isProvider(engines.images) || !isProvider(engines.video)) throw new Error("Moteur inconnu")
    const images = engines.images
    const video = engines.video
    if (engines.imageModel && !PROVIDER_INFO[images].imageModels.some((m) => m.id === engines.imageModel))
      throw new Error("Modèle d'image inconnu pour ce moteur")
    await mutateProject(id, (p) => {
      if (productionStarted(p)) throw new Error("La production a commencé : les moteurs sont figés pour ce film.")
      p.engines = { images, video, imageModel: engines.imageModel || undefined }
      p.videoModels = {}
      p.estimate = null
      if (p.validations.some((v) => v.kind === "budget")) {
        p.validations = p.validations.filter((v) => v.kind !== "budget")
        p.status = "scenario_valide"
      }
      logEntry(p, "info", `Moteurs : images ${PROVIDER_INFO[images].label}, vidéo ${PROVIDER_INFO[video].label}.`)
    })
    return null
  })
}

export async function decideScript(id: string, approved: boolean, note: string): Promise<Result> {
  return attempt(async () => {
    await mutateProject(id, (p) => {
      if (!p.script) throw new Error("Aucun scénario à valider")
      if (productionStarted(p)) throw new Error("La production a déjà commencé.")
      const shots = p.script.sequences.reduce((s, q) => s + q.shots.length, 0)
      if (approved) {
        p.validations = p.validations.filter((v) => v.kind !== "scenario" && v.kind !== "budget")
        p.validations.push({ kind: "scenario", at: now(), note: note.slice(0, 500), snapshot: { shots } })
        p.status = "scenario_valide"
        p.estimate = null
        logEntry(p, "info", "Validation 1 : scénario validé.")
      } else {
        p.validations = p.validations.filter((v) => v.kind !== "scenario" && v.kind !== "budget")
        p.validations.push({ kind: "refus-scenario", at: now(), note: note.slice(0, 500) })
        p.status = "scenario"
        logEntry(p, "alerte", `Scénario refusé${note ? ` : ${note}` : ""}.`)
      }
    })
    if (approved) await autoBackup(await getProject(id), "scenario-valide")
    return null
  })
}

/* ---------------- budget ---------------- */

export async function setVideoModel(id: string, shotId: string, modelId: string): Promise<Result> {
  return attempt(async () => {
    await mutateProject(id, (p) => {
      if (!videoModelChoices(enginesOf(p).video, renderModeOf(p)).some((m) => m.id === modelId)) throw new Error("Modèle inconnu pour ce moteur et ce mode de rendu")
      if (productionStarted(p)) throw new Error("La production a commencé.")
      p.videoModels[shotId] = modelId
      if (p.validations.some((v) => v.kind === "budget")) {
        p.validations = p.validations.filter((v) => v.kind !== "budget")
        p.status = "scenario_valide"
      }
      p.estimate = null
    })
    return null
  })
}

export async function setBudgetSettings(
  id: string,
  settings: { budgetMaxUsd: number; quality: Quality; soundMode: SoundMode }
): Promise<Result> {
  return attempt(async () => {
    const budget = Number(settings.budgetMaxUsd)
    if (!Number.isFinite(budget) || budget < 1 || budget > 1000) throw new Error("Budget entre 1 et 1000 $")
    if (!QUALITIES.includes(settings.quality) || !SOUND_MODES.includes(settings.soundMode))
      throw new Error("Paramètre invalide")
    await mutateProject(id, (p) => {
      if (productionStarted(p)) {
        // En production, seul le plafond peut être relevé ou abaissé.
        p.brief.budgetMaxUsd = budget
        logEntry(p, "info", `Budget maximum modifié : ${budget} $`)
        return
      }
      const changed = p.brief.quality !== settings.quality || p.brief.soundMode !== settings.soundMode
      p.brief = { ...p.brief, budgetMaxUsd: budget, quality: settings.quality, soundMode: settings.soundMode }
      if (changed) {
        p.estimate = null
        p.videoModels = {}
      }
      if (p.validations.some((v) => v.kind === "budget")) {
        p.validations = p.validations.filter((v) => v.kind !== "budget")
        p.status = "scenario_valide"
        logEntry(p, "alerte", "Validation du budget annulée : paramètres modifiés.")
      }
    })
    return null
  })
}

export async function computeEstimate(id: string): Promise<Result> {
  return attempt(async () => {
    const project = await getProject(id)
    if (!project?.script) throw new Error("Pas de scénario")
    if (!project.validations.some((v) => v.kind === "scenario")) throw new Error("Valide d'abord le scénario.")
    if (!allShots(project.script).filter((s) => shotNeedsPrevis(project, s.id)).every((s) => project.previs?.shots[s.id]))
      throw new Error("Rends d'abord toutes les scènes 3D dans Blender (espace Scènes 3D), ou passe cette étape : le rendu final part de ces images.")
    if (project.previs?.status === "running") throw new Error("Un rendu Blender est en cours.")
    const estimate = await estimateProject(project, await readCreds())
    await mutateProject(id, (p) => {
      p.estimate = estimate
      logEntry(p, "info", `Estimation : ${estimate.totalUsd} $ (marge incluse)${estimate.allFromApi ? "" : " — partiellement hors API"}.`)
    })
    return null
  })
}

export async function validateBudget(id: string, acceptUnverified: boolean, note: string): Promise<Result> {
  return attempt(async () => {
    await mutateProject(id, (p) => {
      if (!p.validations.some((v) => v.kind === "scenario")) throw new Error("Scénario non validé.")
      if (!p.estimate) throw new Error("Calcule d'abord l'estimation.")
      if (p.estimate.totalUsd > p.brief.budgetMaxUsd)
        throw new Error(
          `L'estimation (${p.estimate.totalUsd} $ marge incluse) dépasse le budget maximum (${p.brief.budgetMaxUsd} $). Change de qualité, de modèles ou relève le plafond.`
        )
      if (!p.estimate.allFromApi && !acceptUnverified)
        throw new Error("Certaines lignes ne viennent pas de l'API Higgsfield : coche la case pour accepter une estimation non vérifiée.")
      p.validations = p.validations.filter((v) => v.kind !== "budget")
      p.validations.push({
        kind: "budget",
        at: now(),
        note: note.slice(0, 500),
        snapshot: { budgetMaxUsd: p.brief.budgetMaxUsd, estimateUsd: p.estimate.totalUsd },
      })
      p.status = "budget_valide"
      logEntry(p, "info", `Validation 2 : budget validé (plafond ${p.brief.budgetMaxUsd} $, estimation ${p.estimate.totalUsd} $).`)
    })
    await autoBackup(await getProject(id), "budget-valide")
    return null
  })
}

/* ---------------- 04 production ---------------- */

export async function launchProduction(id: string): Promise<Result> {
  return attempt(async () => {
    await startProduction(id, contextFor(id, await readCreds()))
    return null
  })
}

export async function haltProduction(id: string): Promise<Result> {
  return attempt(async () => {
    await stopProduction(id, contextFor(id, await readCreds()))
    return null
  })
}

export async function retryFailed(id: string, key?: string): Promise<Result<number>> {
  return attempt(async () => {
    const n = await dismissFailures(id, key)
    await startProduction(id, contextFor(id, await readCreds()))
    return n
  })
}

export async function requestVariant(id: string, shotId: string): Promise<Result> {
  return attempt(async () => {
    await addVideoVariant(id, shotId, contextFor(id, await readCreds()))
    return null
  })
}

/* ---------------- 05 final cut ---------------- */

export async function selectVariant(id: string, shotId: string, jobId: string): Promise<Result> {
  return attempt(async () => {
    await mutateProject(id, (p) => {
      const job = p.jobs.find((j) => j.id === jobId && j.kind === "video" && j.targetId === shotId && j.status === "completed")
      if (!job) throw new Error("Variante introuvable")
      p.selections[shotId] = jobId
    })
    return null
  })
}

export async function setCutOrder(id: string, order: string[]): Promise<Result> {
  return attempt(async () => {
    await mutateProject(id, (p) => {
      const ids = new Set(p.script?.sequences.flatMap((s) => s.shots.map((x) => x.id)) ?? [])
      if (order.length !== ids.size || !order.every((o) => ids.has(o))) throw new Error("Ordre invalide")
      p.cutOrder = order
    })
    return null
  })
}

export async function exportFilm(id: string): Promise<Result<string>> {
  return attempt(async () => {
    const project = await getProject(id)
    if (!project) throw new Error("Film introuvable")
    return renderFilm(project)
  })
}

export async function exportPack(id: string): Promise<Result<string>> {
  return attempt(async () => {
    const project = await getProject(id)
    if (!project) throw new Error("Film introuvable")
    return buildPack(project)
  })
}

/* ---------------- étapes facultatives ---------------- */

/**
 * Passer (ou reprendre) une étape facultative. Les deux validations restent obligatoires :
 * changer de parcours annule seulement l'estimation et la validation du budget.
 */
export async function setSkips(id: string, skips: { previs?: boolean; references?: boolean }): Promise<Result> {
  return attempt(async () => {
    await mutateProject(id, (p) => {
      if (productionStarted(p)) throw new Error("La production a commencé : le parcours est figé pour ce film.")
      if (p.previs?.status === "running") throw new Error("Un rendu Blender est en cours : attends sa fin.")
      const next = { ...(p.skips ?? {}) }
      if (typeof skips.previs === "boolean") next.previs = skips.previs
      if (typeof skips.references === "boolean") next.references = skips.references
      const changed = Boolean(next.previs) !== Boolean(p.skips?.previs) || Boolean(next.references) !== Boolean(p.skips?.references)
      if (!changed) return
      p.skips = next
      p.estimate = null
      if (p.validations.some((v) => v.kind === "budget")) {
        p.validations = p.validations.filter((v) => v.kind !== "budget")
        p.status = "scenario_valide"
        logEntry(p, "alerte", "Validation du budget annulée : parcours modifié.")
      }
      if (typeof skips.previs === "boolean")
        logEntry(p, "info", skips.previs ? "Étape passée : scènes 3D Blender (images clés d’après le découpage)." : "Étape reprise : scènes 3D Blender.")
      if (typeof skips.references === "boolean")
        logEntry(p, "info", skips.references ? "Étape passée : images de référence des personnages et décors." : "Étape reprise : images de référence.")
    })
    return null
  })
}

/* ---------------- sauvegardes ---------------- */

export async function listFilmBackups(id: string): Promise<Result<BackupInfo[]>> {
  return attempt(() => listBackups(id))
}

export async function backupFilm(id: string, label: string): Promise<Result<BackupInfo>> {
  return attempt(async () => {
    const project = await getProject(id)
    if (!project) throw new Error("Film introuvable")
    const info = await saveBackup(project, "manuelle", label)
    await mutateProject(id, (p) => logEntry(p, "info", `Sauvegarde enregistrée${info.label ? ` : ${info.label}` : ""}.`))
    return info
  })
}

export async function deleteFilmBackup(id: string, file: string): Promise<Result> {
  return attempt(async () => {
    await removeBackup(id, file)
    return null
  })
}

/**
 * Remet le film dans l'état d'une sauvegarde (fiche, scénario, mise en place, choix).
 * Possible tant que la production n'a pas commencé. L'état actuel est d'abord sauvegardé.
 */
export async function restoreFilmBackup(id: string, file: string): Promise<Result> {
  return attempt(async () => {
    if (isRunning(id)) throw new Error("Arrête la production avant de restaurer.")
    const backup = await readBackup(id, file)
    const current = await getProject(id)
    if (!current) throw new Error("Film introuvable")
    if (productionStarted(current))
      throw new Error("La production a commencé sur ce film : restaure plutôt cette sauvegarde comme nouveau film.")
    await saveBackup(current, "avant-restauration")
    await mutateProject(id, (p) => {
      if (productionStarted(p)) throw new Error("La production a commencé sur ce film : restaure plutôt cette sauvegarde comme nouveau film.")
      Object.assign(p, creativeState(backup.project))
      p.estimate = null
      logEntry(p, "info", `Sauvegarde du ${new Date(backup.savedAt).toLocaleString("fr-FR")} restaurée.`)
    })
    return null
  })
}

async function createFromBackup(saved: FilmProject, savedAt: string, suffix: string): Promise<string> {
  const id = `film-${randomUUID().slice(0, 8)}`
  const t = now()
  const state = creativeState(saved)
  const project: FilmProject = {
    id,
    createdAt: t,
    updatedAt: t,
    ...state,
    brief: { ...state.brief, title: `${state.brief.title}${suffix}`.slice(0, 120) },
    estimate: null,
    jobs: [],
    spend: [],
    selections: {},
    cutOrder: [],
    exports: [],
    log: [{ at: t, level: "info", message: `Film recréé depuis une sauvegarde du ${new Date(savedAt).toLocaleString("fr-FR")}.` }],
  }
  await createProject(project)
  await autoBackup(project, "import")
  return id
}

/** Recrée un film à partir d'une sauvegarde de ce studio (le film d'origine reste intact). */
export async function duplicateFromBackup(id: string, file: string): Promise<Result<string>> {
  return attempt(async () => {
    const backup = await readBackup(id, file)
    return createFromBackup(backup.project, backup.savedAt, " (copie)")
  })
}

/** Importe un fichier de sauvegarde téléchargé (depuis ce PC ou un autre). */
export async function importFilmBackup(text: string): Promise<Result<string>> {
  return attempt(async () => {
    if (text.length > 30_000_000) throw new Error("Fichier trop volumineux pour une sauvegarde.")
    const backup = parseBackup(text)
    return createFromBackup(backup.project, backup.savedAt, "")
  })
}

/* ---------------- raccourci vers Blender ---------------- */

type FastTrack = { running: boolean; step: "ecriture" | "mise-en-place" | "construction" | null; error: string | null }
const fastRuns = ((globalThis as typeof globalThis & { __fastTrack?: Map<string, FastTrack> }).__fastTrack ??= new Map())

function fastTrackOf(id: string): FastTrack {
  return fastRuns.get(id) ?? { running: false, step: null, error: null }
}

/**
 * Directement aux scènes 3D : Claude écrit le scénario et la mise en place si besoin,
 * puis Blender construit et rend chaque plan. Tourne en arrière-plan (l'espace Scènes 3D
 * suit l'avancement). Rien n'est payé chez un moteur d'images : la relecture et les
 * validations restent à faire avant la production.
 */
export async function fastTrackBlender(id: string, engine?: PrevisEngine): Promise<Result> {
  return attempt(async () => {
    const start = await getProject(id)
    if (!start) throw new Error("Film introuvable")
    if (productionStarted(start)) throw new Error("La production a commencé : les rendus Blender sont figés.")
    if (fastTrackOf(id).running || previsRunning(id)) throw new Error("Un rendu Blender est déjà en cours pour ce film.")
    if (start.previsTool === "unreal") {
      if (!(await findUnreal())) throw new Error("Unreal Engine 5 introuvable : installe-le avec le lanceur Epic Games, ou renseigne STUDIO_UNREAL_PATH dans .env.local.")
    } else if (!(await findBlender()))
      throw new Error("Blender introuvable : installe Blender (blender.org) ou renseigne STUDIO_BLENDER_PATH dans .env.local.")
    if ((!start.script || !start.script.staging) && !claudeConfigured())
      throw new Error("Clé Anthropic manquante : renseigne ANTHROPIC_API_KEY dans .env.local puis redémarre le studio.")
    const state: FastTrack = { running: true, step: null, error: null }
    fastRuns.set(id, state)
    void (async () => {
      try {
        if (start.skips?.previs) {
          const r = await setSkips(id, { previs: false })
          if (!r.ok) throw new Error(r.error)
        }
        if (!start.script) {
          state.step = "ecriture"
          const r = await generateScript(id)
          if (!r.ok) throw new Error(r.error)
        }
        if (!(await getProject(id))?.script?.staging) {
          state.step = "mise-en-place"
          const r = await stageFilm(id)
          if (!r.ok) throw new Error(r.error)
        }
        state.step = "construction"
        // Sans choix explicite : moteur de .env.local (STUDIO_BLENDER_ENGINE), sinon EEVEE.
        await startPrevis(id, "build", undefined, engine && ENGINES.includes(engine) ? engine : undefined)
        fastRuns.delete(id)
      } catch (caught) {
        fastRuns.set(id, { running: false, step: null, error: message(caught) })
        await mutateProject(id, (p) => logEntry(p, "erreur", `Raccourci Blender interrompu : ${message(caught)}`)).catch(() => {})
      }
    })()
    return null
  })
}

/* ---------------- finir avec WanGP (crédits épuisés) ---------------- */

/** Finir automatiquement avec WanGP si les crédits d'un moteur payant sont épuisés. */
export async function setLocalFallback(id: string, on: boolean): Promise<Result> {
  return attempt(async () => {
    await mutateProject(id, (p) => {
      p.localFallback = on
      logEntry(p, "info", on ? "Crédits épuisés : la suite passera automatiquement sur WanGP (modèles déjà téléchargés)." : "Crédits épuisés : la production se mettra en pause.")
    })
    return null
  })
}

/** Ce qui reste à générer (pour l'encadré « Terminer avec WanGP »). */
export async function filmRemaining(id: string): Promise<Result<{ images: number; video: number }>> {
  return attempt(async () => {
    const project = await getProject(id)
    if (!project) throw new Error("Film introuvable")
    return remainingWork(project)
  })
}

/**
 * Bascule manuelle de la suite du film sur WanGP (local, gratuit), puis reprise si demandé.
 * Ce qui est déjà généré est gardé ; aucune dépense supplémentaire n'est possible avec WanGP.
 */
export async function switchToWangp(
  id: string,
  choice: { images: boolean; video: boolean; imageModel?: string; videoModel?: string; endFrames?: boolean },
  resume: boolean
): Promise<Result> {
  return attempt(async () => {
    // En cours de production, la bascule s'applique aux prochaines générations (rien n'est annulé).
    await switchRemainingToLocal(id, choice, "Bascule demandée")
    if (resume && !isRunning(id)) {
      const project = await getProject(id)
      if (project?.validations.some((v) => v.kind === "budget")) await startProduction(id, contextFor(id, await readCreds()))
    }
    return null
  })
}

/* ---------------- images chargées par l'utilisateur ---------------- */

/** Retire une image chargée (personnage, décor, image de début ou de fin). */
export async function removeImageImport(id: string, key: string): Promise<Result> {
  return attempt(async () => {
    await removeImport(id, key)
    return null
  })
}

/* ---------------- voix (VoiceStudio) et timeline ---------------- */

export async function refreshVoiceStudio(): Promise<Result<StudioEnv["voicestudio"]>> {
  return attempt(() => voiceEnv(true))
}

export async function launchVoiceStudio(): Promise<Result> {
  return attempt(async () => {
    openVoiceStudio()
    return null
  })
}

export async function installVoiceStudioApp(): Promise<Result> {
  return attempt(async () => {
    installVoiceStudio()
    return null
  })
}

/** Voix d'un personnage (ou du narrateur). */
export async function setVoiceCast(id: string, speaker: string, input: unknown): Promise<Result> {
  return attempt(async () => {
    const cast = parseCast(input)
    await mutateProject(id, (p) => {
      if (speaker !== "narrateur" && !p.script?.characters.some((c) => c.id === speaker)) throw new Error("Personnage inconnu.")
      p.voiceCast = { ...(p.voiceCast ?? {}), [speaker]: cast }
    })
    return null
  })
}

/** Corrige qui dit une réplique, ou son texte (sans toucher au scénario validé). */
export async function setVoiceLine(id: string, key: string, fix: { speaker?: string; text?: string }): Promise<Result> {
  return attempt(async () => {
    if (!/^[A-Za-z0-9_-]{1,64}:[dn]\d{1,3}$/.test(key)) throw new Error("Réplique inconnue.")
    await mutateProject(id, (p) => {
      if (fix.speaker !== undefined && fix.speaker !== "" && fix.speaker !== "narrateur" && !p.script?.characters.some((c) => c.id === fix.speaker))
        throw new Error("Personnage inconnu.")
      const next = { ...(p.voiceLines?.[key] ?? {}) }
      if (fix.speaker !== undefined) next.speaker = fix.speaker || undefined
      if (fix.text !== undefined) next.text = fix.text.trim().slice(0, 2000) || undefined
      const lines = { ...(p.voiceLines ?? {}) }
      if (next.speaker || next.text) lines[key] = next
      else delete lines[key]
      p.voiceLines = lines
    })
    return null
  })
}

/** Génère les voix avec VoiceStudio (local, gratuit) et les pose sur la timeline. */
export async function generateVoices(id: string, keys?: string[]): Promise<Result<number>> {
  return attempt(() => startVoiceRun(id, keys))
}

/** Réplique d'essai pour écouter une voix avant de tout générer. Renvoie le fichier. */
export async function previewVoiceCast(id: string, speaker: string, input: unknown): Promise<Result<string>> {
  return attempt(() => previewVoice(id, speaker, parseCast(input)))
}

/** Enregistre la timeline (clips audio et réglages des pistes). */
export async function saveTimeline(id: string, state: unknown): Promise<Result> {
  return attempt(async () => {
    await saveTimelineState(id, state)
    return null
  })
}

/* ---------------- WanGP : installation et modèles ---------------- */

/** Ouvre l'installateur de WanGP dans une fenêtre (Windows). */
export async function installWangpApp(): Promise<Result> {
  return attempt(async () => {
    installWangp()
    return null
  })
}

/** Télécharge un modèle WanGP maintenant (gratuit), pour ne pas attendre au premier plan. */
export async function downloadWangpModel(model: string): Promise<Result> {
  return attempt(async () => {
    await startWangpDownload(model)
    return null
  })
}

/** État de l'environnement (après une installation, pour revérifier). */
export async function refreshEnv(): Promise<Result<StudioEnv>> {
  resetUnrealCache()
  return attempt(() => env())
}

/* ---------------- Unreal Engine : installation ---------------- */

/** Ouvre l'installateur d'Unreal (lanceur Epic Games) dans une fenêtre (Windows). */
export async function installUnrealApp(): Promise<Result> {
  return attempt(async () => {
    installUnreal()
    return null
  })
}

/** Revérifie tout de suite si Unreal Engine est installé (sans attendre le cache d'une minute). */
export async function checkUnreal(): Promise<Result<string | null>> {
  return attempt(async () => {
    resetUnrealCache()
    return (await findUnreal())?.version ?? null
  })
}

/* ---------------- logiciel 3D (Blender ou Unreal Engine) ---------------- */

export async function setPrevisTool(id: string, tool: "blender" | "unreal"): Promise<Result> {
  return attempt(async () => {
    if (tool !== "blender" && tool !== "unreal") throw new Error("Logiciel inconnu.")
    if (previsRunning(id)) throw new Error("Un rendu 3D est en cours : attends sa fin.")
    // Unreal peut être choisi avant d'être installé : la page Scènes 3D propose alors de l'installer.
    await mutateProject(id, (p) => {
      if (productionStarted(p)) throw new Error("La production a commencé : les rendus 3D sont figés.")
      p.previsTool = tool
      logEntry(p, "info", `Logiciel 3D : ${tool === "unreal" ? "Unreal Engine" : "Blender"}.`)
    })
    return null
  })
}

/** Arrête le rendu Unreal en cours (ferme l'éditeur lancé par le studio). */
export async function stopPrevis(id: string): Promise<Result> {
  return attempt(async () => {
    if (!stopUnrealPrevis(id)) throw new Error("Aucun rendu Unreal en cours pour ce film.")
    return null
  })
}
