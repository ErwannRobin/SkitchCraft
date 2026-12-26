# Mac App Store build

The Mac App Store version is built on a Mac with `make release-mac-appstore` (`scripts/release/appstore.sh`). It differs
from the direct download (`make release-mac`, [beta.md](beta.md)) in three ways:

- **App Sandbox.** It is signed with [`app/src-tauri/appstore/Entitlements.plist`](../app/src-tauri/appstore/Entitlements.plist):
  sandbox, network client (feedback form), files the user picks, app-scoped bookmarks (recent files), the Downloads
  and Pictures folders (filmstrip of a picture opened there), the Movies folder (saved recordings), camera and
  microphone (recordings).
- **No updater, no private WebKit call, no launch at login, no purchase.** It is built with `cargo
  --no-default-features`, which leaves out four features of `sc-app`: `updater` (the Settings sheet hides the update
  section; the App Store updates the app), `webkit-private` (see "Private APIs" below), `autostart` (a sandboxed app
  cannot install a launch agent; the Settings sheet hides "Open at login") and `web-purchase` (SkitchCraft Cloud Pro
  is sold on the web: Apple asks for in-app purchase for what the app unlocks, so this build shows no price, no
  "move to Pro" button and no link to the payment pages; signing in works, and a Pro plan bought elsewhere applies).
- **Package.** It ends as a signed `.pkg`, uploaded to App Store Connect, not a `.dmg`.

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
or when another Mac uploaded builds, give it yourself (`BUILD=5 make release-mac-appstore`).

After the build, the script asks to upload the package to App Store Connect (`xcrun altool --upload-app`, as
Transporter does). It logs in with the Apple ID and app-specific password that `make release-mac-setup` saved in the
keychain for notarization (`APPLE_ID` and `APPLE_PASSWORD` win when set). `YES=1` uploads without asking, `UPLOAD=0`
only builds. `make release-mac-appstore-upload` uploads the last package built (`PKG=path`: another one) without
building again. Apple then processes the build (often 10-30 minutes) and it shows in App Store Connect, TestFlight.
Transporter still works for a manual upload.

`APP_IDENTITY` and `INSTALLER_IDENTITY` choose other certificates than the defaults.

## Ratings and reviews

The store build asks for a rating with StoreKit instead of the "Star on GitHub" card of the direct download (rules
and thresholds: "Rating the app" in [beta.md](beta.md)). It is the only build that does:
`app/src-tauri/src/store_review.rs` compiles the StoreKit call only on macOS without the `web-purchase` feature, which
`--no-default-features` leaves out, and the command `distribution_channel` tells the UI it runs the `appstore` build.

- **By itself**, a moment after a successful export, copy or share: `+[SKStoreReviewController requestReview]`.
  Apple decides whether the prompt shows (at most three times in 365 days, never when the person turned off in-app
  ratings in the App Store settings), and the app is not told. The app counts each call as one ask (three in all,
  60 days apart).
- **Help ▸ Rate SkitchCraft…**: opens the review page of the App Store,
  `macappstore://apps.apple.com/app/id<APP_STORE_ID>?action=write-review`. While `APP_STORE_ID` is empty it asks
  StoreKit for its prompt instead, which may show nothing.
- **`APP_STORE_ID` is empty today**: the app has no App Store Connect record in this repository yet. Once the app is
  created (One-time setup, step 4), copy its "Apple ID" (App Store Connect, App Information: a number such as
  `1234567890`) into the constant `APP_STORE_ID` of `store_review.rs`. A test refuses anything but digits.
- **The API.** `SKStoreReviewController` exists since macOS 10.14 and is deprecated since macOS 15 in favour of
  `AppStore.requestReview(in:)` (macOS 13+), which exists in Swift only: Rust cannot call it without a Swift shim.
  The Objective-C call still works (checked on macOS 27.2: the class and `+requestReview` are there); the code looks
  both up at run time, so a system without them gets no prompt instead of a crash. No crate was added: `objc2` sends
  the message, and StoreKit is linked with a `#[link]` attribute in the store build only.
- **To check** — **to test.** Apple's documentation says the prompt always shows in a development build, so that
  it can be tested, and never in a TestFlight build. With `make appstore-local`: set `rating` in the session store to
  five successes and a first use three days ago (or use the app that long), export a picture, and check that the
  prompt shows 2.5 seconds later, and not over a sheet. Check Help ▸ Rate SkitchCraft… with and without an
  `APP_STORE_ID`. Whether the prompt shows for real customers can only be seen in the published app.
- **Before the first submission**: set `APP_STORE_ID`. Apple asks not to call the prompt from a button or a menu,
  because it may show nothing; with the id, the Help entry opens the review page instead, as Apple recommends.

## Open points before the first submission

Check each one on a sandboxed build before submitting. Status: **fixed in code** (still to confirm on a sandboxed
build), **to test** (nothing done yet: the result decides the fix) or **tested** (checked with `make appstore-local`).

`make appstore-local` gives such a build on your Mac without TestFlight: the store build, signed with the sandbox
entitlements (less the two team ID keys, which need a provisioning profile), started from Terminal so its errors show
there. `IDENTITY="Apple Development"` signs with your certificate, so the Screen Recording permission stays between
builds; `RUN=0` only builds. To see what the sandbox blocks:
`log stream --style compact --predicate 'sender == "Sandbox"'`. It does not test the `.pkg` or App Review.

- **Private APIs.**
  - *WebKit's `_setWindowOcclusionDetectionEnabled:`* — **tested.** `windows.rs` (`keep_painting`) calls it only
    with the `webkit-private` feature, which the store build leaves out. A transparent window moved to another screen
    behaves as in the direct download.
  - *Transparent web views* (capture and recording overlays, camera bubble, the main window's drag tab) — **tested:
    works in the sandbox; submitted as is, App Review decides.** wry makes a transparent WKWebView with the private
    KVC key `drawsBackground` (set to false on its `WKWebViewConfiguration`). Since Tauri 2.12.1 the
    `macOSPrivateApi` option and the `macos-private-api` feature are no-ops: the key is always set for a transparent
    window, so turning them off removes nothing. The other key they once covered, `fullScreenEnabled`, uses the public
    `setElementFullscreenEnabled` on macOS 12.3+. AppKit has no public way to make a WKWebView's background
    transparent. It is a value set by name, not a call to a private method, so App Review's scan may not see it, and
    other Mac App Store apps are believed to use it (not checked). If App Review rejects it, the ways out are large:
    draw the overlays natively (AppKit views instead of web views), or, for the still-capture picker only, show a
    screenshot taken first as an opaque full-screen picture (the recording overlays must show the live screen, so
    this does not work for them).
- **Screenshots** run `/usr/sbin/screencapture` — **tested: works** in the sandbox.
- **Screen recordings** — **fixed in code, tested: records.** `screencapture -v` as a sandboxed child process does not record.
  In the sandbox (macOS 15+) every recording uses the in-process ScreenCaptureKit recorder (`sc-capture`,
  `screen_mac.rs`), with the pointer shown or not. Below macOS 15 it still runs `screencapture` and fails. The video
  is saved in the real `~/Movies/SkitchCraft`, not in the container (entitlement
  `com.apple.security.assets.movies.read-write`). To check: record with and without the pointer, with the
  microphone, with a pause, and a region; open the saved file.
- **Folders and recent files** — **tested.** The sandbox gives access to a file or folder the user picked only
  until the app quits. When a path enters the recents list, `bookmarks.rs` stores a security-scoped bookmark of it
  (table `bookmarks` in `workspace.db`); at launch it resolves each one and starts access, before the recents are
  read. A bookmark that no longer resolves is dropped; a stale one is made again. This runs only in the sandbox
  (`APP_SANDBOX_CONTAINER_ID` set). Entitlement: `com.apple.security.files.bookmarks.app-scope`. To check: open a
  file and a folder, quit, relaunch, reopen both from File ▸ Open Recent. Recents recorded before this change have no
  bookmark: open them once from the Open panel. The list of cloud folders (iCloud Drive, Dropbox...) is still empty:
  the app's home folder is its container.
- **Save folder** (Settings ▸ General, issue #326) — **fixed in code, to test on a sandboxed build.** The folder is
  picked in a folder panel, which gives access until the app quits. `set_save_folder` stores a security-scoped bookmark
  of it in the preference `save.folderBookmark` (not in the `bookmarks` table: its rows leave with their recent file);
  `bookmarks::restore` resolves it at launch, follows a folder that was moved, and drops a bookmark that no longer
  resolves. Without access, Save says it cannot write in the folder and opens the save dialog. To check: choose a
  folder on the Desktop, quit, relaunch, take a screenshot, press ⌘S: the file is in the folder, no dialog.
- **Single files outside an opened folder** (e.g. a picture opened from Downloads) — **fixed in code.** The sandbox
  lets the app read or write only the file picked, not its folder: listing the folder and writing a temporary file
  next to the saved one failed with "Operation not permitted". Now the filmstrip shows the picked file alone, and
  saves write their temporary file in the app's temporary folder when the destination folder refuses it, then copy
  it over the file (`crates/sc-savefile`). The Downloads and Pictures folders are also open to the app
  (entitlements `com.apple.security.files.downloads.read-write` and `com.apple.security.assets.pictures.read-write`),
  so a picture opened there shows the whole folder in the filmstrip. Elsewhere (Desktop, Documents...) the filmstrip
  shows the file alone with an "Allow access to the folder" button: it opens a folder panel on that folder
  (`pick_folder_access`); once allowed, the strip lists the folder, which becomes a recent folder so its bookmark keeps
  the access after a restart. To check: open a picture from Downloads, check the filmstrip, annotate it, Save, then
  Save As under a new name in Downloads; open a picture from the Desktop, click "Allow access to the folder", Allow:
  the strip shows the Desktop pictures; quit, relaunch, open a Desktop picture again: no button, the whole folder.
- **Set Desktop Picture** (Share menu) — **tested: works** in the sandbox.
- **Data folder** — **decided: kept separate.** The sandboxed app keeps its data in
  `~/Library/Containers/com.skitchcraft.mac/`, not in the folder of the direct download: both versions do not share
  their workspace, and the store app does not import the other one's.
