"use client"

import Link from "next/link"
import { usePathname, useSearchParams } from "next/navigation"
import { Clapperboard, LayoutDashboard, Plus, Settings, Sparkles } from "lucide-react"
import type { ReactNode } from "react"

export type SpaceNav = {
  filmId: string
  title: string
  current: string
  states: Record<string, "done" | "live" | "wait" | "idle" | "skip">
}

export const SPACES = [
  { id: "projet", num: "01", label: "Project Studio" },
  { id: "scenario", num: "02", label: "Script & Storyboard" },
  { id: "direction", num: "03", label: "Visual Direction" },
  { id: "scenes3d", num: "04", label: "Scènes 3D" },
  { id: "production", num: "05", label: "Production" },
  { id: "montage", num: "06", label: "Final Cut" },
] as const

export function Shell({ children, film }: { children: ReactNode; film?: SpaceNav }) {
  const pathname = usePathname()
  const search = useSearchParams()
  const espace = search.get("espace") ?? "projet"
  return (
    <div className="fs-app">
      <aside className="fs-side">
        <Link href="/" className="fs-brand" style={{ textDecoration: "none", color: "inherit" }}>
          <span className="fs-brand-mark" aria-hidden />
          <span className="fs-hide-narrow">
            <span className="fs-brand-name block">AI FILM STUDIO</span>
            <span className="fs-brand-sub">Claude × Blender × IA</span>
          </span>
        </Link>

        <Link className="fs-nav" data-active={pathname === "/"} href="/">
          <LayoutDashboard /> <span className="fs-hide-narrow">Tableau de bord</span>
        </Link>
        <Link className="fs-nav" data-active={pathname === "/films/nouveau"} href="/films/nouveau">
          <Plus /> <span className="fs-hide-narrow">Nouveau film</span>
        </Link>

        {film ? (
          <>
            <div className="fs-nav-label fs-hide-narrow" title={film.title}>
              <Clapperboard className="mr-1.5 inline size-3 align-[-1px]" />
              {film.title.length > 22 ? `${film.title.slice(0, 22)}…` : film.title}
            </div>
            {SPACES.map((s) => (
              <Link
                key={s.id}
                className="fs-nav"
                data-active={espace === s.id}
                href={`/films/${film.filmId}?espace=${s.id}`}
              >
                <span className="fs-nav-num">{s.num}</span>
                <span className="fs-hide-narrow">{s.label}</span>
                <span className="fs-nav-state fs-hide-narrow" data-state={film.states[s.id] ?? "idle"} />
              </Link>
            ))}
          </>
        ) : null}

        <div className="fs-nav-label fs-hide-narrow">Outils</div>
        <Link className="fs-nav" data-active={pathname === "/studio"} href="/studio">
          <Sparkles /> <span className="fs-hide-narrow">Studio libre</span>
        </Link>
        <Link className="fs-nav" data-active={pathname === "/parametres"} href="/parametres">
          <Settings /> <span className="fs-hide-narrow">Paramètres</span>
        </Link>
        <div className="mt-auto px-2.5 pt-6 fs-hide-narrow">
          <p className="fs-tc">Claude écrit · Blender met en scène · l’IA rend</p>
        </div>
      </aside>
      <main className="fs-main">{children}</main>
    </div>
  )
}
