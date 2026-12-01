import { MODELS } from "@/generation/catalog"
import { StudioTemplate } from "@/layouts/studio"

import { NoModels } from "@/components/studio/no-models"

/** Studio natif du template Higgsfield : génération libre d'images et de vidéos. */
export default function Page() {
  if (MODELS.length === 0) return <NoModels />
  return <StudioTemplate />
}
