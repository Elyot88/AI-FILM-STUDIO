"use client"

import Link from "next/link"

import type { StudioEnv } from "@/app/actions/film"

import { Banner } from "./ui"

export function EnvBanners({ env, compact }: { env: StudioEnv; compact?: boolean }) {
  return (
    <div className="fs-grid gap-2">
      {!env.claude ? (
        <Banner tone="warn">
          <b>Clé Anthropic manquante.</b> Ajoute <code className="fs-mono">ANTHROPIC_API_KEY</code> dans <code className="fs-mono">.env.local</code> puis redémarre le studio : Claude écrit les scénarios.
        </Banner>
      ) : null}
      {!env.higgsfieldKey && !compact ? (
        <Banner tone="warn" action={<Link href="/parametres" className="fs-btn fs-btn-sm">Connecter</Link>}>
          <b>Clé Higgsfield non connectée.</b> Nécessaire seulement si tu produis avec Higgsfield (sinon : WanGP local ou Magnific).
        </Banner>
      ) : null}
      {!env.paidEnabled && !compact ? (
        <Banner tone="info">
          <b>Mode sans dépense.</b> Aucune génération payante ne peut partir tant que <code className="fs-mono">STUDIO_PAID_GENERATION_ENABLED=true</code> n’est pas défini dans <code className="fs-mono">.env.local</code>. Scénario, storyboard et estimations restent disponibles.
        </Banner>
      ) : null}
    </div>
  )
}
