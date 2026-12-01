"use client"

import { AlertTriangle, CheckCircle2, Info, Loader2, XCircle } from "lucide-react"
import type { ReactNode } from "react"

import type { FilmProject, FilmStatus, Job } from "@/lib/film/schema"
import { STATUS_LABELS } from "@/lib/film/schema"

export function usd(value: number | null | undefined, digits = 2): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return "—"
  if (digits === 0 && !Number.isInteger(value)) digits = 2
  return `${value.toLocaleString("fr-FR", { minimumFractionDigits: digits, maximumFractionDigits: digits })} $`
}
export function eur(valueUsd: number, rate: number): string {
  return `${(valueUsd * rate).toLocaleString("fr-FR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} €`
}
export function dateFr(iso: string): string {
  return new Date(iso).toLocaleString("fr-FR", { dateStyle: "medium", timeStyle: "short" })
}
export function timecode(totalSec: number): string {
  const s = Math.max(0, Math.round(totalSec))
  return `00:${String(Math.floor(s / 60)).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}:00`
}

export function mediaSrc(projectId: string, file: string, opts: { download?: boolean; exportFile?: boolean } = {}): string {
  const q = new URLSearchParams()
  if (opts.download) q.set("download", "1")
  if (opts.exportFile) q.set("export", "1")
  const qs = q.toString()
  return `/api/film-media/${encodeURIComponent(projectId)}/${encodeURIComponent(file)}${qs ? `?${qs}` : ""}`
}

export function jobSrc(project: FilmProject, job: Job | undefined): string | undefined {
  if (!job || job.status !== "completed") return undefined
  if (job.localFile) return mediaSrc(project.id, job.localFile)
  return job.resultUrl
}

const STATUS_TONE: Record<FilmStatus, string> = {
  brouillon: "",
  scenario: "wait",
  scenario_valide: "info",
  budget_valide: "info",
  production: "live",
  pause: "wait",
  montage: "ok",
  termine: "ok",
}

export function FilmStatusChip({ status }: { status: FilmStatus }) {
  return <span className="fs-chip" data-tone={STATUS_TONE[status]}>{STATUS_LABELS[status]}</span>
}

const JOB_LABEL: Record<Job["status"], string> = {
  pending: "En attente",
  submitting: "Envoi",
  queued: "En file",
  in_progress: "Rendu",
  completed: "Prêt",
  failed: "Échec",
  nsfw: "Filtré",
  canceled: "Annulé",
}
const JOB_TONE: Record<Job["status"], string> = {
  pending: "",
  submitting: "live",
  queued: "wait",
  in_progress: "live",
  completed: "ok",
  failed: "rec",
  nsfw: "rec",
  canceled: "",
}

export function JobChip({ job }: { job?: Job }) {
  if (!job) return <span className="fs-chip">À générer</span>
  if (job.imported && job.status === "completed") return <span className="fs-chip" data-tone="ok">Ton image</span>
  return <span className="fs-chip" data-tone={JOB_TONE[job.status]}>{JOB_LABEL[job.status]}</span>
}

export function Banner({ tone, children, action }: { tone: "warn" | "error" | "ok" | "info"; children: ReactNode; action?: ReactNode }) {
  const Icon = tone === "error" ? XCircle : tone === "ok" ? CheckCircle2 : tone === "info" ? Info : AlertTriangle
  return (
    <div className="fs-banner fs-fade-in" data-tone={tone} role={tone === "error" ? "alert" : "status"}>
      <Icon />
      <div className="min-w-0 flex-1">{children}</div>
      {action ? <div className="flex shrink-0 gap-2">{action}</div> : null}
    </div>
  )
}

export function Spinner({ className = "" }: { className?: string }) {
  return <Loader2 className={`fs-spin ${className}`} aria-hidden />
}

export function Thumb({
  src,
  video,
  ratio,
  tag,
  empty = "Aucune image",
  letterbox,
  controls,
  poster,
}: {
  src?: string
  poster?: string
  video?: boolean
  ratio: string
  tag?: string
  empty?: string
  letterbox?: boolean
  controls?: boolean
}) {
  return (
    <div className={`fs-thumb ${letterbox ? "fs-letterbox" : ""}`} style={{ aspectRatio: ratio }}>
      {src ? (
        video ? (
          <video src={src} poster={poster} muted={!controls} controls={controls} playsInline loop={!controls} preload="metadata"
            onMouseEnter={(e) => { if (!controls) void e.currentTarget.play().catch(() => {}) }}
            onMouseLeave={(e) => { if (!controls) e.currentTarget.pause() }} />
        ) : (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={src} alt={tag ?? ""} loading="lazy" />
        )
      ) : (
        <div className="fs-thumb-empty">{empty}</div>
      )}
      {tag ? <span className="fs-thumb-tag">{tag}</span> : null}
    </div>
  )
}

export function ratioOf(format: FilmProject["brief"]["format"]): string {
  return format === "9:16" ? "9 / 16" : "16 / 9"
}

export function Field({ label, children, hint }: { label: string; children: ReactNode; hint?: string }) {
  return (
    <label className="block">
      <span className="fs-label">{label}</span>
      {children}
      {hint ? <span className="mt-1.5 block text-[12px] text-[var(--fs-faint)]">{hint}</span> : null}
    </label>
  )
}

export function Seg<T extends string | number>({ value, options, onChange, disabled }: {
  value: T
  options: ReadonlyArray<{ value: T; label: string }>
  onChange: (v: T) => void
  disabled?: boolean
}) {
  return (
    <div className="fs-seg" role="radiogroup">
      {options.map((o) => (
        <button key={String(o.value)} type="button" role="radio" aria-checked={o.value === value}
          data-on={o.value === value} disabled={disabled} onClick={() => onChange(o.value)}>
          {o.label}
        </button>
      ))}
    </div>
  )
}
