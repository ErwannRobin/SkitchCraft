# Development

SkitchCraft is a [Tauri 2](https://v2.tauri.app/) app: a Rust core (decoding, colour management, tile pyramid, annotation rasterizer, PDF writer) and a React + TypeScript UI with a WebGL2 tile renderer.

Prerequisites: rustup (the pinned toolchain in `rust-toolchain.toml` installs itself), Node.js 22+, GNU make, and the [Tauri 2 platform prerequisites](https://v2.tauri.app/start/prerequisites/) (Xcode Command Line Tools on macOS; MSVC Build Tools and WebView2 on Windows, use Git Bash for `make`; WebKitGTK 4.1 and GTK 3 on Linux, see below).

```sh
git clone https://github.com/ErwannRobin/SkitchCraft.git
cd SkitchCraft
make setup      # install UI dependencies, fetch crates
make dev        # desktop app with hot reload
make bundle     # installers for this system, in target/release/bundle/
make dev-ui     # UI only, in a browser, with the mock backend
make check      # rustfmt + clippy + typecheck + all tests (pre-push gate)
make bench      # engine benchmark (quick synthetic set)
make selftest   # end-to-end self-test of the release app
make help       # every target
```

To test Share link without touching the real service, `make dev CLOUD=local` also runs the share server on your machine
(local storage) and points the app at it; `make dev CLOUD=preview` uses the storage of the pull request previews instead
(needs `npx wrangler login` in `site/`; it is shared, so a removal there is real). The admin page is at
`http://localhost:8787/admin/#cloud`, with the `ADMIN_PASSWORD` of `site/.dev.vars` (created with `dev` if the file is
missing). `CLOUD_PORT` picks another port. To point any build at another server, set `SKITCHCRAFT_CLOUD_URL`.

SkitchCraft Cloud is off unless the build sets `SKITCHCRAFT_CLOUD=1` (`0` turns it off; unset, the build follows
`CLOUD_DEFAULT`, false on `main` until the launch, in `app/build-info.mjs` and `app/src-tauri/src/cloud_switch.rs`).
Off, no menu item, command, shortcut, setting or `skitchcraft://` link leads to it (`app/src/lib/cloudSwitch.ts`).
`make dev CLOUD=local|preview` sets it; for any other build, run for example `SKITCHCRAFT_CLOUD=1 make dev` or
`SKITCHCRAFT_CLOUD=1 make bundle`. The release workflow leaves it unset until the cloud launches.

The branch rules (commits, translations, checks before a pull request) are in [CONTRIBUTING.md](../CONTRIBUTING.md).

## Linux

On Debian or Ubuntu, install the system libraries first:

```sh
sudo apt-get install -y libwebkit2gtk-4.1-dev libgtk-3-dev libayatana-appindicator3-dev librsvg2-dev libxdo-dev libssl-dev
```

On Fedora:

```sh
sudo dnf install -y webkit2gtk4.1-devel gtk3-devel libappindicator-gtk3-devel librsvg2-devel libxdo-devel openssl-devel
```

On Linux, `make bundle` builds `.deb`, `.rpm` and `.AppImage` packages. To build all the Linux installers, the Flatpak included,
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

## Repository layout

```text
crates/sc-engine     decode, orientation, ICC→sRGB, tile pyramid, image store, thumbnails
crates/sc-annotate   annotation model + CPU rasterizer for flattened export
crates/sc-edit       image edits (crop, rotate, resize, colour, on-device smart commands)
crates/sc-capture    screen capture and global shortcuts
crates/sc-ffmpeg     the ffmpeg program: finding it, its H.264 encoder
crates/sc-folder     folder scanning, sorting, thumbnail disk cache
crates/sc-pdf        PDF saving: annotations, edited text, flattened pages
crates/sc-ora        OpenRaster and .skitchcraft documents
crates/sc-meta       EXIF / GPS metadata
crates/sc-db         SQLite recents and crash-recovery snapshots
crates/sc-bench      headless benchmark (synthetic and real images)
app/                 React + TypeScript UI (WebGL2 tile renderer, annotation overlay)
app/src-tauri        Tauri 2 shell (commands + sc:// tile protocol)
site/                landing page and downloads for the public beta + the Cloudflare Worker behind it
packaging/           Linux packaging (Flatpak manifest and metadata, Docker build image)
promo/               promo video studio: motion-design videos in every format, length, language and theme, ElevenLabs voice-over
```
