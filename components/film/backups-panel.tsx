"use client"

import { useRouter } from "next/navigation"
import { Download, History, Save, Trash2 } from "lucide-react"
import { useCallback, useEffect, useState } from "react"

import {
  backupFilm,
  deleteFilmBackup,
  duplicateFromBackup,
  listFilmBackups,
  restoreFilmBackup,
} from "@/app/actions/film"
import type { BackupInfo } from "@/lib/film/backups"
import { productionStarted, STATUS_LABELS } from "@/lib/film/schema"

import { Banner, Spinner, dateFr } from "./ui"
import type { Ctx } from "./workspace"

/** Sauvegardes du film : manuelles et automatiques, à restaurer, dupliquer ou télécharger. */
export function BackupsPanel({ ctx }: { ctx: Ctx }) {
  const router = useRouter()
  const p = ctx.view.project
  const [items, setItems] = useState<BackupInfo[] | null>(null)
  const [label, setLabel] = useState("")
  const [working, setWorking] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [showAll, setShowAll] = useState(false)

  const load = useCallback(async () => {
    const result = await listFilmBackups(p.id)
    if (result.ok) setItems(result.data)
    else setError(result.error)
  }, [p.id])

  // Recharge la liste quand le film change (sauvegardes automatiques).
  useEffect(() => {
    let alive = true
    void listFilmBackups(p.id).then((result) => {
      if (!alive) return
      if (result.ok) setItems(result.data)
    })
    return () => { alive = false }
  }, [p.id, p.updatedAt])

  const run = async (key: string, fn: () => Promise<{ ok: boolean; error?: string }>, after?: () => void) => {
    setWorking(key)
    setError(null)
    const result = await fn()
    setWorking(null)
    if (!result.ok) {
      setError(result.error ?? "Opération impossible")
      return
    }
    after?.()
    await load()
  }

  const started = productionStarted(p)
  const list = items ?? []
  const visible = showAll ? list : list.slice(0, 6)

  return (
    <section className="fs-panel fs-panel-pad fs-grid gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="fs-h2">Sauvegardes</h2>
        <span className="fs-tc">{list.length} enregistrée{list.length > 1 ? "s" : ""}</span>
      </div>
      <p className="text-[12.5px] fs-dim">
        Le studio sauvegarde aussi tout seul à la création, quand Claude écrit le scénario et à chaque validation. Les sauvegardes restent même si le film est supprimé (dossier <span className="fs-mono">studio-data\sauvegardes</span>).
      </p>
      <div className="flex gap-2">
        <input className="fs-input" value={label} maxLength={120} onChange={(e) => setLabel(e.target.value)} placeholder="Nom (facultatif) : version avant réécriture…" />
        <button className="fs-btn fs-btn-primary shrink-0" disabled={working !== null}
          onClick={() => run("save", () => backupFilm(p.id, label), () => setLabel(""))}>
          {working === "save" ? <Spinner /> : <Save />} Sauvegarder
        </button>
      </div>
      {error ? <Banner tone="error">{error}</Banner> : null}
      {items === null ? (
        <p className="flex items-center gap-2 text-[13px] fs-dim"><Spinner /> Chargement…</p>
      ) : list.length === 0 ? (
        <p className="text-[13px] fs-dim">Aucune sauvegarde pour l’instant.</p>
      ) : (
        <ul className="fs-grid gap-2">
          {visible.map((b) => (
            <li key={b.file} className="fs-sub px-3 py-2.5">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <p className="text-[13px] font-medium">{b.label || b.reasonLabel}</p>
                <span className="fs-tc">{dateFr(b.savedAt)}</span>
              </div>
              <p className="mt-0.5 text-[12px] fs-faint">
                {b.label ? `${b.reasonLabel} · ` : ""}{STATUS_LABELS[b.status] ?? b.status}{b.shots ? ` · ${b.shots} plans` : " · sans scénario"}
                {b.validations.includes("scenario") ? " · scénario validé" : ""}
              </p>
              <div className="mt-2 flex flex-wrap gap-1.5">
                <button className="fs-btn fs-btn-sm" disabled={working !== null || started || ctx.view.running}
                  title={started ? "La production a commencé : utilise « Nouveau film »." : "Remet ce film dans cet état (l’état actuel est d’abord sauvegardé)."}
                  onClick={() => {
                    if (!window.confirm(`Restaurer la sauvegarde du ${dateFr(b.savedAt)} ? La fiche et le scénario actuels seront remplacés (une sauvegarde de l’état actuel est faite avant). La validation du budget sera à refaire.`)) return
                    void run(b.file, () => restoreFilmBackup(p.id, b.file), () => void ctx.reload())
                  }}>
                  {working === b.file ? <Spinner /> : <History />} Restaurer
                </button>
                <button className="fs-btn fs-btn-sm" disabled={working !== null}
                  title="Crée un nouveau film à partir de cette sauvegarde ; ce film-ci reste intact."
                  onClick={() => run(`dup-${b.file}`, async () => {
                    const result = await duplicateFromBackup(p.id, b.file)
                    if (result.ok) router.push(`/films/${result.data}?espace=projet`)
                    return result
                  })}>
                  Nouveau film
                </button>
                <a className="fs-btn fs-btn-sm" href={`/api/film-backup/${p.id}/${b.file}`} download>
                  <Download /> Télécharger
                </a>
                <button className="fs-btn fs-btn-sm fs-btn-ghost" disabled={working !== null} aria-label="Supprimer cette sauvegarde"
                  onClick={() => {
                    if (!window.confirm("Supprimer définitivement cette sauvegarde ?")) return
                    void run(`del-${b.file}`, () => deleteFilmBackup(p.id, b.file))
                  }}>
                  <Trash2 />
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}
      {list.length > 6 ? (
        <button className="fs-btn fs-btn-sm fs-btn-ghost justify-self-start" onClick={() => setShowAll((v) => !v)}>
          {showAll ? "Afficher moins" : `Afficher les ${list.length} sauvegardes`}
        </button>
      ) : null}
    </section>
  )
}
