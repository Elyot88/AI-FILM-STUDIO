@AGENTS.md

# AI FILM STUDIO — notes pour Claude Code

Studio web de courts-métrages IA (30–60 s) construit sur le template officiel
Higgsfield Studio (Next.js 16, Tailwind v4, shadcn/Base UI).
Pipeline : Claude (scénario + mise en place 3D) → Blender (prévisualisation locale,
gratuite) → moteur de rendu final au choix, par étape (images / vidéo) :
Higgsfield (cloud), WanGP (local, gratuit) ou Magnific (cloud), guidé par les rendus Blender. Interface en français, thème sombre.
Cible : Windows 11 + PowerShell + pnpm (scripts `.bat` à la racine).

## Carte du code

| Zone | Rôle |
| --- | --- |
| `app/page.tsx` | Tableau de bord |
| `app/films/nouveau`, `app/films/[id]` | Création, espace de travail (`?espace=projet|scenario|direction|scenes3d|production|montage`) |
| `app/studio` | Studio natif du template (génération libre) — ne pas supprimer |
| `app/parametres` | Clé Higgsfield (cookie httpOnly du template) + état des services |
| `app/actions/film.ts` | Toutes les actions serveur du film |
| `app/api/film-media/[project]/[file]` | Sert médias et exports (Range, chemins vérifiés) |
| `lib/film/schema.ts` | Types + schémas zod (brief, scénario, jobs, validations) |
| `lib/film/claude.ts` | Scénario, réécriture de séquence, mise en place 3D (`stageScript`) ; sortie forcée par outil + validation zod, 1 correction automatique |
| `blender/ai_film_studio.py` | Script Blender (bpy) : construit décors/mannequins/caméras animées par plan (scènes `PLAN_<id>`), enregistre le .blend, rend les PNG. Testé avec Blender 5.0 |
| `lib/film/blender.ts` | Détection de Blender (Windows), job.json, lancement sans interface, progression, encodage animatic (FFmpeg), ouverture du .blend |
| `lib/film/uploads.ts` | Envoi des rendus Blender vers le stockage Higgsfield (URL signée), mis en cache par fichier |
| `lib/film/providers/` | Moteurs de génération. `catalog.ts` (infos et modèles, côté client), `types.ts` (interface `Provider` : check, prepare, estimate, submit, poll, cancel), `higgsfield.ts`, `wangp.ts`, `magnific.ts`, `media-io.ts` |
| `wangp/studio_wangp_worker.py` | Pont WanGP : processus Python persistant sur l'API officielle `shared/api.py` (init, get_default_settings, submit_task) ; protocole JSON lignes stdin/stdout |
| `lib/film/plan.ts` | Tâches neutres (`GenTask` : texte, médias Blender, références) par élément ; choix des moteurs (`project.engines`) et modèles ; modes `restyle` et `images` |
| `lib/film/budget.ts` | Estimation via `POST /estimate/<modèle>` (repli : `pricing.ts`, indicatif) |
| `lib/film/production.ts` | Moteur de production (voir garanties en tête du fichier) |
| `lib/film/export.ts` | FFmpeg (spawn + tableau d'arguments), pack ZIP + EDL CMX3600 |
| `lib/film/store.ts` | Supabase (REST, table `film_projects`) ou fichiers `studio-data/` ; `mutateProject` sérialise les écritures |
| `components/film/*` | Interface (classes `fs-*` dans `styles/film.css`) |

Ajouts au template : `generation/platform.ts` accepte une `Idempotency-Key` et expose `estimate()`.
`components/studio/sidebar.tsx` a un lien retour vers le studio de films.

## Conventions 3D

Mètres, Z vers le haut, sol à z = 0, décor centré sur l'origine, +Y = fond du décor,
personnage orienté à 0° = regarde vers -Y. Schémas : `StagingSchema` dans `lib/film/schema.ts`.
Le connecteur MCP Blender (s'il est relié à Claude) peut ouvrir `studio-media/<film>/blender/<film>.blend`
et retoucher les scènes `PLAN_<id>` ; ensuite « Re-rendre depuis le .blend » dans l'appli.

## Moteurs

- Higgsfield : devis `/estimate`, `Idempotency-Key`, rendus locaux envoyés par URL signée.
- WanGP : flags d'après `docs/SETTINGS.md` de WanGP — images `image_mode: 1` + `image_refs` + `KI` ;
  LTX Layout to Render `video_prompt_type: "VGI"` + `video_guide` (animatic) + `image_refs` ;
  image→vidéo `image_prompt_type: "S"/"SE"` + `image_start`/`image_end`. Afficher que WanGP (DeepBeepMeep) est utilisé.
- Magnific : `x-magnific-api-key`, POST `/v1/ai/<famille>/<modèle>` puis GET `…/<task_id>` ; Flux 2 Pro en base64
  (résolu à l'envoi, pas stocké), Wan 2.7 avec URL publiques. Pas de devis ni d'idempotence : jamais de renvoi automatique.

## Règles non négociables

- Aucune génération sans validation 1 (scénario), prévisualisation Blender complète et validation 2 (budget) ;
  aucune génération sur un moteur payant (Higgsfield, Magnific) sans `STUDIO_PAID_GENERATION_ENABLED=true`. Modifier le scénario, la qualité, le son ou un modèle annule les validations.
- Estimation officielle juste avant chaque soumission ; refus si dépensé + réservé + estimation > plafond.
- `Idempotency-Key` enregistrée avant l'appel réseau ; les reprises réutilisent la même clé.
- Premier échec (`failed`/`nsfw`) = pause de toute la production. Les échecs ne sont pas facturés.
- Ne simule jamais une génération dans le code livré. Pour tester sans dépenser, pointe
  `HF_API_BASE_URL` vers un serveur factice local, jamais dans le code de l'appli.
- Clés : Higgsfield dans le cookie du template, Anthropic/Supabase dans `.env.local`, rien côté client.

## Commandes

`pnpm dev` · `pnpm build` · `pnpm exec tsc --noEmit` · `pnpm exec eslint app components/film lib/film`

## Limites connues

- Pas d'endpoint de solde documenté : le tableau de bord montre la consommation enregistrée et renvoie vers open.higgsfield.ai.
- Coût enregistré = estimation officielle juste avant soumission (l'API ne renvoie pas le montant facturé).
- Le moteur tourne dans le processus Next : fermer la fenêtre suspend la production ; « Reprendre » la relance sans double soumission.
- Studio natif du template encore en anglais.
