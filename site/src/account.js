// SkitchCraft Cloud, stage 2 (issue #243, docs/decisions.md D21): accounts, signed in by an e-mail link, with no
// password. The app's device key stays the credential: signing in points the key at the account, so the same key lists
// every picture of the account, from any device. API (bearer device key):
//   GET    /api/account                  the account (or the device, when signed out): plan (with its label, rank and the
//                                        plans above it), capabilities, storage, subscription, notices
//   POST   /api/account/sign-in          { email, device, locale } → 202 { request, code, expires_at }; mails a link
//   GET    /api/account/sign-in/<id>     the app polls: { status: pending | done | expired | cancelled, account? }
//   DELETE /api/account/sign-in/<id>     cancels it
//   POST   /api/account/sign-out         this device leaves the account (its key is revoked; the app makes a new one)
//   POST   /api/account/checkout, /portal  Stripe (src/billing.js)
// Pages: /account/confirm?t=… shows the code and a button (a POST, so that a mail scanner opening the link signs
// nobody in); the POST also signs that browser in to the web library (src/library.js); /account/done after a payment
// or the customer portal; /account/cancelled when the payment is left.
import { mergeLibraryStatements } from "./share-folders.js";
import { json, normalizeEmail } from "./shared.js";
import { apiError } from "./api-errors.js";
import { bearerKey, ipHash, keyHash, randomString, sha256Hex, newSlug } from "./share-ids.js";
import { keyRevoked, limits, logEvent, ownerOfKey, registerDevice, revokedKey } from "./share.js";
import { clientLabel, clientOf } from "./client.js";
import { desiredRecipe, isPaid, reconcileRenditions, storageLimit, storageUsed } from "./share-plans.js";
import { billingConfigured, countryOf, handleCheckout, handlePortal, planOfPrice, proPrices } from "./billing.js";
import { notices, planCatalog, planOf, upgradesFrom } from "./cloud-config.js";
import { escapeHtml, htmlResponse, pageLanguage, shell } from "./share-public.js";
import { LANGUAGES } from "../public/locales/index.js";
import { signInMail } from "./sign-in-mail.js";
import { startSession } from "./library.js";

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const now = (env) => (typeof env.NOW === "function" ? env.NOW() : Date.now());
const CODE_ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
const REQUEST_ID = /^[23456789A-HJ-NP-Za-km-z]{24}$/;
const TOKEN = /^[A-Za-z0-9_-]{43}$/;
const DEVICES = new Set(["macOS", "Windows", "Linux"]);

const tokenHash = (token) => sha256Hex(`skitchcraft-sign-in:${token}`);
const iso = (t) => (t ? new Date(t).toISOString() : null);

/** A translation function for a site language (the locale files of public/locales; keys are the English text). */
export async function translator(code) {
  const lang = LANGUAGES.some((l) => l.code === code) ? code : "en";
  let dict = {};
  if (lang !== "en") {
    try {
      dict = (await import(`../public/locales/${lang}.js`)).default;
    } catch {
      dict = {};
    }
  }
  return (s, vars = {}) => Object.entries(vars).reduce((out, [k, v]) => out.split(`{${k}}`).join(String(v)), dict[s] ?? s);
}

/**
 * What the app shows of an owner: who is signed in, the plan, the storage and the subscription. The app reads the
 * capabilities (`watermark`, `storage.limit`, `retention_days`, `plan_rank`, `can_upgrade_to`) and never the plan's
 * name (issue #287, 5.3 I): `plan_label` is what it shows. `prices` stays the Pro prices (S1); each plan's are in the
 * configuration (src/cloud-config.js). `lang`: the language of the labels and notices.
 */
export async function accountState(env, owner, country = null, lang = "en") {
  const L = limits(env);
  const t = now(env);
  const db = env.SHARE_DB;
  const tr = await translator(lang);
  const catalog = planCatalog(env, country);
  const planFacts = (plan) => {
    const p = planOf(catalog, plan);
    return { plan_label: tr(p.label), plan_rank: p.rank, can_upgrade_to: upgradesFrom(catalog, plan), retention_days: p.retention_days };
  };
  if (!owner) {
    return {
      signed_in: false, email: null, plan: "free", ...planFacts("free"), state: "active",
      storage: { used: 0, count: 0, limit: L.freeStorageBytes, free_limit: L.freeStorageBytes, grace_until: null, over: false },
      watermark: desiredRecipe(env, "free", false) !== "none", strip_pending: 0, subscription: null, purchases: billingConfigured(env),
      prices: proPrices(env, country), devices: 0, notices: notices(env, lang, "free"),
    };
  }
  const watermark = desiredRecipe(env, owner.plan, false) !== "none";
  const [used, account, sub, devices, striped] = await Promise.all([
    storageUsed(env, owner.id),
    db.prepare("SELECT email FROM accounts WHERE owner_id = ?").bind(owner.id).first(),
    db.prepare("SELECT status, interval, price_id, current_period_end, cancel_at_period_end FROM subscriptions WHERE owner_id = ?").bind(owner.id).first(),
    db.prepare("SELECT COUNT(*) AS n FROM device_keys WHERE owner_id = ? AND revoked_at IS NULL").bind(owner.id).first(),
    // Pictures that still carry the strip on a plan without it: the strip is being removed (the count goes down).
    watermark ? null : db.prepare("SELECT COUNT(*) AS n FROM publications WHERE owner_id = ? AND status = 'active' AND recipe != 'none'").bind(owner.id).first(),
  ]);
  const paid = isPaid(owner.plan);
  const grace = !paid && owner.quota_grace_until > t ? owner.quota_grace_until : null;
  const list = notices(env, lang, owner.plan);
  if (sub?.status === "past_due") list.unshift({ id: "payment_failed", level: "warning", text: tr("The last payment failed. Update your card in Manage subscription to keep your plan.") });
  return {
    signed_in: owner.kind === "account",
    email: account?.email ?? null,
    plan: owner.plan,
    ...planFacts(owner.plan),
    state: owner.state,
    storage: { used: used.bytes, count: used.count, limit: storageLimit(L, owner, t), free_limit: L.freeStorageBytes, grace_until: iso(grace), over: !paid && used.bytes > L.freeStorageBytes },
    watermark,
    strip_pending: Number(striped?.n ?? 0),
    subscription: sub ? { status: sub.status, interval: sub.interval, plan: planOfPrice(env, sub.price_id), period_end: iso(sub.current_period_end), cancel_at_period_end: Boolean(sub.cancel_at_period_end) } : null,
    purchases: billingConfigured(env),
    prices: proPrices(env, country),
    devices: Number(devices?.n ?? 0),
    notices: list,
  };
}

async function count(env, sql, ...args) {
  return Number((await env.SHARE_DB.prepare(sql).bind(...args).first())?.n ?? 0);
}

/** The sign-in e-mail (src/sign-in-mail.js), in the language the app runs in. */
async function sendSignInMail(env, { email, link, code, device, locale }) {
  const t = await translator(locale);
  const lang = LANGUAGES.some((l) => l.code === locale) ? locale : "en";
  const { html, text } = signInMail({ t, lang, link, code, minutes: limits(env).signInMinutes });
  await env.EMAIL.send({
    from: { name: "SkitchCraft", email: env.MAIL_FROM ?? "account@skitchcraft.com" },
    to: email,
    subject: device ? t("Sign in to SkitchCraft on {device}", { device }) : t("Sign in to SkitchCraft"),
    text,
    html,
  });
}

/** POST /api/account/sign-in: mails a link that signs this device in. Never tells whether the address has an account. */
async function handleSignIn(request, env, key, origin) {
  const L = limits(env);
  let body;
  try {
    const text = await request.text();
    if (text.length > 2048) return apiError("too_large", 413);
    body = JSON.parse(text);
  } catch {
    return apiError("bad_request", 400);
  }
  const email = normalizeEmail(body?.email);
  if (!email) return apiError("invalid_email", 400);
  const device = DEVICES.has(body?.device) ? body.device : "";
  const locale = typeof body?.locale === "string" ? body.locale.toLowerCase().slice(0, 2) : "en";
  if (!env.EMAIL && !isLocalDev(origin, env)) return apiError("unavailable", 503);
  const ip = await ipHash(request, env);
  const t = now(env);

  let owner = await ownerOfKey(env, key);
  if (!owner) {
    if ((await count(env, "SELECT COUNT(*) AS n FROM events WHERE ip_hash = ? AND kind = 'register' AND created_at > ?", ip, t - 24 * HOUR)) >= L.newDevicesPerIpDay) {
      return apiError("rate_limited", 429, { "Retry-After": "3600" });
    }
    owner = await registerDevice(env, key, ip, clientLabel(clientOf(request)));
  }
  if (owner.state !== "active") return apiError("suspended", 403);
  if (owner.kind === "account") return apiError("already_signed_in", 409);

  const hash = await keyHash(key);
  if ((await count(env, "SELECT COUNT(*) AS n FROM sign_ins WHERE email = ? AND created_at > ?", email, t - HOUR)) >= L.signInsEmailHour
    || (await count(env, "SELECT COUNT(*) AS n FROM sign_ins WHERE ip_hash = ? AND created_at > ?", ip, t - HOUR)) >= L.signInsIpHour
    || (await count(env, "SELECT COUNT(*) AS n FROM sign_ins WHERE key_hash = ? AND created_at > ?", hash, t - HOUR)) >= L.signInsDeviceHour) {
    await logEvent(env, "refused", { ownerId: owner.id, ip, detail: "sign_in_rate" }).run();
    return apiError("rate_limited", 429, { "Retry-After": "3600" });
  }

  const id = randomString(24);
  const token = randomString(43, "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_");
  const code = randomString(4, CODE_ALPHABET);
  const expires = t + L.signInMinutes * MINUTE;
  // Only one sign-in of a device waits at a time.
  await env.SHARE_DB.batch([
    env.SHARE_DB.prepare("UPDATE sign_ins SET status = 'cancelled' WHERE key_hash = ? AND status IN ('pending', 'confirmed')").bind(hash),
    env.SHARE_DB.prepare("INSERT INTO sign_ins (id, token_hash, email, key_hash, code, device_label, locale, ip_hash, created_at, expires_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)")
      .bind(id, await tokenHash(token), email, hash, code, device, locale, ip, t, expires),
    logEvent(env, "sign_in", { ownerId: owner.id, ip }),
  ]);
  const link = `${origin}/account/confirm?t=${token}`;
  const answer = { request: id, code, expires_at: iso(expires) };
  if (env.EMAIL) {
    try {
      await sendSignInMail(env, { email, link, code, device, locale });
    } catch (error) {
      console.error("sign-in mail failed", error?.name, String(error?.message).slice(0, 80)); // never the address
      await env.SHARE_DB.prepare("UPDATE sign_ins SET status = 'cancelled' WHERE id = ?").bind(id).run();
      return apiError("mail_failed", 503);
    }
  } else {
    answer.dev_link = link; // wrangler dev on this computer only: no mail is sent
  }
  return json(answer, 202);
}

/** Development on this computer (wrangler dev): sign-in links are answered instead of mailed. */
function isLocalDev(origin, env) {
  const host = new URL(origin).hostname;
  return env.ACCOUNT_DEV_LINKS === "1" && (host === "localhost" || host === "127.0.0.1");
}

/**
 * Signs a device owner in to the account of `email`. With no account yet, the device becomes it (same owner,
 * namespace and addresses). Otherwise the device is merged into the account: its pictures move (their /s/ addresses
 * stay; /@<device namespace>/… redirects to the account's namespace), and its key now acts for the account.
 * Returns the account's owner id.
 */
export async function claimDevice(env, ctx, origin, device, email, label = "") {
  const db = env.SHARE_DB;
  const t = now(env);
  const account = await db.prepare("SELECT owner_id FROM accounts WHERE email = ?").bind(email).first();
  if (!account) {
    await db.batch([
      db.prepare("UPDATE owners SET kind = 'account' WHERE id = ?").bind(device.id),
      db.prepare("INSERT INTO accounts (owner_id, email, created_at, last_sign_in_at) VALUES (?, ?, ?, ?)").bind(device.id, email, t, t),
      db.prepare("UPDATE device_keys SET label = ? WHERE owner_id = ? AND revoked_at IS NULL").bind(label, device.id),
      logEvent(env, "account_created", { ownerId: device.id }),
    ]);
    return device.id;
  }
  const target = account.owner_id;
  if (target === device.id) {
    await db.prepare("UPDATE accounts SET last_sign_in_at = ? WHERE owner_id = ?").bind(t, target).run();
    return target;
  }
  // A slug the account already uses gets a new one (two random 8-character suffixes meeting: practically never).
  const { results: clashes } = await db.prepare(
    "SELECT d.id, d.title FROM publications d JOIN publications a ON a.slug = d.slug AND a.owner_id = ? WHERE d.owner_id = ?",
  ).bind(target, device.id).all();
  const statements = clashes.map((c) => db.prepare("UPDATE publications SET slug = ? WHERE id = ?").bind(newSlug(c.title), c.id));
  statements.push(
    db.prepare("UPDATE publications SET owner_id = ? WHERE owner_id = ?").bind(target, device.id),
    // Its folders and tags too (5.3 R); a tag both have becomes the account's.
    ...mergeLibraryStatements(db, device.id, target),
    db.prepare("UPDATE OR IGNORE slug_aliases SET owner_id = ? WHERE owner_id = ?").bind(target, device.id),
    db.prepare("DELETE FROM slug_aliases WHERE owner_id = ?").bind(device.id),
    db.prepare("UPDATE namespace_aliases SET owner_id = ? WHERE owner_id = ?").bind(target, device.id),
    // The device's namespace becomes an alias of the account's; the device owner keeps an unusable one.
    db.prepare("UPDATE owners SET namespace = ?, merged_into = ? WHERE id = ?").bind(`x-${device.id}`, target, device.id),
    db.prepare("INSERT OR REPLACE INTO namespace_aliases (namespace, owner_id, created_at) VALUES (?, ?, ?)").bind(device.namespace, target, t),
    db.prepare("UPDATE device_keys SET owner_id = ?, label = ? WHERE owner_id = ? AND revoked_at IS NULL").bind(target, label, device.id),
    db.prepare("UPDATE accounts SET last_sign_in_at = ? WHERE owner_id = ?").bind(t, target),
    logEvent(env, "account_claim", { ownerId: target, detail: device.id }),
  );
  await db.batch(statements);
  // The moved pictures follow the account's plan (a Pro account: no strip).
  const work = reconcileRenditions(env, origin, { ownerId: target, limit: limits(env).watermarkBatch });
  if (ctx?.waitUntil) ctx.waitUntil(work.catch((e) => console.error("share reconcile failed", e?.name)));
  else await work;
  return target;
}

/** GET /api/account/sign-in/<id>: the app that asked polls; once the link is confirmed, this signs the device in. */
async function handleSignInStatus(request, env, ctx, key, id, origin) {
  if (!REQUEST_ID.test(id)) return apiError("not_found", 404);
  const hash = await keyHash(key);
  const row = await env.SHARE_DB.prepare("SELECT id, email, status, expires_at, device_label FROM sign_ins WHERE id = ? AND key_hash = ?").bind(id, hash).first();
  if (!row) return apiError("not_found", 404);
  if (request.method === "DELETE") {
    await env.SHARE_DB.prepare("UPDATE sign_ins SET status = 'cancelled' WHERE id = ? AND status IN ('pending', 'confirmed')").bind(id).run();
    return new Response(null, { status: 204 });
  }
  if (row.status === "pending") return json({ status: now(env) > row.expires_at ? "expired" : "pending" });
  if (row.status !== "confirmed") return json({ status: row.status === "done" ? "done" : "cancelled" });
  // Confirmed: sign in once.
  const taken = await env.SHARE_DB.prepare("UPDATE sign_ins SET status = 'done' WHERE id = ? AND status = 'confirmed'").bind(id).run();
  if (!taken?.meta?.changes) return json({ status: "done" });
  const owner = await ownerOfKey(env, key);
  if (!owner || owner.state !== "active") return apiError("suspended", 403);
  if (owner.kind !== "account") await claimDevice(env, ctx, origin, owner, row.email, row.device_label);
  return json({ status: "done", account: await accountState(env, await ownerOfKey(env, key), countryOf(request), pageLanguage(request)) });
}

/** POST /api/account/sign-out: this device's key no longer works; its pictures stay with the account. */
async function handleSignOut(env, key) {
  const owner = await ownerOfKey(env, key);
  if (!owner) return apiError("not_found", 404);
  if (owner.kind !== "account") return apiError("not_signed_in", 409);
  await env.SHARE_DB.batch([
    env.SHARE_DB.prepare("UPDATE device_keys SET revoked_at = ? WHERE key_hash = ?").bind(now(env), await keyHash(key)),
    logEvent(env, "sign_out", { ownerId: owner.id }),
  ]);
  return new Response(null, { status: 204 });
}

export async function handleAccountApi(request, env, ctx) {
  const url = new URL(request.url);
  if (!env.SHARE_DB || !env.SHARE || !env.SHARE_SALT) return apiError("unavailable", 503);
  const key = bearerKey(request);
  if (!key) return apiError("unauthorized", 401, { "WWW-Authenticate": "Bearer" });
  const path = url.pathname;
  try {
    if (await keyRevoked(env, key)) return revokedKey();
    if (path === "/api/account") {
      if (request.method !== "GET") return apiError("method_not_allowed", 405, { Allow: "GET" });
      return json(await accountState(env, await ownerOfKey(env, key), countryOf(request), pageLanguage(request)), 200, { "Cache-Control": "no-store" });
    }
    if (path === "/api/account/sign-in") {
      if (request.method !== "POST") return apiError("method_not_allowed", 405, { Allow: "POST" });
      return await handleSignIn(request, env, key, url.origin);
    }
    const one = /^\/api\/account\/sign-in\/([^/]+)$/.exec(path);
    if (one) {
      if (request.method !== "GET" && request.method !== "DELETE") return apiError("method_not_allowed", 405, { Allow: "GET, DELETE" });
      return await handleSignInStatus(request, env, ctx, key, one[1], url.origin);
    }
    if (request.method !== "POST") return apiError("method_not_allowed", 405, { Allow: "POST" });
    if (path === "/api/account/sign-out") return await handleSignOut(env, key);
    if (path === "/api/account/checkout" || path === "/api/account/portal") {
      const owner = await ownerOfKey(env, key);
      if (!owner || owner.kind !== "account") return apiError("sign_in_required", 403);
      if (owner.state !== "active") return apiError("suspended", 403);
      return path === "/api/account/checkout" ? await handleCheckout(request, env, owner, url.origin) : await handlePortal(env, owner, url.origin);
    }
    return apiError("not_found", 404);
  } catch (error) {
    console.error("account api failed", error?.name, String(error?.message).slice(0, 120)); // never the key or the address
    return apiError("unavailable", 503);
  }
}

// ---- pages ----

const NO_STORE = { "Cache-Control": "no-store", "Referrer-Policy": "no-referrer" };

function page(request, status, lang, title, body, headers = {}) {
  return htmlResponse(status, shell(lang, `<title>${escapeHtml(title)} · SkitchCraft</title>`, body), request, { ...NO_STORE, ...headers });
}

const expiredBody = `<section class="sc-card">
<h1 class="sc-title" data-t>This link no longer works</h1>
<p data-t>It was already used, or it is older than 30 minutes. Ask for a new one in the app.</p>
</section>`;

/** After a sign-in or a payment: back to the app, or on to the web library (src/library.js). */
const libraryLink = `<a class="sc-button sc-get sc-wide" href="/library" data-t>Open my library</a>
<p class="sc-note" data-t>Your shared pictures, from any browser.</p>`;

const signedInBody = `<section class="sc-card">
<p class="sc-check" aria-hidden="true">✓</p>
<h1 class="sc-title" data-t>You are signed in</h1>
<p data-t>You can go back to SkitchCraft.</p>
${libraryLink}
</section>`;

/**
 * Whom the browser that confirms a sign-in sees in the web library: the account of the address, or, when it has none
 * yet, the device that asked (it becomes the account once the app polls; a session follows a later merge).
 */
async function libraryOwnerOf(env, row) {
  const account = await env.SHARE_DB.prepare("SELECT owner_id FROM accounts WHERE email = ?").bind(row.email).first();
  if (account) return account.owner_id;
  const device = await env.SHARE_DB.prepare("SELECT owner_id FROM device_keys WHERE key_hash = ? AND revoked_at IS NULL").bind(row.key_hash).first();
  return device?.owner_id ?? null;
}

/** /account/confirm (GET: the code and a button; POST: confirms), /account/done and /account/cancelled (Stripe). */
export async function handleAccountPage(request, env) {
  const url = new URL(request.url);
  const lang = pageLanguage(request);
  if (url.pathname === "/account/done") {
    return page(request, 200, lang, "SkitchCraft", `<section class="sc-card">
<p class="sc-check" aria-hidden="true">✓</p>
<h1 class="sc-title" data-t>All set</h1>
<p data-t>You can go back to SkitchCraft. Your plan shows in Shared links once the payment is confirmed.</p>
${libraryLink}
</section>`);
  }
  if (url.pathname === "/account/cancelled") {
    return page(request, 200, lang, "SkitchCraft", `<section class="sc-card">
<h1 class="sc-title" data-t>Payment cancelled</h1>
<p data-t>Nothing was charged. You can go back to SkitchCraft and try again at any time.</p>
${libraryLink}
</section>`);
  }
  if (url.pathname !== "/account/confirm") return env.ASSETS.fetch(request);
  if (!env.SHARE_DB) return page(request, 503, lang, "SkitchCraft", "<p>Please try again in a minute.</p>");
  if (request.method !== "GET" && request.method !== "HEAD" && request.method !== "POST") return new Response(null, { status: 405, headers: { Allow: "GET, POST" } });
  let token = url.searchParams.get("t") ?? "";
  if (request.method === "POST") {
    const text = await request.text();
    if (text.length > 512) return new Response(null, { status: 413 });
    token = new URLSearchParams(text).get("t") ?? "";
  }
  const row = TOKEN.test(token)
    ? await env.SHARE_DB.prepare("SELECT id, email, key_hash, code, device_label, status, expires_at FROM sign_ins WHERE token_hash = ?").bind(await tokenHash(token)).first()
    : null;
  if (!row || row.status !== "pending" || now(env) > row.expires_at) {
    if (row && (row.status === "confirmed" || row.status === "done")) {
      return page(request, 200, lang, "SkitchCraft", signedInBody);
    }
    return page(request, 410, lang, "SkitchCraft", expiredBody);
  }
  if (request.method === "POST") {
    const confirmed = await env.SHARE_DB.prepare("UPDATE sign_ins SET status = 'confirmed', confirmed_at = ? WHERE id = ? AND status = 'pending'").bind(now(env), row.id).run();
    const headers = {};
    const ownerId = confirmed?.meta?.changes ? await libraryOwnerOf(env, row) : null;
    if (ownerId) headers["Set-Cookie"] = await startSession(env, ownerId);
    return page(request, 200, lang, "SkitchCraft", signedInBody, headers);
  }
  return page(request, 200, lang, "SkitchCraft", `<section class="sc-card">
<h1 class="sc-title" data-t>Sign in to SkitchCraft</h1>
<p class="sc-who"><span data-t>Account:</span> <strong>${escapeHtml(row.email)}</strong>${row.device_label ? ` · <span>${escapeHtml(row.device_label)}</span>` : ""}</p>
<p data-t>Check that the app shows this code:</p>
<p class="sc-code" translate="no">${escapeHtml(row.code)}</p>
<form method="post" action="/account/confirm"><input type="hidden" name="t" value="${escapeHtml(token)}"><button class="sc-button sc-get sc-wide" type="submit" data-t>Sign in</button></form>
<p class="sc-note" data-t>If the codes differ, or if you did not ask to sign in, close this page.</p>
</section>`);
}
