<div align="center">

<img src="../../app/src/assets/app-icon.png" width="112" alt="Icône de SkitchCraft">

# SkitchCraft

### Capture. Annotate. Share.

**La façon rapide, gratuite et open source d'expliquer n'importe quoi avec une image.**<br>
Capturez votre écran, posez une flèche, floutez ce qui est privé, annotez un PDF et passez à autre chose, sur macOS, Windows et Linux.

[![GitHub stars](https://img.shields.io/github/stars/ErwannRobin/SkitchCraft?style=flat&logo=github&color=f0326e)](https://github.com/ErwannRobin/SkitchCraft/stargazers)
[![Latest release](https://img.shields.io/github/v/release/ErwannRobin/SkitchCraft?color=f0326e)](https://github.com/ErwannRobin/SkitchCraft/releases/latest)
[![MIT license](https://img.shields.io/github/license/ErwannRobin/SkitchCraft?color=111)](../../LICENSE)
![macOS](https://img.shields.io/badge/macOS-supported-111?logo=apple&logoColor=white)
![Windows](https://img.shields.io/badge/Windows-supported-0078D4?logo=windows&logoColor=white)
![Linux](https://img.shields.io/badge/Linux-supported-FCC624?logo=linux&logoColor=black)
[![Try it in your browser](https://img.shields.io/badge/try%20it-in%20your%20browser-f0326e)](https://skitchcraft.app/)
![Languages](https://img.shields.io/badge/languages-22-f0326e)
![Built with Tauri 2 and Rust](https://img.shields.io/badge/built%20with-Tauri%202%20%2B%20Rust-24C8DB?logo=tauri&logoColor=white)

[English](../../README.md) · [中文](README.zh.md) · [Español](README.es.md) · [हिन्दी](README.hi.md) · [العربية](README.ar.md) · [Português](README.pt.md) · [বাংলা](README.bn.md) · [Русский](README.ru.md) · [日本語](README.ja.md) · [Deutsch](README.de.md) · **Français** · [한국어](README.ko.md) · [Italiano](README.it.md) · [Türkçe](README.tr.md) · [Tiếng Việt](README.vi.md) · [Bahasa Indonesia](README.id.md) · [Polski](README.pl.md) · [Nederlands](README.nl.md) · [ไทย](README.th.md) · [Українська](README.uk.md)

<img src="../screenshots/fr/hero.png" alt="SkitchCraft annotant la capture d'un tableau de bord : une flèche, une bulle, un surlignage, un tampon et des adresses e-mail pixellisées" width="100%">

</div>

---

## Pourquoi SkitchCraft ?

La plupart du temps, vous n'avez pas besoin d'un éditeur photo. Vous avez besoin de **montrer quelque chose à quelqu'un** : un bug sur une page, le bon bouton sur lequel cliquer, la clause à modifier dans un contrat, la photo que vous avez choisie. SkitchCraft est fait pour ce moment précis.

- ⚡ **Instantané.** S'ouvre en un clin d'œil et reste fluide sur des images de 200 mégapixels, grâce à un moteur Rust et à un moteur de rendu par tuiles sur GPU.
- 🎯 **Évident.** Une seule barre d'outils, de grandes flèches sympathiques, aucun panneau de calques à apprendre. Si vous avez déjà utilisé Skitch, vous savez déjà vous en servir.
- 🔒 **Privé.** Tout se passe sur votre ordinateur. Pas de compte, pas d'envoi de fichiers, pas d'abonnement. Les zones masquées sont gravées dans les pixels et vérifiées à l'export.
- 📄 **Plus que des captures d'écran.** Annotez des PDF, corrigez une coquille dans le texte même d'un PDF, parcourez un dossier entier, comparez deux images, faites une retouche rapide.
- 🌍 **Partout.** Des applications à l'allure native pour macOS, Windows et Linux, en 22 langues.
- 💸 **Gratuit et open source.** Pour toujours.

## Un tour rapide

<table>
<tr>
<td width="50%" valign="top">
<img src="../screenshots/annotate-dark.png" alt="Annotation d'un paysage en thème sombre, avec le panneau d'autocollants et de tampons ouvert"><br>
<b>Annotez tout.</b> Flèches (droites ou courbes), texte, rectangles, ellipses, stylo et surligneur, étapes numérotées, tampons et autocollants emoji, chacun avec un contour contrasté pour rester lisible sur n'importe quel fond. Thèmes clair et sombre.
</td>
<td width="50%" valign="top">
<img src="../screenshots/pdf.png" alt="Un PDF de deux pages ouvert avec les résultats de recherche surlignés et une bande de pages"><br>
<b>Des PDF pour de vrai.</b> Ouvrez, annotez et enregistrez des PDF avec tous les outils. Sélectionnez et copiez le vrai texte, recherchez-y, suivez ses liens et modifiez même une ligne de texte sur place : elle est enregistrée comme du vrai texte, dans la police de la page.
</td>
</tr>
<tr>
<td width="50%" valign="top">
<img src="../screenshots/folder-grid.png" alt="Un dossier d'images et un PDF dans la vue en grille"><br>
<b>Une vraie visionneuse d'images.</b> Ouvrez un dossier, pas une « bibliothèque ». Feuilletez les images avec la pellicule, passez en grille (⌘J), triez par nom, date, taille ou dimensions, lisez les métadonnées EXIF et GPS, comparez deux images côte à côte.
</td>
<td width="50%" valign="top">
<img src="../screenshots/command-palette.png" alt="La palette de commandes au-dessus d'une image annotée"><br>
<b>Le clavier d'abord.</b> Chaque action est à un ⌘K de distance dans la palette de commandes, chaque outil a un raccourci d'une seule lettre, et les boutons peuvent afficher leurs raccourcis le temps de les apprendre.
</td>
</tr>
</table>

## Fonctionnalités

### 📸 Capture
- **Zone, fenêtre ou plein écran**, avec des raccourcis globaux (⇧⌘2 zone, ⇧⌘1 écran) qui fonctionnent même quand SkitchCraft est en arrière-plan.
- **Collez** n'importe quelle image depuis le presse-papiers (⌘V) ou **déposez** un fichier sur la fenêtre.
- Linux : utilise l'outil de capture de votre bureau (Spectacle, GNOME Screenshot, grim + slurp, maim, scrot…).

### ✏️ Annoter
- **Flèches**, droites ou courbes, avec des pointes effilées façon Skitch.
- **Texte** avec un halo automatique, pour rester lisible sur les images chargées.
- **Formes** : rectangles (arrondis ou non) et ellipses, en contour ou pleins.
- **Stylo et surligneur**, **étapes numérotées** (1, 2, 3…) pour les tutoriels.
- **Projecteur** : assombrit tout sauf une ou plusieurs zones (rectangle ou ellipse), avec une intensité réglable.
- **Loupe** (mode avancé) : un rectangle ou une ellipse qui montre en plus grand ce qui se trouve derrière (de 1,5× à 6×).
- **Mesure** (mode avancé) : donne une distance en pixels en glissant, ou la largeur et la hauteur d'un élément en cliquant dessus (ses bords sont trouvés automatiquement) ; en pixels logiques aussi pour les captures Retina. Une mesure peut être tamponnée sur l'image sous forme de flèche de cote.
- **Tampons** : Approuvé, Refusé, Attention, Info, Remarque, J'adore, Confidentiel, En attente, avec des libellés modifiables.
- **Autocollants emoji** depuis un panneau avec recherche.
- Déplacez, redimensionnez, pivotez, recolorez, dupliquez et réorganisez n'importe quel objet ; le style suit votre sélection.
- **Annulation illimitée**, plus une chronologie de l'**historique des actions** : revenez à n'importe quelle étape, ou faites bifurquer une version passée dans une nouvelle fenêtre.

### 🕶️ Masquer en toute sécurité
- **Pixelliser**, **bloc plein** ou **effacer**, en rectangles ou en ellipses, avec aperçu en direct.
- Les zones masquées sont **gravées dans les pixels exportés et vérifiées**, jamais laissées sous forme de calque amovible. Enregistrer un document modifiable qui contient encore les pixels masqués affiche un avertissement de confidentialité.

### 📄 PDF
- Ouvrez des PDF de plusieurs pages, annotez n'importe quelle page avec tous les outils, enregistrez en PDF.
- **Sélectionnez, copiez et recherchez** le vrai texte de la page (⌘F, ⌘G / ⇧⌘G).
- **Modifiez le texte sur place** : double-cliquez sur une ligne, tapez, et elle est enregistrée comme du vrai texte, dans la police de la page quand elle contient les lettres.
- Liens cliquables, navigation entre les pages (⌥↑ / ⌥↓), documents protégés par mot de passe.

### 🖼️ Afficher et parcourir
- Ouvre des **images gigantesques instantanément** : une pyramide de tuiles rendue sur GPU, avec gestion des couleurs (profils ICC intégrés convertis en sRGB).
- **Pellicule du dossier** et **vue en grille** avec cache de miniatures ; les PDF apparaissent dans la bande avec leurs pages.
- Les **GIF, APNG et WebP animés** se lisent et peuvent être annotés avec tous les outils ; les **vidéos** (MP4, MOV, WebM) se lisent et peuvent être pivotées ou retournées.
- **Inspecteur** avec les métadonnées d'appareil, d'objectif, d'exposition, de date et de GPS.
- **Comparez** deux images côte à côte avec zoom et défilement synchronisés.
- **Copiez le texte de n'importe quelle image** (sur macOS, grâce à la reconnaissance de texte sur l'appareil).

### 🪄 Retouches rapides
- **Recadrez** avec des proportions, **redressez** et corrigez la **perspective**.
- **Pivotez** de 90° ou de n'importe quel angle, **retournez**, **redimensionnez**.
- **Ajustez les couleurs** : luminosité, contraste, saturation, exposition, température.
- Commandes intelligentes sur l'appareil : **supprimer l'arrière-plan** (macOS), **agrandir 2× / 4×**, **agrandir le canevas**, **redresser un document**, **corriger les yeux rouges**. Aucun cloud impliqué.

### 💾 Fichiers et partage
- Exportez en **PNG, JPEG, WebP, TIFF, BMP, OpenRaster** et **PDF**, ainsi qu'en **GIF / APNG / WebP** animés.
- **Documents modifiables `.skitchcraft`** : rouvrez-les plus tard et chaque flèche est toujours une flèche. Ce sont des fichiers OpenRaster sous le capot, d'autres applications peuvent donc encore les afficher.
- **Copiez** l'image aplatie (⌘C), **glissez-la** directement hors de la fenêtre vers une discussion ou un e-mail, ou utilisez le menu **Partager** du système.
- La **récupération après plantage** vous rend le travail non enregistré au lancement suivant ; les modifications externes d'un fichier ouvert sont détectées.

### 🧭 Confort
- 22 langues d'interface, qui suivent celle du système ou se choisissent dans Réglages.
- Thèmes clair et sombre, plusieurs fenêtres, vrai plein écran, un centre de notifications avec réglages par type.
- Conçu dans un souci d'accessibilité : navigation au clavier partout, commandes étiquetées.

## Comparatif

| | **SkitchCraft** | Skitch | CleanShot X | Shottr | Flameshot | ShareX |
|---|:-:|:-:|:-:|:-:|:-:|:-:|
| macOS | ✅ | ✅ | ✅ | ✅ | ✅ | — |
| Windows | ✅ | — ¹ | — | — | ✅ | ✅ |
| Linux | ✅ | — | — | — | ✅ | — |
| Gratuit | ✅ | ✅ | — | ◐ ² | ✅ | ✅ |
| Open source | ✅ | — | — | — | ✅ | ✅ |
| Activement maintenu | ✅ | — | ✅ | ✅ | ✅ | ✅ |
| Capture d'écran | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ |
| Flèches, texte, formes, surligneur | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ |
| Pixelliser / flouter les informations sensibles | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ |
| Annoter des PDF | ✅ | ✅ | — | — | — | — |
| Modifier le texte d'un PDF | ✅ | — | — | — | — | — |
| Copier le texte d'une image (OCR) | ◐ ³ | — | ✅ | ✅ | — | ✅ |
| Visionneuse de dossier avec pellicule et grille | ✅ | — | — | — | — | — |
| Ouvrir et annoter des GIF animés | ✅ | — | — | — | — | — |
| Recadrer, pivoter, redimensionner, ajuster les couleurs | ✅ | ◐ | ◐ | ◐ | — | ✅ |
| Capture avec défilement | — | — | ✅ | ✅ | — | ✅ |
| Enregistrement d'écran | — | — | ✅ | — | — | ✅ |

✅ oui · ◐ en partie · — non

¹ Skitch pour Windows a été abandonné. ² Gratuit, avec une licence payante optionnelle. ³ macOS uniquement pour l'instant.

*D'après la documentation publique de chaque produit en novembre 2026. Une erreur ? Ouvrez une issue, merci.*

**Pas encore dans la liste :** la capture avec défilement, l'enregistrement d'écran et les liens cloud sont sur la feuille de route. SkitchCraft se concentre d'abord sur les tâches d'image du quotidien, qu'il veut réussir très bien, hors ligne.

## Obtenir SkitchCraft

SkitchCraft est en bêta. Les testeurs obtiennent les installeurs sur [skitchcraft.com](https://skitchcraft.com) :

| Système | Installeur |
|---|---|
| macOS (Apple silicon et Intel) | `.dmg` |
| Windows | `.exe` |
| Linux (x86_64, ARM64) | `.AppImage` (toutes distributions), `.deb` (Debian, Ubuntu), `.rpm` (Fedora, openSUSE) ou Flatpak |

L'app se met à jour toute seule, sauf le Flatpak : installez le nouveau fichier `.flatpak` par-dessus l'ancien (`flatpak install --user SkitchCraft_<version>_<arch>.flatpak`).

Vous pouvez aussi la compiler depuis les sources en quelques minutes (voir [Développement](#development)) :

```sh
git clone https://github.com/ErwannRobin/SkitchCraft.git
cd SkitchCraft
make setup && make bundle   # installers for this system land in target/release/bundle/
```

## Raccourcis clavier

| Action | macOS | Windows / Linux |
|---|---|---|
| Palette de commandes | ⌘K | Ctrl+K |
| Capturer une zone / l'écran | ⇧⌘2 / ⇧⌘1 | Ctrl+Shift+2 / Ctrl+Shift+1 |
| Ouvrir une image / un dossier | ⌘O / ⇧⌘O | Ctrl+O / Ctrl+Shift+O |
| Coller une image | ⌘V | Ctrl+V |
| Copier l'image annotée | ⌘C | Ctrl+C |
| Enregistrer / Enregistrer sous | ⌘S / ⇧⌘S | Ctrl+S / Ctrl+Shift+S |
| Enregistrer le document modifiable | ⌥⌘S | Ctrl+Alt+S |
| Vue en grille / Inspecteur | ⌘J / ⌘I | Ctrl+J / Ctrl+I |
| Rechercher dans un PDF | ⌘F | Ctrl+F |
| Outils : sélection, flèche, texte, forme, stylo, masquer, recadrer, mesurer, étape | V A T R P B C M N | V A T R P B C M N |
| Tous les raccourcis | ⌘/ | Ctrl+/ |

<details>
<summary><b>Astuces et limites à connaître</b></summary>

- **Plein écran** (⌃⌘F sur macOS, ⌘↩ ailleurs, le bouton vert, le menu Fenêtre) : la fenêtre occupe tout l'écran, sans coins arrondis ni bande transparente, et retrouve son cadre précédent en sortant. Pareil quel que soit le chemin emprunté.
- Les **notifications** ont une liste fixe de types (enregistrement, capture, presse-papiers, modification, changement de fichier, PDF, partage, texte, app, erreur). **Réglages ▸ Notifications** les liste toujours toutes ; chacune peut s'afficher comme une alerte, être mise en silencieux (conservée uniquement dans le centre de notifications) ou masquée. Les erreurs peuvent être mises en silencieux, mais jamais masquées. Le centre (⌥⌘N) regroupe les entrées par type, les plus récentes d'abord, avec un bouton Effacer par type.
- Le **texte du PDF** est le vrai texte de la page : faites glisser pour sélectionner, double-cliquez sur un mot, triple-cliquez sur une ligne, ⌘A sélectionne le texte de la page, ⌘C le copie avec ses retours à la ligne (l'image est copiée quand rien n'est sélectionné).
- **Modifier le texte d'un PDF** : avec l'outil Texte, cliquez sur une ligne, ou appuyez sur Entrée sur une sélection, ou clic droit ▸ Modifier le texte. La ligne est modifiée sur place et enregistrée comme du vrai texte dans la police de la page quand elle contient les lettres, sinon dans la police standard la plus proche. Limites : les lignes pivotées et de droite à gauche peuvent être copiées mais pas modifiées ; le texte dans des form XObjects ou des polices Type 3 est recouvert plutôt que supprimé à l'enregistrement ; l'enregistrement d'un PDF protégé par mot de passe est refusé.
- **Recherche et pages dans un PDF** : ⌘F ouvre la barre de recherche sur toutes les pages (⌘G / ⇧⌘G résultat suivant / précédent, Échap la ferme ; les surlignages ne sont pas dessinés sur une page dont l'image a été modifiée). ⌥↑ / ⌥↓ ou Page précédente / Page suivante changent de page ; la barre d'état affiche « Page n sur m » et accepte un numéro de page. Un PDF protégé par mot de passe demande ce mot de passe.
- La **grille** se fait avec ⌘J (⌘G trouve le résultat suivant dans un PDF).

</details>

---

<a id="development"></a>
## Développement

SkitchCraft est une application [Tauri 2](https://v2.tauri.app/) : un cœur en Rust (décodage, gestion des couleurs, pyramide de tuiles, rastériseur d'annotations, écriture de PDF) et une interface React + TypeScript avec un moteur de rendu de tuiles WebGL2.

Prérequis : rustup (la toolchain figée dans `rust-toolchain.toml` s'installe toute seule), Node.js 22+, GNU make et les [prérequis de plateforme de Tauri 2](https://v2.tauri.app/start/prerequisites/) (Xcode Command Line Tools sur macOS ; MSVC Build Tools et WebView2 sous Windows, utilisez Git Bash pour `make` ; WebKitGTK 4.1 et GTK 3 sous Linux, voir ci-dessous).

```sh
make setup      # install UI dependencies, fetch crates
make dev        # desktop app with hot reload
make dev-ui     # UI only, in a browser, with the mock backend
make check      # rustfmt + clippy + typecheck + all tests (pre-push gate)
make bench      # engine benchmark (quick synthetic set)
make selftest   # end-to-end self-test of the release app
make help       # every target
```

Les captures d'écran du README sont générées à partir de l'interface avec le backend simulé et des images d'exemple : voir [scripts/screenshots](../../scripts/screenshots/README.md).

### Linux

Sous Debian ou Ubuntu, installez d'abord les bibliothèques système :

```sh
sudo apt-get install -y libwebkit2gtk-4.1-dev libgtk-3-dev libayatana-appindicator3-dev librsvg2-dev libxdo-dev libssl-dev
```

Sous Fedora :

```sh
sudo dnf install -y webkit2gtk4.1-devel gtk3-devel libappindicator-gtk3-devel librsvg2-devel libxdo-devel openssl-devel
```

Pour produire tous les installeurs Linux, Flatpak compris, sous Linux ou sur un Mac (dans Docker) :

```sh
make release-linux-setup   # once: system libraries, flatpak-builder and the Flatpak runtime (on a Mac: a Docker image)
make bundle-linux          # .AppImage, .deb, .rpm and .flatpak in target/release-linux/<version>/linux/
```

`make bundle` produit les paquets `.deb`, `.rpm` et `.AppImage`. Remarques :

- La **capture d'écran** utilise l'outil de capture du bureau, trouvé dans le `PATH` : `spectacle` (KDE), `gnome-screenshot` (GNOME), `grim` + `slurp` (Sway, Hyprland) ou, sous X11, `maim`, `scrot` ou `import` d'ImageMagick. Réglages indique lequel est utilisé. Si aucun n'est installé, la capture est désactivée.
- Les **raccourcis globaux de capture** ne sont fiables que sous X11. Sous Wayland, ils peuvent ne se déclencher que lorsqu'une fenêtre SkitchCraft a le focus ; utilisez les boutons de capture ou un raccourci du bureau.
- **Fenêtre vide** avec certains pilotes GPU (souvent NVIDIA sous Wayland) : lancez avec `WEBKIT_DISABLE_DMABUF_RENDERER=1 skitchcraft`.
- Les tampons emoji utilisent la police *Noto Color Emoji* si elle est installée, sinon les illustrations fournies.
- **Flatpak** : la capture utilise l'outil de capture installé sur l'ordinateur (via `flatpak-spawn --host`). L'enregistrement d'écran et le montage vidéo utilisent le `ffmpeg` du runtime GNOME, à qui il peut manquer des codecs ; s'ils échouent, utilisez l'AppImage, le `.deb` ou le `.rpm`.

### Organisation du dépôt

```text
crates/sc-engine     decode, orientation, ICC→sRGB, tile pyramid, image store, thumbnails
crates/sc-annotate   annotation model + CPU rasterizer for flattened export
crates/sc-edit       image edits (crop, rotate, resize, color, on-device smart commands)
crates/sc-capture    screen capture and global shortcuts
crates/sc-folder     folder scanning, sorting, thumbnail disk cache
crates/sc-pdf        PDF saving: annotations, edited text, flattened pages
crates/sc-ora        OpenRaster and .skitchcraft documents
crates/sc-meta       EXIF / GPS metadata
crates/sc-db         SQLite recents and crash-recovery snapshots
crates/sc-bench      headless benchmark (synthetic and real images)
app/                 React + TypeScript UI (WebGL2 tile renderer, annotation overlay)
app/src-tauri        Tauri 2 shell (commands + sc:// tile protocol)
```

### Documents

| Document | Objet |
|---|---|
| [docs/PRD.md](../PRD.md) | Exigences produit et architecture cible |
| [docs/decisions.md](../decisions.md) | Décisions d'ingénierie et quand les réexaminer |
| [docs/openraster-compatibility.md](../openraster-compatibility.md) | Ce qui survit à un aller-retour ORA |
| [docs/phase0/prototype-architecture.md](../phase0/prototype-architecture.md) | Contrats des modules (API Rust, IPC, protocole `sc://`) |
| [docs/phase0/validation-plan.md](../phase0/validation-plan.md) | Questions de performance, critères de sortie, procédure de benchmark |

## Contribuer

Les rapports de bugs, les idées, les traductions et les pull requests sont les bienvenus. Avant d'ouvrir une pull request, lancez `make check` (formatage, lints, vérification des types et tous les tests). Les textes de l'interface se trouvent dans `app/src/i18n/locales/`, un fichier par langue, avec le texte anglais comme clé.

## Crédits

SkitchCraft s'appuie sur [Tauri](https://tauri.app/), [pdf.js](https://mozilla.github.io/pdf.js/) (Apache-2.0), [lopdf](https://github.com/J-F-Liu/lopdf), [tiny-skia](https://github.com/RazrFalcon/tiny-skia), [resvg](https://github.com/linebender/resvg) et les illustrations [Fluent Emoji](https://github.com/microsoft/fluentui-emoji) (MIT). Il s'inspire de Skitch, l'application d'annotation tant aimée. SkitchCraft est un projet indépendant, ni affilié à Evernote ni approuvé par cette société ; Skitch est une marque déposée de son propriétaire.

## Licence

SkitchCraft est publié sous la [licence MIT](../../LICENSE). Les illustrations incluses gardent leur propre licence : les [Fluent Emoji](../../assets/emoji/LICENSE) (MIT), les [Fluent UI System Icons](../../assets/icons/LICENSE) (MIT), [Community Sans](../../assets/fonts/OFL.txt) (SIL Open Font License 1.1) et la [police Gabarito](../../site/public/fonts/OFL.txt) du site (SIL Open Font License 1.1).
