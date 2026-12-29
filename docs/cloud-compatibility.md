# SkitchCraft Cloud: compatibility rules

The permanent rules of the contract between released apps and the service (skitchcraft.com). They come from issue
#287, section 5. Every pull request that touches `/api/share/*`, `/api/account/*`, a public address, the sidecar or
the deep link scheme is checked against this page.

The reference of every route, field, status and error code is the OpenAPI description **`site/openapi.json`** (5.3 L,
OpenAPI 3.1). This page holds the rules and the reasons; the OpenAPI file holds the shapes. Where they differ, the code
and `site/openapi.json` win, and this page is fixed. `site/test/openapi.test.js` checks that the file names exactly the
routes the Worker answers, and the contract replay checks every answer against it (section 7). Each enumeration of an
answer carries its fallback (`x-fallback`, the table of section 4); every object allows more fields (C1).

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
| Public addresses: `/s/<id>`, `/@<namespace>/<slug>`, `<page>.<ext>`, `<page>/raw`, `/s/<id>.webp?w=`, `/s/<id>.jpg?w=1200`, `/api/share/oembed` (every form and its status: section 6, "Public addresses") | links already shared | forever |
| Site addresses written in the app: `/cloud` (`CLOUD_URL`) and `/` (`DOWNLOAD_URL`, where a build without its own updater gets a newer version when a `426` names no address), in `app/src/lib/cloud.ts` | every released app | forever. Addresses returned by the API stay free |
| Sidecar `schema_version` (`buildSidecar`, `SIDECAR_SCHEMA_VERSION` in `share.js` and `cloud.ts`; section 6) | stored files, released apps | every version up to the service's is accepted and stays readable forever |
| `.skitchcraft` `version` | devices with different app versions | the gate exists; raise it only when an older app would misread the file |
| Device key place: Keychain `com.skitchcraft.cloud` / `device-key` (macOS), credential `SkitchCraft Cloud device key` (Windows), file `cloud-device-key` in the app data folder (Linux) | the identity of an install | never moves without a migration |
| Local preferences `sc-cloud-consent`, `sc-cloud-full-consent`, `sc-cloud-share-mode` (`picture`, `full`), `sc-cloud-config` (the last good configuration, as the service sent it), `sc-cloud-notices-closed` (ids of closed notices) | upgrades and downgrades | keys and values stay |
| Deep link scheme `skitchcraft://`, once added | released apps and web pages | forever (section 6) |
| Stripe price ids, webhook shapes, customer metadata | billing | pinned Stripe API version: `STRIPE_API_VERSION` in `billing.js` (`2026-12-16.endive`), sent as `Stripe-Version` on every request; the webhook endpoint is made with the same version (`site/README.md`, step 6) |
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
behavior of its release.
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
- Good: migration `0005` adds `publications.folder_id` (nullable). A later migration drops an old column only once
  no Worker reads it.
- Bad: rename `publications.page_views` in one migration: a Worker rollback then fails on every list.

## 4. Rules for the app

**C1 Tolerant reading.** Unknown fields are ignored. Every field that is not an identity has a default. Unknown
enumeration values use the fallback of the table below.
- Good: `accountFromWire` reads every field with a default (`num`, `str`).
- Bad: a `struct` that requires `url`, `format`, `width`, `height`, `bytes`, `created_at`: one publication without
  `width` makes the whole list fail. (`struct Publication` in `publish.rs` did until 1.3; it now requires only `id`,
  and the list skips an entry it cannot read. Since 1.9 a field of an odd type or `null`, such as `width: null` for a
  later kind, gives its default instead of costing the whole entry: `lenient` in `publish.rs`.)

**C2 No address is built by the app** beyond the API paths. It uses the addresses the service returns.
- Good: the app copies `url` and `permanent_url` from the answer.
- Bad: the app builds `https://skitchcraft.com/s/${id}` or a `skitchcraft://` link itself.

**C3 No service fact in an app string.** Figures come from the service; the fallback text has no figure.
- Good: "This picture is too large to share." followed by the limit read from `limits.max_bytes`.
- Bad: "25 MB and 100 megapixels at most" and "100 MB at most" written in `cloudErrorMessage` (until 1.2).
- Since 1.9 the check before an upload (`check_limits` in `publish.rs`) also uses the limits of the last
  configuration the service gave, so a limit the service raises is not refused by the app first. The built-in
  values are only used until the service answers.

**C4 An unknown error** shows the service's `message` when there is one, and respects `Retry-After`.
- Good: a new `error` `"region_blocked"` with a `message` in the user's language is shown as is.
- Bad: today `service_error` keeps only `error` and drops the body and `Retry-After`.

**C5 The app handles `upgrade_required` and `notices`.**
- Good: a `426` shows "Update SkitchCraft to keep sharing" with the right action for the build.
- Bad: today a `426` falls into `unavailable`: "Sharing failed. Try again later."

**C6 A missing endpoint or field hides the feature.** It never crashes. Causes: an older service, a preview, a rollback.
- Good: `/api/share/folders` answers 404, so the sidebar shows no folders. (Built in 1.9: `cloud_library_folders` and
  `cloud_library_tags` read a `404` or `405` as an empty list. The configuration, the account and the notices already
  fall back to the last good copy, the defaults or nothing.)
- Bad: an error dialog on every start because `config` is missing.

### Fallbacks for enumerations (S2, C1)

Known values are read from the code of `main` today. The fallback is what the first released client must do with any
other value. Mission 1.9 checked each one in `app/src/lib/cloud.ts` and the Rust layer (`publish.rs`,
`cloud_account.rs`, `cloud_library.rs`); the future-answer tests are in `cloud.test.ts` ("future answers") and the Rust
modules' tests. The Rust layer passes the account, the configuration and sign-in answers through as JSON, so their
enumerations are read only in `cloud.ts`. Since 1.10 both readers also read the same samples of a later service
(`site/test/contract/future/*.json`: extra fields, unknown values, missing optional fields, odd types), the Rust tests
with `future_sample!`, the TypeScript ones with `import.meta.glob`. The same fallbacks are written as `x-fallback` in
`site/openapi.json`.

| Enumeration | Where | Known values today | Fallback for an unknown value |
| --- | --- | --- | --- |
| publication `status` | `describe()` in `share.js` | `active`, `expired`, `deleted`, `removed` | not live: hidden from the preview (`libraryPreview` keeps only `active`), no copy or open action. A missing or odd one reads as `""` (not live) in both readers |
| `plan` | `accountState()` in `account.js` | `free`, `pro`, `studio` | show `plan_label` from the service (else the id); read capabilities (`watermark`, `storage.limit`, `retention_days`, `plan_rank`, `can_upgrade_to`), never `plan === "pro"`. Done in 1.2 (`accountFromWire`) |
| `plans[].id` (config) | `planCatalog()` in `cloud-config.js` | `free`, `pro`, `studio` | drawn like any other, in the list's order, from its `label`, `rank` and capabilities; offered only when `available` |
| `format` | `FORMATS` in `share-image.js` | `png`, `jpeg`, `webp` | show the file through its `url` only; never guess an extension. The app reads it as a string and never acts on it |
| `kind` (new, 5.3 F) | publications | `image` | a generic card; the file is never put in an `<img>`, not even its `thumb_url`. Done in 1.3 (`thumbnailOf` in `cloud.ts`) |
| list `sort` (new, 5.3 G) | `GET /api/share/exports?sort=` | `newest`, `oldest`, `title`, `views`, `size`, `expiry` | a request: the service answers `400 bad_request` to a value it does not know, so the app only sends values it got from this list |
| sidecar annotation `kind` | `buildSidecar` | `arrow`, `rect`, `ellipse`, `triangle` (with its three corners in `points`), `text`, `marker`, `stamp`, `emoji`, `highlight`, `redaction`, `pen`, `highlighter`, `image` | stored as it came; readers give `{kind: "generic", original_kind}` with its place, color and text (5.3 O). Done in 1.7 (`readSidecar` in `share.js`, `sidecarFromWire` in `cloud.ts`) |
| `subscription.status` | Stripe, via `billing.js` | `active`, `trialing`, `past_due` (count as Pro), then `canceled`, `unpaid`, `incomplete`, `incomplete_expired`, `paused` | show nothing about it; the plan and the capabilities decide what is shown (the app only tests `!== 'canceled'` to list the subscription among what a deletion erases) |
| `subscription.interval` | Stripe | `month`, `year` | no interval shown |
| `subscription.plan` (new, 1.2) | `planOfPrice()` in `billing.js` | `pro`, `studio` | not shown; the account's `plan_label` is |
| sign-in `status` | `GET /api/account/sign-in/<id>` | `pending`, `done`, `expired`, `cancelled` | stop polling and show a generic error ("Signing in did not work. Try again."). Done in 1.5 (`signInStatusFromWire`, `pollSignIn` in `cloud.ts`) |
| error `code` (body `error`) | `share.js`, `account.js`, `billing.js` | `bad_request`, `bad_sidecar`, `bad_document`, `length_required`, `too_large`, `too_many_pixels`, `unsupported_format`, `malformed`, `animated`, `quota_exceeded`, `rate_limited`, `busy`, `refused`, `suspended`, `unauthorized`, `not_found`, `method_not_allowed`, `unavailable`, `invalid_email`, `already_signed_in`, `not_signed_in`, `sign_in_required`, `already_pro`, `no_subscription`, `mail_failed`, `plan_unavailable` (1.2), `unsupported_field` (1.3; no longer answered since 1.4, kept), `folder_not_found`, `folder_depth`, `folder_cycle`, `too_many_folders`, `tag_not_found`, `too_many_tags`, `invalid_name` (1.4), `wrong_code`, `expired` (1.5), `sidecar_too_new` (1.7), `document_separate` (1.6) | show `message` if there is one (C4), else the text of the HTTP status class: 4xx "SkitchCraft Cloud could not do this." (since 1.9), 5xx "Sharing failed. Try again later."; honor `Retry-After` and `action` |
| error codes added by package 1 | 5.3 D, E, J | `upgrade_required`, `key_revoked`, `wrong_code`, `expired`, `rate_limited` | as above |
| `notices[].level` (new, 5.3 I) | account and config | `info`, `warning`, `error` | `info` |
| `features.*` (config) | `serviceConfig()` in `cloud-config.js` | `publish`, `documents`, `languages` (#258), `purchases`, `upload_sessions`, `video` | an unknown feature is ignored; a missing one is off (`publish` and `documents`: on) |
| health `status` (new, 5.3 S) | `/api/health` | `ok`, `degraded`, `down` | `degraded` |
| health check `status` (1.8) | `/api/health` `checks.*` | `ok`, `degraded`, `down` | `degraded` |
| observed part `status` (1.8) | `/api/health` `observed.*` | `ok`, `failed`, `stale`, `unknown` | `unknown` |
| deep link path (1.9) | `skitchcraft://cloud/<path>` | `open`, `library`, `account` | the app comes to the front and does nothing more |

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

What is built (mission 1.9):

- **Parser and rate limit**: `app/src-tauri/src/deep_link.rs`. `parse` gives `open` (with a public id of the service's
  form: 10 symbols of the alphabet of `site/src/share-ids.js`), `library` (with an optional folder id: letters,
  digits, `_` and `-`, at most 64), `account`, or `Unknown`. `Unknown` covers another host or path, a missing or
  malformed id, a known parameter given twice, a user name or a port, and a link over 2048 characters. A parameter
  this version does not know is ignored (decision 72). Rate limits: 5 `open` a minute, 20 other links a minute
  (decision 71); over the limit the app only comes to the front.
- **Where links come in**: macOS `RunEvent::Opened` (`windows.rs`); Windows and Linux a first launch's arguments
  (`lib.rs` setup) and a second launch's through the single-instance plugin (`windows.rs`). The link goes to the
  focused window (else the last one, else a new one), which comes to the front. A window that does not listen yet
  gets it when it calls `take_cloud_links`; the UI listens to the `cloud-link` event and reads it again with
  `cloudLinkFromWire` (`cloud.ts`).
- **Routing** (`followLink` in `App.tsx`): `open` opens the editable copy in a new window when the window holds a
  picture or a video (`cloud_open_in_new_window`), else in this window. It looks the id up in the owner's list first
  (`linkOpening`): an id not in the list, a picture without an editable copy or a kind this version does not know
  shows a message and the Cloud library. The download is the existing `cloud_open_document`: the service's own
  origin, this device's key. `library` opens the
  Cloud library in its `folder`, also when it is already open; `account` opens the account panel (the sign-in sheet
  without an account) and reads the list and the account again (back from a sign-in or a payment), unless the plan sheet
  waits for a payment: it reads the account itself. `open` and `library` close the sheets that would hide what they show.
- **Registration in each build**: `plugins.deep-link.desktop.schemes` in `tauri.conf.json` (also in the Mac App Store
  build, whose config only overrides the updater). The Tauri bundler writes `CFBundleURLTypes` in the app's
  Info.plist (direct and Mac App Store builds), the `URL Protocol` registry keys in the NSIS installer (Windows), and
  `x-scheme-handler/skitchcraft` with `Exec=… %U` in the desktop file of the .deb, .rpm and AppImage. The Flatpak
  reuses the .deb's desktop file and sets `Exec=skitchcraft %U`
  (`packaging/flatpak/com.skitchcraft.SkitchCraft.yml`). An AppImage also registers the scheme at each start
  (`register_all` of `tauri-plugin-deep-link`), since no package installs its desktop file. With `%U` a file manager
  may pass `file:` URLs: the app reads them as paths (`initial_paths_from_args`).
- **Service**: `open_url` on every publication of the owner's answers (`describeOwned` in `site/src/share.js`: list,
  publish, change, web library). It is never on a public page.

### Publications, the list and changes (5.3 F, G, H)

A publication (`GET /api/share/exports`, `POST /api/share/exports`, `PATCH`) keeps every field of before and adds:

- `kind` (`"image"`); `version` (`1`, the file's version); `updated_at` (the latest of: published, title changed, new
  editable copy);
- `page_views` and `raw_hits` (views of the page and of the file; `views` stays their sum);
- `document_version` (the `.skitchcraft` version of the editable copy, or null; copies sent before 1.3 are `1`). Since
  1.6 the app sends it in the `X-SkitchCraft-Document-Version` header of `PUT …/document` (5.3 N);
- `folder_id` (the folder's id, or null: the root; an id whose folder no longer exists reads as null) and `tags` (the
  tag names, by their key's order);
- `thumb_url`, for the owner only: `/api/share/thumb/<id>?e=<expiry>&s=<signature>`, an HMAC-signed address valid until
  the end of the next UTC day (the same address all day). It needs no key, is never counted as a view and never moves
  the expiry. The app uses it as it comes and never builds it (C2); a missing one falls back to `raw_url`. It serves the
  public rendition today (a small one: package 2);
- `open_url` (1.9), for the owner only: the app's link that opens the editable copy,
  `skitchcraft://cloud/open?id=<public id>` today. The web library uses it as it comes (see "Deep link scheme").

`GET /api/share/exports?limit=&cursor=&q=&sort=&folder=&tag=` answers `{exports, next_cursor, total}`:

- no parameter: the newest first, `limit` = 500 (the old list, S3). A larger `limit` is cut to `limits.page_max` of the
  configuration (500);
- `cursor` is opaque (it holds the order, the last key and id); `next_cursor` is null on the last page. A cursor stays
  right while pictures are added or deleted;
- `sort`: see the table of section 4; ties are broken by the public id;
- `q` searches titles, tag names (without case, after NFC), the address's slug and the exact id, without case for ASCII letters; `%` and `_`
  are plain characters;
- `folder=root` or `none`: the pictures in no folder (or in one that no longer exists); `folder=<id>`: the pictures
  directly in it (not in its subfolders); an unknown id: none. With no `folder`, every picture (S3);
- `tag=<name>` (percent-encoded; may be repeated): the pictures with every tag given, names compared as tags are;
- a value that cannot be read: `400 bad_request`.

`PATCH /api/share/exports/<id>` takes any of `{title, folder_id, tags}`; a field left out is untouched, an unknown one
ignored. A new title moves the slug (when its words change) and the former slug stays an alias: the old page and file
addresses answer `301` to the new ones; `/s/<id>` never changes. Answers the publication (200). `folder_id`: an id or
null (the root); an id that is not one of the owner's folders (deleted on another device) puts the picture at the root.
`tags`: the full list of the picture's tags (at most `limits.tags_per_picture`, else `400 too_many_tags`; a name that is
empty or too long: `400 invalid_name`); a name not used yet creates the tag with a default color; names that compare
equal count once and an existing tag keeps its name. A change of folder or tags moves `updated_at`; the last write wins
on each field.

`POST /api/share/exports/batch` takes `{ids, change}`, where `change` is what `PATCH` takes or `{delete: true}`. At most
`limits.batch_max` ids (500), else `413 too_large`. Answers `{results: [{id, ok, error?}]}` in the order of `ids`: an
id that is not the device's is `not_found`; deleting a picture already deleted is `ok`, as `DELETE` answers 204.

### Folders and tags (5.3 R)

Private to the owner (the device, or the account once the device signed in; signing in moves the device's folders and
tags into the account, and a tag both have becomes one). They never change a public address and never show on a share
page. Built in `site/src/share-folders.js`; storage in migration `0005_folders_tags.sql` (additive).

- `GET /api/share/folders` → `{folders: [{id, name, parent_id, count, updated_at}]}`. `id` is opaque and stable
  (`f_…`); `parent_id` null is the root (a parent that no longer exists reads as null); `count` is the pictures directly
  in it.
- `POST /api/share/folders` `{name, parent_id?}` → `201` the folder. `PATCH /api/share/folders/<id>` `{name?,
  parent_id?}` → the folder. A name is trimmed, at most `limits.folder_name_length` characters (`400 invalid_name`).
  A parent that is not one of the owner's folders is the root. `409 folder_cycle` (into itself or a folder inside it),
  `409 folder_depth` (deeper than `limits.folder_depth`), `409 too_many_folders` (more than `limits.folders_max`),
  `404 folder_not_found` (PATCH of an unknown id).
- `DELETE /api/share/folders/<id>` → `204`: its pictures and folders move to its parent. `?with_pictures=1`: the folders
  inside it are deleted too, and every picture in any of them (as `DELETE /exports/<id>`). An unknown id answers `204`.
- `GET /api/share/tags` → `{tags: [{name, color, count}]}`, sorted by key. `color` is `#rrggbb`; `count` counts
  pictures that are not deleted. A tag stays listed with `count` 0 until it is deleted.
- `PATCH /api/share/tags/<name>` `{name?, color?}` → the tag. A new name renames it on every picture (the old name is
  not kept); onto a name that exists, the two become one (it keeps that tag's color unless `color` is given). A new
  case only changes how it is written. `404 tag_not_found`; `400 invalid_name`; `400 bad_request` for a color that is
  not `#rrggbb`. `DELETE /api/share/tags/<name>` → `204` (also when it no longer exists): removed from every picture.
- A tag in a path or query: percent-encoded (spaces, `/`, `%`, any script), decoded, NFC, trimmed (inner spaces
  collapsed), compared by its key (NFC, then lower case). A path that cannot be decoded: `400 bad_request`.
- Changes from two devices: the last write wins on each field. A picture or folder moved into a folder deleted
  meanwhile lands in the root.
- Bulk work is bounded: a batch of 500 ids, or a folder deleted with its pictures, makes a fixed number of database
  calls (`json_each`, `batch()`) and deletes files with R2 lists of up to 1000 keys.

In the app: `app/src-tauri/src/cloud_library.rs` (commands `cloud_library_folders`, `cloud_folder_create`,
`cloud_folder_rename`, `cloud_folder_move`, `cloud_folder_delete`, `cloud_library_tags`, `cloud_tag_update`,
`cloud_tag_delete`, `cloud_update_picture`, `cloud_batch`) and `app/src/lib/cloud.ts` (`foldersFromWire`,
`tagsFromWire`, `batchResultsFromWire`, `tagKey`, `withTag`).

Views people can trust (section 6 of the plan): `thumb_url` is never counted, nor a page or file view from a browser
signed in to the owner's web library (its session cookie).

### Configuration and account answer (5.3 B and I)

`GET /api/share/config` (`site/src/cloud-config.js`): public, no key, `Cache-Control: public, max-age=300`, `Vary:
Accept-Language`, never gated by `min_app_version` (it is what tells an old app to update). Body:

- `api` (`1`), `min_app_version` (string or null);
- `limits`: `max_bytes`, `max_pixels`, `max_document_bytes`, `title_length`, `uploads_per_hour`, `uploads_per_day`,
  `page_max` (1.3), `batch_max`, `folders_max`, `folder_depth`, `folder_name_length` (1.4), `tags_per_picture`, `tag_name_length` (numbers; bytes are binary: 25 MB
  is 25 × 1024²);
- `plans`: an ordered list (by `rank`), each `{id, label, rank, storage, strip, retention_days, features, prices,
  available}`. `storage` in bytes; `retention_days` null means no expiry; `features` a list of ids; `prices` is
  `{month, year}` as display strings in the buyer's currency (the same form as the account's `prices`), or null for a
  free plan; `available` false means listed but never offered for sale (Studio until its Stripe prices are set);
- `features`: `publish`, `documents`, `languages`, `purchases`, `upload_sessions`, `video` (booleans);
- `urls`: `cloud`, `pricing`, `terms`, `privacy`, `help`, `status`, `download` (an address or null);
- `notices`: `[{id, level, text, action?: {label, url}}]`, in the language asked for.

The app keeps the last good copy (`sc-cloud-config`) and has built-in defaults for logic only: with the defaults, its
texts carry no figure (C3).

The account answer (`GET /api/account`, and `account` in the sign-in status) adds `plan_label`, `plan_rank`,
`can_upgrade_to` (ids of the plans above, on sale now), `retention_days`, `strip_pending`, `notices` and
`subscription.plan`. `prices` keeps its meaning: Pro's.

The account's `notices` also carry what the service states about that owner (package 8, `site/src/messages.js`), after
those of `NOTICES`: `payment_failed` (`warning`, the subscription is `past_due`), `grace-<date>` (`warning`: Pro ended
and the account holds more than the Free storage, until that day), `paused-<date>` (`error`: the grace period ended and
new shares are refused until the account is under the Free storage) and `expiring-<date>` (`info`: a device with no
account has pictures that expire within 30 days; accounts get a mail instead). The id carries the day, so a notice the
person closed comes back for a new grace period or a new expiry. Nothing new in the shape: the app shows them as any
notice. The 80 % storage line of the mails (`STORAGE_WARN`) is the same as the app's chip (§3.8), computed from
`storage.used` and `storage.limit`.

`POST /api/account/checkout` takes `{interval, plan?}`. Without `plan`, it is Pro, forever (S3). A plan unknown or not on
sale: `409 plan_unavailable`. An account already on a paid plan: `409 already_pro` (it changes plan in the customer
portal).

### Sign-in and account deletion (5.3 J and K)

Built in `site/src/account.js` (1.5); storage in migration `0006_sign_in_code_account_deletion.sql` (additive).

- `POST /api/account/sign-in` `{email, device, locale}` → `202 {request, expires_at, poll_after, resend_after}`.
  The mail holds a link and a secret 6-digit code. The answer never holds a code: the `code` of stage 2 (a comparison
  code the app displayed) is gone, before any release. `poll_after` and `resend_after` are seconds; `expires_at` is
  when both the link and the code stop working (10 minutes).
- `GET /api/account/sign-in/<id>` → `{status, account?, poll_after}`. The app polls every `poll_after` seconds (default
  3, kept between 1 and 60). `status` values: see the fallback table (an unknown one stops the polling).
- `POST /api/account/sign-in/<id>/code` `{code}` (6 digits; spaces and dashes are ignored) → `200` the poll's answer
  once signed in (`{status: "done", account, poll_after}`); a request already confirmed by its link answers the same.
  Refusals: `400 wrong_code` with `attempts_left` (the fifth wrong code answers `attempts_left: 0` and cancels the
  request), `410 expired` (too old, cancelled, or no try left), `429 rate_limited` with `Retry-After`, `400
  bad_request` (not 6 digits), `404 not_found` (unknown id, or a request of another device key).
- `GET /api/account/devices` → `200 {devices: [{id, label, last_used_at, current}]}`, the last used first, at most 50.
  `label` is the system the app named when it signed in (may be empty), `id` an opaque text that names the device in the
  next route. `409 not_signed_in` without an account, `404 not_found` for a key never seen. An older service answers
  `404` or `405`: the app then shows the number of devices only.
- `DELETE /api/account/devices/<id>` → `204`: that device is signed out (its key answers `key_revoked`), its pictures
  stay. `404 not_found` for a device that is not (or no longer) one of the account's: the app takes it as done.
- `DELETE /api/account` (device key of a signed-in account) → `204`. `409 not_signed_in` for a device that never signed
  in (`404 not_found` for a key the service has never seen, as `POST /api/account/sign-out`), `503 unavailable` when Stripe cannot cancel the subscription (then nothing is deleted). Afterwards every key of
  the account answers `401 key_revoked`.
- What a deletion erases, at once: the Stripe subscription (canceled now, no refund), every picture (rows, files in R2,
  cached copies, former slugs, tags on them, abuse reports about them), folders, tags, namespaces and their aliases,
  web library sessions and links, sign-in requests, the subscription row and the account row. What stays: the device
  keys as hashes, revoked (so they answer `key_revoked`); an empty owner row with `deleted_at`; security events (no
  address, salted IP hash) until the daily job removes them after 30 days; the Stripe customer and its invoices
  (bookkeeping law); D1 Time Travel copies, gone after 30 days ("Copies in our backups are erased within 30 days").
- The web library deletes the same way at `/library/delete-account` (not part of the contract).

App: `cloud_sign_in_code` and `cloud_delete_account` in `cloud_account.rs`; `signInStartFromWire`,
`signInStatusFromWire`, `codeResultFromWire`, `pollSignIn` in `cloud.ts`.

#### Security note: the typed code (for the security review of package 10)

- **What it proves.** Only the mail holds the code; typing it in the app that asked proves the person reads that
  mailbox, as clicking the link does. The app never receives it, so it cannot leak it; the link's page shows no code
  either, only the device's system, the time of the request (UTC) and the account, with "Yes, sign in" and "No, this
  was not me" (both POSTs: a mail scanner opening the link signs nobody in).
- **Generation.** 6 digits, uniform, from `crypto.getRandomValues` (rejection sampling over 32 bits).
- **Storage.** `code_hash` = HMAC-SHA-256 keyed with the Worker secret `SHARE_SALT` over `request id : code`. A copy of
  the database alone does not give the code back (a plain or salted SHA-256 of 6 digits would, in a million tries). The
  old `code` column stays empty.
- **Comparison.** In constant time (`sameText`), after the request is checked to be pending and not expired.
- **Binding.** Only the device key that started the request may type the code (another key gets `404`, as for the
  status). A typed code confirms exactly that request, for that device.
- **Guessing.** Five wrong codes cancel the request (counted by an atomic `UPDATE … RETURNING`, so parallel tries all
  count). Wrong codes are also capped at 15 per device key per hour and 20 per address per day, across requests; past
  those, `429 rate_limited` and only the link works. With 5 sign-in mails per address per hour, the best an attacker
  can do is 20 guesses a day against one address: about 1 chance in 50,000 a day, and each try sends the owner a mail.
- **Lifetime.** 10 minutes for the code and the link of the app's request (`signInCodeMinutes`); a new request cancels
  the device's earlier one. The library's own mailed link keeps 30 minutes.
- **The mail** says to type the code only in SkitchCraft on one's own device and never to give it to anyone; the code is
  never in the subject or the preheader (decision 22).
- **Not done here** (to weigh in package 10): no per-IP cap on wrong codes (the device-key and address caps bound it);
  a "This was not me" press does not alert or block anything else.

### Health and status routes (5.3 S)

`GET /api/health` (and `HEAD`) and `GET /api/status` are read by the owner's outside status page. They are a contract
of their own:

- each body carries a `schema` number (starts at `1`);
- changes are additive only, as S1;
- a monitor needs only the status code of `/api/health`: `200` works, `503` does not;
- `status` is `ok`, `degraded` or `down`.

Built in 1.8 (`site/src/health.js`):

- **`GET|HEAD /api/health`**: never cached (`no-store`), 60 calls a minute per address (`HEALTH_LIMIT`, then `429`
  with `Retry-After: 60`). Body `{schema: 1, status, time, checks, observed}`:
  - `checks.database` and `checks.storage`: live, `{status, ms}`. The database runs `SELECT 1`; the storage reads the
    fixed object `health/probe` of the `SHARE` bucket (written once when missing). A check that fails is `down`; one
    slower than 1.5 s is `degraded`;
  - `observed.mail`, `.images`, `.payment`, `.daily_job`, `.canary`: what the service last saw, `{status, at, ms}`
    (`at` ISO time or null). `failed` when the last one failed, `stale` when the daily job is older than 26 hours or
    the canary older than 2 hours, `unknown` when never seen. Mail is any sign-in mail (app or web library); images is
    a strip drawn by Cloudflare Images; payment is a signed Stripe webhook (a forged one is not counted). No outside
    service is called to answer;
  - top `status`: `down` (and `503`) when a live check is down; `degraded` when a check is slow or a part is `failed`
    or `stale`; else `ok`.
- **`GET /api/status`**: `Cache-Control: public, max-age=60`, same rate limit. Body `{schema: 1, time, measured,
  windows}`; `time` is when the snapshot was taken (null before the first), `measured` false until then. `windows`
  has `1h`, `24h` and `30d`, each with:
  - `publish`: `success_rate`, `p50_ms`, `p95_ms`;
  - `share_page`, `raw`, `api` (the API outside uploads): `p95_ms`, `error_rate`;
  - `sign_in_mail`: `success_rate`; `availability`: `rate` (share of canary runs that passed).

  Rates are numbers from 0 to 1 (4 decimals), times whole milliseconds; each is null when nothing was measured.
  With `Authorization: Bearer <STATUS_TOKEN>` the answer is not cached and adds `counts` (requests by window, kind and
  outcome) and `volumes` (`pictures`, `accounts`, `payments`); a wrong token answers `401`.
- Their refusals (`401`, `405`, `429`) are `{error}` with no `message`: these routes are read by machines, outside the
  localized cloud API (seen in 1.10; described as is in `site/openapi.json`).
- **Measuring**: every request of the cloud writes one data point to Workers Analytics Engine (dataset
  `skitchcraft_requests`: kind, outcome, time to the answer's headers, HTTP status). Kinds: `publish` (`POST
  /api/share/exports`), `share_page`, `raw`, `api`; outcomes: `ok` (2xx, 3xx), `refused` (4xx), `error` (5xx), so a
  refused upload is not a failed one: publishing's success rate is `ok / (ok + error)`, the error rates `error / all`,
  and times are taken over the requests that did not fail. Mails and canary runs are measured too. A cron every five
  minutes reads the three windows with the Analytics Engine SQL API and stores the snapshot (`status_snapshot`,
  migration `0007`).
- Not done here: the canary itself (5.4, a later package) only has to call `observe(env, "canary", …)`; its owner is
  to be left out of the indicators then.

### Upload shape (5.3 N)

Owner decision 11, built in mission 1.6.

- **The picture keeps one request**: `POST /api/share/exports`, a multipart form with `image` and `meta` only. The form
  may be at most `limits.max_bytes` + 320 KiB (`413 too_large` on its `Content-Length`, before it is read). A form that
  still holds a `document` part (main-branch builds before 1.6; never released) answers **`400 document_separate`**,
  whose message tells to update: refusing was chosen over dropping the part in silence, which would let such a build
  believe its copy was kept.
- **The editable copy travels apart**: `PUT /api/share/exports/<id>/document`, owner only (device key; another
  owner's id is `404`), the `.skitchcraft` file as the raw body, `Content-Length` required (`411`), at most
  `limits.max_document_bytes` (90 MiB; `413 too_large`), and the owner's storage, counting the copy it replaces
  (`403 quota_exceeded`, the code the apps already know). All of these are checked **before a byte is read**. The body
  then goes straight to R2 (`FixedLengthStream` of the declared length), under a new key each time. Once stored, the
  service reads back only its first 64 KiB and last 1 MiB to recognize the file (`checkDocumentEnds`: the stored
  OpenRaster `mimetype` entry first, `skitchcraft/document.json` in the central directory); anything else is erased
  (`400 bad_document`) and the former copy stays. Then the row points to the new key and the former object is
  deleted. The `.skitchcraft` version comes from the optional `X-SkitchCraft-Document-Version` header (1 to 999,
  else `400 bad_request`; without it, 1): reading it from the file would mean inflating a zip entry. Sending the same
  file again gives the same result (idempotent). Copies count in `globalDailyBytes` and up to `deviceHour` copies an
  hour per owner (`429`).
- `DELETE /api/share/exports/<id>/document` removes the copy only (`204`, also when there was none).
- `GET …/document` and `/library/document/<id>` now stream the copy from R2 with its `Content-Length`.

**One version per language** (issue #258, `features.languages`, migration `0009_languages.sql`):

- The upload's `meta` may say `language` (the picture's own) and `languages` (the full list of the others). The versions
  that are not in the list end. An app that sends neither changes nothing.
- `PUT /api/share/exports/<id>/languages/<lang>` sends or replaces one version: the same form, checks, limits and
  storage as `POST /api/share/exports`. It answers `{id, language, url, raw_url}`.
- An older app sees one picture, the main one: the versions are in no list. Its raw address never changes with the
  visitor's language. An older service has no `features.languages`: the app shares the main language only and says so.
- **The app** (`publish.rs`, `cloud_upload.rs`): `cloud_publish` sends the picture alone and answers once the link is
  ready; the copy, built from the same state, waits in memory (3 at most) for `cloud_upload_document`, which the UI
  calls right after (and again from "Try again"). Both bodies are sent in 64 KiB slices with
  `cloud-upload-progress` events, `cloud_cancel_upload` stops either, the time limit follows the progress (no byte
  moved for 30 s, or no answer 120 s after the last byte) instead of a fixed 180 s, and a network failure, a stall or
  a 502/503/504 is tried again up to 3 times (2 s, 4 s). A copy that fails never fails the share. The size checks use
  the service's last limits (`remember_limits`, now with `max_document_bytes`).

**5.3 N memory note.** A Worker has 128 MB; real Worker memory cannot be measured from this repository (the tests run
on Node with fakes), so this is reasoning, not a measurement.

- Before 1.6, a 25 MB picture with a 100 MB copy was one ~125 MB body: `request.formData()` holds the body, then each
  part's `arrayBuffer()` copied it again. The copy alone did not fit.
- Now the copy never enters memory: `PUT` streams it to R2, and the check reads ~1.1 MB back. Downloading it streams
  too.
- The largest picture path (`limits.max_bytes` = 25 MB): the form is read once with `request.arrayBuffer()` and split by
  a small multipart parser into views (`parseMultipart`, no copy), where `formData()` plus `arrayBuffer()` kept up to
  three copies. Then `inspectImage` may build a cleaned copy (metadata removed: at most the picture's size again), the
  SHA-256 reads it without copying, R2 `put` sends it, and on Free `makeRendition` sends it through the Images binding,
  whose output is another file of about the same size. Peak: about 2 to 3 × 25 MB = 50 to 75 MB, under 128 MB for one
  request. A Worker isolate may serve several requests at once, so two large uploads in the same isolate could come
  close to the limit: if errors show it in production, `limits.max_bytes` is lowered from the service with no app
  release (C3), and the next step is to stream the master to R2 before the strip is made.

**Stage 4 design: upload sessions** (design only; `features.upload_sessions` stays `false`). For video or copies over
the 100 MB a request may carry through Cloudflare's edge, as new endpoints, never by changing these ones:

- `POST /api/share/uploads` `{kind, bytes, content_type, target: {publication_id?, part: "master" | "document"}}` →
  `{upload_id, part_bytes, parts, expires_at}`: checks the limits and the storage on the whole size first; backed by an
  R2 multipart upload.
- `PUT /api/share/uploads/<upload_id>/parts/<n>` with a raw body under 100 MB (`part_bytes`, e.g. 50 MB; every part but
  the last the same size, as R2 requires) → `{n, etag}`. A part sent again replaces itself (idempotent, resumable after
  a cut).
- `POST /api/share/uploads/<upload_id>/complete` `{parts: [{n, etag}]}` → the publication: R2 completes, the service
  checks the file as for a copy today, then links it. `DELETE /api/share/uploads/<upload_id>` aborts; a daily job
  aborts sessions past `expires_at`.
- The app uses them only when `features.upload_sessions` is true and the file is over `max_document_bytes` (or is a
  video); otherwise the single requests above stay.

### Sidecar versions (5.3 O)

The sidecar is the JSON of the annotations sent with a picture (`meta.sidecar` of `POST /api/share/exports`), stored
in R2 at `x/<id>.json`. No route serves it yet; every reader to come uses the readers below.

- `schema_version` is a whole number. The service accepts every version from `1` to its own
  `SIDECAR_SCHEMA_VERSION` (today `1`). A higher one is refused with `400 sidecar_too_new` (its `message` says to
  share the picture only); anything else that is not a whole number from 1 (missing, `0`, `"1"`, `1.5`) is
  `400 bad_sidecar`. Under S4 the service always knows the app's version first, so `sidecar_too_new` only happens
  after a rollback.
- The file is stored with its own number, in the file and in `publications.sidecar_version`. It is cleaned (known
  fields only, a redaction keeps only its place), never upgraded on write.
- Readers upgrade when they read: `readSidecar` (`site/src/share.js`) and `sidecarFromWire` (`app/src/lib/cloud.ts`)
  apply the steps of `SIDECAR_UPGRADES` (`n` → `n + 1`) up to the current version. A file without a number is version
  1. A missing step gives nothing rather than a guess. A file newer than the reader (after a rollback) is read as far
  as it can be. Neither reader ever throws.
- An annotation kind the reader does not know is kept: stored as it came, read as `{kind: "generic", original_kind,
  …}` with its place, color and text. A new kind is a new value of an enumeration (S2): this fallback is what makes
  it safe.
- A new version: raise `SIDECAR_SCHEMA_VERSION` on the service first (S4), add its upgrade step to both readers, then
  let the app write it.

### Stripe API version (5.3 M)

- `STRIPE_API_VERSION` in `site/src/billing.js` (`2026-12-16.endive`) is sent as `Stripe-Version` on every request
  to `api.stripe.com` (checkout, portal, customer, subscription, cancel). The account's default version in the
  dashboard has no effect on them.
- The webhook endpoint is created with the same API version (`site/README.md`, step 6). Its version cannot change:
  moving to a new one means a second endpoint, then the switch of `STRIPE_WEBHOOK_SECRET`, then deleting the old one.
- The webhook reads only ids from an event (`id`, `type`, `data.object.mode`, `client_reference_id`,
  `metadata.owner_id`, `customer`, `subscription`, `id`), each as a string or an expanded object, and fetches the
  subscription again with the pinned version. An unknown type, an odd or missing `data.object` is acknowledged
  (`200`) and ignored, so Stripe does not resend it forever; a version other than the pinned one is logged.
- Moving to a newer version: read Stripe's changelog for the fields above, change the constant and the endpoint
  together, run `account.test.js`.

### Public addresses (5.4)

Every form since stage 1, with the status it must answer forever. `site/test/public-addresses.test.js` holds the same
table and checks it on every change; a form is only ever added to it (S7).

| Address | Live picture | Former name | Deleted or expired | Never existed |
| --- | --- | --- | --- | --- |
| `/s/<id>` (page) | `200` | (never changes) | `410` | `404` |
| `/s/<id>.<ext>` (file) | `200`; another known extension `302` to the right one; an unknown one `404` | — | `410` | `404` |
| `/s/<id>/raw` | `302` to the file | — | `410` | `404` |
| `/@<namespace>/<slug>` (page) | `200` | `301` to the current address (former slug after a rename, former namespace after a sign-in merge) | `410` | `404` |
| `/@<namespace>/<slug>.<ext>` | `200` | `301` | `410` | `404` |
| `/@<namespace>/<slug>/raw` | `302` to the file | `301` | `410` | `404` |
| `/@<namespace>` (profile) | `200` (lists nothing) | `301` | — | `404` |
| `/api/share/oembed?url=<page or file>` | `200` (`photo`) | — | `404` | `404`; no `url`: `400` |
| `/api/share/thumb/<id>?e=&s=` (owner's signed address) | `200` (a small WebP, or the file when it cannot be made) | — | `404` | `404`; wrong signature or expired: `404` |
| `/s/<id>.webp?w=640`, `?w=1280`, `?w=1920` (smaller copies for the page's `srcset`, since package 2) | `200` WebP, at most that wide (the file itself when Cloudflare Images cannot make it); another `w` is the plain file form | (never changes) | `410` | `404` |
| `/s/<id>.jpg?w=1200` (link preview for `og:image` and `twitter:image`, since package 2) | `200` JPEG, at most 1200 × 2400 (the file itself when it cannot be made) | (never changes) | `410` | `404` |

Pages and files answer `GET` and `HEAD`; another method `405`. Every public request reads the publication's status
first, so a deletion is `410` everywhere at once.

The smaller copies are one family under the permanent file form, reviewed as permanent (S7): only the `w` values above
mean a copy, and only with `.webp` (page widths) or `.jpg` (preview) on `/s/<id>`. The raw address keeps serving the
exact bytes, with or without a query; the slug form takes no `w`. The copies are made from the served rendition (a Free
picture keeps its strip), are never views and never move the expiry. Link-preview robots (Slack, X, Facebook, Discord,
WhatsApp, Telegram, LinkedIn, Skype and Teams, search engines…) are not counted on the page or the file either.

### Not part of the contract

- `/library` and its routes (`/library/sign-in`, `/library/confirm`, `/library/action`, `/library/document`,
  `/library/open`; no `/library/api/*` exists yet, and any added later is in this list too): the web library talks to
  its own Worker with a session cookie (`__Host-sc_library`). Page and Worker ship together, so they change freely.
  The app gets its link from `POST /api/account/web-link` (part of the contract) and never builds it, so
  `/library/open` can change. `/library/confirm` is in mails: it keeps answering for as long as a mailed link works.
- `/account/confirm`, `/account/done`, `/account/cancelled`, `/account/mail?u=<token>` (the unsubscribe link of the
  optional mails, also the `List-Unsubscribe` address, which takes the RFC 8058 one-click POST) and
  `/library/portal` (the "Update your card" and "Manage subscription" link of the billing mails): pages for a browser.
  Their addresses are in mails, so they must keep answering, but their content is free. An unsubscribe token never
  expires.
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
- [ ] The migration works with the previous Worker (S8): `cd site && npm run rollback-check -- origin/main` runs the
      Worker of `main` on this branch's migrations.
- [ ] App side: unknown fields ignored, defaults for every non-identity field, no address built, no figure in a
      string, `message` and `Retry-After` honored (C1–C6).
- [ ] `site/openapi.json` is updated (5.3 L): a new route, field, status or error code is in it (`npm test` in `site/`
      fails on a route missing on either side, and on an answer that does not match it).
- [ ] A new request of the app, or a field it starts reading, is recorded in `site/test/contract/unreleased/`.
- [ ] The fixtures of every released version still pass (`site/test/contract/<version>/`, never edited).
- [ ] A new public address form has its rows in `site/test/public-addresses.test.js` and in section 6.

### Release step: freeze the fixtures

At each release with cloud code, the requests that version sends and the answers it needs are frozen: copy
`site/test/contract/unreleased/` to `site/test/contract/<version>/`. The Worker tests (`npm test` in `site/`) replay
every recorded version on every change. A frozen folder is never edited. The step is in `docs/release-checklist.md`
(section 2) with the other release steps; how fixtures are written and replayed: `site/test/contract/README.md`.

## 8. Open points (proposed, to confirm by the owner)

- **Tags are known by their name** (decided by the owner, 19 December 2026). URLs use the name:
  `PATCH /api/share/tags/<name>`, `DELETE /api/share/tags/<name>`, `?tag=<name>`. Permanent rules: the name is
  percent-encoded in a path or query (the app and the service never build it by hand); names are compared without
  case after Unicode NFC normalization; leading and trailing spaces are trimmed; a name has a maximum length from
  `GET /api/share/config`. A rename is `PATCH` on the old name, and the old name is not kept as an alias.
- **`POST /api/share/exports/batch` has a maximum size** (built in 1.3): `limits.batch_max` in
  `GET /api/share/config` (500 ids), and `413 too_large` above it. The app splits a larger selection into several
  requests.
