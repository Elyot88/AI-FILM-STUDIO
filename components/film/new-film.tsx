"use client"

import { useRouter } from "next/navigation"

import { createFilm, fastTrackBlender } from "@/app/actions/film"

import { BriefForm, EMPTY_BRIEF, clearDraft } from "./brief-form"
import { ImportBackup } from "./import-backup"

const DRAFT_KEY = "ai-film-studio:fiche-nouveau-film"

export function NewFilm() {
  const router = useRouter()
  return (
    <div className="mx-auto max-w-4xl fs-grid gap-6">
      <header>
        <p className="fs-eyebrow">01 — Project Studio</p>
        <h1 className="fs-title mt-2">Nouveau film</h1>
        <p className="fs-dim mt-2 text-[14px]">Rien n’est dépensé à cette étape. Deux validations seront demandées avant toute génération payante : le scénario, puis le budget. La fiche est gardée dans le navigateur au fil de la saisie, et le film est sauvegardé dès sa création.</p>
        <div className="mt-3"><ImportBackup /></div>
      </header>
      <div className="fs-panel fs-panel-pad">
        <BriefForm
          initial={EMPTY_BRIEF}
          submitLabel="Créer le film"
          showExample
          draftKey={DRAFT_KEY}
          onSubmit={async (brief) => {
            const result = await createFilm(brief)
            if (!result.ok) return result.error
            clearDraft(DRAFT_KEY)
            router.push(`/films/${result.data}?espace=scenario`)
            return null
          }}
          secondary={{
            label: "Créer et aller à Blender",
            hint: "Raccourci : Claude écrit le scénario et la mise en place, puis Blender rend les scènes 3D tout de suite. Tu reliras et valideras ensuite.",
            onSubmit: async (brief) => {
              const result = await createFilm(brief)
              if (!result.ok) return result.error
              clearDraft(DRAFT_KEY)
              // Lance l'écriture puis Blender en arrière-plan ; l'espace Scènes 3D suit l'avancement
              // (et indique ce qui manque si Blender ou la clé Claude sont absents).
              await fastTrackBlender(result.data)
              router.push(`/films/${result.data}?espace=scenes3d`)
              return null
            },
          }}
        />
      </div>
    </div>
  )
}
