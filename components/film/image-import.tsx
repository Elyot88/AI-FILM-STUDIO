"use client"

import { ImageUp, Undo2 } from "lucide-react"
import { useRef, useState } from "react"

import { removeImageImport } from "@/app/actions/film"
import type { Job } from "@/lib/film/schema"

import { Spinner } from "./ui"
import type { Ctx } from "./workspace"

const ACTIVE: Job["status"][] = ["submitting", "queued", "in_progress"]

/**
 * « Charger mon image » pour un personnage, un décor, une image de début ou de fin.
 * L'image remplace la génération (aucun coût) ; « Retirer » revient à la génération.
 */
export function ImageImport({ ctx, itemKey, label, compact }: { ctx: Ctx; itemKey: string; label: string; compact?: boolean }) {
  const p = ctx.view.project
  const input = useRef<HTMLInputElement>(null)
  const [busy, setBusy] = useState(false)
  const current = p.jobs.filter((j) => j.key === itemKey && j.variant === 0 && !j.dismissed).at(-1)
  const imported = current?.status === "completed" && current.imported ? current : undefined
  const generating = current ? ACTIVE.includes(current.status) : false

  const upload = async (file: File) => {
    setBusy(true)
    await ctx.act(async () => {
      const form = new FormData()
      form.set("project", p.id)
      form.set("key", itemKey)
      form.set("file", file)
      try {
        const response = await fetch("/api/film-import", { method: "POST", body: form })
        const data = (await response.json().catch(() => ({}))) as { ok?: boolean; error?: string; replacedVideo?: boolean }
        if (!response.ok || !data.ok) return { ok: false as const, error: data.error ?? `Envoi impossible (${response.status}).` }
        return { ok: true as const }
      } catch {
        return { ok: false as const, error: "Le studio ne répond pas : vérifie que sa fenêtre est ouverte." }
      }
    }, `Image chargée : ${label}. Elle remplace la génération (aucun coût).`)
    setBusy(false)
  }

  return (
    <div className={`flex flex-wrap items-center gap-1.5 ${compact ? "" : "mt-1"}`}>
      <input ref={input} type="file" accept="image/png,image/jpeg,image/webp" className="hidden"
        onChange={(e) => {
          const file = e.target.files?.[0]
          e.target.value = ""
          if (file) void upload(file)
        }} />
      <button type="button" className="fs-btn fs-btn-sm" disabled={busy || ctx.busy || generating}
        title={generating ? "Génération en cours pour cet élément" : "PNG, JPEG ou WebP, 30 Mo maximum"}
        onClick={() => input.current?.click()}>
        {busy ? <Spinner /> : <ImageUp />} {imported ? "Remplacer" : compact ? "Charger" : "Charger mon image"}
      </button>
      {imported ? (
        <button type="button" className="fs-btn fs-btn-sm fs-btn-ghost" disabled={busy || ctx.busy} title={`Retirer ${imported.imported?.name ?? "l’image"} : l’élément sera généré`}
          onClick={() => void ctx.act(() => removeImageImport(p.id, itemKey), `Image retirée : ${label}.`)}>
          <Undo2 /> Retirer
        </button>
      ) : null}
    </div>
  )
}
