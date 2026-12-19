# Cloud launch: decisions log (to review with the owner)

Every decision made during the work on #287, in order. "Owner" means decided by the owner. "Guess" means made
by the agents while the owner was away, to review at the end. Change a guess by editing this file and the code it
points to.

| # | Date | Decision | By | Where |
| --- | --- | --- | --- | --- |
| 1 | 19 Dec 2026 | Tags stay known by their name in URLs (percent-encoded, NFC, case-insensitive, trimmed, max length from config). | Owner | `docs/cloud-compatibility.md` §8 |
| 2 | 19 Dec 2026 | Glossary choices: "Tag" in German and Polish, "cloud" kept in Indonesian, and the picks where app and site used two words. | Owner | `docs/i18n/cloud-glossary.md` |
| 3 | 19 Dec 2026 | Pink accent everywhere (whole app, dark mode too); 8 px button corners everywhere; body 13 px app / 16 px web. | Owner | `docs/ui/cloud.md` §7 |
| 4 | 19 Dec 2026 | Mock-ups 0.4a (app sharing surfaces) approved with their 8 design choices. | Owner | `docs/mockups/cloud/` |
| 5 | 19 Dec 2026 | A third plan, **Studio**, at **€99 a year**, is kept. Stripe set-up comes later. | Owner | — |
| 6 | 19 Dec 2026 | Studio: **€9.99 a month**, **500 GB**, everything in Pro. It is in the service's plan list but hidden (not offered, no buy button) until its Stripe prices are configured. | Guess | mission 1.2 |
| 7 | 19 Dec 2026 | Release checklist lives in `docs/release-checklist.md` (new) with the "freeze contract fixtures" step. | Guess | mission 1.10 |
| 8 | 19 Dec 2026 | `notices[].level` is `info`, `warning` or `error`; unknown levels show as `info`. | Guess | mission 1.2 |
| 9 | 19 Dec 2026 | `POST /exports/batch` takes at most `limits.batch_max` ids (500); more gets `413 too_large` and the app splits the selection. | Guess | mission 1.3 |
| 10 | 19 Dec 2026 | Channel detection: `appstore` for the macOS build without `web-purchase`, `flatpak`, `appimage`, else `direct`. | Guess (1.1) | `app/src-tauri/src/publish.rs` |
| 11 | 19 Dec 2026 | Signing out marks the key revoked; the old key then gets `401 key_revoked` everywhere. The app deletes it on sign-out. | Guess (1.1) | `site/src/account.js` |
| 12 | 19 Dec 2026 | Cloud library: a Free user's header chip reads "Get Pro" (not "Pro", which reads as if they have it); a Pro user's chip reads "Pro". To apply in package 4a/7. | Guess | `docs/mockups/cloud/library.html` |
| 13 | 19 Dec 2026 | Library keys: Enter opens, F2 renames, Space shows/hides the preview pane, double click opens the editable copy (or the page). "All pictures" is a flat list; subfolders show only inside a folder. | Guess (0.4b) | `docs/mockups/cloud/library.html` |
| 14 | 19 Dec 2026 | Expiry shown three ways: badge, a note in the preview pane (Free only), a closable banner in "Expiring soon". | Guess (0.4b) | `docs/mockups/cloud/library.html` |
| 15 | 19 Dec 2026 | Sign-in link page shows device name, system, request time and account (no place, no IP); confirming takes a button press. | Guess (0.4c) | `docs/mockups/cloud/sign-in-web.html` |
| 16 | 19 Dec 2026 | Share page: "Copy link" is the only primary action; "Open in SkitchCraft" in the owner bar is secondary; the report form is its own page `/s/<id>/report`. | Guess (0.4c) | `docs/mockups/cloud/share-page.html` |
| 17 | 19 Dec 2026 | Error pages: a 410 never shows the title; 404/410 keep a smaller "Made with SkitchCraft" block; 429 counts down; 503 offers "Try again". | Guess (0.4c) | `docs/mockups/cloud/error-pages.html` |
| 18 | 19 Dec 2026 | Web library: 15–16 px text, 44 px rows; storage lists pictures and editable copies apart so a copy alone can be deleted; account page at `/library/account`. | Guess (0.4c) | `docs/mockups/cloud/web-library.html` |
| 19 | 19 Dec 2026 | Studio's third benefit: "Links kept for as long as you subscribe". The mock-ups show Studio on `/pricing` and `/cloud`; in production it shows only once its Stripe prices exist (decision 6). | Guess (0.4c) | `docs/mockups/cloud/pricing.html` |
| 20 | 19 Dec 2026 | Copy written by agents, to proofread: VAT line, Mac App Store FAQ answer, `/cloud` AI section. | Guess (0.4c) | `docs/mockups/cloud/cloud-product.html` |
| 21 | 19 Dec 2026 | Optional mails (opt-out, one-click unsubscribe): expiry reminders and storage reminders only. Sign-in, welcome, Pro, billing and grace mails are required. | Guess (0.4d) | `docs/mockups/cloud/mails.js` |
| 22 | 19 Dec 2026 | Sign-in mail: code never in subject or preheader; subject "Sign in to SkitchCraft on {device}"; button as second way. | Guess (0.4d) | `docs/mockups/cloud/mails.js` |
| 23 | 19 Dec 2026 | Expiry reminders batch all pictures expiring the same day into one mail; payment-failed mail names the retry date; grace end pauses new shares, deletes nothing. | Guess (0.4d) | `docs/mockups/cloud/mails.js` |
| 24 | 19 Dec 2026 | Mails: token pink `#d42a62`, dark mode supported, German uses "du" (current site mails use "Sie"), no postal address in the footer. | Guess (0.4d) | `docs/mockups/cloud/mails.js` |
