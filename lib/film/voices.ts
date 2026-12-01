/**
 * Répliques à faire dire (partagé client / serveur) : dialogues et voix off du scénario,
 * avec leur locuteur, plus les étiquettes de voix « sur mesure » comprises par VoiceStudio.
 */
import { allShots, NARRATOR, type AudioTrackId, type FilmProject, type Script, type VoiceCast } from "./schema"

export type VoiceLine = {
  /** clé stable : <plan>:d<n> (dialogue) ou <plan>:n<n> (voix off) */
  key: string
  shotId: string
  shotIndex: number
  kind: "dialogue" | "narration"
  track: AudioTrackId
  /** id de personnage, « narrateur », ou "" si inconnu */
  speaker: string
  /** texte à dire (sans didascalies) */
  text: string
  /** indication de jeu trouvée entre parenthèses */
  direction: string
  /** le texte ou le locuteur a été corrigé dans le studio */
  edited: boolean
}

const fold = (s: string) =>
  s
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9 ]+/g, " ")
    .trim()

function findCharacter(script: Script, name: string): string | null {
  const n = fold(name)
  if (!n) return null
  for (const c of script.characters) {
    const full = fold(c.name)
    if (full === n) return c.id
  }
  for (const c of script.characters) {
    const parts = fold(c.name).split(/\s+/)
    if (parts.includes(n) || n.split(/\s+/).every((w) => parts.includes(w))) return c.id
  }
  return null
}

function clean(text: string): { text: string; direction: string } {
  const directions: string[] = []
  const stripped = text
    .replace(/\(([^)]{1,80})\)/g, (_, d: string) => {
      directions.push(d.trim())
      return " "
    })
    .replace(/\[([^\]]{1,80})\]/g, (_, d: string) => {
      directions.push(d.trim())
      return " "
    })
    .replace(/^[\s«»"“”'’\-–—]+|[\s«»"“”]+$/g, "")
    .replace(/\s+/g, " ")
    .trim()
  return { text: stripped, direction: directions.join(", ") }
}

/** Découpe un champ de dialogue en répliques « Nom : texte » (une par ligne ou enchaînées). */
function splitDialogue(script: Script, raw: string, fallback: string): Array<{ speaker: string; text: string; direction: string }> {
  const out: Array<{ speaker: string; text: string; direction: string }> = []
  const label = /(^|[\s.!?…»"])([A-ZÀ-ÖØ-Þ][\p{L}'’.\- ]{0,40}?)\s*(?:\([^)]{0,60}\)\s*)?[:—–]\s+/gu
  for (const rawLine of raw.split(/\r?\n+/)) {
    const line = rawLine.trim()
    if (!line) continue
    // repère les « Nom : » qui correspondent à un personnage connu
    const cuts: Array<{ at: number; end: number; speaker: string }> = []
    for (const m of line.matchAll(label)) {
      const id = findCharacter(script, m[2]!)
      if (id) cuts.push({ at: m.index! + m[1]!.length, end: m.index! + m[0].length, speaker: id })
    }
    if (cuts.length === 0) {
      out.push({ speaker: fallback, ...clean(line) })
      continue
    }
    if (cuts[0]!.at > 0) {
      const before = line.slice(0, cuts[0]!.at)
      if (clean(before).text) out.push({ speaker: fallback, ...clean(before) })
    }
    cuts.forEach((c, i) => {
      const chunk = line.slice(c.end, cuts[i + 1]?.at ?? line.length)
      // une didascalie juste après le nom : « ELENA (bas) : »
      const head = line.slice(c.at, c.end)
      const d = /\(([^)]+)\)/.exec(head)?.[1]?.trim() ?? ""
      const cleaned = clean(chunk)
      if (cleaned.text) out.push({ speaker: c.speaker, text: cleaned.text, direction: [d, cleaned.direction].filter(Boolean).join(", ") })
    })
  }
  return out
}

/** Toutes les répliques du film, dans l'ordre du scénario, corrections du studio appliquées. */
export function voiceLines(project: Pick<FilmProject, "script" | "voiceLines">): VoiceLine[] {
  const script = project.script
  if (!script) return []
  const lines: VoiceLine[] = []
  for (const shot of allShots(script)) {
    const fallback = shot.characterIds[0] ?? ""
    splitDialogue(script, shot.dialogue ?? "", fallback).forEach((l, i) => {
      const key = `${shot.id}:d${i}`
      const fix = project.voiceLines?.[key]
      lines.push({
        key,
        shotId: shot.id,
        shotIndex: shot.index,
        kind: "dialogue",
        track: "dialogues",
        speaker: fix?.speaker ?? l.speaker,
        text: fix?.text?.trim() || l.text,
        direction: l.direction,
        edited: Boolean(fix?.speaker || fix?.text),
      })
    })
    const narration = (shot.narration ?? "").split(/\r?\n+/).map((t) => clean(t)).filter((t) => t.text)
    narration.forEach((n, i) => {
      const key = `${shot.id}:n${i}`
      const fix = project.voiceLines?.[key]
      lines.push({
        key,
        shotId: shot.id,
        shotIndex: shot.index,
        kind: "narration",
        track: "voixoff",
        speaker: fix?.speaker ?? NARRATOR,
        text: fix?.text?.trim() || n.text,
        direction: n.direction,
        edited: Boolean(fix?.speaker || fix?.text),
      })
    })
  }
  return lines
}

export function speakerName(script: Script | null, speaker: string): string {
  if (speaker === NARRATOR) return "Narrateur"
  return script?.characters.find((c) => c.id === speaker)?.name ?? "Locuteur à choisir"
}

/* ---------------- voix sur mesure (étiquettes OmniVoice) ---------------- */

export const DESIGN_OPTIONS = {
  gender: [
    { value: "male", label: "Homme" },
    { value: "female", label: "Femme" },
  ],
  age: [
    { value: "child", label: "Enfant" },
    { value: "teenager", label: "Adolescent" },
    { value: "young adult", label: "Jeune adulte" },
    { value: "middle-aged", label: "Âge mûr" },
    { value: "elderly", label: "Âgé" },
  ],
  pitch: [
    { value: "very low pitch", label: "Très grave" },
    { value: "low pitch", label: "Grave" },
    { value: "moderate pitch", label: "Médium" },
    { value: "high pitch", label: "Aiguë" },
    { value: "very high pitch", label: "Très aiguë" },
  ],
} as const

export type DesignParts = { gender: string; age: string; pitch: string; whisper: boolean }

export function parseDesign(design: string | undefined): DesignParts {
  const tags = (design ?? "").split(/[,，]/).map((t) => t.trim().toLowerCase()).filter(Boolean)
  const pick = (list: ReadonlyArray<{ value: string }>) => list.find((o) => tags.includes(o.value))?.value ?? ""
  return {
    gender: pick(DESIGN_OPTIONS.gender),
    age: pick(DESIGN_OPTIONS.age),
    pitch: pick(DESIGN_OPTIONS.pitch),
    whisper: tags.includes("whisper"),
  }
}

export function formatDesign(parts: DesignParts): string {
  return [parts.gender, parts.age, parts.pitch, parts.whisper ? "whisper" : ""].filter(Boolean).join(", ")
}

/** Graine stable tirée d'un texte (la même voix sur mesure à chaque génération). */
export function stableSeed(text: string): number {
  let h = 2166136261
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i)
    h = Math.imul(h, 16777619)
  }
  return (h >>> 0) % 1_000_000
}

/** Voix proposée d'office d'après la fiche du personnage (genre et âge devinés). */
export function suggestCast(
  projectId: string,
  speaker: string,
  character?: { name: string; role: string; description: string }
): VoiceCast {
  const seed = stableSeed(`${projectId}:${speaker}`)
  if (!character) return { design: speaker === NARRATOR ? "middle-aged, low pitch" : "", seed, speed: 1 }
  const text = ` ${fold(`${character.name} ${character.role} ${character.description}`)} `
  const count = (re: RegExp) => (text.match(re) ?? []).length
  const female = count(/ (femme|fille|elle|mere|soeur|madame|mme|actrice|inconnue|reine|dame|veuve|epouse|grand mere|tante|niece|cousine|presidente|directrice|inspectrice|woman|girl|she|her|mother|sister|lady|female|actress|queen|wife|daughter|aunt) /g)
  const male = count(/ (homme|garcon|il|pere|frere|monsieur|acteur|roi|vieil|epoux|mari|grand pere|oncle|neveu|president|directeur|inspecteur|man|boy|he|his|him|father|brother|gentleman|male|actor|king|husband|son|uncle) /g)
  const gender = female > male ? "female" : male > female ? "male" : ""
  const years = Number(/ (\d{1,2}) ans /.exec(text)?.[1] ?? NaN)
  let age = ""
  if (Number.isFinite(years)) age = years < 13 ? "child" : years < 20 ? "teenager" : years < 36 ? "young adult" : years < 61 ? "middle-aged" : "elderly"
  else if (/ (enfant|petit|petite|gamin|gamine|child|kid|little girl|little boy) /.test(text)) age = "child"
  else if (/ (adolescent|adolescente|ado|lyceen|lyceenne|teen|teenage|teenager) /.test(text)) age = "teenager"
  else if (/ (vieux|vieille|agee|vieil|soixantaine|septuagenaire|octogenaire|retraite|old|elderly|sixties|seventies|eighties) /.test(text)) age = "elderly"
  else if (/ (quarantaine|cinquantaine|quinquagenaire|forties|fifties|middle aged) /.test(text)) age = "middle-aged"
  else if (/ (jeune|vingtaine|trentaine|trentenaire|etudiant|etudiante|young|twenties|thirties) /.test(text)) age = "young adult"
  return { design: [gender, age].filter(Boolean).join(", "), seed, speed: 1 }
}

/** Voix d'un locuteur : celle choisie dans le studio, sinon la voix proposée d'office. */
export function castFor(project: Pick<FilmProject, "id" | "script" | "voiceCast">, speaker: string): VoiceCast {
  return project.voiceCast?.[speaker] ?? suggestCast(project.id, speaker, project.script?.characters.find((c) => c.id === speaker))
}

/** Code ISO 639-1 d'une langue écrite en toutes lettres (« Français » -> « fr »). */
export function languageCode(name: string): string | undefined {
  const n = fold(name)
  const map: Array<[RegExp, string]> = [
    [/^(fr|francais|french)/, "fr"],
    [/^(en|anglais|english)/, "en"],
    [/^(es|espagnol|spanish|castillan)/, "es"],
    [/^(it|italien|italian)/, "it"],
    [/^(de|allemand|german)/, "de"],
    [/^(pt|portugais|portuguese|bresilien)/, "pt"],
    [/^(nl|neerlandais|hollandais|dutch)/, "nl"],
    [/^(ru|russe|russian)/, "ru"],
    [/^(ja|japonais|japanese)/, "ja"],
    [/^(zh|chinois|mandarin|chinese)/, "zh"],
    [/^(ko|coreen|korean)/, "ko"],
    [/^(ar|arabe|arabic)/, "ar"],
    [/^(pl|polonais|polish)/, "pl"],
    [/^(tr|turc|turkish)/, "tr"],
    [/^(hi|hindi)/, "hi"],
  ]
  return map.find(([re]) => re.test(n))?.[1]
}
