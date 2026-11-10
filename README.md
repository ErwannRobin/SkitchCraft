# SkitchCraft

**Annotate. Capture. Share.**

A fast, local-first desktop workspace for macOS and Windows: **view** images and folders, **annotate** them (Skitch-style), make **light edits**. Tauri 2 + Rust core + React/TypeScript UI.

> **Status: Phase 0, technical prototype.** We are validating the riskiest foundations first: large-image decoding, GPU rendering, color management and memory, on both platforms. Cloud sharing is not part of this milestone.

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

Prerequisites: rustup (the pinned toolchain in `rust-toolchain.toml` installs itself), Node.js 22+, GNU make, and the [Tauri 2 platform prerequisites](https://v2.tauri.app/start/prerequisites/) (Xcode Command Line Tools on macOS; MSVC Build Tools and WebView2 on Windows; use Git Bash for `make`).

```sh
make setup      # install UI dependencies, fetch crates
make dev        # desktop app with hot reload
make dev-ui     # UI only, in a browser, with the mock backend
make check      # rustfmt + clippy + typecheck + all tests (pre-push gate)
make bench      # engine benchmark (quick synthetic set)
make selftest   # end-to-end self-test of the release app
make help       # every target
```
