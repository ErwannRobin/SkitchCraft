# SkitchCraft Cloud: implementation progress

Stage 2 (accounts, library, Pro) is below, after stage 1.

## Stage 1

Checkpoint for resuming work. Spec: GitHub issue #243 (stage 1) plus the session brief (namespaces `/@…`).
Branch: `claude/wonderful-curie-d20feq`. Decision record: `docs/decisions.md` D20.

### Status

- Milestones 0–8 done (Worker, D1, R2, public pages, desktop UX, translations, security review and its fixes).
  Milestone 9 (final validation, pull request) remains.
- Latest tests: site `node --test src/*.test.js` 267 pass; app `vitest` cloud tests pass, `tsc` clean; Rust
  `cargo test -p sc-app` all pass (10 publish tests), `clippy -D warnings` clean; Windows and macOS keystores checked
  with `cargo clippy --target` in a scratch crate (not run on those systems).
- Local end-to-end check against `wrangler dev` (local D1 and R2) passed: publish a PNG with a tEXt chunk,
  `curl -fsSLO` the raw URL (named `slug.png`, `image/png`, nosniff, noindex), `/s/{id}/raw` gives the same bytes,
  tEXt removed, OG tags use the canonical URL, list works, DELETE gives 204, then all five URL forms give 410.
- Security review (one agent, read-only) findings fixed: storage only after every check (no orphan files); limits
  count attempts; Content-Length required; sidecar drops what the crop removed (app and server); allow-lists of
  PNG/JPEG/WebP blocks (JPEG scans walked, nothing after the first EOI); block_hash removes every copy; slug suffix 8
  characters; page views under the daily ceiling; IPv6 limited by /64; `SHARE_SALT` required; Markdown title escaped
  and nosniff; owner delete keeps a moderator's removal; Windows key read errors no longer replace the key; dev URL
  host checked exactly; key temp file created exclusively.
- Known limits of stage 1, closed on 22 Dec 2026 (`docs/cloud-quality-gate.md`): rate limits are atomic, a delete racing
  an upload of the same bytes keeps the file, and the Worker limits public 404s.

### Next

1. Final validation (site tests, `tsc`, full `vitest`, `cargo test`, `clippy`), then the pull request.
2. Manual (needs Cloudflare access): R2 buckets, deploy, D1 migrations, `SHARE_SALT` (production and previews),
   rate-limit rules on `/s/*`, `/@*` and `/api/share/`; terms, acceptable-use policy and privacy policy update (legal
   review, issue #243 open question 5).

### Files

| File | Role |
| --- | --- |
| `site/migrations/0001_share.sql` | D1 schema: owners, device_keys, namespace/slug aliases, publications, reports, blocked_hashes, events |
| `site/src/share.js` | API `/api/share/*` (create, list, delete, reports), limits, sidecar cleaning, end of a publication |
| `site/src/share-public.js` | `/s/…`, `/@…`: pages, raw files, redirects, 410, views, oEmbed, Markdown |
| `site/src/share-image.js` | type sniffing, structure and size checks, metadata stripping (PNG, JPEG, WebP) |
| `site/src/share-ids.js` | ids, namespaces, slugs, reserved names, key and address hashes |
| `site/src/share-jobs.js` | daily cron: expiry (with a guard), file deletion after grace, event purge |
| `site/src/share-admin.js` | `/admin/api/share/{stats,publications,publication,file,reports,log,action}`; the admin page's Cloud tab is `site/public/admin/cloud.js` |
| `site/public/share.{css,js}` | share page style, copy buttons, translation of its texts |
| `app/src-tauri/src/publish.rs` | render + encode lossless WebP + verify decoded file, device key store, HTTPS calls |
| `app/src/lib/cloud.ts` | service types, sidecar builder, consent, error messages |
| `app/src/session/SharedLinksSheet.tsx` | Shared links list |

### Contracts

- `POST /api/share/exports` (Bearer device key, multipart `image` + `meta` JSON `{title, app_version, sidecar}`)
  → 201 (200 when the same picture was already published) `{id, title, status, url, raw_url, permanent_url,
  permanent_raw_url, format, width, height, bytes, created_at, last_viewed_at, expires_at, views}`.
  Errors `{error}`: 400 bad_request/bad_sidecar, 401 unauthorized, 403 suspended/refused, 413 too_large/
  too_many_pixels, 415 unsupported_format/animated, 422 malformed, 429 rate_limited/busy, 503 unavailable.
- `GET /api/share/exports` → `{exports: [...]}`; `DELETE /api/share/exports/<id>` → 204 (404 when not the caller's).
- `POST /api/share/reports` (JSON or form) → 201 / thank-you page; `GET /api/share/oembed?url=` → oEmbed photo.
- Sidecar `schema_version: 1`: `{image: {width, height}, annotations: [{order, kind, x, y, width, height, color,
  fill, stroke_width, font_size, text, label, number, method, shape, rotation, opacity, points}]}`.
- Tauri commands: `cloud_publish(docId, annotations, crop, pad, title, sidecar)`, `cloud_list()`, `cloud_delete(id)`.
  Errors: `offline`, `rejected` (message = server reason), `too_large`, `redaction_failed`, `not_found`, `unavailable`.

### Decisions (short; full list in D20)

1. Content-addressed masters `m/<sha256>`; recipe `none` → rendition is the master object; later `r/<sha256>/<recipe>`.
2. Upload = lossless WebP (PNG past 16383 px), decoded and compared with the verified pixels before upload.
3. Ids: public 10 chars (57 symbols, ~58 bits); namespace `u-` + 12 (31 symbols); slug = title words + 4 random.
4. Every public request reads D1 status first → 410 everywhere at once; raw `max-age=300`, page `max-age=60`.
5. View = served GET (200/304) of page or raw; expiry +365 days; job guard (>10% and >50 due at once → stop).
6. Rate limits counted in D1 `events` (salted IP hash, 30 days). Limits overridable with `SHARE_LIMITS`.
7. `noindex` header + meta on pages and raw files; robots.txt does not block them.
8. reqwest with `rustls-no-provider`, like the updater. The provider is aws-lc-rs, with the post-quantum key exchange
   X25519MLKEM768 offered first, installed once at the start of `run()` (`tls.rs`, issue #266); it was ring before.
9. Linux key: private `0600` file in the app data folder (no Secret Service dependency).
10. D1 databases are created by hand and their `database_id` is in `wrangler.jsonc`: `wrangler preview` refuses a D1
    binding without one.

## Stage 2: accounts, the library and Pro

Spec: GitHub issue #243 (stage 2). Branch: `claude/beautiful-allen-sbm30y`. Decision record: `docs/decisions.md` D21.
Choices made with the owner: Stripe for payment, Cloudflare Email Service for mail, Mac App Store build with sign-in
only (no purchase), stage 1 pictures keep no strip.

### Status

- Built: e-mail link sign-in (confirm by POST, app polls), device claim and merge, sign-out; library in the app (grid,
  search, sort, copy, delete, storage against quota, plan); Free and Pro limits, 14-day grace after a downgrade; strip
  recipe with Cloudflare Images (fail-open, daily reconcile, stage 1 exempt); Stripe Checkout, portal and webhooks;
  admin "Give Pro" / "Back to Free"; prompts to move to Pro after a Free publish and when storage is full; app and site
  translations (19 languages, machine-written by the agent, not yet reviewed by native speakers).
- Tests: site `node --test src/*.test.js` 322 pass (14 in `account.test.js`); app `tsc` clean, `vitest` 815 pass; Rust
  `cargo test -p sc-app` pass, `clippy -D warnings` clean with default features and with `--no-default-features`.
- Not checked on a real account: Cloudflare Images output (strip height, text size and place, very large pictures),
  Email Service sending, Stripe in test mode. The fakes in `site/src/share.fakes.js` follow the documented APIs.
- Not built: usernames, purchase inside the Mac App Store (StoreKit), video (stage 4), list paging past 500 pictures.

### Next

1. Manual (needs Cloudflare and Stripe access): migration `0002_accounts.sql`, Email Service sending domain, Images on
   the account, Stripe product, prices, webhook and portal, secrets (site/README.md step 6).
2. Try the whole path once in Stripe test mode and look at a few stripped pictures; adjust `stripHeight` and the text
   placement in `share-plans.js` if needed.
3. Legal: terms for the paid plan, refund and VAT wording.

### Files

| File | Role |
| --- | --- |
| `site/migrations/0002_accounts.sql` | accounts, sign_ins, subscriptions, stripe_events; plan and grace columns; `watermark_exempt` |
| `site/src/account.js` | `/api/account*` (state, sign-in, poll, sign-out) and the `/account/*` pages |
| `site/src/billing.js` | Stripe Checkout, portal, webhook signature and subscription sync |
| `site/src/share-plans.js` | plan limits, storage, the `strip-1` recipe, renditions, `setPlan` |
| `app/src-tauri/src/cloud_account.rs` | Tauri commands for the account; `web-purchase` feature |
| `app/src/session/SharedLinksSheet.tsx` | the library: account box, plan, storage, grid |

### Contracts

- `GET /api/account` → `{signed_in, email, plan, state, storage: {used, count, limit, free_limit, grace_until, over},
  watermark, subscription: {status, interval, period_end, cancel_at_period_end} | null, purchases, prices, devices}`.
- `POST /api/account/sign-in` `{email, device, locale}` → 202 `{request, code, expires_at}`; errors 400 invalid_email,
  403 suspended, 409 already_signed_in, 429 rate_limited, 503 unavailable/mail_failed.
- `GET /api/account/sign-in/<id>` → `{status: pending | done | expired | cancelled, account?}`; `DELETE` cancels.
- `POST /api/account/sign-out` → 204 (409 not_signed_in). `POST /api/account/checkout` `{interval}` and
  `/api/account/portal` → `{url}` (403 sign_in_required, 409 already_pro, 404 no_subscription).
- `POST /api/share/exports` may now answer 403 `quota_exceeded`; a publication has `watermarked`.
- Tauri: `cloud_account()`, `cloud_sign_in(email, locale)`, `cloud_sign_in_status(request)`,
  `cloud_sign_in_cancel(request)`, `cloud_sign_out()`, `cloud_billing_page(interval?)`.

## Full sync and the web library

Decision record: `docs/decisions.md` D22. Choices made with the owner: redactions burned into the editable file, only
the owner downloads it, web sign-in from the app and by e-mail, full sync on every plan.

### Status

- Built: share mode setting and per-share choice; editable file built with redactions burned in and verified, sent
  with the picture, stored, counted in storage, updated when the same picture is shared again, erased with its link;
  owner-only download (API and web); app preview of recent links with "Edit"; web library `/library` with details,
  search, sort, rename, delete, downloads, account box and Pro actions; sign-in from the app (one-time link) and by
  e-mail; cleanup of sign-in links and sessions; cloud and privacy pages; translations of app and site (19 languages,
  machine-written by the agent, not yet reviewed by native speakers).
- Not built: replacing the file behind an existing link after the drawing changes (a changed picture still makes a new
  link); a deep link from the web page into the app (the editable file is downloaded and opened with the app).
- Not checked on a real account: the library pages in a browser on the real domain, the sign-in mail.

### Next

1. Deploy: the site workflow applies migration `0003_library.sql` before the new Worker goes out.
2. Look at `/library` in a browser (desktop and phone width) and on a long list.

### Files

| File | Role |
| --- | --- |
| `site/migrations/0003_library.sql` | `document_*` columns of publications; `web_sessions`, `web_links` |
| `site/src/library.js` | `/library*` pages, web sessions, `POST /api/account/web-link` |
| `site/src/share.js` | `document` part of an upload, `GET /api/share/exports/<id>/document` |
| `app/src-tauri/src/commands.rs` | `cloud_document_bytes`: the editable file with redactions burned in |
| `app/src-tauri/src/publish.rs` | upload with the document; `cloud_open_document` |
| `app/src/session/SharedLinksSheet.tsx` | the preview of recent links |
| `app/src/platform/SettingsSheet.tsx` | the default share mode |

### Contracts

- `POST /api/share/exports`: optional multipart part `document` (a `.skitchcraft` file, at most 100 MB; 400
  `bad_document`, 413 `too_large`). A publication now has `editable`, `document_bytes`, `document_updated_at`.
- `GET /api/share/exports/<id>/document` (device key, owner only) → the file as an attachment.
- `POST /api/account/web-link` (device key) → 201 `{url, expires_at}`; 404 for an unknown device, 429 over 30 an hour.
- Tauri: `cloud_publish(…, document)`, `cloud_open_document(id, title)`, `cloud_web_link()`.
