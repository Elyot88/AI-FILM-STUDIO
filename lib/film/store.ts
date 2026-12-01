import "server-only"

import { promises as fs } from "node:fs"
import { randomUUID } from "node:crypto"
import path from "node:path"

import { replaceFile } from "./fs-retry"

import type { FilmProject } from "./schema"

/**
 * Persistance des films.
 * - Supabase (table `film_projects`) si NEXT_PUBLIC_SUPABASE_URL et
 *   SUPABASE_SERVICE_ROLE_KEY sont renseignés ;
 * - sinon fichiers JSON dans `studio-data/projects/` (repli local).
 * Toutes les écritures passent par `mutateProject`, qui sérialise les
 * modifications d'un même film (verrou en mémoire du serveur).
 */

export const DATA_DIR = path.join(process.cwd(), "studio-data")
const PROJECTS_DIR = path.join(DATA_DIR, "projects")
const ID = /^[a-z0-9-]{6,64}$/

interface Backend {
  readonly name: "supabase" | "fichiers"
  list(): Promise<FilmProject[]>
  get(id: string): Promise<FilmProject | null>
  put(project: FilmProject): Promise<void>
  remove(id: string): Promise<void>
}

function assertId(id: string) {
  if (!ID.test(id)) throw new Error("Identifiant de film invalide")
}

const fileBackend: Backend = {
  name: "fichiers",
  async list() {
    await fs.mkdir(PROJECTS_DIR, { recursive: true })
    const names = (await fs.readdir(PROJECTS_DIR)).filter((n) => n.endsWith(".json"))
    const projects = await Promise.all(
      names.map((n) => this.get(n.slice(0, -5)).catch(() => null))
    )
    return projects.filter((p): p is FilmProject => p !== null)
  },
  async get(id) {
    assertId(id)
    for (let attempt = 0; ; attempt++) {
      try {
        const raw = await fs.readFile(path.join(PROJECTS_DIR, `${id}.json`), "utf8")
        return JSON.parse(raw) as FilmProject
      } catch (caught) {
        const code = (caught as NodeJS.ErrnoException).code
        if (code === "ENOENT") return null
        // Fichier bloqué un instant par Windows (antivirus, indexation) : on réessaie.
        if (!["EPERM", "EACCES", "EBUSY"].includes(code ?? "") || attempt >= 20) throw caught
        await new Promise((r) => setTimeout(r, 100))
      }
    }
  },
  async put(project) {
    assertId(project.id)
    await fs.mkdir(PROJECTS_DIR, { recursive: true })
    const target = path.join(PROJECTS_DIR, `${project.id}.json`)
    const temp = `${target}.${process.pid}-${randomUUID().slice(0, 8)}.tmp`
    await fs.writeFile(temp, JSON.stringify(project, null, 2), "utf8")
    await replaceFile(temp, target)
  },
  async remove(id) {
    assertId(id)
    await fs.rm(path.join(PROJECTS_DIR, `${id}.json`), { force: true })
  },
}

function supabaseBackend(url: string, key: string): Backend {
  const base = `${url.replace(/\/$/, "")}/rest/v1/film_projects`
  const headers = {
    apikey: key,
    Authorization: `Bearer ${key}`,
    "Content-Type": "application/json",
  }
  async function call(input: string, init: RequestInit = {}) {
    const response = await fetch(input, {
      ...init,
      headers: { ...headers, ...(init.headers ?? {}) },
      cache: "no-store",
    })
    if (!response.ok) {
      const text = await response.text()
      throw new Error(`Supabase ${response.status} : ${text.slice(0, 200)}`)
    }
    return response
  }
  return {
    name: "supabase",
    async list() {
      const r = await call(`${base}?select=data&order=updated_at.desc`)
      const rows = (await r.json()) as Array<{ data: FilmProject }>
      return rows.map((row) => row.data)
    },
    async get(id) {
      assertId(id)
      const r = await call(`${base}?select=data&id=eq.${id}`)
      const rows = (await r.json()) as Array<{ data: FilmProject }>
      return rows[0]?.data ?? null
    },
    async put(project) {
      assertId(project.id)
      await call(`${base}?on_conflict=id`, {
        method: "POST",
        headers: { Prefer: "resolution=merge-duplicates,return=minimal" },
        body: JSON.stringify({
          id: project.id,
          title: project.brief.title,
          status: project.status,
          data: project,
          updated_at: project.updatedAt,
        }),
      })
    },
    async remove(id) {
      assertId(id)
      await call(`${base}?id=eq.${id}`, { method: "DELETE" })
    },
  }
}

function backend(): Backend {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY
  return url && key ? supabaseBackend(url, key) : fileBackend
}

export function storageName(): Backend["name"] {
  return backend().name
}

export async function listProjects(): Promise<FilmProject[]> {
  const all = await backend().list()
  return all.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
}

export async function getProject(id: string): Promise<FilmProject | null> {
  return backend().get(id)
}

export async function createProject(project: FilmProject): Promise<void> {
  await backend().put(project)
}

export async function deleteProject(id: string): Promise<void> {
  await backend().remove(id)
}

const locks = globalThis as typeof globalThis & {
  __filmLocks?: Map<string, Promise<unknown>>
}
const chains = (locks.__filmLocks ??= new Map())

/** Lecture-modification-écriture atomique pour un film. */
export async function mutateProject<T>(
  id: string,
  mutate: (project: FilmProject) => T | Promise<T>
): Promise<T> {
  const previous = chains.get(id) ?? Promise.resolve()
  let release!: () => void
  const current = new Promise<void>((resolve) => (release = resolve))
  const chained = previous.then(() => current)
  chains.set(id, chained)
  await previous
  try {
    const project = await backend().get(id)
    if (!project) throw new Error("Film introuvable")
    const result = await mutate(project)
    project.updatedAt = new Date().toISOString()
    await backend().put(project)
    return result
  } finally {
    release()
    if (chains.get(id) === chained) chains.delete(id)
  }
}

export function logEntry(
  project: FilmProject,
  level: FilmProject["log"][number]["level"],
  message: string
) {
  project.log.push({ at: new Date().toISOString(), level, message })
  if (project.log.length > 300) project.log.splice(0, project.log.length - 300)
}
