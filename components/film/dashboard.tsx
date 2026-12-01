"use client"

import Link from "next/link"
import { ArrowUpRight, Film, Plus } from "lucide-react"
import { useCallback, useEffect, useState } from "react"

import { listFilms, type StudioEnv } from "@/app/actions/film"
import type { FilmProject, Job } from "@/lib/film/schema"
import { QUALITY_LABELS } from "@/lib/film/schema"

import { EnvBanners } from "./env-banners"
import { ImportBackup } from "./import-backup"
import { Banner, FilmStatusChip, Spinner, Thumb, dateFr, jobSrc, ratioOf, usd } from "./ui"

type Data = { films: FilmProject[]; env: StudioEnv; running: string[] }

function spent(p: FilmProject) {
  return p.spend.reduce((s, e) => s + e.usd, 0)
}

function poster(p: FilmProject): string | undefined {
  const frames = p.jobs.filter((j) => j.kind === "keyframe" && j.status === "completed")
  return jobSrc(p, frames[0])
}

export function Dashboard() {
  const [data, setData] = useState<Data | null>(null)
  const [error, setError] = useState<string | null>(null)

  const load = useCallback(
    () =>
      listFilms().then(
        (next) => {
          setData(next)
          setError(null)
        },
        (caught: unknown) => setError(caught instanceof Error ? caught.message : "Chargement impossible")
      ),
    []
  )

  useEffect(() => {
    let alive = true
    listFilms().then(
      (next) => { if (alive) setData(next) },
      (caught: unknown) => { if (alive) setError(caught instanceof Error ? caught.message : "Chargement impossible") }
    )
    return () => { alive = false }
  }, [])
  useEffect(() => {
    if (!data?.running.length) return
    const t = setInterval(() => void load(), 5000)
    return () => clearInterval(t)
  }, [data?.running.length, load])

  if (error) return <Banner tone="error">{error}</Banner>
  if (!data)
    return (
      <div className="flex items-center gap-2 fs-dim">
        <Spinner className="size-4" /> Chargement du studio…
      </div>
    )

  const { films, env } = data
  const enCours = films.filter((f) => f.status !== "termine")
  const termines = films.filter((f) => f.status === "termine")
  const pending = films.flatMap((f) => f.jobs.filter((j) => ["submitting", "queued", "in_progress"].includes(j.status)))
  const totalSpent = films.reduce((s, f) => s + spent(f), 0)
  const monthKey = new Date().toISOString().slice(0, 7)
  const monthSpent = films.reduce(
    (s, f) => s + f.spend.filter((e) => e.at.startsWith(monthKey)).reduce((a, e) => a + e.usd, 0),
    0
  )
  const remaining = enCours.reduce((s, f) => s + Math.max(0, f.brief.budgetMaxUsd - spent(f)), 0)
  const renders: Array<{ film: FilmProject; job: Job }> = films
    .flatMap((film) => film.jobs.filter((j) => j.kind === "video" && j.status === "completed").map((job) => ({ film, job })))
    .sort((a, b) => b.job.updatedAt.localeCompare(a.job.updatedAt))
    .slice(0, 6)

  return (
    <div className="fs-grid gap-7">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="fs-eyebrow">Tableau de bord</p>
          <h1 className="fs-title mt-2">Salle de production</h1>
          <p className="fs-dim mt-2 text-[14px]">De l’idée au montage : Claude écrit et découpe, Higgsfield tourne, tu valides.</p>
        </div>
        <Link href="/films/nouveau" className="fs-btn fs-btn-primary fs-btn-lg">
          <Plus /> Nouveau film
        </Link>
      </header>

      <EnvBanners env={env} />

      <section className="grid grid-cols-2 gap-3 lg:grid-cols-5">
        <Stat label="Projets en cours" value={String(enCours.length)} />
        <Stat label="Films terminés" value={String(termines.length)} />
        <Stat label="Générations en attente" value={String(pending.length)} live={pending.length > 0} />
        <Stat label="Consommation API" value={usd(totalSpent)} hint={`ce mois : ${usd(monthSpent)}`} />
        <Stat
          label="Budget disponible"
          value={usd(remaining)}
          hint={
            <a className="underline decoration-dotted underline-offset-2" href="https://open.higgsfield.ai" target="_blank" rel="noreferrer">
              solde du compte : open.higgsfield.ai
            </a>
          }
        />
      </section>

      <section className="fs-grid">
        <div className="flex items-center justify-between">
          <h2 className="fs-h2">Projets</h2>
          <div className="flex flex-wrap items-center gap-3">
          <ImportBackup />
          <span className="fs-tc">{films.length} film{films.length > 1 ? "s" : ""} · stockage {env.storage === "supabase" ? "Supabase" : "local"}</span>
        </div>
        </div>
        {films.length === 0 ? (
          <div className="fs-panel fs-panel-pad flex flex-col items-center gap-3 py-14 text-center">
            <Film className="size-8 text-[var(--fs-faint)]" />
            <p className="fs-h3">Aucun film pour l’instant</p>
            <p className="fs-dim max-w-md text-[13.5px]">Décris une idée en quelques phrases : Claude en tire un synopsis, un scénario et un storyboard que tu valides avant toute dépense.</p>
            <Link href="/films/nouveau" className="fs-btn fs-btn-primary mt-2"><Plus /> Créer le premier film</Link>
          </div>
        ) : (
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
            {films.map((f) => (
              <Link key={f.id} href={`/films/${f.id}`} className="fs-panel group overflow-hidden text-inherit no-underline transition-colors hover:border-[var(--fs-line-2)]">
                <Thumb src={poster(f)} ratio={ratioOf(f.brief.format) === "9 / 16" ? "16 / 9" : "21 / 9"} empty={f.brief.genre} letterbox={f.brief.format === "2.39:1"} />
                <div className="p-4">
                  <div className="flex items-start justify-between gap-3">
                    <h3 className="fs-h3 text-[15px]">{f.brief.title}</h3>
                    <FilmStatusChip status={f.status} />
                  </div>
                  <p className="fs-dim mt-1.5 line-clamp-2 text-[13px]">{f.script?.logline ?? f.brief.idea}</p>
                  <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1 fs-tc">
                    <span>{f.brief.durationSec}s</span>
                    <span>{f.brief.format}</span>
                    <span>{QUALITY_LABELS[f.brief.quality]}</span>
                    <span>{usd(spent(f))} / {usd(f.brief.budgetMaxUsd, 0)}</span>
                    {data.running.includes(f.id) ? <span className="fs-chip" data-tone="live">Rendu</span> : null}
                  </div>
                </div>
              </Link>
            ))}
          </div>
        )}
      </section>

      <section className="fs-grid">
        <h2 className="fs-h2">Derniers rendus</h2>
        {renders.length === 0 ? (
          <p className="fs-dim text-[13.5px]">Les plans générés apparaîtront ici.</p>
        ) : (
          <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
            {renders.map(({ film, job }) => (
              <Link key={job.id} href={`/films/${film.id}?espace=montage`} className="group block text-inherit no-underline">
                <Thumb src={jobSrc(film, job)} video ratio={ratioOf(film.brief.format)} tag={job.targetId} />
                <p className="mt-1.5 flex items-center gap-1 truncate text-[12px] fs-dim">
                  {film.brief.title} <ArrowUpRight className="size-3 opacity-0 transition-opacity group-hover:opacity-100" />
                </p>
                <p className="fs-tc">{dateFr(job.updatedAt)}</p>
              </Link>
            ))}
          </div>
        )}
      </section>
    </div>
  )
}

function Stat({ label, value, hint, live }: { label: string; value: string; hint?: React.ReactNode; live?: boolean }) {
  return (
    <div className="fs-panel px-4 py-3.5">
      <p className="fs-tc flex items-center gap-2 uppercase">
        {label}
        {live ? <span className="inline-block size-1.5 rounded-full bg-[var(--fs-rec)]" /> : null}
      </p>
      <p className="fs-num mt-1.5 text-[22px] font-medium">{value}</p>
      {hint ? <p className="mt-0.5 text-[11.5px] fs-faint">{hint}</p> : null}
    </div>
  )
}
