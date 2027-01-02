<div align="center">

<img src="../../app/src/assets/app-icon.png" width="112" alt="SkitchCraft-icoon">

# SkitchCraft

### Capture. Annotate. Share.

**De snelle, gratis en opensource manier om alles uit te leggen met een afbeelding.**<br>
Leg je scherm vast, zet er een pijl in, maak privégegevens onleesbaar, voorzie een pdf van aantekeningen en ga door met je dag, op macOS, Windows en Linux.

[![GitHub stars](https://img.shields.io/github/stars/ErwannRobin/SkitchCraft?style=flat&logo=github&color=f0326e)](https://github.com/ErwannRobin/SkitchCraft/stargazers)
[![Latest release](https://img.shields.io/github/v/release/ErwannRobin/SkitchCraft?color=f0326e)](https://github.com/ErwannRobin/SkitchCraft/releases/latest)
[![MIT license](https://img.shields.io/github/license/ErwannRobin/SkitchCraft?color=111)](../../LICENSE)
![macOS](https://img.shields.io/badge/macOS-supported-111?logo=apple&logoColor=white)
![Windows](https://img.shields.io/badge/Windows-supported-0078D4?logo=windows&logoColor=white)
![Linux](https://img.shields.io/badge/Linux-supported-FCC624?logo=linux&logoColor=black)
[![Try it in your browser](https://img.shields.io/badge/try%20it-in%20your%20browser-f0326e)](https://skitchcraft.app/)
![Languages](https://img.shields.io/badge/languages-22-f0326e)
![Built with Tauri 2 and Rust](https://img.shields.io/badge/built%20with-Tauri%202%20%2B%20Rust-24C8DB?logo=tauri&logoColor=white)

[English](../../README.md) · [中文](README.zh.md) · [Español](README.es.md) · [हिन्दी](README.hi.md) · [العربية](README.ar.md) · [Português](README.pt.md) · [বাংলা](README.bn.md) · [Русский](README.ru.md) · [日本語](README.ja.md) · [Deutsch](README.de.md) · [Français](README.fr.md) · [한국어](README.ko.md) · [Italiano](README.it.md) · [Türkçe](README.tr.md) · [Tiếng Việt](README.vi.md) · [Bahasa Indonesia](README.id.md) · [Polski](README.pl.md) · **Nederlands** · [ไทย](README.th.md) · [Українська](README.uk.md)

<img src="../screenshots/nl/hero.png" alt="SkitchCraft voorziet een screenshot van een dashboard van aantekeningen: een pijl, een tekstballon, een markering, een stempel en gepixelde e-mailadressen" width="100%">

</div>

---

## Waarom SkitchCraft?

Meestal heb je geen fotobewerker nodig. Je moet iemand **iets laten zien**: een bug op een pagina, de juiste knop om op te klikken, de clausule die in een contract moet veranderen, de foto die je hebt gekozen. SkitchCraft is gemaakt voor precies dat moment.

- ⚡ **Direct.** Opent in een oogwenk en blijft snel bij afbeeldingen van 200 megapixel, dankzij een Rust-engine en een gpu-tegelrenderer.
- 🎯 **Vanzelfsprekend.** Eén werkbalk, grote vriendelijke pijlen, geen lagenpaneel om te leren. Heb je Skitch gebruikt, dan ken je het al.
- 🔒 **Privé.** Alles gebeurt op je eigen computer. Geen account, geen upload, geen abonnement. Verborgen delen worden in de pixels ingebrand en bij het exporteren gecontroleerd.
- 📄 **Meer dan screenshots.** Zet aantekeningen in pdf's, verbeter een typefout in de eigen tekst van een pdf, blader door een hele map, vergelijk twee afbeeldingen, voer een snelle bewerking uit.
- 🌍 **Overal.** Apps die vertrouwd aanvoelen op macOS, Windows en Linux, in 22 talen.
- 💸 **Gratis en opensource.** Voor altijd.

## Een korte rondleiding

<table>
<tr>
<td width="50%" valign="top">
<img src="../screenshots/annotate-dark.png" alt="Een landschap met aantekeningen in het donkere thema, met het paneel met stickers en stempels geopend"><br>
<b>Voorzie alles van aantekeningen.</b> Pijlen (recht of gebogen), tekst, rechthoeken, ellipsen, pen en markeerstift, stapnummers, stempels en emoji-stickers, allemaal met een contrasterende rand zodat ze op elke achtergrond leesbaar zijn. Licht en donker thema.
</td>
<td width="50%" valign="top">
<img src="../screenshots/pdf.png" alt="Een pdf van twee pagina's met gemarkeerde zoekresultaten en een paginastrook"><br>
<b>Pdf's, echt goed.</b> Open, annoteer en bewaar pdf's met alle gereedschappen. Selecteer en kopieer de echte tekst, doorzoek hem, volg de links en bewerk zelfs een regel tekst ter plekke: die wordt bewaard als echte tekst, in het eigen lettertype van de pagina.
</td>
</tr>
<tr>
<td width="50%" valign="top">
<img src="../screenshots/folder-grid.png" alt="Een map met afbeeldingen en een pdf in de rasterweergave"><br>
<b>Een echte afbeeldingenviewer.</b> Open een map, geen "bibliotheek". Blader door de afbeeldingen met de filmstrip, schakel over naar een raster (⌘J), sorteer op naam, datum, grootte of afmetingen, lees EXIF- en gps-metadata, vergelijk twee afbeeldingen naast elkaar.
</td>
<td width="50%" valign="top">
<img src="../screenshots/command-palette.png" alt="Het opdrachtenpalet boven een afbeelding met aantekeningen"><br>
<b>Toetsenbord eerst.</b> Elke actie staat met ⌘K binnen handbereik in het opdrachtenpalet, elk gereedschap heeft een sneltoets van één letter, en de knoppen kunnen hun sneltoetsen tonen terwijl je ze leert.
</td>
</tr>
</table>

## Functies

### 📸 Vastleggen
- **Gebied, venster of volledig scherm**, met globale sneltoetsen (⇧⌘2 gebied, ⇧⌘1 scherm) die ook werken als SkitchCraft op de achtergrond draait.
- **Plak** elke afbeelding vanaf het klembord (⌘V) of **sleep** een bestand naar het venster.
- Linux: gebruikt het eigen schermafbeeldingsprogramma van je desktop (Spectacle, GNOME Screenshot, grim + slurp, maim, scrot…).

### ✏️ Aantekeningen maken
- **Pijlen**, recht of gebogen, met taps toelopende punten in Skitch-stijl.
- **Tekst** met automatische gloed, zodat hij leesbaar blijft op drukke afbeeldingen.
- **Vormen**: rechthoeken (afgerond of niet) en ellipsen, met rand of gevuld.
- **Pen en markeerstift**, **stapnummers** (1, 2, 3…) voor handleidingen.
- **Spotlight**: dimt alles behalve een of meer gebieden (rechthoek of ellips), met instelbare sterkte.
- **Vergrootglas** (geavanceerde modus): een rechthoek of ellips die vergroot toont wat erachter ligt (1,5× tot 6×).
- **Meten** (geavanceerde modus): meet een afstand in pixels door te slepen, of de breedte en hoogte van een element met een klik (de randen worden automatisch gevonden); bij Retina-opnamen ook in logische pixels. Een meting kan als maatpijl op de afbeelding worden gestempeld.
- **Stempels**: Goedgekeurd, Afgewezen, Waarschuwing, Info, Opmerking, Liefde, Vertrouwelijk, In de wacht, met aanpasbare labels.
- **Emoji-stickers** uit een doorzoekbaar paneel.
- Verplaats, schaal, draai, kleur, dupliceer en rangschik elk object; de stijl volgt je selectie.
- **Onbeperkt ongedaan maken**, plus een tijdlijn met **actiegeschiedenis**: spring terug naar elke stap, of splits een eerdere versie af in een nieuw venster.

### 🕶️ Veilig verbergen
- **Pixels**, **effen blok** of **wissen**, in rechthoeken of ellipsen, met live voorbeeld.
- Verborgen delen worden **in de geëxporteerde pixels ingebrand en gecontroleerd**, nooit achtergelaten als verwijderbare laag. Bewaar je een bewerkbaar document dat de verborgen pixels nog bevat, dan verschijnt een privacywaarschuwing.

### 📄 Pdf's
- Open pdf's met meerdere pagina's, voorzie elke pagina met alle gereedschappen van aantekeningen en bewaar terug als pdf.
- **Selecteer, kopieer en doorzoek** de echte tekst van de pagina (⌘F, ⌘G / ⇧⌘G).
- **Tekst ter plekke bewerken**: dubbelklik op een regel, typ, en de tekst wordt bewaard als echte tekst, in het eigen lettertype van de pagina als daarin de letters zitten.
- Klikbare links, paginanavigatie (⌥↑ / ⌥↓), met wachtwoord beveiligde documenten.

### 🖼️ Bekijken en bladeren
- Opent **enorme afbeeldingen meteen**: een in tegels verdeelde, op de gpu gerenderde piramide met kleurbeheer (ingebedde ICC-profielen worden omgezet naar sRGB).
- **Filmstrip van de map** en **rasterweergave** met een miniatuurcache; pdf's verschijnen met hun pagina's in de strip.
- **Geanimeerde GIF-, APNG- en WebP-bestanden** worden afgespeeld en kunnen met alle gereedschappen van aantekeningen worden voorzien; **video's** (MP4, MOV, WebM) worden afgespeeld en kunnen worden gedraaid of gespiegeld.
- **Infovenster** met camera-, lens-, belichtings-, datum- en gps-metadata.
- **Vergelijk** twee afbeeldingen naast elkaar met gesynchroniseerd zoomen en verschuiven.
- **Kopieer tekst uit elke afbeelding** (op macOS via tekstherkenning op het apparaat).

### 🪄 Snelle bewerkingen
- **Bijsnijden** met beeldverhoudingen, **rechtzetten** en **perspectiefcorrectie**.
- **Draaien** met 90° of een willekeurige hoek, **spiegelen**, **formaat wijzigen**.
- **Kleuren aanpassen**: helderheid, contrast, verzadiging, belichting, temperatuur.
- Slimme opdrachten op het apparaat zelf: **achtergrond verwijderen** (macOS), **vergroten 2× / 4×**, **canvas vergroten**, **een document rechtzetten**, **rode ogen corrigeren**. Zonder cloud.

### 💾 Bestanden en delen
- Exporteer naar **PNG, JPEG, WebP, TIFF, BMP, OpenRaster** en **PDF**, en naar geanimeerde **GIF / APNG / WebP**.
- **Bewerkbare `.skitchcraft`-documenten**: open ze later opnieuw en elke pijl is nog steeds een pijl. Het zijn onder de motorkap OpenRaster-bestanden, dus andere apps kunnen ze nog steeds tonen.
- **Kopieer** de afgevlakte afbeelding (⌘C), **sleep** hem rechtstreeks uit het venster naar een chat of e-mail, of gebruik het **Deel**-menu van het systeem.
- **Herstel na een crash** biedt niet-bewaard werk bij de volgende start opnieuw aan; externe wijzigingen aan een geopend bestand worden gedetecteerd.

### 🧭 Gebruiksgemak
- 22 interfacetalen, volgens je systeem of te kiezen in de instellingen.
- Licht en donker thema, meerdere vensters, echt schermvullend werken, een meldingencentrum met instellingen per soort.
- Gebouwd met toegankelijkheid in gedachten: toetsenbordbediening overal, voorzien van labels.

## Hoe het zich verhoudt

| | **SkitchCraft** | Skitch | CleanShot X | Shottr | Flameshot | ShareX |
|---|:-:|:-:|:-:|:-:|:-:|:-:|
| macOS | ✅ | ✅ | ✅ | ✅ | ✅ | — |
| Windows | ✅ | — ¹ | — | — | ✅ | ✅ |
| Linux | ✅ | — | — | — | ✅ | — |
| Gratis | ✅ | ✅ | — | ◐ ² | ✅ | ✅ |
| Opensource | ✅ | — | — | — | ✅ | ✅ |
| Actief onderhouden | ✅ | — | ✅ | ✅ | ✅ | ✅ |
| Schermafbeelding maken | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ |
| Pijlen, tekst, vormen, markeerstift | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ |
| Gevoelige info pixeleren / vervagen | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ |
| Aantekeningen in pdf's | ✅ | ✅ | — | — | — | — |
| De tekst van een pdf bewerken | ✅ | — | — | — | — | — |
| Tekst uit een afbeelding kopiëren (OCR) | ◐ ³ | — | ✅ | ✅ | — | ✅ |
| Mapviewer met filmstrip en raster | ✅ | — | — | — | — | — |
| Geanimeerde GIF's openen en van aantekeningen voorzien | ✅ | — | — | — | — | — |
| Bijsnijden, draaien, formaat wijzigen, kleuraanpassingen | ✅ | ◐ | ◐ | ◐ | — | ✅ |
| Scrollende opname | — | — | ✅ | ✅ | — | ✅ |
| Schermopname | — | — | ✅ | — | — | ✅ |

✅ ja · ◐ gedeeltelijk · — nee

¹ Skitch voor Windows is stopgezet. ² Gratis met een optionele betaalde licentie. ³ Voorlopig alleen op macOS.

*Gebaseerd op de openbare documentatie van elk product per november 2026. Een fout gespot? Open dan een issue.*

**Nog niet in de lijst:** scrollende opname, schermopname en cloudlinks staan op de roadmap. SkitchCraft richt zich eerst op het heel goed uitvoeren van de dagelijkse afbeeldingstaken, offline.

## SkitchCraft downloaden

SkitchCraft is in bèta. Testers krijgen de installatiebestanden via [skitchcraft.com](https://skitchcraft.com):

| Systeem | Installatiebestand |
|---|---|
| macOS (Apple silicon en Intel) | `.dmg` |
| Windows | `.exe` |
| Linux (x86_64, ARM64) | `.AppImage` (elke distributie), `.deb` (Debian, Ubuntu), `.rpm` (Fedora, openSUSE) of Flatpak |

De app werkt zichzelf bij, behalve de Flatpak: installeer het nieuwe `.flatpak`-bestand over het oude (`flatpak install --user SkitchCraft_<version>_<arch>.flatpak`).

Je kunt hem ook in een paar minuten uit de broncode bouwen (zie [Ontwikkeling](#development)):

```sh
git clone https://github.com/ErwannRobin/SkitchCraft.git
cd SkitchCraft
make setup && make bundle   # installers for this system land in target/release/bundle/
```

## Toetscombinaties

| Actie | macOS | Windows / Linux |
|---|---|---|
| Opdrachtenpalet | ⌘K | Ctrl+K |
| Een gebied / het scherm vastleggen | ⇧⌘2 / ⇧⌘1 | Ctrl+Shift+2 / Ctrl+Shift+1 |
| Afbeelding / map openen | ⌘O / ⇧⌘O | Ctrl+O / Ctrl+Shift+O |
| Een afbeelding plakken | ⌘V | Ctrl+V |
| De afbeelding met aantekeningen kopiëren | ⌘C | Ctrl+C |
| Bewaar / Bewaar als | ⌘S / ⇧⌘S | Ctrl+S / Ctrl+Shift+S |
| Bewerkbaar document bewaren | ⌥⌘S | Ctrl+Alt+S |
| Rasterweergave / Infovenster | ⌘J / ⌘I | Ctrl+J / Ctrl+I |
| Zoeken in een pdf | ⌘F | Ctrl+F |
| Gereedschappen: selecteren, pijl, tekst, vorm, pen, verbergen, bijsnijden, meten, stap | V A T R P B C M N | V A T R P B C M N |
| Alle sneltoetsen | ⌘/ | Ctrl+/ |

<details>
<summary><b>Tips en beperkingen die het weten waard zijn</b></summary>

- **Schermvullend** (⌃⌘F op macOS, ⌘↩ elders, de groene knop, het menu Venster): het venster vult het hele scherm zonder afgeronde hoeken of doorzichtige rand en keert bij het verlaten terug naar zijn vorige formaat. Op elke manier hetzelfde.
- **Meldingen** hebben een vaste lijst met soorten (bewaren, vastleggen, klembord, bewerken, bestandswijziging, pdf, delen, tekst, app, fout). **Instellingen ▸ Meldingen** toont ze altijd allemaal; elke soort kan worden getoond als banner, gedempt (alleen bewaard in het meldingencentrum) of verborgen. Fouten kunnen worden gedempt maar nooit verborgen. Het centrum (⌥⌘N) groepeert items per soort, nieuwste eerst, met een knop Wis per soort.
- **Pdf-tekst** is de echte tekst van de pagina: sleep om te selecteren, dubbelklik op een woord, drievoudig klikken op een regel, ⌘A selecteert de tekst van de pagina, ⌘C kopieert hem met zijn regeleinden (als er niets is geselecteerd, wordt de afbeelding gekopieerd).
- **Pdf-tekst bewerken**: klik met het gereedschap Tekst op een regel, of druk op Return bij een selectie, of klik met de rechtermuisknop ▸ Tekst bewerken. De regel wordt ter plekke gewijzigd en bewaard als echte tekst in het eigen lettertype van de pagina als daarin de letters zitten, anders in het dichtstbijzijnde standaardlettertype. Beperkingen: gedraaide regels en regels van rechts naar links kunnen worden gekopieerd maar niet bewerkt; tekst in form-XObjects of Type 3-lettertypen wordt bij het bewaren afgedekt in plaats van verwijderd; het bewaren van een met wachtwoord beveiligde pdf wordt geweigerd.
- **Zoeken in pdf en pagina's**: ⌘F opent de zoekbalk over alle pagina's (⌘G / ⇧⌘G volgend / vorig resultaat, Esc sluit; markeringen worden niet getekend op een pagina waarvan de afbeelding is bewerkt). ⌥↑ / ⌥↓ of PageUp / PageDown wisselen van pagina; de statusbalk toont "Pagina n van m" en accepteert een paginanummer. Een met wachtwoord beveiligde pdf vraagt om zijn wachtwoord.
- **Raster** is ⌘J (⌘G zoekt het volgende resultaat in een pdf).

</details>

---

<a id="development"></a>
## Ontwikkeling

SkitchCraft is een [Tauri 2](https://v2.tauri.app/)-app: een Rust-kern (decodering, kleurbeheer, tegelpiramide, rasterizer voor aantekeningen, pdf-schrijver) en een React + TypeScript-interface met een WebGL2-tegelrenderer.

Vereisten: rustup (de vastgepinde toolchain in `rust-toolchain.toml` installeert zichzelf), Node.js 22+, GNU make en de [Tauri 2-platformvereisten](https://v2.tauri.app/start/prerequisites/) (Xcode Command Line Tools op macOS; MSVC Build Tools en WebView2 op Windows, gebruik Git Bash voor `make`; WebKitGTK 4.1 en GTK 3 op Linux, zie hieronder).

```sh
make setup      # install UI dependencies, fetch crates
make dev        # desktop app with hot reload
make dev-ui     # UI only, in a browser, with the mock backend
make check      # rustfmt + clippy + typecheck + all tests (pre-push gate)
make bench      # engine benchmark (quick synthetic set)
make selftest   # end-to-end self-test of the release app
make help       # every target
```

De screenshots in de README worden gegenereerd vanuit de interface met de mock-backend en voorbeeldafbeeldingen: zie [scripts/screenshots](../../scripts/screenshots/README.md).

### Linux

Installeer op Debian of Ubuntu eerst de systeembibliotheken:

```sh
sudo apt-get install -y libwebkit2gtk-4.1-dev libgtk-3-dev libayatana-appindicator3-dev librsvg2-dev libxdo-dev libssl-dev
```

Op Fedora:

```sh
sudo dnf install -y webkit2gtk4.1-devel gtk3-devel libappindicator-gtk3-devel librsvg2-devel libxdo-devel openssl-devel
```

Alle Linux-installatiebestanden, de Flatpak inbegrepen, bouw je op Linux of op een Mac (in Docker) zo:

```sh
make release-linux-setup   # once: system libraries, flatpak-builder and the Flatpak runtime (on a Mac: a Docker image)
make bundle-linux          # .AppImage, .deb, .rpm and .flatpak in target/release-linux/<version>/linux/
```

`make bundle` bouwt `.deb`-, `.rpm`- en `.AppImage`-pakketten. Opmerkingen:

- **Schermopname** gebruikt het eigen schermafbeeldingsprogramma van de desktop, te vinden op `PATH`: `spectacle` (KDE), `gnome-screenshot` (GNOME), `grim` + `slurp` (Sway, Hyprland), of op X11 `maim`, `scrot` of ImageMagick `import`. In de instellingen zie je welke wordt gebruikt. Is er geen geïnstalleerd, dan staat vastleggen uit.
- **Globale sneltoetsen voor vastleggen** zijn alleen op X11 betrouwbaar. Op Wayland reageren ze mogelijk alleen als een SkitchCraft-venster de focus heeft; gebruik in plaats daarvan de knoppen voor vastleggen of een sneltoets van je desktop.
- **Leeg venster** bij sommige gpu-drivers (vaak NVIDIA op Wayland): start met `WEBKIT_DISABLE_DMABUF_RENDERER=1 skitchcraft`.
- Emoji-stempels gebruiken het lettertype *Noto Color Emoji* als dat is geïnstalleerd, anders de meegeleverde afbeeldingen.
- **Flatpak**: vastleggen gebruikt het screenshotprogramma dat op de computer staat (via `flatpak-spawn --host`). Schermopname en videobewerking gebruiken de `ffmpeg` van de GNOME-runtime, die codecs kan missen; lukt het niet, gebruik dan de AppImage, de `.deb` of de `.rpm`.

### Indeling van de repository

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

### Documenten

| Document | Doel |
|---|---|
| [docs/PRD.md](../PRD.md) | Productvereisten en doelarchitectuur |
| [docs/decisions.md](../decisions.md) | Technische beslissingen en wanneer je ze moet heroverwegen |
| [docs/openraster-compatibility.md](../openraster-compatibility.md) | Wat een ORA-roundtrip overleeft |
| [docs/phase0/prototype-architecture.md](../phase0/prototype-architecture.md) | Modulecontracten (Rust-API's, IPC, `sc://`-protocol) |
| [docs/phase0/validation-plan.md](../phase0/validation-plan.md) | Prestatievragen, exitcriteria, benchmarkprocedure |

## Bijdragen

Bugmeldingen, ideeën, vertalingen en pull requests zijn welkom. Voer voordat je een pull request opent `make check` uit (opmaak, lints, typecontroles en alle tests). Interfaceteksten staan in `app/src/i18n/locales/`, één bestand per taal, met de Engelse tekst als sleutel.

## Dankwoord

SkitchCraft staat op de schouders van [Tauri](https://tauri.app/), [pdf.js](https://mozilla.github.io/pdf.js/) (Apache-2.0), [lopdf](https://github.com/J-F-Liu/lopdf), [tiny-skia](https://github.com/RazrFalcon/tiny-skia), [resvg](https://github.com/linebender/resvg) en de [Fluent Emoji](https://github.com/microsoft/fluentui-emoji)-afbeeldingen (MIT). Het is geïnspireerd op Skitch, de geliefde app voor aantekeningen op afbeeldingen. SkitchCraft is een onafhankelijk project, niet verbonden aan of goedgekeurd door Evernote; Skitch is een handelsmerk van de eigenaar.

## Licentie

SkitchCraft wordt uitgebracht onder de [MIT-licentie](../../LICENSE). Meegeleverde afbeeldingen houden hun eigen licentie: de [Fluent Emoji](../../assets/emoji/LICENSE) (MIT), de [Fluent UI System Icons](../../assets/icons/LICENSE) (MIT), [Community Sans](../../assets/fonts/OFL.txt) (SIL Open Font License 1.1) en het [lettertype Gabarito](../../site/public/fonts/OFL.txt) van de website (SIL Open Font License 1.1).
