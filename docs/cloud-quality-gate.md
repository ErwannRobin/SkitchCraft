# Quality gate of the cloud launch (mission 10)

The checklist of issue #287, section 7, package 10. It says what was checked, how, and what is left. The agent part is
signed below. The owner part needs real systems, real money or production, so nobody can tick it from a build machine.

Words used: ✅ checked and fine, 📏 measured here and not yet in production, ⬜ left for the owner.

## 1. Agent part

### Accessibility (WCAG 2.2 AA)

- ✅ App: every scene of `app/e2e/a11y.mjs` passes, target size (24 px) included now. Focus return checked.
- ✅ Site: new check `app/e2e/site-a11y.mjs`. It runs the real Worker on made-up data and opens 41 pages four ways
  (light, dark, Arabic, a phone 320 px wide): share page and its viewer, error pages, sign-in, web library, account,
  mails settings, `/cloud`, `/cloud/pricing`, home and the other public pages. 164 of 164 pass, no exception listed. The
  first run found problems on 48 of them.
- ✅ Both run in CI (`.github/workflows/a11y.yml`) and with `make a11y`.
- Fixed: contrast (recording Stop button, chat bubble, expired pictures, demo labels), names of icon buttons, a button
  inside a list option of the web library, links with no name in the library without script, a page that scrolled sideways
  on a phone, commands that could not be scrolled with the keyboard.
- An automatic check finds a third to a half of the problems. Screen readers are in the owner part.

### Right to left and translations

- ✅ Arabic is drawn right to left on every cloud page and sheet (checked by the site check, and looked at on
  screenshots with German and Japanese). Latin titles now stay on the page's side.
- ✅ The same keys in the 19 files of the app and of the site; every placeholder is kept; no text left empty or in English.
- ✅ One word for one thing: the form of address in German, the words for signing in in Dutch, for account in Russian and
  for link in Bengali were mixed. The sign-in mail named “Shared links”, which the app no longer has: now Cloud library.
- ✅ Sizes, prices and dates follow the language. Fixed: the time on the sign-in page and in its mail was a raw date
  (`2026-12-22T00:45:58.293Z`) in every language; prices on the account page; sizes after a payment.
- The translations were made by an AI. No native speaker has read them.

### Budgets (issue #287, section 6)

Measured on a build machine with the Worker on test doubles. This proves the pages, not the network or Cloudflare.

| Budget | Goal | Measured |
| --- | --- | --- |
| Share page, largest paint, 4G (9 Mbit/s, 60 ms), 1 MB picture | < 1.5 s | 📏 1.16 s with the whole file; the smaller copies of production weigh less |
| Library drawn from its local copy (2,000 pictures) | < 0.5 s | 📏 0.21 s with the development build; 1.0 s with a processor slowed four times |
| API outside uploads, p95 | < 300 ms | 📏 under 4 ms of our own code; the database and the network are not in it |
| Link on the clipboard, picture up to 3 MB | p50 < 2 s, p95 < 6 s | ⬜ production only: read it in `/api/status` |

### Security review

Read: owner bar, typed code, deep links, signed thumbnails, account deletion, device sign-out, billing, daily job.

- ✅ Sound as built: the owner bar (own session only, never cached), the typed code (bound to the device, 5 tries),
  deep links (ids only, own list, limited in rate), signed thumbnails (1 to 2 days, gone with the picture), figures behind
  `STATUS_TOKEN`.
- ✅ Fixed, each with a test in `site/src/cloud-security.test.js`:
  - limits are counted in one statement with what they limit, so requests sent together cannot pass them;
  - a delete that crosses an upload of the same picture no longer leaves a link on a missing file, and no file stays for
    ever once its links are gone;
  - deleting an account can be interrupted and is finished by the daily job; a payment made after it is cancelled;
  - signing out a device also ends the browser sessions of the account, except the one that asks;
  - the sign-in confirmation refuses a form sent from another site;
  - a client that tries many unknown addresses gets `429` before the database is read.
- Accepted: the app can open the web library signed in (a link that works once, for five minutes). The limit on new
  devices per address is not atomic; uploads are limited anyway.

### Open checks of the plan

- ✅ `POST /exports/batch` takes its maximum from the configuration.
- ✅ The previous Worker passes on the new migrations (`npm run rollback-check`).

## 2. Owner part

- ⬜ Deploy the site (the security fixes are in the Worker) and read `/api/health`.
- ⬜ Platforms: share, sign in and open a `skitchcraft://` link on direct macOS, Mac App Store, Windows and Linux.
- ⬜ Screen readers: VoiceOver, NVDA or Narrator, Orca: share a picture, find it in the library, delete it.
- ⬜ Cloudflare Images on real pictures: large, transparent, very tall.
- ⬜ Mail delivery: SPF, DKIM and DMARC pass; a sign-in mail reaches Gmail, Outlook and iCloud.
- ⬜ Stripe: a real card, a refund, a cancellation; one subscription per customer (see `docs/release-checklist.md`).
- ⬜ Rate rules in the Cloudflare dashboard on `/s/*`, `/@*` and `/api/share/`.
- ⬜ Budgets in production, after a week of use.

## 3. Not built, to decide

- The hourly test in production (section 5.4 of the plan). `/api/health` and `/api/status` have a place for it, and say
  “unknown” until it exists.
- Help pages for errors: the service and the app carry `docs_url`, but no page exists and no error sends one. The feedback
  form is not prefilled with the error code from the cloud sheets.
- EU VAT (Stripe Tax or OSS) and the export of personal data (GDPR).

## Signatures

| Part | By | Date | Result |
| --- | --- | --- | --- |
| Agent part | Claude Code, for the owner | 22 Dec 2026 | Passed, with the notes above |
| Owner part | | | |
