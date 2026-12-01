"use client"

import { Link2 } from "lucide-react"
import { useState } from "react"

import { allShots } from "@/lib/film/schema"

import { ImageImport } from "./image-import"
import { patchBible, patchCharacter, patchSet, patchShot } from "./script-edit"
import { StepToggle } from "./step-options"
import { Field, JobChip, Thumb, jobSrc, ratioOf } from "./ui"
import type { Ctx } from "./workspace"

const HEX = /^#[0-9a-fA-F]{6}$/

export function DirectionSpace({ ctx }: { ctx: Ctx }) {
  const p = ctx.view.project
  const draft = ctx.draft
  const editable = !ctx.locked
  const [openShot, setOpenShot] = useState<string | null>(null)

  if (!draft) {
    return (
      <div className="fs-grid gap-4">
        <StepToggle ctx={ctx} which="references" />
        <p className="fs-dim">La direction visuelle apparaît une fois le scénario écrit (espace 02).</p>
      </div>
    )
  }
  const bible = draft.visualBible
  const latestJob = (key: string) => {
    const jobs = p.jobs.filter((j) => j.key === key && !j.dismissed)
    return jobs[jobs.length - 1]
  }
  const shots = allShots(draft)

  return (
    <div className="fs-grid gap-6">
      <StepToggle ctx={ctx} which="references" />
      <section className="fs-panel fs-panel-pad fs-grid gap-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="fs-h2">Bible visuelle</h2>
          <p className="flex items-center gap-1.5 text-[12.5px] fs-faint"><Link2 className="size-3.5" /> Le suffixe de style est ajouté à chaque prompt pour la cohérence.</p>
        </div>
        <div>
          <span className="fs-label">Palette colorimétrique</span>
          <div className="flex flex-wrap gap-3">
            {bible.palette.map((color, i) => (
              <div key={i} className="flex flex-col items-center gap-1.5">
                <div className="fs-swatch" style={{ background: HEX.test(color) ? color : "#222" }} />
                <input className="fs-input fs-mono w-[88px] px-2 py-1 text-center text-[11.5px]" value={color} disabled={!editable}
                  onChange={(e) => {
                    const palette = [...bible.palette]
                    palette[i] = e.target.value
                    ctx.setDraft(patchBible(draft, { palette }))
                  }} aria-label={`Couleur ${i + 1}`} />
              </div>
            ))}
          </div>
        </div>
        <div className="grid gap-4 md:grid-cols-2">
          <Field label="Lumière"><textarea className="fs-textarea" rows={2} value={bible.lighting} disabled={!editable} onChange={(e) => ctx.setDraft(patchBible(draft, { lighting: e.target.value }))} /></Field>
          <Field label="Objectifs"><textarea className="fs-textarea" rows={2} value={bible.lenses} disabled={!editable} onChange={(e) => ctx.setDraft(patchBible(draft, { lenses: e.target.value }))} /></Field>
          <Field label="Langage caméra"><textarea className="fs-textarea" rows={2} value={bible.cameraLanguage} disabled={!editable} onChange={(e) => ctx.setDraft(patchBible(draft, { cameraLanguage: e.target.value }))} /></Field>
          <Field label="Texture et grain"><textarea className="fs-textarea" rows={2} value={bible.texture} disabled={!editable} onChange={(e) => ctx.setDraft(patchBible(draft, { texture: e.target.value }))} /></Field>
        </div>
        <Field label="Suffixe de style (anglais)">
          <textarea className="fs-textarea fs-mono text-[12.5px]" rows={2} value={bible.stylePrompt} disabled={!editable} onChange={(e) => ctx.setDraft(patchBible(draft, { stylePrompt: e.target.value }))} />
        </Field>
      </section>

      <section className="fs-grid gap-3">
        <h2 className="fs-h2">Personnages <span className="fs-tc ml-2">fiches permanentes · images de référence réutilisées dans chaque plan</span></h2>
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {draft.characters.map((c) => {
            const job = latestJob(`character:${c.id}`)
            return (
              <article key={c.id} className="fs-panel overflow-hidden">
                <div className="grid grid-cols-[120px_1fr]">
                  <Thumb src={jobSrc(p, job)} ratio="3 / 4" empty="Référence" />
                  <div className="fs-grid content-start gap-2 p-3.5">
                    <div className="flex items-center justify-between gap-2">
                      <input className="fs-input fs-h3 px-2 py-1" value={c.name} disabled={!editable} onChange={(e) => ctx.setDraft(patchCharacter(draft, c.id, { name: e.target.value }))} aria-label="Nom" />
                      <JobChip job={job} />
                    </div>
                    <p className="fs-tc">{c.id} · {c.role}</p>
                    <ImageImport ctx={ctx} itemKey={`character:${c.id}`} label={c.name} compact />
                    <Field label="Tenue (fixe)"><input className="fs-input text-[13px]" value={c.wardrobe} disabled={!editable} onChange={(e) => ctx.setDraft(patchCharacter(draft, c.id, { wardrobe: e.target.value }))} /></Field>
                  </div>
                </div>
                <div className="fs-grid gap-2 border-t border-[var(--fs-line)] p-3.5">
                  <Field label="Description"><textarea className="fs-textarea text-[13px]" rows={2} value={c.description} disabled={!editable} onChange={(e) => ctx.setDraft(patchCharacter(draft, c.id, { description: e.target.value }))} /></Field>
                  <Field label="Prompt de référence"><textarea className="fs-textarea fs-mono text-[12px]" rows={3} value={c.referencePrompt} disabled={!editable} onChange={(e) => ctx.setDraft(patchCharacter(draft, c.id, { referencePrompt: e.target.value }))} /></Field>
                </div>
              </article>
            )
          })}
        </div>
      </section>

      <section className="fs-grid gap-3">
        <h2 className="fs-h2">Décors</h2>
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {draft.sets.map((s) => {
            const job = latestJob(`set:${s.id}`)
            return (
              <article key={s.id} className="fs-panel overflow-hidden">
                <Thumb src={jobSrc(p, job)} ratio={ratioOf(p.brief.format)} tag={`${s.id} · ${s.timeOfDay}`} empty="Référence décor" />
                <div className="fs-grid gap-2 p-3.5">
                  <div className="flex items-center justify-between gap-2">
                    <input className="fs-input fs-h3 px-2 py-1" value={s.name} disabled={!editable} onChange={(e) => ctx.setDraft(patchSet(draft, s.id, { name: e.target.value }))} aria-label="Nom du décor" />
                    <JobChip job={job} />
                  </div>
                  <ImageImport ctx={ctx} itemKey={`set:${s.id}`} label={s.name} compact />
                  <Field label="Description"><textarea className="fs-textarea text-[13px]" rows={2} value={s.description} disabled={!editable} onChange={(e) => ctx.setDraft(patchSet(draft, s.id, { description: e.target.value }))} /></Field>
                  <Field label="Prompt de référence"><textarea className="fs-textarea fs-mono text-[12px]" rows={3} value={s.referencePrompt} disabled={!editable} onChange={(e) => ctx.setDraft(patchSet(draft, s.id, { referencePrompt: e.target.value }))} /></Field>
                </div>
              </article>
            )
          })}
        </div>
      </section>

      <section className="fs-panel overflow-hidden">
        <div className="px-5 py-3.5"><h2 className="fs-h2">Cadrages, caméra et prompts</h2></div>
        <div className="overflow-x-auto">
          <table className="fs-table">
            <thead>
              <tr><th>Plan</th><th>Image de début</th><th>Valeur</th><th>Objectif</th><th>Mouvement</th><th>Décor</th><th>Personnages</th><th>Transition</th><th /></tr>
            </thead>
            <tbody>
              {shots.map((shot) => (
                <FragmentRow key={shot.id}>
                  <tr>
                    <td className="fs-num whitespace-nowrap">{shot.index} <span className="fs-tc">{shot.durationSec}s</span></td>
                    <td className="min-w-[150px]">
                      <div className="w-[132px]"><Thumb src={jobSrc(p, latestJob(`keyframe:${shot.id}`))} ratio={ratioOf(p.brief.format)} empty="À générer" /></div>
                      <ImageImport ctx={ctx} itemKey={`keyframe:${shot.id}`} label={`image de début du plan ${shot.index}`} compact />
                    </td>
                    <td><input className="fs-input min-w-[120px] px-2 py-1 text-[12.5px]" value={shot.framing} disabled={!editable} onChange={(e) => ctx.setDraft(patchShot(draft, shot.id, { framing: e.target.value }))} aria-label="Valeur de plan" /></td>
                    <td><input className="fs-input min-w-[100px] px-2 py-1 text-[12.5px]" value={shot.lens} disabled={!editable} onChange={(e) => ctx.setDraft(patchShot(draft, shot.id, { lens: e.target.value }))} aria-label="Objectif" /></td>
                    <td><input className="fs-input min-w-[150px] px-2 py-1 text-[12.5px]" value={shot.cameraMovement} disabled={!editable} onChange={(e) => ctx.setDraft(patchShot(draft, shot.id, { cameraMovement: e.target.value }))} aria-label="Mouvement" /></td>
                    <td className="whitespace-nowrap text-[12.5px] fs-dim">{draft.sets.find((x) => x.id === shot.setId)?.name ?? shot.setId}</td>
                    <td className="text-[12.5px] fs-dim">{shot.characterIds.map((id) => draft.characters.find((c) => c.id === id)?.name ?? id).join(", ") || "—"}</td>
                    <td><input className="fs-input min-w-[110px] px-2 py-1 text-[12.5px]" value={shot.transition} disabled={!editable} onChange={(e) => ctx.setDraft(patchShot(draft, shot.id, { transition: e.target.value }))} aria-label="Transition" /></td>
                    <td><button className="fs-btn fs-btn-sm fs-btn-ghost" onClick={() => setOpenShot(openShot === shot.id ? null : shot.id)}>{openShot === shot.id ? "Fermer" : "Prompts"}</button></td>
                  </tr>
                  {openShot === shot.id ? (
                    <tr>
                      <td colSpan={9} className="bg-[var(--fs-panel-2)]">
                        <div className="grid gap-3 py-1 md:grid-cols-2">
                          <Field label="Prompt image clé (anglais)"><textarea className="fs-textarea fs-mono text-[12px]" rows={4} value={shot.keyframePrompt} disabled={!editable} onChange={(e) => ctx.setDraft(patchShot(draft, shot.id, { keyframePrompt: e.target.value }))} /></Field>
                          <Field label="Prompt mouvement (anglais)"><textarea className="fs-textarea fs-mono text-[12px]" rows={4} value={shot.motionPrompt} disabled={!editable} onChange={(e) => ctx.setDraft(patchShot(draft, shot.id, { motionPrompt: e.target.value }))} /></Field>
                        </div>
                      </td>
                    </tr>
                  ) : null}
                </FragmentRow>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  )
}

function FragmentRow({ children }: { children: React.ReactNode }) {
  return <>{children}</>
}
