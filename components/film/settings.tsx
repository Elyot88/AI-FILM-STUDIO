"use client"

import { CheckCircle2, Circle, KeyRound } from "lucide-react"
import { useCallback, useEffect, useState } from "react"
import type { FormEvent } from "react"

import { getStudioEnv, type StudioEnv } from "@/app/actions/film"
import { clearPlatformCredentials, savePlatformCredentials } from "@/generation/actions"

import { Banner, Spinner } from "./ui"
import { UnrealSetup } from "./unreal-setup"
import { WangpSetup } from "./wangp-setup"

export function SettingsPage() {
  const [env, setEnv] = useState<StudioEnv | null>(null)
  const [key, setKey] = useState("")
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState<{ tone: "ok" | "error"; text: string } | null>(null)

  const load = useCallback(() => getStudioEnv().then(setEnv), [])
  useEffect(() => {
    let alive = true
    void getStudioEnv().then((next) => { if (alive) setEnv(next) })
    return () => { alive = false }
  }, [])

  const save = async (event: FormEvent) => {
    event.preventDefault()
    setBusy(true)
    setMsg(null)
    try {
      await savePlatformCredentials({ api_key: key })
      setKey("")
      setMsg({ tone: "ok", text: "Clé Higgsfield enregistrée (cookie httpOnly, jamais visible par le navigateur)." })
      await load()
    } catch (caught) {
      setMsg({ tone: "error", text: caught instanceof Error ? caught.message : "Enregistrement impossible" })
    } finally {
      setBusy(false)
    }
  }

  const clear = async () => {
    setBusy(true)
    await clearPlatformCredentials()
    setBusy(false)
    setMsg({ tone: "ok", text: "Clé Higgsfield retirée." })
    await load()
  }

  return (
    <div className="mx-auto max-w-3xl fs-grid gap-6">
      <header>
        <p className="fs-eyebrow">Paramètres</p>
        <h1 className="fs-title mt-2">Connexions et sécurité</h1>
      </header>

      <section className="fs-panel fs-panel-pad fs-grid gap-4">
        <h2 className="fs-h2 flex items-center gap-2"><KeyRound className="size-4 text-[var(--fs-accent)]" /> Clé API Higgsfield <span className="fs-tc ml-1">(si tu utilises Higgsfield)</span></h2>
        <p className="fs-dim text-[13.5px]">
          Copie ta clé depuis <a className="underline" href="https://open.higgsfield.ai/api-keys" target="_blank" rel="noreferrer">open.higgsfield.ai/api-keys</a>.
          L’API Higgsfield utilise une balance prépayée en dollars, distincte de l’abonnement Higgsfield.
        </p>
        <form onSubmit={save} className="flex flex-col gap-3 sm:flex-row">
          <input className="fs-input fs-mono" type="password" autoComplete="off" value={key} onChange={(e) => setKey(e.target.value)}
            placeholder={env?.higgsfieldKey ? "Clé connectée — colle une nouvelle clé pour la remplacer" : "id:secret"} />
          <button className="fs-btn fs-btn-primary" disabled={busy || !key.trim()} type="submit">
            {busy ? <Spinner /> : null} {env?.higgsfieldKey ? "Remplacer" : "Connecter la clé API"}
          </button>
          {env?.higgsfieldKey ? <button type="button" className="fs-btn fs-btn-ghost" onClick={clear} disabled={busy}>Retirer</button> : null}
        </form>
        {msg ? <Banner tone={msg.tone}>{msg.text}</Banner> : null}
      </section>

      <section className="fs-panel fs-panel-pad fs-grid gap-3">
        <h2 className="fs-h2">État du studio</h2>
        {!env ? (
          <Spinner className="size-4" />
        ) : (
          <ul className="fs-grid gap-2.5 text-[13.5px]">
            <Check ok={env.claude} label="Claude (Anthropic API)" detail="ANTHROPIC_API_KEY dans .env.local" />
            <Check ok={env.higgsfieldKey} label="Higgsfield API" detail="clé connectée ci-dessus" optional />
            <Check ok={!env.wangp.problem} label={`WanGP local${env.wangp.dir ? ` : ${env.wangp.dir}` : ""}`} detail={env.wangp.problem ?? `génération gratuite sur ta carte graphique${env.wangp.running ? ` · processus actif, ${env.wangp.queued} génération(s) en cours` : ""} — STUDIO_WANGP_DIR / STUDIO_WANGP_PYTHON pour forcer les chemins`} optional />
            <Check ok={!env.magnific} label="Magnific API" detail={env.magnific ?? "MAGNIFIC_API_KEY présente dans .env.local"} optional />
            <Check ok={env.storage === "supabase"} label={`Stockage : ${env.storage === "supabase" ? "Supabase" : "fichiers locaux (studio-data/)"}`} detail="NEXT_PUBLIC_SUPABASE_URL + SUPABASE_SERVICE_ROLE_KEY, table créée avec supabase/schema.sql" optional />
            <Check ok={Boolean(env.blender)} label={`Blender${env.blender ? ` ${env.blender}` : ""}`} detail="scènes 3D — STUDIO_BLENDER_PATH si non détecté" optional />
            <Check ok={Boolean(env.unreal)} label={`Unreal Engine${env.unreal ? ` ${env.unreal}` : ""}`} detail={env.unreal ? "scènes 3D, à la place de Blender (au choix par film)" : "facultatif, à la place de Blender — installable ci-dessous"} optional />
            <Check ok={env.ffmpeg} label="FFmpeg (montage automatique)" detail="winget install Gyan.FFmpeg ou STUDIO_FFMPEG_PATH" optional />
            <Check ok={env.paidEnabled} label={env.paidEnabled ? "Générations payantes autorisées" : "Générations payantes bloquées (mode sans dépense)"} detail="STUDIO_PAID_GENERATION_ENABLED=true dans .env.local, puis redémarrage" optional />
          </ul>
        )}
        {env ? (
          <div className="fs-grid gap-2">
            <h3 className="fs-h3">WanGP (génération locale gratuite)</h3>
            <WangpSetup env={env.wangp} reload={load} />
          </div>
        ) : null}
        {env && !env.unreal ? (
          <div className="fs-grid gap-2">
            <h3 className="fs-h3">Unreal Engine (scènes 3D, à la place de Blender)</h3>
            <UnrealSetup version={env.unreal} setup={env.unrealSetup} reload={load} />
          </div>
        ) : null}
        <p className="fs-faint text-[12px]">Les clés restent côté serveur. Clé Magnific : <span className="fs-mono">MAGNIFIC_API_KEY</span> dans .env.local. Les modifications de .env.local demandent un redémarrage du studio. La génération locale utilise WanGP, de DeepBeepMeep.</p>
      </section>
    </div>
  )
}

function Check({ ok, label, detail, optional }: { ok: boolean; label: string; detail: string; optional?: boolean }) {
  return (
    <li className="flex items-start gap-3">
      {ok ? <CheckCircle2 className="mt-0.5 size-4 text-[var(--fs-ok)]" /> : <Circle className={`mt-0.5 size-4 ${optional ? "text-[var(--fs-faint)]" : "text-[var(--fs-accent)]"}`} />}
      <span>
        {label}
        <span className="block text-[12px] fs-faint">{detail}</span>
      </span>
    </li>
  )
}
