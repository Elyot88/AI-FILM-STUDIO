"use client"

import { Box, Boxes, ExternalLink, Film, Hammer, RefreshCw, Sparkles, Square, Zap } from "lucide-react"
import { useState } from "react"

import { buildPrevis, fastTrackBlender, openBlender, renderPrevis, setPrevisTool, stageFilm, stopPrevis } from "@/app/actions/film"
import { allShots, productionStarted } from "@/lib/film/schema"

import { StepToggle } from "./step-options"
import { Banner, Spinner, Thumb, dateFr, mediaSrc, ratioOf } from "./ui"
import { UnrealSetup } from "./unreal-setup"
import type { Ctx } from "./workspace"

export function Scenes3DSpace({ ctx }: { ctx: Ctx }) {
  const p = ctx.view.project
  const { env, previsRunning, previsStale } = ctx.view
  const script = p.script
  const [staging, setStaging] = useState(false)
  const [view, setView] = useState<"animatic" | "debut" | "fin">("animatic")
  const [engine, setEngine] = useState<"eevee" | "workbench">("eevee")
  const track = ctx.view.fastTrack
  const fast = track.running
  const tool = p.previsTool ?? "blender"
  const toolName = tool === "unreal" ? "Unreal" : "Blender"
  const toolOk = tool === "unreal" ? Boolean(env.unreal) : Boolean(env.blender)
  const picker = (
    <div className="fs-seg" title="Logiciel 3D de la prévisualisation">
      <button type="button" data-on={tool === "blender"} disabled={ctx.busy || previsRunning || fast || productionStarted(p)}
        onClick={() => tool !== "blender" && ctx.act(() => setPrevisTool(p.id, "blender"), "Logiciel 3D : Blender.")}>
        Blender{env.blender ? ` ${env.blender}` : ""}
      </button>
      <button type="button" data-on={tool === "unreal"} disabled={ctx.busy || previsRunning || fast || productionStarted(p)}
        title={env.unreal ? `Unreal Engine ${env.unreal} détecté` : "Unreal Engine 5 n’est pas installé : choisis-le pour l’installer depuis le studio"}
        onClick={() => tool !== "unreal" && ctx.act(() => setPrevisTool(p.id, "unreal"), "Logiciel 3D : Unreal Engine.")}>
        Unreal Engine{env.unreal ? ` ${env.unreal}` : ""}
      </button>
    </div>
  )

  /** Raccourci : scénario + mise en place par Claude si besoin, puis construction dans le logiciel 3D. */
  const runFast = () => ctx.act(() => fastTrackBlender(p.id, engine), `C’est parti : Claude écrit, puis ${toolName} construit les scènes.`)
  const fastStep =
    track.step === "ecriture" ? "Claude écrit le scénario (1 à 3 min)…"
    : track.step === "mise-en-place" ? "Claude place décors, personnages et caméras…"
    : `${toolName} démarre…`

  const fastPanel = (
    <section className="fs-panel fs-panel-pad flex flex-wrap items-center justify-between gap-4">
      <div className="max-w-2xl">
        <h2 className="fs-h2 flex items-center gap-2"><Zap className="size-4 text-[var(--fs-accent)]" /> Directement dans {toolName}</h2>
        <p className="mt-1.5 text-[13px] fs-dim">
          {fast
            ? `${fastStep} Ensuite ${toolName} construit et rend chaque plan : tu peux quitter cette page, ça continue.`
            : `Claude écrit le scénario et la mise en place 3D, puis ${toolName} construit et rend tous les plans, sans passer par la relecture ni la direction visuelle. Rien n’est payé chez un moteur d’images ; tu pourras relire et valider ensuite.`}
        </p>
        <div className="mt-2.5">{picker}</div>
      </div>
      <button className="fs-btn fs-btn-primary" disabled={fast || ctx.busy || !env.claude || !toolOk || previsRunning || productionStarted(p)} onClick={() => void runFast()}>
        {fast ? <Spinner /> : <Zap />} {fast ? "En cours…" : `Écrire et construire dans ${toolName}`}
      </button>
      {track.error ? <div className="w-full"><Banner tone="error">{track.error}</Banner></div> : null}
      {!env.claude ? <p className="w-full text-[12px] fs-faint">Il faut la clé ANTHROPIC_API_KEY dans .env.local.</p> : null}
      {!toolOk ? <p className="w-full text-[12px] fs-faint">{toolName} est introuvable sur ce PC.</p> : null}
    </section>
  )

  if (p.skips?.previs) {
    return (
      <div className="fs-grid gap-4">
        <StepToggle ctx={ctx} which="previs" />
        <p className="text-[13px] fs-dim">Rien à faire ici : passe directement à la production (espace 05) une fois le scénario validé.</p>
      </div>
    )
  }
  if (!script)
    return (
      <div className="fs-grid gap-4">
        {fastPanel}
        <StepToggle ctx={ctx} which="previs" />
        <p className="text-[13px] fs-dim">Ou fais écrire et relis d’abord le scénario dans l’espace 02.</p>
      </div>
    )

  const shots = allShots(script)
  const previs = p.previs
  const rendered = shots.filter((s) => previs?.shots[s.id]).length
  const locked = productionStarted(p)
  const sourceLabel = tool === "unreal" ? "Re-rendre depuis le projet Unreal" : "Re-rendre depuis le .blend"
  const hasBlend = Boolean(previs?.blendFile && (previs.status === "done" || Object.keys(previs.shots).length)) && (previs?.tool ?? "blender") === tool

  const stage = async () => {
    setStaging(true)
    await ctx.act(() => stageFilm(p.id), `Mise en place 3D écrite par Claude. Lance la construction dans ${toolName}.`)
    setStaging(false)
  }

  return (
    <div className="fs-grid gap-6">
      {fast ? <Banner tone="info"><span className="inline-flex items-center gap-2"><Spinner /> Raccourci {toolName} : {fastStep}</span></Banner> : null}
      {!fast && track.error ? <Banner tone="error">Raccourci {toolName} interrompu : {track.error}</Banner> : null}
      <StepToggle ctx={ctx} which="previs" />
      <section className="fs-panel fs-panel-pad fs-grid gap-4">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="max-w-3xl">
            <p className="fs-eyebrow">Claude → {toolName} → rendu IA</p>
            <h2 className="fs-h2 mt-1.5">Prévisualisation 3D, en local et gratuite</h2>
            <p className="fs-dim mt-1.5 text-[13.5px]">
              Claude a placé les décors, les lumières, les personnages et les caméras. {toolName} construit chaque plan en volumes simples, anime la caméra et rend une animatic. Règle ici le cadrage, la focale et le rythme sans rien dépenser : le moteur d’IA ne fera que le rendu final, à partir de ces images.
            </p>
          </div>
          <div className="grid justify-items-end gap-2">
            {picker}
            <span className="fs-chip" data-tone={toolOk ? "ok" : "wait"}>{toolOk ? `${toolName} ${tool === "unreal" ? env.unreal : env.blender}` : `${toolName} introuvable`}</span>
          </div>
        </div>

        {tool === "unreal" && !env.unreal ? <UnrealSetup version={env.unreal} setup={env.unrealSetup} reload={ctx.reload} /> : null}
        {tool === "unreal" && env.unreal ? (
          <Banner tone="info">
            Unreal construit un niveau et une séquence par plan puis les rend avec Movie Render Queue. L’éditeur Unreal s’ouvre pendant le rendu et se ferme tout seul à la fin : laisse-le travailler. Au premier lancement, Unreal compile ses shaders : compte 5 à 30 minutes.
          </Banner>
        ) : null}

        {tool === "blender" && !env.blender ? (
          <Banner tone="warn">
            Installe Blender (4.2 ou plus récent, <a className="underline" href="https://www.blender.org/download/" target="_blank" rel="noreferrer">blender.org</a>) dans son dossier par défaut, ou indique son chemin dans <span className="fs-mono">.env.local</span> : <span className="fs-mono">STUDIO_BLENDER_PATH=C:\Program Files\Blender Foundation\Blender 5.0\blender.exe</span>, puis relance le studio.
          </Banner>
        ) : null}

        {!script.staging ? (
          <Banner tone="info" action={
            <>
              <button className="fs-btn fs-btn-sm" disabled={staging || fast || ctx.busy || !env.claude || locked} onClick={stage}>
                {staging ? <Spinner /> : <Sparkles />} Générer la mise en place
              </button>
              <button className="fs-btn fs-btn-sm fs-btn-primary" disabled={staging || fast || ctx.busy || !env.claude || !toolOk || locked || previsRunning} onClick={() => void runFast()}>
                {fast ? <Spinner /> : <Zap />} Générer et construire
              </button>
            </>
          }>
            Ce scénario n’a pas encore de mise en place 3D. Claude va dimensionner les décors, placer accessoires, lumières, personnages et caméras pour chaque plan.
          </Banner>
        ) : (
          <div className="flex flex-wrap items-center gap-2">
            {tool === "blender" ? (
              <div className="fs-seg" title="Moteur de rendu Blender">
                <button type="button" data-on={engine === "eevee"} onClick={() => setEngine("eevee")}>Éclairé (EEVEE)</button>
                <button type="button" data-on={engine === "workbench"} onClick={() => setEngine("workbench")}>Brouillon rapide</button>
              </div>
            ) : null}
            <button className="fs-btn fs-btn-primary" disabled={!toolOk || previsRunning || ctx.busy || locked}
              onClick={() => {
                if (hasBlend && !window.confirm(`Reconstruire toutes les scènes depuis la mise en place de Claude ? Tes retouches faites dans ${toolName} seront remplacées. (Pour les garder : « ${sourceLabel} ».)`)) return
                void ctx.act(() => buildPrevis(p.id, engine), `${toolName} construit et rend les scènes…`)
              }}>
              <Hammer /> {hasBlend ? "Reconstruire et rendre" : `Construire et rendre dans ${toolName}`}
            </button>
            <button className="fs-btn" disabled={!toolOk || !hasBlend || ctx.busy || previsRunning} onClick={() => ctx.act(() => openBlender(p.id), `${toolName} s’ouvre sur ton PC avec les scènes du film.`)}>
              <ExternalLink /> Ouvrir dans {toolName}
            </button>
            <button className="fs-btn" disabled={!toolOk || !hasBlend || previsRunning || ctx.busy || locked}
              onClick={() => ctx.act(() => renderPrevis(p.id, undefined, engine), `Rendu depuis ${tool === "unreal" ? "le projet Unreal" : "le .blend"} (avec tes retouches)…`)}>
              <Film /> {sourceLabel}
            </button>
            <button className="fs-btn fs-btn-ghost" disabled={staging || ctx.busy || !env.claude || locked || previsRunning}
              onClick={() => { if (window.confirm("Demander à Claude une nouvelle mise en place 3D ? Il faudra reconstruire les scènes.")) void stage() }}>
              {staging ? <Spinner /> : <RefreshCw />} Refaire la mise en place (Claude)
            </button>
          </div>
        )}

        {previsRunning && previs?.progress ? (
          <div>
            <div className="fs-gauge"><span style={{ width: `${(previs.progress.done / Math.max(1, previs.progress.total)) * 100}%`, background: "var(--fs-accent)" }} /></div>
            <p className="fs-tc mt-1.5 flex flex-wrap items-center gap-2"><Spinner className="size-3" /> {previs.progress.label} · {previs.progress.done}/{previs.progress.total} plans · {previs.toolLabel ?? `Blender ${previs.blenderVersion ?? ""}`}
              {previs.tool === "unreal" ? (
                <button className="fs-btn fs-btn-sm fs-btn-ghost ml-2" disabled={ctx.busy} onClick={() => { if (window.confirm("Arrêter le rendu Unreal ? L’éditeur lancé par le studio sera fermé.")) void ctx.act(() => stopPrevis(p.id), "Rendu Unreal arrêté.") }}>
                  <Square /> Arrêter
                </button>
              ) : null}
            </p>
          </div>
        ) : null}
        {previs?.status === "failed" && previs.error ? <Banner tone="error">{previs.error}</Banner> : null}
        {previsStale && !previsRunning ? <Banner tone="warn">La mise en place a changé depuis le dernier rendu : reconstruis les scènes pour que Higgsfield parte des bonnes images.</Banner> : null}
        {locked ? <Banner tone="info">La production a commencé : les rendus 3D sont figés pour ce film.</Banner> : null}

        {tool === "unreal" ? (
          <p className="text-[12px] fs-faint">
            Retouches à la main : « Ouvrir dans Unreal », modifie caméras, objets ou lumières dans les niveaux <span className="fs-mono">L_…</span> et les séquences <span className="fs-mono">SEQ_…</span> (dossier AIFilmStudio/Plans), enregistre tout (Ctrl+Maj+S), ferme Unreal, puis « Re-rendre depuis le projet Unreal ».
            Le projet, le script et <span className="fs-mono">job.json</span> sont dans <span className="fs-mono">studio-media\{p.id}\unreal</span>.
          </p>
        ) : (
          <p className="text-[12px] fs-faint">
            Retouches à la main : « Ouvrir dans Blender », modifie caméras, objets ou lumières dans les scènes <span className="fs-mono">PLAN_…</span>, enregistre (Ctrl+S), puis « Re-rendre depuis le .blend ».
            Claude peut aussi retoucher la scène via le connecteur Blender : le script et <span className="fs-mono">job.json</span> sont dans <span className="fs-mono">studio-media\{p.id}\blender</span>.
          </p>
        )}
      </section>

      {script.staging ? (
        <section className="fs-grid gap-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="fs-h2">Plans <span className="fs-tc ml-2">{rendered}/{shots.length} rendus{previs?.finishedAt ? ` · ${dateFr(previs.finishedAt)}` : ""}{previs?.engine ? ` · ${previs.engine.replace("BLENDER_", "").toLowerCase()}` : ""}</span></h2>
            <div className="fs-seg">
              {(["animatic", "debut", "fin"] as const).map((v) => (
                <button key={v} type="button" data-on={view === v} onClick={() => setView(v)}>{v === "animatic" ? "Animatic" : v === "debut" ? "Image de début" : "Image de fin"}</button>
              ))}
            </div>
          </div>
          <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
            {shots.map((shot) => {
              const r = previs?.shots[shot.id]
              const b = script.staging!.shots.find((x) => x.shotId === shot.id)
              const cam = b?.camera
              const moves = cam && (cam.start.x !== cam.end.x || cam.start.y !== cam.end.y || cam.start.z !== cam.end.z || cam.start.tx !== cam.end.tx || cam.start.ty !== cam.end.ty || cam.start.focalMm !== cam.end.focalMm)
              const src = r ? mediaSrc(p.id, view === "animatic" ? r.animatic : view === "debut" ? r.first : r.last) : undefined
              return (
                <article key={shot.id} className="fs-panel overflow-hidden">
                  <Thumb src={src} poster={r ? mediaSrc(p.id, r.first) : undefined} video={view === "animatic"} controls={view === "animatic"} ratio={ratioOf(p.brief.format)}
                    letterbox={p.brief.format === "2.39:1"} tag={`PLAN ${shot.index} · ${shot.durationSec}s`} empty={previsRunning ? "Rendu en cours…" : "Pas encore rendu"} />
                  <div className="fs-grid gap-2 p-3.5">
                    <p className="text-[13px] fs-dim line-clamp-2">{shot.description}</p>
                    <div className="flex flex-wrap gap-1.5">
                      <span className="fs-chip" data-plain="true">{shot.framing}</span>
                      {cam ? <span className="fs-chip" data-plain="true">{Math.round(cam.start.focalMm)}{cam.end.focalMm !== cam.start.focalMm ? `→${Math.round(cam.end.focalMm)}` : ""} mm</span> : null}
                      <span className="fs-chip" data-plain="true">{moves ? shot.cameraMovement : "caméra fixe"}</span>
                    </div>
                    {b ? (
                      <p className="fs-tc">
                        cam ({cam!.start.x.toFixed(1)}, {cam!.start.y.toFixed(1)}, {cam!.start.z.toFixed(1)}){moves ? ` → (${cam!.end.x.toFixed(1)}, ${cam!.end.y.toFixed(1)}, ${cam!.end.z.toFixed(1)})` : ""}
                        {b.characters.length ? ` · ${b.characters.map((c) => script.characters.find((x) => x.id === c.characterId)?.name ?? c.characterId).join(", ")}` : ""}
                      </p>
                    ) : <p className="text-[12px] text-[#ffb3b5]">Pas de blocage pour ce plan.</p>}
                    {r ? (
                      <div className="flex items-center justify-between">
                        <span className="fs-tc">{r.frames} images · {dateFr(r.renderedAt)}</span>
                        <button className="fs-btn fs-btn-sm fs-btn-ghost" disabled={!toolOk || !hasBlend || previsRunning || ctx.busy || locked}
                          onClick={() => ctx.act(() => renderPrevis(p.id, [shot.id], engine), `Re-rendu du plan ${shot.index}…`)}>
                          <RefreshCw /> Re-rendre
                        </button>
                      </div>
                    ) : null}
                  </div>
                </article>
              )
            })}
          </div>
        </section>
      ) : null}

      {script.staging ? (
        <section className="fs-panel overflow-hidden">
          <div className="px-5 py-3.5"><h2 className="fs-h2 flex items-center gap-2"><Boxes className="size-4" /> Décors construits</h2></div>
          <table className="fs-table">
            <thead><tr><th>Décor</th><th>Dimensions</th><th>Type</th><th>Accessoires</th><th>Lumières</th></tr></thead>
            <tbody>
              {script.staging.sets.map((l) => (
                <tr key={l.setId}>
                  <td className="text-[13px]"><Box className="mr-1.5 inline size-3.5 align-[-2px] text-[var(--fs-faint)]" />{script.sets.find((s) => s.id === l.setId)?.name ?? l.setId}</td>
                  <td className="fs-num text-[12.5px]">{l.width} × {l.depth} × {l.height} m</td>
                  <td className="text-[12.5px] fs-dim">{l.interior ? "Intérieur" : "Extérieur"}</td>
                  <td className="text-[12.5px] fs-dim">{l.props.map((x) => x.name).join(", ") || "—"}</td>
                  <td className="fs-num text-[12.5px]">{l.lights.length}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      ) : null}
    </div>
  )
}
