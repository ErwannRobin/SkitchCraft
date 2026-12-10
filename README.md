<div align="center">

<img src="app/src/assets/app-icon.png" width="112" alt="SkitchCraft icon">

# SkitchCraft

### Capture. Annotate. Share.

**The fast, free and open-source way to explain anything with a picture.**<br>
Grab your screen, drop an arrow, blur what's private, mark up a PDF, and move on, on macOS, Windows and Linux.

![macOS](https://img.shields.io/badge/macOS-supported-111?logo=apple&logoColor=white)
![Windows](https://img.shields.io/badge/Windows-supported-0078D4?logo=windows&logoColor=white)
![Linux](https://img.shields.io/badge/Linux-supported-FCC624?logo=linux&logoColor=black)
[![Try it in your browser](https://img.shields.io/badge/try%20it-in%20your%20browser-f0326e)](https://erwannrobin.github.io/SkitchCraft/)
![Languages](https://img.shields.io/badge/languages-20-f0326e)
![Built with Tauri 2 and Rust](https://img.shields.io/badge/built%20with-Tauri%202%20%2B%20Rust-24C8DB?logo=tauri&logoColor=white)

**English** · [中文](docs/i18n/README.zh.md) · [Español](docs/i18n/README.es.md) · [हिन्दी](docs/i18n/README.hi.md) · [العربية](docs/i18n/README.ar.md) · [Português](docs/i18n/README.pt.md) · [বাংলা](docs/i18n/README.bn.md) · [Русский](docs/i18n/README.ru.md) · [日本語](docs/i18n/README.ja.md) · [Deutsch](docs/i18n/README.de.md) · [Français](docs/i18n/README.fr.md) · [한국어](docs/i18n/README.ko.md) · [Italiano](docs/i18n/README.it.md) · [Türkçe](docs/i18n/README.tr.md) · [Tiếng Việt](docs/i18n/README.vi.md) · [Bahasa Indonesia](docs/i18n/README.id.md) · [Polski](docs/i18n/README.pl.md) · [Nederlands](docs/i18n/README.nl.md) · [ไทย](docs/i18n/README.th.md) · [Українська](docs/i18n/README.uk.md)

<img src="docs/screenshots/hero.png" alt="SkitchCraft annotating a dashboard screenshot: an arrow, a callout, a highlight, a stamp and pixelated e-mail addresses" width="100%">

</div>

---

## Why SkitchCraft?

Most of the time you don't need a photo editor. You need to **show someone something**: a bug on a page, the right button to click, the clause to change in a contract, the photo you picked. SkitchCraft is built for exactly that moment.

- ⚡ **Instant.** Opens in a blink and stays fast on 200-megapixel pictures, thanks to a Rust engine and a GPU tile renderer.
- 🎯 **Obvious.** One strip of tools, big friendly arrows, no layers panel to learn. If you have used Skitch, you already know it.
- 🔒 **Private.** Everything happens on your computer. No account, no upload, no subscription. Redactions are burned into the pixels and checked on export.
- 📄 **More than screenshots.** Mark up PDFs, fix a typo in a PDF's own text, browse a whole folder, compare two pictures, make a quick edit.
- 🌍 **Everywhere.** Native-feeling apps for macOS, Windows and Linux, in 20 languages.
- 💸 **Free and open source.** Forever.

## A quick tour

<table>
<tr>
<td width="50%" valign="top">
<img src="docs/screenshots/annotate-dark.png" alt="Annotating a landscape in the dark theme, with the stickers and stamps panel open"><br>
<b>Annotate anything.</b> Arrows (straight or curved), text, rectangles, ellipses, pen and highlighter, step numbers, stamps and emoji stickers, each with a contrasting outline so it reads on any background. Light and dark themes.
</td>
<td width="50%" valign="top">
<img src="docs/screenshots/pdf.png" alt="A two-page PDF open with find results highlighted and a page strip"><br>
<b>PDFs, for real.</b> Open, annotate and save PDFs with every tool. Select and copy the real text, search it, follow its links, and even edit a line of text in place: it is saved as real text, in the page's own font.
</td>
</tr>
<tr>
<td width="50%" valign="top">
<img src="docs/screenshots/folder-grid.png" alt="A folder of pictures and a PDF in the grid view"><br>
<b>A real image viewer.</b> Open a folder, not a "library". Flip through pictures with the filmstrip, switch to a grid (⌘J), sort by name, date, size or dimensions, read EXIF and GPS metadata, compare two pictures side by side.
</td>
<td width="50%" valign="top">
<img src="docs/screenshots/command-palette.png" alt="The command palette over an annotated picture"><br>
<b>Keyboard first.</b> Every action is one ⌘K away in the command palette, every tool has a single-letter shortcut, and the buttons can show their shortcuts while you learn them.
</td>
</tr>
</table>

## Features

### 📸 Capture
- **Region, window or full screen**, with global shortcuts (⇧⌘2 region, ⇧⌘1 screen) that work even when SkitchCraft is in the background.
- **Paste** any picture from the clipboard (⌘V) or **drop** a file on the window.
- Linux: uses your desktop's own screenshot tool (Spectacle, GNOME Screenshot, grim + slurp, maim, scrot…).

### ✏️ Annotate
- **Arrows**, straight or curved, with Skitch-style tapered heads.
- **Text** with an automatic halo, so it stays readable on busy pictures.
- **Shapes**: rectangles (rounded or not) and ellipses, outlined or filled.
- **Pen and highlighter**, **step numbers** (1, 2, 3…) for tutorials.
- **Stamps**: Approved, Rejected, Warning, Info, Notice, Love, Confidential, On hold, with editable labels.
- **Emoji stickers** from a searchable panel.
- Move, resize, rotate, recolour, duplicate and arrange any object; the style follows your selection.
- **Unlimited undo**, plus an **action history** timeline: jump back to any step, or fork a past version into a new window.

### 🕶️ Redact safely
- **Pixelate**, **solid block** or **erase**, in rectangles or ellipses, with a live preview.
- Redactions are **burned into the exported pixels and verified**, never left as a removable layer. Saving an editable document that still holds the hidden pixels shows a privacy warning.

### 📄 PDFs
- Open multi-page PDFs, annotate any page with every tool, save back to PDF.
- **Select, copy and search** the page's real text (⌘F, ⌘G / ⇧⌘G).
- **Edit text in place**: double-click a line, type, and it is saved as real text, in the page's own font when it has the letters.
- Clickable links, page navigation (⌥↑ / ⌥↓), password-protected documents.

### 🖼️ View and browse
- Opens **huge pictures instantly**: a tiled, GPU-rendered pyramid with colour management (embedded ICC profiles converted to sRGB).
- **Folder filmstrip** and **grid view** with a thumbnail cache; PDFs show up in the strip with their pages.
- **Animated GIF, APNG and WebP** play and can be annotated with every tool; **videos** (MP4, MOV, WebM) play and can be rotated or flipped.
- **Inspector** with camera, lens, exposure, date and GPS metadata.
- **Compare** two pictures side by side with synchronized zoom and pan.
- **Copy text from any picture** (on macOS, through on-device text recognition).

### 🪄 Quick edits
- **Crop** with aspect ratios, **straighten** and **perspective** correction.
- **Rotate** by 90° or any angle, **flip**, **resize**.
- **Adjust colours**: brightness, contrast, saturation, exposure, temperature.
- On-device smart commands: **remove background** (macOS), **upscale 2× / 4×**, **extend canvas**, **straighten a document**, **fix red eyes**. No cloud involved.

### 💾 Files and sharing
- Export to **PNG, JPEG, WebP, TIFF, BMP, OpenRaster** and **PDF**, and animated **GIF / APNG / WebP**.
- **`.skitchcraft` editable documents**: reopen later and every arrow is still an arrow. They are OpenRaster files underneath, so other apps can still show them.
- **Copy** the flattened picture (⌘C), **drag** it straight out of the window into a chat or an e-mail, or use the system **Share** menu.
- **Crash recovery** offers unsaved work back on the next launch; external changes to an open file are detected.

### 🧭 Comfort
- 20 interface languages, following your system or chosen in Settings.
- Light and dark themes, multiple windows, true full screen, a notification centre with per-type settings.
- Built with accessibility in mind: keyboard navigation everywhere, labelled controls. See [ACCESSIBILITY.md](ACCESSIBILITY.md) for what works and what does not yet.

## How it compares

| | **SkitchCraft** | Skitch | CleanShot X | Shottr | Flameshot | ShareX |
|---|:-:|:-:|:-:|:-:|:-:|:-:|
| macOS | ✅ | ✅ | ✅ | ✅ | ✅ | — |
| Windows | ✅ | — ¹ | — | — | ✅ | ✅ |
| Linux | ✅ | — | — | — | ✅ | — |
| Free | ✅ | ✅ | — | ◐ ² | ✅ | ✅ |
| Open source | ✅ | — | — | — | ✅ | ✅ |
| Actively maintained | ✅ | — | ✅ | ✅ | ✅ | ✅ |
| Screen capture | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ |
| Arrows, text, shapes, highlighter | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ |
| Pixelate / blur sensitive info | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ |
| Annotate PDFs | ✅ | ✅ | — | — | — | — |
| Edit the text of a PDF | ✅ | — | — | — | — | — |
| Copy text from a picture (OCR) | ◐ ³ | — | ✅ | ✅ | — | ✅ |
| Folder viewer with filmstrip and grid | ✅ | — | — | — | — | — |
| Open and annotate animated GIFs | ✅ | — | — | — | — | — |
| Crop, rotate, resize, colour adjustments | ✅ | ◐ | ◐ | ◐ | — | ✅ |
| Scrolling capture | — | — | ✅ | ✅ | — | ✅ |
| Screen recording | ✅ ⁴ | — | ✅ | — | — | ✅ |

✅ yes · ◐ partly · — no

¹ Skitch for Windows was discontinued. ² Free with an optional paid licence. ³ macOS only for now. ⁴ Screen and region, no sound yet; Windows and Linux need ffmpeg (Wayland: wf-recorder and slurp).

*Based on each product's public documentation as of November 2026. Spotted a mistake? Please open an issue.*

**Not on the list yet:** scrolling capture, window and audio recording, and cloud links are on the roadmap. SkitchCraft focuses first on doing the everyday picture jobs very well, offline.

## Get SkitchCraft

SkitchCraft is in beta. Testers get the installers from [skitchcraft.com](https://skitchcraft.com):

| System | Installer |
|---|---|
| macOS (Apple silicon and Intel) | `.dmg` |
| Windows | `.exe` |
| Linux (x86_64, ARM64) | `.AppImage` (any distribution), `.deb` (Debian, Ubuntu), `.rpm` (Fedora, openSUSE) or Flatpak |

The app updates itself, except the Flatpak: install the new `.flatpak` file over the old one
(`flatpak install --user SkitchCraft_<version>_<arch>.flatpak`).

You can also build it from source in a few minutes (see [Development](#development)):

```sh
git clone https://github.com/ErwannRobin/SkitchCraft.git
cd SkitchCraft
make setup && make bundle   # installers for this system land in target/release/bundle/
```

## Keyboard shortcuts

| Action | macOS | Windows / Linux |
|---|---|---|
| Command palette | ⌘K | Ctrl+K |
| Capture a region / the screen | ⇧⌘2 / ⇧⌘1 | Ctrl+Shift+2 / Ctrl+Shift+1 |
| Open image / folder | ⌘O / ⇧⌘O | Ctrl+O / Ctrl+Shift+O |
| Paste a picture | ⌘V | Ctrl+V |
| Copy the annotated picture | ⌘C | Ctrl+C |
| Save / Save as | ⌘S / ⇧⌘S | Ctrl+S / Ctrl+Shift+S |
| Save editable document | ⌥⌘S | Ctrl+Alt+S |
| Grid view / Inspector | ⌘J / ⌘I | Ctrl+J / Ctrl+I |
| Find in a PDF | ⌘F | Ctrl+F |
| Tools: select, arrow, text, shape, pen, redact, crop, step | V A T R P B C N | V A T R P B C N |
| All shortcuts | ⌘/ | Ctrl+/ |

<details>
<summary><b>Tips and limits worth knowing</b></summary>

- **Full screen** (⌃⌘F on macOS, ⌘↩ elsewhere, the green button, the Window menu): the window fills the whole screen with no rounded corners or transparent strip, and returns to its previous frame when left. The same on every path.
- **Notifications** have a fixed list of types (save, capture, clipboard, edit, file change, PDF, share, text, app, error). **Settings ▸ Notifications** always lists all of them; each can be shown as a toast, muted (kept in the notification centre only) or hidden. Errors can be muted but never hidden. The centre (⌥⌘N) groups entries by type, newest first, with a Clear button per type.
- **PDF text** is the page's real text: drag to select, double-click a word, triple-click a line, ⌘A selects the page's text, ⌘C copies it with its line breaks (the picture is copied when nothing is selected).
- **Editing PDF text**: with the Text tool click a line, or press Enter on a selection, or right-click ▸ Edit text. The line is changed in place and saved as real text in the page's own font when it has the letters, otherwise in the nearest standard font. Limits: turned and right-to-left lines can be copied but not edited; text inside form XObjects or Type 3 fonts is covered rather than removed on save; saving a password-protected PDF is refused.
- **PDF find and pages**: ⌘F opens the find bar over all pages (⌘G / ⇧⌘G next / previous match, Esc closes; highlights are not drawn on a page whose picture was edited). ⌥↑ / ⌥↓ or PageUp / PageDown change page; the status bar shows "Page n of m" and takes a page number. A password-protected PDF asks for its password.
- **Grid** is ⌘J (⌘G finds the next match in a PDF).

</details>

---

## Development

SkitchCraft is a [Tauri 2](https://v2.tauri.app/) app: a Rust core (decoding, colour management, tile pyramid, annotation rasterizer, PDF writer) and a React + TypeScript UI with a WebGL2 tile renderer.

Prerequisites: rustup (the pinned toolchain in `rust-toolchain.toml` installs itself), Node.js 22+, GNU make, and the [Tauri 2 platform prerequisites](https://v2.tauri.app/start/prerequisites/) (Xcode Command Line Tools on macOS; MSVC Build Tools and WebView2 on Windows, use Git Bash for `make`; WebKitGTK 4.1 and GTK 3 on Linux, see below).

```sh
make setup      # install UI dependencies, fetch crates
make dev        # desktop app with hot reload
make dev-ui     # UI only, in a browser, with the mock backend
make check      # rustfmt + clippy + typecheck + all tests (pre-push gate)
make bench      # engine benchmark (quick synthetic set)
make selftest   # end-to-end self-test of the release app
make help       # every target
```

The README screenshots are generated from the UI on the mock backend with sample pictures: see [scripts/screenshots](scripts/screenshots/README.md).

### Linux

On Debian or Ubuntu, install the system libraries first:

```sh
sudo apt-get install -y libwebkit2gtk-4.1-dev libgtk-3-dev libayatana-appindicator3-dev librsvg2-dev libxdo-dev libssl-dev
```

On Fedora:

```sh
sudo dnf install -y webkit2gtk4.1-devel gtk3-devel libappindicator-gtk3-devel librsvg2-devel libxdo-devel openssl-devel
```

`make bundle` builds `.deb`, `.rpm` and `.AppImage` packages. To build all the Linux installers, the Flatpak included,
on Linux or on a Mac (in Docker):

```sh
make release-linux-setup   # once: system libraries, flatpak-builder and the Flatpak runtime (on a Mac: a Docker image)
make bundle-linux          # .AppImage, .deb, .rpm and .flatpak in target/release-linux/<version>/linux/
make bundle-linux-arm64    # the same for ARM64 (aarch64): linux-arm64/ (on a Mac, make release-linux-arm64-setup first)
```

Notes:

- **Screen capture** uses the desktop's own screenshot tool, found on `PATH`: `spectacle` (KDE), `gnome-screenshot` (GNOME), `grim` + `slurp` (Sway, Hyprland), or on X11 `maim`, `scrot` or ImageMagick `import`. Settings shows which one is used. With none installed, capture is turned off.
- **Global capture shortcuts** are reliable on X11 only. On Wayland they may only fire while a SkitchCraft window is focused; use the capture buttons or a desktop shortcut instead.
- **Blank window** on some GPU drivers (often NVIDIA on Wayland): start with `WEBKIT_DISABLE_DMABUF_RENDERER=1 skitchcraft`.
- Emoji stamps use the *Noto Color Emoji* font when it is installed, else the bundled artwork.
- **Flatpak**: capture uses the screenshot tool installed on the computer (through `flatpak-spawn --host`). Screen
  recording and video editing use the GNOME runtime's own `ffmpeg`, which may lack some codecs; if they fail, use the
  AppImage, `.deb` or `.rpm`.

### Repository layout

```text
crates/sc-engine     decode, orientation, ICC→sRGB, tile pyramid, image store, thumbnails
crates/sc-annotate   annotation model + CPU rasterizer for flattened export
crates/sc-edit       image edits (crop, rotate, resize, colour, on-device smart commands)
crates/sc-capture    screen capture and global shortcuts
crates/sc-folder     folder scanning, sorting, thumbnail disk cache
crates/sc-pdf        PDF saving: annotations, edited text, flattened pages
crates/sc-ora        OpenRaster and .skitchcraft documents
crates/sc-meta       EXIF / GPS metadata
crates/sc-db         SQLite recents and crash-recovery snapshots
crates/sc-bench      headless benchmark (synthetic and real images)
app/                 React + TypeScript UI (WebGL2 tile renderer, annotation overlay)
app/src-tauri        Tauri 2 shell (commands + sc:// tile protocol)
site/                landing page and downloads for the public beta + the Cloudflare Worker behind it
promo/               promo video studio: motion-design videos in every format, length, language and theme, ElevenLabs voice-over
```

### Documents

| Document | Purpose |
|---|---|
| [docs/PRD.md](docs/PRD.md) | Product requirements and target architecture |
| [docs/decisions.md](docs/decisions.md) | Engineering decisions and when to revisit them |
| [docs/openraster-compatibility.md](docs/openraster-compatibility.md) | What survives an ORA round-trip |
| [docs/phase0/prototype-architecture.md](docs/phase0/prototype-architecture.md) | Module contracts (Rust APIs, IPC, `sc://` protocol) |
| [docs/phase0/validation-plan.md](docs/phase0/validation-plan.md) | Performance questions, exit criteria, benchmark procedure |

## Contributing

Bug reports, ideas, translations and pull requests are welcome. Before opening a pull request, run `make check` (formatting, lints, type checks and every test). Interface strings live in `app/src/i18n/locales/`, one file per language, with the English text as the key.

See [CONTRIBUTING.md](CONTRIBUTING.md) for the details, and please follow our [Code of Conduct](CODE_OF_CONDUCT.md).

## Credits

SkitchCraft stands on the shoulders of [Tauri](https://tauri.app/), [pdf.js](https://mozilla.github.io/pdf.js/) (Apache-2.0), [lopdf](https://github.com/J-F-Liu/lopdf), [tiny-skia](https://github.com/RazrFalcon/tiny-skia), [resvg](https://github.com/linebender/resvg) and the [Fluent Emoji](https://github.com/microsoft/fluentui-emoji) artwork (MIT). It is inspired by Skitch, the much-loved annotation app. SkitchCraft is an independent project, not affiliated with or endorsed by Evernote; Skitch is a trademark of its owner.

## License

SkitchCraft is released under the [MIT License](LICENSE). Bundled artwork keeps its own license: the [Fluent Emoji](assets/emoji/LICENSE) (MIT) and the website's [Gabarito font](site/public/fonts/OFL.txt) (SIL Open Font License 1.1).
