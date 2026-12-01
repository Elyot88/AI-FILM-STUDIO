import "server-only"

import { promises as fs } from "node:fs"

const BUSY = new Set(["EPERM", "EACCES", "EBUSY"])

/**
 * Remplace `target` par `temp`. Sous Windows, un antivirus ou l'indexation peut bloquer
 * le fichier quelques instants (EPERM / EACCES / EBUSY) : on réessaie, puis, en dernier
 * recours, on copie par-dessus. Sans cela une production pouvait s'arrêter net
 * (« EPERM: operation not permitted, rename »).
 */
export async function replaceFile(temp: string, target: string): Promise<void> {
  let last: unknown
  for (let attempt = 0; attempt < 40; attempt++) {
    try {
      await fs.rename(temp, target)
      return
    } catch (caught) {
      last = caught
      if (!BUSY.has((caught as NodeJS.ErrnoException).code ?? "")) throw caught
      await new Promise((r) => setTimeout(r, Math.min(50 * (attempt + 1), 500)))
    }
  }
  try {
    await fs.copyFile(temp, target)
    await fs.rm(temp, { force: true })
  } catch {
    throw last
  }
}
