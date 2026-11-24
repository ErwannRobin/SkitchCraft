# SkitchCraft site

A one-page teaser for the private beta, plus the small backend behind its e-mail form.

- `public/` is the static page (HTML, CSS, JS, images, fonts, and `_headers` with the security headers).
- `src/worker.js` is a Cloudflare Worker. It serves `public/` and handles `POST /api/waitlist`, which stores
  sign-ups in Workers KV. It has no dependencies and no build step.
- `scripts/export-waitlist.mjs` prints the collected addresses as CSV.

## Preview locally

```sh
npm install
npx wrangler dev
```

Open the URL it prints. The form works locally and writes to a local KV store. You can also open `public/` with any
static server, but the form then fails because there is no `/api/waitlist`.

## One-time setup

1. `npx wrangler login`
2. `npx wrangler kv namespace create WAITLIST`
3. Paste the `id` it prints into `wrangler.jsonc` (replace `REPLACE_WITH_KV_NAMESPACE_ID`).

## Deploy

```sh
npm run deploy
```

Then attach your domain in the Cloudflare dashboard (Workers & Pages, `skitchcraft-site`, Settings, Domains).

## Export the list

```sh
npm run export > waitlist.csv
```

Columns: `email,platform,locale,country,source,createdAt`. It reads the remote namespace, so you must be logged in.
Keep that file private.

## Tests

```sh
npm test
```

## API

`POST /api/waitlist`, `Content-Type: application/json`, body at most 2 KB:

```json
{ "email": "you@example.com", "platform": "macos", "source": "hero", "locale": "en", "website": "" }
```

- `platform` is `macos`, `windows`, `linux` or `unknown` (anything else is stored as `unknown`).
- `source` and `locale` are cut to 32 characters and limited to letters, digits, `_` and `-`.
- `website` is a honeypot: leave it empty. If it is filled, the response looks like a success and nothing is stored.
- Responses: `200 {"ok":true}`, `400 {"error":"bad_request"}` (not JSON), `400 {"error":"invalid_email"}`,
  `403 {"error":"forbidden"}` (the `Origin` host differs from the site), `405` (with `Allow: POST`),
  `413` (body too large), `500 {"error":"unavailable"}` (storage failed).
- Sending the same address twice keeps the first record and still returns `ok`, so the list cannot be probed.
- Records are stored under `email:<lowercased address>` as JSON.

## Before going public

- Add Cloudflare Turnstile or a rate-limiting rule on `/api/waitlist`. The honeypot and the origin check only stop
  naive bots.
- Add a privacy notice and link it from the form (you are storing e-mail addresses and the visitor's country).
- To host the page somewhere else, change the form's `data-endpoint` attribute in `public/index.html` to the full URL
  of the API. A cross-origin endpoint must then accept that origin; this Worker does not (it only allows its own host).
