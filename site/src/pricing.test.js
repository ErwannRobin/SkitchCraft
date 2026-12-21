// The Cloud and pricing pages (issue #287, package 9): plans drawn from the service's configuration, no figure written
// in the pages, and no page claiming that SkitchCraft has "no account" or "no server" any more.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";
import worker from "./worker.js";
import { makeShareEnv } from "./share.fakes.js";
import { amount, currencyOf, planCards, ruleTexts, saving, shownPlans } from "../public/plans.js";
import { PAGES, PUBLIC, parsePage } from "../scripts/i18n.mjs";
import { LANGUAGES } from "../public/locales/index.js";

const ORIGIN = "https://skitchcraft.example";
const STRIPE_ENV = { STRIPE_SECRET_KEY: "sk_test_x", STRIPE_WEBHOOK_SECRET: "whsec_test", STRIPE_PRICE_MONTH: "price_m", STRIPE_PRICE_YEAR: "price_y" };
const STUDIO_ENV = { STRIPE_PRICE_STUDIO_MONTH: "price_sm", STRIPE_PRICE_STUDIO_YEAR: "price_sy" };
const t = (s, vars = {}) => Object.entries(vars).reduce((out, [k, v]) => out.split(`{${k}}`).join(String(v)), s);
const configOf = async (env, headers = {}) => (await worker.fetch(new Request(`${ORIGIN}/api/share/config`, { headers }), env, { waitUntil() {} })).json();

test("prices as the service shows them are read for Intl", () => {
  assert.deepEqual([amount("€3.99"), amount("3,99 €"), amount("$39"), amount("free"), amount(null)], [3.99, 3.99, 39, null, null]);
  assert.deepEqual([currencyOf("€3.99"), currencyOf("$4"), currencyOf("4 CHF")], ["EUR", "USD", null]);
  assert.equal(Math.round(saving({ month: "€3.99", year: "€39" }) * 100), 19);
  assert.equal(saving({ month: "€3.99", year: "$39" }), null, "two currencies: no saving claimed");
  assert.equal(saving({ month: "€4", year: "€48" }), null, "no saving: none claimed");
});

test("/pricing draws the plans of the configuration, with its figures, in its order", async () => {
  const config = await configOf(makeShareEnv({ ...STRIPE_ENV, PRO_PRICES: JSON.stringify({ eur: { month: "€4.49", year: "€44" } }) }));
  assert.deepEqual(shownPlans(config).map((p) => p.id), ["free", "pro"], "Studio hidden until its Stripe prices exist (decision 6)");
  const year = planCards(config, { period: "year", t, lang: "en", full: true });
  assert.match(year, /€44/);
  assert.match(year, /€3\.67 a month, billed yearly/);
  assert.match(year, /Save 18%/);
  assert.match(year, /50 GB of storage/);
  assert.match(year, /250 MB of storage/);
  assert.match(year, /A picture nobody views for 12 months expires/);
  assert.match(year, /href="\/library">Get Pro</);
  assert.doesNotMatch(year, /3\.99|€39\b/, "no price of its own");
  const month = planCards(config, { period: "month", t, lang: "en", full: true });
  assert.match(month, /€4\.49 <small>a month/);
  assert.match(month, /Billed monthly/);
  const fr = planCards(config, { period: "year", t, lang: "fr", full: true, home: "/fr/" });
  assert.match(fr, /44\s€/, "formatted in the page's language");
  assert.match(fr, /href="\/fr\/#download"/);
});

test("/pricing shows Studio once it is on sale, after Pro and with Pro's benefits", async () => {
  const config = await configOf(makeShareEnv({ ...STRIPE_ENV, ...STUDIO_ENV }));
  assert.deepEqual(shownPlans(config).map((p) => p.id), ["free", "pro", "studio"]);
  const html = planCards(config, { period: "year", t, lang: "en", full: true });
  assert.match(html, /data-plan="studio"[\s\S]*Everything in Pro[\s\S]*500 GB of storage|data-plan="studio"[\s\S]*500 GB of storage[\s\S]*Everything in Pro/);
  assert.match(html, /Get Studio/);
});

test("/pricing before purchases are on: Pro shown as coming, nothing to buy", async () => {
  const config = await configOf(makeShareEnv());
  assert.equal(config.features.purchases, false);
  assert.deepEqual(shownPlans(config).map((p) => [p.id, p.coming]), [["free", false], ["pro", true]]);
  const html = planCards(config, { period: "year", t, lang: "en", full: true });
  assert.match(html, /Coming soon/);
  assert.doesNotMatch(html, /href="\/library"/);
  assert.deepEqual(shownPlans({}), [], "no list: nothing drawn, the page keeps its plain cards");
});

test("the rules' figures come from the configuration", async () => {
  const config = await configOf(makeShareEnv());
  const rules = ruleTexts(config, { t, lang: "en" });
  assert.equal(rules.size, "25 MB and 100 megapixels per picture.");
  assert.match(rules.rate, /^\d+ uploads per hour and \d+ per day\.$/);
  assert.match(rules.expiry, /^On Free, a link expires after 12 months without a view\./);
  assert.deepEqual(ruleTexts({}, { t }), { size: null, rate: null, expiry: null });
});

test("the Cloud and pricing pages write no price, size or duration of their own", async () => {
  for (const name of ["cloud", "cloud/pricing"]) {
    const html = await readFile(`${PUBLIC}${name}.html`, "utf8");
    const main = html.slice(html.indexOf("<main"), html.indexOf("</main>"));
    assert.doesNotMatch(main, /[€$£]\s?\d|\d\s?(MB|GB|megapixels|months)\b/, name);
    assert.match(html, /<script type="module" src="\/cloud-site\.js"><\/script>/, name);
    assert.match(main, /data-plans/, name);
  }
});

// The claims of the time before SkitchCraft Cloud (issue #287 §7, package 9: "No page says 'no account' or 'no server'").
const FORBIDDEN = /\b(?:there is|with|needs?|requires?) no (?:skitchcraft )?(?:account|server)\b|\bno account(?:,| and| needed| required| to create)|\bno (?:skitchcraft )?servers?\b|\bno subscriptions?\b|\bno uploads?\b(?! page)/i;

test("no page, no translation and no Markdown says there is no account, no server or no subscription", async () => {
  for (const name of PAGES) {
    const html = await readFile(`${PUBLIC}${name}.html`, "utf8");
    for (const key of parsePage(html).keys) assert.doesNotMatch(key, FORBIDDEN, `${name}.html: ${key}`);
    assert.doesNotMatch(html, FORBIDDEN, `${name}.html`);
  }
  for (const file of ["index.md", "llms.txt"]) assert.doesNotMatch(await readFile(`${PUBLIC}${file}`, "utf8"), FORBIDDEN, file);
  assert.doesNotMatch(await readFile(new URL("../../README.md", import.meta.url), "utf8"), FORBIDDEN, "README.md");
  for (const file of (await readdir(PUBLIC)).filter((f) => f.endsWith(".js"))) {
    assert.doesNotMatch(await readFile(`${PUBLIC}${file}`, "utf8"), FORBIDDEN, file);
  }
  for (const { code } of LANGUAGES.filter((l) => l.code !== "en")) {
    const dict = (await import(`../public/locales/${code}.js`)).default;
    for (const key of Object.keys(dict)) assert.doesNotMatch(key, FORBIDDEN, `${code}: ${key}`);
  }
});

test("the service's addresses lead to the pricing page and the terms", async () => {
  const config = await configOf(makeShareEnv());
  assert.equal(config.urls.pricing, `${ORIGIN}/pricing`);
  assert.equal(config.urls.terms, `${ORIGIN}/terms`);
  assert.equal(config.urls.cloud, `${ORIGIN}/cloud`, "the address the app holds as CLOUD_URL");
});
