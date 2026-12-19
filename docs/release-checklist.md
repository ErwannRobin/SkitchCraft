# Release checklist

The steps of a release of the app that holds cloud code, from 0.3.0 on (issue #287, section 8, and decision 7 of
`docs/cloud-launch-decisions.md`). A release is tagged `v<version>`, which runs `.github/workflows/release.yml`. The
contract rules are in `docs/cloud-compatibility.md`.

Copy the list into the release's issue or pull request and tick it there.

Until the cloud launches, releases are built without `SKITCHCRAFT_CLOUD` (cloud hidden, `docs/development.md`) and
this list does not apply. The release that launches it sets `SKITCHCRAFT_CLOUD=1` in `.github/workflows/release.yml`
and goes through every step below.

## 1. The service first (S4)

- [ ] The contract this version uses is in production: `site/` of the release commit is deployed (Site workflow on
      `main`), before any release build is made. An app never needs a service newer than production.
- [ ] `site/openapi.json` describes what is deployed (`npm test` in `site/` checks its routes).
- [ ] Rollback is safe: `cd site && npm run rollback-check -- <commit of the Worker in production before this one>`
      passes (the previous Worker on the new migrations, S8). Run it before applying a new migration to production.
- [ ] Migrations applied to production D1 (`npx wrangler d1 migrations apply skitchcraft-share --remote` in
      `site/`), after the check above.

## 2. Freeze the contract fixtures

- [ ] Copy `site/test/contract/unreleased/` to `site/test/contract/<version>/` (for example `0.3.0/`), set the version
      of `User-Agent` in the copy to the released one, run `npm test` in `site/`, commit.
- [ ] From now on `<version>/` is never edited. A frozen fixture that fails later means the service broke this
      version: fix the service. How fixtures work: `site/test/contract/README.md`.

## 3. Beta

- [ ] A build for the beta list (`docs/beta.md`), free sharing only: `purchases` off on the service (Stripe prices
      left unset, so `features.purchases` is false).
- [ ] One week of watching the numbers of section 6 of #287 (admin page, `/api/status`). Fixes.

## 4. Before the public release

- [ ] Legal texts reviewed (terms, privacy).
- [ ] The owner part of `docs/cloud-quality-gate.md` is ticked and signed.
- [ ] Mail delivery checked (SPF, DKIM, DMARC; a sign-in mail reaches Gmail, Outlook and iCloud).
- [ ] Link previews checked in Slack, Discord, X, LinkedIn, iMessage, WhatsApp and Teams.
- [ ] Abuse rules in place (reports read, the admin's remove action tried).
- [ ] A support address that someone reads.
- [ ] A `skitchcraft://` link clicked on each system and build (`docs/cloud-compatibility.md`, deep link scheme).
- [ ] The review checklist of `docs/cloud-compatibility.md` section 7 passes for the release's changes.

## 5. Public release

- [ ] Tag `v<version>`; the release workflow builds and publishes.
- [ ] `min_app_version` left unchanged (raise it only on the numbers of the support window, section 5 of
      `docs/cloud-compatibility.md`).

## 6. Pro, from the service

- [ ] A full real payment and a refund, end to end.
- [ ] Stripe allows one subscription per customer (a setting of Checkout in the Stripe dashboard: find it there, the name
      may differ). Two payment pages open at once could otherwise make two.
- [ ] Someone reads the `refund_due` events (admin page, Cloud log): a payment made after its account was deleted. The
      subscription is cancelled by the service; the money is given back by hand in Stripe.
- [ ] Pro switched on from the service (Stripe prices set, `features.purchases` true), with no new app release.

## 7. Announcement

- [ ] The site, the release notes, the changelog.

Safety at every step: `features.publish` and `purchases` are switches on the service; a Worker rollback is safe by rule
S8; the canary watches production (package 5.4 of #287, when built).
