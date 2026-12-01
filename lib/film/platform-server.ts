import "server-only"

import { cookies } from "next/headers"

import { PLATFORM_KEY_COOKIE, decodeCredentials } from "@/generation/credentials"
import { createPlatformClient } from "@/generation/platform"

export type Creds = { apiKey: string; baseUrl: string }

/** Lit la clé Higgsfield depuis le cookie httpOnly du template (requête en cours). */
export async function readCreds(): Promise<Creds | null> {
  const jar = await cookies()
  const stored = decodeCredentials(jar.get(PLATFORM_KEY_COOKIE)?.value)
  const baseUrl = process.env.HF_API_BASE_URL
  if (!stored || !baseUrl) return null
  return { apiKey: stored.apiKey, baseUrl }
}

export async function requireCreds(): Promise<Creds> {
  const creds = await readCreds()
  if (!creds)
    throw new Error(
      "Clé Higgsfield absente : connecte-la dans Paramètres (bouton « Connecter la clé API »)."
    )
  return creds
}

export function platform(creds: Creds) {
  return createPlatformClient(creds)
}

export type Platform = ReturnType<typeof platform>

export function paidGenerationEnabled(): boolean {
  return process.env.STUDIO_PAID_GENERATION_ENABLED?.trim().toLowerCase() === "true"
}

export function retakeMargin(): number {
  const v = Number(process.env.STUDIO_RETAKE_MARGIN ?? "0.25")
  return Number.isFinite(v) && v >= 0 && v <= 2 ? v : 0.25
}

export function eurPerUsd(): number {
  const v = Number(process.env.EUR_PER_USD ?? "0.92")
  return Number.isFinite(v) && v > 0 ? v : 0.92
}
