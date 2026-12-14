# SkitchCraft Cloud, stage 1: implementation progress

Checkpoint for resuming work. Spec: GitHub issue #243 (stage 1) plus the session brief (namespaces `/@…`).
Branch: `claude/wonderful-curie-d20feq`. Decision record: `docs/decisions.md` D20.

## Status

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
- Known limits, not fixed: rate-limit checks are not atomic (Cloudflare rules bound bursts); a delete racing an
  upload of the same bytes can drop the shared file (rare; the new publication then serves 404); public 404s are not
  rate limited by the Worker (Cloudflare rule).

## Next

1. Final validation (site tests, `tsc`, full `vitest`, `cargo test`, `clippy`), then the pull request.
2. Manual (needs Cloudflare access): R2 buckets, deploy, D1 migrations, `SHARE_SALT` (production and previews),
   rate-limit rules on `/s/*`, `/@*` and `/api/share/`; terms, acceptable-use policy and privacy policy update (legal
   review, issue #243 open question 5).

## Files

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

## Contracts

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

## Decisions (short; full list in D20)

1. Content-addressed masters `m/<sha256>`; recipe `none` → rendition is the master object; later `r/<sha256>/<recipe>`.
2. Upload = lossless WebP (PNG past 16383 px), decoded and compared with the verified pixels before upload.
3. Ids: public 10 chars (57 symbols, ~58 bits); namespace `u-` + 12 (31 symbols); slug = title words + 4 random.
4. Every public request reads D1 status first → 410 everywhere at once; raw `max-age=300`, page `max-age=60`.
5. View = served GET (200/304) of page or raw; expiry +365 days; job guard (>10% and >50 due at once → stop).
6. Rate limits counted in D1 `events` (salted IP hash, 30 days). Limits overridable with `SHARE_LIMITS`.
7. `noindex` header + meta on pages and raw files; robots.txt does not block them.
8. reqwest with `rustls-no-provider` + ring, like the updater: no new crate in the lock.
9. Linux key: private `0600` file in the app data folder (no Secret Service dependency).
10. D1 databases are created by hand and their `database_id` is in `wrangler.jsonc`: `wrangler preview` refuses a D1
    binding without one.
