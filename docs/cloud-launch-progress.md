# Cloud launch: progress

Tracks the work of issue #287 (plan). One mission per sub-agent session; each mission ends with a commit.

Status: ⬜ not started · 🟡 in progress · ✅ done · ⏸ waits for the owner

## Package 0: decisions and mock-ups

| Mission | Status | Notes |
| --- | --- | --- |
| 0.1 `docs/cloud-compatibility.md` (rules S1–S8, C1–C6, permanent surfaces) | ✅ | Rules, fallback table from today's code, checklist; two open points proposed (section 8) |
| 0.2 Glossary of 3.1 for the 20 languages | ✅ | `docs/i18n/cloud-glossary.md`: 25 concepts × 20 languages, existing words kept, conflicts listed per language |
| 0.3 `docs/ui/cloud.md` (design tokens and components) | ✅ | `--sc-*` tokens with AA ratios, mapping to app and share.css, 11 components + explorer pieces, states rule |
| 0.4 HTML mock-ups of every surface | ✅ All four parts done: 0.4a approved by the owner; 0.4b (cloud library explorer), 0.4c (web pages) and 0.4d (mails) wait for owner review ⏸ | 0.4a in `docs/mockups/cloud/`: `index.html` (gallery, toolbar for theme, direction, language sample en/de/ar/ja, reduced motion), `first-share.html`, `result-popover.html`, `shared-chip.html`, `sign-in.html`, `account-panel.html`, `plan-sheet.html`; shared `tokens.css` (mock-up copy of the `--sc-*` tokens), `mockup.css`, `mockup.js` (fake service `config`: every figure through Intl), `strings.js` (language samples). 0.4b: `library.html` + `library.js` (the explorer: sidebar with folder tree and tags, List / Details / Preview, path bar, search, Arrange by, preview pane, selection, keyboard, drag and drop, rename, delete with 5 s Undo, bulk bar; states selector: Free, Pro, loading, empty, offline, error, partial, storage 80 %, storage full, 1,000 pictures; delete-folder dialog and context menus); `mockup.js` exposes `window.mock` for JS-rendered pages. 0.4c: web pages in a browser frame with a Width toggle (desktop 1280 / phone 375) and a State selector: `share-page.html` (picture first, full-screen viewer, Copy link / Download, "More ways to use it", "Made with SkitchCraft", owner bar, report form, Free / Pro / no-JS), `error-pages.html` (410 ×3, 404, 429, 503), `web-library.html` (same explorer via `library.js` web flag: Open in SkitchCraft + fallback, phone drawer and full-page preview; storage breakdown, plan, devices), `sign-in-web.html` (device name and request time, Back to SkitchCraft), `pricing.html` (`/pricing` with Studio, `/account/done`), `cloud-product.html` (`/cloud` and the home Cloud section); shared `web.css`, `web.js`, `library.css`; de/ar/ja samples added to `strings.js`. 0.4d: `mails.html` (every mail of §3.9 in a fake mail client, desktop 680 and phone 375, light/dark, en/de/ar/ja, plain text below; summary of required vs optional) and `mails.js` (one pure function per mail returning subject, preheader, mail-safe HTML and text, for package 8); figures from `config.mail` in `mockup.js` |

## Package 1: contract freeze (service and app service layer)

| Mission | Status | Notes |
| --- | --- | --- |
| 1.1 Client identity (A) and richer errors (C, D, E) | ✅ | Full User-Agent + `Accept-Language`; one `apiError` with `message`/`action`/`retry_after`; `MIN_APP_VERSION` → 426; `401 key_revoked`; app keeps message, action, Retry-After and offers Update / Reconnect |
| 1.2 Config endpoint (B) and account answer (I) | ✅ | `GET /api/share/config` (`site/src/cloud-config.js`: limits, ordered plans Free/Pro/Studio with `available`, features, urls, `NOTICES`); account gains `plan_label`, `plan_rank`, `can_upgrade_to`, `retention_days`, `strip_pending`, `notices`, `subscription.plan`; checkout takes `plan` (`409 plan_unavailable`); Studio hidden until `STRIPE_PRICE_STUDIO_*`. App: `cloud_config` command, last good copy + defaults, capabilities instead of `plan === 'pro'`, no figure in strings (C3), plan offers from the config, notices banner in Shared links |
| 1.3 Publications fields (F), paging (G), PATCH and batch (H) | ✅ | Publications gain `kind`, `thumb_url` (signed `/api/share/thumb/<id>`, not a view), `page_views`/`raw_hits`, `updated_at`, `version`, `document_version`, `folder_id`/`tags` (reserved); `GET /exports` pages (`limit`, `cursor`, `q`, `sort`, `folder`, `tag` → `{exports, next_cursor, total}`; no parameter = newest 500); `PATCH /exports/<id>` (title; slug follows, former one redirects); `POST /exports/batch` (per-id results, `413` above `batch_max`); owner's library session not counted; migration `0004_publication_facts.sql`. App: tolerant `Publication` (only `id` required, odd entries skipped), cursor-following list, `cloud_rename`, `thumbnailOf` (generic card for unknown kinds). Rename button and small thumbnail recipe left to later packages |
| 1.4 Folders and tags (R), migration 0005 | ✅ | `site/src/share-folders.js`: `GET/POST /folders`, `PATCH/DELETE /folders/<id>` (cycle, depth ≤ `folder_depth`, ≤ `folders_max`; delete moves content to the parent, `?with_pictures=1` deletes the subtree and its pictures), `GET /tags`, `PATCH/DELETE /tags/<name>` (rename, recolour, merge); PATCH/batch take `folder_id` and `tags`; `folder`/`tag` filters and tag search; sign-in merge moves folders and tags; bulk work bounded (`json_each`, D1 `batch()`, R2 multi-key delete); migration `0005_folders_tags.sql`. App: `cloud_library.rs` commands and tolerant readers in `cloud.ts`. UI is package 4b |
| 1.5 Sign-in typed code (J), delete account (K) | ✅ | Secret 6-digit code in the mail only, stored as HMAC-SHA-256 (keyed with `SHARE_SALT`), constant-time check on `POST /api/account/sign-in/<id>/code` (device key that asked, 10 min, 5 tries cancel, caps per device and per address); `poll_after`/`resend_after`; comparison code removed from the answer and the link page (device, time, account, "No, this was not me"); new sign-in mail (code first, button second). `DELETE /api/account` and `/library/delete-account` (two asks, no JS): Stripe cancelled first, then one D1 batch and bulk R2; keys stay revoked (`key_revoked`); migration `0006`. App: `cloud_sign_in_code`, `cloud_delete_account`, code field and delete flow in Shared links (minimal UI; polished in 4c/7); polling stops on unknown status. Security note in `docs/cloud-compatibility.md` |
| 1.6 Upload shape (N): separate streamed editable copy | ⬜ | |
| 1.7 Sidecar versions (O), Stripe pin (M) | ⬜ | |
| 1.8 Health and status routes (S) | ✅ | `site/src/health.js`: `GET` and `HEAD /api/health` (live database and storage checks, `observed` mail / images / payment / daily job / canary from `service_marks`; `503` only when down; rate limited by `HEALTH_LIMIT`); `GET /api/status` (1 h, 24 h, 30 d: publishing success and p50/p95, page/raw/API p95 and error rate, sign-in mail success, canary availability; cached a minute; counts and volumes behind `STATUS_TOKEN`). Measuring: Workers Analytics Engine (`METRICS`) written by the Worker on every cloud request, read by a new five-minute cron into `status_snapshot` (migration `0007`). Marks hooked into the sign-in mails, the strip, the Stripe webhook and the daily job. Admin Cloud tab: "Service health" table and indicators. `urls.status` was already in 1.2. Canary itself left to 5.4 (only calls `observe`). Owner to set `CF_ACCOUNT_ID`, `CF_ANALYTICS_TOKEN`, `STATUS_TOKEN` (site/README.md step 8) |
| 1.9 App service layer: tolerant reading, fallbacks, deep link scheme (P) | ⬜ | |
| 1.10 OpenAPI (L), contract fixtures and future-answer tests (5.4) | ⬜ | |

## Packages 2 to 11

Not started. Each will be split into missions when package 1 is done.

## Open points found during review

- ✅ Decided (19 Dec 2026): tags stay known by their name in URLs. Rules in `docs/cloud-compatibility.md` §8.
- ✅ `POST /exports/batch` takes at most `limits.batch_max` ids (built in 1.3).
- EU VAT (Stripe Tax / OSS) not covered by the plan.
- GDPR data export not covered by the plan.
- ✅ Glossary choices confirmed by the owner (19 Dec 2026).
- ✅ Mock-ups 0.4a approved by the owner (19 Dec 2026). All decisions: `docs/cloud-launch-decisions.md`.
- To confirm (from 0.3): pink accent in both themes on cloud surfaces; 8 px button corners on the web (replaces pills); body text 13 px in the app, 16 px on the web.
