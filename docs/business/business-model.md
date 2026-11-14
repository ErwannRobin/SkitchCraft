# SkitchCraft Business Model

_Proposal, 2026-11-14. Status: idea for discussion, nothing decided._

## Summary

Recommendation: open core plus an opt-in cloud. The desktop app stays free and fully local forever. Revenue comes from things that cost money to run or that companies need: hosted sharing, team controls and integrations.

Sponsorships and paid store builds bring in small, early revenue while the cloud product is built. Pick a license before going public, because it shapes the model.

## Constraints

The README already makes public promises, and any model has to keep them:

- "Everything happens on your computer. No account, no upload, no subscription."
- "Free and open source. Forever."
- Redactions are burned into the pixels and checked on export.

So no local feature can sit behind a paywall, and nothing may be uploaded unless the user opts in. Paid features must be clearly separate: a cloud service or organisation tooling, never a locked tool in the strip.

## Revenue layers

Six layers. The free app brings in users, and Teams is the main source of revenue.

| Layer | What it includes | Buyer | Revenue type | Proposed price (USD) |
| --- | --- | --- | --- | --- |
| Free app | Everything local: capture, annotate, PDF, viewer, redaction | Everyone | None, drives adoption | Free |
| SkitchCraft Share | Opt-in one-click upload to a short link, with expiry, password, view count and share history | Individuals, freelancers | Recurring | 5 to 8 per month |
| Teams | Shared workspace, brand stamps and templates, enforced redaction policy, SSO, admin console, MDM installers (.pkg, .msi) | Support, QA, legal and docs teams | Recurring, per seat | 8 to 12 per seat per month |
| Integrations | Send to Jira, Linear, GitHub Issues, Slack, Zendesk | Included in Share and Teams | Upsell | Bundled |
| Store builds | Signed, auto-updating Mac App Store and Microsoft Store builds; the website download stays free | Users who prefer stores | One-time | 5 to 15 |
| Sponsors | GitHub Sponsors, Open Collective | Fans, companies that depend on it | Donations | Any |

Prices are starting hypotheses to test, not researched figures.

## Why this shape

- **Cloud is the natural paywall.** Hosting costs real money, so users accept paying for it. Object storage such as Cloudflare R2 or S3 is cheap per user, which leaves healthy margins.
- **Redaction sells to compliance.** Pixel-burned redaction checked on export matters to teams under GDPR or HIPAA. A Teams policy that blocks exports still containing e-mail addresses or card numbers is a concrete B2B feature.
- **The niche is open.** Skitch is discontinued, and the main alternatives are closed and paid: CleanShot X (macOS only, app plus a Cloud subscription), Snagit (paid licence), Zight (formerly CloudApp) and Droplr (cloud-first subscriptions). None of them is free, open source and cross-platform.

Competitor details are from memory and are approximate. Check current pricing before setting your own.

## What to avoid

- **Paywalling local features** (OCR, extra tools, export formats). It breaks the "forever" promise, and with an open-source codebase someone forks and ships them for free.
- **Ads, or selling telemetry.** Both contradict the privacy pitch and would cost the trust the app is built on.
- **Making an account mandatory.** Share and Teams sign-in must stay optional; the app works fully without them.
- **A paid-only binary.** Charging for the only official download conflicts with "free"; store builds work only because the website download stays free.

## License decision

The repository has no LICENSE file yet. Decide before announcing the project, because changing it later needs every contributor's consent.

| Option | Adoption | Protection from closed forks | Allows dual licensing | Fits this model |
| --- | --- | --- | --- | --- |
| GPL-3.0 + CLA (recommended for the app) | High | Strong: forks must stay open | Yes, with a CLA | Best: open app, sell commercial or OEM licences if asked |
| MIT or Apache-2.0 | Highest | None | Not needed | Fine if growth matters more than protection |
| AGPL-3.0 (for any open-sourced server) | Lower for companies | Strongest, covers hosted use | Yes, with a CLA | Use for the Share backend if it is ever published |

Recommendation: GPL-3.0 with a lightweight CLA for the desktop app. Keep the Share and Teams backend closed, or AGPL if you want it open.

## Rollout plan

![Rollout roadmap: Launch, Share, Integrations, Teams, separated by three gates](rollout-roadmap.png)

1. **Launch** (now): pick the license and CLA, open GitHub Sponsors, ship signed builds, list in the Mac App Store and Microsoft Store.
   _Gate: public launch — license and builds are out._
2. **Share** (first recurring revenue): opt-in upload to a link, expiry and password, optional account, share history.
   _Gate: Share has paying users._
3. **Integrations** (upsell): Jira, Linear, GitHub Issues, Slack, Zendesk, bundled in the paid tiers.
   _Gate: a team agrees to pilot Teams._
4. **Teams** (main revenue): shared workspace, redaction policy, SSO and admin, MDM installers.

Phase 1 needs no backend and can ship now. Share is the first paid product, and Teams follows once a real team agrees to pilot it. Set a number for each gate before starting its phase.
