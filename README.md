# SkitchCraft

**Capture. Annotate. Share.**

A fast, local-first desktop workspace for macOS, Windows and Linux: **view** images and folders, **annotate** them (Skitch-style), make **light edits**. Tauri 2 + Rust core + React/TypeScript UI.

> **Status: Phase 0, technical prototype.** We are validating the riskiest foundations first: large-image decoding, GPU rendering, color management and memory, on both platforms. Cloud sharing is not part of this milestone.

## Behaviour worth knowing

- **Full screen** (⌃⌘F on macOS, ⌘↩ elsewhere, the green button, the Window menu): the window fills the whole screen with no rounded corners or transparent strip, and returns to its previous frame when left. The same on every path.
- **Notifications** have a fixed list of types (save, capture, clipboard, edit, file change, PDF, share, text, app, error). **Settings ▸ Notifications** always lists all of them; each can be shown as a toast, muted (kept in the notification centre only) or hidden. Errors can be muted but never hidden. The centre (⌥⌘N) groups entries by type, newest first, with a Clear button per type.
- **PDF text** is the page's real text: drag to select, double-click a word, triple-click a line, ⌘A selects the page's text, ⌘C copies it with its line breaks (the picture is copied when nothing is selected).
- **Editing PDF text**: with the Text tool click a line, or press Enter on a selection, or right-click ▸ Edit text. The line is changed in place and saved as real text in the page's own font when it has the letters, otherwise in the nearest standard font. Limits: turned and right-to-left lines can be copied but not edited; text inside form XObjects or Type 3 fonts is covered rather than removed on save; saving a password-protected PDF is refused.
- **PDF find and pages**: ⌘F opens the find bar over all pages (⌘G / ⇧⌘G next / previous match, Esc closes; highlights are not drawn on a page whose picture was edited). ⌥↑ / ⌥↓ or PageUp / PageDown change page; the status bar shows "Page n of m" and takes a page number. A password-protected PDF asks for its password.
- **Grid** is ⌘J (⌘G now finds the next match in a PDF).

## Documents

| Document | Purpose |
|---|---|
| [docs/PRD.md](docs/PRD.md) | Product requirements and target architecture |
| [docs/decisions.md](docs/decisions.md) | Engineering decisions (D1–D10) and when to revisit them |
| [docs/openraster-compatibility.md](docs/openraster-compatibility.md) | What survives an ORA round-trip |
| [docs/phase0/prototype-architecture.md](docs/phase0/prototype-architecture.md) | Phase 0 module contracts (Rust APIs, IPC, `vw://` protocol) |
| [docs/phase0/validation-plan.md](docs/phase0/validation-plan.md) | Phase 0 questions, exit criteria, benchmark procedure |

## Repository layout

```text
crates/vw-engine     decode, orientation, ICC→sRGB, tile pyramid, image store, thumbnails
crates/vw-annotate   annotation model + CPU rasterizer for flattened export
crates/vw-folder     folder scanning, sorting, thumbnail disk cache
crates/vw-bench      headless benchmark (synthetic and real images)
app/                 React + TypeScript UI (WebGL2 tile renderer, annotation overlay)
app/src-tauri        Tauri 2 shell (commands + vw:// tile protocol)
```

## Development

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

### Linux

On Debian or Ubuntu, install the system libraries first:

```sh
sudo apt-get install -y libwebkit2gtk-4.1-dev libgtk-3-dev libayatana-appindicator3-dev librsvg2-dev libxdo-dev libssl-dev
```

`make bundle` builds `.deb`, `.rpm` and `.AppImage` packages. Notes:

- **Screen capture** uses the desktop's own screenshot tool, found on `PATH`: `spectacle` (KDE), `gnome-screenshot` (GNOME), `grim` + `slurp` (Sway, Hyprland), or on X11 `maim`, `scrot` or ImageMagick `import`. Settings shows which one is used. With none installed, capture is turned off.
- **Global capture shortcuts** are reliable on X11 only. On Wayland they may only fire while a SkitchCraft window is focused; use the capture buttons or a desktop shortcut instead.
- **Blank window** on some GPU drivers (often NVIDIA on Wayland): start with `WEBKIT_DISABLE_DMABUF_RENDERER=1 skitchcraft`.
- Emoji stamps use the *Noto Color Emoji* font when it is installed, else the bundled artwork.

