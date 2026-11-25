# SkitchCraft site

A one-page teaser for the private beta, plus the small backend behind its e-mail form.

- `public/` is the static page (HTML, CSS, JS modules, images, fonts, and `_headers` with the security headers). No
  build step.
  - `theme.js` picks light or dark before the first paint; `styles.css` holds the page's colours for both.
  - `app-ui.css` is generated from the app's own CSS (see below); `demos.css` lays the demos out around it.
  - `icons.js`, `ink.js`, `window.js` are the app's icons, its annotation drawing and its window markup, ported by hand.
  - `demo.js` is the annotation demo (simple and advanced mode), `studio.js` the recording demo, `app.js` the rest.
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

## Keeping the page like the app

- `npm run app-css` rewrites `public/app-ui.css` from `app/src`, scoped to `.sc`. Run it when the app's look changes.
- `public/img/shot-<scene>-<light|dark>.jpg` are screenshots of the app on the browser mock (see
  `scripts/screenshots`), 1760 x 1100. Each scene exists in both themes: the page shows the one it is in.
- `public/img/og.jpg` is the link preview (`og:image`). Its source is `og/card.html`, which uses the page's own styles
  and `og/app.jpg`, the app with its stickers panel open (the `preview` scene of `scripts/screenshots`).
  `npm run og-image` renders it again (needs Chrome; set `CHROME=/path/to/chrome` if it is not found).

## One-time setup

1. `npx wrangler login`
2. The KV namespace already exists (titled `SC_WAITLIST`) and its `id` is in `wrangler.jsonc`. To use another account,
   run `npx wrangler kv namespace create SC_WAITLIST` and replace the `id` by hand. Keep `"binding": "WAITLIST"`: it is
   the name the Worker and the export script use, whatever the namespace is called.

## Deploy

```sh
make site-deploy   # from the repository root: runs the tests, then `npm run deploy`
```

Then attach your domain in the Cloudflare dashboard (Workers & Pages, `skitchcraft-site`, Settings, Domains).

## Export the list

```sh
make site-export                     # from the repository root: writes site/waitlist.csv (git-ignored)
npm run -s export                    # from site/: prints the CSV; -s keeps npm's own lines out of it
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
