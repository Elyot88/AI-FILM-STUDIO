"use client"

import { Download, ExternalLink, RefreshCw } from "lucide-react"
import { useEffect, useState } from "react"

import { checkUnreal, installUnrealApp, type StudioEnv } from "@/app/actions/film"

import { Banner, Spinner } from "./ui"

/**
 * Unreal Engine depuis le studio : le moteur s'installe dans le lanceur Epic Games (compte Epic requis).
 * Le studio installe le lanceur si besoin, l'ouvre sur la bonne page, puis revérifie la détection.
 */
export function UnrealSetup({ version, setup, reload }: { version: string | null; setup: StudioEnv["unrealSetup"]; reload: () => unknown }) {
  const [confirm, setConfirm] = useState(false)
  const [watch, setWatch] = useState(false)
  const [checking, setChecking] = useState(false)
  const [note, setNote] = useState<{ tone: "error" | "info"; text: string } | null>(null)

  const check = async (quiet = false) => {
    if (!quiet) setChecking(true)
    const r = await checkUnreal()
    if (!quiet) setChecking(false)
    if (!r.ok) {
      if (!quiet) setNote({ tone: "error", text: r.error })
      return
    }
    if (r.data) {
      setWatch(false)
      setNote(null)
      await reload()
    } else if (!quiet) {
      setNote({ tone: "info", text: "Toujours pas d’Unreal Engine sur ce PC. Si le téléchargement est en cours dans le lanceur Epic Games, attends sa fin puis revérifie." })
    }
  }

  // Après l'ouverture de l'installateur : revérifier toutes les minutes (le téléchargement est long).
  useEffect(() => {
    if (!watch || version) return
    const t = setInterval(() => void check(true), 60_000)
    const stop = setTimeout(() => setWatch(false), 6 * 3600_000)
    return () => {
      clearInterval(t)
      clearTimeout(stop)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [watch, version])

  const install = async () => {
    setNote(null)
    const r = await installUnrealApp()
    if (!r.ok) setNote({ tone: "error", text: r.error })
    else {
      setConfirm(false)
      setWatch(true)
    }
  }

  if (version) return null

  return (
    <div className="fs-sub grid gap-2.5 p-3.5 text-[13px]">
      <p><b>Unreal Engine n’est pas installé sur ce PC</b></p>
      {setup.partial.length ? (
        <p className="fs-dim">
          Le dossier <span className="fs-mono">{setup.partial.map((d) => `Epic Games\\${d}`).join(", ")}</span> existe, mais il ne contient pas le moteur
          (seulement des plugins, ou les restes d’une désinstallation) : l’éditeur <span className="fs-mono">UnrealEditor.exe</span> est absent.
        </p>
      ) : null}
      <p className="fs-dim">
        Unreal Engine 5 est gratuit, mais il s’installe uniquement depuis le lanceur Epic Games, avec un compte Epic.
        Le studio {setup.launcher ? "ouvre le lanceur" : "installe le lanceur, puis l’ouvre"} directement sur la page d’installation du moteur : il te restera à cliquer « Installer ».
      </p>
      {confirm ? (
        <div className="grid gap-2 rounded-[8px] border border-[var(--fs-line-2)] p-3 text-[12.5px]">
          <p>
            Une fenêtre va s’ouvrir{setup.launcher ? "" : " : elle installe le lanceur Epic Games avec winget, puis"} et ouvre le lanceur sur Unreal Engine › Bibliothèque.
            Là : connecte-toi, clique le <b>+</b> à côté de « Versions du moteur », choisis la version la plus récente (5.4 minimum) et lance l’installation dans le dossier proposé.
            Compte 40 à 60 Go d’espace disque. Le studio détecte Unreal tout seul à la fin, sans redémarrage.
          </p>
          <div className="flex flex-wrap gap-1.5">
            <button className="fs-btn fs-btn-sm fs-btn-primary" onClick={install}>Ouvrir l’installation</button>
            <button className="fs-btn fs-btn-sm fs-btn-ghost" onClick={() => setConfirm(false)}>Annuler</button>
          </div>
        </div>
      ) : (
        <div className="flex flex-wrap items-center gap-1.5">
          {setup.installable ? <button className="fs-btn fs-btn-sm fs-btn-primary" onClick={() => setConfirm(true)}><Download /> Installer Unreal Engine</button> : null}
          <a className="fs-btn fs-btn-sm" href="https://www.unrealengine.com/download" target="_blank" rel="noreferrer"><ExternalLink /> unrealengine.com</a>
          <button className="fs-btn fs-btn-sm fs-btn-ghost" disabled={checking} onClick={() => void check()}>{checking ? <Spinner /> : <RefreshCw />} Vérifier à nouveau</button>
          {watch ? <span className="fs-tc flex items-center gap-1.5"><Spinner /> En attente de l’installation (vérification chaque minute)…</span> : null}
        </div>
      )}
      <p className="fs-faint text-[12px]">
        Installé ailleurs ? Indique le chemin de l’éditeur dans <span className="fs-mono">.env.local</span> :{" "}
        <span className="fs-mono">STUDIO_UNREAL_PATH=D:\Epic Games\UE_5.6\Engine\Binaries\Win64\UnrealEditor.exe</span>, puis relance le studio.
      </p>
      {note ? <Banner tone={note.tone}>{note.text}</Banner> : null}
    </div>
  )
}
