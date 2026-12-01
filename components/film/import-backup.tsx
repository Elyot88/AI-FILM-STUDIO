"use client"

import { useRouter } from "next/navigation"
import { Upload } from "lucide-react"
import { useRef, useState } from "react"

import { importFilmBackup } from "@/app/actions/film"

import { Spinner } from "./ui"

/** Recrée un film à partir d'un fichier de sauvegarde téléchargé. */
export function ImportBackup({ className }: { className?: string }) {
  const router = useRouter()
  const input = useRef<HTMLInputElement>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  return (
    <span className={`inline-flex flex-wrap items-center gap-2 ${className ?? ""}`}>
      <input ref={input} type="file" accept=".json,application/json" className="hidden"
        onChange={async (e) => {
          const file = e.target.files?.[0]
          e.target.value = ""
          if (!file) return
          setBusy(true)
          setError(null)
          const result = await importFilmBackup(await file.text())
          setBusy(false)
          if (result.ok) router.push(`/films/${result.data}?espace=projet`)
          else setError(result.error)
        }} />
      <button type="button" className="fs-btn fs-btn-sm" disabled={busy} onClick={() => input.current?.click()}>
        {busy ? <Spinner /> : <Upload />} Importer une sauvegarde
      </button>
      {error ? <span className="text-[12.5px] text-[var(--fs-rec)]">{error}</span> : null}
    </span>
  )
}
