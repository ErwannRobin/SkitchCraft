# SkitchCraft site

A one-page site for the public beta, with the download buttons, plus the small backend behind it.

- `public/` is the static page (HTML, CSS, JS modules, images, fonts, and `_headers` with the security headers). No
  build step.
  - `theme.js` picks light or dark before the first paint; `styles.css` holds the page's colors for both.
  - `app-ui.css` is generated from the app's own CSS (see below); `demos.css` lays the demos out around it.
  - `icons.js`, `ink.js`, `window.js` are the app's icons, its annotation drawing and its window markup, ported by hand.
  - `legal.js` drives the header of the privacy policy, the feedback page and the page not found (theme, language list), which copy
    the home page's header as it is; a test keeps them in step.
  - `feedback.html` (with `feedback-page.js`, `feedback-link.js` and `feedback.css`) is the feedback page: the app's
    "Send feedback" sheet on the site, with the app's look (`app-ui.css` and the sheet's rules ported by hand in
    `feedback.css`). It posts to `/api/feedback`. The app's "Continue in your browser" opens it with the draft and the
    diagnostics in the address's fragment (`#feedback=…`, see `feedback-link.js`); the page keeps them in session
    storage and takes the fragment out of the address. Opened directly, it attaches the browser's name and system.
  - `linux.html` (with `linux.js`, `linux-pick.js` and `linux.css`) is the Linux download page, `/linux`: it picks the processor (`?arch=arm64`, else guessed from the browser: Chromium's client hints, Firefox's
    user agent), recommends the AppImage, offers the `.deb`, `.rpm` and Flatpak, and shows the command that installs
    each file (names from `/download/latest.json`), the install script's command, and a prompt to paste into an AI
    agent that can run commands. Packages not published for that processor are marked so. Its
    `?src=` tag goes along to the downloads (default `linux-page`).
  - `install.sh` is the Linux install script, `curl -fsSL https://skitchcraft.com/install.sh | sh`: it reads the
    processor (`uname -m`) and the system's package tools, then installs the `.deb` (apt) or the `.rpm` (dnf, zypper,
    yum) with sudo, or else the AppImage in `~/.local/bin` with a menu entry. `--appimage`, `--deb`, `--rpm`,
    `--flatpak` force a package; `--dry-run` only says what it would do. Its downloads are tagged `install-script`.
    `src/linux-pick.test.js` runs it with stand-in commands. `_headers` serves it as plain text.
  - `cloud.html` is `/cloud`, the product page of SkitchCraft Cloud (its address is permanent: the app holds it as
    `CLOUD_URL`), with the rules of sharing at `/cloud#rules`; `cloud/pricing.html` is `/cloud/pricing` (`/pricing`, written in released apps,
    redirects there: `_redirects`); `terms.html` is `/terms`,
    the terms of the service and its paid plans. `cloud-site.js` draws the plans and the figures of `/cloud` and
    `/cloud/pricing` from `GET /api/share/config` with `plans.js` (no DOM, tested in `src/pricing.test.js`); without a script
    the pages keep plain cards that name no figure. Their look is `cloud-site.css`.
    **Not announced yet**: both pages are `noindex`, out of the sitemap, and answer at their address (the app opens
    them), but every link to them, and the home page's Cloud section, has the class `admin-only`. It shows only after
    a visit to `/admin/` signed in: the Worker then sets the cookie `sc-admin`, a hint that opens nothing, which
    `theme.js` reads. To announce them: remove `admin-only` and the `noindex` tags, take them out of `UNLISTED` in
    `scripts/i18n.mjs`, and put them back in `llms.txt`.
  - `compare.html`, `changelog.html` and `faq.html` (with `pages.css`) are written in every language like the others.
    On `/<code>/changelog` the Worker takes the release notes of that language and its own words from the page's
    `<template id="cl-words">`; issue titles stay as written on GitHub. `/compare` names other
    apps but never links to them (a test checks it); check its claims against their public pages, and update its date,
    when they change. The structured data of `/faq` repeats
    its questions (a test checks it).
  - `/changelog` is filled by the Worker (`src/changelog.js`), with no deploy: the releases from the bucket's notes, and
    the open issues of the repository by number of 👍, both kept ten minutes in KV. An issue shows when it has the label
    `enhancement` or `bug` and a maintainer wrote it; one from the feedback form or from somebody else also needs
    `user-suggestion`. The label `internal` keeps an issue out.
    Pull request previews have an empty bucket: their workflow writes both lists to
    `public/changelog-preview.json` (`scripts/changelog-file.mjs`, git-ignored).
  - The home page's "On this page" pill lists its sections (`data-toc` in `index.html` and `app.js`): add a new
    section there too.
  - `nav.js` opens the header's menu on narrow screens and marks the current page.
  - `palette.js` (with `palette.css`) is the command palette (⌘K, Ctrl+K elsewhere). The home page gives it its own
    commands (`app.js`); every other page has those of `site-palette.js`, which `legal.js` loads, and the share pages
    at the first ⌘K (`share-header.js`). Add a new public page there.
  - `404.html` is the page not found. Cloudflare serves the nearest `404.html` for any missing address
    (`not_found_handling` in `wrangler.jsonc`), so `/fr/nothing` gets `/fr/404.html`. Every link and file in it is
    absolute, and it is marked `noindex` and left out of the sitemap.
  - The home page has a download button per system, in the hero (`?src=hero`) and at the bottom (`?src=footer`);
    `app.js` guesses the visitor's system from the browser and puts its button first, in pink (on a phone, the order
    stays). Linux leads to `/linux`. Below the bottom buttons, an e-mail form asks for one e-mail when version 1.0 is out
    (`POST /api/waitlist`).
  - Below the hero's download buttons, a "Star on GitHub" link goes through `/github?src=hero` (`src/clicks.js`): the
    Worker counts the click like a download (Workers KV, `click:` keys, once per address and day, the address hashed)
    and redirects to the repository. The admin home page shows the count.
  - `demo.js` is the annotation demo (simple and advanced mode), `studio.js` the recording demo, `hide.js` the redact
    tools demo (pixelate or blend, rectangle or circle), `app.js` the rest.
  - Under the annotation demo, the replay button draws the first marks again, and "Screenshot" saves the whole window
    as it looks (mode, tool, panel, menus) as a PNG at twice its size, with its shadow: the page doubles as a screenshot
    generator for the app. The window is drawn by `vendor/html-to-image.js` ([html-to-image](https://github.com/bubkoo/html-to-image)
    1.11.13, MIT, vendored because the CSP allows no other script origin), loaded on the first use.
- `src/worker.js` is a Cloudflare Worker. It serves `public/` and handles the API. It has no dependencies and no
  build step.
  - `POST /api/waitlist` stores the addresses of the e-mail form (one e-mail for 1.0) in Workers KV.
  - `POST /api/feedback` (`src/feedback.js`) takes the messages sent from the app and from the feedback page. Bug
    reports, crash reports and ideas become GitHub issues (`src/github.js`); praise and "other" are stored in the same
    namespace under `feedback:` keys, and so are the screenshots, under `feedback-shot:` keys.
  - `GET /api/feedback/screenshot/<time>:<uuid>.<jpg|png>` (`src/feedback.js`) serves a screenshot publicly, so the
    GitHub issue it belongs to can show it.
  - `GET /download/*` (`src/downloads.js`) serves the builds and the update manifest from the R2 bucket
    `skitchcraft-releases`, and counts each download in KV under `download:` keys. See [`docs/beta.md`](../docs/beta.md).
  - `src/agents.js` makes the page readable by AI agents (see [Agents](#agents)).
  - `GET /admin/` (`src/admin.js`, with `public/admin/`) is the admin page: the waitlist, the feedback, the
    downloads and the releases, behind a password (see [Admin page](#admin-page)).
- `scripts/export-waitlist.mjs` prints the collected addresses as CSV; `scripts/export-feedback.mjs` the feedback.
- `scripts/disposable-domains.mjs` rewrites `src/disposable-domains.js`, the throwaway e-mail domains the waitlist
  refuses.

## Preview locally

```sh
make site-preview   # from the repository root; or `npm install && npm run dev` here
```

Open the URL it prints. The form works locally and writes to a local KV store. You can also open `public/` with any
static server (after `npm run i18n` for the other languages), but the form then fails because there is no
`/api/waitlist`.

## Keeping the page like the app

- `npm run app-css` rewrites `public/app-ui.css` from `app/src`, scoped to `.sc`. Run it when the app's look changes.
- `public/img/shot-<scene>-<light|dark>.jpg` are screenshots of the app on the browser mock (see
  `scripts/screenshots`), 1760 x 1100. Each scene exists in both themes: the page shows the one it is in.
- `public/img/og.jpg` is the link preview (`og:image`), and `public/img/og-<code>.jpg` the same in each other language
  (`npm run i18n` points each page's `og:image` and `twitter:image` to its own). Their source is `og/card.html`, which
  uses the page's own styles, takes the language from `?lang=<code>`, and shows `og/app.jpg` (`og/app-<code>.jpg`), the
  app in that language with its stickers panel open (the `preview` scene of `scripts/screenshots`). Its texts are keys
  of `public/locales/`, like the page's; a language longer than English shrinks them to fit.
  `npm run og-image [code…]` renders them again (needs Chrome; set `CHROME=/path/to/chrome` if it is not found). Run it
  after changing the card or one of its texts.
- `public/img/og.mp4` (`og-<code>.mp4`) is the animated link preview of the home page (`og:video`), which Messages
  plays by itself in place of the picture: 7 s, 1200 x 630, H.264, no sound, a loop that starts and ends on the finished
  picture. Its source is `og/video.html`, whose words are keys of `public/locales/`, and which draws its marks with
  `public/ink.js` and the motion kit of `promo/lib`. `npm run og-video [code…]` renders it (needs Chrome, as above, and
  ffmpeg). Apple's rules are in
  [TN3156](https://developer.apple.com/documentation/technotes/tn3156-create-rich-previews-for-messages): 10 MB at most
  for all of a preview's files, and little text. `src/video.js` answers players that ask for a part of the file.
- `og/demo.html` is the link preview of the browser demo (`https://skitchcraft.app`), in English only, with the same
  styles and screenshot. `npm run og-image demo` renders it to `scripts/demo/og.jpg`, which `scripts/demo/build.mjs`
  publishes as the demo's `og.jpg` (its `og:` and `twitter:` tags are in that script).

## Languages

The site exists in the app's 20 languages: English at `/`, the others at `/<code>/` (`/fr/`, `/ja/`…). The privacy policy,
the feedback page and the Linux downloads follow the same pattern (`/privacy`, `/fr/privacy`, `/feedback`, `/fr/linux`…).

- `public/index.html` is the English page and the source of all the others; `public/privacy.html` (the English
  privacy policy), `public/feedback.html` (the feedback page), `public/linux.html` (the Linux downloads) and `public/404.html` (the page not found) are translated the same way (the list is `PAGES` in `scripts/i18n.mjs`). Every visible text is in an element marked
  `data-i18n` (its inner HTML is the key), or in an attribute that is translated as a whole (`alt`, `aria-label`,
  `title`, `placeholder`, `data-alt`, `data-cap`, and the description, `og:` and `twitter:` texts).
- Texts made by the scripts go through `t('English text')` from `public/i18n.js`, which reads the page's `<html lang>`.
  A text kept in English in the code (a color name, an id) is marked with `key('…')` and shown with `t()`.
- `public/locales/<code>.js` maps each English text to its translation; `public/locales/index.js` lists the languages
  (`RTL` holds the right-to-left ones: the page turns, the app's window does not).
- `npm run i18n` writes `public/<code>/index.html`, `privacy.html`, `feedback.html`, `linux.html` and `404.html` (git-ignored). `npm run dev` and `npm run deploy` run it first. It
  stops on any text that is not marked, or not translated in every language.
- `public/lang.js` sends a visitor of an English page (`/`, `/privacy`, `/feedback`, `/linux`, `/cloud`, `/cloud/pricing`, `/terms`, `/assets`) to the same
  page in the browser's language when the site has it (`/fr/privacy`…), keeping the query and the fragment. A language
  picked in the header (the globe) is kept and wins, English included. The page not found does the same at any address
  (`data-lost` on its script): `/nothing` leads to `/fr/nothing`, which gets `/fr/404.html`. `npm run i18n` marks the page's own language there and writes `public/sitemap.xml`.
- `npm test` checks that every locale file has exactly the page's keys, with the same `{placeholders}` and markup.

To add a text: write it in English (marked, or through `t()`), add its translation to every file of `public/locales/`,
then `npm run i18n`. The sample contract of the PDF demo holds a typo: `invocie` is translated as a misspelling in each
language, and must appear in its line.

## Agents

What lets AI agents read the site and use its API (checked by Cloudflare's Agent Readiness scan,
[isitagentready.com](https://isitagentready.com)):

- `public/robots.txt` holds [Content Signals](https://contentsignals.org) (`Content-Signal: search=yes, ai-input=yes,
  ai-train=yes`) and a group for the AI crawlers. A crawler named in a group reads only that group: keep the rules of
  both groups the same.
- `public/index.md` is the home page in Markdown (English only). The Worker answers `/` and `/<code>/` with it when the
  request's `Accept` names `text/markdown`; browsers still get the HTML. Update it when the page's text changes.
- Those pages carry a `Link` header naming the Markdown, `/.well-known/api-catalog`, `/openapi.json` and `/llms.txt`,
  and `Vary: Accept`.
- `/.well-known/api-catalog` (an [RFC 9727](https://www.rfc-editor.org/rfc/rfc9727) linkset, made by the Worker) points
  to `public/openapi.json`, which describes `POST /api/waitlist`, `GET /download/{target}` and
  `GET /download/latest.json`. A test keeps its targets the same as the Worker's.
- `public/llms.txt` is a short guide for agents.

The browser demo (`https://skitchcraft.app`, on GitHub Pages) gets its own `robots.txt` (same rules), `sitemap.xml`,
`llms.txt` and `index.md` from `scripts/demo/build.mjs`. GitHub Pages sets the headers itself, so the demo cannot send
a `Link` header nor answer `Accept: text/markdown`; its page names `index.md` in a `<link rel="alternate">` instead.

Because the Worker now runs for the pages, every page view is a Worker request (and is in Workers Logs).

## One-time setup

1. `npx wrangler login`
2. Create the R2 bucket for the beta builds before the first deploy (deploying fails without it):
   `npx wrangler r2 bucket create skitchcraft-releases`.
3. The KV namespace already exists (titled `SC_WAITLIST`) and its `id` is in `wrangler.jsonc`. To use another account,
   run `npx wrangler kv namespace create SC_WAITLIST` and replace the `id` by hand. Keep `"binding": "WAITLIST"`: it is
   the name the Worker and the export script use, whatever the namespace is called.
4. For the feedback issues, make a fine-grained personal access token limited to the repository named by `GITHUB_REPO`
   in `wrangler.jsonc`, with the "Issues: Read and write" permission, and store it:
   `npx wrangler secret put GITHUB_TOKEN`. Without it, bug reports, crashes and ideas are stored in KV like the rest.
5. Shared pictures (SkitchCraft Cloud, `src/share*.js`): `npx wrangler r2 bucket create skitchcraft-share` (and
   `skitchcraft-share-preview`), create the D1 databases the same way (`npx wrangler d1 create skitchcraft-share`, and
   `skitchcraft-share-preview`) and put their ids in `wrangler.jsonc` (previews fail without one), then `npx wrangler d1 migrations apply skitchcraft-share --remote`. After that, the
   deploy workflow (`.github/workflows/site.yml`) applies new migrations of `migrations/` to production before each
   deploy: its `CLOUDFLARE_API_TOKEN` needs the D1 Edit permission. Set the salt of the hashed
   addresses: `npx wrangler secret put SHARE_SALT` (any long random text; set it for previews too). Without it the share
   API answers 503. For `wrangler dev`, put `SHARE_SALT=…` in `site/.dev.vars` (ignored by Git). Optional:
   `SHARE_LIMITS` (a JSON object overriding the limits in `src/share.js`), `SHARE_DISABLED=1` (refuses new uploads),
   `MIN_APP_VERSION` (e.g. `0.3.0`: older apps get `426 upgrade_required`, `src/client.js`; unset: no gate) and
   `APP_STORE_URL` (where that answer sends the Mac App Store build; else the site).
   The apps read every limit, plan, price and address from `GET /api/share/config` (`src/cloud-config.js`; public,
   cached 5 minutes), so changing one of these variables reaches released apps with no update. Optional there:
   `STATUS_URL` (the outside status page, `urls.status`; unset: null) and `NOTICES`, a JSON list of messages shown in
   every app (and in the account answer):
   `[{"id":"maint-0412","level":"warning","text":{"en":"Maintenance tonight.","fr":"Maintenance ce soir."},"action":{"label":"Details","url":"https://…"},"plans":["free"]}]`.
   `level` is `info`, `warning` or `error` (an app shows any other value as `info`); `text` and the action's `label` are
   a string or a map by language (else English); `action.url` must be `https://`; `plans` (optional) limits a notice to
   accounts on those plans (such notices are not in the configuration). Change the `id` to show a notice again.
   Add Cloudflare rate limiting rules in the dashboard (per address): on `/s/*` and `/@*`, and on `/api/share/`.
   They are a second fence: the Worker has its own limits (uploads and sign-in mails counted in the database, in one
   statement each; unknown addresses, `MISS_LIMIT` in `wrangler.jsonc`, 100 a minute per address, then `429` for a
   minute).
6. SkitchCraft Cloud accounts and Pro (stage 2: `src/account.js`, `src/share-plans.js`, `src/billing.js`; migration
   `0002_accounts.sql`, applied by the deploy workflow):
   - **Sign-in e-mails** use Cloudflare Email Service (binding `EMAIL` in `wrangler.jsonc`). Set up sending for the
     domain in the dashboard (Email, Email Sending) and, if the sender is not `account@skitchcraft.com`, set the
     variable `MAIL_FROM`. Without the binding, sign-in answers 503. For `wrangler dev`, `ACCOUNT_DEV_LINKS=1` in
     `site/.dev.vars` answers the link to the app instead of mailing it (only on localhost).
   - **The strip** under Free pictures is drawn by Cloudflare Images (binding `IMAGES`; Images must be enabled on the
     account). Without it, or when it fails, pictures are served without the strip and the daily job tries again.
     `SHARE_WATERMARK=off` turns the strip off (and the daily job removes it).
   - **Stripe** (live mode; previews use test mode, see Previews): make a product "SkitchCraft Pro" with a monthly and a
     yearly price, then set the secrets `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET` and the variables `STRIPE_PRICE_MONTH`, `STRIPE_PRICE_YEAR` (price
     ids). Add a webhook endpoint `https://skitchcraft.com/api/stripe/webhook` for `checkout.session.completed` and
     `customer.subscription.created`, `.updated`, `.deleted`, with its **API version set to the one in
     `STRIPE_API_VERSION` (`src/billing.js`, today `2026-12-16.endive`)**: in the dashboard (Developers, Webhooks, Add
     destination) pick that version in the "API version" list, or create it with
     `stripe webhook_endpoints create --url … --api-version 2026-12-16.endive --enabled-events …`. An endpoint's version
     cannot be changed afterwards: to move to a newer version, add a second endpoint with it, switch the secret, then
     delete the old one. Every API request already sends `Stripe-Version`, so the account's default version does not
     matter. Turn on the customer portal (Settings, Billing, Customer
     portal) with cancel and plan changes. Optional: `STRIPE_TAX=1` (Stripe Tax computes VAT at checkout; set up Stripe
     Tax first) and `PRO_PRICES` (what the app shows on its buttons: `{"month":"€3.99","year":"€39"}`, or per
     currency `{"eur":{"month":"€3.99","year":"€39"},"usd":{"month":"$4.99","year":"$49"}}`). With a `usd` entry,
     buyers in the United States and other dollar countries (Cloudflare's country of the request) see dollars and
     Checkout charges dollars: both Stripe prices need a USD currency option first. A customer who already paid in one
     currency keeps it. The product needs a tax code when Stripe's Managed Payments is on. Without the four values, the
     app offers no purchase; Pro can still be given from the admin page.
   - **Studio** (a third plan: everything in Pro with 500 GB): listed in the configuration but not offered until it can
     be bought. Add a monthly and a yearly price to a "SkitchCraft Studio" product, then set `STRIPE_PRICE_STUDIO_MONTH`
     and `STRIPE_PRICE_STUDIO_YEAR`; `STUDIO_PRICES` is what the app shows (same shape as `PRO_PRICES`; default
     `{"month":"€9.99","year":"€99"}`). Checkout takes `{"interval":"year","plan":"studio"}`; without `plan` it is Pro.
     A paid account changes plan in the customer portal (add the Studio prices to its plan changes).
7. Full sync and the web library (`src/library.js`; migration `0003_library.sql`, applied by the deploy workflow). Nothing
   else to set up: the library uses the `EMAIL` binding of step 6 for its sign-in mails, and `ACCOUNT_DEV_LINKS=1`
   also shows its sign-in link on localhost.
8. Health and indicators for the outside status page (`src/health.js`; migration `0007_health.sql`, applied by the deploy
   workflow). `GET /api/health` (and `HEAD`) works with no set-up: `200` when the database and the storage answer,
   `503` when one does not; point the monitor at it. `GET /api/status` serves indicators over 1 hour, 24 hours and 30
   days once measuring is set up: the Worker writes one data point per cloud request to the Analytics Engine dataset
   `skitchcraft_requests` (binding `METRICS`, created on the first write), and a cron every five minutes reads it back.
   Make an API token with **Account Analytics: Read**, then `npx wrangler secret put CF_ANALYTICS_TOKEN` and
   `npx wrangler secret put CF_ACCOUNT_ID` (the account id of the dashboard). Without them `/api/status` answers
   `measured: false`. `STATUS_TOKEN` (a secret, any long random text) lets the status page read the counts and volumes
   with `Authorization: Bearer <token>`. Both routes allow 60 calls a minute per address (`HEALTH_LIMIT` in
   `wrangler.jsonc`). Put the status page's address in `STATUS_URL` (step 5) so the apps link to it. The admin page's
   Cloud tab shows the same health with each part's last failure.
9. Mails of SkitchCraft Cloud (`src/messages.js`, `src/mails.js`; migration `0008_messages.sql`, applied by the deploy
   workflow). Nothing else to set up: they use the `EMAIL` binding and `MAIL_FROM` of step 6, and the daily job (03:17
   UTC) sends the expiry and grace reminders. The welcome, storage and billing mails follow the sign-in, the shares
   and the Stripe webhook. Each is sent once (`mails_sent`), in the language of the account's last sign-in. The expiry
   and storage reminders carry a one-click unsubscribe (`List-Unsubscribe`, signed with `SHARE_SALT`); the account
   page of the web library turns them off or on. Without `EMAIL`, no mail is sent and nothing fails.

## Deploy

```sh
make site-deploy   # from the repository root: runs the tests, then `npm run deploy`
```

Then attach your domain in the Cloudflare dashboard (Workers & Pages, `skitchcraft-site`, Settings, Domains).

### Automatic deploy

`.github/workflows/site.yml` runs the tests and `npm run i18n` on every pull request that touches `site/` (README
files aside), and deploys when such a change lands on `main`. It can also be started by hand (Actions, Site, Run
workflow). It needs, in Settings, Secrets and variables, Actions:

- the repository secret `CLOUDFLARE_API_TOKEN`: an API token made from the "Edit Cloudflare Workers" template (it can
  deploy the Worker and use the KV namespace), limited to your account.
- the repository variable `CLOUDFLARE_ACCOUNT_ID`: shown on the account's Workers & Pages overview. It identifies the
  account but grants nothing, so it does not need to be a secret.

The deploy job runs in the `site` environment, where you can add a required reviewer if you want to approve each
deploy.

## Previews

A pull request that touches `site/` gets its own preview on Cloudflare (`.github/workflows/preview-site.yml`,
[Worker Previews](https://developers.cloudflare.com/workers/previews/)); one that touches the app gets the app on its
browser mock (`preview-app.yml`, configured in `app/wrangler.jsonc`). A comment on the pull request lists its links in a table
(for the site, also its admin page) and says when the deploy failed; the address is also behind the "View deployment"
button; the preview is deleted when the pull request closes. Forks and Dependabot get none.

- Preview addresses are public.
- The site's preview takes its bindings from `previews` in `wrangler.jsonc` only: its own KV namespace
  (`SC_WAITLIST_PREVIEW`) and R2 bucket (`skitchcraft-releases-preview`, empty, so downloads answer 404). Add a
  binding there when you add one at the top.
- Previews also send sign-in e-mails (`send_email` in `previews`, same sender as production).
- Previews use Stripe in test mode: the test price ids are in `previews.vars`, and the test secrets are set once on the
  Preview base config: `npx wrangler preview base-config secret put STRIPE_SECRET_KEY` (an `sk_test_…` key), then
  `STRIPE_WEBHOOK_SECRET`. Stripe's test webhook cannot know each preview's address: to have a test purchase turn the
  account Pro on a preview, forward the events with the Stripe CLI
  (`stripe listen --forward-to <preview address>/api/stripe/webhook`) and put the secret it prints as the preview's
  `STRIPE_WEBHOOK_SECRET` (`npx wrangler preview secret put STRIPE_WEBHOOK_SECRET --name pr-<number>`).
- The one secret of the previews is `ADMIN_PASSWORD`, so `/admin` works on them. It is set once, on the Preview base
  config: `npx wrangler preview base-config secret put ADMIN_PASSWORD`. Only previews created afterwards get it; for
  one that already exists, `npx wrangler preview secret put ADMIN_PASSWORD --name pr-<number>`. Use another password
  than production's: a preview is public and runs the code of its pull request. Without `GITHUB_TOKEN`, feedback opens
  no GitHub issue.
  Shared pictures use `skitchcraft-share-preview` (R2) and the D1 database `skitchcraft-share-preview`; apply the
  migrations to it once: `npx wrangler d1 migrations apply skitchcraft-share-preview --remote --config wrangler.d1-preview.jsonc`.
- Vercel deploys nothing (`git.deploymentEnabled` in the `vercel.json` files).

## Export the list

```sh
make site-export                     # from the repository root: writes site/waitlist.csv (git-ignored)
npm run -s export                    # from site/: prints the CSV; -s keeps npm's own lines out of it
```

Columns: `email,platform,locale,country,source,createdAt`. It reads the remote namespace, so you must be logged in.
Keep that file private.

## Admin page

`https://<site>/admin/` opens on Home: installs, sign-ups, open feedback and shared pictures (7 days against the 7
before, with 30-day sparklines), what needs attention, the latest open messages, the latest release, where installs come
from, and links to the site, the repository and Cloudflare (`public/admin/home.js`; it uses the data the other tabs load,
so it costs no extra request). The other tabs show the waitlist (totals, sign-ups per day, platform, language, country and source, the
whole list with a CSV download) and the feedback kept in KV (praise, "other", and any bug report, crash or idea that
GitHub could not take; counts per kind, messages per week, each message
with its diagnostics and screenshot), the downloads (installs and in-app updates per day, by source, platform,
version and country, and the latest ones; filtered by platform, country, origin and source, from the menus or with a click on a country, an origin or a source), and the releases (which versions the R2 bucket holds for which target, what
each `/download/<target>` link serves now, which targets have a signed update bundle, and every file of each version, its release notes and the served `latest.json`, each a link that opens it without counting a download), and Cloud (shared pictures,
below). English only: it is for the team, not for visitors.

- The Cloud tab (`src/share-admin.js`, `public/admin/cloud.js`) has four views. **Overview**: pictures, stored bytes,
  views, owners (devices, accounts, Pro), reports, the last 24 hours against the daily ceiling, service health (each
  part of `/api/health` with its last failure, the indicators of `/api/status` with their counts, and the volumes;
  `src/health.js`), what expires soon, activity over time, refused uploads, the limits in force, and alerts (`SHARE_SALT` missing, uploads turned off, the expiry job's guard).
  **Pictures**: every publication, searched by title, id or pasted share link, filtered by status or device, sorted, and
  previewed in one click. **Reports**: what visitors sent, by status. **Log**: blocked files (with unblock) and the
  latest events. From a preview: remove the picture, block its file, suspend or reactivate its device, give its owner Pro or move it back to Free, dismiss a report.
  - The preview reads the file from R2 (`/admin/api/share/file`): it counts no view (so it does not move the expiry) and
    also shows a suspended device's pictures and expired ones still in their grace period. Lists show no thumbnail: a
    shared picture appears only when someone opens it.
- It needs the Worker secret `ADMIN_PASSWORD`; without it `/admin` answers 404. Set it once:
  `npx wrangler secret put ADMIN_PASSWORD` (use a long random password). `/admin/` sends to a login form
  (`/admin/login`); the right password gives a session cookie for 30 days, signed with the password, so changing the
  password logs everyone out. The form has a username (`admin`) for password managers: save the password once and Chrome
  offers it on each preview too, as all previews are under the same `<account>.workers.dev`. Scripts may send the password
  as HTTP Basic auth instead (any user name). Ten wrong passwords lock an address out for an hour (`rate:admin:` keys, a
  hash of the address).
- Locally, put `ADMIN_PASSWORD=…` in `site/.dev.vars` (git-ignored), then `npm run dev` and open `/admin/`.
- The lists come from the KV metadata that each sign-up and message gets when it is stored (`src/shared.js`), so a load
  costs one `list` per 1000 records. Records stored before that are read and stored again with their metadata, 200 per
  load; the page says when some are left, and a reload takes the next ones. The values are not changed.
- For a second lock, you can also put `/admin/*` behind Cloudflare Access (Zero Trust) in the dashboard.

## Tests

```sh
npm test                              # src/*.test.js and test/*.test.js
npm run rollback-check -- origin/main # the Worker of main on this checkout's migrations (S8)
```

`test/` holds the cloud contract: `openapi.test.js` (the routes of `openapi.json`, the reference of the cloud API, match
the Worker), `contract.test.js` (replays the recorded requests of every app version, `test/contract/README.md`) and
`public-addresses.test.js` (every public address form and its status, kept forever).

## API

`POST /api/waitlist`, `Content-Type: application/json`, body at most 2 KB:

```json
{ "email": "you@example.com", "platform": "macos", "source": "hero", "locale": "en", "website": "" }
```

- `platform` is `macos`, `windows`, `linux` or `unknown` (anything else is stored as `unknown`).
- `source` and `locale` are cut to 32 characters and limited to letters, digits, `_` and `-`.
- `website` is a honeypot: leave it empty. If it is filled, the response looks like a success and nothing is stored.
- Addresses at a throwaway e-mail service, or at a subdomain of one, are refused: the 1.0 e-mail would reach nobody.
  The list is `src/disposable-domains.js`, made from the community
  [disposable-email-domains](https://github.com/disposable-email-domains/disposable-email-domains) list (CC0);
  `npm run disposable` refreshes it.
- Responses: `200 {"ok":true}`, `400 {"error":"bad_request"}` (not JSON), `400 {"error":"invalid_email"}`,
  `400 {"error":"disposable_email"}`,
  `403 {"error":"forbidden"}` (the `Origin` host differs from the site), `405` (with `Allow: POST`),
  `413` (body too large), `500 {"error":"unavailable"}` (storage failed).
- Sending the same address twice keeps the first record and still returns `ok`, so the list cannot be probed.
- Records are stored under `email:<lowercased address>` as JSON.

`POST /api/feedback`, `Content-Type: application/json`, body at most 4 MB. Sent by the app (`app/src/support`):

```json
{ "kind": "bug", "message": "…", "email": "you@example.com", "diagnostics": "…", "screenshot": "<base64 JPEG>", "version": "0.1.0", "platform": "macos", "locale": "en" }
```

- Only `message` is required. The feedback page adds `"source": "web"`; the record keeps `source` (`app`, `web`, or `demo` for the browser demo). `kind` is `bug`, `idea`, `praise`, `other` or `crash` (anything else is `other`).
- `screenshot` is a base64 JPEG or PNG of at most 2.5 MB (`400 {"error":"bad_screenshot"}` otherwise). Its bytes are
  stored under `feedback-shot:<time>:<uuid>.<jpg|png>`, and the record's `screenshot` field names that key.
- CORS: the app's origins (`tauri://localhost`, `http://tauri.localhost`), `http://localhost:1420` (development), the
  browser demo on GitHub Pages (`https://skitchcraft.app`, and `https://erwannrobin.github.io` which redirects to it;
  its messages get `source: "demo"`) and the site itself. Other origins get `403`.
- `bug`, `crash` and `idea` become issues of `GITHUB_REPO` (a public repository), made with the secret
  `GITHUB_TOKEN`. The title is `[Bug]` (`[Crash]`, `[Idea]`) and the message's first line; the body quotes the message
  as typed (no Markdown, no @mention), then a table (source, version, system, language, country, reply, received)
  and the diagnostics, folded. The sender's e-mail is never in the issue: when they gave one, the message is first
  stored in KV too, the issue's `Reply` row links to it on the admin page (`/admin/#feedback/<key>`), and the KV copy
  keeps the issue's address in `issue` (shown on the admin page). The feedback forms tell senders that reports become
  public issues. The screenshot stays in KV; the issue shows it in a folded `Screenshot` section, from its public address
  `GET /api/feedback/screenshot/<time>:<uuid>.<jpg|png>` (no password: GitHub fetches images through its proxy,
  `camo.githubusercontent.com`; the random uuid keeps the address unguessable; `Cache-Control: public, max-age=86400`,
  so a deleted screenshot can stay in caches for a day). Labels: `feedback`, the kind's (`bug`; `bug` and `crash`;
  `enhancement`), `os:<platform>` and `version:<version>` when known; GitHub creates a label on its first use, and if it
  refuses the labels (`422`) the issue is made without them. If GitHub fails or no token is set, the message is stored
  in KV instead, so none is lost.
- At most 20 messages an hour per address (`429 {"error":"rate_limited"}`); the counter keys on a hash of the address
  and expires after an hour.
- Records kept in KV are stored under `feedback:<ISO time>:<uuid>` as JSON. `make feedback-export` writes them to
  `site/feedback.csv` (git-ignored).

`GET /download/latest.json`, `/download/macos|windows|linux|linux-deb|linux-rpm|linux-flatpak`, `/download/linux-arm64|linux-arm64-deb|linux-arm64-rpm|linux-arm64-flatpak` (redirect to the newest installer) and
`/download/<version>/<file>`: see [`docs/beta.md`](../docs/beta.md).

Download counts (`src/downloads.js`): each `GET` of an installer or update bundle (not a `HEAD`, a `.sig` or
`latest.json`) stores a record under `download:<day>:<hash>`, with the version, file, platform, kind, source, origin,
referring site and country, as JSON and as metadata.

- The hash mixes the day, the visitor's address (its /64 network for IPv6) and the file: a second download of the same
  file from the same address the same day finds the key and is not counted again. The address is not stored, and
  nothing links an address across days.
- `kind` is `update` when the in-app updater downloads (its `User-Agent` is `tauri-plugin-updater/…`), else `install`.
- `source` is the link's `?src=` tag (or `utm_source`, or `ref`), cleaned like the waitlist's; the platform links pass it
  on to the file they redirect to. `origin` is the site that led the visitor to ours (`google.com`, `chatgpt.com`…):
  `public/origin.js` reads `utm_source`, `ref` or the browser's referrer on the page they land on and hands it to the
  links they click as `?from=`, storing nothing; `lang.js` does the same when it redirects to a language.
  `public/admin/origins.js` names the known ones. `referrer` is the host of the `Referer` header, without `www.`.
- Counting runs after the response (`waitUntil`) and never fails the download. It costs one KV read and, for a new
  download, one write.

## Before going public

- Add Cloudflare Turnstile or a rate-limiting rule on `/api/waitlist`. The honeypot and the origin check only stop
  naive bots.
- Add a privacy notice and link it from the form (you are storing e-mail addresses and the visitor's country).
- To host the page somewhere else, change the form's `data-endpoint` attribute in `public/index.html` to the full URL
  of the API. A cross-origin endpoint must then accept that origin; this Worker does not (it only allows its own host).
