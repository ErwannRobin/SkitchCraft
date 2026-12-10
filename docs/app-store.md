# Mac App Store build

The Mac App Store version is built on a Mac with `make release-mac-appstore` (`scripts/release/appstore.sh`). It differs
from the direct download (`make release-mac`, [beta.md](beta.md)) in three ways:

- **App Sandbox.** It is signed with [`app/src-tauri/appstore/Entitlements.plist`](../app/src-tauri/appstore/Entitlements.plist):
  sandbox, network client (feedback form), files the user picks, camera and microphone (recordings).
- **No updater.** It is built with `cargo --no-default-features`, which leaves out the `updater` feature of `sc-app`;
  the Settings sheet hides the update section. The App Store updates the app.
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

Not yet tested in the sandbox. Check each one on a sandboxed build before submitting:

- **Private APIs.** Transparent windows (capture and recording overlays, the main window's drag tab) use Tauri's
  macOS private API, and `windows.rs` calls WebKit's private `_setWindowOcclusionDetectionEnabled:`. App Review can
  reject apps that use private APIs.
- **Screenshots** run `/usr/sbin/screencapture`. A sandboxed app's child process is sandboxed too: check that capture
  still works and writes its file.
- **Folders and recent files.** The sandbox gives access to a file or folder the user picked only until the app quits.
  Reopening recent files and folders after a restart needs security-scoped bookmarks (and the
  `com.apple.security.files.bookmarks.app-scope` entitlement). The list of cloud folders (iCloud Drive, Dropbox...)
  is empty: the app's home folder is its container.
- **Set Desktop Picture** may be refused in the sandbox.
- **Data folder.** The sandboxed app keeps its data in `~/Library/Containers/com.skitchcraft.mac/`, not in the
  folder of the direct download: both versions do not share their workspace.
