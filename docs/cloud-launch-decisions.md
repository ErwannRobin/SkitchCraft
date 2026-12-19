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
