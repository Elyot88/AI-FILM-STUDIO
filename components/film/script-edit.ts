import type { Character, FilmSet, Script, Shot, VisualBible } from "@/lib/film/schema"

export function patchShot(script: Script, shotId: string, patch: Partial<Shot>): Script {
  return {
    ...script,
    sequences: script.sequences.map((seq) => ({
      ...seq,
      shots: seq.shots.map((s) => (s.id === shotId ? { ...s, ...patch } : s)),
    })),
  }
}

export function patchCharacter(script: Script, id: string, patch: Partial<Character>): Script {
  return { ...script, characters: script.characters.map((c) => (c.id === id ? { ...c, ...patch } : c)) }
}

export function patchSet(script: Script, id: string, patch: Partial<FilmSet>): Script {
  return { ...script, sets: script.sets.map((s) => (s.id === id ? { ...s, ...patch } : s)) }
}

export function patchBible(script: Script, patch: Partial<VisualBible>): Script {
  return { ...script, visualBible: { ...script.visualBible, ...patch } }
}

export function totalDuration(script: Script): number {
  return script.sequences.reduce((sum, seq) => sum + seq.shots.reduce((a, s) => a + s.durationSec, 0), 0)
}
