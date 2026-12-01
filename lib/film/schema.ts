import { z } from "zod"

/* ------------------------------------------------------------------ */
/* Paramètres du film                                                  */
/* ------------------------------------------------------------------ */

export const DURATIONS = [30, 45, 60] as const
export const FORMATS = ["16:9", "9:16", "2.39:1"] as const
export const QUALITIES = ["economique", "cinema", "premium"] as const
export const SOUND_MODES = ["ia", "davinci", "mixte"] as const

export type Quality = (typeof QUALITIES)[number]
export type SoundMode = (typeof SOUND_MODES)[number]
export type FilmFormat = (typeof FORMATS)[number]

export const QUALITY_LABELS: Record<Quality, string> = {
  economique: "Économique",
  cinema: "Cinéma",
  premium: "Premium",
}
export const QUALITY_HINTS: Record<Quality, string> = {
  economique: "Privilégier le coût",
  cinema: "Meilleur équilibre qualité / prix",
  premium: "Priorité absolue à la qualité",
}
export const SOUND_LABELS: Record<SoundMode, string> = {
  ia: "Génération IA : musique, voix et bruitages",
  davinci: "Son ajouté au montage dans DaVinci Resolve",
  mixte: "Mixte : son IA puis finition dans DaVinci",
}

/** Longueurs maximales des champs de la fiche (affichées en compteur dans le formulaire). */
export const BRIEF_LIMITS = {
  title: 120,
  genre: 200,
  idea: 6000,
  style: 2000,
  lighting: 2000,
  artDirection: 3000,
  dialogueLanguage: 60,
} as const

export const BRIEF_LABELS: Record<string, string> = {
  title: "Titre",
  genre: "Genre",
  idea: "Synopsis ou idée initiale",
  durationSec: "Durée",
  format: "Format",
  style: "Style cinématographique",
  lighting: "Ambiance lumineuse",
  artDirection: "Direction artistique",
  dialogueLanguage: "Langue des dialogues",
  narration: "Narration",
  quality: "Qualité de production",
  soundMode: "Gestion du son",
  budgetMaxUsd: "Budget max",
}

const L = BRIEF_LIMITS
const trop = (max: number) => `${max} caractères maximum`

export const BriefSchema = z.object({
  title: z.string().trim().min(1, "à renseigner").max(L.title, trop(L.title)),
  genre: z.string().trim().min(1, "à renseigner").max(L.genre, trop(L.genre)),
  idea: z.string().trim().min(10, "décris l’idée en quelques phrases").max(L.idea, trop(L.idea)),
  durationSec: z.union([z.literal(30), z.literal(45), z.literal(60)]),
  format: z.enum(FORMATS),
  style: z.string().trim().max(L.style, trop(L.style)),
  lighting: z.string().trim().max(L.lighting, trop(L.lighting)),
  artDirection: z.string().trim().max(L.artDirection, trop(L.artDirection)),
  dialogueLanguage: z.string().trim().min(1, "à renseigner").max(L.dialogueLanguage, trop(L.dialogueLanguage)),
  narration: z.boolean(),
  quality: z.enum(QUALITIES),
  soundMode: z.enum(SOUND_MODES),
  budgetMaxUsd: z.number("nombre attendu").min(1, "1 $ minimum").max(1000, "1 000 $ maximum"),
})
export type Brief = z.infer<typeof BriefSchema>

/** Erreurs de la fiche en français, chacune préfixée du nom du champ. */
export function briefIssues(error: z.ZodError): string {
  return error.issues
    .map((i) => {
      const field = BRIEF_LABELS[String(i.path[0])] ?? String(i.path[0] ?? "Fiche")
      return `${field} : ${i.message}`
    })
    .join(" · ")
}

/* ------------------------------------------------------------------ */
/* Scénario produit par Claude                                         */
/* ------------------------------------------------------------------ */

export const CharacterSchema = z.object({
  id: z.string().min(1).describe("identifiant court, ex. 'c1'"),
  name: z.string().min(1),
  role: z.string().describe("fonction dans l'histoire"),
  description: z.string().describe("physique, âge apparent, signes distinctifs"),
  wardrobe: z.string().describe("tenue fixe, identique dans tous les plans"),
  referencePrompt: z
    .string()
    .min(20)
    .describe(
      "prompt en anglais pour une image de référence du personnage, plein pied, fond neutre, éclairage cohérent avec la bible"
    ),
})

export const SetSchema = z.object({
  id: z.string().min(1).describe("identifiant court, ex. 'd1'"),
  name: z.string().min(1),
  description: z.string(),
  timeOfDay: z.string(),
  referencePrompt: z
    .string()
    .min(20)
    .describe("prompt en anglais pour une image de référence du décor, sans personnage"),
})

export const ShotSchema = z.object({
  id: z.string().min(1).describe("identifiant unique, ex. 's1-p2'"),
  durationSec: z.number().min(3).max(10),
  description: z.string().describe("ce que voit le spectateur, en français"),
  characterIds: z.array(z.string()),
  setId: z.string(),
  framing: z.string().describe("valeur de plan : gros plan, plan large, insert…"),
  lens: z.string().describe("focale, ex. 35mm anamorphique"),
  cameraMovement: z.string().describe("travelling, panoramique, fixe, caméra épaule…"),
  dialogue: z.string().describe("réplique dans la langue choisie, vide si aucune"),
  narration: z.string().describe("voix off, vide si aucune"),
  sound: z.string().describe("bruitages et ambiance"),
  transition: z.string().describe("transition vers le plan suivant"),
  keyframePrompt: z
    .string()
    .min(30)
    .describe(
      "prompt en anglais de l'image clé du plan : cadrage, focale, lumière, palette, grain, personnages et tenues décrits explicitement"
    ),
  motionPrompt: z
    .string()
    .min(20)
    .describe("prompt en anglais du mouvement : action, caméra, rythme, à partir de l'image clé"),
})

export const SequenceSchema = z.object({
  id: z.string().min(1).describe("ex. 's1'"),
  title: z.string(),
  summary: z.string(),
  shots: z.array(ShotSchema).min(1),
})

export const VisualBibleSchema = z.object({
  palette: z.array(z.string()).min(3).max(8).describe("couleurs hex, ex. #0E1A24"),
  lighting: z.string(),
  lenses: z.string(),
  cameraLanguage: z.string(),
  texture: z.string().describe("grain, contraste, rendu pellicule"),
  stylePrompt: z
    .string()
    .min(20)
    .describe("suffixe de style en anglais ajouté à chaque prompt pour la cohérence"),
})

/* ------------------------------------------------------------------ */
/* Mise en place 3D (Blender). Mètres, axe Z vers le haut, sol à z=0,   */
/* décor centré sur l'origine, +Y = fond du décor.                      */
/* ------------------------------------------------------------------ */

const Hex = z.string().regex(/^#[0-9a-fA-F]{6}$/, "couleur hex #RRGGBB")
const Meters = z.number().min(-60).max(60)

export const PropSchema = z.object({
  name: z.string().min(1),
  shape: z.enum(["box", "cylinder", "sphere", "cone", "plane"]),
  x: Meters, y: Meters, z: z.number().min(0).max(30).describe("altitude du centre"),
  sx: z.number().min(0.02).max(60).describe("largeur (m)"),
  sy: z.number().min(0.02).max(60).describe("profondeur (m)"),
  sz: z.number().min(0.02).max(30).describe("hauteur (m)"),
  rotationZ: z.number().min(-360).max(360).describe("degrés"),
  color: Hex,
  emissive: z.boolean().describe("source lumineuse visible : écran, néon, lampe"),
})

export const LightSchema = z.object({
  type: z.enum(["point", "area", "spot", "sun"]),
  x: Meters, y: Meters, z: z.number().min(0).max(40),
  tx: Meters.describe("point visé"), ty: Meters, tz: z.number().min(0).max(40),
  color: Hex,
  power: z.number().min(0).max(5000).describe("watts (soleil : intensité 0.5 à 10)"),
})

export const SetLayoutSchema = z.object({
  setId: z.string(),
  width: z.number().min(2).max(120),
  depth: z.number().min(2).max(120),
  height: z.number().min(2).max(40),
  interior: z.boolean().describe("true = murs et plafond, false = extérieur"),
  floorColor: Hex,
  wallColor: Hex,
  worldColor: Hex.describe("couleur du ciel / de l'ambiance"),
  worldStrength: z.number().min(0).max(3),
  props: z.array(PropSchema).max(24),
  lights: z.array(LightSchema).min(1).max(8),
})

export const CameraKeySchema = z.object({
  x: Meters, y: Meters, z: z.number().min(0.05).max(60),
  tx: Meters.describe("point regardé"), ty: Meters, tz: z.number().min(0).max(60),
  focalMm: z.number().min(10).max(200),
})

export const BlockingSchema = z.object({
  shotId: z.string(),
  camera: z.object({
    start: CameraKeySchema,
    end: CameraKeySchema.describe("identique à start si la caméra est fixe"),
  }),
  characters: z.array(
    z.object({
      characterId: z.string(),
      x: Meters, y: Meters,
      toX: Meters.describe("position en fin de plan (identique si immobile)"),
      toY: Meters,
      facingDeg: z.number().min(-360).max(360).describe("0 = regarde vers -Y (vers la caméra de face)"),
      toFacingDeg: z.number().min(-360).max(360),
      posture: z.enum(["debout", "assis", "allonge"]),
    })
  ),
})

export const StagingSchema = z.object({
  sets: z.array(SetLayoutSchema).min(1),
  shots: z.array(BlockingSchema).min(1),
})

export type SetLayout = z.infer<typeof SetLayoutSchema>
export type Blocking = z.infer<typeof BlockingSchema>
export type Staging = z.infer<typeof StagingSchema>

export const ScriptSchema = z.object({
  logline: z.string(),
  synopsis: z.string(),
  screenplay: z.string().describe("scénario rédigé, scènes et dialogues, en français"),
  twist: z.string(),
  music: z.string().describe("intention musicale et progression"),
  characters: z.array(CharacterSchema).min(1).max(6),
  sets: z.array(SetSchema).min(1).max(6),
  visualBible: VisualBibleSchema,
  sequences: z.array(SequenceSchema).min(1).max(8),
  /** Mise en place 3D, ajoutée par Claude dans un second temps. */
  staging: StagingSchema.optional(),
})

export type Character = z.infer<typeof CharacterSchema>
export type FilmSet = z.infer<typeof SetSchema>
export type Shot = z.infer<typeof ShotSchema>
export type Sequence = z.infer<typeof SequenceSchema>
export type VisualBible = z.infer<typeof VisualBibleSchema>
export type Script = z.infer<typeof ScriptSchema>

export function stagingIssues(script: Script, staging: Staging): string[] {
  const issues: string[] = []
  const sets = new Set(script.sets.map((s) => s.id))
  const chars = new Set(script.characters.map((c) => c.id))
  const shots = script.sequences.flatMap((q) => q.shots)
  for (const s of script.sets)
    if (!staging.sets.some((l) => l.setId === s.id)) issues.push(`Décor sans mise en place : ${s.id}`)
  for (const l of staging.sets) if (!sets.has(l.setId)) issues.push(`Mise en place d'un décor inconnu : ${l.setId}`)
  for (const shot of shots) {
    const b = staging.shots.find((x) => x.shotId === shot.id)
    if (!b) {
      issues.push(`Plan sans blocage : ${shot.id}`)
      continue
    }
    for (const c of b.characters) if (!chars.has(c.characterId)) issues.push(`Plan ${shot.id} : personnage inconnu ${c.characterId}`)
    for (const id of shot.characterIds)
      if (!b.characters.some((c) => c.characterId === id)) issues.push(`Plan ${shot.id} : ${id} n'est pas placé`)
  }
  return issues
}

/** Vérifie les liens internes que le schéma seul ne garantit pas. */
export function scriptIssues(script: Script): string[] {
  const issues: string[] = []
  if (script.staging) issues.push(...stagingIssues(script, script.staging))
  const chars = new Set(script.characters.map((c) => c.id))
  const sets = new Set(script.sets.map((s) => s.id))
  const shotIds = new Set<string>()
  for (const seq of script.sequences) {
    for (const shot of seq.shots) {
      if (shotIds.has(shot.id)) issues.push(`Identifiant de plan en double : ${shot.id}`)
      shotIds.add(shot.id)
      if (!sets.has(shot.setId)) issues.push(`Plan ${shot.id} : décor inconnu ${shot.setId}`)
      for (const c of shot.characterIds)
        if (!chars.has(c)) issues.push(`Plan ${shot.id} : personnage inconnu ${c}`)
    }
  }
  return issues
}

export function allShots(script: Script): Array<Shot & { sequenceId: string; index: number }> {
  let index = 0
  return script.sequences.flatMap((seq) =>
    seq.shots.map((shot) => ({ ...shot, sequenceId: seq.id, index: ++index }))
  )
}

/* ------------------------------------------------------------------ */
/* Production                                                          */
/* ------------------------------------------------------------------ */

export type AssetKind = "character" | "set" | "keyframe" | "endframe" | "video"
export type JobStatus =
  | "pending"
  | "submitting"
  | "queued"
  | "in_progress"
  | "completed"
  | "failed"
  | "nsfw"
  | "canceled"

export const TERMINAL: readonly JobStatus[] = ["completed", "failed", "nsfw", "canceled"]

export type PlanLine = {
  /** Identifiant stable de la ligne : `${kind}:${targetId}` */
  key: string
  kind: AssetKind
  targetId: string
  label: string
  model: string
  path: string
  body: Record<string, unknown>
  seconds?: number
  usd: number | null
  source: "api" | "table" | "inconnu" | "gratuit"
  provider?: "higgsfield" | "wangp" | "magnific"
  note?: string
}

export type Estimate = {
  computedAt: string
  lines: PlanLine[]
  subtotalUsd: number
  retakeMargin: number
  totalUsd: number
  eurPerUsd: number
  allFromApi: boolean
}

export type Job = {
  id: string
  /** moteur utilisé ; absent = Higgsfield (films créés avant le multi-moteur) */
  provider?: "higgsfield" | "wangp" | "magnific"
  key: string
  kind: AssetKind
  targetId: string
  attempt: number
  variant: number
  model: string
  path: string
  body: Record<string, unknown>
  idempotencyKey: string
  status: JobStatus
  requestId?: string
  estimatedUsd: number
  resultUrl?: string
  localFile?: string
  error?: string
  /** Échec écarté par l'utilisateur (« Relancer ») : le moteur crée une nouvelle tentative. */
  dismissed?: boolean
  /** Début du rendu chez le moteur (premier « en cours » observé). */
  startedAt?: string
  /** Début du calcul proprement dit (après chargement / téléchargement du modèle, WanGP). */
  workStartedAt?: string
  finishedAt?: string
  /** Avancement 0–1 et étape, quand le moteur les donne (WanGP). */
  progress?: number
  phase?: string
  step?: number
  steps?: number
  /** Image chargée par l'utilisateur (aucun moteur, aucun coût) ; nom du fichier d'origine. */
  imported?: { name: string; replaced?: string }
  createdAt: string
  updatedAt: string
}

/** La production a-t-elle commencé ? (les images chargées par l'utilisateur ne comptent pas) */
export function productionStarted(project: { jobs: Job[] }): boolean {
  return project.jobs.some((j) => !j.imported)
}

export type Validation = {
  kind: "scenario" | "budget" | "refus-scenario"
  at: string
  note: string
  snapshot?: { budgetMaxUsd?: number; estimateUsd?: number; shots?: number }
}

export type SpendEntry = { jobId: string; usd: number; at: string; label: string }

export type ExportVersion = {
  id: string
  at: string
  file: string
  kind: "film" | "pack"
  shots: number
  durationSec: number
}

/* ------------------------------------------------------------------ */
/* Voix et pistes audio (timeline)                                     */
/* ------------------------------------------------------------------ */

export const AUDIO_TRACKS = ["dialogues", "voixoff", "ambiance", "musique"] as const
export type AudioTrackId = (typeof AUDIO_TRACKS)[number]
export const AUDIO_TRACK_LABELS: Record<AudioTrackId, { code: string; name: string }> = {
  dialogues: { code: "A1", name: "Dialogues" },
  voixoff: { code: "A2", name: "Voix off" },
  ambiance: { code: "A3", name: "Ambiance" },
  musique: { code: "A4", name: "Musique" },
}
/** Locuteur de la voix off. */
export const NARRATOR = "narrateur"

/** Voix d'un personnage : une voix VoiceStudio existante, ou une voix « sur mesure » décrite par des étiquettes. */
export type VoiceCast = {
  /** id ou nom d'un profil VoiceStudio (voix clonée), ou « default » */
  voice?: string
  /** étiquettes de voix sur mesure (anglais, séparées par des virgules : « female, young adult, low pitch ») */
  design?: string
  /** consignes libres (prises en compte par les moteurs qui les comprennent) */
  notes?: string
  /** 0.5 à 2 */
  speed?: number
  /** graine fixe : la même voix sur mesure d'une réplique à l'autre */
  seed?: number
}

export type AudioClip = {
  id: string
  track: AudioTrackId
  /** Plan auquel le clip est accroché : il le suit quand on réordonne le montage. null = position absolue. */
  shotId: string | null
  /** Début du clip en secondes, depuis le début du plan (ou du film si shotId est null). */
  offset: number
  /** Fichier dans studio-media/<film>/ */
  file: string
  /** Durée du fichier source (s) */
  duration: number
  /** Secondes coupées au début / à la fin du fichier */
  trimIn: number
  trimOut: number
  /** Gain linéaire (1 = 0 dB, 2 = +6 dB) */
  volume: number
  fadeIn: number
  fadeOut: number
  label: string
  source: "voicestudio" | "import"
  /** Réplique d'origine (voix générées) */
  line?: { key: string; text: string; speaker: string }
  createdAt: string
}

export type AudioTrackMix = { volume: number; muted: boolean; solo: boolean; locked?: boolean }
export type AudioMix = {
  /** Son d'origine des vidéos (V1) */
  original: AudioTrackMix
  tracks: Record<AudioTrackId, AudioTrackMix>
}

export function defaultAudioMix(): AudioMix {
  const t = (): AudioTrackMix => ({ volume: 1, muted: false, solo: false })
  return { original: t(), tracks: { dialogues: t(), voixoff: t(), ambiance: t(), musique: t() } }
}

export function audioMixOf(project: { audioMix?: AudioMix }): AudioMix {
  const base = defaultAudioMix()
  const m = project.audioMix
  if (!m) return base
  return {
    original: { ...base.original, ...m.original },
    tracks: Object.fromEntries(AUDIO_TRACKS.map((t) => [t, { ...base.tracks[t], ...m.tracks?.[t] }])) as AudioMix["tracks"],
  }
}

/** Gain effectif d'une piste (0 si coupée, ou si une autre piste est en solo). */
export function trackGain(mix: AudioMix, track: AudioTrackId | "original"): number {
  const all = [mix.original, ...AUDIO_TRACKS.map((t) => mix.tracks[t])]
  const anySolo = all.some((t) => t.solo)
  const t = track === "original" ? mix.original : mix.tracks[track]
  if (t.muted || (anySolo && !t.solo)) return 0
  return t.volume
}

/** Durée utile d'un clip (après coupes). */
export function clipLength(c: Pick<AudioClip, "duration" | "trimIn" | "trimOut">): number {
  return Math.max(0, c.duration - c.trimIn - c.trimOut)
}

export const RENDER_MODES = ["restyle", "images"] as const
export type RenderMode = (typeof RENDER_MODES)[number]
export const RENDER_MODE_LABELS: Record<RenderMode, string> = {
  restyle: "Re-rendu de l'animatic Blender",
  images: "Images de début / fin Blender → vidéo",
}

/** Prévisualisation Blender (locale, gratuite). Fichiers dans studio-media/<film>/. */
export type PrevisTool = "blender" | "unreal"
export type PrevisShot = { first: string; last: string; animatic: string; frames: number; renderedAt: string }
export type Previs = {
  status: "idle" | "running" | "done" | "failed"
  startedAt?: string
  finishedAt?: string
  progress?: { done: number; total: number; label: string }
  error?: string
  engine?: string
  blenderVersion?: string
  /** logiciel 3D utilisé pour ce rendu */
  tool?: PrevisTool
  /** « Blender 4.2 », « Unreal 5.4 » */
  toolLabel?: string
  blendFile?: string
  scriptFile?: string
  /** Empreinte de la mise en place rendue (pour détecter un rendu périmé). */
  stagingHash?: string
  shots: Record<string, PrevisShot>
}

export type FilmStatus =
  | "brouillon"
  | "scenario"
  | "scenario_valide"
  | "budget_valide"
  | "production"
  | "pause"
  | "montage"
  | "termine"

export const STATUS_LABELS: Record<FilmStatus, string> = {
  brouillon: "Brouillon",
  scenario: "Scénario à valider",
  scenario_valide: "Scénario validé",
  budget_valide: "Budget validé",
  production: "En production",
  pause: "Production en pause",
  montage: "Montage",
  termine: "Terminé",
}

export type FilmProject = {
  id: string
  createdAt: string
  updatedAt: string
  status: FilmStatus
  brief: Brief
  script: Script | null
  scriptHistory: Array<{ at: string; script: Script }>
  estimate: Estimate | null
  validations: Validation[]
  jobs: Job[]
  spend: SpendEntry[]
  /** Modèle vidéo choisi par plan (shotId -> id du catalogue) */
  videoModels: Record<string, string>
  /** Façon dont le moteur vidéo transforme la prévisualisation Blender (défaut selon la qualité). */
  renderMode?: RenderMode
  /** Moteurs de génération par étape (défaut : Higgsfield partout). */
  engines?: { images: "higgsfield" | "wangp" | "magnific"; video: "higgsfield" | "wangp" | "magnific"; imageModel?: string }
  previs?: Previs
  /** Logiciel 3D de la prévisualisation (Blender par défaut). */
  previsTool?: PrevisTool
  /**
   * Étapes facultatives passées par l'utilisateur :
   * - previs : pas de scènes 3D Blender (images clés générées d'après le découpage seul, mode « images ») ;
   * - references : pas d'images de référence des personnages et décors.
   */
  skips?: { previs?: boolean; references?: boolean }
  /** Crédits épuisés chez un moteur payant : finir automatiquement avec WanGP (local). */
  localFallback?: boolean
  /** false : pas d'image de fin, la vidéo part de l'image de début seule. */
  endFrames?: boolean
  /** Motif de la pause, quand il appelle une action précise (crédits épuisés…). */
  pauseCode?: "credits"
  /** Fichiers locaux envoyés chez Higgsfield : nom de fichier -> URL publique */
  uploads?: Record<string, { url: string; at: string }>
  /** Variante retenue par plan (shotId -> jobId) */
  selections: Record<string, string>
  /** Ordre de montage (ids de plans) ; vide = ordre du scénario */
  cutOrder: string[]
  exports: ExportVersion[]
  /** Voix des personnages (id de personnage ou « narrateur » -> réglages VoiceStudio). */
  voiceCast?: Record<string, VoiceCast>
  /** Corrections de répliques à dire (clé de réplique -> locuteur ou texte modifié), sans toucher au scénario. */
  voiceLines?: Record<string, { speaker?: string; text?: string }>
  /** Clips audio posés sur la timeline (voix, ambiance, musique). */
  audioClips?: AudioClip[]
  /** Réglages des pistes de la timeline. */
  audioMix?: AudioMix
  pauseReason?: string
  log: Array<{ at: string; level: "info" | "alerte" | "erreur"; message: string }>
}
