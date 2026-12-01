<p align="center">
  <img src="public/studio-icon.png" alt="Logo AI FILM STUDIO" width="150">
</p>

<h1 align="center">AI FILM STUDIO</h1>

<p align="center">
  <b>Ton studio de cinéma IA, de l'idée au film.</b><br>
  Claude écrit · Blender ou Unreal Engine met en scène · l'IA tourne · tu montes.
</p>

<p align="center">
  <b>Windows 10 et 11 uniquement, pour le moment.</b>
</p>

<p align="center">
  <a href="../../releases/latest"><b>⬇ Télécharger</b></a> &nbsp;·&nbsp;
  <a href="#installation">Installer</a> &nbsp;·&nbsp;
  <a href="#guide-video">Guide vidéo</a> &nbsp;·&nbsp;
  <a href="LISEZMOI.md">Mode d'emploi</a> &nbsp;·&nbsp;
  <a href="LICENSE">Licence</a>
</p>

<p align="center">
  <img src="docs/media/banniere.jpg" alt="AI FILM STUDIO — De l'idée au film. Un seul studio." width="100%">
</p>

https://github.com/user-attachments/assets/befc8d63-9fef-488d-8d3d-6c9dbf3aa814

---

## Ce que fait le studio

AI FILM STUDIO est une application pour Windows qui produit des courts-métrages avec l'IA. Tu écris ton idée en quelques phrases, et le studio t'accompagne jusqu'au film monté, étape par étape. Rien n'est payé sans ta validation.

| | Étape | Ce qui se passe |
| --- | --- | --- |
| 01 | **Project Studio** | Tu décris ton idée : durée, format, style, ambiance, langue des dialogues. |
| 02 | **Script & Storyboard** | Claude écrit le synopsis, le scénario et le découpage plan par plan. Tu relis et tu valides. |
| 03 | **Visual Direction** | Bible visuelle (palette, lumière, objectifs, grain) et images de référence des personnages et des décors. |
| 04 | **Scènes 3D** | Blender ou Unreal Engine construit chaque plan (décors, lumières, caméras) et rend une prévisualisation, gratuitement, sur ton PC. |
| 05 | **Production** | L'IA génère les images et les vidéos finales en suivant tes cadrages 3D, avec un devis et un plafond de budget. |
| 06 | **Final Cut** | Voix, timeline multipiste, musique, puis export MP4 ou pack pour DaVinci Resolve. |

## Aperçu

<table>
  <tr>
    <td width="50%"><img src="docs/media/capture-storyboard.jpg" alt="Storyboard écrit par Claude"><br><sub><b>Script & Storyboard</b> : le découpage plan par plan.</sub></td>
    <td width="50%"><img src="docs/media/capture-scenes-3d.jpg" alt="Prévisualisation 3D des plans"><br><sub><b>Scènes 3D</b> : chaque plan mis en scène dans Blender ou Unreal.</sub></td>
  </tr>
  <tr>
    <td width="50%"><img src="docs/media/capture-production.jpg" alt="Production des plans"><br><sub><b>Production</b> : les plans générés, avec le suivi des dépenses.</sub></td>
    <td width="50%"><img src="docs/media/capture-final-cut.jpg" alt="Timeline du Final Cut"><br><sub><b>Final Cut</b> : timeline multipiste, voix et export.</sub></td>
  </tr>
</table>

<sub>Captures réalisées avec un film de test : les vignettes montrent la prévisualisation 3D.</sub>

## Points forts

- **Mise en scène 3D gratuite et locale.** Blender ou Unreal Engine pose les caméras et le blocage. Les images finales suivent ce cadrage au plus près.
- **Aucune dépense surprise.** La génération payante est désactivée par défaut. Ensuite, devis avant chaque génération, plafond de budget, arrêt automatique avant de le dépasser.
- **Cloud ou local, au choix.** Higgsfield et Magnific dans le cloud, ou WanGP gratuitement sur ta carte graphique NVIDIA.
- **Voix et montage intégrés.** Voix locales avec VoiceStudio, timeline façon logiciel de montage, export MP4 et pack DaVinci Resolve.
- **Tes films restent chez toi.** Tout est stocké sur ton PC, avec des sauvegardes automatiques.
- **Les outils s'installent depuis le studio.** WanGP et VoiceStudio en un bouton ; pour Unreal Engine, le studio ouvre directement la page d'installation du lanceur Epic Games.
- **Entièrement en français.**

## Installation

<a id="guide-video"></a>

https://github.com/user-attachments/assets/d826cb59-2f05-4642-925b-91b6535c01da

### Ce qu'il te faut

| Prérequis | Détail |
| --- | --- |
| **Système** | Windows 10 ou 11, avec une connexion internet (pas encore de version Mac ni Linux) |
| **Espace disque** | environ 5 Go pour le studio, plus les outils facultatifs (détail ci-dessous) |
| **Clé Claude** | une clé d'API Anthropic, sur [console.anthropic.com](https://console.anthropic.com) (payée à l'usage) |
| **Facultatif** | une carte graphique NVIDIA pour générer gratuitement en local avec WanGP |

#### Espace disque

| Élément | Espace disque |
| --- | --- |
| **AI FILM STUDIO** (avec Node.js, Blender et FFmpeg) | environ 5 Go |
| **WanGP** (facultatif) : programme et environnement Python | environ 10 Go |
| **+ modèles vidéo WanGP** | environ 22 Go pour Wan 2.1 texte → vidéo 14B, 37 Go pour Wan 2.2 image → vidéo 14B (encodeurs compris) ; chaque modèle de plus ajoute 15 à 30 Go |
| **VoiceStudio** (facultatif) : application et moteur de voix | environ 9 Go avec une carte NVIDIA, 5 Go sans |
| **+ modèle de voix OmniVoice** | environ 3,3 Go |
| **Unreal Engine** (facultatif, à la place de Blender) | 40 à 60 Go |

Avec WanGP et deux modèles vidéo, VoiceStudio et sa voix, compte environ **80 Go**. Les modèles ne se téléchargent que lorsque tu les choisis.

### En 5 étapes

1. **Télécharge** le studio : le fichier zip de la [dernière version](../../releases/latest), ou le bouton **Code › Download ZIP** de cette page.
2. **Décompresse** le zip : clic droit › **Extraire tout…** › **Extraire**.
3. **Double-clique sur `INSTALLER.bat`.** Il crée le dossier **AI FILM STUDIO** sur ton Bureau, installe ce qui manque (Node.js, pnpm, FFmpeg, Blender) et prépare le studio. Compte 15 à 30 minutes selon ta connexion. Le dossier décompressé ne sert plus ensuite.
4. **Ajoute ta clé Claude** : ouvre `AI FILM STUDIO\programme\.env.local` avec le Bloc-notes, colle ta clé après `ANTHROPIC_API_KEY=` et enregistre.
5. **Lance le studio** : dossier **AI FILM STUDIO** › **Lancer AI FILM STUDIO**. Il s'ouvre dans ton navigateur, à l'adresse http://localhost:3210.

Ensuite, selon tes besoins, depuis le studio : **Paramètres › Connecter la clé API** pour Higgsfield, et les boutons **Installer** pour WanGP, VoiceStudio et Unreal Engine (ce dernier s'installe dans le lanceur Epic Games, avec un compte Epic gratuit).

> [!NOTE]
> **Windows bloque `INSTALLER.bat` ?** C'est normal pour un fichier téléchargé qui n'est pas signé. Clique sur **Informations complémentaires › Exécuter quand même** (ou **Exécuter**). Pour éviter l'avertissement : avant d'extraire, clic droit sur le zip › **Propriétés** › coche **Débloquer** › **OK**.

### Mettre à jour

Télécharge la nouvelle version, puis copie son contenu dans `AI FILM STUDIO\programme` en remplaçant les fichiers. Tes réglages (`.env.local`), tes films et tes exports ne sont pas dans le zip : ils ne sont pas touchés. Double-clique ensuite sur **Recompiler (après une mise à jour)**.

## Coûts

| Service | Coût |
| --- | --- |
| **AI FILM STUDIO** | gratuit |
| **Claude (Anthropic)** | payé à l'usage avec ta propre clé : scénario, découpage, prompts |
| **Higgsfield, Magnific** | payants, avec ta propre clé ; désactivés par défaut (mode sans dépense) |
| **Blender, Unreal Engine, WanGP, VoiceStudio, FFmpeg** | gratuits, sur ton PC |

Pour autoriser les générations payantes : `STUDIO_PAID_GENERATION_ENABLED=true` dans `.env.local`, puis relance le studio. Chaque génération reste soumise à ton devis et à ton plafond.

## Questions fréquentes

<details>
<summary><b>L'installation s'arrête avec « winget est absent ».</b></summary>

`winget` est fourni par l'application **Programme d'installation d'application** (App Installer) du Microsoft Store. Installe-la ou mets-la à jour, puis relance `INSTALLER.bat`.
</details>

<details>
<summary><b>Le studio ne s'ouvre pas dans le navigateur.</b></summary>

Relance **Lancer AI FILM STUDIO** et attends la fin du démarrage dans la fenêtre noire, puis ouvre http://localhost:3210. Après une mise à jour, utilise d'abord **Recompiler (après une mise à jour)**.
</details>

<details>
<summary><b>Où sont mes films ?</b></summary>

Les films exportés sont dans **AI FILM STUDIO › Mes films exportés**. Les projets, images et vidéos sont dans `programme\studio-data` et `programme\studio-media`. Chaque film a aussi des sauvegardes, téléchargeables depuis sa page et réimportables avec **Importer une sauvegarde** dans le tableau de bord.
</details>

<details>
<summary><b>Est-ce que ça marche sur Mac ou Linux ?</b></summary>

Pas pour le moment : l'installateur et les outils intégrés sont prévus pour Windows.
</details>

<details>
<summary><b>Puis-je utiliser mes films commercialement ?</b></summary>

Oui. Les films que tu crées t'appartiennent, dans le respect des conditions des services utilisés pour les produire (Anthropic, Higgsfield, Magnific…). Voir la [licence](LICENSE).
</details>

Le guide complet est dans [LISEZMOI.md](LISEZMOI.md), et dans le studio : dossier **AI FILM STUDIO › Mode d'emploi**.

## Licence

© 2026 Elliot Pezzotti — tous droits réservés.

AI FILM STUDIO est **gratuit à télécharger et à utiliser**, à titre personnel ou professionnel, et **les films que tu crées t'appartiennent**. La redistribution, la revente, la publication de versions modifiées et la réutilisation du code sont interdites sans accord écrit. Détails dans le fichier [LICENSE](LICENSE).

## Crédits

Le studio s'appuie sur [Claude](https://www.anthropic.com) (Anthropic), [Blender](https://www.blender.org), [Unreal Engine](https://www.unrealengine.com), [WanGP](https://github.com/deepbeepmeep/Wan2GP) de DeepBeepMeep, [Higgsfield](https://higgsfield.ai), [Magnific](https://magnific.ai), [VoiceStudio](https://github.com/debpalash/VoiceStudio), [FFmpeg](https://ffmpeg.org) et [Next.js](https://nextjs.org). Ces noms et marques appartiennent à leurs propriétaires ; AI FILM STUDIO n'est affilié à aucun de ces services.
