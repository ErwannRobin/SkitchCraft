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
| 25 | 19 Dec 2026 | Config `plans[].prices` are display strings `{month, year}` in the buyer's currency (as the account's `prices`), null for Free; Studio's come from `STUDIO_PRICES` (default €9.99 / €99). | Guess (1.2) | mission 1.2 |
| 26 | 19 Dec 2026 | Config limits not built yet are guesses: `folders_max` 1000, `tags_per_picture` 20, `tag_name_length` 40 (with `batch_max` 500, `folder_depth` 5). `uploads_per_hour` and `uploads_per_day` added so the app can show them. | Guess (1.2) | mission 1.2 |
| 27 | 19 Dec 2026 | Config `urls`: `pricing` points to `/cloud` until `/pricing` exists; `terms` is null (no page yet); `help` is `/feedback`; `download` is `/#download`; `status` comes from the variable `STATUS_URL`. | Guess (1.2) | mission 1.2 |
| 28 | 19 Dec 2026 | Notices come from the Worker variable `NOTICES` (JSON; text per language; optional `plans` filter, such notices only in the account answer). The account adds a `payment_failed` warning when the subscription is `past_due`. The app lets the person close a notice (remembered by id). | Guess (1.2) | mission 1.2 |
| 29 | 19 Dec 2026 | Checkout: an unknown plan, Free or a plan not on sale gets `409 plan_unavailable`; an account already on a paid plan gets `409 already_pro` and changes plan in the Stripe customer portal (no second subscription). | Guess (1.2) | mission 1.2 |
| 30 | 19 Dec 2026 | Studio is stored as plan `studio` (no strip, no expiry, 500 GB); a Studio price sets it from the webhook. After leaving a paid plan, the grace storage is Pro's. | Guess (1.2) | mission 1.2 |
| 31 | 19 Dec 2026 | The configuration is never gated by `min_app_version` and needs no database. | Guess (1.2) | mission 1.2 |
| 32 | 19 Dec 2026 | App: the plan's label is shown alone (bold) where it said "Pro plan" / "Free plan"; sizes from the service are shown in binary units (25 × 1024² bytes reads "25 MB"); with no configuration ever received, texts have no figure and the storage line shows only what is used. | Guess (1.2) | mission 1.2 |
| 33 | 19 Dec 2026 | App: the local size checks of the Rust side (`MAX_BYTES`, `MAX_PIXELS`, `MAX_DOCUMENT_BYTES` in `publish.rs`) stay as built-in values (logic only, not shown); mission 1.6 can take them from the configuration. | Guess (1.2) | mission 1.2 |
| 34 | 19 Dec 2026 | List paging: no parameter gives the newest 500 (as before); `limits.page_max` (500) added to the config caps `limit`; a bad `sort`, `limit` or `cursor` answers `400 bad_request`. | Guess (1.3) | `site/src/share.js` (`listPublications`) |
| 35 | 19 Dec 2026 | Sorts: `newest`, `oldest`, `title` (without case), `views` (page + file), `size` (served file + editable copy), `expiry` (soonest first; a paid plan's pictures by id). `q` searches title, slug and exact id. | Guess (1.3) | `site/src/share.js` |
| 36 | 19 Dec 2026 | Until mission 1.4: `folder=root`/`none` lists everything, any other folder or tag lists nothing; `folder_id`/`tags` in PATCH or batch answer `501 unsupported_field`. | Guess (1.3) | `site/src/share.js` |
| 37 | 19 Dec 2026 | `thumb_url`: HMAC-signed `/api/share/thumb/<id>?e=&s=`, valid until the end of the next UTC day, serves the public rendition (a small thumbnail recipe is left to package 2), private cache of a day, live pictures only. | Guess (1.3) | `site/src/share.js` (`thumbUrl`, `handleThumb`) |
| 38 | 19 Dec 2026 | Owner views not counted: only a browser signed in to the owner's web library is recognised (by its cookie, checked after the answer). The app's own "Open" in the browser still counts when that browser is not signed in. | Guess (1.3) | `site/src/share-public.js` (`countView`) |
| 39 | 19 Dec 2026 | A new title moves the slug only when its words change; the former slug redirects (301). The web library's Rename does the same now (it used to keep the slug). | Guess (1.3) | `site/src/share.js` (`setTitle`), `site/src/library.js` |
| 40 | 19 Dec 2026 | Batch: answers in the order of `ids`; another device's or a malformed id is `not_found`; deleting an already deleted or removed picture is `ok`; renaming one is `not_found`. | Guess (1.3) | `site/src/share.js` (`handleBatch`) |
| 41 | 19 Dec 2026 | `document_version`: the app sends it in the upload's `meta`; editable copies sent before are version 1. `updated_at` is the latest of published, title changed and new editable copy. | Guess (1.3) | `site/src/share.js`, `app/src-tauri/src/publish.rs` |
| 42 | 19 Dec 2026 | App: `cloud_list` follows the cursor to the end (at most 100 pages), since the current sheet sorts and counts the whole list; rename is in the service layer (`cloud_rename`, `cloudRename`) without a button yet (the library, package 4a/7). An unknown `kind` gets a blank card, even with a `thumb_url`. | Guess (1.3) | `app/src-tauri/src/publish.rs`, `app/src/lib/cloud.ts` |
