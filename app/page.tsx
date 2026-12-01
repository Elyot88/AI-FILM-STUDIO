import { Suspense } from "react"

import { Dashboard } from "@/components/film/dashboard"
import { Shell } from "@/components/film/shell"

export default function Page() {
  return (
    <Suspense>
      <Shell>
        <Dashboard />
      </Shell>
    </Suspense>
  )
}
