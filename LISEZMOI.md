# AI FILM STUDIO

Studio web de production de courts-métrages IA (30 à 60 s), en trois étages :

1. **Claude** écrit le film et sa mise en place 3D (décors, lumières, personnages, caméras).
2. **Blender** (ou **Unreal Engine**, au choix) construit chaque plan et rend une prévisualisation, sur ton PC, gratuitement.
3. **Le moteur de rendu de ton choix** produit le rendu final photoréaliste à partir de ces images :
    - **Higgsfield** (cloud, devis exact avant chaque génération),
    - **WanGP en local** (gratuit, sur ta carte graphique),
    - **Magnific** (cloud, crédits).

Tu règles le cadrage, la focale et le rythme dans Blender ou Unreal sans rien dépenser. Le rendu final n'est lancé qu'une fois la mise en scène validée.

## Le dossier « AI FILM STUDIO » du Bureau

| Dans le dossier | À quoi ça sert |
| --- | --- |
| **Lancer AI FILM STUDIO** | Démarre le studio et l'ouvre dans le navigateur (http://localhost:3210) |
| **Mode d'emploi** | Ce guide, en page web |
| **Installer WanGP** | Installe la génération locale gratuite (aussi possible depuis le studio) |
| **Installer VoiceStudio** | Installe les voix locales (aussi possible depuis le studio) |
| **Installer Unreal Engine** | Ouvre le lanceur Epic Games sur la page d'installation d'Unreal (aussi possible depuis le studio) |
| **Recompiler (après une mise à jour)** | Arrête le studio et recompile le code |
| **Mes films exportés** | Les films montés et les packs DaVinci |
| `programme\` | Le studio lui-même (code, films, images, vidéos, réglages `.env.local`) |

Pour ranger une ancienne installation de cette façon, double-clique **RANGER-SUR-LE-BUREAU.bat** dans le dossier du programme (ferme d'abord les éditeurs ouverts sur ce dossier, comme VS Code).

## Installation sous Windows (une fois)

1. Installe **Blender 4.2 ou plus récent** depuis https://www.blender.org/download/ (dossier par défaut), ou **Unreal Engine 5** (bouton **Installer Unreal Engine** du studio, ou **INSTALLER-UNREAL.bat**).
2. Décompresse le paquet n'importe où (Téléchargements, par exemple).
3. Double-clique sur **INSTALLER.bat**. Il crée le dossier **AI FILM STUDIO** sur le Bureau (programme dans `programme\`, raccourcis, mode d'emploi, icône), installe si besoin Node.js, pnpm, FFmpeg et Blender (winget), les dépendances, crée `.env.local` et compile le studio. Le dossier décompressé ne sert plus ensuite : tu peux le supprimer.
   Si un studio est déjà installé dans `Bureau\AI FILM STUDIO`, il n'est pas touché : l'installation se fait alors dans le dossier décompressé. Pour installer volontairement ailleurs : `INSTALLER.bat -SurPlace` dans le dossier voulu.
4. Ouvre `programme\.env.local` et renseigne `ANTHROPIC_API_KEY` (console.anthropic.com).
5. Lance le studio : dossier **AI FILM STUDIO** du Bureau → **Lancer AI FILM STUDIO** (http://localhost:3210).

**Installer sur un autre PC :** pars de ce paquet propre, pas d'une copie du dossier du Bureau. Ce dossier contient tes clés API (`.env.local`), tes films et des dépendances liées aux chemins de ce PC. Pour reprendre un film, utilise ses sauvegardes (« Importer une sauvegarde » dans le tableau de bord).
6. Selon les moteurs que tu utilises :
   - **Higgsfield :** Paramètres → Connecter la clé API (https://open.higgsfield.ai/api-keys).
   - **WanGP :** Paramètres → **Installer WanGP** (ou **INSTALLER-WANGP.bat**). Déjà installé dans `C:\Users\<toi>\Wan2GP` : rien à faire (sinon `STUDIO_WANGP_DIR` dans `.env.local`).
   - **Magnific :** `MAGNIFIC_API_KEY` dans `.env.local` (offres Business et Enterprise).

Après chaque modification de `.env.local`, ferme la fenêtre du studio et relance-le.

Après une mise à jour du code, double-clique sur **RECOMPILER.bat** : il arrête le studio ouvert,
recompile, puis il suffit de relancer. Si le lanceur trouve encore un studio d'une ancienne compilation
(page blanche dans le navigateur), il l'arrête et redémarre le bon tout seul.

## Le parcours

| Espace | Ce qui s'y passe | Coût |
| --- | --- | --- |
| 01 Project Studio | Fiche du film : idée, durée, format, style, qualité, son, budget max | 0 |
| 02 Script & Storyboard | Claude écrit le scénario, le découpage et la mise en place 3D. Tu modifies, puis **Validation 1** | Claude uniquement |
| 03 Visual Direction | Bible visuelle, personnages, décors, cadrages, prompts | 0 |
| 04 Scènes 3D | Blender ou Unreal Engine construit et rend chaque plan (animatic + images de début et de fin). Tu peux ouvrir la scène, retoucher, puis re-rendre | 0, local |
| 05 Production | Choix du rendu final, estimation par l'API Higgsfield, **Validation 2**, puis production automatique | Higgsfield |
| 06 Final Cut | Variantes, ordre, lecture, export MP4 (FFmpeg), pack ZIP + EDL pour DaVinci Resolve | Variantes seulement |

### Retoucher une scène dans Blender

1. **Scènes 3D → Ouvrir dans Blender** : le fichier contient une scène `PLAN_<id>` par plan.
2. Déplace la caméra, la cible `VISEE_<id>`, les objets ou les lumières, puis enregistre (Ctrl+S).
3. **Re-rendre depuis le .blend** : tes retouches sont gardées. « Reconstruire » repart de la mise en place de Claude.

**Brouillon rapide** (Workbench) rend presque instantanément. **Éclairé** (EEVEE) montre les lumières.

### Unreal Engine à la place de Blender

- **Choisir :** espace 04, sélecteur **Blender / Unreal Engine** (en haut à droite). Le choix vaut pour ce film. Unreal Engine 5 est détecté tout seul (lanceur Epic Games, par exemple `C:\Program Files\Epic Games\UE_5.4`), sinon `STUDIO_UNREAL_PATH` dans `.env.local`.
- **Installer depuis le studio :** si Unreal n'est pas sur le PC, choisis quand même **Unreal Engine** : la page propose **Installer Unreal Engine** (aussi dans Paramètres). Une fenêtre installe le lanceur Epic Games si besoin (winget) puis l'ouvre sur **Unreal Engine › Bibliothèque**. Là, connecte-toi (compte Epic gratuit), clique le **+** à côté de « Versions du moteur », choisis la version la plus récente (5.4 minimum) et installe-la dans le dossier proposé (40 à 60 Go). Cette dernière étape se fait forcément dans le lanceur. Le studio revérifie chaque minute et détecte Unreal à la fin, sans redémarrage (ou **Vérifier à nouveau**).
- **Dossier `UE_5.x` mais « pas installé » ?** Un dossier `Epic Games\UE_5.x` qui ne contient que `Engine\Plugins` (plugins Fab ou RealityScan, restes d'une désinstallation) n'est pas un moteur : il manque `UnrealEditor.exe`. Le studio le signale et propose l'installation.
- **Ce qu'il fait :** la même mise en place que Blender (décors, lumières, personnages en volumes simples, caméras animées). Unreal crée un niveau `L_<plan>` et une séquence `SEQ_<plan>` par plan dans `Content\AIFilmStudio\Plans`, puis les rend avec **Movie Render Queue**. Les images rendues servent exactement comme celles de Blender.
- **Pendant le rendu :** l'éditeur Unreal s'ouvre puis se ferme tout seul à la fin : ne le ferme pas. Le bouton **Arrêter** le ferme si besoin. Au premier lancement, Unreal compile ses shaders (5 à 30 minutes) ; ensuite c'est beaucoup plus rapide.
- **Retoucher :** **Ouvrir dans Unreal**, modifie caméras, objets ou lumières dans les niveaux et séquences, enregistre tout (Ctrl+Maj+S), ferme Unreal, puis **Re-rendre depuis le projet Unreal**. **Reconstruire** repart de la mise en place de Claude.
- **Où :** le projet Unreal du film est dans `studio-media\<film>\unreal\AIFilmStudio.uproject`, avec le script `ai_film_studio_ue.py` et `job.json`.

### Choisir les moteurs (espace Production)

Deux choix séparés : un moteur pour les **images** (références des personnages et décors, images de début et de fin peintes d'après Blender) et un moteur pour la **vidéo**. Tu peux les combiner, par exemple les images sur Higgsfield et la vidéo en local avec WanGP.

| Moteur | Coût | Re-rendu de l'animatic | Images début / fin | Remarques |
| --- | --- | --- | --- | --- |
| Higgsfield | Devis exact | Seedance 2.5 Edit | Kling 3 (début + fin) | Balance prépayée en dollars |
| WanGP (local) | Gratuit | LTX 2.5 Layout to Render | Wan 2.1 I2V, FLF2V 720p, Wan 2.2, LTX 2.5 | Modèles téléchargés au premier usage (plusieurs Go) |
| Magnific | Indicatif (crédits) | Non | Wan 2.7 (début + fin) | Images : Flux 2 Pro. Vidéo : images publiques obligatoires |

**Installer WanGP et ses modèles depuis le studio.** Si WanGP n'est pas sur le PC, **Installer WanGP** (Paramètres, ou espace 05 quand WanGP est choisi) ouvre une fenêtre qui le télécharge depuis GitHub et lance son installation automatique officielle (10 à 30 minutes). Ensuite, chaque modèle est marqué « téléchargé » ou « à télécharger » : **Télécharger maintenant** le récupère tout de suite, pour que le premier plan ne commence pas par plusieurs Go d'attente. Sans ça, il se télécharge de toute façon au premier plan qui l'utilise.

**WanGP en local.** Le studio ouvre un processus Python qui garde WanGP chargé en mémoire et traite les plans un par un. Les réglages fins de chaque modèle viennent de WanGP lui-même ; le studio fournit seulement le texte, les images, la vidéo guide, la résolution et la durée. Une génération vidéo prend plusieurs minutes par plan. Si le studio redémarre en pleine génération, relance le plan : c'est gratuit.
La génération locale utilise **WanGP**, de DeepBeepMeep (https://github.com/deepbeepmeep/Wan2GP), selon ses conditions d'utilisation.

**Magnific.** L'API ne fournit pas de devis ni de clé d'idempotence. Les coûts affichés sont donc indicatifs. Après une erreur réseau pendant un envoi, le studio ne renvoie jamais automatiquement : il te demande de vérifier ton tableau de bord Magnific avant de relancer.

### Deux façons de faire le rendu final

- **Re-rendu de l'animatic** (défaut en Cinéma) : la vidéo Blender est transformée en photoréaliste, caméra, timing et blocage conservés au plus près. Avec Seedance 2.5 Edit (Higgsfield) ou LTX Layout to Render (WanGP).
- **Images de début et de fin** (défaut en Économique et Premium) : les images Blender sont d'abord peintes en photoréaliste, puis le modèle vidéo anime entre elles.

### Aller plus vite

- **Directement dans Blender :** sur la fiche d'un nouveau film, « Créer et aller à Blender » (ou, dans l'espace Scènes 3D, « Écrire et construire dans Blender »). Claude écrit le scénario et la mise en place, puis Blender construit et rend tous les plans, sans passer par la relecture ni la direction visuelle. Rien n'est payé chez un moteur d'images ; la relecture et les validations se font ensuite.
- **Étapes facultatives** (espace 01, encadré « Parcours », ou en haut des espaces 03 et 04) :
  - *Scènes 3D · Blender* : les images de début et de fin sont générées d'après le découpage seul (mode « images de début / fin »). Plus rapide, cadrage moins fidèle.
  - *Images de référence des personnages et décors* : moins cher, ressemblance d'un plan à l'autre moins fiable.
- Les deux validations (scénario, puis budget) restent obligatoires avant toute génération.

### Temps restant

- **Avant de lancer :** dans l'espace 05, la durée de génération estimée s'affiche à côté du budget.
- **Pendant la production :** « Temps restant estimé » donne l'heure de fin prévue. Pour le plan en cours chez WanGP, tu vois l'étape, le pourcentage et le temps restant.
- **Mesures :** chaque plan terminé enregistre sa durée réelle sur ce PC (`studio-data\durees.json`). Les estimations suivantes se basent sur ces mesures. Sans mesure, le studio part d'une valeur par défaut et indique « estimation grossière ».

### Tes propres images

- **Où :** « Charger mon image » se trouve sur chaque personnage et chaque décor (espace 03), et sur l'image de début de chaque plan (colonne « Image de début » de l'espace 03, et galerie de l'espace 05). Les images de fin se chargent aussi dans la galerie de l'espace 05, quand le modèle vidéo en utilise.
- **Formats :** PNG, JPEG ou WebP, 30 Mo maximum.
- **À la place de la génération :** ton image remplace la génération, ne coûte rien et sort de l'estimation. La production s'en sert exactement comme d'une image générée (référence d'identité, image de départ de la vidéo).
- **Sans Blender :** pour un plan dont tu fournis les images, le rendu Blender n'est plus nécessaire en mode « images de début / fin ».
- **Retirer :** l'élément est de nouveau généré, ou l'image générée qu'il remplaçait revient (rien n'est refacturé).
- **Plan déjà fait :** si la vidéo du plan existe déjà, elle n'est pas refaite. Demande une variante dans le Final Cut.

### Crédits épuisés : finir avec WanGP

- Si Higgsfield ou Magnific refuse une génération faute de crédits, la production se met en pause avec le motif « crédits épuisés ». Rien n'est perdu : ce qui est déjà généré est gardé.
- Dans l'espace 05, l'encadré **Terminer avec WanGP** propose de passer les images et/ou les vidéos restantes sur WanGP (local, gratuit), avec le modèle de ton choix. Chaque modèle est marqué « déjà téléchargé » ou « à télécharger ». Les modèles à télécharger font plusieurs Go et WanGP les récupère au premier usage. Le bouton **Basculer sur WanGP et reprendre** relance la production.
- Si seules les vidéos passent en local, elles partent de l'image de début seule : aucune image de fin supplémentaire n'est demandée au moteur payant.
- Option **Si les crédits sont épuisés, finir automatiquement avec WanGP** (encadré « Moteurs de génération ») : la bascule se fait toute seule, mais uniquement avec des modèles déjà téléchargés. S'il en manque un, la production se met en pause et tu choisis.
- La validation du budget reste valable : avec WanGP, la suite ne coûte plus rien.

### Voix (VoiceStudio) et timeline

- **VoiceStudio** est un studio de voix gratuit qui tourne sur ce PC (github.com/debpalash/VoiceStudio) : voix sur mesure, voix clonée à partir d'un enregistrement, plusieurs langues. Le studio s'y connecte tout seul sur `http://127.0.0.1:3900` dès que l'application VoiceStudio est ouverte.
- **Installer :** espace 06, section **Voix** → **Installer VoiceStudio** (ou double-clic sur `INSTALLER-VOICESTUDIO.bat`). Ça lance l'installateur officiel (`irm https://voicestudio.sh/install.ps1 | iex`), qui vérifie l'empreinte du fichier téléchargé. Au premier lancement, VoiceStudio télécharge ses modèles de voix (plusieurs Go). Ensuite, **Ouvrir VoiceStudio** le démarre depuis le studio. Si tu as plutôt les sources de VoiceStudio (dossier `%USERPROFILE%\voicestudio`), **Ouvrir VoiceStudio** lance `bun run dev` dans une fenêtre.
- **Distribution des voix :** une carte par personnage (et le narrateur s'il y a de la voix off). Le studio propose d'office une voix sur mesure d'après la fiche du personnage (genre, âge). Tu peux la régler (genre, âge, hauteur, chuchotée, débit), tirer **Autre voix**, ou choisir une voix enregistrée dans VoiceStudio (par exemple ta voix clonée, créée dans l'onglet Clone de VoiceStudio). **Écouter** fait dire sa première réplique sans rien poser sur la timeline.
- **Répliques :** le studio lit les dialogues et la voix off de chaque plan (« Nom : réplique » quand plusieurs personnages parlent). Tu peux corriger qui parle ou le texte à dire sans toucher au scénario validé. Les indications entre parenthèses, comme « (bas) », ne sont pas lues : elles servent de consigne de jeu.
- **Générer :** **Générer toutes les voix** (ou une réplique avec **Générer**). Chaque voix est posée automatiquement sur son plan : piste A1 pour les dialogues, A2 pour la voix off, 0,3 s après le début du plan, les répliques d'un même plan à la suite. **Refaire** une réplique garde sa place, son volume et ses fondus. C'est local et gratuit : le budget n'est pas touché.
- **Timeline (comme After Effects) :** V1 = les plans montés, A1 dialogues, A2 voix off, A3 ambiance, A4 musique. Glisse un clip pour le déplacer (verticalement pour changer de piste), tire ses bords pour le couper, les coins du haut règlent les fondus. Par piste : muet, solo, verrou, volume. Le magnétisme cale les clips sur les plans, la tête de lecture et les autres clips (Alt pour l'ignorer). Lecture synchronisée vidéo + voix dans le moniteur.
- **Raccourcis :** Espace lecture/pause · ←/→ image par image (Maj : 1 s) · Pg↑/Pg↓ plan précédent/suivant · Alt+←/→ décaler le clip · [ et ] caler le clip sur la tête de lecture · Alt+[ et Alt+] couper · Ctrl+Maj+D scinder · Ctrl+D dupliquer · Suppr · Ctrl+Z / Ctrl+Maj+Z · +/− ou Ctrl+molette pour le zoom. La liste est sous l'icône clavier.
- **Accroche :** une voix « suit son plan » : si tu changes l'ordre des plans, elle se déplace avec. La musique importée a une position fixe dans le film (réglable dans l'inspecteur du clip).
- **Tes sons :** le bouton **+** d'une piste importe un fichier (WAV, MP3, OGG, FLAC, M4A) à la tête de lecture, ou glisse le fichier directement sur la piste.
- **Export :** **Exporter le film** mixe le son des vidéos (piste V1) et les pistes A1 à A4 avec leurs volumes, coupes et fondus. Le pack ZIP contient en plus chaque clip audio, `pistes-audio.txt` (positions en timecode) et `audio/mix-voix-et-pistes.wav` à poser au début de la timeline DaVinci.
- **Licence :** VoiceStudio est sous AGPL-3.0, et les voix du modèle OmniVoice par défaut sont réservées à un usage non commercial (CC BY-NC). Pour un film commercial, choisis dans VoiceStudio un moteur dont la licence le permet.

### Sauvegardes

- Bouton **Sauvegarder** en haut de chaque espace, dès la création du film. La liste est dans l'espace 01 : **Restaurer** (tant que la production n'a pas commencé), **Nouveau film** (copie à partir de la sauvegarde), **Télécharger**.
- Le studio sauvegarde aussi tout seul : à la création, quand Claude écrit le scénario ou la mise en place, à chaque validation et avant chaque restauration.
- Les sauvegardes sont dans `studio-data\sauvegardes\` et restent même si le film est supprimé. Une sauvegarde téléchargée se réimporte avec **Importer une sauvegarde** (tableau de bord ou nouveau film), sur ce PC ou un autre. Les images et vidéos ne sont pas incluses (elles restent dans `studio-media`).
- La fiche d'un nouveau film est gardée dans le navigateur pendant la saisie : si le studio redémarre, « Reprendre » la restitue.

## Sécurités budgétaires

- **Mode sans dépense par défaut.** Rien ne part chez Higgsfield ou Magnific tant que `.env.local` ne contient pas
  `STUDIO_PAID_GENERATION_ENABLED=true`. WanGP en local n'est pas concerné.
- **Deux validations.** Modifier le scénario, la mise en place, les rendus Blender, la qualité, le mode ou un modèle annule la validation du budget.
- **Coût vérifié avant chaque soumission** : devis Higgsfield, 0 $ en local, prix indicatif Magnific. Le studio s'arrête si la génération suivante ferait dépasser le budget maximum.
- **Pas de double facturation.** Chaque soumission porte une clé enregistrée avant l'envoi : Higgsfield la reconnaît en cas de nouvel essai. Pour Magnific, qui n'en a pas, aucun renvoi automatique. Un rendu Blender n'est envoyé qu'une fois.
- **Arrêt au premier échec.** Les échecs ne sont pas facturés par Higgsfield. Tu relances le plan d'un clic.
- **Arrêter** annule réellement les tâches encore en file d'attente.

Garde la fenêtre du studio ouverte pendant un rendu Blender ou une production.

## Réglages (`.env.local`)

| Variable | Rôle |
| --- | --- |
| `STUDIO_BLENDER_PATH` | Chemin de `blender.exe` si la détection automatique échoue |
| `STUDIO_BLENDER_ENGINE` | `eevee` (défaut), `workbench` ou `cycles` |
| `STUDIO_PREVIS_FPS` / `STUDIO_PREVIS_SCALE` | Images par seconde (6 à 30) et échelle en % de l'animatic |
| `STUDIO_FFMPEG_PATH` | Chemin de `ffmpeg.exe` s'il n'est pas dans le PATH |
| `STUDIO_UNREAL_PATH` | Chemin de `UnrealEditor.exe` (ou du dossier `UE_5.x`) si Unreal n'est pas détecté |
| `STUDIO_WANGP_DIR` / `STUDIO_WANGP_PYTHON` | Dossier de WanGP (contenant `wgp.py`) et son Python (par défaut `env_venv\Scripts\python.exe`) |
| `MAGNIFIC_API_KEY` | Clé de l'API Magnific |
| `VOICESTUDIO_URL` | Adresse de VoiceStudio si ce n'est pas `http://127.0.0.1:3900` |
| `VOICESTUDIO_API_KEY` / `VOICESTUDIO_EXE` | Clé (seulement si VoiceStudio tourne sur une autre machine) et chemin de `VoiceStudio.exe` s'il n'est pas détecté |
| `VOICESTUDIO_DIR` | Dossier des sources de VoiceStudio (git clone), lancées avec `bun run dev` ; par défaut `%USERPROFILE%\voicestudio` |
| `NEXT_PUBLIC_SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY` | Stockage Supabase (sinon `studio-data\`) ; table : `supabase\schema.sql` |

## Dossiers

- `studio-media\<film>\blender\` : le `.blend`, `job.json`, le script et les images rendues par Blender
- `studio-media\<film>\unreal\` : le projet Unreal du film (niveaux, séquences, rendus Movie Render Queue)
- `studio-media\` : toutes les images et vidéos (animatics, rendus Higgsfield)
- `exports\` : films montés et packs de séquences
- `studio-data\` : films (si pas de Supabase)

## Claude et le connecteur Blender

Si Claude est relié à ton Blender (connecteur MCP Blender), il peut ouvrir le `.blend` d'un film et retoucher une scène à ta demande. Le script `blender\ai_film_studio.py` et le `job.json` du film suffisent pour reconstruire les scènes à la main :
`blender -b --factory-startup -P blender\ai_film_studio.py -- studio-media\<film>\blender\job.json`

## Faire évoluer le studio avec Claude Code

`CLAUDE.md` décrit l'architecture et les règles. Pour développer : **MODE-DEVELOPPEMENT.bat**,
puis **RECOMPILER.bat** avant de revenir à **LANCER-STUDIO.bat**.
