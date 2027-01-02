<div align="center">

<img src="../../app/src/assets/app-icon.png" width="112" alt="SkitchCraft-Symbol">

# SkitchCraft

### Capture. Annotate. Share.

**Der schnelle, kostenlose und quelloffene Weg, alles mit einem Bild zu erklären.**<br>
Bildschirm aufnehmen, Pfeil setzen, Privates verpixeln, ein PDF kommentieren und weiter geht's, auf macOS, Windows und Linux.

[![GitHub stars](https://img.shields.io/github/stars/ErwannRobin/SkitchCraft?style=flat&logo=github&color=f0326e)](https://github.com/ErwannRobin/SkitchCraft/stargazers)
[![Latest release](https://img.shields.io/github/v/release/ErwannRobin/SkitchCraft?color=f0326e)](https://github.com/ErwannRobin/SkitchCraft/releases/latest)
[![MIT license](https://img.shields.io/github/license/ErwannRobin/SkitchCraft?color=111)](../../LICENSE)
![macOS](https://img.shields.io/badge/macOS-supported-111?logo=apple&logoColor=white)
![Windows](https://img.shields.io/badge/Windows-supported-0078D4?logo=windows&logoColor=white)
![Linux](https://img.shields.io/badge/Linux-supported-FCC624?logo=linux&logoColor=black)
[![Try it in your browser](https://img.shields.io/badge/try%20it-in%20your%20browser-f0326e)](https://skitchcraft.app/)
![Languages](https://img.shields.io/badge/languages-22-f0326e)
![Built with Tauri 2 and Rust](https://img.shields.io/badge/built%20with-Tauri%202%20%2B%20Rust-24C8DB?logo=tauri&logoColor=white)

[English](../../README.md) · [中文](README.zh.md) · [Español](README.es.md) · [हिन्दी](README.hi.md) · [العربية](README.ar.md) · [Português](README.pt.md) · [বাংলা](README.bn.md) · [Русский](README.ru.md) · [日本語](README.ja.md) · **Deutsch** · [Français](README.fr.md) · [한국어](README.ko.md) · [Italiano](README.it.md) · [Türkçe](README.tr.md) · [Tiếng Việt](README.vi.md) · [Bahasa Indonesia](README.id.md) · [Polski](README.pl.md) · [Nederlands](README.nl.md) · [ไทย](README.th.md) · [Українська](README.uk.md)

<img src="../screenshots/de/hero.png" alt="SkitchCraft beim Kommentieren eines Dashboard-Screenshots: ein Pfeil, eine Sprechblase, eine Markierung, ein Stempel und verpixelte E-Mail-Adressen" width="100%">

</div>

---

## Warum SkitchCraft?

Meistens brauchst du keinen Fotoeditor. Du musst jemandem **etwas zeigen**: einen Fehler auf einer Seite, den richtigen Button, die Klausel, die in einem Vertrag geändert werden soll, das Foto, das du ausgewählt hast. Genau für diesen Moment ist SkitchCraft gemacht.

- ⚡ **Sofort da.** Startet im Handumdrehen und bleibt auch bei Bildern mit 200 Megapixeln flott, dank einer Rust-Engine und eines GPU-Kachel-Renderers.
- 🎯 **Selbsterklärend.** Eine Werkzeugleiste, große freundliche Pfeile, kein Ebenen-Bedienfeld zum Einarbeiten. Wer Skitch kennt, kennt auch SkitchCraft.
- 🔒 **Privat.** Alles passiert auf deinem Rechner. Kein Konto, kein Upload, kein Abo. Geschwärzte Stellen werden fest in die Pixel eingebrannt und beim Export geprüft.
- 📄 **Mehr als Screenshots.** PDFs kommentieren, einen Tippfehler im Originaltext eines PDFs korrigieren, einen ganzen Ordner durchblättern, zwei Bilder vergleichen, schnell etwas nachbearbeiten.
- 🌍 **Überall.** Apps, die sich auf macOS, Windows und Linux wie zu Hause anfühlen, in 22 Sprachen.
- 💸 **Kostenlos und quelloffen.** Für immer.

## Ein kurzer Rundgang

<table>
<tr>
<td width="50%" valign="top">
<img src="../screenshots/annotate-dark.png" alt="Eine Landschaft wird im dunklen Erscheinungsbild kommentiert, das Bedienfeld mit Stickern und Stempeln ist geöffnet"><br>
<b>Alles kommentieren.</b> Pfeile (gerade oder gebogen), Text, Rechtecke, Ellipsen, Stift und Textmarker, Schrittnummern, Stempel und Emoji-Sticker, jeweils mit kontrastreicher Kontur, damit sie auf jedem Hintergrund lesbar sind. Helles und dunkles Erscheinungsbild.
</td>
<td width="50%" valign="top">
<img src="../screenshots/pdf.png" alt="Ein zweiseitiges PDF mit markierten Suchergebnissen und einer Seitenleiste"><br>
<b>PDFs, richtig gemacht.</b> PDFs öffnen, mit allen Werkzeugen kommentieren und sichern. Den echten Text auswählen und kopieren, durchsuchen, Links folgen und sogar eine Textzeile direkt bearbeiten: Sie wird als echter Text gesichert, in der Schrift der Seite.
</td>
</tr>
<tr>
<td width="50%" valign="top">
<img src="../screenshots/folder-grid.png" alt="Ein Ordner mit Bildern und einem PDF in der Rasteransicht"><br>
<b>Ein echter Bildbetrachter.</b> Öffne einen Ordner, keine „Mediathek“. Blättere mit dem Filmstreifen durch die Bilder, wechsle zur Rasteransicht (⌘J), sortiere nach Name, Datum, Größe oder Abmessungen, lies EXIF- und GPS-Metadaten, vergleiche zwei Bilder nebeneinander.
</td>
<td width="50%" valign="top">
<img src="../screenshots/command-palette.png" alt="Die Befehlspalette über einem kommentierten Bild"><br>
<b>Tastatur zuerst.</b> Jede Aktion ist per ⌘K in der Befehlspalette erreichbar, jedes Werkzeug hat ein Einzelbuchstaben-Kürzel, und die Schaltflächen können ihre Kürzel anzeigen, solange du sie lernst.
</td>
</tr>
</table>

## Funktionen

### 📸 Aufnahme
- **Bereich, Fenster oder ganzer Bildschirm**, mit globalen Kurzbefehlen (⇧⌘2 Bereich, ⇧⌘1 Bildschirm), die auch funktionieren, wenn SkitchCraft im Hintergrund läuft.
- Jedes Bild aus der Zwischenablage **einsetzen** (⌘V) oder eine Datei auf das Fenster **ziehen**.
- Linux: nutzt das Screenshot-Werkzeug deiner Desktop-Umgebung (Spectacle, GNOME Screenshot, grim + slurp, maim, scrot…).

### ✏️ Kommentieren
- **Pfeile**, gerade oder gebogen, mit Skitch-typischen, spitz zulaufenden Spitzen.
- **Text** mit automatischem Lichthof, damit er auch auf unruhigen Bildern lesbar bleibt.
- **Formen**: Rechtecke (mit oder ohne abgerundete Ecken) und Ellipsen, als Kontur oder gefüllt.
- **Stift und Textmarker**, **Schrittnummern** (1, 2, 3…) für Anleitungen.
- **Spotlight**: dunkelt alles außer einem oder mehreren Bereichen ab (Rechteck oder Ellipse), mit einstellbarer Stärke.
- **Lupe** (erweiterter Modus): ein Rechteck oder eine Ellipse, die vergrößert zeigt, was dahinter liegt (1,5× bis 6×).
- **Messen** (erweiterter Modus): misst durch Ziehen einen Abstand in Pixeln oder per Klick die Breite und Höhe eines Elements (seine Kanten werden automatisch gefunden); bei Retina-Aufnahmen auch in logischen Pixeln. Eine Messung lässt sich als Maßpfeil auf das Bild stempeln.
- **Stempel**: Genehmigt, Abgelehnt, Warnung, Info, Hinweis, Liebe, Vertraulich, Wartend, mit bearbeitbaren Beschriftungen.
- **Emoji-Sticker** aus einem durchsuchbaren Bedienfeld.
- Jedes Objekt verschieben, skalieren, drehen, umfärben, duplizieren und anordnen; der Stil folgt deiner Auswahl.
- **Unbegrenztes Widerrufen** und eine **Aktionsverlauf**-Zeitleiste: spring zu jedem beliebigen Schritt zurück oder zweige eine frühere Version in ein neues Fenster ab.

### 🕶️ Sicher schwärzen
- **Verpixeln**, **einfarbiger Block** oder **Löschen**, in Rechtecken oder Ellipsen, mit Live-Vorschau.
- Geschwärzte Stellen werden **in die exportierten Pixel eingebrannt und überprüft**, nie als entfernbare Ebene belassen. Beim Sichern eines bearbeitbaren Dokuments, das die verborgenen Pixel noch enthält, erscheint eine Datenschutzwarnung.

### 📄 PDFs
- Mehrseitige PDFs öffnen, jede Seite mit allen Werkzeugen kommentieren, als PDF zurücksichern.
- Den echten Text der Seite **auswählen, kopieren und durchsuchen** (⌘F, ⌘G / ⇧⌘G).
- **Text direkt bearbeiten**: Zeile doppelklicken, tippen, und sie wird als echter Text gesichert, in der Schrift der Seite, sofern sie die Buchstaben enthält.
- Anklickbare Links, Seitennavigation (⌥↑ / ⌥↓), passwortgeschützte Dokumente.

### 🖼️ Ansehen und durchblättern
- Öffnet **riesige Bilder sofort**: eine in Kacheln zerlegte, GPU-gerenderte Pyramide mit Farbmanagement (eingebettete ICC-Profile werden nach sRGB umgerechnet).
- **Ordner-Filmstreifen** und **Rasteransicht** mit Vorschaubild-Cache; PDFs erscheinen samt ihren Seiten im Filmstreifen.
- **Animierte GIF-, APNG- und WebP-Dateien** werden abgespielt und lassen sich mit allen Werkzeugen kommentieren; **Videos** (MP4, MOV, WebM) werden abgespielt und können gedreht oder gespiegelt werden.
- **Informationen** mit Kamera-, Objektiv-, Belichtungs-, Datums- und GPS-Metadaten.
- Zwei Bilder **nebeneinander vergleichen**, mit synchronisiertem Zoomen und Verschieben.
- **Text aus jedem Bild kopieren** (unter macOS per Texterkennung direkt auf dem Gerät).

### 🪄 Schnelle Bearbeitung
- **Zuschneiden** mit Seitenverhältnissen, **Begradigen** und **Perspektivkorrektur**.
- **Drehen** um 90° oder einen beliebigen Winkel, **spiegeln**, **Größe ändern**.
- **Farben anpassen**: Helligkeit, Kontrast, Sättigung, Belichtung, Temperatur.
- Intelligente Befehle direkt auf dem Gerät: **Hintergrund entfernen** (macOS), **Vergrößern 2× / 4×**, **Arbeitsfläche erweitern**, **Dokument begradigen**, **rote Augen korrigieren**. Ganz ohne Cloud.

### 💾 Dateien und Teilen
- Export als **PNG, JPEG, WebP, TIFF, BMP, OpenRaster** und **PDF** sowie als animiertes **GIF / APNG / WebP**.
- **Bearbeitbare `.skitchcraft`-Dokumente**: später wieder öffnen, und jeder Pfeil ist noch immer ein Pfeil. Darunter sind es OpenRaster-Dateien, sodass andere Apps sie weiterhin anzeigen können.
- Das zusammengeführte Bild **kopieren** (⌘C), direkt aus dem Fenster in einen Chat oder eine E-Mail **ziehen** oder das **Teilen**-Menü des Systems nutzen.
- Die **Absturzwiederherstellung** bietet ungesicherte Arbeit beim nächsten Start wieder an; externe Änderungen an einer geöffneten Datei werden erkannt.

### 🧭 Komfort
- 22 Oberflächensprachen, dem System folgend oder in den Einstellungen gewählt.
- Helles und dunkles Erscheinungsbild, mehrere Fenster, echter Vollbildmodus, eine Mitteilungszentrale mit Einstellungen pro Art.
- Mit Blick auf Barrierefreiheit gebaut: Tastaturbedienung überall, beschriftete Bedienelemente.

## Der Vergleich

| | **SkitchCraft** | Skitch | CleanShot X | Shottr | Flameshot | ShareX |
|---|:-:|:-:|:-:|:-:|:-:|:-:|
| macOS | ✅ | ✅ | ✅ | ✅ | ✅ | — |
| Windows | ✅ | — ¹ | — | — | ✅ | ✅ |
| Linux | ✅ | — | — | — | ✅ | — |
| Kostenlos | ✅ | ✅ | — | ◐ ² | ✅ | ✅ |
| Quelloffen | ✅ | — | — | — | ✅ | ✅ |
| Aktiv weiterentwickelt | ✅ | — | ✅ | ✅ | ✅ | ✅ |
| Bildschirmaufnahme | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ |
| Pfeile, Text, Formen, Textmarker | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ |
| Sensible Infos verpixeln / unscharf machen | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ |
| PDFs kommentieren | ✅ | ✅ | — | — | — | — |
| Den Text eines PDFs bearbeiten | ✅ | — | — | — | — | — |
| Text aus einem Bild kopieren (OCR) | ◐ ³ | — | ✅ | ✅ | — | ✅ |
| Ordner-Betrachter mit Filmstreifen und Raster | ✅ | — | — | — | — | — |
| Animierte GIFs öffnen und kommentieren | ✅ | — | — | — | — | — |
| Zuschneiden, Drehen, Größe ändern, Farbanpassungen | ✅ | ◐ | ◐ | ◐ | — | ✅ |
| Scrollende Aufnahme | — | — | ✅ | ✅ | — | ✅ |
| Bildschirmaufzeichnung | — | — | ✅ | — | — | ✅ |

✅ ja · ◐ teilweise · — nein

¹ Skitch für Windows wurde eingestellt. ² Kostenlos mit optionaler kostenpflichtiger Lizenz. ³ Vorerst nur unter macOS.

*Basierend auf der öffentlichen Dokumentation der jeweiligen Produkte, Stand November 2026. Einen Fehler entdeckt? Bitte eröffne ein Issue.*

**Noch nicht dabei:** Scrollende Aufnahme, Bildschirmaufzeichnung und Cloud-Links stehen auf der Roadmap. SkitchCraft konzentriert sich zuerst darauf, die alltäglichen Bildaufgaben richtig gut zu erledigen, und zwar offline.

## SkitchCraft herunterladen

SkitchCraft ist in der Beta. Tester erhalten die Installationsprogramme auf [skitchcraft.com](https://skitchcraft.com):

| System | Installationsprogramm |
|---|---|
| macOS (Apple Silicon und Intel) | `.dmg` |
| Windows | `.exe` |
| Linux (x86_64, ARM64) | `.AppImage` (jede Distribution), `.deb` (Debian, Ubuntu), `.rpm` (Fedora, openSUSE) oder Flatpak |

Die App aktualisiert sich selbst, außer dem Flatpak: Installieren Sie die neue `.flatpak`-Datei über die alte (`flatpak install --user SkitchCraft_<version>_<arch>.flatpak`).

Sie können sie auch in wenigen Minuten aus dem Quellcode bauen (siehe [Entwicklung](#development)):

```sh
git clone https://github.com/ErwannRobin/SkitchCraft.git
cd SkitchCraft
make setup && make bundle   # installers for this system land in target/release/bundle/
```

## Tastaturkurzbefehle

| Aktion | macOS | Windows / Linux |
|---|---|---|
| Befehlspalette | ⌘K | Ctrl+K |
| Einen Bereich / den Bildschirm aufnehmen | ⇧⌘2 / ⇧⌘1 | Ctrl+Shift+2 / Ctrl+Shift+1 |
| Bild / Ordner öffnen | ⌘O / ⇧⌘O | Ctrl+O / Ctrl+Shift+O |
| Ein Bild einsetzen | ⌘V | Ctrl+V |
| Das kommentierte Bild kopieren | ⌘C | Ctrl+C |
| Sichern / Sichern unter | ⌘S / ⇧⌘S | Ctrl+S / Ctrl+Shift+S |
| Bearbeitbares Dokument sichern | ⌥⌘S | Ctrl+Alt+S |
| Rasteransicht / Informationen | ⌘J / ⌘I | Ctrl+J / Ctrl+I |
| In einem PDF suchen | ⌘F | Ctrl+F |
| Werkzeuge: Auswählen, Pfeil, Text, Form, Stift, Verpixeln, Zuschneiden, Messen, Schritt | V A T R P B C M N | V A T R P B C M N |
| Alle Kurzbefehle | ⌘/ | Ctrl+/ |

<details>
<summary><b>Tipps und Grenzen, die man kennen sollte</b></summary>

- **Vollbild** (⌃⌘F unter macOS, ⌘↩ anderswo, der grüne Button, das Menü „Fenster“): Das Fenster füllt den ganzen Bildschirm ohne abgerundete Ecken oder transparenten Streifen und kehrt beim Verlassen zu seinem vorherigen Rahmen zurück. Auf jedem Weg dasselbe.
- **Mitteilungen** haben eine feste Liste von Arten (Sichern, Aufnahme, Zwischenablage, Bearbeiten, Dateiänderung, PDF, Teilen, Text, App, Fehler). **Einstellungen ▸ Mitteilungen** listet immer alle auf; jede kann als Hinweis eingeblendet, stummgeschaltet (nur in der Mitteilungszentrale behalten) oder ausgeblendet werden. Fehler lassen sich stummschalten, aber nie ausblenden. Die Zentrale (⌥⌘N) gruppiert die Einträge nach Art, neueste zuerst, mit einer Löschen-Schaltfläche pro Art.
- **PDF-Text** ist der echte Text der Seite: ziehen zum Auswählen, Doppelklick auf ein Wort, Dreifachklick auf eine Zeile, ⌘A wählt den Text der Seite aus, ⌘C kopiert ihn samt Zeilenumbrüchen (ist nichts ausgewählt, wird das Bild kopiert).
- **PDF-Text bearbeiten**: Mit dem Textwerkzeug eine Zeile anklicken, oder bei einer Auswahl die Eingabetaste drücken, oder Rechtsklick ▸ Text bearbeiten. Die Zeile wird direkt geändert und als echter Text in der Schrift der Seite gesichert, sofern sie die Buchstaben enthält, andernfalls in der nächstliegenden Standardschrift. Grenzen: Gedrehte und von rechts nach links verlaufende Zeilen lassen sich kopieren, aber nicht bearbeiten; Text in Form-XObjects oder Type-3-Schriften wird beim Sichern überdeckt statt entfernt; das Sichern eines passwortgeschützten PDFs wird abgelehnt.
- **PDF-Suche und Seiten**: ⌘F öffnet die Suchleiste über alle Seiten (⌘G / ⇧⌘G nächster / vorheriger Treffer, Esc schließt; Markierungen werden auf einer Seite, deren Bild bearbeitet wurde, nicht gezeichnet). ⌥↑ / ⌥↓ oder Bild↑ / Bild↓ wechseln die Seite; die Statusleiste zeigt „Seite n von m“ und nimmt eine Seitenzahl entgegen. Ein passwortgeschütztes PDF fragt nach seinem Passwort.
- **Raster** ist ⌘J (⌘G sucht den nächsten Treffer in einem PDF).

</details>

---

<a id="development"></a>
## Entwicklung

SkitchCraft ist eine [Tauri-2](https://v2.tauri.app/)-App: ein Rust-Kern (Dekodierung, Farbmanagement, Kachelpyramide, Annotations-Rasterizer, PDF-Writer) und eine React- + TypeScript-Oberfläche mit einem WebGL2-Kachel-Renderer.

Voraussetzungen: rustup (die in `rust-toolchain.toml` festgelegte Toolchain installiert sich selbst), Node.js 22+, GNU make und die [Tauri-2-Plattformvoraussetzungen](https://v2.tauri.app/start/prerequisites/) (Xcode Command Line Tools unter macOS; MSVC Build Tools und WebView2 unter Windows, nutze Git Bash für `make`; WebKitGTK 4.1 und GTK 3 unter Linux, siehe unten).

```sh
make setup      # install UI dependencies, fetch crates
make dev        # desktop app with hot reload
make dev-ui     # UI only, in a browser, with the mock backend
make check      # rustfmt + clippy + typecheck + all tests (pre-push gate)
make bench      # engine benchmark (quick synthetic set)
make selftest   # end-to-end self-test of the release app
make help       # every target
```

Die Screenshots in der README werden aus der Oberfläche mit dem Mock-Backend und Beispielbildern erzeugt: siehe [scripts/screenshots](../../scripts/screenshots/README.md).

### Linux

Installiere unter Debian oder Ubuntu zuerst die Systembibliotheken:

```sh
sudo apt-get install -y libwebkit2gtk-4.1-dev libgtk-3-dev libayatana-appindicator3-dev librsvg2-dev libxdo-dev libssl-dev
```

Unter Fedora:

```sh
sudo dnf install -y webkit2gtk4.1-devel gtk3-devel libappindicator-gtk3-devel librsvg2-devel libxdo-devel openssl-devel
```

Alle Linux-Installationsprogramme, auch das Flatpak, bauen Sie unter Linux oder auf einem Mac (in Docker) so:

```sh
make release-linux-setup   # once: system libraries, flatpak-builder and the Flatpak runtime (on a Mac: a Docker image)
make bundle-linux          # .AppImage, .deb, .rpm and .flatpak in target/release-linux/<version>/linux/
```

`make bundle` baut `.deb`-, `.rpm`- und `.AppImage`-Pakete. Hinweise:

- **Bildschirmaufnahme** nutzt das Screenshot-Werkzeug des Desktops, das im `PATH` gefunden wird: `spectacle` (KDE), `gnome-screenshot` (GNOME), `grim` + `slurp` (Sway, Hyprland) oder unter X11 `maim`, `scrot` oder ImageMagick `import`. In den Einstellungen siehst du, welches verwendet wird. Ist keines installiert, ist die Aufnahme deaktiviert.
- **Globale Aufnahme-Kurzbefehle** sind nur unter X11 zuverlässig. Unter Wayland lösen sie eventuell nur aus, solange ein SkitchCraft-Fenster den Fokus hat; nutze stattdessen die Aufnahme-Schaltflächen oder einen Desktop-Kurzbefehl.
- **Leeres Fenster** bei manchen GPU-Treibern (oft NVIDIA unter Wayland): mit `WEBKIT_DISABLE_DMABUF_RENDERER=1 skitchcraft` starten.
- Emoji-Stempel verwenden die Schrift *Noto Color Emoji*, falls installiert, sonst die mitgelieferten Grafiken.
- **Flatpak**: Die Aufnahme nutzt das auf dem Computer installierte Screenshot-Werkzeug (über `flatpak-spawn --host`). Bildschirmaufnahme und Videobearbeitung nutzen das `ffmpeg` der GNOME-Laufzeitumgebung, dem Codecs fehlen können; wenn sie scheitern, nutzen Sie das AppImage, das `.deb` oder das `.rpm`.

### Aufbau des Repositorys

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

### Dokumente

| Dokument | Zweck |
|---|---|
| [docs/PRD.md](../PRD.md) | Produktanforderungen und Zielarchitektur |
| [docs/decisions.md](../decisions.md) | Technische Entscheidungen und wann man sie überdenken sollte |
| [docs/openraster-compatibility.md](../openraster-compatibility.md) | Was einen ORA-Roundtrip übersteht |
| [docs/phase0/prototype-architecture.md](../phase0/prototype-architecture.md) | Modulverträge (Rust-APIs, IPC, `sc://`-Protokoll) |
| [docs/phase0/validation-plan.md](../phase0/validation-plan.md) | Leistungsfragen, Abbruchkriterien, Benchmark-Ablauf |

## Mitwirken

Fehlerberichte, Ideen, Übersetzungen und Pull Requests sind willkommen. Führe vor dem Öffnen eines Pull Requests `make check` aus (Formatierung, Lints, Typprüfungen und alle Tests). Die Oberflächentexte liegen in `app/src/i18n/locales/`, eine Datei pro Sprache, mit dem englischen Text als Schlüssel.

## Danksagungen

SkitchCraft steht auf den Schultern von [Tauri](https://tauri.app/), [pdf.js](https://mozilla.github.io/pdf.js/) (Apache-2.0), [lopdf](https://github.com/J-F-Liu/lopdf), [tiny-skia](https://github.com/RazrFalcon/tiny-skia), [resvg](https://github.com/linebender/resvg) und den Grafiken von [Fluent Emoji](https://github.com/microsoft/fluentui-emoji) (MIT). Inspiriert ist es von Skitch, der so beliebten Annotations-App. SkitchCraft ist ein unabhängiges Projekt, weder mit Evernote verbunden noch von Evernote unterstützt; Skitch ist eine Marke ihres Inhabers.

## Lizenz

SkitchCraft steht unter der [MIT-Lizenz](../../LICENSE). Mitgelieferte Grafiken behalten ihre eigene Lizenz: die [Fluent Emoji](../../assets/emoji/LICENSE) (MIT), die [Fluent UI System Icons](../../assets/icons/LICENSE) (MIT), [Community Sans](../../assets/fonts/OFL.txt) (SIL Open Font License 1.1) und die [Schrift Gabarito](../../site/public/fonts/OFL.txt) der Website (SIL Open Font License 1.1).
