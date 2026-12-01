"use client"

import { Dices, Download, ExternalLink, Mic, Pause, Play, RefreshCw, Sparkles } from "lucide-react"
import { useCallback, useEffect, useMemo, useRef, useState } from "react"

import {
  generateVoices,
  installVoiceStudioApp,
  launchVoiceStudio,
  previewVoiceCast,
  refreshVoiceStudio,
  setVoiceCast,
  setVoiceLine,
} from "@/app/actions/film"
import { AUDIO_TRACK_LABELS, clipLength, NARRATOR, type VoiceCast } from "@/lib/film/schema"
import { clipStart, type Timeline } from "@/lib/film/timeline"
import { castFor, DESIGN_OPTIONS, formatDesign, parseDesign, speakerName, stableSeed, voiceLines, type VoiceLine } from "@/lib/film/voices"

import { TRACK_COLORS } from "./timeline-editor"
import type { TimelinePlayer } from "./timeline-player"
import { Banner, mediaSrc, Spinner } from "./ui"
import type { Ctx } from "./workspace"

/* ------------------------------------------------------------------ */
/* Lecture d'un fichier seul (essai de voix, réplique)                 */
/* ------------------------------------------------------------------ */

function useSolo() {
  const audio = useRef<HTMLAudioElement | null>(null)
  const [playing, setPlaying] = useState<string | null>(null)
  useEffect(() => () => audio.current?.pause(), [])
  const play = useCallback((src: string) => {
    audio.current?.pause()
    if (playing === src) {
      setPlaying(null)
      return
    }
    const a = new Audio(src)
    audio.current = a
    a.onended = () => setPlaying(null)
    a.onerror = () => setPlaying(null)
    setPlaying(src)
    void a.play().catch(() => setPlaying(null))
  }, [playing])
  return { playing, play }
}

/* ------------------------------------------------------------------ */
/* Connexion VoiceStudio                                               */
/* ------------------------------------------------------------------ */

function VoiceStudioStatus({ ctx }: { ctx: Ctx }) {
  const vs = ctx.view.env.voicestudio
  const [confirm, setConfirm] = useState(false)
  const [checking, setChecking] = useState(false)
  const check = async () => {
    setChecking(true)
    await refreshVoiceStudio()
    await ctx.reload()
    setChecking(false)
  }
  // après « Ouvrir » ou « Installer » : vérifier régulièrement que le serveur répond
  const [watch, setWatch] = useState(0)
  useEffect(() => {
    if (!watch || vs.running) return
    const t = setInterval(() => void refreshVoiceStudio().then(() => ctx.reload()), 4000)
    const stop = setTimeout(() => setWatch(0), 10 * 60_000)
    return () => {
      clearInterval(t)
      clearTimeout(stop)
    }
  }, [watch, vs.running, ctx])

  if (vs.running && !vs.problem) {
    const engines = vs.engines.filter((e) => e.available).map((e) => e.id)
    return (
      <div className="flex flex-wrap items-center gap-2 text-[13px]">
        <span className="fs-chip" data-tone="ok">VoiceStudio connecté</span>
        <span className="fs-dim">{vs.voices.length} voix enregistrée{vs.voices.length > 1 ? "s" : ""} dans VoiceStudio{engines.length ? ` · moteurs : ${engines.join(", ")}` : ""}</span>
        <button className="fs-btn fs-btn-sm fs-btn-ghost ml-auto" onClick={check} disabled={checking}>{checking ? <Spinner /> : <RefreshCw />} Actualiser</button>
      </div>
    )
  }
  if (vs.running && vs.problem) return <Banner tone="warn" action={<button className="fs-btn fs-btn-sm" onClick={check}>{checking ? <Spinner /> : <RefreshCw />} Vérifier</button>}>{vs.problem}</Banner>

  if (vs.installed)
    return (
      <Banner tone="info" action={
        <span className="flex gap-1.5">
          <button className="fs-btn fs-btn-sm fs-btn-primary" onClick={async () => { if (await ctx.act(() => launchVoiceStudio(), "VoiceStudio s’ouvre : le studio se connecte dès que son serveur répond.")) setWatch(Date.now()) }}><Mic /> Ouvrir VoiceStudio</button>
          <button className="fs-btn fs-btn-sm" onClick={check}>{checking ? <Spinner /> : <RefreshCw />} Vérifier</button>
        </span>
      }>
        {vs.source ? (
          <><b>VoiceStudio est sur ce PC (sources dans <span className="fs-mono">{vs.source}</span>) mais fermé.</b> « Ouvrir » lance <span className="fs-mono">bun run dev</span> dans une fenêtre : son serveur local ({vs.url}) démarre avec l’application.</>
        ) : (
          <><b>VoiceStudio est installé mais fermé.</b> Ouvre-le : son serveur local ({vs.url}) démarre avec l’application.</>
        )}
        {watch ? <> <Spinner /> En attente de VoiceStudio…</> : null}
      </Banner>
    )

  return (
    <div className="fs-sub grid gap-2.5 p-3.5">
      <p className="text-[13px]">
        <b>VoiceStudio n’est pas installé</b> (ou pas encore ouvert). C’est un studio de voix gratuit qui tourne sur ce PC : voix sur mesure, clonage d’une voix à partir d’un enregistrement, plusieurs langues. Le studio s’y connecte tout seul sur <span className="fs-mono">{vs.url}</span>.
      </p>
      {confirm ? (
        <div className="grid gap-2 rounded-[8px] border border-[var(--fs-line-2)] p-3 text-[12.5px]">
          <p>Une fenêtre va s’ouvrir et lancer l’installateur officiel :</p>
          <code className="fs-mono rounded bg-[var(--fs-panel-3)] px-2 py-1 text-[12px]">{vs.installCommand}</code>
          <p className="fs-dim">Il télécharge la dernière version depuis GitHub (debpalash/VoiceStudio), vérifie son empreinte, puis ouvre le programme d’installation. Les modèles de voix se téléchargent au premier lancement (plusieurs Go).</p>
          <div className="flex flex-wrap gap-1.5">
            <button className="fs-btn fs-btn-sm fs-btn-primary" onClick={async () => { if (await ctx.act(() => installVoiceStudioApp(), "Installation lancée dans une nouvelle fenêtre.")) { setConfirm(false); setWatch(Date.now()) } }}>Lancer l’installation</button>
            <button className="fs-btn fs-btn-sm fs-btn-ghost" onClick={() => setConfirm(false)}>Annuler</button>
          </div>
        </div>
      ) : (
        <div className="flex flex-wrap items-center gap-1.5">
          {vs.windows ? <button className="fs-btn fs-btn-sm fs-btn-primary" onClick={() => setConfirm(true)}><Download /> Installer VoiceStudio</button> : null}
          <a className="fs-btn fs-btn-sm" href={vs.releases} target="_blank" rel="noreferrer"><ExternalLink /> Page de téléchargement</a>
          <button className="fs-btn fs-btn-sm fs-btn-ghost" onClick={check}>{checking ? <Spinner /> : <RefreshCw />} Il est ouvert : vérifier</button>
          {watch ? <span className="fs-tc flex items-center gap-1.5"><Spinner /> En attente de VoiceStudio…</span> : null}
        </div>
      )}
      <p className="text-[11.5px] fs-faint">Tu peux aussi double-cliquer <span className="fs-mono">INSTALLER-VOICESTUDIO.bat</span> dans le dossier du studio.</p>
    </div>
  )
}

/* ------------------------------------------------------------------ */
/* Casting : une voix par personnage                                   */
/* ------------------------------------------------------------------ */

function CastCard({ ctx, speaker, lineCount, solo }: { ctx: Ctx; speaker: string; lineCount: number; solo: ReturnType<typeof useSolo> }) {
  const p = ctx.view.project
  const vs = ctx.view.env.voicestudio
  const saved = p.voiceCast?.[speaker]
  const [cast, setCast] = useState<VoiceCast>(() => castFor(p, speaker))
  const [state, setState] = useState<"idle" | "saving" | "saved" | "error">("idle")
  const [preview, setPreview] = useState<{ file: string } | null>(null)
  const [previewing, setPreviewing] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const character = p.script?.characters.find((c) => c.id === speaker)
  const design = parseDesign(cast.design)
  const custom = !cast.voice

  const update = (patch: Partial<VoiceCast>) => {
    const next = { ...cast, ...patch }
    setCast(next)
    setState("saving")
    if (timer.current) clearTimeout(timer.current)
    timer.current = setTimeout(async () => {
      const r = await setVoiceCast(p.id, speaker, next)
      setState(r.ok ? "saved" : "error")
      if (!r.ok) setError(r.error)
      else {
        setError(null)
        void ctx.reload()
      }
    }, 600)
  }

  const listen = async () => {
    setPreviewing(true)
    setError(null)
    const r = await previewVoiceCast(p.id, speaker, cast)
    setPreviewing(false)
    if (!r.ok) {
      setError(r.error)
      return
    }
    setPreview({ file: r.data })
    solo.play(mediaSrc(p.id, r.data))
  }

  const voices = vs.voices
  const unknownVoice = cast.voice && cast.voice !== "default" && !voices.some((v) => v.id === cast.voice || v.name === cast.voice)

  return (
    <article className="fs-sub grid content-start gap-2.5 p-3.5">
      <header className="flex items-start gap-2">
        <div className="min-w-0 flex-1">
          <h4 className="fs-h3 truncate">{speakerName(p.script, speaker)}</h4>
          <p className="truncate text-[11.5px] fs-faint">
            {speaker === NARRATOR ? "Voix off" : character?.role} · {lineCount} réplique{lineCount > 1 ? "s" : ""}
          </p>
        </div>
        <span className="fs-tc shrink-0">
          {state === "saving" ? "…" : state === "saved" ? "enregistré" : state === "error" ? "erreur" : saved ? "" : "proposée d’office"}
        </span>
      </header>

      <label className="grid gap-1">
        <span className="fs-label">Voix</span>
        <select className="fs-select fs-select-sm text-[12.5px]" value={cast.voice ?? ""}
          onChange={(e) => update({ voice: e.target.value || undefined })}>
          <option value="">Voix sur mesure (décrite ci-dessous)</option>
          <option value="default">Voix par défaut du moteur</option>
          {voices.length ? (
            <optgroup label="Voix enregistrées dans VoiceStudio">
              {voices.map((v) => <option key={v.id} value={v.id}>{v.name}{v.language ? ` (${v.language})` : ""}</option>)}
            </optgroup>
          ) : null}
          {unknownVoice ? <option value={cast.voice}>{cast.voice} (VoiceStudio fermé ?)</option> : null}
        </select>
      </label>

      {custom ? (
        <div className="grid grid-cols-2 gap-1.5">
          {(["gender", "age", "pitch"] as const).map((k) => (
            <select key={k} className={`fs-select fs-select-sm text-[12px] ${k === "pitch" ? "col-span-2" : ""}`} aria-label={k === "gender" ? "Genre" : k === "age" ? "Âge" : "Hauteur"}
              value={design[k]} onChange={(e) => update({ design: formatDesign({ ...design, [k]: e.target.value }) })}>
              <option value="">{k === "gender" ? "Genre ?" : k === "age" ? "Âge ?" : "Hauteur de voix ?"}</option>
              {DESIGN_OPTIONS[k].map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
            </select>
          ))}
        </div>
      ) : null}

      {custom ? (
        <div className="flex flex-wrap items-center gap-3 text-[12px]">
          <label className="flex items-center gap-1.5">
            <input type="checkbox" checked={design.whisper} onChange={(e) => update({ design: formatDesign({ ...design, whisper: e.target.checked }) })} /> Chuchotée
          </label>
          <button type="button" className="fs-btn fs-btn-sm fs-btn-ghost" title="Tirer une autre voix avec les mêmes réglages"
            onClick={() => update({ seed: stableSeed(`${speaker}:${Date.now()}`) })}>
            <Dices /> Autre voix
          </button>
          <span className="fs-mono text-[10.5px] fs-faint">graine {cast.seed ?? "—"}</span>
        </div>
      ) : null}

      <label className="grid gap-1">
        <span className="fs-label">Consignes de jeu (facultatif)</span>
        <input className="fs-input fs-input-sm text-[12.5px]" placeholder="ex. voix posée, légèrement rauque" defaultValue={cast.notes ?? ""} maxLength={500}
          onBlur={(e) => e.target.value !== (cast.notes ?? "") && update({ notes: e.target.value || undefined })} />
      </label>

      <label className="flex items-center gap-2 text-[12px]">
        <span className="fs-label w-[54px]">Débit</span>
        <input type="range" min={50} max={200} step={5} className="flex-1 accent-[var(--fs-accent)]" value={Math.round((cast.speed ?? 1) * 100)}
          onChange={(e) => update({ speed: Number(e.target.value) / 100 })} />
        <span className="fs-mono w-[40px] text-right text-[11px]">×{(cast.speed ?? 1).toFixed(2)}</span>
      </label>

      <div className="flex flex-wrap items-center gap-1.5">
        <button className="fs-btn fs-btn-sm" disabled={!vs.running || previewing} onClick={listen}
          title={vs.running ? "Fait dire sa première réplique (sans la poser sur la timeline)" : "Ouvre VoiceStudio pour écouter"}>
          {previewing ? <Spinner /> : <Mic />} {previewing ? "Synthèse…" : "Écouter"}
        </button>
        {preview ? (
          <button className="fs-btn fs-btn-sm fs-btn-ghost" onClick={() => solo.play(mediaSrc(p.id, preview.file))}>
            {solo.playing === mediaSrc(p.id, preview.file) ? <Pause /> : <Play />} Réécouter
          </button>
        ) : null}
      </div>
      {error ? <p className="text-[12px] text-[var(--fs-rec)]">{error}</p> : null}
    </article>
  )
}

/* ------------------------------------------------------------------ */
/* Répliques                                                           */
/* ------------------------------------------------------------------ */

function LineRow({ ctx, line, timeline, player, solo, running }: {
  ctx: Ctx
  line: VoiceLine
  timeline: Timeline
  player: TimelinePlayer
  solo: ReturnType<typeof useSolo>
  running: boolean
}) {
  const p = ctx.view.project
  const script = p.script!
  const clip = (p.audioClips ?? []).find((c) => c.line?.key === line.key)
  const start = clip ? clipStart(clip, timeline) : null
  const shot = timeline.shots.find((s) => s.shotId === line.shotId)
  const overflow = clip && shot && start !== null ? start + clipLength(clip) > shot.start + shot.duration + 0.05 : false
  const [text, setText] = useState(line.text)
  const stale = clip && clip.line && clip.line.text !== line.text
  const color = TRACK_COLORS[line.track]
  return (
    <li className="grid items-center gap-2 border-t border-[var(--fs-line)] px-4 py-2.5 md:grid-cols-[64px_170px_1fr_auto]">
      <span className="fs-tc">P{line.shotIndex} · <span style={{ color }}>{AUDIO_TRACK_LABELS[line.track].code}</span></span>
      <select className="fs-select fs-select-sm text-[12px]" value={line.speaker} aria-label="Qui parle"
        onChange={(e) => ctx.act(() => setVoiceLine(p.id, line.key, { speaker: e.target.value }))}>
        {!line.speaker ? <option value="">Qui parle ?</option> : null}
        {script.characters.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
        <option value={NARRATOR}>Narrateur</option>
      </select>
      <div className="grid gap-1">
        <input className="fs-input fs-input-sm text-[13px]" value={text} aria-label="Texte de la réplique"
          onChange={(e) => setText(e.target.value)}
          onBlur={() => text.trim() !== line.text && ctx.act(() => setVoiceLine(p.id, line.key, { text: text.trim() }))} />
        <span className="flex flex-wrap gap-x-3 text-[11px] fs-faint">
          {line.direction ? <span>jeu : {line.direction}</span> : null}
          {line.edited ? <span>corrigée dans le studio (le scénario n’est pas modifié)</span> : null}
          {stale ? <span className="text-[var(--fs-accent)]">texte changé depuis la prise : refais-la</span> : null}
          {overflow ? <span className="text-[var(--fs-accent)]">déborde sur le plan suivant</span> : null}
          {clip && start === null ? <span className="text-[var(--fs-accent)]">plan pas encore rendu : hors montage</span> : null}
        </span>
      </div>
      <div className="flex items-center gap-1.5">
        {clip ? (
          <>
            <button className="fs-btn fs-btn-sm fs-btn-ghost" title="Écouter la prise" onClick={() => solo.play(mediaSrc(p.id, clip.file))}>
              {solo.playing === mediaSrc(p.id, clip.file) ? <Pause /> : <Play />} {clipLength(clip).toFixed(1)} s
            </button>
            {start !== null ? <button className="fs-btn fs-btn-sm fs-btn-ghost" title="Placer la tête de lecture sur la réplique" onClick={() => player.seek(start)}>Aller</button> : null}
          </>
        ) : <span className="fs-tc">à générer</span>}
        <button className="fs-btn fs-btn-sm" disabled={running || !ctx.view.env.voicestudio.running || !line.speaker || !line.text}
          onClick={() => ctx.act(() => generateVoices(p.id, [line.key]), clip ? "Nouvelle prise en cours…" : "Voix en cours de génération…")}>
          {clip ? <RefreshCw /> : <Sparkles />} {clip ? "Refaire" : "Générer"}
        </button>
      </div>
    </li>
  )
}

/* ------------------------------------------------------------------ */

export function VoicePanel({ ctx, timeline, player }: { ctx: Ctx; timeline: Timeline; player: TimelinePlayer }) {
  const p = ctx.view.project
  const run = ctx.view.voiceRun
  const vs = ctx.view.env.voicestudio
  const solo = useSolo()
  const lines = useMemo(() => voiceLines(p), [p])
  const speakers = useMemo(() => {
    const ids = (p.script?.characters ?? []).map((c) => c.id)
    const withLines = ids.filter((id) => lines.some((l) => l.speaker === id))
    const others = ids.filter((id) => !withLines.includes(id))
    const narrator = lines.some((l) => l.speaker === NARRATOR) || p.brief.narration ? [NARRATOR] : []
    return { main: [...withLines, ...narrator], others }
  }, [lines, p.brief.narration, p.script])
  const [showOthers, setShowOthers] = useState(false)
  const done = new Set((p.audioClips ?? []).map((c) => c.line?.key).filter(Boolean))
  const missing = lines.filter((l) => !done.has(l.key) && l.text && l.speaker)
  const ready = vs.running && !vs.problem
  if (!p.script) return null

  return (
    <section className="fs-panel overflow-hidden" id="voix">
      <div className="flex flex-wrap items-center gap-3 border-b border-[var(--fs-line)] px-5 py-3.5">
        <h2 className="fs-h2">Voix</h2>
        <span className="fs-tc">VoiceStudio · local et gratuit · posées automatiquement sur leur plan</span>
        <div className="ml-auto flex flex-wrap gap-1.5">
          <button className="fs-btn fs-btn-sm" disabled={!ready || run.running || missing.length === 0}
            onClick={() => ctx.act(() => generateVoices(p.id, missing.map((l) => l.key)), "Génération des voix lancée.")}>
            <Sparkles /> Générer les manquantes ({missing.length})
          </button>
          <button className="fs-btn fs-btn-sm fs-btn-primary" disabled={!ready || run.running || lines.length === 0}
            onClick={() => ctx.act(() => generateVoices(p.id), "Génération des voix lancée.")}>
            <Mic /> {done.size ? "Tout régénérer" : "Générer toutes les voix"} ({lines.length})
          </button>
        </div>
      </div>

      <div className="grid gap-4 px-5 py-4">
        <VoiceStudioStatus ctx={ctx} />

        {run.running ? (
          <Banner tone="info">
            <span className="flex items-center gap-2"><Spinner /> Voix {Math.min(run.done + 1, run.total)}/{run.total}{run.current ? ` — ${run.current}` : ""}. La première peut prendre quelques minutes (chargement du modèle).</span>
          </Banner>
        ) : run.finishedAt && run.errors.length ? (
          <Banner tone="warn"><b>Voix non générées :</b> {run.errors.slice(0, 3).join(" · ")}{run.errors.length > 3 ? ` (+${run.errors.length - 3})` : ""}</Banner>
        ) : null}

        {lines.length === 0 ? (
          <p className="text-[13px] fs-dim">Le scénario ne contient ni dialogue ni voix off. Tu peux quand même importer des voix enregistrées, une ambiance ou une musique sur la timeline (bouton + d’une piste, ou glisser-déposer).</p>
        ) : null}

        {speakers.main.length + speakers.others.length > 0 ? (
          <div className="grid gap-2">
            <h3 className="fs-h3">Distribution des voix</h3>
            <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
              {speakers.main.map((id) => (
                <CastCard key={id} ctx={ctx} speaker={id} lineCount={lines.filter((l) => l.speaker === id).length} solo={solo} />
              ))}
              {showOthers ? speakers.others.map((id) => <CastCard key={id} ctx={ctx} speaker={id} lineCount={0} solo={solo} />) : null}
            </div>
            {speakers.others.length && !showOthers ? (
              <button className="fs-btn fs-btn-sm fs-btn-ghost justify-self-start" onClick={() => setShowOthers(true)}>
                + {speakers.others.length} personnage{speakers.others.length > 1 ? "s" : ""} sans réplique
              </button>
            ) : null}
          </div>
        ) : null}
      </div>

      {lines.length > 0 ? (
        <>
          <div className="flex items-center justify-between border-t border-[var(--fs-line)] px-4 py-2.5">
            <h3 className="fs-h3">Répliques ({lines.length})</h3>
            <span className="fs-tc">{done.size} posée{done.size > 1 ? "s" : ""} sur la timeline</span>
          </div>
          <ul>
            {lines.map((l) => (
              <LineRow key={`${l.key}:${l.text}`} ctx={ctx} line={l} timeline={timeline} player={player} solo={solo} running={run.running} />
            ))}
          </ul>
        </>
      ) : null}

      <p className="border-t border-[var(--fs-line)] px-5 py-3 text-[11.5px] fs-faint">
        Une nouvelle prise garde la place, le volume et les fondus du clip. Pour une voix clonée, crée-la dans VoiceStudio (onglet Clone) puis choisis-la ici.
        Licence : VoiceStudio est sous AGPL-3.0 ; les voix du modèle OmniVoice par défaut sont réservées à un usage non commercial (CC BY-NC) — pour un film commercial, choisis dans VoiceStudio un moteur dont la licence le permet.
      </p>
    </section>
  )
}
