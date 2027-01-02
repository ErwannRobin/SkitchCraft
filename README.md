<div align="center">

<img src="app/src/assets/app-icon.png" width="112" alt="SkitchCraft icon">

# SkitchCraft

### Capture. Annotate. Share.

**The fast, free and open-source way to explain anything with a picture.**<br>
Grab your screen, drop an arrow, blur what's private, mark up a PDF, and move on, on macOS, Windows and Linux.

[![GitHub stars](https://img.shields.io/github/stars/ErwannRobin/SkitchCraft?style=flat&logo=github&color=f0326e)](https://github.com/ErwannRobin/SkitchCraft/stargazers)
[![Latest release](https://img.shields.io/github/v/release/ErwannRobin/SkitchCraft?color=f0326e)](https://github.com/ErwannRobin/SkitchCraft/releases/latest)
[![MIT license](https://img.shields.io/github/license/ErwannRobin/SkitchCraft?color=111)](LICENSE)
![macOS](https://img.shields.io/badge/macOS-supported-111?logo=apple&logoColor=white)
![Windows](https://img.shields.io/badge/Windows-supported-0078D4?logo=windows&logoColor=white)
![Linux](https://img.shields.io/badge/Linux-supported-FCC624?logo=linux&logoColor=black)
[![Try it in your browser](https://img.shields.io/badge/try%20it-in%20your%20browser-f0326e)](https://skitchcraft.app/)
![Languages](https://img.shields.io/badge/languages-22-f0326e)
![Built with Tauri 2 and Rust](https://img.shields.io/badge/built%20with-Tauri%202%20%2B%20Rust-24C8DB?logo=tauri&logoColor=white)

**English** · [中文](docs/i18n/README.zh.md) · [Español](docs/i18n/README.es.md) · [हिन्दी](docs/i18n/README.hi.md) · [العربية](docs/i18n/README.ar.md) · [Português](docs/i18n/README.pt.md) · [বাংলা](docs/i18n/README.bn.md) · [Русский](docs/i18n/README.ru.md) · [日本語](docs/i18n/README.ja.md) · [Deutsch](docs/i18n/README.de.md) · [Français](docs/i18n/README.fr.md) · [한국어](docs/i18n/README.ko.md) · [Italiano](docs/i18n/README.it.md) · [Türkçe](docs/i18n/README.tr.md) · [Tiếng Việt](docs/i18n/README.vi.md) · [Bahasa Indonesia](docs/i18n/README.id.md) · [Polski](docs/i18n/README.pl.md) · [Nederlands](docs/i18n/README.nl.md) · [ไทย](docs/i18n/README.th.md) · [Українська](docs/i18n/README.uk.md)

<img src="docs/screenshots/hero.png" alt="SkitchCraft annotating a dashboard screenshot: an arrow, a callout, a highlight, a stamp and pixelated e-mail addresses" width="100%">

</div>

---

## Why SkitchCraft?

Most of the time you don't need a photo editor. You need to **show someone something**: a bug on a page, the right button to click, the clause to change in a contract, the photo you picked. SkitchCraft is built for exactly that moment.

- ⚡ **Instant.** Opens in a blink and stays fast on 200-megapixel pictures, thanks to a Rust engine and a GPU tile renderer.
- 🎯 **Obvious.** One strip of tools, big friendly arrows, no layers panel to learn. If you have used Skitch, you already know it.
- 🔒 **Private by default.** Everything happens on your computer, and the app needs no sign-up. Nothing is uploaded unless you choose **Share link**, which puts one picture on [SkitchCraft Cloud](https://skitchcraft.com/cloud) for anyone with the link (you can delete it any time). Sharing is free; [Pro](https://skitchcraft.com/pricing) removes the strip and gives more storage. Redactions are burned into the pixels and checked on export and before upload.
- 📄 **More than screenshots.** Mark up PDFs, fix a typo in a PDF's own text, browse a whole folder, compare two pictures, make a quick edit.
- 🌍 **Everywhere.** Native-feeling apps for macOS, Windows and Linux, in 22 languages.
- 💸 **Free and open source.** Forever.

## A quick tour

<table>
<tr>
<td width="50%" valign="top">
<img src="docs/screenshots/annotate-dark.png" alt="Annotating a landscape in the dark theme, with the stickers and stamps panel open"><br>
<b>Annotate anything.</b> Arrows (straight or curved), text, rectangles, ellipses, triangles, pen and highlighter, step numbers, stamps and emoji stickers, each with a contrasting outline so it reads on any background. Light and dark themes.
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
- **The same area again**: your last region stays outlined, one click captures it once more.
- **Scrolling capture** (macOS, advanced mode): SkitchCraft scrolls an area and joins the pieces into one tall picture.
- **Paste** any picture from the clipboard (⌘V) or **drop** a file on the window.
- Linux: uses your desktop's own screenshot tool (Spectacle, GNOME Screenshot, grim + slurp, maim, scrot…).

### 🎥 Record
- **Record a region, a window or the screen**, then annotate the video like a picture.
- Optional **microphone**, **computer sound**, **camera bubble** and **live drawing** while you record.

### ✏️ Annotate
- **Arrows**, straight or curved, with Skitch-style tapered heads.
- **Text** with an automatic halo, so it stays readable on busy pictures.
- **Shapes**: rectangles (rounded or not), ellipses and triangles (drag the top corner for any form), outlined, filled or as a highlight.
- **Smart draw** (a choice of the pen): draw an arrow (straight, curved or S-shaped), a box, a circle or a triangle by hand and it becomes a clean shape. Wrong guess? Undo brings your drawing back and suggests other shapes.
- **Pen and highlighter**, **step numbers** (1, 2, 3…) for tutorials.
- **Spotlight**: dim everything except one or more areas (rectangle, ellipse or triangle), with adjustable strength.
- **Magnifier** (advanced mode): a rectangle or an ellipse that shows what is behind it enlarged (1.5× to 6×), with an optional shadow and glass reflection.
- **Measure** (advanced mode): reads a distance in pixels by dragging, or the width and height of an item by clicking it (its edges are found automatically); in logical pixels too for Retina captures. A measurement can be stamped on the picture as a dimension arrow.
- **Stamps**: Approved, Rejected, Warning, Info, Notice, Love, Confidential, On hold, with editable labels.
- **Icons**: thousands of them to use as stamps (advanced mode), searchable by name or keyword.
- **Emoji stickers** from a searchable panel.
- Move, resize, rotate, recolor, duplicate and arrange any object; the style follows your selection.
- **Unlimited undo**, plus an **action history** timeline: jump back to any step, or fork a past version into a new window.

### 🕶️ Redact safely
- **Pixelate**, **blur**, **solid block** or **erase**, in rectangles or ellipses, with a live preview.
- **Redact sensitive info** finds e-mail addresses, phone numbers, card numbers, IBANs, keys and passwords, and faces, and hides the ones you accept: solid blocks over cards, keys and passwords, pixels over the rest (faces in an oval). Advanced mode can change this for each group. It works on any picture on macOS, and on the text of PDFs with real text everywhere. It can miss some: always check the picture yourself.
- Redactions are **burned into the exported pixels and verified**, never left as a removable layer. Saving an editable document that still holds the hidden pixels shows a privacy warning.

### 📄 PDFs
- Open multi-page PDFs, annotate any page with every tool, save back to PDF.
- **Select, copy and search** the page's real text (⌘F, ⌘G / ⇧⌘G).
- **Edit text in place**: double-click a line, type, and it is saved as real text, in the page's own font when it has the letters.
- Clickable links, page navigation (⌥↑ / ⌥↓), password-protected documents.

### 🖼️ View and browse
- Opens **huge pictures instantly**: a tiled, GPU-rendered pyramid with color management (embedded ICC profiles converted to sRGB).
- Opens **JPEG, PNG, WebP, GIF, TIFF, BMP, SVG, HEIC, JPEG XL, camera RAW, PSD** and **GIMP XCF** (flattened), **ICO, TGA, QOI, OpenEXR, HDR** and **OpenRaster**. HEIC and RAW use the system's decoders (macOS, or Windows with Microsoft's HEIF and Raw Image extensions); elsewhere a RAW file shows its embedded preview.
- **Folder filmstrip** and **grid view** with a thumbnail cache; PDFs show up in the strip with their pages.
- **Animated GIF, APNG and WebP** play and can be annotated with every tool; **videos** (MP4, MOV, WebM) play and can be rotated or flipped.
- **Inspector** with camera, lens, exposure, date and GPS metadata.
- **Compare** two pictures side by side with synchronized zoom and pan.
- **Copy text from any picture** (on macOS, through on-device text recognition).
- **QR codes, barcodes and web addresses act as links** in any picture: point at one and click to open or copy it (codes are read offline, on every platform).

### 🪄 Quick edits
- **Crop** with aspect ratios, **straighten** and **perspective** correction.
- **Rotate** by 90° or any angle, **flip**, **resize**.
- **Adjust colors**: brightness, contrast, saturation, exposure, temperature.
- **Backdrop**: padding with a color or a gradient, a shadow and rounded corners around the picture.
- On-device smart commands: **remove background** (macOS), **upscale 2× / 4×**, **extend canvas**, **straighten a document**, **fix red eyes**. No cloud involved.

### 💾 Files and sharing
- Export to **PNG, JPEG, WebP, TIFF, BMP, OpenRaster** and **PDF**, and animated **GIF / APNG / WebP**.
- **`.skitchcraft` editable documents**: reopen later and every arrow is still an arrow. They are OpenRaster files underneath, so other apps can still show them.
- **Copy** the flattened picture (⌘C), **drag** it straight out of the window into a chat or an e-mail, or use the system **Share** menu.
- **Save folder**: choose one in Settings, and Save writes new pictures there without a dialog.
- **Pin to Screen** (⇧⌘P): keep a copy of the picture above your other windows.
- **Crash recovery** offers unsaved work back on the next launch; external changes to an open file are detected.

### 🧭 Comfort
- 22 interface languages, following your system or chosen in Settings.
- Light and dark themes, multiple windows, true full screen, a notification center with per-type settings.
- Built with accessibility in mind: keyboard navigation everywhere, labeled controls. See [ACCESSIBILITY.md](ACCESSIBILITY.md) for what works and what does not yet.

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
| Crop, rotate, resize, color adjustments | ✅ | ◐ | ◐ | ◐ | — | ✅ |
| Scrolling capture | ◐ ³ | — | ✅ | ✅ | — | ✅ |
| Screen recording | ✅ ⁴ | — | ✅ | — | — | ✅ |

✅ yes · ◐ partly · — no

¹ Skitch for Windows was discontinued. ² Free with an optional paid license. ³ macOS only for now. ⁴ Linux needs ffmpeg (Wayland: wf-recorder and slurp).

*Based on each product's public documentation as of November 2026. Spotted a mistake? Please open an issue.*

**Not there yet:** scrolling capture on Windows and Linux. SkitchCraft focuses first on doing the everyday picture jobs very well, offline.

## Get SkitchCraft

SkitchCraft is free, in public beta. Download it from [skitchcraft.com](https://skitchcraft.com), or
[try it in your browser](https://skitchcraft.app/) first.

The browser version works on your own files, and nothing is uploaded: open or drop pictures, PDFs, videos and
`.skitchcraft` documents, annotate, edit, copy, save and export (PNG, JPEG, WebP, BMP, TIFF, OpenRaster), capture or
record the screen, and share. Only the desktop app saves annotated PDFs and animations, edits videos, and recognizes
text in pictures (except in Chrome with its experimental features on). To let ⌘W / Ctrl+W close the picture instead
of the browser tab, install the page as an app (Chrome or Edge: "Install app") or use full screen.

| System | Installer |
|---|---|
| macOS (Apple silicon and Intel) | `.dmg` |
| Windows | `.exe` |
| Linux (x86_64, ARM64) | `.AppImage`, `.deb`, `.rpm` or Flatpak, or `curl -fsSL https://skitchcraft.com/install.sh \| sh` |

The app updates itself (the Flatpak excepted). To build it from source, see the [documentation](docs/README.md).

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
| Tools: select, arrow, text, shape, pen, redact, crop, measure, step | V A T R P B C M N | V A T R P B C M N |
| All shortcuts | ⌘/ | Ctrl+/ |


## Documentation

Tips, how to build, test and release SkitchCraft, and how it works inside: see the [documentation index](docs/README.md).

## Contributing

Bug reports, ideas, translations and pull requests are welcome: see [CONTRIBUTING.md](CONTRIBUTING.md), and please
follow our [Code of Conduct](CODE_OF_CONDUCT.md). Security problems: [SECURITY.md](SECURITY.md).

## Credits

SkitchCraft stands on the shoulders of [Tauri](https://tauri.app/), [pdf.js](https://mozilla.github.io/pdf.js/) (Apache-2.0), [lopdf](https://github.com/J-F-Liu/lopdf), [tiny-skia](https://github.com/RazrFalcon/tiny-skia), [resvg](https://github.com/linebender/resvg) and the [Fluent Emoji](https://github.com/microsoft/fluentui-emoji) artwork (MIT). It is inspired by Skitch, the much-loved annotation app. SkitchCraft is an independent project, not affiliated with or endorsed by Evernote; Skitch is a trademark of its owner.

## License

SkitchCraft is released under the [MIT License](LICENSE). Bundled artwork keeps its own license: the [Fluent Emoji](assets/emoji/LICENSE) (MIT), the [Fluent UI System Icons](assets/icons/LICENSE) (MIT), the [Community Sans](assets/fonts/OFL.txt) font (SIL Open Font License 1.1) and the website's [Gabarito font](site/public/fonts/OFL.txt) (SIL Open Font License 1.1). The Windows installer ships [FFmpeg](https://ffmpeg.org) as a separate program, under the LGPL 2.1 or later.
