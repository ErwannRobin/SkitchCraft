# Running the macOS CI leg on a self-hosted Mac

The `Native (macos-latest)` job of `.github/workflows/ci.yml` runs on the weekly
schedule, on manual dispatch, and on a push to `main` that touches platform code
(`crates/vw-capture`, `app/src-tauri`, `Cargo.lock`, `rust-toolchain.toml`).
Hosted macOS minutes cost ten times Linux ones, so that leg can run on your own
Mac instead.

## Switch

Repository variable **`MACOS_RUNNER`** (Settings → Secrets and variables →
Actions → Variables):

| Value | macOS leg runs on |
|---|---|
| unset, or anything else | GitHub-hosted `macos-latest` (billed) |
| `self-hosted` | a runner labelled `self-hosted`, `macOS`, `ARM64` |

Windows always stays hosted. Pull requests never run macOS either way.

Turn it off again by deleting the variable. If the Mac is offline, a job aimed
at it **queues** (it does not fall back to a hosted runner, and
`timeout-minutes` does not apply while queued): delete or change the variable,
then cancel and re-run.

## One-time setup on the Mac

1. Create a dedicated macOS user (for example `ci`) so jobs never touch your
   own home directory or keychain.
2. Repository → Settings → Actions → Runners → **New self-hosted runner** →
   macOS (ARM64). Run the commands it shows as that user; the default labels
   (`self-hosted`, `macOS`, `ARM64`) are the ones the workflow asks for.
3. Install it as a service so it survives reboots:
   `./svc.sh install && ./svc.sh start`.
4. Install the toolchain the job expects, because a self-hosted runner starts
   from whatever the machine already has: Xcode command line tools
   (`xcode-select --install`) and `rustup` (the workflow then pins the Rust
   version from `rust-toolchain.toml`). Node comes from `actions/setup-node`.
5. Keep the Mac awake while it is on power: `sudo pmset -a sleep 0`, or run
   `caffeinate -s`.

## Safety

- The repository is private. Do not enable "Run workflows from fork pull
  requests" (Settings → Actions → General): a fork PR would run its code on
  your Mac. Never attach this runner to a public repository.
- Runners are not ephemeral: files, caches and installed tools persist between
  jobs. Use the dedicated user above, or register with `--ephemeral` (one job,
  then it deregisters) inside a VM such as Tart.
- The build competes with your own work for CPU while it runs.
