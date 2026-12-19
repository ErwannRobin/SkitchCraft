# Contract fixtures

What each released app sends to the service and what it needs back (issue #287, 5.4). `site/test/contract.test.js`
replays every version folder against the Worker, with the fakes of `src/share.fakes.js`, on every `npm test`. The
prose rules are in `docs/cloud-compatibility.md`; the reference of the API is `site/openapi.json`.

```
contract/
  harness.js        the replay: builds the requests, runs the Worker, checks the answers
  unreleased/       what the next release sends: edit it freely until that release
  0.3.0/ …          one folder per released version: frozen, never edited
  future/           answers of a later service, read by the app's tests (Rust and TypeScript)
```

## A fixture

One JSON file is one scenario on a fresh service. `about` says what it records; `env` sets Worker variables
(`SHARE_LIMITS`, `MIN_APP_VERSION`…) or `"stripe": true` for a fake Stripe; `include` runs the steps of other fixtures of
the same folder first (`sign-in.json`). Each step:

- `request`: `method`, `path`, `headers` (those the app sends: `Authorization`, `User-Agent`, `Accept-Language`), and a
  body: `json`, `file` (a raw body with its length, named as below), `multipart` (parts with `json`, `text` or `file`: `png 40x30` makes a real PNG of that size, another
  size is another picture; `skitchcraft-document` the smallest editable copy the service takes) or `text`.
- `expect`: `status`, `headers` and `body`, holding only what the app reads. A value is matched as it is; `"<string>"`,
  `"<integer|null>"`… match a type; `"~regex"` a string; an object matches the keys it names (others may be there); a
  list matches at least its items, in order; `{"$items": n}` a list of exactly n items. So an answer with more fields
  still passes: additive changes are allowed (S1), removing or retyping a field is not.
- `save`: values of the answer kept for later steps (`{"id": "id"}`), used as `{{id}}` in paths, bodies and
  expectations. `{{device_key}}` and `{{other_key}}` are two device keys; `{{mail.code}}` is the code of the last
  sign-in mail and `{{mail.wrong_code}}` a code that is not it.
- `advance`: seconds that pass after the step.

Every JSON answer is also checked against `site/openapi.json`.

## Recording

Fixtures are written from the app's code, request by request: `app/src-tauri/src/publish.rs`, `cloud_account.rs`,
`cloud_library.rs` (paths, methods, headers, bodies) and the fields `app/src/lib/cloud.ts` and the Rust readers use.
When the app starts sending a new request or reading a new field, add it to `unreleased/` in the same pull request.

`publish-full-sync.json` records the upload shape of 5.3 N (mission 1.6): the picture alone in the form, then the
editable copy as the raw body of `PUT /api/share/exports/<id>/document`.

## Freezing a version (release checklist)

At each release with cloud code (`docs/release-checklist.md`):

1. Copy `unreleased/` to `<version>/` (for example `0.3.0/`).
2. In the copy, set the version of `User-Agent` to the released one.
3. Commit the copy. From then on it is never edited: a frozen fixture that fails means the service broke a released
   app. Fix the service, not the fixture. Only a version retired by `min_app_version` (docs/cloud-compatibility.md,
   section 5) may have its folder deleted.

`unreleased/` stays and goes on following the code.

## Future answers

`future/*.json` are answers of a later service: extra fields, unknown enumeration values, missing optional fields, odd
types. Each holds `about` (with the readers it tests), `answer`, and what its test needs besides (`status`, `ids`…).
The Rust tests read them with `future_sample!` (`app/src-tauri/src/lib.rs`), the TypeScript tests with
`import.meta.glob` (`app/src/lib/cloud.test.ts`), so the service's samples and both readers of the app stay the same.

## Also kept forever

- `site/test/public-addresses.test.js`: every public address form since stage 1 with its expected status.
- `site/test/openapi.test.js`: the routes of the Worker and of `site/openapi.json` agree.
- `npm run rollback-check -- <ref>`: the Worker of `<ref>` passes its own tests on this checkout's migrations (S8).
