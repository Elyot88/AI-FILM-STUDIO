import { Suspense } from "react"

import { Workspace } from "@/components/film/workspace"

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  return (
    <Suspense>
      <Workspace id={id} />
    </Suspense>
  )
}
