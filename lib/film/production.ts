import "server-only"

import { randomUUID } from "node:crypto"

import { committedUsd, round } from "./budget"
import { installedChoice, switchRemainingToLocal } from "./local-fallback"
import { copyLocalResult, downloadResult } from "./media"
import { buildTask, enginesOf, needsEndframe, previsMedia, previsSkipped, referenceKeys, referencesSkipped, renderModeOf, shotNeedsPrevis, type GenTask, type MediaRef, type TaskMedia } from "./plan"
import { paidGenerationEnabled, type Creds } from "./platform-server"
import { looksLikeNoCredits } from "./credits"
import { recordDuration } from "./eta"
import { PROVIDER_INFO, ProviderError, providerOf, type Prepared, type ProviderContext } from "./providers"
import { allShots, TERMINAL, type FilmProject, type Job } from "./schema"
import { getProject, logEntry, mutateProject } from "./store"

/**
 * Moteur de production, commun à tous les moteurs de génération (Higgsfield,
 * WanGP local, Magnific). Tourne dans le processus du serveur Next. La clé
 * Higgsfield n'est gardée qu'en mémoire, le temps de la production.
 *
 * Garanties :
 * - aucune soumission sans scénario validé, prévisualisation Blender complète et
 *   budget validé ; aucune soumission à un moteur payant sans
 *   STUDIO_PAID_GENERATION_ENABLED=true (WanGP local n'est pas concerné) ;
 * - coût évalué juste avant chaque soumission (devis exact Higgsfield, 0 $ en
 *   local, prix indicatif Magnific) ; arrêt si dépensé + réservé + coût > plafond ;
 * - chaque soumission porte une clé enregistrée AVANT l'appel réseau. Moteurs
 *   idempotents (Higgsfield, WanGP) : la reprise renvoie la même requête.
 *   Moteurs non idempotents (Magnific) : jamais de nouvel envoi automatique ;
 *   en cas de doute, le plan est mis en échec avec un message clair ;
 * - arrêt de toute la production au premier échec (failed / nsfw).
 */

const CONCURRENCY = 3
const POLL_MS = 4000
const MAX_RUN_MS = 1000 * 60 * 180

type Run = { ctx: ProviderContext; stop: boolean; promise: Promise<void> }
const g = globalThis as typeof globalThis & { __filmRuns?: Map<string, Run> }
const runs = (g.__filmRuns ??= new Map())

export function isRunning(projectId: string): boolean {
  return runs.has(projectId)
}

export function contextFor(projectId: string, creds: Creds | null): ProviderContext {
  return { projectId, higgsfield: creds, placeholders: false }
}

const ACTIVE: Job["status"][] = ["submitting", "queued", "in_progress"]

function latest(project: FilmProject, key: string, variant = 0): Job | undefined {
  const jobs = project.jobs.filter((j) => j.key === key && j.variant === variant && !j.dismissed)
  return jobs[jobs.length - 1]
}

function done(project: FilmProject, key: string): Job | undefined {
  const job = latest(project, key)
  return job?.status === "completed" && (job.resultUrl || job.localFile) ? job : undefined
}

function mediaOf(job: Job): MediaRef {
  return { file: job.localFile, url: job.resultUrl }
}

type Ready = { kind: Job["kind"]; id: string }

/** Éléments prêts à partir (dépendances terminées) et sans tâche en cours. */
function readyRequests(project: FilmProject): { ready: Ready[]; remaining: number } {
  const script = project.script!
  const ready: Ready[] = []
  let remaining = 0
  const consider = (kind: Job["kind"], id: string, depsOk: boolean) => {
    const job = latest(project, `${kind}:${id}`)
    if (job?.status === "completed") return
    remaining++
    if (job) return // en cours, ou en échec (géré ailleurs)
    if (depsOk) ready.push({ kind, id })
  }
  const mode = renderModeOf(project)
  if (!referencesSkipped(project)) {
    for (const c of script.characters) consider("character", c.id, true)
    for (const s of script.sets) consider("set", s.id, true)
  }
  const noPrevis = previsSkipped(project)
  for (const shot of allShots(script)) {
    const refsOk = referenceKeys(project, shot.id).every((k) => done(project, k))
    const layoutOk = noPrevis || Boolean(project.previs?.shots[shot.id])
    consider("keyframe", shot.id, refsOk && layoutOk)
    if (needsEndframe(project, shot.id)) consider("endframe", shot.id, refsOk && layoutOk)
  }
  for (const shot of allShots(script)) {
    const startOk = Boolean(done(project, `keyframe:${shot.id}`))
    const endOk = !needsEndframe(project, shot.id) || Boolean(done(project, `endframe:${shot.id}`))
    const previsOk = mode !== "restyle" || Boolean(project.previs?.shots[shot.id])
    consider("video", shot.id, startOk && endOk && previsOk)
  }
  return { ready, remaining }
}

/** Entrées d'un élément : rendus Blender + résultats déjà produits (fichiers et/ou URL). */
function mediaFor(project: FilmProject, item: Ready): TaskMedia {
  if (item.kind === "character" || item.kind === "set") return {}
  const blender = previsMedia(project, item.kind, item.id)
  const references = referenceKeys(project, item.id).map((k) => mediaOf(done(project, k)!))
  if (item.kind === "keyframe" || item.kind === "endframe") {
    if (previsSkipped(project)) return { references }
    if (!blender.layout) throw new Error(`Pas de prévisualisation Blender pour le plan ${item.id}`)
    return { layout: blender.layout, references }
  }
  const start = mediaOf(done(project, `keyframe:${item.id}`)!)
  if (renderModeOf(project) === "restyle") {
    if (!blender.source) throw new Error(`Pas d'animatic Blender pour le plan ${item.id}`)
    return { source: blender.source, start, references }
  }
  const end = done(project, `endframe:${item.id}`)
  return { start, end: end ? mediaOf(end) : undefined }
}

function preparedOf(job: Job): Prepared {
  return { provider: job.provider ?? "higgsfield", model: job.model, path: job.path, body: job.body }
}

async function pause(projectId: string, reason: string, code?: FilmProject["pauseCode"]) {
  await mutateProject(projectId, (p) => {
    // En montage (variantes), un refus n'interrompt pas le film : il est seulement journalisé.
    if (p.status === "production" || p.status === "budget_valide" || p.status === "pause") {
      p.status = "pause"
      p.pauseReason = reason
      p.pauseCode = code
    }
    logEntry(p, "alerte", reason)
  })
  const run = runs.get(projectId)
  if (run) run.stop = true
}

function retryable(caught: unknown): boolean {
  return caught instanceof ProviderError ? caught.retryable : true
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

const message = (caught: unknown) => (caught instanceof Error ? caught.message : String(caught))

/**
 * Crédits épuisés chez un moteur payant : le plan est mis en échec, puis, si le film
 * l'autorise (« finir avec WanGP »), ce qui reste passe sur WanGP avec des modèles déjà
 * téléchargés et la production continue ; sinon pause avec l'explication.
 */
async function onNoCredits(projectId: string, job: Job, label: string, detail: string): Promise<"replan" | false> {
  const isImage = job.kind !== "video"
  const already = await mutateProject(projectId, (p) => {
    const j = p.jobs.find((x) => x.id === job.id)
    if (!j) return false
    j.status = "failed"
    j.error = detail
    j.updatedAt = new Date().toISOString()
    // Étape déjà basculée sur un moteur local (autre refus juste avant) : on relance ce plan en local.
    const now = enginesOf(p)[isImage ? "images" : "video"]
    if (PROVIDER_INFO[now].local) {
      j.dismissed = true
      logEntry(p, "info", `${j.key} : refusé faute de crédits, relancé avec ${PROVIDER_INFO[now].label}.`)
      return true
    }
    return false
  })
  if (already) return "replan"
  const project = await getProject(projectId)
  const engines = project ? enginesOf(project) : null
  const provider = job.provider ?? "higgsfield"
  const surfaces = { images: engines?.images === provider, video: engines?.video === provider }
  const advice = `Recharge ton compte ${label}, ou bascule la suite sur WanGP (espace 05 · Production) : ce qui est déjà généré est gardé.`
  if (!project?.localFallback) {
    await pause(projectId, `Crédits ${label} épuisés. ${advice}`, "credits")
    return false
  }
  const pick = installedChoice()
  const choice = {
    images: surfaces.images && Boolean(pick.imageModel),
    video: surfaces.video && Boolean(pick.videoModel),
    imageModel: pick.imageModel,
    videoModel: pick.videoModel,
    // Images restées sur le moteur à sec : pas d'images de fin supplémentaires.
    endFrames: surfaces.images && !pick.imageModel ? false : undefined,
  }
  const blocked = (surfaces.images && !choice.images) || (surfaces.video && !choice.video)
  if (choice.images || choice.video) {
    try {
      await switchRemainingToLocal(projectId, choice, `Crédits ${label} épuisés`)
    } catch (caught) {
      await pause(projectId, `Crédits ${label} épuisés et bascule sur WanGP impossible : ${message(caught)}`, "credits")
      return false
    }
  }
  if (blocked) {
    const missing = surfaces.images && !choice.images ? "d’image" : "vidéo"
    await pause(
      projectId,
      `Crédits ${label} épuisés. Aucun modèle ${missing} WanGP n’est encore téléchargé sur ce PC : choisis-en un dans l’espace 05 (il se téléchargera au premier usage), ou recharge ton compte ${label}.`,
      "credits"
    )
    return false
  }
  return "replan"
}

/**
 * Soumission protégée par le budget et l'idempotence. Retourne false si la production
 * doit s'arrêter, « replan » si les moteurs viennent de changer (crédits épuisés).
 */
export async function submitGuarded(
  projectId: string,
  ctx: ProviderContext,
  task: GenTask | null,
  variant: number,
  existing?: Job
): Promise<boolean | "replan"> {
  const providerId = existing?.provider ?? task?.provider ?? "higgsfield"
  const provider = providerOf(providerId)
  if (!provider.info.local && !paidGenerationEnabled()) {
    await pause(projectId, `Génération payante désactivée (STUDIO_PAID_GENERATION_ENABLED=false) : ${provider.info.label} est un service payant.`)
    return false
  }

  let job = existing
  if (!job) {
    if (!task) return false
    let prepared: Prepared
    let usd: number
    try {
      prepared = await provider.prepare(task, ctx)
      usd = (await provider.estimate(prepared, ctx)).usd
    } catch (caught) {
      await pause(projectId, `Préparation impossible pour « ${task.label} » (${provider.info.label}) : ${message(caught)}. Rien n'a été soumis.`)
      return false
    }
    const created = await mutateProject(projectId, (p): Job | string => {
      if (!p.validations.some((v) => v.kind === "budget")) return "Budget non validé."
      const { spent, reserved } = committedUsd(p)
      const max = p.brief.budgetMaxUsd
      if (spent + reserved + usd > max + 1e-9)
        return `Budget atteint : ${round(spent)} $ dépensés + ${round(reserved)} $ en cours + ${round(usd)} $ pour « ${task.label} » dépasseraient ${max} $.`
      const previous = p.jobs.filter((j) => j.key === task.key && j.variant === variant)
      const now = new Date().toISOString()
      const fresh: Job = {
        id: randomUUID(),
        provider: prepared.provider,
        key: task.key,
        kind: task.kind,
        targetId: task.targetId,
        attempt: previous.length + 1,
        variant,
        model: prepared.model,
        path: prepared.path,
        body: prepared.body,
        idempotencyKey: randomUUID(),
        status: "submitting",
        estimatedUsd: usd,
        createdAt: now,
        updatedAt: now,
      }
      p.jobs.push(fresh)
      logEntry(p, "info", `Soumission ${provider.info.label} : ${task.label} (${prepared.model}, ${usd ? `~${round(usd)} $` : "gratuit"})`)
      return fresh
    })
    if (typeof created === "string") {
      await pause(projectId, created)
      return false
    }
    job = created
  } else if (!provider.info.idempotent) {
    // Envoi interrompu vers un moteur sans idempotence : impossible de savoir s'il est parti.
    await failJob(projectId, job, `Envoi à ${provider.info.label} interrompu : il a peut-être été pris en compte. Vérifie ton tableau de bord ${provider.info.label} avant de relancer ce plan.`)
    return false
  }

  const maxAttempts = provider.info.idempotent ? 4 : 1
  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    try {
      const queued = await provider.submit(preparedOf(job), job.idempotencyKey, ctx)
      await mutateProject(projectId, (p) => {
        const j = p.jobs.find((x) => x.id === job!.id)
        if (!j) return
        j.requestId = queued.requestId
        j.status = queued.status
        j.updatedAt = new Date().toISOString()
      })
      return true
    } catch (caught) {
      if (attempt < maxAttempts - 1 && retryable(caught)) {
        await sleep(2000 * (attempt + 1))
        continue // même clé : aucune double facturation
      }
      if (caught instanceof ProviderError && caught.code === "credits")
        return onNoCredits(projectId, job, provider.info.label, message(caught))
      const doubt = !provider.info.idempotent && retryable(caught)
      await failJob(
        projectId,
        job,
        doubt
          ? `${message(caught)} — l'envoi a peut-être abouti chez ${provider.info.label} : vérifie ton tableau de bord avant de relancer.`
          : `Soumission refusée : ${message(caught)}`
      )
      return false
    }
  }
  return false
}

async function failJob(projectId: string, job: Job, reason: string) {
  await mutateProject(projectId, (p) => {
    const j = p.jobs.find((x) => x.id === job.id)
    if (!j) return
    j.status = "failed"
    j.error = reason
    j.updatedAt = new Date().toISOString()
  })
  await pause(projectId, reason)
}

async function pollActive(projectId: string, ctx: ProviderContext): Promise<boolean> {
  const project = await getProject(projectId)
  if (!project) return false
  const active = project.jobs.filter((j) => (j.status === "queued" || j.status === "in_progress") && j.requestId)
  for (const job of active) {
    const provider = providerOf(job.provider)
    let status
    try {
      status = await provider.poll(job.requestId!, preparedOf(job), ctx)
    } catch {
      continue // nouvel essai au prochain tour
    }
    if (status.status === "completed") {
      let localFile: string | undefined
      let error: string | undefined
      try {
        if (status.localPath) localFile = await copyLocalResult(projectId, job, status.localPath)
        else if (status.url) localFile = await downloadResult(projectId, job, status.url)
      } catch (caught) {
        error = `Résultat disponible mais non récupéré : ${message(caught)}`
      }
      const finished = await mutateProject(projectId, (p) => {
        const j = p.jobs.find((x) => x.id === job.id)
        if (!j || j.status === "completed") return null
        j.status = "completed"
        j.resultUrl = status.url
        j.localFile = localFile
        if (error) j.error = error
        j.updatedAt = new Date().toISOString()
        j.finishedAt = j.updatedAt
        j.progress = undefined
        j.phase = undefined
        p.spend.push({ jobId: j.id, usd: j.estimatedUsd, at: j.updatedAt, label: j.key })
        if (j.kind === "video" && !p.selections[j.targetId]) p.selections[j.targetId] = j.id
        logEntry(p, "info", `Terminé (${provider.info.label}) : ${j.key}${j.variant ? ` (variante ${j.variant})` : ""}`)
        return { project: p, job: { ...j } }
      })
      // Durée réelle mesurée : sert à estimer le temps restant des prochains plans.
      if (finished) await recordDuration(finished.project, finished.job)
    } else if (status.status === "failed" || status.status === "nsfw" || status.status === "canceled") {
      const reason = status.error ?? (status.status === "canceled" ? "annulé" : "échec de génération")
      await mutateProject(projectId, (p) => {
        const j = p.jobs.find((x) => x.id === job.id)
        if (!j) return
        j.status = status.status
        j.error = reason
        j.updatedAt = new Date().toISOString()
      })
      if (status.status !== "canceled") {
        // Higgsfield accepte parfois la requête puis la refuse faute de crédits (« balance is too low »).
        if (status.status === "failed" && !provider.info.local && looksLikeNoCredits(undefined, reason)) {
          if ((await onNoCredits(projectId, job, provider.info.label, reason)) === "replan") continue
          return false
        }
        await pause(projectId, `Génération échouée (${job.key}, ${provider.info.label}) : ${reason}. ${provider.info.local ? "Gratuit en local : relance le plan." : "Non facturé."}`)
        return false
      }
    } else if (status.status === "in_progress") {
      // Début du rendu, puis avancement (WanGP) : écrit seulement quand ça change vraiment.
      const computing = status.phase !== undefined && !/loading|download/i.test(status.phase)
      const changed =
        job.status !== "in_progress" ||
        (status.progress !== undefined && Math.abs((job.progress ?? 0) - status.progress) >= 0.02) ||
        status.phase !== job.phase ||
        (computing && !job.workStartedAt)
      if (changed)
        await mutateProject(projectId, (p) => {
          const j = p.jobs.find((x) => x.id === job.id)
          if (!j || ACTIVE.indexOf(j.status) < 0) return
          const now = new Date().toISOString()
          j.status = "in_progress"
          j.startedAt ??= now
          if (computing) j.workStartedAt ??= now
          if (status.progress !== undefined) j.progress = status.progress
          j.phase = status.phase
          j.step = status.step
          j.steps = status.steps
        })
    }
  }
  return true
}

async function loop(projectId: string, run: Run) {
  const ctx = run.ctx
  const started = Date.now()
  try {
    while (!run.stop && Date.now() - started < MAX_RUN_MS) {
      const project = await getProject(projectId)
      if (!project?.script) break

      // Reprise après redémarrage : tâches enregistrées mais jamais confirmées.
      for (const job of project.jobs.filter((j) => j.status === "submitting" && !j.dismissed)) {
        const resumed = await submitGuarded(projectId, ctx, null, job.variant, job)
        if (resumed === "replan") break
        if (!resumed) return
      }

      const failed = project.jobs.find(
        (j) => (j.status === "failed" || j.status === "nsfw") && !j.dismissed
      )
      if (failed) {
        await pause(projectId, `Plan en échec (${failed.key}) : ${failed.error ?? "erreur"}. Relance-le pour continuer.`)
        return
      }

      const activeCount = project.jobs.filter((j) => ACTIVE.includes(j.status)).length
      const { ready, remaining } = readyRequests(project)

      if (remaining === 0 && activeCount === 0) {
        await mutateProject(projectId, (p) => {
          p.status = "montage"
          p.pauseReason = undefined
          logEntry(p, "info", "Production terminée : tous les plans sont générés.")
        })
        return
      }

      for (const item of ready.slice(0, Math.max(0, CONCURRENCY - activeCount))) {
        let task: GenTask
        try {
          task = buildTask(project, item.kind, item.id, mediaFor(project, item))
        } catch (caught) {
          await pause(projectId, `Préparation de ${item.kind}:${item.id} impossible : ${message(caught)}`)
          return
        }
        const sent = await submitGuarded(projectId, ctx, task, 0)
        if (sent === "replan") break // moteurs changés : on repart de l'état à jour
        if (!sent) return
      }

      if (!(await pollActive(projectId, ctx))) return
      await sleep(POLL_MS)
    }
  } catch (caught) {
    await pause(projectId, `Production interrompue : ${message(caught)}`)
  } finally {
    runs.delete(projectId)
    // Après une pause, continue de suivre les rendus déjà partis (sans rien soumettre).
    void followOnly(projectId, ctx)
  }
}

/** Vérifie que chaque moteur choisi est prêt (clé, WanGP installé…). */
export async function enginesReady(project: FilmProject, ctx: ProviderContext): Promise<string | null> {
  const engines = enginesOf(project)
  for (const id of new Set([engines.images, engines.video])) {
    const reason = await providerOf(id).check(ctx)
    if (reason) return `${PROVIDER_INFO[id].label} : ${reason}`
  }
  const paid = [engines.images, engines.video].some((id) => !PROVIDER_INFO[id].local)
  if (paid && !paidGenerationEnabled())
    return "Génération payante désactivée : passe STUDIO_PAID_GENERATION_ENABLED=true dans .env.local puis redémarre le studio (ou choisis WanGP local pour toutes les étapes)."
  return null
}

export async function startProduction(projectId: string, ctx: ProviderContext): Promise<void> {
  if (runs.has(projectId)) return
  const project = await getProject(projectId)
  if (!project) throw new Error("Film introuvable")
  const notReady = await enginesReady(project, ctx)
  if (notReady) throw new Error(notReady)
  await mutateProject(projectId, (p) => {
    if (!p.validations.some((v) => v.kind === "scenario")) throw new Error("Scénario non validé.")
    if (!p.validations.some((v) => v.kind === "budget")) throw new Error("Budget non validé.")
    const shotIds = p.script ? allShots(p.script).map((s) => s.id) : []
    if (p.previs?.status === "running") throw new Error("Un rendu Blender est en cours : attends sa fin.")
    if (!shotIds.filter((id) => shotNeedsPrevis(p, id)).every((id) => p.previs?.shots[id]))
      throw new Error("Prévisualisation Blender incomplète : rends toutes les scènes 3D d'abord, ou passe cette étape (espace Scènes 3D).")
    p.status = "production"
    p.pauseReason = undefined
    p.pauseCode = undefined
    const e = enginesOf(p)
    logEntry(p, "info", `Production lancée (images : ${PROVIDER_INFO[e.images].label}, vidéo : ${PROVIDER_INFO[e.video].label}).`)
  })
  const run: Run = { ctx, stop: false, promise: Promise.resolve() }
  runs.set(projectId, run)
  run.promise = loop(projectId, run)
}

/** Arrêt manuel : annule réellement les tâches encore en file d'attente. */
export async function stopProduction(projectId: string, ctx: ProviderContext): Promise<void> {
  const run = runs.get(projectId)
  if (run) run.stop = true
  const project = await getProject(projectId)
  if (project) {
    for (const job of project.jobs.filter((j) => j.status === "queued" && j.requestId)) {
      try {
        await providerOf(job.provider).cancel?.(job.requestId!, ctx)
      } catch {
        // déjà en cours de traitement : non annulable, il terminera
      }
    }
  }
  await mutateProject(projectId, (p) => {
    p.status = "pause"
    p.pauseReason = "Production arrêtée manuellement. Les tâches déjà en cours de rendu se terminent."
    logEntry(p, "alerte", "Arrêt manuel de la production.")
  })
  void followOnly(projectId, ctx)
}

async function followOnly(projectId: string, ctx: ProviderContext) {
  for (let i = 0; i < 900; i++) {
    const p = await getProject(projectId)
    if (!p || !p.jobs.some((j) => (j.status === "queued" || j.status === "in_progress") && j.requestId)) return
    if (runs.has(projectId)) return
    await pollActive(projectId, ctx)
    await sleep(POLL_MS)
  }
}

/** Écarte les échecs pour que le moteur retente ces éléments (nouvelle tentative, nouvelle clé). */
export async function dismissFailures(projectId: string, key?: string): Promise<number> {
  return mutateProject(projectId, (p) => {
    let n = 0
    for (const j of p.jobs)
      if ((j.status === "failed" || j.status === "nsfw" || j.status === "canceled") && !j.dismissed && (!key || j.key === key)) {
        j.dismissed = true
        n++
      }
    logEntry(p, "info", `${n} échec(s) écarté(s) pour nouvelle tentative.`)
    return n
  })
}

/** Variante vidéo supplémentaire d'un plan (même contrôle budgétaire). */
export async function addVideoVariant(projectId: string, shotId: string, ctx: ProviderContext): Promise<void> {
  const project = await getProject(projectId)
  if (!project?.script) throw new Error("Film introuvable")
  if (!done(project, `keyframe:${shotId}`)) throw new Error("L'image de début de ce plan n'est pas encore générée.")
  const notReady = await enginesReady(project, ctx)
  if (notReady) throw new Error(notReady)
  const variants = project.jobs.filter((j) => j.key === `video:${shotId}`).map((j) => j.variant)
  const variant = Math.max(0, ...variants) + 1
  const task = buildTask(project, "video", shotId, mediaFor(project, { kind: "video", id: shotId }))
  const ok = await submitGuarded(projectId, ctx, task, variant)
  if (ok === "replan") throw new Error("Crédits épuisés : la suite passe sur WanGP. Relance la variante.")
  if (!ok) {
    const after = await getProject(projectId)
    const last = after?.log.filter((l) => l.level !== "info").at(-1)
    throw new Error(last?.message ?? "Variante non lancée.")
  }
  if (!runs.has(projectId)) void followOnly(projectId, ctx)
}

export function jobIsTerminal(job: Job): boolean {
  return TERMINAL.includes(job.status)
}
