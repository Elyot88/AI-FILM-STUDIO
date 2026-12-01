"use client"

import { Calculator, Check, Play, RotateCcw, Square } from "lucide-react"
import { useState } from "react"

import {
  computeEstimate,
  haltProduction,
  launchProduction,
  retryFailed,
  setBudgetSettings,
  setEngines,
  setRenderMode,
  setVideoModel,
  validateBudget,
} from "@/app/actions/film"
import { enginesOf, imageModelFor, modelLabel, needsEndframe, renderModeOf, videoModelChoices } from "@/lib/film/plan"
import { DEFAULT_VIDEO_MODEL, PROVIDERS, PROVIDER_INFO, type ProviderId } from "@/lib/film/providers/catalog"
import {
  productionStarted,
  QUALITIES,
  QUALITY_HINTS,
  QUALITY_LABELS,
  RENDER_MODES,
  RENDER_MODE_LABELS,
  SOUND_LABELS,
  SOUND_MODES,
  allShots,
  type AssetKind,
  type FilmProject,
  type Job,
  type PlanLine,
  type Quality,
  type SoundMode,
} from "@/lib/film/schema"

import { looksLikeNoCredits } from "@/lib/film/credits"

import { EtaPanel } from "./eta"
import { ImageImport } from "./image-import"
import { LocalFallbackToggle, LocalSwitchPanel } from "./local-switch"
import { Banner, Field, JobChip, Seg, Spinner, Thumb, dateFr, eur, jobSrc, ratioOf, usd } from "./ui"
import { WangpSetup } from "./wangp-setup"
import type { Ctx } from "./workspace"

type VideoModel = { id: string; label: string }

const KIND_LABEL: Record<AssetKind, string> = {
  character: "Références personnages",
  set: "Références décors",
  keyframe: "Images de début (d'après Blender)",
  endframe: "Images de fin (d'après Blender)",
  video: "Vidéos finales",
}

function kindLabel(kind: AssetKind, noPrevis: boolean): string {
  if (noPrevis && kind === "keyframe") return "Images de début"
  if (noPrevis && kind === "endframe") return "Images de fin"
  return KIND_LABEL[kind]
}

export function ProductionSpace({ ctx }: { ctx: Ctx }) {
  const p = ctx.view.project
  const scenarioOk = p.validations.some((v) => v.kind === "scenario")
  const noCredits = p.pauseCode === "credits" || (p.status === "pause" && looksLikeNoCredits(undefined, p.pauseReason ?? ""))
  if (!p.script || !scenarioOk) {
    return (
      <Banner tone="info">
        La production s’ouvre après la <b>validation 1 du scénario</b> (espace 02). Aucune estimation ni dépense avant.
      </Banner>
    )
  }
  return (
    <div className="fs-grid gap-6">
      {noCredits ? <LocalSwitchPanel key={`${p.updatedAt}-credits`} ctx={ctx} /> : null}
      <BudgetPanel key={`${p.brief.quality}-${p.brief.soundMode}-${p.brief.budgetMaxUsd}`} ctx={ctx} />
      <ProductionPanel ctx={ctx} />
      {!noCredits ? <LocalSwitchPanel key={`${p.engines?.images}-${p.engines?.video}`} ctx={ctx} /> : null}
    </div>
  )
}

function BudgetPanel({ ctx }: { ctx: Ctx }) {
  const p = ctx.view.project
  const budgetOk = p.validations.some((v) => v.kind === "budget")
  const started = productionStarted(p)
  const [quality, setQuality] = useState<Quality>(p.brief.quality)
  const [sound, setSound] = useState<SoundMode>(p.brief.soundMode)
  const [max, setMax] = useState(p.brief.budgetMaxUsd)
  const [accept, setAccept] = useState(false)
  const [note, setNote] = useState("")
  const [estimating, setEstimating] = useState(false)

  const mode = renderModeOf(p)
  const engines = enginesOf(p)
  const models: VideoModel[] = videoModelChoices(engines.video, mode)

  const settingsChanged = quality !== p.brief.quality || sound !== p.brief.soundMode || max !== p.brief.budgetMaxUsd
  const est = p.estimate
  const over = est ? est.totalUsd > p.brief.budgetMaxUsd : false
  const shots = allShots(p.script!)
  const groups: AssetKind[] = ["character", "set", "keyframe", "endframe", "video"]

  return (
    <section className="fs-panel fs-panel-pad fs-grid gap-5" style={{ borderColor: budgetOk ? "rgba(76,195,138,.3)" : "rgba(217,164,65,.35)" }}>
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="max-w-2xl">
          <p className="fs-eyebrow">Validation obligatoire 2</p>
          <h2 className="fs-h2 mt-1.5">{budgetOk ? "Budget validé" : "Prévisualisation des coûts"}</h2>
          <p className="fs-dim mt-1.5 text-[13.5px]">
            Chaque génération prévue est chiffrée sans rien lancer : devis exact de l’API Higgsfield (<span className="fs-mono">/estimate</span>), 0 $ pour WanGP en local, prix indicatif pour Magnific. Aucune dépense sans ta validation explicite, et la production s’arrête d’elle-même avant de dépasser le plafond.
          </p>
        </div>
        {budgetOk ? (
          <span className="fs-chip" data-tone="ok">{dateFr([...p.validations].reverse().find((v) => v.kind === "budget")!.at)}</span>
        ) : null}
      </div>

      <div className="grid gap-4 lg:grid-cols-[1.3fr_1fr_0.6fr_auto] lg:items-end">
        <div>
          <span className="fs-label">Qualité de production</span>
          <Seg value={quality} onChange={setQuality} disabled={started} options={QUALITIES.map((q) => ({ value: q, label: QUALITY_LABELS[q] }))} />
          <p className="mt-1.5 text-[12px] fs-faint">{QUALITY_HINTS[quality]} · images : {modelLabel(imageModelFor(p, "keyframe"))} · vidéo par défaut : {modelLabel(DEFAULT_VIDEO_MODEL[engines.video][mode][quality])}</p>
        </div>
        <Field label="Son">
          <select className="fs-select" value={sound} disabled={started} onChange={(e) => setSound(e.target.value as SoundMode)}>
            {SOUND_MODES.map((m) => <option key={m} value={m}>{SOUND_LABELS[m]}</option>)}
          </select>
        </Field>
        <Field label="Budget max ($)">
          <input className="fs-input fs-num" type="number" min={1} max={1000} value={max} onChange={(e) => setMax(Number(e.target.value))} />
        </Field>
        <button className="fs-btn" disabled={!settingsChanged || ctx.busy}
          onClick={() => ctx.act(() => setBudgetSettings(p.id, { budgetMaxUsd: max, quality, soundMode: sound }), "Paramètres enregistrés.")}>
          Appliquer
        </button>
      </div>

      <EnginePanel ctx={ctx} disabled={started || ctx.busy} />

      {p.skips?.previs ? (
        <div>
          <span className="fs-label">Rendu final</span>
          <p className="text-[12.5px] fs-dim">Scènes 3D passées : les images de début (et de fin si le modèle l’accepte) sont générées d’après le découpage, puis le modèle vidéo anime entre elles. {RENDER_MODE_LABELS.images}.</p>
        </div>
      ) : (
      <div>
        <span className="fs-label">Rendu final à partir de Blender</span>
        <Seg value={mode} disabled={started || ctx.busy} onChange={(m) => ctx.act(() => setRenderMode(p.id, m), "Mode de rendu changé : recalcule l’estimation.")}
          options={RENDER_MODES.filter((m) => m === "images" || PROVIDER_INFO[engines.video].supportsRestyle).map((m) => ({ value: m, label: m === "restyle" ? "Re-rendu de l’animatic" : "Images début / fin" }))} />
        <p className="mt-1.5 text-[12px] fs-faint">
          {mode === "restyle"
            ? `${modelLabel(DEFAULT_VIDEO_MODEL[engines.video].restyle[quality])} re-rend l’animatic Blender : caméra, timing et blocage conservés au plus près.`
            : "Les images Blender de début (et de fin si le modèle l’accepte) sont peintes en photoréaliste, puis le modèle vidéo anime entre elles."}
          {" "}{RENDER_MODE_LABELS[mode]}.
          {!PROVIDER_INFO[engines.video].supportsRestyle ? ` ${PROVIDER_INFO[engines.video].label} ne propose pas le re-rendu d’une vidéo.` : ""}
        </p>
      </div>
      )}

      <div className="flex flex-wrap items-center gap-3">
        <button className="fs-btn fs-btn-primary" disabled={ctx.busy || estimating || settingsChanged || started}
          onClick={async () => { setEstimating(true); await ctx.act(() => computeEstimate(p.id), "Estimation calculée."); setEstimating(false) }}>
          {estimating ? <Spinner /> : <Calculator />} {est ? "Recalculer l'estimation" : "Calculer l'estimation"}
        </button>
        {!ctx.view.env.higgsfieldKey ? <span className="text-[12.5px] text-[var(--fs-accent)]">Sans clé Higgsfield, seule une estimation indicative (table de prix) est possible.</span> : null}
        {est ? <span className="fs-tc">calculée le {dateFr(est.computedAt)}</span> : null}
      </div>

      {est ? (
        <>
          <div className="overflow-x-auto rounded-[9px] border border-[var(--fs-line)]">
            <table className="fs-table">
              <thead>
                <tr><th>Élément</th><th>Modèle</th><th className="text-right">Durée</th><th className="text-right">Coût</th><th>Source</th></tr>
              </thead>
              <tbody>
                {groups.map((g) => {
                  const lines = est.lines.filter((l) => l.kind === g)
                  if (!lines.length) return null
                  const sum = lines.reduce((s, l) => s + (l.usd ?? 0), 0)
                  return [
                    <tr key={`${g}-h`}>
                      <td colSpan={3} className="bg-[var(--fs-panel-2)] fs-h3 text-[12.5px]">{kindLabel(g, Boolean(p.skips?.previs))} <span className="fs-tc ml-1">× {lines.length}</span></td>
                      <td className="bg-[var(--fs-panel-2)] text-right fs-num">{usd(sum)}</td>
                      <td className="bg-[var(--fs-panel-2)]" />
                    </tr>,
                    ...lines.map((l) => (
                      <EstimateRow key={l.key} line={l} models={models} disabled={started || ctx.busy}
                        shotIndex={shots.find((s) => s.id === l.targetId)?.index}
                        onModel={(m) => ctx.act(() => setVideoModel(p.id, l.targetId, m), "Modèle changé : recalcule l'estimation.")} />
                    )),
                  ]
                })}
              </tbody>
            </table>
          </div>

          <div className="grid gap-4 md:grid-cols-4">
            <Total label="Générations" value={String(est.lines.length)} />
            <Total label="Sous-total" value={usd(est.subtotalUsd)} />
            <Total label={`Marge reprises (${Math.round(est.retakeMargin * 100)} %)`} value={usd(est.totalUsd - est.subtotalUsd)} />
            <Total label="Total estimé" value={usd(est.totalUsd)} hint={eur(est.totalUsd, est.eurPerUsd)} strong tone={over ? "rec" : "ok"} />
          </div>
          <Gauge parts={[{ value: est.totalUsd, color: over ? "var(--fs-rec)" : "var(--fs-accent)" }]} max={Math.max(p.brief.budgetMaxUsd, est.totalUsd)} caption={`${usd(est.totalUsd)} estimés sur un plafond de ${usd(p.brief.budgetMaxUsd, 0)}`} />
          {ctx.view.eta && !productionStarted(p) ? <EtaPanel ctx={ctx} eta={ctx.view.eta} planned /> : null}

          {over ? <Banner tone="error">L’estimation dépasse le budget maximum. Passe en qualité Économique, choisis des modèles moins chers par plan ou relève le plafond.</Banner> : null}
          {!est.allFromApi ? (
            <Banner tone="warn">
              Certaines lignes sont indicatives ({est.lines.find((l) => l.source !== "api" && l.source !== "gratuit")?.note ?? "API injoignable"}). Higgsfield revérifie le coût exact avant chaque soumission ; Magnific n’offre pas de devis : ses coûts restent indicatifs, surveille ton solde de crédits.
            </Banner>
          ) : null}

          {!started ? (
            <div className="flex flex-col gap-3 md:flex-row md:items-end">
              <div className="flex-1">
                <Field label="Note (optionnelle)"><input className="fs-input" value={note} onChange={(e) => setNote(e.target.value)} placeholder="ex. OK pour le test du workflow" /></Field>
              </div>
              {!est.allFromApi ? (
                <label className="flex items-center gap-2 pb-2.5 text-[13px] fs-dim">
                  <input type="checkbox" checked={accept} onChange={(e) => setAccept(e.target.checked)} /> J’accepte une estimation non vérifiée
                </label>
              ) : null}
              <button className="fs-btn fs-btn-primary fs-btn-lg" disabled={ctx.busy || over || settingsChanged || (!est.allFromApi && !accept)}
                onClick={() => ctx.act(() => validateBudget(p.id, accept, note), "Validation 2 enregistrée : budget validé.")}>
                <Check /> {budgetOk ? "Valider à nouveau" : "Valider le budget"}
              </button>
            </div>
          ) : null}
        </>
      ) : null}
    </section>
  )
}

function EstimateRow({ line, models, disabled, onModel, shotIndex }: {
  line: PlanLine
  models: VideoModel[]
  disabled: boolean
  onModel: (id: string) => void
  shotIndex?: number
}) {
  return (
    <tr>
      <td className="text-[13px]">{line.label}{shotIndex && line.kind === "video" ? "" : ""}{line.provider ? <span className="fs-tc ml-2">{PROVIDER_INFO[line.provider].label}</span> : null}</td>
      <td>
        {line.kind === "video" && models.length ? (
          <select className="fs-select min-w-[190px] py-1.5 text-[12.5px]" value={line.model} disabled={disabled} onChange={(e) => onModel(e.target.value)} aria-label="Modèle vidéo">
            {models.map((m) => <option key={m.id} value={m.id}>{m.label}</option>)}
          </select>
        ) : (
          <span className="fs-mono text-[12px] fs-dim">{line.model}</span>
        )}
      </td>
      <td className="text-right fs-num text-[12.5px]">{line.seconds ? `${line.seconds} s` : "—"}</td>
      <td className="text-right fs-num">{usd(line.usd, 3)}</td>
      <td>
        <span className="fs-chip" data-tone={line.source === "api" || line.source === "gratuit" ? "ok" : line.source === "table" ? "wait" : "rec"}>
          {line.source === "api" ? "API" : line.source === "gratuit" ? "Gratuit" : line.source === "table" ? "Table" : "Inconnu"}
        </span>
      </td>
    </tr>
  )
}

function Total({ label, value, hint, strong, tone }: { label: string; value: string; hint?: string; strong?: boolean; tone?: "ok" | "rec" }) {
  return (
    <div className="fs-sub px-4 py-3">
      <p className="fs-tc uppercase">{label}</p>
      <p className={`fs-num mt-1 ${strong ? "text-[22px] font-medium" : "text-[17px]"}`} style={tone === "rec" ? { color: "#ff8a8d" } : undefined}>{value}</p>
      {hint ? <p className="fs-num text-[12px] fs-dim">{hint}</p> : null}
    </div>
  )
}

function Gauge({ parts, max, caption }: { parts: Array<{ value: number; color: string; label?: string }>; max: number; caption: string }) {
  return (
    <div>
      <div className="fs-gauge" role="img" aria-label={caption}>
        {parts.map((part, i) => (
          <span key={i} style={{ width: `${Math.min(100, (part.value / Math.max(max, 0.0001)) * 100)}%`, background: part.color }} />
        ))}
      </div>
      <p className="fs-tc mt-1.5">{caption}</p>
    </div>
  )
}

function latestFor(p: FilmProject, key: string): Job | undefined {
  const jobs = p.jobs.filter((j) => j.key === key && j.variant === 0 && !j.dismissed)
  return jobs[jobs.length - 1]
}

function ProductionPanel({ ctx }: { ctx: Ctx }) {
  const p = ctx.view.project
  const { env, running } = ctx.view
  const budgetOk = p.validations.some((v) => v.kind === "budget")
  const script = p.script!
  const shots = allShots(script)
  const spent = p.spend.reduce((s, e) => s + e.usd, 0)
  const reserved = p.jobs.filter((j) => ["submitting", "queued", "in_progress"].includes(j.status)).reduce((s, j) => s + j.estimatedUsd, 0)
  const items: Array<{ kind: AssetKind; id: string; label: string }> = [
    ...script.characters.map((c) => ({ kind: "character" as const, id: c.id, label: c.name })),
    ...script.sets.map((s) => ({ kind: "set" as const, id: s.id, label: s.name })),
    ...shots.map((s) => ({ kind: "keyframe" as const, id: s.id, label: `Plan ${s.index}` })),
    ...shots.filter((s) => needsEndframe(p, s.id)).map((s) => ({ kind: "endframe" as const, id: s.id, label: `Plan ${s.index}` })),
    ...shots.map((s) => ({ kind: "video" as const, id: s.id, label: `Plan ${s.index}` })),
  ]
  const doneCount = items.filter((i) => latestFor(p, `${i.kind}:${i.id}`)?.status === "completed").length
  const failed = p.jobs.filter((j) => (j.status === "failed" || j.status === "nsfw") && !j.dismissed)
  const engines = enginesOf(p)
  const needsPaid = [engines.images, engines.video].some((id) => !PROVIDER_INFO[id].local)
  const needsHiggsfield = [engines.images, engines.video].includes("higgsfield")
  const keysOk = (!needsHiggsfield || env.higgsfieldKey) && (![engines.images, engines.video].includes("magnific") || !env.magnific) && (![engines.images, engines.video].includes("wangp") || !env.wangp.problem)
  const canLaunch = budgetOk && (!needsPaid || env.paidEnabled) && keysOk && !running

  return (
    <section className="fs-panel fs-panel-pad fs-grid gap-5">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <p className="fs-eyebrow">Production</p>
          <h2 className="fs-h2 mt-1.5">Tournage automatique</h2>
          <p className="fs-dim mt-1.5 max-w-2xl text-[13.5px]">
            Ordre : {p.skips?.references ? "" : "références personnages et décors → "}{p.skips?.previs ? "images de début d’après le découpage → vidéos finales." : "images photoréalistes peintes d’après les rendus Blender → vidéos finales guidées par Blender."} Images : {PROVIDER_INFO[engines.images].label} · vidéo : {PROVIDER_INFO[engines.video].label}. Tous les résultats sont rapatriés dans <span className="fs-mono">studio-media</span>.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {running ? (
            <button className="fs-btn fs-btn-rec" disabled={ctx.busy} onClick={() => ctx.act(() => haltProduction(p.id), "Production arrêtée.")}>
              <Square /> Arrêter
            </button>
          ) : failed.length ? (
            <button className="fs-btn fs-btn-primary" disabled={ctx.busy || !budgetOk || (needsPaid && !env.paidEnabled) || !keysOk}
              onClick={() => ctx.act(() => retryFailed(p.id), "Nouvelle tentative lancée pour les plans en échec.")}>
              <RotateCcw /> Relancer les échecs et reprendre
            </button>
          ) : (
            <button className="fs-btn fs-btn-primary fs-btn-lg" disabled={ctx.busy || !canLaunch || doneCount === items.length}
              onClick={() => ctx.act(() => launchProduction(p.id), "Production lancée.")}>
              <Play /> {productionStarted(p) ? "Reprendre la production" : "Lancer la production"}
            </button>
          )}
        </div>
      </div>

      {!budgetOk ? <Banner tone="info">Valide d’abord le budget ci-dessus (validation 2).</Banner> : null}
      {budgetOk && needsPaid && !env.paidEnabled ? (
        <Banner tone="warn">
          Mode sans dépense actif : passe <span className="fs-mono">STUDIO_PAID_GENERATION_ENABLED=true</span> dans <span className="fs-mono">.env.local</span> et redémarre le studio pour autoriser les générations payantes.
        </Banner>
      ) : null}
      {budgetOk && needsHiggsfield && !env.higgsfieldKey ? <Banner tone="warn">Connecte la clé Higgsfield dans Paramètres.</Banner> : null}
      {budgetOk && [engines.images, engines.video].includes("magnific") && env.magnific ? <Banner tone="warn">Magnific : {env.magnific}</Banner> : null}
      {budgetOk && [engines.images, engines.video].includes("wangp") && env.wangp.problem ? <Banner tone="warn">WanGP : {env.wangp.problem}</Banner> : null}
      {p.status === "pause" && p.pauseReason ? <Banner tone={failed.length ? "error" : "warn"}>{p.pauseReason}</Banner> : null}
      {p.status === "montage" ? <Banner tone="ok">Tous les plans sont générés. Passe au Final Cut pour choisir les variantes et exporter.</Banner> : null}

      <div className="grid gap-4 md:grid-cols-4">
        <Total label="Avancement" value={`${doneCount} / ${items.length}`} />
        <Total label="Dépensé" value={usd(spent)} hint={eur(spent, p.estimate?.eurPerUsd ?? 0.92)} />
        <Total label="En cours (réservé)" value={usd(reserved)} />
        <Total label="Restant sur le plafond" value={usd(Math.max(0, p.brief.budgetMaxUsd - spent - reserved))} />
      </div>
      {ctx.view.eta && productionStarted(p) ? <EtaPanel ctx={ctx} eta={ctx.view.eta} /> : null}
      <Gauge
        parts={[{ value: spent, color: "var(--fs-ok)" }, { value: reserved, color: "var(--fs-accent)" }]}
        max={p.brief.budgetMaxUsd}
        caption={`vert : dépensé · ambre : en cours · plafond ${usd(p.brief.budgetMaxUsd, 0)}`}
      />

      {(["character", "set", "keyframe", "endframe", "video"] as AssetKind[]).filter((k) => items.some((i) => i.kind === k)).map((kind) => (
        <div key={kind} className="fs-grid gap-2.5">
          <h3 className="fs-h3">{kindLabel(kind, Boolean(p.skips?.previs))}</h3>
          <div className={`grid gap-3 ${kind === "character" ? "grid-cols-3 sm:grid-cols-4 lg:grid-cols-6 2xl:grid-cols-8" : "grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 2xl:grid-cols-6"}`}>
            {items.filter((i) => i.kind === kind).map((item) => {
              const job = latestFor(p, `${kind}:${item.id}`)
              const isFailed = job && (job.status === "failed" || job.status === "nsfw")
              return (
                <div key={`${kind}:${item.id}`} className="fs-grid content-start gap-1.5">
                  <Thumb src={jobSrc(p, job)} video={kind === "video"} ratio={kind === "character" ? "3 / 4" : ratioOf(p.brief.format)} tag={item.label} empty={job ? "" : "—"} />
                  <div className="flex items-center justify-between gap-2">
                    <JobChip job={job} />
                    {job?.status === "in_progress" && job.progress !== undefined ? (
                      <span className="fs-tc">{Math.round(job.progress * 100)} %</span>
                    ) : job ? <span className="fs-tc">{usd(job.estimatedUsd, 3)}</span> : null}
                  </div>
                  {isFailed ? (
                    <div className="fs-grid gap-1.5">
                      <p className="text-[11.5px] leading-snug text-[#ffb3b5]">{job.error}</p>
                      <button className="fs-btn fs-btn-sm" disabled={ctx.busy || running || (needsPaid && !env.paidEnabled)}
                        onClick={() => ctx.act(() => retryFailed(p.id, job.key), `Nouvelle tentative : ${item.label}.`)}>
                        <RotateCcw /> Relancer
                      </button>
                    </div>
                  ) : job?.error ? <p className="text-[11.5px] text-[#f1d49b]">{job.error}</p> : null}
                  {kind !== "video" ? <ImageImport ctx={ctx} itemKey={`${kind}:${item.id}`} label={`${kindLabel(kind, Boolean(p.skips?.previs)).toLowerCase()} · ${item.label}`} compact /> : null}
                </div>
              )
            })}
          </div>
        </div>
      ))}
    </section>
  )
}

function EnginePanel({ ctx, disabled }: { ctx: Ctx; disabled: boolean }) {
  const p = ctx.view.project
  const { env } = ctx.view
  const engines = enginesOf(p)
  const problem = (id: ProviderId): string | null =>
    id === "higgsfield" ? (env.higgsfieldKey ? null : "clé non connectée (Paramètres)") : id === "magnific" ? env.magnific : env.wangp.problem
  const change = (next: { images?: ProviderId; video?: ProviderId; imageModel?: string }) =>
    ctx.act(
      () => setEngines(p.id, { images: next.images ?? engines.images, video: next.video ?? engines.video, imageModel: next.imageModel ?? (next.images ? undefined : engines.imageModel) }),
      "Moteurs mis à jour : recalcule l’estimation."
    )
  const row = (stage: "images" | "video", label: string) => {
    const current = engines[stage]
    return (
      <div className="fs-sub fs-grid gap-2 px-4 py-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="fs-h3">{label}</span>
          <span className="fs-chip" data-tone={problem(current) ? "wait" : "ok"}>{problem(current) ? "À configurer" : PROVIDER_INFO[current].local ? "Local · gratuit" : "Prêt"}</span>
        </div>
        <div className="fs-seg">
          {PROVIDERS.map((id) => (
            <button key={id} type="button" data-on={current === id} disabled={disabled} onClick={() => change({ [stage]: id })}>
              {PROVIDER_INFO[id].label}
            </button>
          ))}
        </div>
        {stage === "images" && current !== "higgsfield" ? (
          <select className="fs-select py-1.5 text-[12.5px]" disabled={disabled} value={engines.imageModel ?? ""} onChange={(e) => change({ imageModel: e.target.value })} aria-label="Modèle d’image">
            <option value="">Modèle par défaut</option>
            {PROVIDER_INFO[current].imageModels.map((m) => {
              const state = current === "wangp" ? env.wangp.models.images.find((x) => x.id === m.id)?.installed : undefined
              return <option key={m.id} value={m.id}>{m.label}{state ? " · déjà téléchargé" : state === false ? " · à télécharger" : ""}</option>
            })}
          </select>
        ) : null}
        <p className="text-[12px] fs-faint">{PROVIDER_INFO[current].description}{problem(current) ? ` — ${problem(current)}` : ""}</p>
      </div>
    )
  }
  return (
    <div className="fs-grid gap-2">
      <span className="fs-label">Moteurs de génération</span>
      <div className="grid gap-3 lg:grid-cols-2">
        {row("images", "Images (références, débuts et fins)")}
        {row("video", "Vidéo")}
      </div>
      <LocalFallbackToggle key={String(Boolean(p.localFallback))} ctx={ctx} />
      {engines.images === "wangp" || engines.video === "wangp" ? (
        <>
          <WangpSetup env={env.wangp} reload={ctx.reload} only={[...(engines.images === "wangp" ? ["images" as const] : []), ...(engines.video === "wangp" ? ["video" as const] : [])]} />
          <p className="text-[12px] fs-faint">La génération locale utilise WanGP, de DeepBeepMeep. Une génération vidéo peut prendre plusieurs minutes par plan.</p>
        </>
      ) : null}
      {engines.images !== "higgsfield" && engines.video === "magnific" && engines.images === "wangp" ? (
        <Banner tone="warn">Magnific vidéo a besoin d’images publiques : avec des images générées en local (WanGP), choisis Magnific ou Higgsfield pour les images.</Banner>
      ) : null}
    </div>
  )
}
