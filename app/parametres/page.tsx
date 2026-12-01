import { Suspense } from "react"

import { SettingsPage } from "@/components/film/settings"
import { Shell } from "@/components/film/shell"

export default function Page() {
  return (
    <Suspense>
      <Shell>
        <SettingsPage />
      </Shell>
    </Suspense>
  )
}
