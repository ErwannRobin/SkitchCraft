// SkitchCraft Cloud, stage 2: accounts (sign-in by e-mail link), plans, storage, the watermark strip and Stripe.
import { test } from "node:test";
import assert from "node:assert/strict";
import worker from "./worker.js";
import { DEVICE_KEY, OTHER_KEY, fakeEmail, fakeImages, makePng, makeShareEnv, makeWebp, publishRequest } from "./share.fakes.js";
import { runShareJobs } from "./share-jobs.js";
import { setPlan, solidPng, stripHeight, stripLabel } from "./share-plans.js";
import { STRIPE_API_VERSION, stripeForm, verifyStripeSignature } from "./billing.js";
import { inspectImage } from "./share-image.js";
import { newSignInCode, timeText } from "./account.js";
import { LANGUAGES } from "../public/locales/index.js";
import { DatabaseSync } from "node:sqlite";
import { readFileSync, readdirSync } from "node:fs";

const DAY = 24 * 3600_000;
const ORIGIN = "https://skitchcraft.example";
const THIRD_KEY = "Q".repeat(43);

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
const get = (env, path, headers = {}) => call(env, new Request(`${ORIGIN}${path}`, { headers }));
async function publish(env, bytes = makePng(40, 30), options = {}) {
  const res = await call(env, publishRequest(bytes, options));
  return { res, body: await res.json() };
}
const path = (url) => new URL(url).pathname;
const accountEnv = (extra = {}) => makeShareEnv({ EMAIL: fakeEmail(), ...extra });

/** The 6-digit code of a sign-in mail (its plain-text version). */
const mailedCode = (mail) => /\b(\d{6})\b/.exec(mail.text)[1];

/** Asks for a sign-in, confirms the mailed link on its page, and polls once: the device is signed in. */
async function signIn(env, key = DEVICE_KEY, email = "ada@example.com") {
  const asked = await api(env, "/api/account/sign-in", { key, method: "POST", body: { email, device: "macOS", locale: "fr" } });
  assert.equal(asked.status, 202);
  const { request } = await asked.json();
  const mail = env.EMAIL.sent.at(-1);
  const code = mailedCode(mail);
  const link = /https:\/\/\S+\/account\/confirm\?t=[A-Za-z0-9_-]{43}/.exec(mail.text)[0];
  const token = new URL(link).searchParams.get("t");
  const page = await get(env, path(link) + new URL(link).search);
  assert.equal(page.status, 200);
  assert.ok(!(await page.text()).includes(code), "the page never shows the code");
  const confirmed = await call(env, new Request(`${ORIGIN}/account/confirm`, { method: "POST", headers: { Origin: ORIGIN, "Content-Type": "application/x-www-form-urlencoded" }, body: `t=${token}` }));
  assert.equal(confirmed.status, 200);
  assert.ok((await confirmed.text()).includes('href="/library"'), "the signed-in page links to the web library");
  const polled = await api(env, `/api/account/sign-in/${request}`, { key });
  return { request, code, mail, link, token, polled: await polled.json() };
}

test("sign-in by e-mail link: the link's page confirms with a POST, the app's poll signs the device in", async () => {
  const env = accountEnv();
  const { body: pic } = await publish(env);
  const before = await (await api(env, "/api/account")).json();
  assert.equal(before.signed_in, false);
  assert.equal(before.plan, "free");
  assert.equal(before.storage.count, 1);

  const asked = await api(env, "/api/account/sign-in", { method: "POST", body: { email: " Ada@Example.com ", device: "macOS", locale: "fr" } });
  assert.equal(asked.status, 202);
  const answer = await asked.json();
  const { request } = answer;
  assert.deepEqual(Object.keys(answer).sort(), ["expires_at", "poll_after", "request", "resend_after"], "no code in the answer");
  assert.equal(answer.poll_after, 3);
  assert.equal(answer.resend_after, 30);
  const mail = env.EMAIL.sent[0];
  const code = mailedCode(mail);
  assert.match(code, /^\d{6}$/);
  assert.equal(mail.to, "ada@example.com");
  assert.equal(mail.subject, "Connectez-vous à SkitchCraft sur macOS", "in the app's language");
  assert.ok(!mail.subject.includes(code), "never in the subject");
  const preheader = /<div style="display:none[^>]*>([^<]*)<\/div>/.exec(mail.html)[1];
  assert.ok(preheader && !preheader.includes(code), "never in the preheader");
  assert.ok(mail.html.includes(code) && mail.html.includes("https://skitchcraft.com/img/icon.png"), "the code and the logo");
  assert.ok(mail.html.includes("Votre code de vérification"), "the mail's body in the app's language too");
  // Only a keyed hash of the code is stored.
  const stored = env.SHARE_DB.sqlite.prepare("SELECT * FROM sign_ins WHERE id = ?").get(request);
  assert.ok(!Object.values(stored).some((v) => String(v).includes(code)), "the code is nowhere in the row");
  assert.match(stored.code_hash, /^[0-9a-f]{64}$/);
  const link = /https:\/\/\S+\/account\/confirm\?t=\S+/.exec(mail.text)[0];

  const pending = await (await api(env, `/api/account/sign-in/${request}`)).json();
  assert.deepEqual(pending, { status: "pending", poll_after: 3 });
  // A mail scanner opens the link (GET): nobody is signed in.
  const page = await get(env, path(link) + new URL(link).search);
  assert.equal(page.headers.get("Cache-Control"), "no-store");
  assert.equal((await (await api(env, `/api/account/sign-in/${request}`)).json()).status, "pending");
  // Another device cannot read this sign-in.
  assert.equal((await api(env, `/api/account/sign-in/${request}`, { key: OTHER_KEY })).status, 404);

  const token = new URL(link).searchParams.get("t");
  const post = (t) => call(env, new Request(`${ORIGIN}/account/confirm`, { method: "POST", headers: { Origin: ORIGIN, "Content-Type": "application/x-www-form-urlencoded" }, body: `t=${t}` }));
  assert.equal(page.headers.get("Set-Cookie"), null, "the GET signs no browser in");
  const confirmed = await post(token);
  assert.equal(confirmed.status, 200);
  // The click also signs this browser in to the web library.
  const cookie = /^(__Host-sc_library=[^;]*)/.exec(confirmed.headers.get("Set-Cookie") ?? "")?.[1];
  assert.ok(cookie, "a library session");
  const done = await (await api(env, `/api/account/sign-in/${request}`)).json();
  assert.equal(done.status, "done");
  assert.equal(done.account.signed_in, true);
  assert.equal(done.account.email, "ada@example.com");
  // The device became the account: same owner, the same addresses.
  assert.equal((await get(env, path(pic.url))).status, 200);
  const list = await (await api(env, "/api/share/exports")).json();
  assert.deepEqual(list.exports.map((x) => x.url), [pic.url]);
  // The link works once.
  assert.equal((await get(env, path(link) + new URL(link).search)).status, 200, "used: says signed in");
  const library = await get(env, "/library", { Cookie: cookie });
  assert.equal(library.status, 200);
  assert.ok((await library.text()).includes("ada@example.com"), "the library of the new account");
  const again = await post(token);
  assert.equal(again.headers.get("Set-Cookie"), null, "a used link starts no other session");
  assert.equal((await api(env, "/api/account/sign-in", { method: "POST", body: { email: "ada@example.com" } })).status, 409, "already signed in");
});

test("a second device signs in to the same account: every picture in one list, addresses kept", async () => {
  const env = accountEnv();
  const { body: first } = await publish(env, makePng(40, 30), { meta: { title: "first" } });
  await signIn(env, DEVICE_KEY);
  const { body: second } = await publish(env, makePng(20, 10), { key: OTHER_KEY, meta: { title: "second" } });
  const { polled } = await signIn(env, OTHER_KEY);
  assert.equal(polled.status, "done");
  assert.equal(polled.account.devices, 2);

  for (const key of [DEVICE_KEY, OTHER_KEY]) {
    const list = await (await api(env, "/api/share/exports", { key })).json();
    assert.deepEqual(list.exports.map((x) => x.title).sort(), ["first", "second"]);
  }
  // The permanent address is unchanged; the former namespace redirects to the account's.
  assert.equal((await get(env, path(second.permanent_url))).status, 200);
  const moved = await get(env, path(second.url));
  assert.equal(moved.status, 301);
  const ns = path(first.url).split("/")[1];
  assert.equal(new URL(moved.headers.get("Location")).pathname.split("/")[1], ns);
  assert.equal((await get(env, path(moved.headers.get("Location")))).status, 200);
  // Either device deletes any picture of the account.
  assert.equal((await api(env, `/api/share/exports/${first.id}`, { key: OTHER_KEY, method: "DELETE" })).status, 204);
  assert.equal((await get(env, path(first.raw_url))).status, 410);
});

test("signing out revokes this device's key; the pictures stay with the account", async () => {
  const env = accountEnv();
  await publish(env);
  await signIn(env);
  assert.equal((await api(env, "/api/account/sign-out", { method: "POST" })).status, 204);
  // The old key gets a distinct answer everywhere, so the app can offer to sign in again (#287, 5.3 E).
  for (const [p, method] of [["/api/account", "GET"], ["/api/share/exports", "GET"], ["/api/share/exports", "POST"], ["/api/account/sign-in", "POST"], ["/api/account/web-link", "POST"]]) {
    const res = await api(env, p, { method, body: method === "POST" ? { email: "ada@example.com" } : undefined });
    assert.equal(res.status, 401, `${method} ${p}`);
    const body = await res.json();
    assert.equal(body.error, "key_revoked");
    assert.equal(typeof body.message, "string");
  }
  // A new key signs in again and sees the picture.
  await signIn(env, THIRD_KEY);
  assert.equal((await (await api(env, "/api/share/exports", { key: THIRD_KEY })).json()).exports.length, 1);
  assert.equal((await api(env, "/api/account/sign-out", { method: "POST", key: OTHER_KEY })).status, 404);
});

test("the account's devices are listed, and one signs another out", async () => {
  const env = accountEnv();
  await publish(env);
  assert.equal((await api(env, "/api/account/devices")).status, 409, "not signed in");
  assert.equal((await api(env, "/api/account/devices", { key: THIRD_KEY })).status, 404, "never seen");
  await signIn(env);
  await signIn(env, OTHER_KEY);
  const res = await api(env, "/api/account/devices");
  assert.equal(res.headers.get("Cache-Control"), "no-store");
  const { devices } = await res.json();
  assert.equal(devices.length, 2);
  assert.equal(devices.filter((d) => d.current).length, 1);
  for (const d of devices) assert.deepEqual(Object.keys(d).sort(), ["current", "id", "label", "last_used_at"]);
  const other = devices.find((d) => !d.current);
  assert.equal((await api(env, "/api/account/devices/0000000000000000", { method: "DELETE" })).status, 404);
  assert.equal((await api(env, "/api/account/devices", { method: "POST" })).status, 405);
  // A device of nobody's account cannot sign it out.
  await publish(env, makePng(4, 3), { key: THIRD_KEY });
  assert.equal((await api(env, `/api/account/devices/${other.id}`, { key: THIRD_KEY, method: "DELETE" })).status, 409);
  assert.equal((await api(env, `/api/account/devices/${other.id}`, { method: "DELETE" })).status, 204);
  assert.equal((await (await api(env, "/api/account", { key: OTHER_KEY })).json()).error, "key_revoked");
  assert.equal((await (await api(env, "/api/account/devices")).json()).devices.length, 1);
});

test("sign-in links expire, are limited per address, and need the mail service", async () => {
  const env = accountEnv();
  const asked = await (await api(env, "/api/account/sign-in", { method: "POST", body: { email: "ada@example.com" } })).json();
  const link = /https:\/\/\S+\/account\/confirm\?t=\S+/.exec(env.EMAIL.sent[0].text)[0];
  env.advance(31 * 60_000);
  assert.equal((await get(env, path(link) + new URL(link).search)).status, 410);
  assert.equal((await (await api(env, `/api/account/sign-in/${asked.request}`)).json()).status, "expired");
  assert.equal((await get(env, "/account/confirm?t=nonsense")).status, 410);

  for (let i = 0; i < 4; i++) assert.equal((await api(env, "/api/account/sign-in", { method: "POST", body: { email: "ada@example.com" } })).status, 202);
  assert.equal((await api(env, "/api/account/sign-in", { method: "POST", body: { email: "ada@example.com" } })).status, 429, "5 an hour per address");
  assert.equal((await api(env, "/api/account/sign-in", { method: "POST", body: { email: "not an address" } })).status, 400);

  const noMail = makeShareEnv();
  assert.equal((await api(noMail, "/api/account/sign-in", { method: "POST", body: { email: "ada@example.com" } })).status, 503);
  assert.equal((await api(noMail, "/api/account")).status, 200);
  assert.equal((await api(noMail, "/api/account", { key: null })).status, 401);
});

test("a new sign-in cancels the device's earlier one", async () => {
  const env = accountEnv();
  const one = await (await api(env, "/api/account/sign-in", { method: "POST", body: { email: "ada@example.com" } })).json();
  await api(env, "/api/account/sign-in", { method: "POST", body: { email: "bob@example.com" } });
  const link = /https:\/\/\S+\/account\/confirm\?t=\S+/.exec(env.EMAIL.sent[0].text)[0];
  assert.equal((await get(env, path(link) + new URL(link).search)).status, 410);
  assert.equal((await (await api(env, `/api/account/sign-in/${one.request}`)).json()).status, "cancelled");
});

test("storage: Free has its limit, Pro more, and back on Free a grace period", async () => {
  const small = makePng(4, 3);
  const env = accountEnv({ SHARE_LIMITS: JSON.stringify({ freeStorageBytes: small.length + 10, proStorageBytes: 100_000 }) });
  await publish(env, small, { meta: { title: "a" } });
  const refused = await publish(env, makePng(30, 30), { meta: { title: "b" } });
  assert.equal(refused.res.status, 403);
  assert.equal(refused.body.error, "quota_exceeded");
  await signIn(env);
  const owner = env.SHARE_DB.sqlite.prepare("SELECT owner_id FROM accounts").get().owner_id;
  await setPlan(env, null, ORIGIN, owner, "pro");
  assert.equal((await publish(env, makePng(30, 30), { meta: { title: "b" } })).res.status, 201);
  await setPlan(env, null, ORIGIN, owner, "free");
  const state = await (await api(env, "/api/account")).json();
  assert.equal(state.storage.over, true);
  assert.ok(state.storage.grace_until, "a grace period");
  assert.equal((await publish(env, makePng(31, 30), { meta: { title: "c" } })).res.status, 201, "during the grace period");
  env.advance(15 * DAY);
  assert.equal((await publish(env, makePng(32, 30), { meta: { title: "d" } })).res.status, 403, "after it");
  // Nothing was deleted.
  assert.equal((await (await api(env, "/api/share/exports")).json()).exports.length, 3);
});

test("the strip: Free pictures get it, at the same address; Pro removes it at once; back on Free it returns", async () => {
  const images = fakeImages();
  const env = accountEnv({ IMAGES: images });
  const master = makeWebp(400, 300);
  const { body } = await publish(env, master);
  const strip = stripHeight(400);
  assert.equal(body.watermarked, true);
  assert.deepEqual([body.width, body.height], [400, 300 + strip], "the rendition's size");
  assert.ok(body.raw_url.endsWith(".webp"), "same format, so the same address");
  const marked = new Uint8Array(await (await get(env, path(body.raw_url))).arrayBuffer());
  assert.deepEqual([inspectImage(marked).width, inspectImage(marked).height], [400, 300 + strip]);
  assert.equal(images.calls[0].format, "image/webp");
  assert.deepEqual(images.calls[0].ops[0], ["transform", { border: { top: 0, left: 0, right: 0, bottom: strip } }], "a strip under the picture, covering no pixel");

  await signIn(env);
  const owner = env.SHARE_DB.sqlite.prepare("SELECT owner_id FROM accounts").get().owner_id;
  await setPlan(env, null, ORIGIN, owner, "pro");
  const plain = await get(env, path(body.raw_url));
  assert.deepEqual(new Uint8Array(await plain.arrayBuffer()), master, "Pro: the exact master at the same address");
  const etag = plain.headers.get("ETag");
  const listed = (await (await api(env, "/api/share/exports")).json()).exports[0];
  assert.equal(listed.watermarked, false);
  assert.equal(listed.expires_at, null, "Pro pictures do not expire");

  await setPlan(env, null, ORIGIN, owner, "free");
  const again = await get(env, path(body.raw_url));
  assert.notEqual(again.headers.get("ETag"), etag);
  assert.equal(inspectImage(new Uint8Array(await again.arrayBuffer())).height, 300 + strip);
  assert.equal(images.calls.length, 2, "made again from the master (Pro dropped the unused rendition)");
});

test("stage 1 pictures keep no strip; a failed strip is served without it and the daily job adds it", async () => {
  const images = fakeImages();
  const env = accountEnv({ IMAGES: images });
  const { body: old } = await publish(env, makePng(40, 30), { meta: { title: "old" } });
  env.SHARE_DB.sqlite.prepare("UPDATE publications SET recipe = 'none', rendition_key = master_key, rendition_width = width, rendition_height = height, rendition_bytes = bytes, watermark_exempt = 1").run();
  images.fail = true;
  const { body: fresh } = await publish(env, makePng(50, 30), { meta: { title: "fresh" } });
  assert.equal(fresh.watermarked, false, "fail open: the link works");
  images.fail = false;
  const report = await runShareJobs(env, env.NOW(), ORIGIN);
  assert.equal(report.renditions.marked, 1);
  assert.equal(inspectImage(new Uint8Array(await (await get(env, path(fresh.raw_url))).arrayBuffer())).height, 30 + stripHeight(50));
  assert.equal(inspectImage(new Uint8Array(await (await get(env, path(old.raw_url))).arrayBuffer())).height, 30, "exempt");
});

test("Pro pictures do not expire; back on Free they get a full year", async () => {
  const env = accountEnv();
  const { body } = await publish(env);
  await signIn(env);
  const owner = env.SHARE_DB.sqlite.prepare("SELECT owner_id FROM accounts").get().owner_id;
  await setPlan(env, null, ORIGIN, owner, "pro");
  env.advance(400 * DAY);
  await runShareJobs(env, env.NOW(), ORIGIN);
  assert.equal((await get(env, path(body.raw_url))).status, 200);
  await setPlan(env, null, ORIGIN, owner, "free");
  env.advance(300 * DAY);
  await runShareJobs(env, env.NOW(), ORIGIN);
  const row = env.SHARE_DB.sqlite.prepare("SELECT status FROM publications").get();
  assert.equal(row.status, "active");
});

// ---- Stripe ----

const STRIPE_ENV = { STRIPE_SECRET_KEY: "sk_test_x", STRIPE_WEBHOOK_SECRET: "whsec_test", STRIPE_PRICE_MONTH: "price_m", STRIPE_PRICE_YEAR: "price_y" };

function fakeStripe(subscriptions = {}, customers = {}) {
  const calls = [];
  const fetch = async (url, init) => {
    const u = new URL(url);
    calls.push({ path: u.pathname, method: init.method, body: new URLSearchParams(init.body ?? ""), version: new Headers(init.headers).get("Stripe-Version") });
    if (u.pathname === "/v1/checkout/sessions") return Response.json({ id: "cs_1", url: "https://checkout.stripe.example/cs_1" });
    if (u.pathname === "/v1/billing_portal/sessions") return Response.json({ url: "https://billing.stripe.example/p_1" });
    const customer = /^\/v1\/customers\/(.+)$/.exec(u.pathname);
    if (customer && customers[customer[1]]) return Response.json(customers[customer[1]]);
    const sub = /^\/v1\/subscriptions\/(.+)$/.exec(u.pathname);
    if (sub && subscriptions[sub[1]]) return Response.json(subscriptions[sub[1]]);
    return Response.json({ error: { code: "resource_missing" } }, { status: 404 });
  };
  return { calls, fetch };
}

async function signed(env, event, secret = STRIPE_ENV.STRIPE_WEBHOOK_SECRET) {
  const payload = JSON.stringify(event);
  const t = Math.floor(env.NOW() / 1000);
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const sig = [...new Uint8Array(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(`${t}.${payload}`)))].map((b) => b.toString(16).padStart(2, "0")).join("");
  return call(env, new Request(`${ORIGIN}/api/stripe/webhook`, { method: "POST", headers: { "Stripe-Signature": `t=${t},v1=${sig}` }, body: payload }));
}

test("checkout and portal need a signed-in account; checkout asks Stripe for the Pro subscription", async () => {
  const stripe = fakeStripe();
  const env = accountEnv({ ...STRIPE_ENV, STRIPE_FETCH: stripe.fetch });
  await publish(env);
  assert.equal((await api(env, "/api/account/checkout", { method: "POST", body: { interval: "year" } })).status, 403, "signed out");
  await signIn(env);
  const state = await (await api(env, "/api/account")).json();
  assert.equal(state.purchases, true);
  assert.deepEqual(state.prices, { month: "€3.99", year: "€39" });
  const res = await api(env, "/api/account/checkout", { method: "POST", body: { interval: "year" } });
  assert.equal(res.status, 200);
  assert.equal((await res.json()).url, "https://checkout.stripe.example/cs_1");
  const sent = stripe.calls[0].body;
  assert.equal(stripe.calls[0].version, STRIPE_API_VERSION);
  const owner = env.SHARE_DB.sqlite.prepare("SELECT owner_id FROM accounts").get().owner_id;
  assert.equal(sent.get("mode"), "subscription");
  assert.equal(sent.get("line_items[0][price]"), "price_y");
  assert.equal(sent.get("client_reference_id"), owner);
  assert.equal(sent.get("subscription_data[metadata][owner_id]"), owner);
  assert.equal(sent.get("customer_email"), "ada@example.com");
  assert.equal(sent.get("currency"), "eur");
  assert.equal(sent.get("success_url"), `${ORIGIN}/account/done`);
  assert.equal(sent.get("cancel_url"), `${ORIGIN}/account/cancelled`, "a cancelled payment does not say all set");
  const cancelled = await (await get(env, "/account/cancelled")).text();
  assert.ok(cancelled.includes("No payment was made") && !cancelled.includes("Thank you") && cancelled.includes('href="/pricing"'));
  assert.ok(cancelled.includes('href="skitchcraft://cloud/account"'), "back to the app by the deep link");
  const done = await (await get(env, "/account/done")).text();
  assert.ok(done.includes("Thank you") && done.includes('href="skitchcraft://cloud/account"') && !done.includes("You are on"), "no session: the page claims no plan");
  assert.equal((await api(env, "/api/account/checkout", { method: "POST", body: { interval: "week" } })).status, 400);
  assert.equal((await api(env, "/api/account/portal", { method: "POST" })).status, 404, "no customer yet");
  // Without Stripe configured, the app offers no purchase.
  assert.equal((await (await api(makeShareEnv(), "/api/account")).json()).purchases, false);
});

test("dollar prices: buyers in a dollar country see and pay dollars; a customer keeps their currency", async () => {
  const prices = JSON.stringify({ eur: { month: "€3.99", year: "€39" }, usd: { month: "$4.99", year: "$49" } });
  const stripe = fakeStripe({}, { cus_eur: { id: "cus_eur", currency: "eur" } });
  const env = accountEnv({ ...STRIPE_ENV, PRO_PRICES: prices, STRIPE_FETCH: stripe.fetch });
  await publish(env);
  await signIn(env);
  const us = { "CF-IPCountry": "US" };
  assert.deepEqual((await (await api(env, "/api/account", { headers: us })).json()).prices, { month: "$4.99", year: "$49" });
  assert.deepEqual((await (await api(env, "/api/account", { headers: { "CF-IPCountry": "FR" } })).json()).prices, { month: "€3.99", year: "€39" });
  assert.deepEqual((await (await api(env, "/api/account")).json()).prices, { month: "€3.99", year: "€39" }, "no country: euros");
  assert.equal((await api(env, "/api/account/checkout", { method: "POST", body: { interval: "month" }, headers: us })).status, 200);
  assert.equal(stripe.calls.at(-1).body.get("currency"), "usd");
  assert.equal((await api(env, "/api/account/checkout", { method: "POST", body: { interval: "month" }, headers: { "CF-IPCountry": "DE" } })).status, 200);
  assert.equal(stripe.calls.at(-1).body.get("currency"), "eur");
  // A customer who paid in euros before keeps euros, even from the United States.
  env.SHARE_DB.sqlite.prepare("UPDATE accounts SET stripe_customer_id = 'cus_eur'").run();
  assert.equal((await api(env, "/api/account/checkout", { method: "POST", body: { interval: "year" }, headers: us })).status, 200);
  assert.equal(stripe.calls.at(-1).body.get("currency"), "eur");
  // Without a "usd" entry (or with the older flat form), everyone pays euros.
  const flat = accountEnv({ ...STRIPE_ENV, PRO_PRICES: JSON.stringify({ month: "€4", year: "€40" }), STRIPE_FETCH: fakeStripe().fetch });
  await publish(flat);
  await signIn(flat);
  assert.deepEqual((await (await api(flat, "/api/account", { headers: us })).json()).prices, { month: "€4", year: "€40" });
});

test("Stripe webhooks: signed only, once each; the subscription's status sets the plan", async () => {
  const subscriptions = {};
  const stripe = fakeStripe(subscriptions);
  const images = fakeImages();
  const env = accountEnv({ ...STRIPE_ENV, STRIPE_FETCH: stripe.fetch, IMAGES: images });
  const { body } = await publish(env, makePng(400, 300));
  assert.equal(body.watermarked, true);
  await signIn(env);
  const owner = env.SHARE_DB.sqlite.prepare("SELECT owner_id FROM accounts").get().owner_id;
  subscriptions.sub_1 = { id: "sub_1", customer: "cus_1", status: "active", cancel_at_period_end: false, metadata: { owner_id: owner },
    items: { data: [{ price: { id: "price_y", recurring: { interval: "year" } }, current_period_end: 1_800_000_000 }] } };

  const forged = await call(env, new Request(`${ORIGIN}/api/stripe/webhook`, { method: "POST", headers: { "Stripe-Signature": "t=1,v1=00" }, body: "{}" }));
  assert.equal(forged.status, 400);
  assert.equal((await signed(env, { id: "evt_0", type: "customer.subscription.created", data: { object: { id: "sub_1" } } }, "whsec_other")).status, 400);
  // A forged webhook is not a received one (/api/health); the strip drawn and the sign-in mail are observed.
  const mark = (part) => env.SHARE_DB.sqlite.prepare("SELECT ok FROM service_marks WHERE part = ?").get(part)?.ok;
  assert.equal(mark("payment"), undefined);
  assert.equal(mark("images"), 1);
  assert.equal(mark("mail"), 1);

  const completed = { id: "evt_1", type: "checkout.session.completed", data: { object: { mode: "subscription", client_reference_id: owner, customer: "cus_1", subscription: "sub_1" } } };
  assert.equal((await signed(env, completed)).status, 200);
  let state = await (await api(env, "/api/account")).json();
  assert.equal(state.plan, "pro");
  assert.deepEqual(state.subscription, { status: "active", interval: "year", plan: "pro", period_end: new Date(1_800_000_000_000).toISOString(), cancel_at_period_end: false });
  assert.equal(state.watermark, false);
  assert.equal(state.strip_pending, 0, "every strip removed");
  assert.equal(state.retention_days, null);
  assert.equal(inspectImage(new Uint8Array(await (await get(env, path(body.raw_url))).arrayBuffer())).height, 300, "the strip went");
  assert.equal(mark("payment"), 1);
  assert.equal((await (await signed(env, completed)).json()).duplicate, true);

  const portal = await api(env, "/api/account/portal", { method: "POST" });
  assert.equal((await portal.json()).url, "https://billing.stripe.example/p_1");
  assert.equal(stripe.calls.at(-1).body.get("customer"), "cus_1");
  assert.equal((await api(env, "/api/account/checkout", { method: "POST", body: { interval: "month" } })).status, 409, "already Pro");

  // The payment lapses: Free again, nothing deleted, the strip back.
  subscriptions.sub_1 = { ...subscriptions.sub_1, status: "canceled" };
  assert.equal((await signed(env, { id: "evt_2", type: "customer.subscription.deleted", data: { object: { id: "sub_1" } } })).status, 200);
  state = await (await api(env, "/api/account")).json();
  assert.equal(state.plan, "free");
  assert.ok(state.storage.grace_until);
  assert.equal(inspectImage(new Uint8Array(await (await get(env, path(body.raw_url))).arrayBuffer())).height, 300 + stripHeight(400));
  assert.equal((await (await api(env, "/api/share/exports")).json()).exports.length, 1);
  // Every request (subscriptions, portal) names the pinned API version (5.3 M).
  assert.ok(stripe.calls.length >= 3);
  assert.deepEqual([...new Set(stripe.calls.map((c) => c.version))], [STRIPE_API_VERSION]);
});

test("Stripe webhooks read only ids, whatever the endpoint's API version", async () => {
  const subscriptions = {};
  const stripe = fakeStripe(subscriptions);
  const env = accountEnv({ ...STRIPE_ENV, STRIPE_FETCH: stripe.fetch, IMAGES: fakeImages() });
  await publish(env, makePng(400, 300));
  await signIn(env);
  const owner = env.SHARE_DB.sqlite.prepare("SELECT owner_id FROM accounts").get().owner_id;
  subscriptions.sub_9 = { id: "sub_9", customer: { id: "cus_9" }, status: "active", metadata: { owner_id: owner },
    items: { data: [{ price: { id: "price_m", recurring: { interval: "month" } }, current_period_end: 1_800_000_000 }] } };
  // Expanded objects, another version and unknown fields.
  const completed = { id: "evt_9", api_version: "2099-01-01.zinnia", type: "checkout.session.completed",
    data: { object: { mode: "subscription", client_reference_id: owner, customer: { id: "cus_9", object: "customer" }, subscription: { id: "sub_9" }, brand_new: [1] } } };
  assert.equal((await signed(env, completed)).status, 200);
  assert.equal((await (await api(env, "/api/account")).json()).plan, "pro");
  assert.equal(env.SHARE_DB.sqlite.prepare("SELECT stripe_customer_id FROM accounts").get().stripe_customer_id, "cus_9");
  assert.equal(stripe.calls.at(-1).version, STRIPE_API_VERSION, "the subscription is fetched again with the pinned version");
  // Odd events are acknowledged, not retried forever.
  for (const [i, event] of [{ type: "invoice.brand_new_event", data: { object: { id: "in_1" } } }, { type: 42 }, { type: "customer.subscription.updated", data: null }].entries()) {
    assert.equal((await signed(env, { id: `evt_odd_${i}`, ...event })).status, 200, JSON.stringify(event));
  }
  assert.equal((await signed(env, null)).status, 400);
});

test("Stripe helpers: nested form fields, signatures with a tolerance", async () => {
  assert.equal(stripeForm({ a: 1, b: [{ c: "x" }], d: { e: true }, f: undefined }).toString(), "a=1&b%5B0%5D%5Bc%5D=x&d%5Be%5D=true");
  const t = 1_700_000_000;
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode("s"), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const sig = [...new Uint8Array(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(`${t}.body`)))].map((b) => b.toString(16).padStart(2, "0")).join("");
  assert.equal(await verifyStripeSignature("s", `t=${t},v1=bad,v1=${sig}`, "body", t + 10), true);
  assert.equal(await verifyStripeSignature("s", `t=${t},v1=${sig}`, "body", t + 600), false, "too old");
  assert.equal(await verifyStripeSignature("s", `t=${t},v1=${sig}`, "other", t), false);
  assert.equal(await verifyStripeSignature("s", null, "body", t), false);
});

test("strip helpers: size, words and a real PNG of one colour", async () => {
  assert.equal(stripHeight(100), 22);
  assert.equal(stripHeight(1000), 35);
  assert.equal(stripHeight(4000), 56);
  assert.equal(stripLabel(200), "skitchcraft.com");
  assert.equal(stripLabel(1200), "Made with SkitchCraft · skitchcraft.com");
  const png = await solidPng(30, 5);
  assert.deepEqual([inspectImage(png).format, inspectImage(png).width, inspectImage(png).height], ["png", 30, 5]);
});

test("the admin page gives Pro by hand, and takes it back", async () => {
  const { shareAction } = await import("./share-admin.js");
  const env = accountEnv({ IMAGES: fakeImages() });
  const { body } = await publish(env, makePng(400, 300));
  const act = async (action) => (await shareAction({ id: body.id, action }, env, null)).status;
  assert.equal(await act("set_pro"), 200);
  assert.equal((await (await api(env, "/api/account")).json()).plan, "pro");
  assert.equal(inspectImage(new Uint8Array(await (await get(env, path(body.raw_url))).arrayBuffer())).height, 300);
  assert.equal(await act("set_free"), 200);
  assert.equal((await (await api(env, "/api/account")).json()).plan, "free");
  assert.ok(env.SHARE_DB.sqlite.prepare("SELECT COUNT(*) AS n FROM events WHERE kind = 'admin_set_free'").get().n);
});

test("Studio: hidden until its prices are set; checkout with a plan, without one (Pro), or an unknown one", async () => {
  const stripe = fakeStripe();
  const env = accountEnv({ ...STRIPE_ENV, STRIPE_FETCH: stripe.fetch });
  await publish(env);
  await signIn(env);
  let state = await (await api(env, "/api/account")).json();
  assert.equal(state.plan_label, "Free");
  assert.equal(state.plan_rank, 0);
  assert.deepEqual(state.can_upgrade_to, ["pro"], "Studio is not on sale");
  assert.equal(state.retention_days, 365);
  assert.deepEqual(state.notices, []);
  assert.equal(state.strip_pending, 0);
  const refused = await api(env, "/api/account/checkout", { method: "POST", body: { interval: "year", plan: "studio" } });
  assert.equal(refused.status, 409);
  assert.equal((await refused.json()).error, "plan_unavailable");
  for (const plan of ["free", "platinum", 7]) {
    assert.equal((await (await api(env, "/api/account/checkout", { method: "POST", body: { interval: "month", plan } })).json()).error, "plan_unavailable");
  }
  assert.equal(stripe.calls.length, 0);
  assert.equal((await api(env, "/api/account/checkout", { method: "POST", body: { interval: "month", plan: "pro" } })).status, 200);
  assert.equal(stripe.calls.at(-1).body.get("line_items[0][price]"), "price_m");

  const studio = accountEnv({ ...STRIPE_ENV, STRIPE_PRICE_STUDIO_MONTH: "price_sm", STRIPE_PRICE_STUDIO_YEAR: "price_sy", STRIPE_FETCH: stripe.fetch });
  await publish(studio);
  await signIn(studio);
  state = await (await api(studio, "/api/account")).json();
  assert.deepEqual(state.can_upgrade_to, ["pro", "studio"]);
  assert.deepEqual(state.prices, { month: "€3.99", year: "€39" }, "prices stay Pro's");
  assert.equal((await api(studio, "/api/account/checkout", { method: "POST", body: { interval: "year", plan: "studio" } })).status, 200);
  assert.equal(stripe.calls.at(-1).body.get("line_items[0][price]"), "price_sy");
  assert.equal((await api(studio, "/api/account/checkout", { method: "POST", body: { interval: "year" } })).status, 200);
  assert.equal(stripe.calls.at(-1).body.get("line_items[0][price]"), "price_y", "no plan: Pro, forever");
});

test("a Studio subscription sets the Studio plan: its label, rank, storage and no strip", async () => {
  const subscriptions = {};
  const stripe = fakeStripe(subscriptions);
  const env = accountEnv({ ...STRIPE_ENV, STRIPE_PRICE_STUDIO_MONTH: "price_sm", STRIPE_PRICE_STUDIO_YEAR: "price_sy", STRIPE_FETCH: stripe.fetch, IMAGES: fakeImages() });
  await publish(env, makePng(400, 300));
  await signIn(env);
  const owner = env.SHARE_DB.sqlite.prepare("SELECT owner_id FROM accounts").get().owner_id;
  subscriptions.sub_s = { id: "sub_s", customer: "cus_s", status: "past_due", cancel_at_period_end: false, metadata: { owner_id: owner },
    items: { data: [{ price: { id: "price_sm", recurring: { interval: "month" } }, current_period_end: 1_800_000_000 }] } };
  assert.equal((await signed(env, { id: "evt_s", type: "customer.subscription.created", data: { object: { id: "sub_s" } } })).status, 200);
  const state = await (await api(env, "/api/account", { headers: { "Accept-Language": "fr" } })).json();
  assert.equal(state.plan, "studio");
  assert.equal(state.plan_label, "Studio");
  assert.equal(state.plan_rank, 2);
  assert.deepEqual(state.can_upgrade_to, []);
  assert.equal(state.subscription.plan, "studio");
  assert.equal(state.storage.limit, 500 * 1024 ** 3);
  assert.equal(state.watermark, false);
  assert.equal(state.retention_days, null);
  assert.deepEqual(state.notices.map((n) => [n.id, n.level]), [["payment_failed", "warning"]], "a failed payment is a notice");
});

test("strip_pending counts the pictures that still carry the strip on a plan without it", async () => {
  const env = accountEnv({ IMAGES: fakeImages() });
  await publish(env, makePng(400, 300));
  const owner = env.SHARE_DB.sqlite.prepare("SELECT owner_id FROM publications").get().owner_id;
  assert.equal(env.SHARE_DB.sqlite.prepare("SELECT recipe FROM publications").get().recipe, "strip-1");
  // As if Pro had just been given and the strip were not removed yet.
  env.SHARE_DB.sqlite.prepare("UPDATE owners SET plan = 'pro' WHERE id = ?").run(owner);
  const state = await (await api(env, "/api/account")).json();
  assert.equal(state.strip_pending, 1);
  assert.equal(state.plan_label, "Pro");
  assert.equal(state.plan_rank, 1);
});

test("notices: from NOTICES, in the request's language, for everybody or for some plans", async () => {
  const NOTICES = JSON.stringify([
    { id: "maint", level: "warning", text: { en: "Maintenance tonight.", fr: "Maintenance ce soir." }, action: { label: { en: "Details" }, url: "https://status.example/1" } },
    { id: "free-only", level: "brand_new_level", text: "Hello Free.", plans: ["free"] },
    { id: "", text: "no id" },
    { id: "no-text" },
    { id: "bad-url", text: "x", action: { label: "y", url: "javascript:alert(1)" } },
  ]);
  const env = accountEnv({ NOTICES });
  await publish(env);
  const state = await (await api(env, "/api/account", { headers: { "Accept-Language": "fr-FR,fr;q=0.9" } })).json();
  assert.deepEqual(state.notices, [
    { id: "maint", level: "warning", text: "Maintenance ce soir.", action: { label: "Details", url: "https://status.example/1" } },
    { id: "free-only", level: "brand_new_level", text: "Hello Free." },
    { id: "bad-url", level: "info", text: "x" },
  ]);
  const config = await (await get(env, "/api/share/config")).json();
  assert.deepEqual(config.notices.map((n) => n.id), ["maint", "bad-url"], "plan notices are for accounts only");
  assert.equal(config.notices[0].text, "Maintenance tonight.");
  assert.deepEqual((await (await get(accountEnv({ NOTICES: "not json" }), "/api/share/config")).json()).notices, []);
});

// ---- the typed code (issue #287, 5.3 J) ----

async function askCode(env, key = DEVICE_KEY, email = "ada@example.com") {
  const asked = await api(env, "/api/account/sign-in", { key, method: "POST", body: { email, device: "macOS", locale: "en" } });
  assert.equal(asked.status, 202);
  const { request } = await asked.json();
  return { request, code: mailedCode(env.EMAIL.sent.at(-1)) };
}
const typeCode = (env, request, code, key = DEVICE_KEY) => api(env, `/api/account/sign-in/${request}/code`, { key, method: "POST", body: { code } });
const otherCode = (code) => String((Number(code) + 1) % 1_000_000).padStart(6, "0");

test("typed code: the mailed code signs in the device that asked, as a poll would", async () => {
  const env = accountEnv();
  await publish(env);
  const { request, code } = await askCode(env);
  // Another device's key cannot use it, even with the right code.
  assert.equal((await typeCode(env, request, code, OTHER_KEY)).status, 404);
  const res = await typeCode(env, request, ` ${code.slice(0, 3)} ${code.slice(3)} `);
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body.status, "done");
  assert.equal(body.account.signed_in, true);
  assert.equal(body.account.email, "ada@example.com");
  assert.equal(body.poll_after, 3);
  assert.ok(!JSON.stringify(body).includes(code), "never in an answer");
  // The link of the same mail now says signed in; the poll says done.
  assert.equal((await (await api(env, `/api/account/sign-in/${request}`)).json()).status, "done");
  assert.equal((await typeCode(env, request, "12a456")).status, 400, "a malformed code");
});

test("typed code: wrong codes count down, the fifth cancels the request", async () => {
  const env = accountEnv();
  const { request, code } = await askCode(env);
  const wrong = otherCode(code);
  for (let left = 4; left >= 0; left--) {
    const res = await typeCode(env, request, wrong);
    assert.equal(res.status, 400);
    const body = await res.json();
    assert.equal(body.error, "wrong_code");
    assert.equal(body.attempts_left, left);
    assert.equal(typeof body.message, "string");
  }
  const after = await typeCode(env, request, code);
  assert.equal(after.status, 410, "even the right code: the request is cancelled");
  assert.equal((await after.json()).error, "expired");
  assert.equal((await (await api(env, `/api/account/sign-in/${request}`)).json()).status, "cancelled");
  const link = /https:\/\/\S+\/account\/confirm\?t=\S+/.exec(env.EMAIL.sent[0].text)[0];
  assert.equal((await get(env, path(link) + new URL(link).search)).status, 410, "the link of the cancelled request too");
});

test("typed code: works for 10 minutes; too many wrong codes are limited across requests", async () => {
  const env = accountEnv();
  const { request, code } = await askCode(env);
  env.advance(10 * 60_000 + 1000);
  const late = await typeCode(env, request, code);
  assert.equal(late.status, 410);
  assert.equal((await late.json()).error, "expired");

  // 15 wrong codes from one device in an hour: then rate_limited, even for a new request.
  for (let i = 0; i < 3; i++) {
    const r = await askCode(env);
    for (let j = 0; j < 5; j++) assert.equal((await typeCode(env, r.request, otherCode(r.code))).status, 400);
  }
  const r = await askCode(env);
  const limited = await typeCode(env, r.request, r.code);
  assert.equal(limited.status, 429);
  assert.equal((await limited.json()).error, "rate_limited");
  assert.ok(limited.headers.get("Retry-After"));
  // The link still works.
  const link = /https:\/\/\S+\/account\/confirm\?t=\S+/.exec(env.EMAIL.sent.at(-1).text)[0];
  assert.equal((await call(env, new Request(`${ORIGIN}/account/confirm`, { method: "POST", headers: { Origin: ORIGIN, "Content-Type": "application/x-www-form-urlencoded" }, body: `t=${new URL(link).searchParams.get("t")}` }))).status, 200);
  assert.equal((await (await api(env, `/api/account/sign-in/${r.request}`)).json()).status, "done");
});

test("the link's page shows the device, the time and the account, and can refuse the request", async () => {
  const env = accountEnv();
  const { request } = await askCode(env);
  const link = /https:\/\/\S+\/account\/confirm\?t=\S+/.exec(env.EMAIL.sent[0].text)[0];
  const html = await (await get(env, path(link) + new URL(link).search)).text();
  assert.ok(html.includes("SkitchCraft on macOS") && html.includes("ada@example.com") && html.includes('datetime="2026-12-01T12:00:00.000Z"'));
  assert.ok(!html.includes("198.51.100"), "no address");
  const refused = await call(env, new Request(`${ORIGIN}/account/confirm`, { method: "POST", headers: { Origin: ORIGIN, "Content-Type": "application/x-www-form-urlencoded" }, body: `t=${new URL(link).searchParams.get("t")}&do=refuse` }));
  assert.equal(refused.status, 200);
  assert.equal(refused.headers.get("Set-Cookie"), null);
  assert.equal((await (await api(env, `/api/account/sign-in/${request}`)).json()).status, "cancelled");
});

// ---- deleting the account (issue #287, 5.3 K) ----

async function fullAccount(env) {
  const { body: one } = await publish(env, makePng(40, 30));
  await publish(env, makePng(41, 30));
  await signIn(env);
  const db = env.SHARE_DB.sqlite;
  const owner = db.prepare("SELECT owner_id FROM accounts").get().owner_id;
  const pub = db.prepare("SELECT id FROM publications WHERE public_id = ?").get(one.id).id;
  db.prepare("INSERT INTO folders (id, owner_id, name, created_at, updated_at) VALUES ('f_1', ?, 'Work', 1, 1)").run(owner);
  db.prepare("INSERT INTO tags (id, owner_id, name, name_key, color, created_at, updated_at) VALUES ('t_1', ?, 'Bug', 'bug', '#ff0000', 1, 1)").run(owner);
  db.prepare("INSERT INTO publication_tags (publication_id, tag_id, created_at) VALUES (?, 't_1', 1)").run(pub);
  db.prepare("INSERT INTO reports (publication_id, reason, ip_hash, created_at) VALUES (?, 'spam', 'x', 1)").run(pub);
  db.prepare("INSERT INTO subscriptions (owner_id, stripe_subscription_id, stripe_customer_id, status, price_id, interval, updated_at) VALUES (?, 'sub_d', 'cus_d', 'active', 'price_y', 'year', 1)").run(owner);
  db.prepare("UPDATE owners SET plan = 'pro' WHERE id = ?").run(owner);
  return owner;
}

const remaining = (db, owner) => Object.fromEntries(["publications", "folders", "tags", "publication_tags", "reports", "slug_aliases", "namespace_aliases", "web_sessions", "web_links", "sign_ins", "subscriptions", "accounts"]
  .map((table) => [table, db.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get().n]));

test("DELETE /api/account cancels the subscription and erases the account; its key is revoked", async () => {
  const stripe = fakeStripe();
  const env = accountEnv({ ...STRIPE_ENV, STRIPE_FETCH: stripe.fetch });
  const owner = await fullAccount(env);
  assert.ok(env.SHARE.objects.size > 0);
  const db = env.SHARE_DB.sqlite;
  db.exec("PRAGMA foreign_keys = ON"); // as D1 does
  // A device that never signed in has no account to delete.
  await publish(env, makePng(5, 5), { key: OTHER_KEY });
  assert.equal((await api(env, "/api/account", { key: OTHER_KEY, method: "DELETE" })).status, 409);

  const res = await api(env, "/api/account", { method: "DELETE" });
  assert.equal(res.status, 204);
  assert.deepEqual(stripe.calls.filter((c) => c.method === "DELETE").map((c) => c.path), ["/v1/subscriptions/sub_d"]);
  assert.equal(stripe.calls.find((c) => c.method === "DELETE").version, STRIPE_API_VERSION);
  const left = remaining(db, owner);
  assert.equal(left.publications, 1, "only the other device's picture");
  assert.deepEqual({ ...left, publications: 0 }, Object.fromEntries(Object.keys(left).map((k) => [k, 0])));
  const row = db.prepare("SELECT kind, plan, deleted_at FROM owners WHERE id = ?").get(owner);
  assert.equal(row.kind, "device");
  assert.ok(row.deleted_at);
  assert.equal(env.SHARE.objects.size > 0, true, "the other device's files stay");
  assert.ok([...env.SHARE.objects.keys()].every((k) => !k.includes(owner)), "the account's files are gone");
  const after = await api(env, "/api/account");
  assert.equal(after.status, 401);
  assert.equal((await after.json()).error, "key_revoked");
});

test("deleting an account: Stripe down deletes nothing; a subscription Stripe no longer knows is no obstacle", async () => {
  const down = accountEnv({ ...STRIPE_ENV, STRIPE_FETCH: async () => new Response("{}", { status: 500 }) });
  const owner = await fullAccount(down);
  assert.equal((await api(down, "/api/account", { method: "DELETE" })).status, 503);
  assert.equal(remaining(down.SHARE_DB.sqlite, owner).accounts, 1);
  assert.equal((await api(down, "/api/account")).status, 200);

  const gone = accountEnv({ ...STRIPE_ENV, STRIPE_FETCH: fakeStripe().fetch }); // answers 404 resource_missing
  await fullAccount(gone);
  assert.equal((await api(gone, "/api/account", { method: "DELETE" })).status, 204);
});

test("the web library deletes the account after asking twice, with no script", async () => {
  const stripe = fakeStripe();
  const env = accountEnv({ ...STRIPE_ENV, STRIPE_FETCH: stripe.fetch });
  const owner = await fullAccount(env);
  const linked = await (await api(env, "/api/account/web-link", { method: "POST" })).json();
  const opened = await get(env, path(linked.url) + new URL(linked.url).search);
  const cookie = /^(__Host-sc_library=[^;]*)/.exec(opened.headers.get("Set-Cookie"))[1];
  const library = await (await get(env, "/library/account", { Cookie: cookie })).text();
  assert.ok(library.includes('href="/library/delete-account"'));
  const first = await (await get(env, "/library/delete-account", { Cookie: cookie })).text();
  assert.ok(first.includes("Your 2 pictures, their links and editable copies") && first.includes("Your subscription, which ends today"));
  const post = (form, origin = ORIGIN) => call(env, new Request(`${ORIGIN}/library/delete-account`, {
    method: "POST", headers: { Cookie: cookie, Origin: origin, "Content-Type": "application/x-www-form-urlencoded" }, body: new URLSearchParams(form).toString(),
  }));
  assert.ok((await (await post({ step: "confirm" })).text()).includes('name="email"'));
  assert.equal((await post({ step: "delete", email: "ada@example.com" }, "https://evil.example")).status, 403);
  assert.ok((await (await post({ step: "delete", email: "bob@example.com" })).text()).includes("Nothing was deleted"));
  assert.equal(remaining(env.SHARE_DB.sqlite, owner).accounts, 1);
  const done = await post({ step: "delete", email: " Ada@Example.com " });
  assert.equal(done.status, 200);
  assert.match(done.headers.get("Set-Cookie"), /Max-Age=0/);
  assert.equal(remaining(env.SHARE_DB.sqlite, owner).accounts, 0);
  assert.equal(stripe.calls.filter((c) => c.method === "DELETE").length, 1);
  assert.ok(!(await (await get(env, "/library", { Cookie: cookie })).text()).includes("ada@example.com"), "signed out");
});

test("sign-in codes: 6 digits, spread over all of them", () => {
  const seen = new Set();
  for (let i = 0; i < 2000; i++) {
    const code = newSignInCode();
    assert.match(code, /^\d{6}$/);
    seen.add(code[0]);
  }
  assert.equal(seen.size, 10, "every first digit, 0 included");
});

test("migration 0006 is additive: the previous Worker's sign-in insert still works", () => {
  const dir = new URL("../migrations/", import.meta.url);
  const files = readdirSync(dir).filter((f) => f.endsWith(".sql")).sort();
  const at = files.indexOf("0006_sign_in_code_account_deletion.sql");
  const db = new DatabaseSync(":memory:");
  for (const f of files.slice(0, at + 1)) db.exec(readFileSync(new URL(f, dir), "utf8"));
  db.prepare("INSERT INTO sign_ins (id, token_hash, email, key_hash, code, device_label, locale, ip_hash, created_at, expires_at) VALUES ('r', 't', 'e', 'k', 'ABCD', '', 'en', 'i', 1, 2)").run();
  assert.deepEqual({ ...db.prepare("SELECT code_hash, code_attempts FROM sign_ins").get() }, { code_hash: null, code_attempts: 0 });
  db.prepare("INSERT INTO owners (id, namespace, created_at) VALUES ('o', 'u-x', 1)").run();
  assert.equal(db.prepare("SELECT deleted_at FROM owners").get().deleted_at, null);
});

test("the time of a sign-in request is written in the reader's language, with its zone", () => {
  const at = Date.UTC(2026, 11, 22, 14, 5);
  for (const { code: lang } of LANGUAGES) {
    const said = timeText(at, lang);
    assert.ok(!said.includes("T14:05"), `${lang}: ${said}`);
    assert.match(said, /UTC/, lang);
  }
  assert.match(timeText(at, "de"), /22\. Dez\. 2026/);
});
