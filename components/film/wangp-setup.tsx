"use client"

import { CheckCircle2, Download, ExternalLink, RefreshCw } from "lucide-react"
import { useEffect, useState } from "react"

import { downloadWangpModel, installWangpApp, type StudioEnv } from "@/app/actions/film"

import { Banner, Spinner } from "./ui"

type WangpEnv = StudioEnv["wangp"]

function gigas(bytes: number): string {
  if (bytes < 1e8) return `${Math.round(bytes / 1e6)} Mo`
  return `${(bytes / 1e9).toFixed(1).replace(".", ",")} Go`
}

/**
 * WanGP depuis le studio : installation du logiciel (Windows) et téléchargement
 * des modèles à l'avance, pour que le premier plan ne commence pas par plusieurs Go d'attente.
 */
export function WangpSetup({ env, reload, only }: { env: WangpEnv; reload: () => unknown; only?: Array<"images" | "video"> }) {
  const [confirm, setConfirm] = useState(false)
  const [watch, setWatch] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const installed = Boolean(env.dir) && !env.problem
  const downloading = env.downloads.some((d) => d.status === "queued" || d.status === "in_progress")

  // Après l'installation, ou pendant un téléchargement : revérifier régulièrement.
  useEffect(() => {
    if (!(watch && !installed) && !downloading) return
    const t = setInterval(() => void reload(), downloading ? 4000 : 10000)
    const stop = setTimeout(() => setWatch(false), 90 * 60_000)
    return () => {
      clearInterval(t)
      clearTimeout(stop)
    }
  }, [watch, installed, downloading, reload])

  const install = async () => {
    setError(null)
    const r = await installWangpApp()
    if (!r.ok) setError(r.error)
    else {
      setConfirm(false)
      setWatch(true)
    }
  }

  const download = async (model: string) => {
    setBusy(model)
    setError(null)
    const r = await downloadWangpModel(model)
    setBusy(null)
    if (!r.ok) setError(r.error)
    await reload()
  }

  if (!installed) {
    return (
      <div className="fs-sub grid gap-2.5 p-3.5 text-[13px]">
        <p>
          <b>{env.dir ? "WanGP est incomplet sur ce PC" : "WanGP n’est pas installé sur ce PC"}</b>
          {env.problem ? <span className="fs-dim"> — {env.problem}</span> : null}
        </p>
        <p className="fs-dim">WanGP (de DeepBeepMeep) génère les images et les vidéos gratuitement sur ta carte graphique NVIDIA. Le studio peut l’installer pour toi dans <span className="fs-mono">%USERPROFILE%\Wan2GP</span>.</p>
        {confirm ? (
          <div className="grid gap-2 rounded-[8px] border border-[var(--fs-line-2)] p-3 text-[12.5px]">
            <p>Une fenêtre va s’ouvrir : elle télécharge WanGP depuis GitHub (deepbeepmeep/Wan2GP), installe Git si besoin, puis lance l’installation automatique officielle (Python, PyTorch). Compte 10 à 30 minutes et 10 à 20 Go.</p>
            <div className="flex flex-wrap gap-1.5">
              <button className="fs-btn fs-btn-sm fs-btn-primary" onClick={install}>Lancer l’installation</button>
              <button className="fs-btn fs-btn-sm fs-btn-ghost" onClick={() => setConfirm(false)}>Annuler</button>
            </div>
          </div>
        ) : (
          <div className="flex flex-wrap items-center gap-1.5">
            {env.installable ? <button className="fs-btn fs-btn-sm fs-btn-primary" onClick={() => setConfirm(true)}><Download /> Installer WanGP</button> : null}
            <a className="fs-btn fs-btn-sm" href="https://github.com/deepbeepmeep/Wan2GP" target="_blank" rel="noreferrer"><ExternalLink /> WanGP sur GitHub</a>
            <button className="fs-btn fs-btn-sm fs-btn-ghost" onClick={() => void reload()}><RefreshCw /> Vérifier</button>
            {watch ? <span className="fs-tc flex items-center gap-1.5"><Spinner /> En attente de la fin de l’installation…</span> : null}
          </div>
        )}
        <p className="text-[11.5px] fs-faint">Tu peux aussi double-cliquer <span className="fs-mono">INSTALLER-WANGP.bat</span> dans le dossier du studio.</p>
        {error ? <Banner tone="error">{error}</Banner> : null}
      </div>
    )
  }

  const lists = [
    { key: "images" as const, title: "Modèles d’images", models: env.models.images },
    { key: "video" as const, title: "Modèles vidéo", models: env.models.video },
  ].filter((l) => !only || only.includes(l.key))

  return (
    <div className="fs-sub grid gap-3 p-3.5">
      <div className="flex flex-wrap items-center gap-2 text-[12.5px]">
        <span className="fs-chip" data-tone="ok">WanGP installé</span>
        <span className="fs-mono truncate text-[11.5px] fs-faint">{env.dir}</span>
      </div>
      {lists.map((list) => (
        <div key={list.key} className="grid gap-1.5">
          <span className="fs-label">{list.title}</span>
          <ul className="grid gap-1">
            {list.models.map((m) => {
              const d = env.downloads.find((x) => x.model === m.id)
              const active = d && (d.status === "queued" || d.status === "in_progress")
              return (
                <li key={m.id} className="flex flex-wrap items-center gap-2 rounded-[7px] bg-[var(--fs-panel-3)] px-2.5 py-1.5 text-[12.5px]">
                  <span className="min-w-0 flex-1 truncate">{m.label}</span>
                  {m.installed ? (
                    <span className="flex items-center gap-1 text-[12px] text-[var(--fs-ok)]"><CheckCircle2 className="h-3.5 w-3.5" /> téléchargé</span>
                  ) : active ? (
                    <span className="fs-tc flex items-center gap-1.5"><Spinner /> {d.status === "queued" ? "en attente de WanGP…" : `téléchargement… ${gigas(d.bytes)}`}</span>
                  ) : m.installed === null ? (
                    <span className="fs-tc">absent de cette version de WanGP</span>
                  ) : (
                    <>
                      {d?.status === "failed" ? <span className="text-[11.5px] text-[var(--fs-rec)]" title={d.error}>échec</span> : <span className="fs-tc">à télécharger · plusieurs Go</span>}
                      <button className="fs-btn fs-btn-sm" disabled={busy === m.id} onClick={() => download(m.id)}>
                        {busy === m.id ? <Spinner /> : <Download />} {d?.status === "failed" ? "Réessayer" : "Télécharger maintenant"}
                      </button>
                    </>
                  )}
                </li>
              )
            })}
          </ul>
        </div>
      ))}
      {env.downloads.filter((d) => d.status === "failed").slice(-1).map((d) => (
        <Banner key={d.model} tone="warn">Téléchargement de {d.model} interrompu : {d.error}. Le modèle se téléchargera de toute façon au premier plan qui l’utilise.</Banner>
      ))}
      <p className="text-[11.5px] fs-faint">Un modèle non téléchargé se télécharge tout seul au premier plan qui l’utilise ; « Télécharger maintenant » évite cette attente. Les fichiers vont dans le dossier <span className="fs-mono">ckpts</span> de WanGP.</p>
      {error ? <Banner tone="error">{error}</Banner> : null}
    </div>
  )
}
