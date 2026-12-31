# Public beta: releases, updates and feedback

SkitchCraft is in public beta: anyone can download it from skitchcraft.com. (Until December 2026 it was a
private beta, with a waitlist.) How a beta build gets to testers, how it updates itself, and how their feedback comes back.

```
tag v0.1.0 ──▶ .github/workflows/release.yml ──▶ R2 bucket skitchcraft-releases
                 builds + signs 3 systems            0.1.0/SkitchCraft_0.1.0_universal.dmg …
                                                      latest.json (update manifest)
                                                            │
testers ◀── skitchcraft.com/download/macos|windows|linux ◀──┤  (site/src/downloads.js)
the app ◀── skitchcraft.com/download/latest.json ◀──────────┘  (in-app updater)
the app (or skitchcraft.com/feedback) ──▶ skitchcraft.com/api/feedback ──▶ Workers KV (`feedback:` keys) ──▶ make feedback-export
```

The repository is private, so nothing is downloaded from GitHub: the Worker serves the files from Cloudflare R2.

## One-time setup

Do these in order. Steps 1 to 3 are needed for the first release; 4 removes the security warnings of macOS, and 5 makes
those of Windows rarer over time.

### 1. Cloudflare: bucket, deploy, token

```sh
cd site
npx wrangler login
npx wrangler r2 bucket create skitchcraft-releases
cd .. && make site-deploy        # the Worker now serves /download/* and /api/feedback
```

`site/wrangler.jsonc` binds the bucket as `RELEASES`. **Deploying fails until the bucket exists**, so create it first.

Then create an API token (Cloudflare dashboard, My Profile, API Tokens, "Create custom token") with the permission
**Account, Workers R2 Storage, Edit**, and note your **Account ID** (Workers & Pages overview, right column).

### 2. Updater key

The app only installs updates signed with this key. Generate it once, on your computer:

```sh
cd app && npx tauri signer generate -w ~/.tauri/skitchcraft.key
```

- Put the **public** key (the `.pub` file's content, one line) in `app/src-tauri/tauri.conf.json`, at
  `plugins.updater.pubkey`, and commit it. It is not a secret.
- Keep the private key and its password safe (a password manager). **If you lose it, installed apps can never update
  again**: testers would have to download a new build by hand.

Until `pubkey` is set, the app hides everything about updates (Settings, Check for Updates).

### 3. GitHub secrets

Repository Settings, Secrets and variables, Actions, "New repository secret":

| Secret | Value | Needed for |
| --- | --- | --- |
| `CLOUDFLARE_API_TOKEN` | the token of step 1 | publishing |
| `TAURI_SIGNING_PRIVATE_KEY` | content of `~/.tauri/skitchcraft.key` | in-app updates |
| `TAURI_SIGNING_PRIVATE_KEY_PASSWORD` | its password | in-app updates |

And in the Variables tab, "New repository variable": `CLOUDFLARE_ACCOUNT_ID`, your account ID (not a secret,
the site workflow reads it too).

### 4. macOS signing and notarization (recommended)

Without it, macOS says the app "is damaged" or "cannot be opened". You need an
[Apple Developer Program](https://developer.apple.com/programs/) membership (99 USD a year).

On a Mac:

1. **Accept the agreements.** Sign in at <https://developer.apple.com/account> and accept any pending agreement
   (a banner at the top). Notarization fails until you do. Note your **Team ID** (Membership details, 10 characters).
2. **Create the certificate.** Xcode, Settings, Accounts, add your Apple ID, select the team, **Manage
   Certificates…**, **+**, **Developer ID Application**. Only the account holder can create it. (Without Xcode:
   Keychain Access, Certificate Assistant, "Request a Certificate From a Certificate Authority", saved to disk, then
   upload it at developer.apple.com, Certificates, **+**, Developer ID Application, and double-click the download.)
3. **Check it** and copy the signing identity (the text in quotes):

   ```sh
   security find-identity -v -p codesigning
   # 1) ABC123… "Developer ID Application: Your Name (TEAMID)"
   ```

4. **Export it.** Keychain Access, login keychain, My Certificates, right-click "Developer ID Application: …",
   Export, format `.p12`, choose a password. The export must include the private key (the row has a ▸ arrow).
   Then copy it as text: `base64 -i certificate.p12 | pbcopy`.
5. **App-specific password.** <https://account.apple.com>, Sign-In and Security, App-Specific Passwords, **+**
   (name it "SkitchCraft notarization").
6. **Add the secrets** (GitHub: Settings, Secrets and variables, Actions):

| Secret | Value |
| --- | --- |
| `APPLE_CERTIFICATE` | the `base64` output of step 4 (the whole text) |
| `APPLE_CERTIFICATE_PASSWORD` | the `.p12` password |
| `APPLE_SIGNING_IDENTITY` | the identity of step 3, e.g. `Developer ID Application: Your Name (TEAMID)` |
| `APPLE_ID` | your Apple ID e-mail |
| `APPLE_PASSWORD` | the app-specific password of step 5 |
| `APPLE_TEAM_ID` | your 10-character team ID |

7. **Test.** Actions, Release, "Run workflow", "publish" unticked. Download the `.dmg` from the run, open it, and
   check on a Mac:

   ```sh
   spctl -a -vvv -t install /Volumes/SkitchCraft/SkitchCraft.app   # "accepted, source=Notarized Developer ID"
   xcrun stapler validate /Volumes/SkitchCraft/SkitchCraft.app      # "The validate action worked!"
   ```

   Then try a screen recording with the camera and the microphone: they need the entitlements in
   `app/src-tauri/Entitlements.plist`, which the hardened runtime of a notarized app enforces.

The workflow signs and notarizes when they are set, and signs ad hoc (with a warning) when they are not. The first
notarization of a new account can take a few hours; later ones take a few minutes. For `make release-mac`, no
secrets are needed: run `make release-mac-setup` once instead (next section).

To follow a notarization, save the login once for `notarytool`, then list the submissions:

```sh
xcrun notarytool store-credentials skitchcraft --apple-id you@example.com --team-id TEAMID
xcrun notarytool history --keychain-profile skitchcraft          # In Progress, Accepted or Invalid
xcrun notarytool log <submission-id> --keychain-profile skitchcraft   # why it is Invalid
```

### The ffmpeg in the Windows installer

The Release workflow and `make release-windows` build `ffmpeg.exe` from source (`scripts/release/ffmpeg-windows.sh`,
decision D25), a few minutes the first time. On a Mac, run `make release-windows-setup` again once: it installs the
compiler (`mingw-w64`, `nasm`). On Windows, Git Bash has no compiler: see the top of the script. The release uploads
ffmpeg's source code next to the installer, as its license asks: do not delete it from the bucket while the installer is
there.

### 5. Windows signing (recommended for the public beta)

Until this is set up, the Windows installer is not signed (the workflow says so in a warning). Testers see "Windows
protected your PC": they click **More info**, then **Run anyway**. Windows 11 PCs with Smart App Control can block the
app altogether.

The workflow is ready for [Azure Artifact Signing](https://learn.microsoft.com/azure/artifact-signing/overview)
(Microsoft's service, called Trusted Signing before). With it, the app, `ffmpeg.exe`, the uninstaller and the installer
carry your name.

**Signing does not remove the warning at once.** SmartScreen shows it, with your name, until enough people have
installed the app: [Microsoft says](https://learn.microsoft.com/windows/apps/package-and-deploy/smartscreen-reputation)
several weeks and hundreds of installs. Signed releases then pass their reputation on to the next ones; unsigned ones
start again from zero each time. A more expensive EV certificate is no faster.

**Who can use it, and the cost** (checked in December 2026; read the
[current list](https://learn.microsoft.com/azure/artifact-signing/quickstart#prerequisites) before paying):

- An individual developer: only in the United States or Canada.
- A registered organization: also in the European Union, the United Kingdom, Australia, New Zealand, Japan, South Korea,
  Singapore, Switzerland, Norway and Israel.
- [9.99 USD a month](https://azure.microsoft.com/pricing/details/artifact-signing/) (Basic, 5,000 signatures a month; a
  release takes about 10), on a paid Azure subscription: free, trial and sponsored ones are refused.

**Not eligible?** Leave this step out: releases work as they do today. The other ways need work here first:

- An OV certificate from a certificate authority (DigiCert, Sectigo…): sold worldwide, 150 to 300 USD a year according to
  [Microsoft](https://learn.microsoft.com/windows/apps/package-and-deploy/code-signing-options). Its key lives on a USB
  token or in the seller's cloud. Choose a cloud that can sign without a person entering a code, and replace
  `scripts/release/windows-signing.sh` with the seller's tool.
- [SignPath Foundation](https://signpath.org/terms.html) signs open source projects for free, under its own name. It builds
  trust on public source code, and this repository is private.
- The Microsoft Store signs MSIX packages for free, but Tauri does not make them. An `.exe` must be signed before it goes
  to the Store.

**Set it up**, in the [Azure portal](https://portal.azure.com):

1. **Subscription.** Create a pay-as-you-go subscription. For an individual, the billing account must be of the type
   Individual, with the legal name and address of your ID. Then Subscriptions, yours, Resource providers,
   **Microsoft.CodeSigning**, Register.
2. **Account.** Search for **Artifact Signing Accounts**, Create: a new resource group, an account name, a region near you,
   pricing **Basic**. Note the account name and its endpoint (such as `https://eus.codesigning.azure.net` for East US; the
   [list](https://learn.microsoft.com/azure/artifact-signing/quickstart#azure-regions-that-support-artifact-signing)).
3. **Identity.** In the account, Access control (IAM), Add role assignment: give yourself **Artifact Signing Identity
   Verifier**. Then Identity validations, choose Individual or Organization, New identity, **Public**. When the status is
   "Action Required", open the link: it asks for a government ID and a phone with Microsoft Authenticator. For an
   organization it takes 1 to 30 business days. The certificate shows your legal name, city, state and country to
   everyone who looks at the signature.
4. **Certificate profile.** Certificate profiles, Create, **Public Trust**, with that identity. Note its name.
5. **App registration**, the login of the workflow. Microsoft Entra ID, App registrations, New registration (name it
   "SkitchCraft signing", no redirect URI). Note the **Application (client) ID** and the **Directory (tenant) ID**. Then
   Certificates & secrets, New client secret: copy its **Value** now, it is shown only once. Put its end date in your
   calendar: after it, Windows releases fail until you make a new one.
6. **Permission.** Back in the signing account, Access control (IAM), Add role assignment, **Artifact Signing Certificate
   Profile Signer**, to the member "SkitchCraft signing" (type its name, it is not in the list).
7. **GitHub**, Settings, Secrets and variables, Actions. All six are needed: with only some, the Windows build fails.

| Secret | Value |
| --- | --- |
| `AZURE_TENANT_ID` | the Directory (tenant) ID of step 5 |
| `AZURE_CLIENT_ID` | the Application (client) ID of step 5 |
| `AZURE_CLIENT_SECRET` | the client secret's Value of step 5 |

| Variable (Variables tab) | Value |
| --- | --- |
| `AZURE_SIGNING_ENDPOINT` | the endpoint of step 2 |
| `AZURE_SIGNING_ACCOUNT` | the account name of step 2 |
| `AZURE_SIGNING_PROFILE` | the certificate profile name of step 4 |

8. **Test.** Actions, Release, "Run workflow", "publish" unticked. The step "The Windows installer and the programs inside
   are signed" installs the app on the runner and fails if one signature or time stamp is missing. Then download the
   installer from the run and check it on a Windows PC (or right-click, Properties, Digital Signatures):

   ```powershell
   Get-AuthenticodeSignature .\SkitchCraft_*-setup.exe | Format-List Status, SignerCertificate, TimeStamperCertificate   # Status: Valid
   ```

A "403 Forbidden" while signing usually means a wrong endpoint for the account's region, a wrong account or profile name, or
the role of step 6 missing. Once releases are signed, keep signing all of them, with the same identity.

The workflow logs in with a client secret, not with GitHub's own tokens (OIDC): those last five minutes, less than the
build before the first signature, and Azure would need a rule for each release tag.

On a Windows PC, `make release-windows` signs too when the three `AZURE_SIGNING_*` variables are set. Run `az login` first
(your user needs the role of step 6), or set the three `AZURE_*` secrets as variables. It needs the Windows SDK, the .NET 10
runtime (x64) and, for `az login`, the Azure CLI. A Mac cannot sign, because Microsoft's client only runs on Windows: once
your releases are signed, publish Windows from the workflow or a PC.

## Making a release

1. Make the new version. It sets it in every file that holds it (`app/src-tauri/tauri.conf.json`, `Cargo.toml`,
   `Cargo.lock`, `app/package.json`, `app/package-lock.json`, the internal crates' dependencies) and commits it:

   ```sh
   make version              # next patch: 0.1.0 -> 0.1.1
   make version V=minor      # 0.1.3 -> 0.2.0 (V=major: 0.4.2 -> 1.0.0)
   make version V=0.3.0      # this version
   COMMIT=0 make version     # change the files, do not commit
   ```

   Versions are plain numbers, `0.1.1`, `0.2.0`…: the Windows installer tools reject pre-release suffixes such as
   `-beta.1`.

   **A version is published only once**, and must be newer than the release online: `make version`, `make release-mac`
   and the Release workflow refuse any other (`scripts/release/check-version.mjs`, which reads
   `skitchcraft.com/download/latest.json` and `/download/<version>/latest.json`). An installed app never updates to the
   version it has, and the installers are cached as immutable, so a second upload of a version would reach nobody.
   To fix a release, make a new version. `PUBLISH=0 make release-mac` builds any version without publishing.
   One exception: `make release-mac`, `make release-windows` and `make release-linux` publish one system each, so a system may **join** the
   release online when that release has nothing for it yet (for example Windows 0.1.3 next to macOS 0.1.3). Its files
   are new, and `latest.json` keeps the other system's update and download link.
2. Commit, merge to `main`, then tag with the release notes as the tag message. The first line is the title; the
   rest (the body) is what the app shows in its update window, and later in **Help ▸ Release Notes** (the site lists
   every version's notes at `/download/releases.json`, from each `notes/<version>.json` of the bucket, or else the
   `notes` of `<version>/latest.json`):

   ```sh
   git tag -a v0.1.1 -m "SkitchCraft 0.1.1" -m "- ⚡ PDFs open twice as fast
     Large PDFs show their first page at once, the others load while you read.
   - 🐛 Fixed: arrows were hard to see on dark pictures"
   git push origin v0.1.1
   ```

   Each change is one line: an emoji that says what kind of change it is (✨ new, ⚡ faster, 🎨 look and feel,
   🧭 easier to use, 🌍 languages, ♿ accessibility, 🔒 privacy and security, 🐛 fixed), a short title, then
   indented lines with the details: what it changes for the user. The app lists the titles, and a click on one
   opens its details. The notes are about what users see and what it means for them, never about the code.

   `make release-notes` drafts the notes from the commits since the previous tag into
   `target/release-notes/v<version>.md`, rewritten for users in that format by an AI model when its command is
   installed, or as a plain list of the `feat`, `perf` and `fix` commits, titles only (`AI=0`). Edit the file, then
   `TAG=1 make release-notes` translates it and makes the local tag (`FORCE=1` replaces a local tag).

   The model is Claude Code (`claude`) with Sonnet by default; `CLAUDE_MODEL=opus make release-notes` uses another
   Claude model. `AI_CMD=<command> make release-notes` (or
   `scripts/release/notes.sh --ai <command>`) uses another one: any command that reads the prompt on its standard
   input and prints the answer, for example `AI_CMD="llm -m gpt-4o"` or `AI_CMD="ollama run llama3.1"`.

   **Translations.** The same AI model translates the English notes into every interface language of the app (the files of
   `app/src/i18n/locales/`), with the app's own words for its menus and settings, and each translation is checked: the
   same lines with the same emojis (`scripts/release/notes-i18n.mjs`). `TRANSLATE=1 make release-notes` translates
   without tagging, to read them first in `target/release-notes/v<version>/<code>.md`; a translation is made again
   only when the English changed. The tag holds the English, then a `--- <code>` section per language:

   ```text
   - ✨ Blur faces in one click
     Select a face and press B: it is hidden before you share the picture.

   --- fr
   - ✨ Floutez les visages en un clic
     Sélectionnez un visage et appuyez sur B : il est masqué avant que vous partagiez l'image.
   ```

   The release uploads them **apart from the update manifest**, as `notes/<version>.json` (`{ "version", "notes": {
   "en": …, "fr": … } }`); `latest.json` keeps the English `notes` only, which Tauri's updater and apps older than the
   translations read. The app shows the notes in its interface language, or the English when a translation is missing.

   Since the notes are a file of their own, they can be translated or fixed **after the release**, old versions
   included, without a new version:

   ```sh
   V=0.1.3 TRANSLATE=1 make release-notes   # the published English of 0.1.3, translated (edit them in target/release-notes/)
   make release-notes-upload V=0.1.3        # publishes notes/0.1.3.json; the app shows them within minutes
   ```

3. The **Release** workflow builds the three systems (about 30 to 60 minutes, macOS minutes cost 10x), uploads the
   files, and writes `latest.json` last. Running apps see the update within a day (or at once with Check for Updates).

To test the build without publishing: Actions, Release, "Run workflow", leave "publish" unticked. The installers are
attached to the run.

The download links (always the newest version). The site's download buttons use them, with `?src=hero` or
`?src=footer`:

- macOS (Apple silicon and Intel): <https://skitchcraft.com/download/macos>
- Windows: <https://skitchcraft.com/download/windows>
- Linux: <https://skitchcraft.com/linux>, a page that picks the package for the tester's processor and system, or
  `curl -fsSL https://skitchcraft.com/install.sh | sh`, which installs it. The direct links:
  <https://skitchcraft.com/download/linux> (AppImage), <https://skitchcraft.com/download/linux-deb>,
  <https://skitchcraft.com/download/linux-rpm> or <https://skitchcraft.com/download/linux-flatpak>
- Linux ARM64: <https://skitchcraft.com/download/linux-arm64> (AppImage),
  <https://skitchcraft.com/download/linux-arm64-deb>, <https://skitchcraft.com/download/linux-arm64-rpm> or
  <https://skitchcraft.com/download/linux-arm64-flatpak>

To know where downloads come from, add a tag to the link: `https://skitchcraft.com/download/macos?src=newsletter`
(letters, digits, `_` and `-`, at most 32). The admin page's Downloads tab counts the downloads per origin (Google,
ChatGPT, another site: read from the browser, no tag needed), source, platform, version and country (see [`site/README.md`](../site/README.md#admin-page)).

The beta is public: the home page links to these, and `/linux` is in the sitemap. Post them anywhere.

### Without GitHub Actions (macOS, Windows or Linux)

When the Actions minutes run out, a Mac can build and publish the macOS release itself:

```sh
make release-mac-setup                 # once: Apple ID, app-specific password, updater key password (keychain)
make version                           # the next version, committed (see "Making a release")
make release-mac                       # builds, signs, notarizes, shows the files, asks before uploading
make release-notes                     # draft the notes from the commits; TAG=1 make release-notes translates and tags them
make release-tag                       # once every upload is done: push the tag, GitHub release, version pull request
NOTES=notes.txt make release-mac       # release notes from a file instead of the local tag v<version>
PUBLISH=0 make release-mac             # build only (target/release-mac/<version>/)
make release-mac-upload                # upload that build later, without building or notarizing again
```

It needs the updater key (`~/.tauri/skitchcraft.key`, or `KEY=path`) and `npx wrangler login`. It signs with the
Developer ID Application certificate of your keychain (step 4) and notarizes with the login saved by
`make release-mac-setup`; without a certificate it signs ad hoc. The saved values are in Keychain Access, login
keychain, "SkitchCraft notarization" and "SkitchCraft updater key". The `APPLE_*` and
`TAURI_SIGNING_PRIVATE_KEY_PASSWORD` variables, when set, win over the keychain. Only macOS is built: the new `latest.json` keeps the previous Windows and Linux download links, but apps on
those systems get no update until a release for them is published (`make release-windows` can add Windows to the same
version). Push the `v<version>` tag only once every upload is done (for a GitHub release, for example): the Release
workflow then sees the version online and does nothing. Pushed earlier, it would build and publish every system.
`make release-tag` does it, and refuses while the version is not online; `make release-all` runs it last. It pushes the
tag only (never `main`), makes its GitHub release (title and English notes from the tag, then the skitchcraft.com
download links; no files attached), then opens a pull request `chore/release-<version>` when `main` does not have the version
commit yet, and merges it with a merge commit (the tag stays on `main`'s history) when it changes only the files of
`make version`. Any other change under the tag leaves the pull request open for a review; `MERGE=0` never merges.

`make release-mac-upload` uploads the last build of the current version, for example after answering no at the
question or after a failed upload. It stops, uploading nothing, when the version cannot be published or when the
release online changed since the build (build again then: `latest.json` would hold old links for the other systems).

A Windows PC does the same for Windows (a Mac can too, see below), from Git Bash (with the [Tauri prerequisites](https://v2.tauri.app/start/prerequisites/):
MSVC Build Tools and WebView2):

```sh
make version                           # the next version, committed (see "Making a release")
make release-windows                   # builds the NSIS installer, signs the update, shows the files, asks before uploading
NOTES=notes.txt make release-windows   # release notes from a file instead of the local tag v<version>
PUBLISH=0 make release-windows         # build only (target/release-windows/<version>/)
make release-windows-upload            # upload that build later, without building again
```

It needs the updater key (`~/.tauri/skitchcraft.key`, or `KEY=path`; its password is asked, or read from
`TAURI_SIGNING_PRIVATE_KEY_PASSWORD`) and `npx wrangler login`. Without the variables of step 5 the installer is not
code-signed, so testers see "Windows protected your PC". The same rules as for macOS apply: only Windows is built, the new
`latest.json` keeps the other systems' download links but gives them no update, a version is published only once per system (Windows can
join the macOS release of the same version, and the reverse), and the `v<version>` tag is pushed only once every
upload is done.

#### On a Mac (experimental)

`make release-windows` also runs on a Mac: it cross-builds the NSIS installer with cargo-xwin, which Tauri calls
experimental. Set the Mac up once:

```sh
make release-windows-setup             # once: NSIS, LLVM, LLD (Homebrew), the Rust target, cargo-xwin
PUBLISH=0 make release-windows         # build only: target/release-windows/<version>/
```

The first build downloads Microsoft's CRT and Windows SDK (cargo-xwin accepts Microsoft's license for them). The
updater key password comes from the keychain when `make release-mac-setup` saved it. The installer is never code-signed
(step 5). Install and start it on a real Windows PC or VM before publishing it.

#### Linux

`make release-linux` builds the AppImage, the `.deb`, the `.rpm` and the Flatpak, on Linux, or on a Mac in Docker (an
Ubuntu 22.04 image, as in the Release workflow). Set the computer up once:

```sh
make release-linux-setup               # once: on Linux the system libraries, flatpak-builder and the Flatpak runtime (sudo); on a Mac the Docker image
make bundle-linux                      # build only, no key needed: target/release-linux/<version>/linux/ (FLATPAK=0: no Flatpak)
make release-linux                     # builds, signs the AppImage update, shows the files, asks before uploading
PUBLISH=0 make release-linux           # build only, signed (target/release-linux/<version>/)
make release-linux-upload              # upload that build later, without building again
```

On a Mac it needs Docker (Docker Desktop or OrbStack). On Apple silicon the x86_64 build is emulated: it is slow, and
the result should be started on a real Linux PC or VM before publishing. The other rules are the ones of
`make release-windows`. The in-app updater updates the AppImage, the `.deb` and the `.rpm` (the last two ask for
the administrator password); the Flatpak has it turned off (its users install the new `.flatpak` file).

ARM64 (aarch64) Linux is a release of its own, built the same way with `ARCH=aarch64` or the `-arm64` targets:
`make release-linux-arm64-setup`, `make bundle-linux-arm64`, `make release-linux-arm64` and
`make release-linux-arm64-upload` (files in `target/release-linux-arm64/<version>/`). On Linux, `make release-linux`
builds for the computer's own processor. On an Apple silicon Mac the ARM64 build runs natively in Docker, so it is
fast; on an x86_64 PC it is emulated (`DOCKER=1`, with QEMU set up for Docker). It joins the release online like the
other systems. The Release workflow builds it on GitHub's ARM runner (`ubuntu-22.04-arm`).

#### All systems at once

On a Mac set up for all of them (`make release-mac-setup`, `make release-windows-setup`, `make release-linux-setup`
and `make release-linux-arm64-setup`), `make release-all` runs `make release-mac`, `make release-windows`,
`make release-linux` and `make release-linux-arm64`, one after the other. Each one builds, uploads without asking and
joins the release of the version online; the first that fails stops the rest. Run `make release-all` again to
continue: it skips the systems of this version already online. When an upload stopped just before `latest.json`, it
says how to finish it first. Before the first build, it checks that what the Windows and Linux builds need is there
(tools, updater key, Docker running and its image for each processor; not for a system already online) and lists all
that is missing, so that it stops before macOS is published.
`YES=0 make release-all` asks before each upload. The Mac App Store package is not part of it: `make release-mac-appstore` ([app-store.md](app-store.md)).

## What the app does for the beta

All of it is in `app/src/support/` and `app/src-tauri/src/support.rs`.

- **Send Feedback…** (Help menu, command palette, About window): kind (bug, idea, praise, other), message, optional
  e-mail, and optional diagnostics that the tester can read before sending. It posts to `/api/feedback`.
- **Continue in your browser** (in the feedback sheet): opens `skitchcraft.com/<language>/feedback`, the same form on
  the site, filled with the draft (kind, message, e-mail, the diagnostics box) and what the app knows (version, system,
  language, diagnostics). They travel in the link's fragment (`#feedback=…`, deflated JSON in base64url), which the
  browser never sends to a server. The oldest log lines are left out to keep the link short (2000 characters on
  Windows, 8000 elsewhere). The screenshot does not travel: the page asks for it again (file, paste or drop). The
  page posts to `/api/feedback` with `source: "web"`.
- **Screenshot in feedback**: "Take a screenshot…" (or "Use the open picture…") hides the sheet; the picture opens in
  SkitchCraft, the tester marks the problem with the usual tools and presses **Attach to feedback**. The message is
  kept meanwhile. The picture is sent as a JPEG of at most 2000 px, annotations included.
- **Crash report**: a panic is written to the log and to `last-crash.txt`. At the next start the app offers to send
  it (it opens the feedback window with the report attached). Native crashes (a segfault in a library) are not
  caught.
- **Failed update check or release notes**: the window shows the network error with its causes (DNS, certificate, refused
  connection, timeout), and the failure is kept in the log and as an error notification. **Report this error** (in the
  window, the popup and the notification center) opens a bug report that quotes it. A certificate refused
  as expired or not valid yet is shown as a wrong date on the computer, its usual cause.
- **Log file**: `skitchcraft.log` in the app's log folder (2 MB, one old file kept). **Show log file** and
  **Copy diagnostics** in the command palette. Interface errors are logged too. Diagnostics replace the home folder
  with `~`.
- **Updates**: a check 20 seconds after start, at most once a day (Settings, General, Updates turns it off), and
  **Check for Updates…** at any time. Installing restarts the app; unsaved work is asked about first, as for Quit.
- **Rating**: after real use, a request to star the repository on GitHub, or to rate the app in the Mac App Store
  build (see "Rating the app" below).

Nothing is sent without the tester's action, except the daily update check, which only downloads `latest.json`.

## Reading the feedback

```sh
make feedback-export     # site/feedback.csv (git-ignored): createdAt, kind, version, platform, locale, country,
                         # email, message, screenshot, diagnostics
```

Screenshots are saved in `site/feedback-screenshots/` (git-ignored); the `screenshot` column gives the file.

The Worker keeps at most 20 messages per hour per address (rate limit on a hash of the IP address, kept one hour).

Suggested routine: read the export twice a week, copy real bugs to GitHub issues (labels `beta`, `bug` or `idea`),
and answer the testers who left an e-mail. Answering fast is the best way to keep testers sending feedback.

## The e-mail list

The site's footer form (`/api/waitlist`) now only asks for **one e-mail when version 1.0 is out**; the page says the
address is used for nothing else. `make site-export` gives the list.

The people who joined during the private beta were promised a download link: send them the e-mail below once, then
mark them as sent in the admin page (Waitlist tab). After that, write to the list only for the 1.0 launch.

Public beta e-mail (adapt freely):

> **Subject: SkitchCraft is ready for you**
>
> Hi,
>
> Thank you for joining the SkitchCraft waitlist. The beta is now open to everyone, and it is ready for you:
>
> - macOS: https://skitchcraft.com/download/macos
> - Windows: https://skitchcraft.com/download/windows
> - Linux: https://skitchcraft.com/linux (or run `curl -fsSL https://skitchcraft.com/install.sh | sh`)
>
> It updates itself, so you will always have the newest build.
>
> **Please tell us everything**, big or small: in the app, choose **Help ▸ Send Feedback…** (or press ⌘K / Ctrl+K and
> type "feedback"). You can take a screenshot and mark the problem on it, right from that window. If something
> breaks, tick "Attach diagnostics": it helps a lot, and you can read it before sending.
>
> Windows may say "Windows protected your PC": click **More info**, then **Run anyway**. *(If the macOS build is not
> notarized yet: right-click the app, choose Open, then Open again.)*
>
> **Two short surveys** help us most:
>
> - After your first day: https://tally.so/r/yXYrzW?email=TESTER_EMAIL (about three minutes)
> - After one week: https://tally.so/r/5XxoVb?email=TESTER_EMAIL (about three minutes)
>
> The app also offers them in a small card, at the right time.
>
> This is a beta: keep a copy of anything important you annotate.
>
> Thank you for helping!

Replace `TESTER_EMAIL` with the tester's address, so the surveys can be matched with the tester (or remove
`?email=TESTER_EMAIL` to keep the answers anonymous).

## Surveys

Two Tally forms, described in [beta-surveys.md](beta-surveys.md):

- **Day 1** (<https://tally.so/r/yXYrzW>): first impressions, and how SkitchCraft compares with Skitch. The app offers it from day 1
  (below).
- **Week 1** (<https://tally.so/r/5XxoVb>): usage, frustrations and the "very disappointed" question (over 40 % "very
  disappointed" is a strong sign). The app offers it from day 7.

The app also offers them by itself (`app/src/support/surveys.ts`), in a small card in a corner of the window:
the Day 1 survey from one day after the first start (until day 7), the Week 1 survey from day 7 (until day 30). Each
is offered at most twice, at least two days apart; "Open the survey" or "Never show this again" ends it. Someone who
used a version without surveys gets only the Week 1 survey, a week after updating. **Help ▸ Take the Beta Survey…**
opens the survey that fits at any time.

Read the answers in Tally (workspace "My workspace").

## Rating the app

Once in a while the app asks someone who really uses it to rate it (`app/src/support/rating.ts` holds the rules,
`useRating.tsx` asks):

- **Mac App Store build**: StoreKit's own review prompt (`app/src-tauri/src/store_review.rs`, see
  [app-store.md](app-store.md)). Apple decides whether it shows; the app is not told.
- **Other desktop builds** (macOS dmg, Windows, Linux): a small card in a corner of the window, like a survey offer,
  that offers to star the repository on GitHub. **Star on GitHub** only opens the page in the browser (GitHub has no
  way to star without signing in); **Not now** closes the card; **Don't ask again** ends the asks.
- **Online demo**: nothing is asked.

The rules:

| Rule | Value | Constant |
| --- | --- | --- |
| Successful exports, copies or shares before the first ask | 5 | `MIN_SUCCESSES` |
| Days since the first use | 3 | `MIN_AGE_MS` |
| Asks in all | 3 | `MAX_ASKS` |
| Pause after an ask | 60 days | `PAUSE_MS` |

- A success is a picture written to a file (Save, Save As, Export), a PDF or a video saved, the picture copied, a
  share link made, or the picture sent to a system share service. Saving an editable `.skitchcraft` document does not
  count.
- The ask comes 2.5 seconds after such a success, and only at a calm moment: no capture, no recording, no edit in
  progress, no sheet, dialog or menu open, the window visible. Otherwise nothing is asked until the next success.
- Opening the page (from the card or from the Help menu) or "Don't ask again" ends the asks for good.
- Beta surveys come first: nothing is asked in a session where a survey was offered, in the two days after a survey
  offer, or while a survey is due. A survey offer also waits while the card is on screen.
- **Help ▸ Star on GitHub…** (**Help ▸ Rate SkitchCraft…** in the Mac App Store build) and the same command in the
  palette work at any time: they open the GitHub page, or the App Store review (app-store.md).

Nothing is counted on a server and nothing is sent: the count of successes (it stops at 5), the first use and the
asks live in the `rating` preference of the session store, on the computer.

## Before 1.0

- A license for the code (the README says open source, but there is no `LICENSE` file yet).
- A privacy note on the site saying what the app sends: feedback when asked, and the daily update check.
- Put back a link to the code in the About window once the repository is public.
