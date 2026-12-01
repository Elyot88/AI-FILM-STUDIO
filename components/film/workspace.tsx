"use client"

import Link from "next/link"
import { useRouter, useSearchParams } from "next/navigation"
import { Save, Trash2 } from "lucide-react"
import { useCallback, useEffect, useMemo, useState } from "react"

import { backupFilm, getFilm, removeFilm, saveScript, updateBrief, type FilmView } from "@/app/actions/film"
import { productionStarted, type FilmProject, type Script } from "@/lib/film/schema"

import { BackupsPanel } from "./backups-panel"
import { BriefForm } from "./brief-form"
import { DirectionSpace } from "./direction-space"
import { EnvBanners } from "./env-banners"
import { FinalCut } from "./final-cut"
import { ProductionSpace } from "./production-space"
import { Scenes3DSpace } from "./scenes3d-space"
import { ScriptSpace } from "./script-space"
import { SPACES, Shell, type SpaceNav } from "./shell"
import { StepOptions } from "./step-options"
import { Banner, FilmStatusChip, Spinner, dateFr, usd } from "./ui"

export type Ctx = {
  view: FilmView
  reload: () => Promise<void>
  /** Exécute une action serveur ; renvoie true si elle a réussi. */
  act: (fn: () => Promise<{ ok: true } | { ok: false; error: string }>, success?: string) => Promise<boolean>
  busy: boolean
  draft: Script | null
  setDraft: (s: Script) => void
  dirty: boolean
  locked: boolean
}

function navStates(p: FilmProject, running: boolean, previsRunning = false): SpaceNav["states"] {
  const v = (k: string) => p.validations.some((x) => x.kind === k)
  const shots = p.script?.sequences.flatMap((q) => q.shots) ?? []
  const previsDone = shots.length > 0 && shots.every((s) => p.previs?.shots[s.id])
  return {
    projet: "done",
    scenario: v("scenario") ? "done" : p.script ? "wait" : "idle",
    direction: v("scenario") ? "done" : p.script ? "wait" : "idle",
    scenes3d: previsRunning ? "live" : p.skips?.previs ? "skip" : previsDone ? "done" : p.script ? "wait" : "idle",
    production: running ? "live" : p.status === "montage" || p.status === "termine" ? "done" : v("budget") || p.status === "pause" || v("scenario") ? "wait" : "idle",
    montage: p.status === "termine" ? "done" : p.status === "montage" || p.jobs.some((j) => j.kind === "video" && j.status === "completed") ? "wait" : "idle",
  }
}

export function Workspace({ id }: { id: string }) {
  const search = useSearchParams()
  const espace = search.get("espace") ?? "projet"
  const [view, setView] = useState<FilmView | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<{ tone: "ok" | "error"; text: string } | null>(null)
  const [busy, setBusy] = useState(false)
  const [localDraft, setDraftState] = useState<Script | null>(null)
  const [dirty, setDirty] = useState(false)

  const reload = useCallback(async () => {
    const result = await getFilm(id)
    if (!result.ok) {
      setError(result.error)
      return
    }
    setError(null)
    setView(result.data)
  }, [id])

  useEffect(() => {
    let alive = true
    void getFilm(id).then((result) => {
      if (!alive) return
      if (result.ok) setView(result.data)
      else setError(result.error)
    })
    return () => { alive = false }
  }, [id])

  // Brouillon local : tant qu'il n'est pas modifié, c'est le scénario enregistré.
  const draft = dirty ? localDraft : (view?.project.script ?? null)

  const active = Boolean(
    view && (view.running || view.previsRunning || view.fastTrack.running || view.voiceRun.running || view.env.wangp.downloads.some((d) => d.status === "queued" || d.status === "in_progress") || view.project.jobs.some((j) => ["submitting", "queued", "in_progress"].includes(j.status)))
  )
  useEffect(() => {
    if (!active) return
    const t = setInterval(() => void reload(), 3000)
    return () => clearInterval(t)
  }, [active, reload])

  const act = useCallback<Ctx["act"]>(
    async (fn, success) => {
      setBusy(true)
      setNotice(null)
      try {
        const result = await fn()
        if (!result.ok) {
          setNotice({ tone: "error", text: result.error })
          return false
        }
        await reload()
        if (success) setNotice({ tone: "ok", text: success })
        return true
      } catch (caught) {
        setNotice({ tone: "error", text: caught instanceof Error ? caught.message : "Erreur inattendue" })
        return false
      } finally {
        setBusy(false)
      }
    },
    [reload]
  )

  const ctx = useMemo<Ctx | null>(
    () =>
      view
        ? {
            view,
            reload,
            act,
            busy,
            draft,
            setDraft: (s) => {
              setDraftState(s)
              setDirty(true)
            },
            dirty,
            locked: productionStarted(view.project),
          }
        : null,
    [view, reload, act, busy, draft, dirty]
  )

  if (error)
    return (
      <Shell>
        <Banner tone="error" action={<Link className="fs-btn fs-btn-sm" href="/">Retour</Link>}>{error}</Banner>
      </Shell>
    )
  if (!ctx || !view)
    return (
      <Shell>
        <div className="flex items-center gap-2 fs-dim"><Spinner className="size-4" /> Ouverture du film…</div>
      </Shell>
    )

  const p = view.project
  const nav: SpaceNav = { filmId: p.id, title: p.brief.title, current: espace, states: navStates(p, view.running, view.previsRunning) }
  const space = SPACES.find((s) => s.id === espace) ?? SPACES[0]

  return (
    <Shell film={nav}>
      <div className="fs-grid gap-6">
        <header className="flex flex-wrap items-end justify-between gap-4">
          <div className="min-w-0">
            <p className="fs-eyebrow">{space.num} — {space.label}</p>
            <h1 className="fs-title mt-2 truncate">{p.brief.title}</h1>
            <div className="mt-2.5 flex flex-wrap items-center gap-3 fs-tc">
              <FilmStatusChip status={p.status} />
              <span>{p.brief.genre}</span>
              <span>{p.brief.durationSec}s · {p.brief.format}</span>
              <span>dépensé {usd(p.spend.reduce((s, e) => s + e.usd, 0))} / {usd(p.brief.budgetMaxUsd, 0)}</span>
            </div>
          </div>
          <button className="fs-btn" disabled={busy} title="Enregistre une sauvegarde complète du film (liste dans l’espace 01)."
            onClick={() => act(() => backupFilm(p.id, ""), "Sauvegarde enregistrée (liste et restauration : espace 01).")}>
            <Save /> Sauvegarder
          </button>
        </header>

        <EnvBanners env={view.env} compact />

        {dirty ? (
          <div className="sticky top-3 z-20">
            <Banner
              tone="warn"
              action={
                <>
                  <button className="fs-btn fs-btn-sm fs-btn-ghost" onClick={() => { setDirty(false); setDraftState(p.script) }} disabled={busy}>Annuler</button>
                  <button
                    className="fs-btn fs-btn-sm fs-btn-primary"
                    disabled={busy}
                    onClick={async () => {
                      const ok = await act(() => saveScript(p.id, draft), "Scénario enregistré.")
                      if (ok) setDirty(false)
                    }}
                  >
                    {busy ? <Spinner /> : null} Enregistrer
                  </button>
                </>
              }
            >
              Modifications non enregistrées. Enregistrer annule les validations déjà données (scénario et budget).
            </Banner>
          </div>
        ) : null}

        {notice ? <Banner tone={notice.tone}>{notice.text}</Banner> : null}

        {espace === "scenario" ? <ScriptSpace ctx={ctx} /> : null}
        {espace === "direction" ? <DirectionSpace ctx={ctx} /> : null}
        {espace === "scenes3d" ? <Scenes3DSpace ctx={ctx} /> : null}
        {espace === "production" ? <ProductionSpace ctx={ctx} /> : null}
        {espace === "montage" ? <FinalCut ctx={ctx} /> : null}
        {espace === "projet" || !SPACES.some((s) => s.id === espace) ? <ProjectSpace ctx={ctx} /> : null}
      </div>
    </Shell>
  )
}

function ProjectSpace({ ctx }: { ctx: Ctx }) {
  const router = useRouter()
  const p = ctx.view.project
  const states = navStates(p, ctx.view.running, ctx.view.previsRunning)
  return (
    <div className="fs-grid gap-6">
      <nav className="fs-steps" aria-label="Étapes">
        {SPACES.map((s) => (
          <Link key={s.id} href={`/films/${p.id}?espace=${s.id}`} className="fs-step"
            data-state={states[s.id] === "done" ? "done" : states[s.id] === "skip" ? "skip" : states[s.id] === "wait" || states[s.id] === "live" ? "current" : "idle"}>
            <p className="fs-tc">{s.num}</p>
            <p className="fs-h3 mt-1">{s.label}</p>
            <p className="mt-1 text-[12px] fs-dim">
              {s.id === "projet" && "Fiche du film"}
              {s.id === "scenario" && (p.validations.some((v) => v.kind === "scenario") ? "Validé" : p.script ? "À valider" : "À écrire")}
              {s.id === "direction" && (p.script ? `${p.script.characters.length} perso · ${p.script.sets.length} décors` : "—")}
              {s.id === "scenes3d" && (ctx.view.previsRunning ? "Rendu Blender en cours" : p.skips?.previs ? "Étape passée" : `${Object.keys(p.previs?.shots ?? {}).length} plan(s) rendu(s)`)}
              {s.id === "production" && (ctx.view.running ? "En cours" : p.validations.some((v) => v.kind === "budget") ? "Budget validé" : "Budget à valider")}
              {s.id === "montage" && `${p.exports.length} export${p.exports.length > 1 ? "s" : ""}`}
            </p>
          </Link>
        ))}
      </nav>

      <div className="grid gap-6 xl:grid-cols-[1.6fr_1fr]">
        <section className="fs-panel fs-panel-pad">
          <div className="mb-4 flex items-center justify-between">
            <h2 className="fs-h2">Fiche du film</h2>
            {ctx.locked ? <span className="fs-chip" data-plain="true">Verrouillée (production commencée)</span> : null}
          </div>
          <BriefForm
            key={p.updatedAt}
            initial={p.brief}
            submitLabel="Enregistrer la fiche"
            locked={ctx.locked}
            onSubmit={async (brief) => {
              const ok = await ctx.act(() => updateBrief(p.id, brief), "Fiche enregistrée.")
              return ok ? null : ""
            }}
          />
        </section>

        <div className="fs-grid content-start gap-6">
          <BackupsPanel ctx={ctx} />
          <StepOptions ctx={ctx} />
          <section className="fs-panel fs-panel-pad">
            <h2 className="fs-h2 mb-3">Validations</h2>
            {p.validations.length === 0 ? <p className="text-[13px] fs-dim">Aucune validation pour l’instant.</p> : (
              <ul className="fs-grid gap-2 text-[13px]">
                {p.validations.map((v, i) => (
                  <li key={i} className="fs-sub px-3 py-2">
                    <span className="fs-chip" data-tone={v.kind === "refus-scenario" ? "rec" : "ok"}>
                      {v.kind === "scenario" ? "Validation 1 · scénario" : v.kind === "budget" ? "Validation 2 · budget" : "Scénario refusé"}
                    </span>
                    <p className="fs-tc mt-1.5">{dateFr(v.at)}{v.snapshot?.budgetMaxUsd ? ` · plafond ${v.snapshot.budgetMaxUsd} $ · estimation ${v.snapshot.estimateUsd} $` : ""}{v.snapshot?.shots ? ` · ${v.snapshot.shots} plans` : ""}</p>
                    {v.note ? <p className="mt-1 fs-dim">{v.note}</p> : null}
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section className="fs-panel fs-panel-pad">
            <h2 className="fs-h2 mb-3">Journal</h2>
            <ul className="fs-grid max-h-80 gap-1.5 overflow-y-auto text-[12.5px]">
              {[...p.log].reverse().map((l, i) => (
                <li key={i} className="flex gap-2">
                  <span className="fs-tc shrink-0">{new Date(l.at).toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" })}</span>
                  <span className={l.level === "erreur" ? "text-[#ffb3b5]" : l.level === "alerte" ? "text-[#f1d49b]" : "fs-dim"}>{l.message}</span>
                </li>
              ))}
            </ul>
          </section>

          <button
            className="fs-btn fs-btn-ghost justify-start text-[#ff8a8d]"
            disabled={ctx.busy || ctx.view.running}
            onClick={async () => {
              if (!window.confirm(`Supprimer « ${p.brief.title} » ? Les fichiers déjà téléchargés restent dans studio-media.`)) return
              const result = await removeFilm(p.id)
              if (result.ok) router.push("/")
            }}
          >
            <Trash2 /> Supprimer ce film
          </button>
        </div>
      </div>
    </div>
  )
}
