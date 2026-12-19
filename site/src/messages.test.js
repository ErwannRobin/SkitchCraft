// The messages of SkitchCraft Cloud (issue #287 §3.9, package 8): each mail is triggered by a test, sent once, in the
// account's language, and rendered in every language; the optional ones can be turned off, by link or on the library.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import worker from "./worker.js";
import { DEVICE_KEY, OTHER_KEY, fakeEmail, fakeImages, makePng, makeShareEnv, publishRequest } from "./share.fakes.js";
import { runShareJobs } from "./share-jobs.js";
import { setPlan } from "./share-plans.js";
import { MAILS, mailContext } from "./mails.js";
import { signInMail, libraryMail } from "./sign-in-mail.js";
import { readUnsubscribeToken, unsubscribeToken } from "./messages.js";
import { LANGUAGES, RTL } from "../public/locales/index.js";
import { allKeys, loadLocale } from "../scripts/i18n.mjs";

const DAY = 24 * 3600_000;
const MB = 1024 ** 2;
const ORIGIN = "https://skitchcraft.example";
const STRIPE_ENV = { STRIPE_SECRET_KEY: "sk_test_x", STRIPE_WEBHOOK_SECRET: "whsec_test", STRIPE_PRICE_MONTH: "price_m", STRIPE_PRICE_YEAR: "price_y" };

function ctxNow() {
  const jobs = [];
  return { waitUntil: (p) => jobs.push(p), done: () => Promise.all(jobs) };
}
async function call(env, request) {
  const ctx = ctxNow();
  const res = await worker.fetch(request, env, ctx);
  await ctx.done();
  return res;
}
const api = (env, path, { key = DEVICE_KEY, method = "GET", body, headers = {} } = {}) =>
  call(env, new Request(`${ORIGIN}${path}`, {
    method,
    headers: { "CF-Connecting-IP": "198.51.100.7", ...(key ? { Authorization: `Bearer ${key}` } : {}), ...(body ? { "Content-Type": "application/json" } : {}), ...headers },
    body: body ? JSON.stringify(body) : undefined,
  }));
const form = (env, path, body, headers = {}) => call(env, new Request(`${ORIGIN}${path}`, { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded", Origin: ORIGIN, ...headers }, body }));
const publish = async (env, options = {}) => (await call(env, publishRequest(makePng(40, 30), options))).json();
const accountEnv = (extra = {}) => makeShareEnv({ EMAIL: fakeEmail(), ...extra });
const ownerId = (env, email = "ada@example.com") => env.SHARE_DB.sqlite.prepare("SELECT owner_id FROM accounts WHERE email = ?").get(email).owner_id;
const sql = (env, q, ...args) => env.SHARE_DB.sqlite.prepare(q).run(...args);
/** The mails sent since `from` (an index in the fake's list). */
const since = (env, from) => env.EMAIL.sent.slice(from);

async function signIn(env, { key = DEVICE_KEY, email = "ada@example.com", locale = "fr" } = {}) {
  const asked = await api(env, "/api/account/sign-in", { key, method: "POST", body: { email, device: "macOS", locale } });
  assert.equal(asked.status, 202);
  const { request } = await asked.json();
  const code = /\b(\d{6})\b/.exec(env.EMAIL.sent.at(-1).text)[1];
  const done = await api(env, `/api/account/sign-in/${request}/code`, { key, method: "POST", body: { code } });
  assert.equal((await done.json()).status, "done");
}

// ---- every mail in every language ----

const KINDS = Object.keys(MAILS);
/** Facts for each mail; `many` gives the plural forms, else the singular ones. */
function sample(kind, many) {
  const at = Date.parse("2027-03-03T12:00:00Z");
  const n = many ? 3 : 1;
  const pictures = Array.from({ length: n }, (_, i) => ({ title: i ? `Picture ${i}` : "", expires_at: at + i * DAY }));
  return {
    welcome: { freeStorage: 250 * MB },
    "expiry-30": { level: 30, pictures, more: many ? 2 : 0, total: n + (many ? 2 : 0), months: 12, notice: [30, 7], daysLeft: 30 },
    "expiry-7": { level: 7, pictures, more: 0, total: n, months: 12, notice: [30, 7], daysLeft: many ? 7 : 1 },
    "storage-80": { full: false, used: 205 * MB, limit: 250 * MB, free: true, proStorage: 50 * 1024 * MB },
    "storage-full": { full: true, used: 250 * MB, limit: 250 * MB, free: !many, proStorage: 50 * 1024 * MB },
    "pro-welcome": { proStorage: 50 * 1024 * MB, stripPending: many ? 40 : 1, renew: at, price: "€39.00" },
    "payment-failed": { price: "€39.00", retry: many ? at : null },
    cancelled: { proEnd: at, graceEnd: at + 14 * DAY, graceDays: 14, freeStorage: 250 * MB, used: many ? 1200 * MB : 10 * MB },
    "grace-started": { graceEnd: at, graceDays: 14, daysLeft: 14, used: 1200 * MB, freeStorage: 250 * MB, proStorage: 50 * 1024 * MB },
    "grace-3days": { graceEnd: at, graceDays: 14, daysLeft: many ? 3 : 1, used: 1200 * MB, freeStorage: 250 * MB, proStorage: 50 * 1024 * MB },
    "grace-ended": { graceEnd: at, graceDays: 14, daysLeft: 0, used: 1200 * MB, freeStorage: 250 * MB, proStorage: 50 * 1024 * MB },
  }[kind];
}
const links = { site: ORIGIN, library: `${ORIGIN}/library`, largest: `${ORIGIN}/library?sort=size`, expiring: `${ORIGIN}/library?sort=oldest`, pricing: `${ORIGIN}/pricing`, portal: `${ORIGIN}/library/portal`, optOut: `${ORIGIN}/account/mail?u=x` };
const keys = new Set(await allKeys());

for (const { code } of LANGUAGES) {
  test(`${code}: every mail is written, translated, with its placeholders filled`, async () => {
    const dict = code === "en" ? null : await loadLocale(code);
    const used = [];
    const t = (s, vars = {}) => {
      used.push(s);
      return Object.entries(vars).reduce((out, [k, v]) => out.split(`{${k}}`).join(String(v)), dict ? dict[s] ?? s : s);
    };
    const c = mailContext({ t, lang: code, links });
    const rendered = [];
    for (const kind of KINDS) for (const many of [false, true]) rendered.push([kind, MAILS[kind].build(c, { ...sample(kind, many), email: "ada@example.com" })]);
    rendered.push(["sign-in", { subject: t("Sign in to SkitchCraft on {device}", { device: "macOS" }), ...signInMail({ t, lang: code, link: `${ORIGIN}/account/confirm?t=x`, code: "123456", device: "macOS", when: "now", minutes: 10 }) }]);
    rendered.push(["library", { subject: t("Your SkitchCraft library"), ...libraryMail({ t, lang: code, link: `${ORIGIN}/library/confirm?t=x`, minutes: 30 }) }]);
    rendered.push(["library-none", { subject: t("Your SkitchCraft library"), ...libraryMail({ t, lang: code, link: null }) }]);
    for (const [kind, m] of rendered) {
      for (const part of ["subject", "text", "html"]) {
        assert.ok(m[part]?.trim(), `${code} ${kind}: empty ${part}`);
        assert.doesNotMatch(m[part], /\{[a-z0-9]+\}/i, `${code} ${kind}: a placeholder left in the ${part}`);
        assert.doesNotMatch(m[part], /undefined|NaN|\[object/, `${code} ${kind}: a missing fact in the ${part}`);
      }
      if (m.preheader !== undefined) assert.ok(m.preheader.trim(), `${code} ${kind}: empty preheader`);
      assert.match(m.html, new RegExp(`<html lang="${code}" dir="${RTL.has(code) ? "rtl" : "ltr"}"`));
      if (RTL.has(code)) assert.ok(m.text.split("\n").some((l) => l.startsWith("\u200F")), `${code} ${kind}: right-to-left marks`);
    }
    // Every text is a key of the locale files, and translated in this language.
    for (const s of new Set(used)) {
      assert.ok(keys.has(s), `not a key of the locale files: "${s}"`);
      if (dict) assert.ok(dict[s] && dict[s] !== "", `${code}: no translation for "${s}"`);
    }
  });
}

test("the optional mails carry an opt-out link, the required ones none", () => {
  const t = (s, vars = {}) => Object.entries(vars).reduce((out, [k, v]) => out.split(`{${k}}`).join(String(v)), s);
  const c = mailContext({ t, lang: "en", links });
  for (const kind of KINDS) {
    const m = MAILS[kind].build(c, { ...sample(kind, true), email: "ada@example.com" });
    assert.equal(m.text.includes(links.optOut), !MAILS[kind].required, kind);
  }
  // Figures go through Intl: German writes its own numbers and dates.
  const de = mailContext({ t, lang: "de", links });
  const pro = MAILS["pro-welcome"].build(de, { ...sample("pro-welcome", true), email: "ada@example.com" });
  assert.match(pro.text, /50\sGB/);
  assert.match(pro.text, /3\. März 2027/);
});

// ---- triggers ----

test("welcome: mailed once, at the first sign-in, in the app's language", async () => {
  const env = accountEnv();
  await publish(env);
  await signIn(env, { locale: "fr" });
  const welcome = env.EMAIL.sent.filter((m) => m.subject === "Bienvenue dans SkitchCraft Cloud");
  assert.equal(welcome.length, 1, "in French");
  assert.equal(welcome[0].to, "ada@example.com");
  assert.ok(welcome[0].html.includes(`${ORIGIN}/library`), "the library link");
  assert.equal(welcome[0].headers, undefined, "a required mail: no unsubscribe header");
  assert.equal(env.SHARE_DB.sqlite.prepare("SELECT locale FROM accounts").get().locale, "fr");
  // A second device joins the account: no second welcome; its language becomes the account's.
  const before = env.EMAIL.sent.length;
  await publish(env, { key: OTHER_KEY });
  await signIn(env, { key: OTHER_KEY, locale: "de" });
  assert.equal(since(env, before).filter((m) => /Willkommen|Bienvenue/.test(m.subject)).length, 0);
  assert.equal(env.SHARE_DB.sqlite.prepare("SELECT locale FROM accounts").get().locale, "de");
});

test("expiry reminders: one mail per account and day listing every picture, 30 then 7 days before, never twice", async () => {
  const env = accountEnv();
  const a = await publish(env, { meta: { title: "Checkout redesign" } });
  const b = await publish(env, { meta: { title: "Login bug" } });
  await signIn(env, { locale: "en" });
  const owner = ownerId(env);
  const at = env.NOW();
  sql(env, "UPDATE publications SET expires_at = ? WHERE public_id = ?", at + 25 * DAY, a.id);
  sql(env, "UPDATE publications SET expires_at = ? WHERE public_id = ?", at + 28 * DAY, b.id);
  let from = env.EMAIL.sent.length;
  await runShareJobs(env, at, ORIGIN);
  let mails = since(env, from);
  assert.equal(mails.length, 1, "one mail for both pictures");
  assert.match(mails[0].subject, /^2 pictures expire on /);
  assert.ok(mails[0].text.includes("Checkout redesign") && mails[0].text.includes("Login bug"));
  // Optional: the one-click unsubscribe headers (RFC 8058) and the link in the mail.
  assert.match(mails[0].headers["List-Unsubscribe"], /^<https:\/\/skitchcraft\.example\/account\/mail\?u=[0-9a-f]{32}\.e\.[0-9a-f]{32}>$/);
  assert.equal(mails[0].headers["List-Unsubscribe-Post"], "List-Unsubscribe=One-Click");
  // The same day, the next day: nothing new.
  from = env.EMAIL.sent.length;
  await runShareJobs(env, at + 3600_000, ORIGIN);
  await runShareJobs(env, at + DAY, ORIGIN);
  assert.equal(since(env, from).length, 0);
  // A view moves a picture's expiry: it is no longer listed. The other one reaches 7 days: the last reminder.
  sql(env, "UPDATE publications SET expires_at = ? WHERE public_id = ?", at + 400 * DAY, b.id);
  from = env.EMAIL.sent.length;
  await runShareJobs(env, at + 20 * DAY, ORIGIN);
  mails = since(env, from);
  assert.equal(mails.length, 1);
  assert.match(mails[0].subject, /^Last reminder: a picture expires on /);
  assert.match(mails[0].text, /A picture will be deleted in 5 days/);
  assert.ok(!mails[0].text.includes("Login bug"));
  // No mail for a Pro account, nor for a device with no account (it gets a notice in the app instead).
  await setPlan(env, null, ORIGIN, owner, "pro");
  from = env.EMAIL.sent.length;
  sql(env, "UPDATE publications SET expires_at = ? WHERE public_id = ?", at + 40 * DAY, a.id);
  await runShareJobs(env, at + 15 * DAY, ORIGIN);
  assert.equal(since(env, from).length, 0);
});

test("expiry reminders turned off: by the mail's link (a page, then a POST) and by one-click; back on from the page", async () => {
  const env = accountEnv();
  const a = await publish(env);
  await signIn(env, { locale: "en" });
  const owner = ownerId(env);
  const token = await unsubscribeToken(env, owner, "expiry");
  assert.deepEqual(await readUnsubscribeToken(env, token), { ownerId: owner, category: "expiry" });
  assert.equal(await readUnsubscribeToken(env, token.replace(/.$/, (c) => (c === "0" ? "1" : "0"))), null, "a changed token");
  assert.equal(await readUnsubscribeToken(env, token.replace(".e.", ".s.")), null, "another category");

  // The page only asks (a mail scanner opening it changes nothing).
  const page = await call(env, new Request(`${ORIGIN}/account/mail?u=${token}`));
  assert.equal(page.status, 200);
  assert.equal(page.headers.get("Cache-Control"), "no-store");
  const html = await page.text();
  assert.match(html, /Turn off expiry reminders\?/);
  assert.ok(html.includes("ada@example.com"));
  assert.equal(env.SHARE_DB.sqlite.prepare("SELECT mail_expiry FROM accounts").get().mail_expiry, 1);
  const off = await form(env, "/account/mail", `u=${token}`);
  assert.match(await off.text(), /Expiry reminders are off/);
  assert.equal(env.SHARE_DB.sqlite.prepare("SELECT mail_expiry FROM accounts").get().mail_expiry, 0);
  sql(env, "UPDATE publications SET expires_at = ? WHERE public_id = ?", env.NOW() + 20 * DAY, a.id);
  let from = env.EMAIL.sent.length;
  await runShareJobs(env, env.NOW(), ORIGIN);
  assert.equal(since(env, from).length, 0, "turned off");
  // On again, then the mail client's one-click POST turns it off with no page.
  await form(env, "/account/mail", `u=${token}&on=1`);
  assert.equal(env.SHARE_DB.sqlite.prepare("SELECT mail_expiry FROM accounts").get().mail_expiry, 1);
  const click = await call(env, new Request(`${ORIGIN}/account/mail?u=${token}`, { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body: "List-Unsubscribe=One-Click" }));
  assert.equal(click.status, 200);
  assert.equal(env.SHARE_DB.sqlite.prepare("SELECT mail_expiry FROM accounts").get().mail_expiry, 0);
  // A wrong token: a page that says so, nothing changes.
  assert.equal((await call(env, new Request(`${ORIGIN}/account/mail?u=nope`))).status, 404);
  // The storage reminders were never touched; required mails ignore the setting (decision 21).
  assert.equal(env.SHARE_DB.sqlite.prepare("SELECT mail_storage FROM accounts").get().mail_storage, 1);
  from = env.EMAIL.sent.length;
  await setPlan(env, null, ORIGIN, owner, "pro");
  sql(env, "UPDATE owners SET quota_grace_until = ? WHERE id = ?", env.NOW() + 2 * DAY, owner);
  sql(env, "UPDATE owners SET plan = 'free' WHERE id = ?", owner);
  sql(env, "UPDATE publications SET bytes = ? WHERE public_id = ?", 300 * MB, a.id);
  await runShareJobs(env, env.NOW(), ORIGIN);
  assert.deepEqual(since(env, from).map((m) => m.subject), ["2 days left to go under 250 MB"]);
});

test("storage reminders: at 80 % once, then full when a share is refused; re-armed under the line; a library setting", async () => {
  const env = accountEnv({ SHARE_LIMITS: JSON.stringify({ freeStorageBytes: 10_000 }) });
  await publish(env);
  await signIn(env, { locale: "en" });
  const owner = ownerId(env);
  const size = (bytes) => sql(env, "UPDATE publications SET bytes = ? WHERE owner_id = ?", bytes, owner);
  size(8_000);
  let from = env.EMAIL.sent.length;
  const second = await call(env, publishRequest(makePng(12, 9)));
  assert.equal(second.status, 201);
  let mails = since(env, from);
  assert.equal(mails.length, 1);
  assert.match(mails[0].subject, /^Your storage is \d+% full$/);
  assert.match(mails[0].headers["List-Unsubscribe"], /\.s\./, "the storage category");
  // Another share under the quota: no second 80 % mail.
  from = env.EMAIL.sent.length;
  await call(env, publishRequest(makePng(5, 5)));
  assert.equal(since(env, from).length, 0);
  // Full: the share is refused, and the mail says so (once).
  size(9_990);
  from = env.EMAIL.sent.length;
  assert.equal((await call(env, publishRequest(makePng(30, 30)))).status, 403);
  assert.equal((await call(env, publishRequest(makePng(31, 30)))).status, 403);
  mails = since(env, from);
  assert.deepEqual(mails.map((m) => m.subject), ["Your storage is full"]);
  // Pictures deleted: the daily job re-arms both reminders.
  size(100);
  await runShareJobs(env, env.NOW(), ORIGIN);
  assert.equal(env.SHARE_DB.sqlite.prepare("SELECT COUNT(*) AS n FROM mails_sent WHERE kind LIKE 'storage-%'").get().n, 0);

  // The web library turns them off (and the expiry reminders stay on).
  const cookie = /^(__Host-sc_library=[^;]*)/.exec((await (async () => {
    const res = await api(env, "/api/account/web-link", { method: "POST" });
    const { url } = await res.json();
    return call(env, new Request(url));
  })()).headers.get("Set-Cookie"))[1];
  // The preferences are on the account page (decision 18).
  const library = await (await call(env, new Request(`${ORIGIN}/library/account`, { headers: { Cookie: cookie } }))).text();
  assert.match(library, /name="storage" value="1" checked/);
  const saved = await form(env, "/library/action", "do=mails&expiry=1", { Cookie: cookie });
  assert.equal(saved.headers.get("Location"), "/library/account?done=mails");
  assert.deepEqual({ ...env.SHARE_DB.sqlite.prepare("SELECT mail_expiry, mail_storage FROM accounts").get() }, { mail_expiry: 1, mail_storage: 0 });
  size(9_990);
  from = env.EMAIL.sent.length;
  assert.equal((await call(env, publishRequest(makePng(32, 30)))).status, 403);
  assert.equal(since(env, from).length, 0, "turned off");
});

// ---- Stripe ----

function fakeStripe(subscriptions = {}, invoices = {}) {
  const fetch = async (url) => {
    const u = new URL(url);
    const sub = /^\/v1\/subscriptions\/(.+)$/.exec(u.pathname);
    if (sub && subscriptions[sub[1]]) return Response.json(subscriptions[sub[1]]);
    const invoice = /^\/v1\/invoices\/(.+)$/.exec(u.pathname);
    if (invoice && invoices[invoice[1]]) return Response.json(invoices[invoice[1]]);
    if (u.pathname === "/v1/billing_portal/sessions") return Response.json({ url: "https://billing.stripe.example/p_1" });
    return Response.json({ error: { code: "resource_missing" } }, { status: 404 });
  };
  return { fetch };
}
async function signed(env, event) {
  const payload = JSON.stringify(event);
  const t = Math.floor(env.NOW() / 1000);
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(STRIPE_ENV.STRIPE_WEBHOOK_SECRET), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const sig = [...new Uint8Array(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(`${t}.${payload}`)))].map((b) => b.toString(16).padStart(2, "0")).join("");
  const res = await call(env, new Request(`${ORIGIN}/api/stripe/webhook`, { method: "POST", headers: { "Stripe-Signature": `t=${t},v1=${sig}` }, body: payload }));
  assert.equal(res.status, 200);
}

test("billing mails: welcome to Pro, payment failed, cancelled with its end date, grace started, 3 days left, ended", async () => {
  const subscriptions = {};
  const invoices = { in_1: { id: "in_1", next_payment_attempt: 1_800_300_000 } };
  const env = accountEnv({ ...STRIPE_ENV, STRIPE_FETCH: fakeStripe(subscriptions, invoices).fetch, IMAGES: fakeImages() });
  const pic = await publish(env);
  await signIn(env, { locale: "en" });
  const owner = ownerId(env);
  const period = 1_800_000_000;
  subscriptions.sub_1 = { id: "sub_1", customer: "cus_1", status: "active", cancel_at_period_end: false, latest_invoice: "in_1", metadata: { owner_id: owner },
    items: { data: [{ price: { id: "price_y", unit_amount: 3900, currency: "eur", recurring: { interval: "year" } }, current_period_end: period }] } };
  const subjects = async (event) => {
    const from = env.EMAIL.sent.length;
    await signed(env, event);
    return since(env, from).map((m) => m.subject);
  };
  const event = (id, type = "customer.subscription.updated") => ({ id, type, data: { object: { id: "sub_1" } } });

  assert.deepEqual(await subjects({ id: "evt_1", type: "checkout.session.completed", data: { object: { mode: "subscription", client_reference_id: owner, customer: "cus_1", subscription: "sub_1" } } }), ["Welcome to Pro"]);
  const pro = env.EMAIL.sent.at(-1);
  assert.match(pro.text, /Renews on .+ for €39\.00/);
  assert.ok(pro.text.includes(`${ORIGIN}/library/portal`), "Manage subscription");
  assert.deepEqual(await subjects(event("evt_2")), [], "the same subscription again: nothing");

  subscriptions.sub_1 = { ...subscriptions.sub_1, status: "past_due" };
  assert.deepEqual(await subjects(event("evt_3")), ["Your payment for Pro did not go through"]);
  assert.match(env.EMAIL.sent.at(-1).text, /We could not take €39\.00 for your Pro subscription\. Pro stays active, and we try again on January 18, 2027\./);
  assert.deepEqual(await subjects(event("evt_4")), [], "still past due: once");
  // The banner of the app is the account's notice.
  const notices = (await (await api(env, "/api/account")).json()).notices;
  assert.equal(notices[0].id, "payment_failed");

  subscriptions.sub_1 = { ...subscriptions.sub_1, status: "active", cancel_at_period_end: true };
  sql(env, "UPDATE publications SET bytes = ? WHERE public_id = ?", 400 * MB, pic.id);
  assert.deepEqual(await subjects(event("evt_5")), ["Your Pro subscription is cancelled"]);
  const cancelled = env.EMAIL.sent.at(-1);
  assert.match(cancelled.text, /Pro ends on January 15, 2027/);
  assert.match(cancelled.text, /You have 14 days to go under 250 MB\. You use 400 MB today\./);

  subscriptions.sub_1 = { ...subscriptions.sub_1, status: "canceled" };
  assert.deepEqual(await subjects(event("evt_6", "customer.subscription.deleted")), ["Pro has ended: 14 days to go under 250 MB"]);
  const state = await (await api(env, "/api/account")).json();
  assert.equal(state.plan, "free");
  const grace = state.notices.find((n) => n.id.startsWith("grace-"));
  assert.equal(grace.level, "warning");
  assert.match(grace.text, /new shares stop until you go under 250 MB/);

  // The daily job: 3 days before the end, then once it ended; each once.
  const until = env.SHARE_DB.sqlite.prepare("SELECT quota_grace_until AS u FROM owners WHERE id = ?").get(owner).u;
  let from = env.EMAIL.sent.length;
  await runShareJobs(env, until - 3 * DAY, ORIGIN);
  await runShareJobs(env, until - 2 * DAY, ORIGIN);
  assert.deepEqual(since(env, from).map((m) => m.subject), ["3 days left to go under 250 MB"]);
  from = env.EMAIL.sent.length;
  await runShareJobs(env, until + 3600_000, ORIGIN);
  await runShareJobs(env, until + DAY, ORIGIN);
  assert.deepEqual(since(env, from).map((m) => m.subject), ["New shares are paused"]);
  env.advance(until + 3600_000 - env.NOW());
  const paused = (await (await api(env, "/api/account")).json()).notices.find((n) => n.id.startsWith("paused-"));
  assert.equal(paused.level, "error");
  // The portal link of the mails needs the web library's session; without it, the sign-in.
  const portal = await call(env, new Request(`${ORIGIN}/library/portal`));
  assert.equal(portal.headers.get("Location"), "/library");
  // Deleting the account forgets what was mailed.
  assert.equal((await api(env, "/api/account", { method: "DELETE" })).status, 204);
  assert.equal(env.SHARE_DB.sqlite.prepare("SELECT COUNT(*) AS n FROM mails_sent").get().n, 0);
});

test("a device with no account: a notice in the app for pictures that expire within 30 days, no mail", async () => {
  const env = accountEnv();
  const a = await publish(env);
  assert.deepEqual((await (await api(env, "/api/account")).json()).notices, []);
  sql(env, "UPDATE publications SET expires_at = ? WHERE public_id = ?", env.NOW() + 10 * DAY, a.id);
  const answer = await (await api(env, "/api/account", { headers: { "Accept-Language": "fr" } })).json();
  assert.equal(answer.notices.length, 1);
  assert.match(answer.notices[0].id, /^expiring-\d{4}-\d{2}-\d{2}$/);
  assert.equal(answer.notices[0].level, "info");
  assert.ok(!answer.notices[0].text.includes("A picture"), "in French");
  const from = env.EMAIL.sent.length;
  await runShareJobs(env, env.NOW(), ORIGIN);
  assert.equal(since(env, from).length, 0);
});

test("a failed sending is tried again by the next trigger", async () => {
  const env = accountEnv();
  const a = await publish(env);
  await signIn(env, { locale: "en" });
  sql(env, "UPDATE publications SET expires_at = ? WHERE public_id = ?", env.NOW() + 20 * DAY, a.id);
  const send = env.EMAIL.send;
  env.EMAIL.send = async () => {
    throw new Error("down");
  };
  await runShareJobs(env, env.NOW(), ORIGIN);
  assert.equal(env.SHARE_DB.sqlite.prepare("SELECT COUNT(*) AS n FROM mails_sent WHERE kind LIKE 'expiry%'").get().n, 0, "the claim is released");
  assert.equal(env.SHARE_DB.sqlite.prepare("SELECT ok FROM service_marks WHERE part = 'mail'").get().ok, 0, "observed");
  env.EMAIL.send = send;
  const from = env.EMAIL.sent.length;
  await runShareJobs(env, env.NOW() + 3600_000, ORIGIN);
  assert.equal(since(env, from).length, 1);
});

test("the mail texts file lists every text of the mails", () => {
  const src = ["mails.js", "messages.js", "mail-layout.js", "sign-in-mail.js"].map((f) => readFileSync(new URL(f, import.meta.url), "utf8")).join("\n");
  for (const m of src.matchAll(/\b(?:t|tr)\(\s*"((?:[^"\\]|\\.)*)"|count\(\s*"((?:[^"\\]|\\.)*)",\s*"((?:[^"\\]|\\.)*)"/g)) {
    for (const k of [m[1], m[2], m[3]].filter((x) => x !== undefined)) assert.ok(keys.has(k), `not a key: "${k}"`);
  }
});
