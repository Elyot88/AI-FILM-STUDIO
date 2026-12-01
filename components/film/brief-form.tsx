"use client"

import { useState, useSyncExternalStore } from "react"
import type { FormEvent } from "react"

import {
  BRIEF_LIMITS,
  BriefSchema,
  briefIssues,
  QUALITIES,
  QUALITY_HINTS,
  QUALITY_LABELS,
  SOUND_LABELS,
  SOUND_MODES,
  type Brief,
} from "@/lib/film/schema"

import { Banner, Field, Seg, Spinner } from "./ui"

type TextKey = keyof typeof BRIEF_LIMITS

/* Brouillon de la fiche gardé dans le navigateur : rien n'est perdu si le studio redémarre. */
type Draft = { at: string; brief: Brief }
const noop = () => () => {}
function readDraft(key: string): string | null {
  try {
    return window.localStorage.getItem(key)
  } catch {
    return null
  }
}
function writeDraft(key: string, brief: Brief) {
  try {
    if (!brief.title.trim() && !brief.idea.trim() && !brief.style.trim() && !brief.lighting.trim() && !brief.artDirection.trim()) {
      window.localStorage.removeItem(key)
      return
    }
    window.localStorage.setItem(key, JSON.stringify({ at: new Date().toISOString(), brief } satisfies Draft))
  } catch {
    // stockage du navigateur indisponible : pas de brouillon
  }
}
export function clearDraft(key: string) {
  try {
    window.localStorage.removeItem(key)
  } catch {
    // rien à faire
  }
}
function parseDraft(raw: string | null): Draft | null {
  if (!raw) return null
  try {
    const d = JSON.parse(raw) as Draft
    return d && typeof d.at === "string" && d.brief && typeof d.brief === "object" ? d : null
  } catch {
    return null
  }
}

function Count({ value, max }: { value: string; max: number }) {
  const n = value.trim().length
  if (n < max * 0.8) return null
  return (
    <span className={`mt-1 block text-right text-[11.5px] fs-num ${n > max ? "text-[var(--fs-rec)]" : "fs-faint"}`}>
      {n.toLocaleString("fr-FR")} / {max.toLocaleString("fr-FR")}{n > max ? " : à raccourcir" : ""}
    </span>
  )
}

export const EMPTY_BRIEF: Brief = {
  title: "",
  genre: "Thriller psychologique",
  idea: "",
  durationSec: 45,
  format: "16:9",
  style: "",
  lighting: "",
  artDirection: "",
  dialogueLanguage: "Français",
  narration: false,
  quality: "cinema",
  soundMode: "mixte",
  budgetMaxUsd: 25,
}

export const LAST_SIGNAL: Brief = {
  title: "THE LAST SIGNAL",
  genre: "Thriller psychologique / suspense",
  idea: "Une nuit de garde dans une station radio isolée, une opératrice capte un signal inconnu qui semble connaître son nom. Plus elle l'écoute, plus le signal décrit ce qu'elle est en train de faire. Final avec un twist visuel.",
  durationSec: 45,
  format: "16:9",
  style: "Cinéma sombre et réaliste, grain argentique, plans lents et oppressants",
  lighting: "Low-key, sources pratiques, verts d'écrans et ambre de lampes à sodium",
  artDirection: "Années 80, matériel analogique, palette sarcelle profonde et ambre, 8 à 12 plans",
  dialogueLanguage: "Français",
  narration: false,
  quality: "cinema",
  soundMode: "mixte",
  budgetMaxUsd: 25,
}

export function BriefForm({
  initial,
  submitLabel,
  onSubmit,
  locked,
  showExample,
  draftKey,
  secondary,
}: {
  initial: Brief
  submitLabel: string
  onSubmit: (brief: Brief) => Promise<string | null>
  locked?: boolean
  showExample?: boolean
  /** clé du brouillon conservé dans le navigateur (nouveau film) */
  draftKey?: string
  /** second bouton d'envoi (ex. « Créer et aller à Blender ») */
  secondary?: { label: string; hint?: string; onSubmit: (brief: Brief) => Promise<string | null> }
}) {
  const [b, setB] = useState<Brief>(initial)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [decided, setDecided] = useState(false)
  const savedRaw = useSyncExternalStore(noop, () => (draftKey ? readDraft(draftKey) : null), () => null)
  const saved = decided ? null : parseDraft(savedRaw)
  const update = (next: Brief) => {
    setB(next)
    setDecided(true)
    if (draftKey) writeDraft(draftKey, next)
  }
  const set = <K extends keyof Brief>(key: K, value: Brief[K]) => update({ ...b, [key]: value })

  const send = async (handler: (brief: Brief) => Promise<string | null>) => {
    const parsed = BriefSchema.safeParse(b)
    if (!parsed.success) {
      setError(briefIssues(parsed.error))
      return
    }
    setBusy(true)
    setError(null)
    const failure = await handler(parsed.data)
    setBusy(false)
    if (failure) setError(failure)
  }
  const submit = async (event: FormEvent) => {
    event.preventDefault()
    await send(onSubmit)
  }

  return (
    <form onSubmit={submit} className="fs-grid gap-5">
      {saved ? (
        <Banner tone="info" action={
          <>
            <button type="button" className="fs-btn fs-btn-sm fs-btn-ghost" onClick={() => { setDecided(true); if (draftKey) clearDraft(draftKey) }}>Ignorer</button>
            <button type="button" className="fs-btn fs-btn-sm fs-btn-primary" onClick={() => { setB({ ...initial, ...saved.brief }); setDecided(true) }}>Reprendre</button>
          </>
        }>
          Fiche non terminée du {new Date(saved.at).toLocaleString("fr-FR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" })} : « {saved.brief.title || saved.brief.idea.slice(0, 60) || "sans titre"} ».
        </Banner>
      ) : null}
      {showExample ? (
        <div className="fs-sub flex flex-wrap items-center justify-between gap-3 px-4 py-3">
          <p className="text-[13.5px] fs-dim">Premier test proposé : <b className="text-[var(--fs-text)]">THE LAST SIGNAL</b>, thriller de 45 s, 16:9, grain argentique.</p>
          <button type="button" className="fs-btn fs-btn-sm" onClick={() => update(LAST_SIGNAL)}>Charger l’exemple</button>
        </div>
      ) : null}

      <fieldset disabled={locked || busy} className="fs-grid gap-5">
        <div className="grid gap-4 md:grid-cols-[2fr_1fr]">
          <Field label="Titre">
            <input className="fs-input" value={b.title} onChange={(e) => set("title", e.target.value)} placeholder="Titre provisoire" />
          </Field>
          <Field label="Genre">
            <input className="fs-input" value={b.genre} onChange={(e) => set("genre", e.target.value)} />
          </Field>
        </div>

        <Field label="Synopsis ou idée initiale" hint="Quelques phrases suffisent : Claude en fera le synopsis, le scénario et le découpage.">
          <textarea className="fs-textarea" rows={5} value={b.idea} onChange={(e) => set("idea", e.target.value)} placeholder="Une nuit, une opératrice radio capte un signal qui…" />
          <Count value={b.idea} max={BRIEF_LIMITS.idea} />
        </Field>

        <div className="grid gap-4 md:grid-cols-3">
          <div>
            <span className="fs-label">Durée</span>
            <Seg value={b.durationSec} onChange={(v) => set("durationSec", v)} options={[{ value: 30, label: "30 s" }, { value: 45, label: "45 s" }, { value: 60, label: "60 s" }]} />
          </div>
          <div>
            <span className="fs-label">Format</span>
            <Seg value={b.format} onChange={(v) => set("format", v)} options={[{ value: "16:9", label: "16:9" }, { value: "9:16", label: "9:16" }, { value: "2.39:1", label: "2.39:1" }]} />
            {b.format === "2.39:1" ? <p className="mt-1.5 text-[12px] fs-faint">Généré en 16:9 (ou 21:9 si le modèle le permet), recadré en 2.39:1 au montage.</p> : null}
          </div>
          <div>
            <span className="fs-label">Narration / voix off</span>
            <Seg value={b.narration ? "oui" : "non"} onChange={(v) => set("narration", v === "oui")} options={[{ value: "non", label: "Sans" }, { value: "oui", label: "Avec" }]} />
          </div>
        </div>

        <div className="grid gap-4 md:grid-cols-3">
          {([
            ["style", "Style cinématographique", "Néo-noir, grain argentique, plans lents…"],
            ["lighting", "Ambiance lumineuse", "Low-key, néons, lumière de sodium…"],
            ["artDirection", "Direction artistique", "Époque, palette, matières, décors…"],
          ] as const).map(([key, label, placeholder]) => (
            <Field key={key} label={label}>
              <textarea className="fs-textarea" rows={4} value={b[key]} onChange={(e) => set(key, e.target.value)} placeholder={placeholder} />
              <Count value={b[key]} max={BRIEF_LIMITS[key as TextKey]} />
            </Field>
          ))}
        </div>
        <div className="grid gap-4 md:grid-cols-3">
          <Field label="Langue des dialogues">
            <input className="fs-input" value={b.dialogueLanguage} onChange={(e) => set("dialogueLanguage", e.target.value)} />
          </Field>
        </div>

        <hr className="fs-rule" />

        <div className="grid gap-4 lg:grid-cols-[1.4fr_1fr_0.6fr]">
          <div>
            <span className="fs-label">Qualité de production</span>
            <Seg value={b.quality} onChange={(v) => set("quality", v)} options={QUALITIES.map((q) => ({ value: q, label: QUALITY_LABELS[q] }))} />
            <p className="mt-1.5 text-[12px] fs-faint">{QUALITY_HINTS[b.quality]}</p>
          </div>
          <Field label="Gestion du son">
            <select className="fs-select" value={b.soundMode} onChange={(e) => set("soundMode", e.target.value as Brief["soundMode"])}>
              {SOUND_MODES.map((m) => <option key={m} value={m}>{SOUND_LABELS[m]}</option>)}
            </select>
          </Field>
          <Field label="Budget max ($)">
            <input className="fs-input fs-num" type="number" min={1} max={1000} step={1} value={b.budgetMaxUsd}
              onChange={(e) => set("budgetMaxUsd", Number(e.target.value))} />
          </Field>
        </div>
      </fieldset>

      {error ? <Banner tone="error">{error}</Banner> : null}
      {!locked ? (
        <div className="flex flex-wrap items-center justify-end gap-3">
          {secondary ? (
            <>
              {secondary.hint ? <span className="mr-auto max-w-md text-[12px] fs-faint">{secondary.hint}</span> : null}
              <button type="button" className="fs-btn fs-btn-lg" disabled={busy} onClick={() => void send(secondary.onSubmit)}>
                {secondary.label}
              </button>
            </>
          ) : null}
          <button type="submit" className="fs-btn fs-btn-primary fs-btn-lg" disabled={busy}>
            {busy ? <Spinner /> : null} {submitLabel}
          </button>
        </div>
      ) : null}
    </form>
  )
}
