# SkitchCraft Cloud: compatibility rules

The permanent rules of the contract between released apps and the service (skitchcraft.com). They come from issue
#287, section 5. Every pull request that touches `/api/share/*`, `/api/account/*`, a public address, the sidecar or
the deep link scheme is checked against this page.

## 1. Why this page exists

The released app (v0.2.0) holds no cloud code. So today no installed app talks to the service.

The first release with cloud code (planned: **0.3.0**) changes that for good. From that day, every field, error code,
address and file format that this version uses must keep working for as long as that version is in use.

- **Before 0.3.0: the contract is free.** Rename, remove, reshape: nothing depends on it yet.
- **After 0.3.0: only compatible changes.** A released app cannot be fixed. The service must keep it working.

This is why the contract work (#287, package 1) comes before any interface work.

## 2. Permanent surfaces

| Surface | Who depends on it | Rule |
| --- | --- | --- |
| `/api/share/*`, `/api/account/*` (`site/src/share.js`, `site/src/account.js`, `site/src/billing.js`) | every released app | additive changes only |
| Public addresses: `/s/<id>`, `/@<namespace>/<slug>`, `<page>.<ext>`, `<page>/raw`, `/api/share/oembed` | links already shared | forever |
| Site addresses written in the app: `/cloud` (`CLOUD_URL`) and `/` (`DOWNLOAD_URL`, where a build without its own updater gets a newer version when a `426` names no address), in `app/src/lib/cloud.ts` | every released app | forever. Addresses returned by the API stay free |
| Sidecar `schema_version: 1` (`buildSidecar`, `SIDECAR_SCHEMA_VERSION`) | stored files | readable forever |
| `.skitchcraft` `version` | devices with different app versions | the gate exists; raise it only when an older app would misread the file |
| Device key place: Keychain `com.skitchcraft.cloud` / `device-key` (macOS), credential `SkitchCraft Cloud device key` (Windows), file `cloud-device-key` in the app data folder (Linux) | the identity of an install | never moves without a migration |
| Local preferences `sc-cloud-consent`, `sc-cloud-full-consent`, `sc-cloud-share-mode` (`picture`, `full`), `sc-cloud-config` (the last good configuration, as the service sent it), `sc-cloud-notices-closed` (ids of closed notices) | upgrades and downgrades | keys and values stay |
| Deep link scheme `skitchcraft://`, once added | released apps and web pages | forever (section 6) |
| Stripe price ids, webhook shapes, customer metadata | billing | pinned Stripe API version |
| D1 schema (`site/migrations/`) against Worker versions | rollback | each migration works with the previous Worker |

## 3. Rules for the service

**S1 Additive only.** No field removed, renamed or retyped. No stricter check on a request that was accepted. No new
meaning for an existing error or status code.
- Good: add `thumb_url` to each publication of `GET /api/share/exports`.
- Bad: rename `raw_url` to `file_url`, or make `title` required in `POST /api/share/exports`.

**S2 A new value of an enumeration is a breaking change**, unless the first client accepts unknown values. So each
enumeration has a documented fallback (section 4).
- Good: a new publication `status` `"archived"`, because the app hides any status that is not `active`.
- Bad: a new sign-in `status` `"confirmed"` sent to 0.3.0, if that app keeps polling forever on it.

**S3 Defaults are forever.** A request from the oldest supported app, with none of the newer fields, gets the
behaviour of its release.
- Good: `GET /api/share/exports` with no `limit`, `folder` or `tag` answers the first page of everything, newest
  first. Folders never hide a picture from an app that does not know them.
- Bad: `POST /api/account/checkout` without `plan` starts a checkout for a new "Team" plan. Without `plan` it means
  Pro, forever.

**S4 The service ships first.** An app never needs a service newer than production on its release day. Features are
found through capabilities (`features` in the config, fields in the account), not by comparing versions.
- Good: the app shows folders only when `features.folders` is true.
- Bad: the app calls `/api/share/folders` because its own version is 0.4.0.

**S5 A change that cannot be additive** gets a new endpoint next to the old one. The old one stays until no supported
app uses it.
- Good: a picture-replacing upload needs a new shape, so it gets `PUT /api/share/exports/<id>/file`; `POST
  /api/share/exports` stays as it is.
- Bad: change the answer of `POST /api/share/exports` from one publication to a list.

**S6 A support window.** See section 5.

**S7 A new public address form is reviewed as permanent.** Once one link with it is shared, it never goes away.
- Good: a folder address designed, reviewed and written in this page before it ships.
- Bad: a quick `/f/<id>` added for a test and dropped a month later.

**S8 Database changes go expand, migrate, contract**, and never break the previous Worker.
- Good: migration `0004` adds `publications.folder_id` (nullable). A later migration drops an old column only once
  no Worker reads it.
- Bad: rename `publications.page_views` in one migration: a Worker rollback then fails on every list.

## 4. Rules for the app

**C1 Tolerant reading.** Unknown fields are ignored. Every field that is not an identity has a default. Unknown
enumeration values use the fallback of the table below.
- Good: `accountFromWire` reads every field with a default (`num`, `str`).
- Bad: `struct Publication` in `publish.rs` requires `url`, `format`, `width`, `height`, `bytes`, `created_at`: one
  publication without `width` makes the whole list fail.

**C2 No address is built by the app** beyond the API paths. It uses the addresses the service returns.
- Good: the app copies `url` and `permanent_url` from the answer.
- Bad: the app builds `https://skitchcraft.com/s/${id}` or a `skitchcraft://` link itself.

**C3 No service fact in an app string.** Figures come from the service; the fallback text has no figure.
- Good: "This picture is too large to share." followed by the limit read from `limits.max_bytes`.
- Bad: today's "25 MB and 100 megapixels at most" and "100 MB at most" in `cloudErrorMessage`.

**C4 An unknown error** shows the service's `message` when there is one, and respects `Retry-After`.
- Good: a new `error` `"region_blocked"` with a `message` in the user's language is shown as is.
- Bad: today `service_error` keeps only `error` and drops the body and `Retry-After`.

**C5 The app handles `upgrade_required` and `notices`.**
- Good: a `426` shows "Update SkitchCraft to keep sharing" with the right action for the build.
- Bad: today a `426` falls into `unavailable`: "Sharing failed. Try again later."

**C6 A missing endpoint or field hides the feature.** It never crashes. Causes: an older service, a preview, a rollback.
- Good: `/api/share/folders` answers 404, so the sidebar shows no folders.
- Bad: an error dialog on every start because `config` is missing.

### Fallbacks for enumerations (S2, C1)

Known values are read from the code of `main` today. The fallback is what the first released client must do with any
other value. Package 1 (mission 1.9) builds these in `app/src/lib/cloud.ts` and `publish.rs`.

| Enumeration | Where | Known values today | Fallback for an unknown value |
| --- | --- | --- | --- |
| publication `status` | `describe()` in `share.js` | `active`, `expired`, `deleted`, `removed` | not live: hidden from the preview (`libraryPreview` keeps only `active`), no copy or open action |
| `plan` | `accountState()` in `account.js` | `free`, `pro`, `studio` | show `plan_label` from the service (else the id); read capabilities (`watermark`, `storage.limit`, `retention_days`, `plan_rank`, `can_upgrade_to`), never `plan === "pro"`. Done in 1.2 (`accountFromWire`) |
| `plans[].id` (config) | `planCatalog()` in `cloud-config.js` | `free`, `pro`, `studio` | drawn like any other, in the list's order, from its `label`, `rank` and capabilities; offered only when `available` |
| `format` | `FORMATS` in `share-image.js` | `png`, `jpeg`, `webp` | show the file through its `url` only; never guess an extension |
| `kind` (new, 5.3 F) | publications | `image` | a generic card; the file is never put in an `<img>` |
| sidecar annotation `kind` | `buildSidecar` | `arrow`, `rect`, `ellipse`, `text`, `marker`, `stamp`, `emoji`, `highlight`, `redaction`, `pen`, `highlighter`, `image` | kept as a generic annotation (5.3 O) |
| `subscription.status` | Stripe, via `billing.js` | `active`, `trialing`, `past_due` (count as Pro), then `canceled`, `unpaid`, `incomplete`, `incomplete_expired`, `paused` | show nothing about it; the plan and the capabilities decide what is shown |
| `subscription.interval` | Stripe | `month`, `year` | no interval shown |
| `subscription.plan` (new, 1.2) | `planOfPrice()` in `billing.js` | `pro`, `studio` | not shown; the account's `plan_label` is |
| sign-in `status` | `GET /api/account/sign-in/<id>` | `pending`, `done`, `expired`, `cancelled` | keep polling until `expires_at`, then show "expired". Today an unknown value polls forever: to change |
| error `code` (body `error`) | `share.js`, `account.js`, `billing.js` | `bad_request`, `bad_sidecar`, `bad_document`, `length_required`, `too_large`, `too_many_pixels`, `unsupported_format`, `malformed`, `animated`, `quota_exceeded`, `rate_limited`, `busy`, `refused`, `suspended`, `unauthorized`, `not_found`, `method_not_allowed`, `unavailable`, `invalid_email`, `already_signed_in`, `not_signed_in`, `sign_in_required`, `already_pro`, `no_subscription`, `mail_failed`, `plan_unavailable` (1.2) | show `message` if there is one (C4), else the text of the HTTP status class: 4xx "could not be done", 5xx "try again later"; honour `Retry-After` and `action` |
| error codes added by package 1 | 5.3 D, E, J | `upgrade_required`, `key_revoked`, `wrong_code`, `expired`, `rate_limited` | as above |
| `notices[].level` (new, 5.3 I) | account and config | `info`, `warning`, `error` | `info` |
| `features.*` (config) | `serviceConfig()` in `cloud-config.js` | `publish`, `documents`, `purchases`, `upload_sessions`, `video` | an unknown feature is ignored; a missing one is off (`publish` and `documents`: on) |
| health `status` (new, 5.3 S) | `/api/health` | `ok`, `degraded`, `down` | `degraded` |

The app's own codes (`offline`, `redaction_failed`, `rejected`, `not_found`, `too_large`, `unavailable` in
`CmdError`) are internal to the app. They are not part of the contract.

## 5. Support window (S6)

A version is supported while either is true:

- it was released in the last **24 months**;
- more than **2 %** of the devices that publish in a week still use it.

How it is measured: every request sends `User-Agent: SkitchCraft/<version> (<system>; <arch>; <channel>)` (5.3 A).
The service counts versions in its events (`detail` of the `register` and `attempt` events, `site/src/client.js`).
Channels: `direct`, `appstore` (the Mac App Store build, built without `web-purchase`), `flatpak`, `appimage`. The app
also sends `Accept-Language` with its interface language.

How it is enforced:

1. `GET /api/share/config` gives `min_app_version` (the Worker variable `MIN_APP_VERSION`; unset: no gate). Only apps
   that send the full User-Agent are gated: browsers, the web library and builds before 0.3.0 are not.
2. A request from an older version gets `426` with `{"error": "upgrade_required", "message": "…", "action": {…}}`.
3. The app shows "Update SkitchCraft to keep sharing" with the right action for its build: the updater, the Mac App
   Store, or the package.

This only works for versions that already understand `426`. So **0.3.0 must handle it**: it is the only way to ever
retire a version.

Before raising `min_app_version`, check both conditions above on the numbers of the admin page.

## 6. Small separate contracts

### Deep link scheme (5.3 P)

Three forms at launch:

- `skitchcraft://cloud/open?id=<public id>` opens a picture's editable copy.
- `skitchcraft://cloud/library` (optional `folder=<id>`) brings the app back to its library.
- `skitchcraft://cloud/account` comes back after a sign-in or a payment.

Rules, permanent once released:

- A link holds identifiers only. Never a key, a token or a file address.
- The app only fetches from the service's own origin, with its own device key. A link cannot make it fetch anything
  else.
- An unknown path or parameter brings the app to the front and does nothing more (C1 for links).
- Opening never replaces or closes a document, and is limited in rate.
- The service gives the link in its answers (`open_url` on a publication). The web page never builds it, so its form
  can evolve.

### Configuration and account answer (5.3 B and I)

`GET /api/share/config` (`site/src/cloud-config.js`): public, no key, `Cache-Control: public, max-age=300`, `Vary:
Accept-Language`, never gated by `min_app_version` (it is what tells an old app to update). Body:

- `api` (`1`), `min_app_version` (string or null);
- `limits`: `max_bytes`, `max_pixels`, `max_document_bytes`, `title_length`, `uploads_per_hour`, `uploads_per_day`,
  `batch_max`, `folders_max`, `folder_depth`, `tags_per_picture`, `tag_name_length` (numbers; bytes are binary: 25 MB
  is 25 × 1024²);
- `plans`: an ordered list (by `rank`), each `{id, label, rank, storage, strip, retention_days, features, prices,
  available}`. `storage` in bytes; `retention_days` null means no expiry; `features` a list of ids; `prices` is
  `{month, year}` as display strings in the buyer's currency (the same form as the account's `prices`), or null for a
  free plan; `available` false means listed but never offered for sale (Studio until its Stripe prices are set);
- `features`: `publish`, `documents`, `purchases`, `upload_sessions`, `video` (booleans);
- `urls`: `cloud`, `pricing`, `terms`, `privacy`, `help`, `status`, `download` (an address or null);
- `notices`: `[{id, level, text, action?: {label, url}}]`, in the language asked for.

The app keeps the last good copy (`sc-cloud-config`) and has built-in defaults for logic only: with the defaults, its
texts carry no figure (C3).

The account answer (`GET /api/account`, and `account` in the sign-in status) adds `plan_label`, `plan_rank`,
`can_upgrade_to` (ids of the plans above, on sale now), `retention_days`, `strip_pending`, `notices` and
`subscription.plan`. `prices` keeps its meaning: Pro's.

`POST /api/account/checkout` takes `{interval, plan?}`. Without `plan`, it is Pro, forever (S3). A plan unknown or not on
sale: `409 plan_unavailable`. An account already on a paid plan: `409 already_pro` (it changes plan in the customer
portal).

### Health and status routes (5.3 S)

`GET /api/health` (and `HEAD`) and `GET /api/status` are read by the owner's outside status page. They are a contract
of their own:

- each body carries a `schema` number (starts at `1`);
- changes are additive only, as S1;
- a monitor needs only the status code of `/api/health`: `200` works, `503` does not;
- `status` is `ok`, `degraded` or `down`.

### Not part of the contract

- `/library` and its routes (`/library/sign-in`, `/library/confirm`, `/library/action`, `/library/document`,
  `/library/open`; no `/library/api/*` exists yet, and any added later is in this list too): the web library talks to
  its own Worker with a session cookie (`__Host-sc_library`). Page and Worker ship together, so they change freely.
  The app gets its link from `POST /api/account/web-link` (part of the contract) and never builds it, so
  `/library/open` can change. `/library/confirm` is in mails: it keeps answering for as long as a mailed link works.
- `/account/confirm`, `/account/done`, `/account/cancelled`: pages for a browser. Their addresses are in mails, so
  they must keep answering, but their content is free.
- `/admin` and `/api/stripe/webhook` (its shape follows the pinned Stripe version, see section 2).
- Addresses the API returns (`url`, checkout and portal addresses, `urls.*` of the config): the app never stores
  their form.

## 7. Review checklist

For every pull request that touches `/api/share/*`, `/api/account/*`, a public address, the sidecar, the deep links
or `site/migrations/`:

- [ ] No field removed, renamed or retyped; no new required field in a request (S1).
- [ ] No new enumeration value, unless its fallback in section 4 gives an acceptable result on 0.3.0 (S2).
- [ ] A request without the new fields behaves as before (S3).
- [ ] The service change can ship before any app uses it; the app finds it by capability (S4).
- [ ] A breaking change is a new endpoint; the old one stays (S5).
- [ ] A new public address form is written in this page (S7).
- [ ] The migration works with the previous Worker (S8).
- [ ] App side: unknown fields ignored, defaults for every non-identity field, no address built, no figure in a
      string, `message` and `Retry-After` honoured (C1–C6).
- [ ] The OpenAPI description is updated (5.3 L).
- [ ] The fixtures of every released version still pass.

### Release step: freeze the fixtures

At each release with cloud code, record the requests that version sends and the answers it needs, in
`site/test/contract/<version>/`. The Worker tests replay every recorded version on every change. A frozen folder is
never edited. This step is in the release checklist (#287, section 8) from 0.3.0.

Note: the Worker tests live in `site/src/*.test.js` today; `site/test/` does not exist yet. Mission 1.10 creates it.

## 8. Open points (proposed, to confirm by the owner)

- **Tags are known by their name** (decided by the owner, 19 December 2026). URLs use the name:
  `PATCH /api/share/tags/<name>`, `DELETE /api/share/tags/<name>`, `?tag=<name>`. Permanent rules: the name is
  percent-encoded in a path or query (the app and the service never build it by hand); names are compared without
  case after Unicode NFC normalisation; leading and trailing spaces are trimmed; a name has a maximum length from
  `GET /api/share/config`. A rename is `PATCH` on the old name, and the old name is not kept as an alias.
- **`POST /api/share/exports/batch` has a maximum size.** The plan gives no limit. Proposal: a `limits.batch_max`
  value in `GET /api/share/config` (500 ids, given since 1.2), and `413 too_large` above it. The app splits a larger
  selection into several requests.
