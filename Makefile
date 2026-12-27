# Common development tasks. Run `make` (or `make help`) to list targets.
# Requires rustup (the toolchain in rust-toolchain.toml installs itself), Node.js 22+ and npm.
# On Windows, run from Git Bash or another shell with GNU make and POSIX tools.

.DEFAULT_GOAL := help

ifeq ($(OS),Windows_NT)
  APP_BIN := target/release/skitchcraft.exe
else
  APP_BIN := target/release/skitchcraft
endif

APP_DEPS        := app/node_modules/.package-lock.json
SITE_DEPS       := site/node_modules/.package-lock.json
BENCH_IMAGE     := target/sc-bench/quick/jpeg_10000x10000.jpg
SELFTEST_IMAGE  ?= $(BENCH_IMAGE)
SELFTEST_REPORT ?= target/selftest.json

# No wrangler banner: it advertises the `cf` CLI in a warning at every command (WRANGLER_HIDE_BANNER=false shows it)
export WRANGLER_HIDE_BANNER ?= true

.PHONY: help setup dev dev-ui build bundle run test test-rust test-ui fmt fmt-check clippy \
        typecheck lint check bench bench-full selftest ci site-preview site-test site-deploy site-export feedback-export version release-notes release-notes-upload release-mac release-mac-upload release-mac-setup release-windows release-windows-upload release-windows-setup \
        bundle-linux release-linux release-linux-upload release-linux-setup \
        bundle-linux-arm64 release-linux-arm64 release-linux-arm64-upload release-linux-arm64-setup \
        release-all release-tag release-mac-appstore release-mac-appstore-upload appstore-local promo promo-studio promo-test app-demo \
        pull prune clean distclean

help: ## List available targets
	@awk 'BEGIN {FS = ":.*## "} \
		/^## / {printf "\n\033[1m%s\033[0m\n", substr($$0, 4)} \
		/^[a-zA-Z0-9_-]+:.*## / {printf "  \033[36m%-23s\033[0m %s\n", $$1, $$2}' $(MAKEFILE_LIST)

## Setup

setup: $(APP_DEPS) ## Install UI dependencies and fetch Rust crates
	cargo fetch --locked

$(APP_DEPS): app/package.json app/package-lock.json
	cd app && npm ci
	@touch $@

## Run

dev: $(APP_DEPS) $(if $(CLOUD),$(SITE_DEPS)) ## Desktop app with hot reload; CLOUD=local|preview adds the share server
	@./scripts/free-dev-port.sh 1420
	@./scripts/dev-app.sh $(CLOUD)

dev-ui: $(APP_DEPS) ## UI only, in a browser, with the mock backend
	cd app && npm run dev

run: build ## Release app; open an image or folder with FILE=path
	$(APP_BIN) $(FILE)

## Build

build: $(APP_DEPS) ## Release app without installers -> target/release/skitchcraft
	cd app && npm run tauri -- build --no-bundle

bundle: $(APP_DEPS) ## Installers for the current OS (.app/.dmg, .msi/.exe or .deb/.rpm/.AppImage)
	cd app && npm run tauri build

bundle-linux: ## Linux installers (.AppImage, .deb, .rpm, Flatpak), here on Linux or in Docker on a Mac (ARCH=aarch64: ARM64)
	@./scripts/release/linux-build.sh

bundle-linux-arm64: ## ARM64 (aarch64) Linux installers: bundle-linux with ARCH=aarch64
	@ARCH=aarch64 ./scripts/release/linux-build.sh

## Quality

test: test-rust test-ui ## All tests (Rust + UI)

test-rust: ## Rust tests
	cargo test --workspace --locked

test-ui: $(APP_DEPS) ## UI unit tests (vitest)
	cd app && npm test

a11y: $(APP_DEPS) ## Accessibility check of the UI with axe-core (once: cd app && npx playwright install chromium)
	cd app && npm run test:a11y
	cd site && npm run i18n
	cd app && npm run test:a11y:site

fmt: ## Format Rust code
	cargo fmt --all

fmt-check: ## Check Rust formatting
	cargo fmt --all --check

clippy: ## Lint Rust code, warnings are errors (as in CI)
	cargo clippy --workspace --all-targets --locked -- -D warnings

typecheck: $(APP_DEPS) ## Type-check the UI
	cd app && npm run typecheck

lint: fmt-check clippy typecheck ## All static checks

check: lint test ## Pre-push gate: static checks + all tests

## Performance

bench: ## Engine benchmark on the quick synthetic set
	cargo run -p sc-bench --release --locked -- --quick

bench-full: ## Engine benchmark on the full set (includes a 200 MP JPEG)
	cargo run -p sc-bench --release --locked

$(BENCH_IMAGE):
	cargo run -p sc-bench --release --locked -- --quick

selftest: build $(SELFTEST_IMAGE) ## End-to-end self-test of the release app (SELFTEST_IMAGE=path)
	SC_SELFTEST="$(abspath $(SELFTEST_REPORT))" $(APP_BIN) "$(abspath $(SELFTEST_IMAGE))"
	@cat $(SELFTEST_REPORT); echo

ci: check bench selftest ## Everything CI runs, locally

## Release

version: ## New version, committed: next patch, or V=minor|major|1.2.3 (docs/beta.md)
	@./scripts/release/version.sh

release-notes: ## Draft this version's release notes, translate them (TRANSLATE=1) and tag them (TAG=1), CLAUDE_MODEL=opus: another Claude model than Sonnet, AI_CMD=cmd: another AI model than Claude, docs/beta.md
	@./scripts/release/notes.sh

release-notes-upload: $(SITE_DEPS) ## Publish the notes of a version in every language, apart from its release (V=0.1.3: an older one)
	@./scripts/release/notes-upload.sh

release-all: export YES ?= 1
release-all: ## On a Mac: release-mac, release-windows, release-linux, release-linux-arm64, one after the other, uploading without asking (YES=0: ask), then release-tag; after a failure, run it again: it skips the systems already online
	@MAKE="$(MAKE)" ./scripts/release/all.sh

release-tag: ## Once the release is online: push its v<version> tag to GitHub, and open a pull request bringing its version commit to main
	@./scripts/release/tag.sh

release-mac: $(APP_DEPS) $(SITE_DEPS) ## Build the macOS release here and publish it (no GitHub Actions, docs/beta.md)
	@./scripts/release/mac.sh

release-mac-upload: $(SITE_DEPS) ## Upload the macOS release already built by release-mac, without building again
	@./scripts/release/upload.sh mac

release-mac-setup: ## Save the notarization login and the updater key password in the keychain (once, for release-mac)
	@./scripts/release/mac-setup.sh

release-windows: $(APP_DEPS) $(SITE_DEPS) ## Build the Windows release here (Windows Git Bash, or a Mac after release-windows-setup) and publish it
	@./scripts/release/windows.sh

release-windows-upload: $(SITE_DEPS) ## Upload the Windows release already built by release-windows, without building again
	@./scripts/release/upload.sh windows

release-windows-setup: ## Install what a Mac needs to build the Windows installer (NSIS, LLVM, LLD, cargo-xwin; experimental)
	@./scripts/release/windows-cross-setup.sh

release-linux: $(SITE_DEPS) ## Build the Linux release (on Linux, or in Docker on a Mac) and publish it
	@./scripts/release/linux.sh

release-linux-upload: $(SITE_DEPS) ## Upload the Linux release already built by release-linux, without building again
	@./scripts/release/upload.sh linux

release-linux-setup: ## Install what a Linux build needs (system libraries and Flatpak runtime; on a Mac, the Docker image)
	@./scripts/release/linux-setup.sh

release-linux-arm64: $(SITE_DEPS) ## Build the ARM64 Linux release and publish it: release-linux with ARCH=aarch64
	@ARCH=aarch64 ./scripts/release/linux.sh

release-linux-arm64-upload: $(SITE_DEPS) ## Upload the ARM64 Linux release already built by release-linux-arm64
	@./scripts/release/upload.sh linux-arm64

release-linux-arm64-setup: ## What an ARM64 Linux build needs (on a Mac, its Docker image): release-linux-setup with ARCH=aarch64
	@ARCH=aarch64 ./scripts/release/linux-setup.sh

release-mac-appstore: $(APP_DEPS) ## Build the Mac App Store package (.pkg) here and upload it to App Store Connect (UPLOAD=0: build only; docs/app-store.md)
	@./scripts/release/appstore.sh

release-mac-appstore-upload: ## Upload the last Mac App Store package to App Store Connect, without building again (PKG=path)
	@./scripts/release/appstore-upload.sh

appstore-local: $(APP_DEPS) ## On a Mac: build the App Store version and run it in the App Sandbox, no TestFlight (IDENTITY=, RUN=0)
	@./scripts/release/appstore-local.sh

## Site

site-preview: $(SITE_DEPS) ## Landing page locally (wrangler dev, local KV store)
	cd site && npm run dev

site-test: $(SITE_DEPS) ## Landing page and worker tests (node --test)
	cd site && npm test

site-deploy: site-test ## Test, then publish the landing page to Cloudflare (needs `npx wrangler login`)
	cd site && npm run deploy

site-export: $(SITE_DEPS) ## Save the waitlist to site/waitlist.csv (private, git-ignored)
	@cd site && npm run -s export > waitlist.csv || { rm -f waitlist.csv; exit 1; }
	@echo "Saved site/waitlist.csv"

feedback-export: $(SITE_DEPS) ## Save the feedback sent from the app to site/feedback.csv (private, git-ignored)
	@cd site && npm run -s export-feedback > feedback.csv || { rm -f feedback.csv; exit 1; }
	@echo "Saved site/feedback.csv"

## Promo video

promo-studio: ## Promo video studio: preview, pick the options, export (http://127.0.0.1:4747/studio/)
	node --env-file-if-exists=promo/.env promo/studio.mjs $(ARGS)

promo: ## Render promo videos in batches (ARGS="--lang all --format 9:16"; --help lists all)
	node --env-file-if-exists=promo/.env promo/render.mjs $(ARGS)

app-demo: ## Render app demo videos: the real app, used by a pointer (ARGS="--length 30 --lang all"; --help lists all)
	node --env-file-if-exists=promo/.env promo/app-demo/render.mjs $(ARGS)

promo-test: ## Promo video tests (timelines, translations, ElevenLabs client, mix, studio API; needs ffmpeg)
	cd promo && npm test

$(SITE_DEPS): site/package.json site/package-lock.json
	cd site && npm ci
	@touch $@

## Git

pull: ## Update the branch from origin, even after a force-push; clean up merged branches
	@./scripts/git-pull.sh

prune: ## Delete local branches (and pull backups) whose PR is merged
	@./scripts/git-pull.sh --prune-only

## Cleanup

clean: ## Remove build outputs (target/, app/dist)
	cargo clean
	rm -rf app/dist

distclean: clean ## Also remove app/node_modules
	rm -rf app/node_modules
