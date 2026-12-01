import "server-only"

import { hasImport, plannedTasks, previsMedia, referenceKeys, renderModeOf } from "./plan"
import { eurPerUsd, retakeMargin, type Creds } from "./platform-server"
import { providerOf } from "./providers"
import type { Estimate, FilmProject, PlanLine } from "./schema"

async function mapLimit<T, R>(items: T[], limit: number, fn: (item: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length)
  let next = 0
  await Promise.all(
    Array.from({ length: Math.min(limit, items.length) }, async () => {
      while (next < items.length) {
        const i = next++
        out[i] = await fn(items[i]!)
      }
    })
  )
  return out
}

/**
 * Estime chaque génération prévue, avec le moteur choisi pour chaque étape.
 * Higgsfield : devis exact (POST /estimate, gratuit) après envoi des rendus
 * Blender ; WanGP : 0 $ ; Magnific : prix indicatif (pas de devis dans l'API).
 */
export async function estimateProject(project: FilmProject, creds: Creds | null): Promise<Estimate> {
  // Les références (personnages, décor) ne sont pas encore générées : on compte des
  // images de remplacement pour que le devis inclue leur coût d'entrée.
  const restyle = renderModeOf(project) === "restyle"
  const tasks = plannedTasks(project, (kind, id) => ({
    ...previsMedia(project, kind, id),
    references: kind === "keyframe" || kind === "endframe" || (kind === "video" && restyle) ? referenceKeys(project, id).map(() => ({})) : [],
  })).filter((task) => !hasImport(project, task.key)) // images chargées : rien à payer
  const ctx = { projectId: project.id, higgsfield: creds, placeholders: true }
  const lines = await mapLimit(tasks, 4, async (task): Promise<PlanLine> => {
    const provider = providerOf(task.provider)
    const base = { key: task.key, kind: task.kind, targetId: task.targetId, label: task.label, model: task.model, provider: task.provider }
    try {
      const prepared = await provider.prepare(task, ctx)
      const cost = await provider.estimate(prepared, ctx)
      return { ...base, path: prepared.path, body: {}, seconds: prepared.seconds, usd: cost.usd, source: cost.source, note: cost.note }
    } catch (caught) {
      return { ...base, path: "", body: {}, seconds: task.seconds, usd: null, source: "inconnu", note: caught instanceof Error ? caught.message : String(caught) }
    }
  })
  const subtotalUsd = round(lines.reduce((sum, l) => sum + (l.usd ?? 0), 0))
  const margin = retakeMargin()
  return {
    computedAt: new Date().toISOString(),
    lines,
    subtotalUsd,
    retakeMargin: margin,
    totalUsd: round(subtotalUsd * (1 + margin)),
    eurPerUsd: eurPerUsd(),
    allFromApi: lines.every((l) => l.source === "api" || l.source === "gratuit"),
  }
}

export function round(usd: number): number {
  return Math.round(usd * 10000) / 10000
}

/** Dépensé (générations terminées) + réservé (générations en cours). */
export function committedUsd(project: FilmProject): { spent: number; reserved: number } {
  const spent = project.spend.reduce((sum, s) => sum + s.usd, 0)
  const reserved = project.jobs
    .filter((j) => j.status === "submitting" || j.status === "queued" || j.status === "in_progress")
    .reduce((sum, j) => sum + j.estimatedUsd, 0)
  return { spent: round(spent), reserved: round(reserved) }
}
