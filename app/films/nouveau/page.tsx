import { Suspense } from "react"

import { NewFilm } from "@/components/film/new-film"
import { Shell } from "@/components/film/shell"

export default function Page() {
  return (
    <Suspense>
      <Shell>
        <NewFilm />
      </Shell>
    </Suspense>
  )
}
