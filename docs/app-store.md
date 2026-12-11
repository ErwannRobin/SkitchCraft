# Mac App Store build

The Mac App Store version is built on a Mac with `make release-mac-appstore` (`scripts/release/appstore.sh`). It differs
from the direct download (`make release-mac`, [beta.md](beta.md)) in three ways:

- **App Sandbox.** It is signed with [`app/src-tauri/appstore/Entitlements.plist`](../app/src-tauri/appstore/Entitlements.plist):
  sandbox, network client (feedback form), files the user picks, app-scoped bookmarks (recent files), the Movies
  folder (saved recordings), camera and microphone (recordings).
- **No updater, no private WebKit call.** It is built with `cargo --no-default-features`, which leaves out two
  features of `sc-app`: `updater` (the Settings sheet hides the update section; the App Store updates the app) and
  `webkit-private` (see "Private APIs" below).
- **Package.** It ends as a signed `.pkg` for Apple's Transporter app, not a `.dmg`.

[`app/src-tauri/tauri.appstore.conf.json`](../app/src-tauri/tauri.appstore.conf.json) holds the rest of the App Store
configuration (category, no updater settings).

## One-time setup (developer.apple.com)

1. **Certificates** (Certificates, IDs & Profiles, Certificates):
   - *Apple Distribution* (signs the app),
   - *Mac Installer Distribution* (signs the package; it shows as "3rd Party Mac Developer Installer" in the keychain).
   Install both in the login keychain of the Mac that builds.
2. **App ID**: explicit bundle ID `com.skitchcraft.mac`, no capabilities.
3. **Provisioning profile**: type *Mac App Store Connect*, for `com.skitchcraft.mac` and the Apple Distribution
   certificate. Download the `.provisionprofile` file.
4. **App Store Connect**: create the app (My Apps, +, New App, macOS) with the bundle ID `com.skitchcraft.mac`.

## Build and upload

The first time, give the team ID and the provisioning profile:

```bash
APPLE_TEAM_ID=ABCDE12345 PROFILE=~/Downloads/SkitchCraft_Mac_App_Store.provisionprofile make release-mac-appstore
```

The script saves them in `.appstore.env` (git-ignored, at the root of the repository), so the next builds only need
`make release-mac-appstore`. Variables given on the command line replace the saved ones (and are saved in their place).

`BUILD` is the build number. Each upload of the same version needs a higher one. By default it is one more than the
last package built here for this version (`target/release-appstore/<version>-<build>/`), else 1. After `make clean`,
or when another Mac uploaded builds, give it yourself (`BUILD=5 make release-mac-appstore`). Open the package in
Transporter, upload it, then pick the build in App Store Connect.

`APP_IDENTITY` and `INSTALLER_IDENTITY` choose other certificates than the defaults.

## Open points before the first submission

Check each one on a sandboxed build before submitting. Status: **fixed in code** (still to confirm on a sandboxed
build) or **to test** (nothing done yet: the result decides the fix).

`make appstore-local` gives such a build on your Mac without TestFlight: the store build, signed with the sandbox
entitlements (less the two team ID keys, which need a provisioning profile), started from Terminal so its errors show
there. `IDENTITY="Apple Development"` signs with your certificate, so the Screen Recording permission stays between
builds; `RUN=0` only builds. To see what the sandbox blocks:
`log stream --style compact --predicate 'sender == "Sandbox"'`. It does not test the `.pkg` or App Review.

- **Private APIs.**
  - *WebKit's `_setWindowOcclusionDetectionEnabled:`* — **fixed in code.** `windows.rs` (`keep_painting`) calls it only
    with the `webkit-private` feature, which the store build leaves out. Cost: in the store build a transparent
    window moved to another screen may stop painting until it is moved again. Check this when testing.
  - *Tauri's `macOSPrivateApi`* (transparent capture and recording overlays, the main window's drag tab) — **to
    test.** If the overlays cannot work with public window APIs, submit and see whether App Review accepts it.
- **Screenshots** run `/usr/sbin/screencapture` — **to test.** A sandboxed app's child process is sandboxed too: check
  that capture still works and writes its file. If it does not, still capture moves to ScreenCaptureKit.
- **Screen recordings** — **fixed in code, to test.** `screencapture -v` as a sandboxed child process does not record.
  In the sandbox (macOS 15+) every recording uses the in-process ScreenCaptureKit recorder (`sc-capture`,
  `screen_mac.rs`), with the pointer shown or not. Below macOS 15 it still runs `screencapture` and fails. The video
  is saved in the real `~/Movies/SkitchCraft`, not in the container (entitlement
  `com.apple.security.assets.movies.read-write`). To check: record with and without the pointer, with the
  microphone, with a pause, and a region; open the saved file.
- **Folders and recent files** — **fixed in code.** The sandbox gives access to a file or folder the user picked only
  until the app quits. When a path enters the recents list, `bookmarks.rs` stores a security-scoped bookmark of it
  (table `bookmarks` in `workspace.db`); at launch it resolves each one and starts access, before the recents are
  read. A bookmark that no longer resolves is dropped; a stale one is made again. This runs only in the sandbox
  (`APP_SANDBOX_CONTAINER_ID` set). Entitlement: `com.apple.security.files.bookmarks.app-scope`. To check: open a
  file and a folder, quit, relaunch, reopen both from File ▸ Open Recent. Recents recorded before this change have no
  bookmark: open them once from the Open panel. The list of cloud folders (iCloud Drive, Dropbox...) is still empty:
  the app's home folder is its container.
- **Set Desktop Picture** may be refused in the sandbox — **to test.** If refused, hide the command in the store build.
- **Data folder** — **decision needed.** The sandboxed app keeps its data in
  `~/Library/Containers/com.skitchcraft.mac/`, not in the folder of the direct download: both versions do not share
  their workspace.
