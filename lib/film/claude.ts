import "server-only"

import Anthropic from "@anthropic-ai/sdk"
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod"
import { z } from "zod"

import {
  ScriptSchema,
  SequenceSchema,
  StagingSchema,
  scriptIssues,
  stagingIssues,
  type Staging,
  type Brief,
  type Script,
  type Sequence,
} from "./schema"
import { QUALITY_LABELS, SOUND_LABELS } from "./schema"

const DEFAULT_MODEL = "claude-sonnet-5-5"

export function claudeConfigured(): boolean {
  return Boolean(process.env.ANTHROPIC_API_KEY?.trim())
}

function client(): Anthropic {
  const apiKey = process.env.ANTHROPIC_API_KEY?.trim()
  if (!apiKey)
    throw new Error(
      "Clé Anthropic manquante : renseigne ANTHROPIC_API_KEY dans .env.local puis redémarre le studio."
    )
  return new Anthropic({ apiKey })
}

function model(): string {
  return process.env.ANTHROPIC_MODEL?.trim() || DEFAULT_MODEL
}

const DIRECTOR = `Tu es réalisateur, scénariste et directeur de la photographie spécialisé dans les courts-métrages générés par IA.
Tu écris pour des modèles de génération vidéo : chaque plan dure entre 3 et 10 secondes, contient une seule action lisible, et doit pouvoir être produit à partir d'une image clé puis d'un mouvement.
Règles de cohérence :
- chaque personnage a une tenue fixe, décrite à l'identique dans chaque prompt où il apparaît ;
- chaque décor a une lumière et une heure fixes ;
- la bible visuelle (palette, focales, texture, grain) est répétée dans chaque prompt via le suffixe de style ;
- les prompts d'image et de mouvement sont en anglais, précis et cinématographiques ; tout le reste est en français ;
- pas de texte à l'écran, pas de logos, pas de personnes réelles ;
- la somme des durées des plans doit être égale à la durée demandée (tolérance ±2 s).`

function briefText(brief: Brief): string {
  return [
    `Titre : ${brief.title}`,
    `Genre : ${brief.genre}`,
    `Durée : ${brief.durationSec} secondes`,
    `Format : ${brief.format}`,
    `Style cinématographique : ${brief.style || "libre"}`,
    `Ambiance lumineuse : ${brief.lighting || "libre"}`,
    `Direction artistique : ${brief.artDirection || "libre"}`,
    `Langue des dialogues : ${brief.dialogueLanguage}`,
    `Narration / voix off : ${brief.narration ? "oui" : "non"}`,
    `Qualité visée : ${QUALITY_LABELS[brief.quality]}`,
    `Son : ${SOUND_LABELS[brief.soundMode]}`,
    "",
    `Idée :`,
    brief.idea,
  ].join("\n")
}

/** Schémas dont la grammaire est trop grosse pour les sorties structurées (repli JSON texte). */
const textOnly = new Set<string>()

function grammarTooLarge(error: unknown): boolean {
  if (!(error instanceof Anthropic.APIError) || error.status !== 400) return false
  const detail = (error.error as { error?: { message?: string } } | undefined)?.error?.message ?? error.message
  return /grammar|too large|too complex|schema is too|complexity/i.test(detail)
}

/** Extrait l'objet JSON d'une réponse texte (tolère des balises ```json autour). */
function extractJson(text: string): unknown {
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/)
  const body = fenced ? fenced[1] : text
  const first = body.indexOf("{")
  const last = body.lastIndexOf("}")
  if (first < 0 || last <= first) throw new Error("pas d’objet JSON")
  return JSON.parse(body.slice(first, last + 1))
}

/**
 * Demande à Claude une réponse JSON conforme au schéma.
 * 1. Sorties structurées (`output_config.format`) : la réponse suit le schéma à coup sûr.
 *    Les modèles récents (Claude Sonnet 5.5…) refusent l'appel d'outil forcé.
 * 2. Si l'API juge le schéma trop gros (« compiled grammar is too large », cas de la
 *    mise en place 3D), repli automatique : le schéma est donné dans la consigne et
 *    Claude répond en JSON texte.
 * Dans les deux cas la réponse est vérifiée avec zod (bornes, longueurs, cohérence) ;
 * en cas d'écart, Claude corrige une fois.
 */
async function callStructured<T>(
  schema: z.ZodType<T>,
  label: string,
  prompt: string,
  extraCheck?: (value: T) => string[]
): Promise<T> {
  const anthropic = client()
  const format = zodOutputFormat(schema as z.ZodType)
  const textPrompt = () => {
    const json = z.toJSONSchema(schema as z.ZodType, { target: "draft-7" }) as Record<string, unknown>
    delete json.$schema
    return `${prompt}

Réponds uniquement avec un objet JSON valide, sans aucun texte avant ou après, conforme à ce schéma JSON (respecte les bornes, les valeurs permises et les champs obligatoires) :
${JSON.stringify(json)}`
  }
  let structured = !textOnly.has(label)
  let messages: Anthropic.MessageParam[] = [{ role: "user", content: structured ? prompt : textPrompt() }]
  let lastError = ""
  for (let attempt = 0; attempt < 2; attempt++) {
    let message: Anthropic.Message
    try {
      const stream = anthropic.messages.stream({
        model: model(),
        max_tokens: 32000,
        system: DIRECTOR,
        ...(structured ? { output_config: { format: { type: "json_schema" as const, schema: format.schema } } } : {}),
        messages,
      })
      message = await stream.finalMessage()
    } catch (error) {
      if (structured && grammarTooLarge(error)) {
        // Rien n'a été généré (refus immédiat) : on recommence en JSON texte, sans compter d'essai.
        textOnly.add(label)
        structured = false
        messages = [{ role: "user", content: textPrompt() }]
        attempt--
        continue
      }
      throw new Error(apiError(error))
    }
    if (message.stop_reason === "refusal")
      throw new Error("Claude a refusé cette demande. Reformule l’idée ou le style, puis relance.")
    if (message.stop_reason === "max_tokens")
      throw new Error(`Réponse de Claude trop longue (${label}) : réduis la durée ou le nombre de plans, puis relance.`)
    const text = message.content
      .filter((item): item is Anthropic.TextBlock => item.type === "text")
      .map((item) => item.text)
      .join("")
      .trim()
    let data: unknown = undefined
    try {
      data = structured ? JSON.parse(text) : extractJson(text)
    } catch {
      lastError = "Claude n’a pas renvoyé de JSON lisible."
    }
    if (data !== undefined) {
      const parsed = schema.safeParse(data)
      const issues = parsed.success
        ? (extraCheck?.(parsed.data) ?? [])
        : parsed.error.issues.map((i) => `${i.path.join(".")} : ${i.message}`)
      if (parsed.success && issues.length === 0) return parsed.data
      lastError = issues.slice(0, 12).join(" ; ")
    }
    // Conversation en ajout seul : la réponse (blocs de réflexion compris) est renvoyée telle quelle.
    messages.push(
      { role: "assistant", content: message.content },
      {
        role: "user",
        content: `Données invalides, corrige et renvoie l’ensemble complet${structured ? "" : " (uniquement le JSON)"} : ${lastError}`,
      }
    )
  }
  throw new Error(`Réponse de Claude invalide après correction : ${lastError}`)
}

function apiError(error: unknown): string {
  if (error instanceof Anthropic.APIError) {
    const detail = (error.error as { error?: { message?: string } } | undefined)?.error?.message ?? error.message
    if (error.status === 401) return "Clé Anthropic refusée : vérifie ANTHROPIC_API_KEY dans .env.local puis redémarre le studio."
    if (error.status === 404) return `Modèle Claude introuvable (${model()}) : corrige ANTHROPIC_MODEL dans .env.local (par exemple claude-sonnet-5-5).`
    if (error.status === 429) return "Trop de requêtes vers Claude pour le moment : réessaie dans une minute."
    if (error.status === 529 || (error.status ?? 0) >= 500) return "Claude est momentanément surchargé : réessaie dans quelques instants."
    if (/output_config|json_schema|structured/i.test(detail))
      return `Le modèle ${model()} ne prend pas en charge les sorties structurées : mets ANTHROPIC_MODEL=claude-sonnet-5-5 dans .env.local puis redémarre le studio.`
    return `Erreur de l’API Claude (${error.status ?? "?"}) : ${detail}`
  }
  return error instanceof Error ? error.message : String(error)
}

export async function writeScript(brief: Brief): Promise<Script> {
  const prompt = `${briefText(brief)}

Écris le film complet : logline, synopsis, scénario rédigé avec dialogues, twist final, intention musicale, personnages, décors, bible visuelle, puis le découpage en séquences et plans (entre 8 et 12 plans au total pour 45 s ; adapte pour 30 ou 60 s).
Réponds uniquement avec le JSON du film.`
  return callStructured(
    ScriptSchema,
    "scénario",
    prompt,
    (script) => {
      const issues = scriptIssues(script)
      const total = script.sequences
        .flatMap((s) => s.shots)
        .reduce((sum, shot) => sum + shot.durationSec, 0)
      if (Math.abs(total - brief.durationSec) > 2)
        issues.push(
          `La somme des durées (${total} s) doit valoir ${brief.durationSec} s.`
        )
      return issues
    }
  )
}

export async function rewriteSequence(
  brief: Brief,
  script: Script,
  sequenceId: string,
  instruction: string
): Promise<Sequence> {
  const target = script.sequences.find((s) => s.id === sequenceId)
  if (!target) throw new Error("Séquence introuvable")
  const prompt = `${briefText(brief)}

Voici le film actuel (JSON) :
${JSON.stringify(script)}

Réécris uniquement la séquence « ${target.id} — ${target.title} ».
Consigne de l'utilisateur : ${instruction.trim() || "propose une meilleure version, plus tendue et plus visuelle"}.
Conserve l'identifiant de séquence ${target.id}, des identifiants de plans uniques, les personnages (${script.characters
    .map((c) => c.id)
    .join(", ")}) et décors (${script.sets.map((s) => s.id).join(", ")}) existants, et une durée totale proche de ${target.shots.reduce(
    (sum, s) => sum + s.durationSec,
    0
  )} s. Réponds uniquement avec le JSON de la séquence.`
  return callStructured(
    SequenceSchema,
    "séquence",
    prompt,
    (sequence) =>
      scriptIssues({
        ...script,
        sequences: script.sequences.map((s) => (s.id === sequenceId ? sequence : s)),
      })
  )
}

const STAGING_RULES = `Tu es chef décorateur et chef opérateur en prévisualisation 3D (Blender).
Conventions : mètres, axe Z vers le haut, sol à z = 0, chaque décor centré sur l'origine, +Y = fond du décor, -Y = côté caméra « face ».
Un personnage debout mesure environ 1,75 m ; ses yeux sont à 1,6 m.
Décors : volumes simples (box, cylinder, sphere, cone, plane) pour les meubles, machines, portes, arbres, véhicules ; 6 à 16 accessoires par décor ; les écrans, néons et lampes sont « emissive ».
Lumière : respecte la bible visuelle (low-key = peu de lumière, contrastée, sources pratiques) ; 2 à 5 lumières par décor.
Caméra : place la caméra et le point visé pour obtenir exactement la valeur de plan et la focale du découpage
(gros plan : 0,6 à 1,2 m du visage, 50–85 mm ; plan moyen : 2,5 à 4 m, 35–50 mm ; plan large : 6 à 15 m, 18–28 mm ; insert : 0,3 à 0,6 m de l'objet, 85–100 mm).
Le mouvement de caméra du découpage se traduit par la différence entre start et end (travelling avant = la caméra avance vers le sujet, panoramique = seul le point visé change, fixe = start identique à end).
Les personnages et la caméra restent à l'intérieur du décor, la caméra ne traverse aucun accessoire.`

/** Mise en place 3D de tout le film (décors, lumières, blocage, caméras). */
export async function stageScript(brief: Brief, script: Script): Promise<Staging> {
  const shots = script.sequences.flatMap((q) => q.shots)
  const prompt = `${STAGING_RULES}

Film : ${brief.title} — format ${brief.format}.
Bible visuelle : ${JSON.stringify(script.visualBible)}
Décors : ${JSON.stringify(script.sets)}
Personnages : ${JSON.stringify(script.characters.map((c) => ({ id: c.id, name: c.name, description: c.description })))}
Plans : ${JSON.stringify(shots.map((s) => ({ id: s.id, description: s.description, setId: s.setId, characterIds: s.characterIds, framing: s.framing, lens: s.lens, cameraMovement: s.cameraMovement, durationSec: s.durationSec })))}

Donne une mise en place pour chacun des ${script.sets.length} décors et un blocage pour chacun des ${shots.length} plans (tous les personnages du plan placés). Réponds uniquement avec le JSON de la mise en place.`
  return callStructured(
    StagingSchema,
    "mise en place 3D",
    prompt,
    (staging) => stagingIssues(script, staging)
  )
}
