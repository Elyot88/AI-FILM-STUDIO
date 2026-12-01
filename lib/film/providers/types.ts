import type { MediaRef, GenTask } from "../plan"
import type { Creds } from "../platform-server"
import type { Job } from "../schema"
import type { ProviderId, ProviderInfo } from "./catalog"

export type ProviderContext = {
  projectId: string
  /** clé Higgsfield de la requête en cours (cookie), si connectée */
  higgsfield: Creds | null
  /** autorise des valeurs factices pour estimer un élément dont les entrées n'existent pas encore */
  placeholders: boolean
}

/** Requête prête, telle qu'elle sera envoyée (enregistrée dans le job pour les reprises). */
export type Prepared = {
  provider: ProviderId
  model: string
  path: string
  body: Record<string, unknown>
  seconds?: number
}

export type CostEstimate = { usd: number; source: "api" | "table" | "gratuit" | "inconnu"; note?: string }

export type ProviderPoll = {
  status: Job["status"]
  /** résultat distant à télécharger */
  url?: string
  /** résultat déjà sur ce PC (WanGP) */
  localPath?: string
  error?: string
  /** avancement 0–1 et étape en cours, si le moteur les donne */
  progress?: number
  phase?: string
  step?: number
  steps?: number
}

export class ProviderError extends Error {
  constructor(
    message: string,
    readonly retryable: boolean,
    readonly status?: number,
    /** « credits » : solde ou crédits épuisés chez le moteur */
    readonly code?: "credits"
  ) {
    super(message)
  }
}

export { looksLikeNoCredits } from "../credits"

export interface Provider {
  info: ProviderInfo
  /** null si prêt, sinon la raison (clé manquante, WanGP introuvable…) */
  check(ctx: ProviderContext): Promise<string | null>
  prepare(task: GenTask, ctx: ProviderContext): Promise<Prepared>
  estimate(prepared: Prepared, ctx: ProviderContext): Promise<CostEstimate>
  submit(prepared: Prepared, idempotencyKey: string, ctx: ProviderContext): Promise<{ requestId: string; status: "queued" | "in_progress" }>
  poll(requestId: string, prepared: Prepared, ctx: ProviderContext): Promise<ProviderPoll>
  cancel?(requestId: string, ctx: ProviderContext): Promise<void>
}

export type { MediaRef }
