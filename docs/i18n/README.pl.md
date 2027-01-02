<div align="center">

<img src="../../app/src/assets/app-icon.png" width="112" alt="Ikona SkitchCraft">

# SkitchCraft

### Capture. Annotate. Share.

**Szybki, darmowy i otwartoźródłowy sposób, by wyjaśnić wszystko obrazem.**<br>
Złap ekran, dorysuj strzałkę, zasłoń to, co prywatne, opisz PDF i idź dalej, na macOS, Windows i Linuksie.

[![GitHub stars](https://img.shields.io/github/stars/ErwannRobin/SkitchCraft?style=flat&logo=github&color=f0326e)](https://github.com/ErwannRobin/SkitchCraft/stargazers)
[![Latest release](https://img.shields.io/github/v/release/ErwannRobin/SkitchCraft?color=f0326e)](https://github.com/ErwannRobin/SkitchCraft/releases/latest)
[![MIT license](https://img.shields.io/github/license/ErwannRobin/SkitchCraft?color=111)](../../LICENSE)
![macOS](https://img.shields.io/badge/macOS-supported-111?logo=apple&logoColor=white)
![Windows](https://img.shields.io/badge/Windows-supported-0078D4?logo=windows&logoColor=white)
![Linux](https://img.shields.io/badge/Linux-supported-FCC624?logo=linux&logoColor=black)
[![Try it in your browser](https://img.shields.io/badge/try%20it-in%20your%20browser-f0326e)](https://skitchcraft.app/)
![Languages](https://img.shields.io/badge/languages-22-f0326e)
![Built with Tauri 2 and Rust](https://img.shields.io/badge/built%20with-Tauri%202%20%2B%20Rust-24C8DB?logo=tauri&logoColor=white)

[English](../../README.md) · [中文](README.zh.md) · [Español](README.es.md) · [हिन्दी](README.hi.md) · [العربية](README.ar.md) · [Português](README.pt.md) · [বাংলা](README.bn.md) · [Русский](README.ru.md) · [日本語](README.ja.md) · [Deutsch](README.de.md) · [Français](README.fr.md) · [한국어](README.ko.md) · [Italiano](README.it.md) · [Türkçe](README.tr.md) · [Tiếng Việt](README.vi.md) · [Bahasa Indonesia](README.id.md) · **Polski** · [Nederlands](README.nl.md) · [ไทย](README.th.md) · [Українська](README.uk.md)

<img src="../screenshots/pl/hero.png" alt="SkitchCraft opisuje zrzut ekranu panelu: strzałka, dymek, wyróżnienie, pieczątka i spikselizowane adresy e-mail" width="100%">

</div>

---

## Dlaczego SkitchCraft?

Najczęściej nie potrzebujesz edytora zdjęć. Potrzebujesz **coś komuś pokazać**: błąd na stronie, właściwy przycisk do kliknięcia, klauzulę do zmiany w umowie, wybrane zdjęcie. SkitchCraft powstał właśnie na taką chwilę.

- ⚡ **Natychmiast.** Otwiera się w mgnieniu oka i pozostaje szybki nawet przy obrazach o rozdzielczości 200 megapikseli, dzięki silnikowi w Ruście i kafelkowemu rendererowi na GPU.
- 🎯 **Oczywisty.** Jeden pasek narzędzi, duże przyjazne strzałki, żadnego panelu warstw do nauczenia się. Jeśli używałeś Skitcha, już to znasz.
- 🔒 **Prywatny.** Wszystko dzieje się na Twoim komputerze. Bez konta, bez wysyłania plików, bez subskrypcji. Zasłonięte fragmenty są wypalane w pikselach i sprawdzane przy eksporcie.
- 📄 **Więcej niż zrzuty ekranu.** Opisuj pliki PDF, popraw literówkę w oryginalnym tekście PDF-a, przeglądaj cały folder, porównuj dwa obrazy, szybko coś zmień.
- 🌍 **Wszędzie.** Aplikacje, które na macOS, Windows i Linuksie czują się jak u siebie, w 22 językach.
- 💸 **Darmowy i otwartoźródłowy.** Na zawsze.

## Krótki przegląd

<table>
<tr>
<td width="50%" valign="top">
<img src="../screenshots/annotate-dark.png" alt="Krajobraz opisywany w ciemnym motywie, z otwartym panelem naklejek i pieczątek"><br>
<b>Opisuj wszystko.</b> Strzałki (proste lub zakrzywione), tekst, prostokąty, elipsy, pióro i zakreślacz, numery kroków, pieczątki i naklejki z emoji, każde z kontrastowym obrysem, by było czytelne na każdym tle. Jasny i ciemny motyw.
</td>
<td width="50%" valign="top">
<img src="../screenshots/pdf.png" alt="Dwustronicowy PDF z podświetlonymi wynikami wyszukiwania i paskiem stron"><br>
<b>PDF-y na serio.</b> Otwieraj, opisuj i zapisuj pliki PDF za pomocą wszystkich narzędzi. Zaznaczaj i kopiuj prawdziwy tekst, przeszukuj go, klikaj jego linki, a nawet edytuj linijkę tekstu w miejscu: zapisze się jako prawdziwy tekst, czcionką samej strony.
</td>
</tr>
<tr>
<td width="50%" valign="top">
<img src="../screenshots/folder-grid.png" alt="Folder z obrazami i plikiem PDF w widoku siatki"><br>
<b>Prawdziwa przeglądarka obrazów.</b> Otwórz folder, a nie „bibliotekę”. Przeglądaj obrazy na pasku miniatur, przełącz się na siatkę (⌘J), sortuj według nazwy, daty, rozmiaru lub wymiarów, czytaj metadane EXIF i GPS, porównuj dwa obrazy obok siebie.
</td>
<td width="50%" valign="top">
<img src="../screenshots/command-palette.png" alt="Paleta poleceń nad opisanym obrazem"><br>
<b>Najpierw klawiatura.</b> Każda czynność jest na wyciągnięcie ręki w palecie poleceń pod ⌘K, każde narzędzie ma skrót z jednej litery, a przyciski mogą pokazywać swoje skróty, dopóki się ich uczysz.
</td>
</tr>
</table>

## Funkcje

### 📸 Zrzuty
- **Obszar, okno lub cały ekran**, z globalnymi skrótami (⇧⌘2 obszar, ⇧⌘1 ekran), które działają nawet wtedy, gdy SkitchCraft jest w tle.
- **Wklejaj** dowolny obraz ze schowka (⌘V) lub **upuszczaj** plik na okno.
- Linux: korzysta z natywnego narzędzia do zrzutów ekranu Twojego pulpitu (Spectacle, GNOME Screenshot, grim + slurp, maim, scrot…).

### ✏️ Opisywanie
- **Strzałki**, proste lub zakrzywione, z zwężanymi grotami w stylu Skitcha.
- **Tekst** z automatyczną poświatą, dzięki której pozostaje czytelny na zatłoczonych obrazach.
- **Kształty**: prostokąty (zaokrąglone lub nie) i elipsy, z samym obrysem lub wypełnione.
- **Pióro i zakreślacz**, **numery kroków** (1, 2, 3…) do instrukcji.
- **Reflektor**: przyciemnia wszystko poza jednym lub kilkoma obszarami (prostokąt lub elipsa), z regulowaną siłą.
- **Lupa** (tryb zaawansowany): prostokąt lub elipsa pokazująca w powiększeniu to, co jest za nią (od 1,5× do 6×).
- **Pomiar** (tryb zaawansowany): mierzy odległość w pikselach przez przeciągnięcie albo szerokość i wysokość elementu po kliknięciu (krawędzie są wykrywane automatycznie); dla zrzutów Retina także w pikselach logicznych. Pomiar można odbić na obrazie jako strzałkę wymiarową.
- **Pieczątki**: Zatwierdzone, Odrzucone, Uwaga, Info, Notatka, Uwielbiam, Poufne, Wstrzymane, z edytowalnymi etykietami.
- **Naklejki z emoji** z panelu z wyszukiwarką.
- Przesuwaj, zmieniaj rozmiar, obracaj, przekolorowuj, duplikuj i porządkuj dowolny obiekt; styl podąża za Twoim zaznaczeniem.
- **Nieograniczone cofanie** oraz oś czasu **historii działań**: wróć do dowolnego kroku albo rozgałęź dawną wersję do nowego okna.

### 🕶️ Bezpieczne ukrywanie
- **Pikselizacja**, **pełny blok** lub **wymazanie**, w prostokątach albo elipsach, z podglądem na żywo.
- Zasłonięte fragmenty są **wypalane w eksportowanych pikselach i weryfikowane**, nigdy nie zostają jako warstwa, którą można usunąć. Zapisanie edytowalnego dokumentu, który nadal zawiera ukryte piksele, wyświetla ostrzeżenie o prywatności.

### 📄 PDF-y
- Otwieraj wielostronicowe PDF-y, opisuj dowolną stronę wszystkimi narzędziami, zapisuj z powrotem do PDF.
- **Zaznaczaj, kopiuj i przeszukuj** prawdziwy tekst strony (⌘F, ⌘G / ⇧⌘G).
- **Edytuj tekst w miejscu**: kliknij linijkę dwukrotnie, wpisz, a zapisze się jako prawdziwy tekst, czcionką samej strony, jeśli ma potrzebne litery.
- Klikalne linki, nawigacja po stronach (⌥↑ / ⌥↓), dokumenty chronione hasłem.

### 🖼️ Podgląd i przeglądanie
- Otwiera **ogromne obrazy natychmiast**: kafelkowa piramida renderowana na GPU z zarządzaniem kolorem (osadzone profile ICC są konwertowane do sRGB).
- **Pasek miniatur folderu** i **widok siatki** z pamięcią podręczną miniatur; PDF-y pojawiają się na pasku razem ze swoimi stronami.
- **Animowane GIF-y, APNG i WebP** odtwarzają się i można je opisywać wszystkimi narzędziami; **filmy** (MP4, MOV, WebM) odtwarzają się i można je obracać lub odbijać.
- **Inspektor** z metadanymi aparatu, obiektywu, ekspozycji, daty i GPS.
- **Porównuj** dwa obrazy obok siebie z zsynchronizowanym powiększaniem i przesuwaniem.
- **Kopiuj tekst z dowolnego obrazu** (na macOS dzięki rozpoznawaniu tekstu na urządzeniu).

### 🪄 Szybkie poprawki
- **Kadrowanie** z proporcjami, **prostowanie** i korekcja **perspektywy**.
- **Obrót** o 90° lub dowolny kąt, **odbicie**, **zmiana rozmiaru**.
- **Dopasowanie kolorów**: jasność, kontrast, nasycenie, ekspozycja, temperatura.
- Inteligentne polecenia działające na urządzeniu: **usuń tło** (macOS), **powiększ 2× / 4×**, **powiększ płótno**, **wyprostuj dokument**, **usuń czerwone oczy**. Bez chmury.

### 💾 Pliki i udostępnianie
- Eksport do **PNG, JPEG, WebP, TIFF, BMP, OpenRaster** i **PDF** oraz do animowanych **GIF / APNG / WebP**.
- **Edytowalne dokumenty `.skitchcraft`**: otwórz je później, a każda strzałka nadal będzie strzałką. W środku to pliki OpenRaster, więc inne aplikacje nadal mogą je wyświetlić.
- **Kopiuj** spłaszczony obraz (⌘C), **przeciągaj** go prosto z okna do czatu lub wiadomości e-mail albo skorzystaj z systemowego menu **Udostępnij**.
- **Odzyskiwanie po awarii** oferuje niezapisaną pracę przy następnym uruchomieniu; zewnętrzne zmiany otwartego pliku są wykrywane.

### 🧭 Wygoda
- 22 języki interfejsu, zgodnie z systemem lub wybrane w Ustawieniach.
- Jasny i ciemny motyw, wiele okien, prawdziwy pełny ekran, centrum powiadomień z ustawieniami dla każdego rodzaju.
- Zbudowany z myślą o dostępności: obsługa klawiaturą wszędzie, opisane kontrolki.

## Jak wypada na tle innych

| | **SkitchCraft** | Skitch | CleanShot X | Shottr | Flameshot | ShareX |
|---|:-:|:-:|:-:|:-:|:-:|:-:|
| macOS | ✅ | ✅ | ✅ | ✅ | ✅ | — |
| Windows | ✅ | — ¹ | — | — | ✅ | ✅ |
| Linux | ✅ | — | — | — | ✅ | — |
| Darmowy | ✅ | ✅ | — | ◐ ² | ✅ | ✅ |
| Otwarty kod | ✅ | — | — | — | ✅ | ✅ |
| Aktywnie rozwijany | ✅ | — | ✅ | ✅ | ✅ | ✅ |
| Zrzut ekranu | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ |
| Strzałki, tekst, kształty, zakreślacz | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ |
| Pikselizacja / rozmycie wrażliwych danych | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ |
| Opisywanie PDF-ów | ✅ | ✅ | — | — | — | — |
| Edycja tekstu w PDF-ie | ✅ | — | — | — | — | — |
| Kopiowanie tekstu z obrazu (OCR) | ◐ ³ | — | ✅ | ✅ | — | ✅ |
| Przeglądarka folderów z paskiem miniatur i siatką | ✅ | — | — | — | — | — |
| Otwieranie i opisywanie animowanych GIF-ów | ✅ | — | — | — | — | — |
| Kadrowanie, obrót, zmiana rozmiaru, korekta kolorów | ✅ | ◐ | ◐ | ◐ | — | ✅ |
| Zrzut przewijany | — | — | ✅ | ✅ | — | ✅ |
| Nagrywanie ekranu | — | — | ✅ | — | — | ✅ |

✅ tak · ◐ częściowo · — nie

¹ Skitch dla Windows został wycofany. ² Darmowy z opcjonalną płatną licencją. ³ Na razie tylko macOS.

*Na podstawie publicznej dokumentacji każdego produktu, stan na listopad 2026. Zauważyłeś błąd? Otwórz zgłoszenie (issue).*

**Jeszcze ich nie ma:** zrzuty przewijane, nagrywanie ekranu i linki w chmurze są w planach. SkitchCraft koncentruje się najpierw na tym, by bardzo dobrze wykonywać codzienne zadania z obrazami, offline.

## Pobierz SkitchCraft

SkitchCraft jest w fazie beta. Testerzy pobierają instalatory z [skitchcraft.com](https://skitchcraft.com):

| System | Instalator |
|---|---|
| macOS (Apple silicon i Intel) | `.dmg` |
| Windows | `.exe` |
| Linux (x86_64, ARM64) | `.AppImage` (dowolna dystrybucja), `.deb` (Debian, Ubuntu), `.rpm` (Fedora, openSUSE) lub Flatpak |

Aplikacja aktualizuje się sama, poza Flatpakiem: zainstaluj nowy plik `.flatpak` na starym (`flatpak install --user SkitchCraft_<version>_<arch>.flatpak`).

Możesz też zbudować ją ze źródeł w kilka minut (zobacz [Rozwój](#development)):

```sh
git clone https://github.com/ErwannRobin/SkitchCraft.git
cd SkitchCraft
make setup && make bundle   # installers for this system land in target/release/bundle/
```

## Skróty klawiszowe

| Czynność | macOS | Windows / Linux |
|---|---|---|
| Paleta poleceń | ⌘K | Ctrl+K |
| Zrzut obszaru / ekranu | ⇧⌘2 / ⇧⌘1 | Ctrl+Shift+2 / Ctrl+Shift+1 |
| Otwórz obraz / folder | ⌘O / ⇧⌘O | Ctrl+O / Ctrl+Shift+O |
| Wklej obraz | ⌘V | Ctrl+V |
| Kopiuj opisany obraz | ⌘C | Ctrl+C |
| Zapisz / Zapisz jako | ⌘S / ⇧⌘S | Ctrl+S / Ctrl+Shift+S |
| Zapisz edytowalny dokument | ⌥⌘S | Ctrl+Alt+S |
| Widok siatki / Inspektor | ⌘J / ⌘I | Ctrl+J / Ctrl+I |
| Znajdź w PDF-ie | ⌘F | Ctrl+F |
| Narzędzia: zaznacz, strzałka, tekst, kształt, pióro, ukryj, kadruj, pomiar, krok | V A T R P B C M N | V A T R P B C M N |
| Wszystkie skróty | ⌘/ | Ctrl+/ |

<details>
<summary><b>Wskazówki i ograniczenia, które warto znać</b></summary>

- **Pełny ekran** (⌃⌘F na macOS, ⌘↩ gdzie indziej, zielony przycisk, menu Okno): okno wypełnia cały ekran, bez zaokrąglonych rogów i przezroczystego paska, a po wyjściu wraca do poprzedniej ramki. Tak samo każdą z dróg.
- **Powiadomienia** mają stałą listę rodzajów (zapis, zrzut, schowek, edycja, zmiana pliku, PDF, udostępnianie, tekst, aplikacja, błąd). **Ustawienia ▸ Powiadomienia** zawsze wyświetlają je wszystkie; każdy rodzaj można pokazywać jako dymek, wyciszyć (zostaje tylko w centrum powiadomień) albo ukryć. Błędy można wyciszyć, ale nigdy ukryć. Centrum (⌥⌘N) grupuje wpisy według rodzaju, od najnowszych, z przyciskiem Wyczyść dla każdego rodzaju.
- **Tekst PDF** to prawdziwy tekst strony: przeciągnij, by zaznaczyć, kliknij dwukrotnie słowo, trzykrotnie linijkę, ⌘A zaznacza tekst strony, ⌘C kopiuje go wraz z podziałami wierszy (gdy nic nie jest zaznaczone, kopiowany jest obraz).
- **Edycja tekstu PDF**: narzędziem Tekst kliknij linijkę, albo naciśnij Enter przy zaznaczeniu, albo kliknij prawym przyciskiem ▸ Edytuj tekst. Linijka zmienia się w miejscu i zapisuje jako prawdziwy tekst czcionką samej strony, jeśli ma potrzebne litery, w przeciwnym razie najbliższą czcionką standardową. Ograniczenia: linijki obrócone i pisane od prawej do lewej można kopiować, ale nie edytować; tekst w form XObjects lub czcionkach Type 3 jest przy zapisie zakrywany, a nie usuwany; zapis PDF-a chronionego hasłem jest odrzucany.
- **Wyszukiwanie w PDF-ie i strony**: ⌘F otwiera pasek wyszukiwania obejmujący wszystkie strony (⌘G / ⇧⌘G następny / poprzedni wynik, Esc zamyka; wyróżnienia nie są rysowane na stronie, której obraz był edytowany). ⌥↑ / ⌥↓ lub PageUp / PageDown zmieniają stronę; pasek stanu pokazuje „Strona n z m” i przyjmuje numer strony. PDF chroniony hasłem prosi o hasło.
- **Siatka** to ⌘J (⌘G znajduje następny wynik w PDF-ie).

</details>

---

<a id="development"></a>
## Rozwój

SkitchCraft to aplikacja [Tauri 2](https://v2.tauri.app/): rdzeń w Ruście (dekodowanie, zarządzanie kolorem, piramida kafelków, rasteryzator adnotacji, zapis PDF) oraz interfejs w React + TypeScript z kafelkowym rendererem WebGL2.

Wymagania: rustup (przypięty toolchain z `rust-toolchain.toml` instaluje się sam), Node.js 22+, GNU make oraz [wymagania platformowe Tauri 2](https://v2.tauri.app/start/prerequisites/) (Xcode Command Line Tools na macOS; MSVC Build Tools i WebView2 w Windows, do `make` użyj Git Bash; WebKitGTK 4.1 i GTK 3 w Linuksie, zobacz niżej).

```sh
make setup      # install UI dependencies, fetch crates
make dev        # desktop app with hot reload
make dev-ui     # UI only, in a browser, with the mock backend
make check      # rustfmt + clippy + typecheck + all tests (pre-push gate)
make bench      # engine benchmark (quick synthetic set)
make selftest   # end-to-end self-test of the release app
make help       # every target
```

Zrzuty ekranu w README są generowane z interfejsu na atrapie backendu, na przykładowych obrazach: zobacz [scripts/screenshots](../../scripts/screenshots/README.md).

### Linux

W Debianie lub Ubuntu najpierw zainstaluj biblioteki systemowe:

```sh
sudo apt-get install -y libwebkit2gtk-4.1-dev libgtk-3-dev libayatana-appindicator3-dev librsvg2-dev libxdo-dev libssl-dev
```

W Fedorze:

```sh
sudo dnf install -y webkit2gtk4.1-devel gtk3-devel libappindicator-gtk3-devel librsvg2-devel libxdo-devel openssl-devel
```

Aby zbudować wszystkie instalatory dla Linuksa, łącznie z Flatpakiem, na Linuksie lub na Macu (w Dockerze):

```sh
make release-linux-setup   # once: system libraries, flatpak-builder and the Flatpak runtime (on a Mac: a Docker image)
make bundle-linux          # .AppImage, .deb, .rpm and .flatpak in target/release-linux/<version>/linux/
```

`make bundle` buduje pakiety `.deb`, `.rpm` i `.AppImage`. Uwagi:

- **Zrzuty ekranu** korzystają z natywnego narzędzia pulpitu, znalezionego w `PATH`: `spectacle` (KDE), `gnome-screenshot` (GNOME), `grim` + `slurp` (Sway, Hyprland) lub w X11 `maim`, `scrot` albo `import` z ImageMagick. W Ustawieniach widać, które jest używane. Jeśli nie zainstalowano żadnego, zrzuty są wyłączone.
- **Globalne skróty zrzutów** są niezawodne tylko w X11. W Waylandzie mogą działać tylko wtedy, gdy okno SkitchCraft ma fokus; użyj zamiast tego przycisków zrzutu lub skrótu pulpitu.
- **Puste okno** przy niektórych sterownikach GPU (często NVIDIA w Waylandzie): uruchom z `WEBKIT_DISABLE_DMABUF_RENDERER=1 skitchcraft`.
- Pieczątki z emoji używają czcionki *Noto Color Emoji*, jeśli jest zainstalowana, w przeciwnym razie dołączonych grafik.
- **Flatpak**: zrzuty ekranu korzystają z narzędzia zainstalowanego na komputerze (przez `flatpak-spawn --host`). Nagrywanie ekranu i edycja wideo korzystają z `ffmpeg` środowiska GNOME, w którym może brakować kodeków; jeśli nie działają, użyj AppImage, `.deb` lub `.rpm`.

### Struktura repozytorium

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

### Dokumenty

| Dokument | Cel |
|---|---|
| [docs/PRD.md](../PRD.md) | Wymagania produktowe i docelowa architektura |
| [docs/decisions.md](../decisions.md) | Decyzje inżynierskie i kiedy do nich wrócić |
| [docs/openraster-compatibility.md](../openraster-compatibility.md) | Co przetrwa konwersję tam i z powrotem przez ORA |
| [docs/phase0/prototype-architecture.md](../phase0/prototype-architecture.md) | Kontrakty modułów (API Rusta, IPC, protokół `sc://`) |
| [docs/phase0/validation-plan.md](../phase0/validation-plan.md) | Pytania o wydajność, kryteria wyjścia, procedura benchmarku |

## Współtworzenie

Zgłoszenia błędów, pomysły, tłumaczenia i pull requesty są mile widziane. Przed otwarciem pull requesta uruchom `make check` (formatowanie, lint, sprawdzanie typów i wszystkie testy). Teksty interfejsu znajdują się w `app/src/i18n/locales/`, po jednym pliku na język, z angielskim tekstem jako kluczem.

## Podziękowania

SkitchCraft stoi na ramionach [Tauri](https://tauri.app/), [pdf.js](https://mozilla.github.io/pdf.js/) (Apache-2.0), [lopdf](https://github.com/J-F-Liu/lopdf), [tiny-skia](https://github.com/RazrFalcon/tiny-skia), [resvg](https://github.com/linebender/resvg) oraz grafik [Fluent Emoji](https://github.com/microsoft/fluentui-emoji) (MIT). Inspiracją był Skitch, uwielbiana aplikacja do opisywania obrazów. SkitchCraft to niezależny projekt, niepowiązany z Evernote ani przez nią niepopierany; Skitch jest znakiem towarowym swojego właściciela.

## Licencja

SkitchCraft jest udostępniany na [licencji MIT](../../LICENSE). Dołączone grafiki mają własne licencje: [Fluent Emoji](../../assets/emoji/LICENSE) (MIT), [Fluent UI System Icons](../../assets/icons/LICENSE) (MIT), [Community Sans](../../assets/fonts/OFL.txt) (SIL Open Font License 1.1) oraz [czcionka Gabarito](../../site/public/fonts/OFL.txt) strony internetowej (SIL Open Font License 1.1).
