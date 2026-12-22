// SkitchCraft Cloud, stage 2 (issue #243, docs/decisions.md D21): accounts, signed in by an e-mail link, with no
// password. The app's device key stays the credential: signing in points the key at the account, so the same key lists
// every picture of the account, from any device. API (bearer device key):
//   GET    /api/account                  the account (or the device, when signed out): plan (with its label, rank and the
//                                        plans above it), capabilities, storage, subscription, notices
//   DELETE /api/account                  deletes the account and everything in it (deleteAccount) → 204
//   POST   /api/account/sign-in          { email, device, locale } → 202 { request, expires_at, poll_after, resend_after };
//                                        mails a link and a secret 6-digit code (issue #287, 5.3 J)
//   GET    /api/account/sign-in/<id>     the app polls: { status: pending | done | expired | cancelled, account?, poll_after }
//   POST   /api/account/sign-in/<id>/code  { code } typed in the app → the account, as a poll once done; or wrong_code
//                                        (attempts_left), expired, rate_limited
//   DELETE /api/account/sign-in/<id>     cancels it
//   GET    /api/account/devices          the devices signed in to the account: { devices: [{ id, label, last_used_at, current }] }
//   DELETE /api/account/devices/<id>     signs one of them out (as sign-out from that device)
//   POST   /api/account/sign-out         this device leaves the account (its key is revoked; the app makes a new one)
//   POST   /api/account/checkout, /portal  Stripe (src/billing.js)
// Pages: /account/confirm?t=… shows which device asked, when, for which account, and a button (a POST, so that a mail
// scanner opening the link signs nobody in); the POST also signs that browser in to the web library (src/library.js),
// or cancels the request ("This was not me"); /account/done after a payment or the customer portal;
// /account/cancelled when the payment is left.
//
// The typed code (security note in docs/cloud-compatibility.md): 6 digits from crypto.getRandomValues, mailed only;
// the service keeps HMAC-SHA-256(SHARE_SALT, request id + code) and compares in constant time. It works only with the
// device key that asked, until the request expires (signInCodeMinutes), and CODE_TRIES wrong codes cancel the request.
// Wrong codes are also counted per device key (an hour) and per address (a day) across requests: past those, the
// answer is rate_limited and only the link still works.
import { mergeLibraryStatements } from "./share-folders.js";
import { json, normalizeEmail } from "./shared.js";
import { apiError } from "./api-errors.js";
import { bearerKey, ipHash, keyHash, randomString, sameText, sha256Hex, newSlug } from "./share-ids.js";
import { dropFilesMany, keyRevoked, limits, logEvent, ownerOfKey, purgeCache, registerDevice, revokedKey } from "./share.js";
import { clientLabel, clientOf } from "./client.js";
import { desiredRecipe, isPaid, reconcileRenditions, storageLimit, storageUsed } from "./share-plans.js";
import { billingConfigured, cancelSubscriptionNow, countryOf, handleCheckout, handlePortal, planOfPrice, proPrices } from "./billing.js";
import { notices, planCatalog, planOf, upgradesFrom } from "./cloud-config.js";
import { escapeHtml, htmlResponse, localPath, pageLanguage, shell } from "./share-public.js";
import { LANGUAGES } from "../public/locales/index.js";
import { translator } from "./translate.js";
import { signInMail } from "./sign-in-mail.js";
import { fromThisSite, sessionOf, startSession } from "./library.js";
import { observed } from "./health.js";
import { handleMailPage, serviceNotices, welcomeMail } from "./messages.js";

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const now = (env) => (typeof env.NOW === "function" ? env.NOW() : Date.now());
// The typed code (5.3 J): wrong codes that cancel a request; wrong codes of a device key in an hour and of an address in
// a day, across its requests, past which only the link works; how often the app polls; when it may send again.
const CODE_TRIES = 5;
const CODE_TRIES_DEVICE_HOUR = 15;
const CODE_TRIES_EMAIL_DAY = 20;
const POLL_AFTER = 3;
const RESEND_AFTER = 30;
const CODE = /^[0-9]{6}$/;
const REQUEST_ID = /^[23456789A-HJ-NP-Za-km-z]{24}$/;
const TOKEN = /^[A-Za-z0-9_-]{43}$/;
const DEVICES = new Set(["macOS", "Windows", "Linux"]);

const tokenHash = (token) => sha256Hex(`skitchcraft-sign-in:${token}`);

/** A 6-digit code, uniform (rejection sampling over 32 random bits). */
export function newSignInCode() {
  const buf = new Uint32Array(1);
  for (;;) {
    crypto.getRandomValues(buf);
    if (buf[0] < 4_294_000_000) return String(buf[0] % 1_000_000).padStart(6, "0");
  }
}

/**
 * What is kept of a code: an HMAC keyed with the service's secret (SHARE_SALT), over the request id and the code. A
 * copy of the database alone does not give the code back (a plain hash of 6 digits would, in a million tries).
 */
export async function signInCodeHash(env, id, code) {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(`skitchcraft-sign-in-code:${env.SHARE_SALT}`), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const mac = new Uint8Array(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(`${id}:${code}`)));
  return [...mac].map((b) => b.toString(16).padStart(2, "0")).join("");
}

const iso = (t) => (t ? new Date(t).toISOString() : null);

/** A moment for a person, in their language; the service does not know their time zone, so it says UTC. */
export function timeText(t, lang = "en") {
  try {
    return new Intl.DateTimeFormat(lang, { dateStyle: "medium", timeStyle: "short", timeZone: "UTC", timeZoneName: "short" }).format(new Date(t));
  } catch {
    return new Date(t).toISOString();
  }
}

export { translator };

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
  // What the service states about this owner (issue #287 §3.9): the grace period, paused shares, pictures that expire.
  list.push(...(await serviceNotices(env, owner, used.bytes, tr, lang)));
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

/** The language of an account's mails: the app's, when the site has it (else the one kept, else English). */
const mailLanguage = (locale, kept = "en") => (LANGUAGES.some((l) => l.code === locale) ? locale : kept ?? "en");

/** The sign-in e-mail (src/sign-in-mail.js), in the language the app runs in. */
async function sendSignInMail(env, { email, link, code, device, locale, at }) {
  const t = await translator(locale);
  const lang = LANGUAGES.some((l) => l.code === locale) ? locale : "en";
  const { html, text } = signInMail({ t, lang, link, code, device, when: timeText(at, lang), minutes: limits(env).signInCodeMinutes });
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
  const code = newSignInCode();
  const expires = t + L.signInCodeMinutes * MINUTE;
  // Only one sign-in of a device waits at a time. The code is in the mail only: never in the answer, never stored.
  // The insert counts again, in the same statement: requests sent at the same moment cannot mail more than the limits.
  const kept = await env.SHARE_DB.prepare(
    `INSERT INTO sign_ins (id, token_hash, email, key_hash, code, code_hash, device_label, locale, ip_hash, created_at, expires_at)
      SELECT ?1, ?2, ?3, ?4, '', ?5, ?6, ?7, ?8, ?9, ?10
      WHERE (SELECT COUNT(*) FROM sign_ins WHERE email = ?3 AND created_at > ?11) < ?12
        AND (SELECT COUNT(*) FROM sign_ins WHERE ip_hash = ?8 AND created_at > ?11) < ?13
        AND (SELECT COUNT(*) FROM sign_ins WHERE key_hash = ?4 AND created_at > ?11) < ?14`,
  ).bind(id, await tokenHash(token), email, hash, await signInCodeHash(env, id, code), device, locale, ip, t, expires, t - HOUR, L.signInsEmailHour, L.signInsIpHour, L.signInsDeviceHour).run();
  if (!kept?.meta?.changes) return apiError("rate_limited", 429, { "Retry-After": "3600" });
  await env.SHARE_DB.batch([
    env.SHARE_DB.prepare("UPDATE sign_ins SET status = 'cancelled' WHERE key_hash = ? AND id != ? AND status IN ('pending', 'confirmed')").bind(hash, id),
    logEvent(env, "sign_in", { ownerId: owner.id, ip }),
  ]);
  const link = `${origin}/account/confirm?t=${token}`;
  const answer = { request: id, expires_at: iso(expires), poll_after: POLL_AFTER, resend_after: RESEND_AFTER };
  if (env.EMAIL) {
    try {
      await observed(env, "mail", () => sendSignInMail(env, { email, link, code, device, locale, at: t }));
    } catch (error) {
      console.error("sign-in mail failed", error?.name, String(error?.message).slice(0, 80)); // never the address
      await env.SHARE_DB.prepare("UPDATE sign_ins SET status = 'cancelled' WHERE id = ?").bind(id).run();
      return apiError("mail_failed", 503);
    }
  } else {
    answer.dev_link = link; // wrangler dev on this computer only: no mail is sent
    answer.dev_code = code;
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
export async function claimDevice(env, ctx, origin, device, email, label = "", locale = null) {
  const db = env.SHARE_DB;
  const t = now(env);
  const account = await db.prepare("SELECT owner_id, locale FROM accounts WHERE email = ?").bind(email).first();
  if (!account) {
    await db.batch([
      db.prepare("UPDATE owners SET kind = 'account' WHERE id = ?").bind(device.id),
      db.prepare("INSERT INTO accounts (owner_id, email, created_at, last_sign_in_at, locale) VALUES (?, ?, ?, ?, ?)").bind(device.id, email, t, t, mailLanguage(locale)),
      db.prepare("UPDATE device_keys SET label = ? WHERE owner_id = ? AND revoked_at IS NULL").bind(label, device.id),
      logEvent(env, "account_created", { ownerId: device.id }),
    ]);
    // The welcome mail (issue #287 §3.9), after the answer when it can.
    const welcome = welcomeMail(env, device.id, origin);
    if (ctx?.waitUntil) ctx.waitUntil(welcome);
    else await welcome;
    return device.id;
  }
  const target = account.owner_id;
  if (target === device.id) {
    await db.prepare("UPDATE accounts SET last_sign_in_at = ?, locale = ? WHERE owner_id = ?").bind(t, mailLanguage(locale, account.locale), target).run();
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
    db.prepare("UPDATE accounts SET last_sign_in_at = ?, locale = ? WHERE owner_id = ?").bind(t, mailLanguage(locale, account.locale), target),
    logEvent(env, "account_claim", { ownerId: target, detail: device.id }),
  );
  await db.batch(statements);
  // The moved pictures follow the account's plan (a Pro account: no strip).
  const work = reconcileRenditions(env, origin, { ownerId: target, limit: limits(env).watermarkBatch });
  if (ctx?.waitUntil) ctx.waitUntil(work.catch((e) => console.error("share reconcile failed", e?.name)));
  else await work;
  return target;
}

/**
 * GET /api/account/sign-in/<id>: the app that asked polls (every `poll_after` seconds); once the link is confirmed,
 * this signs the device in. POST …/<id>/code: the code of the mail, typed in that app, confirms it the same way.
 */
async function handleSignInStatus(request, env, ctx, key, id, origin, typed = false) {
  if (!REQUEST_ID.test(id)) return apiError("not_found", 404);
  const hash = await keyHash(key);
  const row = await env.SHARE_DB.prepare("SELECT id, email, status, expires_at, device_label, locale, code_hash, code_attempts FROM sign_ins WHERE id = ? AND key_hash = ?").bind(id, hash).first();
  if (!row) return apiError("not_found", 404);
  if (request.method === "DELETE") {
    await env.SHARE_DB.prepare("UPDATE sign_ins SET status = 'cancelled' WHERE id = ? AND status IN ('pending', 'confirmed')").bind(id).run();
    return new Response(null, { status: 204 });
  }
  if (typed) {
    const refused = await checkCode(request, env, row, hash);
    if (refused) return refused;
    row.status = "confirmed";
  }
  if (row.status === "pending") return json({ status: now(env) > row.expires_at ? "expired" : "pending", poll_after: POLL_AFTER });
  if (row.status !== "confirmed") return json({ status: row.status === "done" ? "done" : "cancelled", poll_after: POLL_AFTER });
  // Confirmed: sign in once.
  const taken = await env.SHARE_DB.prepare("UPDATE sign_ins SET status = 'done' WHERE id = ? AND status = 'confirmed'").bind(id).run();
  if (!taken?.meta?.changes) return json({ status: "done", poll_after: POLL_AFTER });
  const owner = await ownerOfKey(env, key);
  if (!owner || owner.state !== "active") return apiError("suspended", 403);
  if (owner.kind !== "account") await claimDevice(env, ctx, origin, owner, row.email, row.device_label, row.locale);
  return json({ status: "done", account: await accountState(env, await ownerOfKey(env, key), countryOf(request), pageLanguage(request)), poll_after: POLL_AFTER });
}

/**
 * The code typed in the app (5.3 J). Null when it is right (the request is then confirmed, as by the link's page), else
 * the refusal: `expired` (too old, cancelled, or no tries left), `rate_limited` (too many wrong codes for this device
 * or this address), `wrong_code` with `attempts_left` (the last wrong one cancels the request), `bad_request`. A request
 * already confirmed by its link, or done, needs no code: the answer is the poll's.
 */
async function checkCode(request, env, row, hash) {
  let body;
  try {
    const text = await request.text();
    if (text.length > 256) return apiError("too_large", 413);
    body = JSON.parse(text);
  } catch {
    return apiError("bad_request", 400);
  }
  const code = typeof body?.code === "string" ? body.code.replace(/[\s-]/g, "") : "";
  if (!CODE.test(code)) return apiError("bad_request", 400);
  if (row.status === "confirmed" || row.status === "done") return null;
  const t = now(env);
  if (row.status !== "pending" || t > row.expires_at || !row.code_hash || row.code_attempts >= CODE_TRIES) return apiError("expired", 410);
  const tries = (sql, ...args) => count(env, sql, ...args);
  if ((await tries("SELECT COALESCE(SUM(code_attempts), 0) AS n FROM sign_ins WHERE key_hash = ? AND created_at > ?", hash, t - HOUR)) >= CODE_TRIES_DEVICE_HOUR
    || (await tries("SELECT COALESCE(SUM(code_attempts), 0) AS n FROM sign_ins WHERE email = ? AND created_at > ?", row.email, t - 24 * HOUR)) >= CODE_TRIES_EMAIL_DAY) {
    return apiError("rate_limited", 429, { "Retry-After": "3600" });
  }
  if (sameText(await signInCodeHash(env, row.id, code), row.code_hash)) {
    const confirmed = await env.SHARE_DB.prepare("UPDATE sign_ins SET status = 'confirmed', confirmed_at = ? WHERE id = ? AND status = 'pending' AND code_attempts < ?").bind(t, row.id, CODE_TRIES).run();
    return confirmed?.meta?.changes ? null : apiError("expired", 410);
  }
  // One more wrong code, counted in the database (two tries at once both count); the last one cancels the request.
  const wrong = await env.SHARE_DB.prepare(
    "UPDATE sign_ins SET code_attempts = code_attempts + 1, status = CASE WHEN code_attempts + 1 >= ? THEN 'cancelled' ELSE status END WHERE id = ? AND status = 'pending' AND code_attempts < ? RETURNING code_attempts",
  ).bind(CODE_TRIES, row.id, CODE_TRIES).first();
  if (!wrong) return apiError("expired", 410);
  await logEvent(env, "refused", { detail: "sign_in_code" }).run();
  return apiError("wrong_code", 400, {}, { fields: { attempts_left: Math.max(0, CODE_TRIES - wrong.code_attempts) } });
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

/** A device outside the service: the start of its key's hash (the key itself is never stored). */
const DEVICE_ID = 16;

/** The devices signed in to an account, the last used first. */
export async function devicesOf(env, ownerId) {
  const { results } = await env.SHARE_DB.prepare("SELECT key_hash, label, last_used_at FROM device_keys WHERE owner_id = ? AND revoked_at IS NULL ORDER BY last_used_at DESC LIMIT 50").bind(ownerId).all();
  return results.map((r) => ({ id: String(r.key_hash).slice(0, DEVICE_ID), label: r.label, last_used_at: r.last_used_at }));
}

/** The owners whose web sessions and links open this account: itself, and the devices merged into it. */
const OWNERS_OF = "(SELECT id FROM owners WHERE id = ?1 OR merged_into = ?1)";

/**
 * Signs a device of the account out from elsewhere, as POST /api/account/sign-out from that device: its key stops
 * working, its pictures stay with the account. The browsers signed in to the web library are signed out too, except the
 * one that asks (`session`, its hash): the lost computer's browser may be one of them, and nothing tells them apart.
 * False when the account has no such device.
 */
export async function signOutDevice(env, ownerId, id, detail, session = "") {
  if (!/^[0-9a-f]{16}$/.test(id)) return false;
  const row = await env.SHARE_DB.prepare("SELECT key_hash FROM device_keys WHERE owner_id = ? AND revoked_at IS NULL AND substr(key_hash, 1, 16) = ?").bind(ownerId, id).first();
  if (!row) return false;
  await env.SHARE_DB.batch([
    env.SHARE_DB.prepare("UPDATE device_keys SET revoked_at = ? WHERE key_hash = ? AND owner_id = ?").bind(now(env), row.key_hash, ownerId),
    env.SHARE_DB.prepare(`DELETE FROM web_sessions WHERE owner_id IN ${OWNERS_OF} AND id_hash != ?2`).bind(ownerId, session),
    env.SHARE_DB.prepare(`DELETE FROM web_links WHERE owner_id IN ${OWNERS_OF} AND kind = 'app'`).bind(ownerId),
    logEvent(env, "sign_out", { ownerId, detail }),
  ]);
  return true;
}

/** GET /api/account/devices, DELETE /api/account/devices/<id> (issue #287 §3.7): the account's devices, for the app. */
async function handleDevices(env, key, id) {
  const owner = await ownerOfKey(env, key);
  if (!owner) return apiError("not_found", 404);
  if (owner.kind !== "account") return apiError("not_signed_in", 409);
  if (id !== null) return (await signOutDevice(env, owner.id, id, "app")) ? new Response(null, { status: 204 }) : apiError("not_found", 404);
  const mine = (await keyHash(key)).slice(0, DEVICE_ID);
  const devices = (await devicesOf(env, owner.id)).map((d) => ({ ...d, last_used_at: iso(d.last_used_at), current: d.id === mine }));
  return json({ devices }, 200, { "Cache-Control": "no-store" });
}

/**
 * Deletes an account at once (issue #287, 5.3 K), in a bounded number of calls whatever its size: the Stripe
 * subscription is cancelled first (if Stripe cannot be reached, nothing is deleted and this throws); then one D1 batch
 * erases its pictures (rows, tags, former slugs, reports on them), folders, tags, namespaces, library sessions and
 * links, sign-ins, subscription and the account row; its device keys are revoked (only their hashes stay, so that they
 * answer key_revoked); the owner row stays, emptied (deleted_at). Then the files go in bulk R2 deletes
 * (dropFilesMany), after the answer when `ctx` allows; the list of those files is kept in storage (`trash/…`) from
 * before the batch until they are gone, so that the daily job finishes what an interruption left (emptyTrash). The Stripe customer and its invoices stay at Stripe (bookkeeping
 * law); security events keep the owner id for their 30 days. Returns false when `ownerId` is not an account.
 */
export async function deleteAccount(env, ctx, ownerId) {
  const db = env.SHARE_DB;
  const account = await db.prepare("SELECT email FROM accounts WHERE owner_id = ?").bind(ownerId).first();
  if (!account) return false;
  const sub = await db.prepare("SELECT stripe_subscription_id, status FROM subscriptions WHERE owner_id = ?").bind(ownerId).first();
  if (sub && sub.status !== "canceled" && sub.status !== "incomplete_expired") await cancelSubscriptionNow(env, sub.stripe_subscription_id);
  const t = now(env);
  // Nothing is added from here on (uploads and editable copies need a standing owner), so the list is complete.
  await db.prepare("UPDATE owners SET deleted_at = ? WHERE id = ?").bind(t, ownerId).run();
  const { results: files } = await db.prepare("SELECT id, status, master_key, rendition_key, rendition_version, sidecar_key, document_key FROM publications WHERE owner_id = ? AND files_dropped = 0").bind(ownerId).all();
  const trash = `trash/${ownerId}.json`;
  try {
    if (files.length) await env.SHARE.put(trash, JSON.stringify(files), { httpMetadata: { contentType: "application/json" } });
    await eraseRows(env, ownerId, account.email, t);
  } catch (error) {
    // Nothing was erased (the batch is all or nothing): the account stands again, and the caller says so.
    await db.prepare("UPDATE owners SET deleted_at = NULL WHERE id = ?").bind(ownerId).run();
    await env.SHARE.delete(trash).catch(() => {});
    throw error;
  }
  const work = (async () => {
    await dropFilesMany(env, files);
    if (files.length) await env.SHARE.delete(trash);
    for (const row of files.slice(0, 50)) await purgeCache(row);
  })();
  if (ctx?.waitUntil) ctx.waitUntil(work.catch((e) => console.error("account files cleanup failed", e?.name)));
  else await work;
  return true;
}

/** The files of deleted accounts that an interruption left (the daily job, src/share-jobs.js): how many accounts. */
export async function emptyTrash(env, max = 20) {
  const { objects } = await env.SHARE.list({ prefix: "trash/", limit: max });
  let done = 0;
  for (const { key } of objects) {
    // The account must be gone: a deletion that is under way, or that failed, is not finished here.
    const id = key.slice("trash/".length, -".json".length);
    if (await env.SHARE_DB.prepare("SELECT 1 AS x FROM accounts WHERE owner_id = ?").bind(id).first()) continue;
    const list = await env.SHARE.get(key);
    if (!list) continue;
    await dropFilesMany(env, JSON.parse(await list.text()));
    await env.SHARE.delete(key);
    done++;
  }
  return done;
}

/** The rows of an account, in one batch (deleteAccount). */
async function eraseRows(env, ownerId, email, t) {
  const db = env.SHARE_DB;
  const mine = "SELECT id FROM publications WHERE owner_id = ?";
  const keys = "SELECT key_hash FROM device_keys WHERE owner_id = ?";
  await db.batch([
    db.prepare(`DELETE FROM publication_tags WHERE publication_id IN (${mine})`).bind(ownerId),
    db.prepare(`DELETE FROM reports WHERE publication_id IN (${mine})`).bind(ownerId),
    db.prepare(`DELETE FROM slug_aliases WHERE owner_id = ? OR publication_id IN (${mine})`).bind(ownerId, ownerId),
    db.prepare("DELETE FROM publications WHERE owner_id = ?").bind(ownerId),
    db.prepare("DELETE FROM tags WHERE owner_id = ?").bind(ownerId),
    db.prepare("DELETE FROM folders WHERE owner_id = ?").bind(ownerId),
    db.prepare("DELETE FROM namespace_aliases WHERE owner_id = ?").bind(ownerId),
    db.prepare(`DELETE FROM web_sessions WHERE owner_id IN ${OWNERS_OF}`).bind(ownerId),
    db.prepare(`DELETE FROM web_links WHERE owner_id IN ${OWNERS_OF} OR email = ?2`).bind(ownerId, email),
    db.prepare(`DELETE FROM sign_ins WHERE email = ? OR key_hash IN (${keys})`).bind(email, ownerId),
    db.prepare("DELETE FROM subscriptions WHERE owner_id = ?").bind(ownerId),
    db.prepare("DELETE FROM mails_sent WHERE owner_id = ?").bind(ownerId),
    db.prepare("DELETE FROM accounts WHERE owner_id = ?").bind(ownerId),
    db.prepare("UPDATE device_keys SET revoked_at = ?, label = '' WHERE owner_id = ? AND revoked_at IS NULL").bind(t, ownerId),
    db.prepare("UPDATE owners SET kind = 'device', plan = 'free', namespace = ?, merged_into = NULL, quota_grace_until = NULL, deleted_at = ? WHERE id = ?").bind(`x-${ownerId}`, t, ownerId),
    logEvent(env, "account_deleted", { ownerId }),
  ]);
}

/** DELETE /api/account: the signed-in account of this device key, and everything in it. */
async function handleDeleteAccount(env, ctx, key) {
  const owner = await ownerOfKey(env, key);
  if (!owner) return apiError("not_found", 404);
  if (owner.kind !== "account") return apiError("not_signed_in", 409);
  if (!(await deleteAccount(env, ctx, owner.id))) return apiError("not_signed_in", 409);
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
      if (request.method === "DELETE") return await handleDeleteAccount(env, ctx, key, url.origin);
      if (request.method !== "GET") return apiError("method_not_allowed", 405, { Allow: "GET, DELETE" });
      return json(await accountState(env, await ownerOfKey(env, key), countryOf(request), pageLanguage(request)), 200, { "Cache-Control": "no-store" });
    }
    if (path === "/api/account/sign-in") {
      if (request.method !== "POST") return apiError("method_not_allowed", 405, { Allow: "POST" });
      return await handleSignIn(request, env, key, url.origin);
    }
    const typed = /^\/api\/account\/sign-in\/([^/]+)\/code$/.exec(path);
    if (typed) {
      if (request.method !== "POST") return apiError("method_not_allowed", 405, { Allow: "POST" });
      return await handleSignInStatus(request, env, ctx, key, typed[1], url.origin, true);
    }
    const one = /^\/api\/account\/sign-in\/([^/]+)$/.exec(path);
    if (one) {
      if (request.method !== "GET" && request.method !== "DELETE") return apiError("method_not_allowed", 405, { Allow: "GET, DELETE" });
      return await handleSignInStatus(request, env, ctx, key, one[1], url.origin);
    }
    const device = /^\/api\/account\/devices(?:\/([^/]+))?$/.exec(path);
    if (device) {
      const allowed = device[1] === undefined ? "GET" : "DELETE";
      if (request.method !== allowed) return apiError("method_not_allowed", 405, { Allow: allowed });
      return await handleDevices(env, key, device[1] ?? null);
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

// same-origin, not no-referrer: with no-referrer, browsers send `Origin: null` on the page's own forms (as in
// src/library.js), and the check of /account/confirm needs it. The link's token never leaves the site either way.
const NO_STORE = { "Cache-Control": "no-store", "Referrer-Policy": "same-origin" };

function page(request, status, lang, title, body, headers = {}) {
  return htmlResponse(status, shell(lang, `<title>${escapeHtml(title)} · SkitchCraft</title>`, body), request, { ...NO_STORE, ...headers });
}

const expiredBody = `<section class="sc-card">
<h1 class="sc-title" data-t>This link no longer works</h1>
<p data-t>It was already used, or it is too old. Ask for a new one.</p>
</section>`;

const cancelledBody = `<section class="sc-card">
<h1 class="sc-title" data-t>Nobody was signed in</h1>
<p data-t>The request was cancelled and the device stays signed out. Your account is safe: there is nothing else to do.</p>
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

/** The way back to the app after a payment (the deep link of 5.3 P), and what to do when it does not open. */
const backToApp = (t) => `<a class="sc-button sc-get sc-wide" href="skitchcraft://cloud/account">${escapeHtml(t("Back to SkitchCraft"))}</a>
<p class="sc-note">${escapeHtml(t("SkitchCraft did not open? Switch to it yourself: it shows your plan by itself within a minute. You can close this tab."))}</p>`;

/**
 * /account/done, where Stripe sends the browser back after a payment and after the customer portal (issue #287 §3.8,
 * docs/mockups/cloud/pricing.html). The page claims only what it knows: a browser signed in to the web library on a
 * paid plan sees that plan and what it gives; any other browser (the app opened the payment page: no session there)
 * is told that the plan shows in SkitchCraft once the payment is confirmed.
 */
async function donePage(request, env, lang) {
  const t = await translator(lang);
  const session = env.SHARE_DB ? await sessionOf(request, env).catch(() => null) : null;
  const plan = session && isPaid(session.owner.plan) ? planOf(planCatalog(env), session.owner.plan) : null;
  if (plan) {
    const benefits = [
      t("{storage} of storage", { storage: sizeText(plan.storage, lang) }),
      t("No strip, also on pictures already shared"),
      t("Links kept for as long as you subscribe"),
    ];
    return `<section class="sc-card">
<p class="sc-check" aria-hidden="true">✓</p>
<h1 class="sc-title">${escapeHtml(t("You are on {plan}", { plan: t(plan.label) }))}</h1>
<p>${escapeHtml(t("Stripe sends the receipts by e-mail. Manage the subscription from your library or the app."))}</p>
<ul class="sc-benefits">${benefits.map((b) => `<li>${escapeHtml(b)}</li>`).join("")}</ul>
${backToApp(t)}
${libraryLink}
</section>`;
  }
  return `<section class="sc-card" role="status">
<p class="sc-check" aria-hidden="true">✓</p>
<h1 class="sc-title">${escapeHtml(t("Thank you"))}</h1>
<p>${escapeHtml(t("If you paid, your plan is being updated. It usually takes a few seconds, and SkitchCraft shows it by itself."))}</p>
${backToApp(t)}
${libraryLink}
</section>`;
}

/** A size in binary units, as the library writes it. */
function sizeText(n, lang) {
  const gb = n >= 1024 ** 3;
  return `${new Intl.NumberFormat(lang, { maximumFractionDigits: 1 }).format(n / 1024 ** (gb ? 3 : 2))} ${gb ? "GB" : "MB"}`;
}

/** /account/confirm (GET: the code and a button; POST: confirms), /account/done and /account/cancelled (Stripe). */
export async function handleAccountPage(request, env) {
  const url = new URL(request.url);
  const lang = pageLanguage(request);
  if (url.pathname === "/account/done") return page(request, 200, lang, "SkitchCraft", await donePage(request, env, lang));
  if (url.pathname === "/account/cancelled") {
    const t = await translator(lang);
    return page(request, 200, lang, "SkitchCraft", `<section class="sc-card">
<h1 class="sc-title">${escapeHtml(t("No payment was made"))}</h1>
<p>${escapeHtml(t("You left the payment page. Nothing changed: you are still on the Free plan."))}</p>
${backToApp(t)}
<a class="sc-button sc-wide" href="${localPath(lang, "/pricing")}">${escapeHtml(t("See plans"))}</a>
</section>`);
  }
  if (url.pathname === "/account/mail") return handleMailPage(request, env);
  if (url.pathname !== "/account/confirm") return env.ASSETS.fetch(request);
  if (!env.SHARE_DB) return page(request, 503, lang, "SkitchCraft", "<p>Please try again in a minute.</p>");
  if (request.method !== "GET" && request.method !== "HEAD" && request.method !== "POST") return new Response(null, { status: 405, headers: { Allow: "GET, POST" } });
  let token = url.searchParams.get("t") ?? "";
  let refuse = false;
  if (request.method === "POST") {
    // Only from this site's own page: another site could otherwise sign a visitor in to an account that is not theirs.
    if (!fromThisSite(request, url)) return new Response("Forbidden\n", { status: 403, headers: { "Content-Type": "text/plain; charset=utf-8", ...NO_STORE } });
    const text = await request.text();
    if (text.length > 512) return new Response(null, { status: 413 });
    const form = new URLSearchParams(text);
    token = form.get("t") ?? "";
    refuse = form.get("do") === "refuse";
  }
  const row = TOKEN.test(token)
    ? await env.SHARE_DB.prepare("SELECT id, email, key_hash, device_label, status, created_at, expires_at FROM sign_ins WHERE token_hash = ?").bind(await tokenHash(token)).first()
    : null;
  if (!row || row.status !== "pending" || now(env) > row.expires_at) {
    if (row && (row.status === "confirmed" || row.status === "done")) {
      return page(request, 200, lang, "SkitchCraft", signedInBody);
    }
    return page(request, 410, lang, "SkitchCraft", expiredBody);
  }
  if (request.method === "POST" && refuse) {
    await env.SHARE_DB.prepare("UPDATE sign_ins SET status = 'cancelled' WHERE id = ? AND status = 'pending'").bind(row.id).run();
    return page(request, 200, lang, "SkitchCraft", cancelledBody);
  }
  if (request.method === "POST") {
    const confirmed = await env.SHARE_DB.prepare("UPDATE sign_ins SET status = 'confirmed', confirmed_at = ? WHERE id = ? AND status = 'pending'").bind(now(env), row.id).run();
    const headers = {};
    const ownerId = confirmed?.meta?.changes ? await libraryOwnerOf(env, row) : null;
    if (ownerId) headers["Set-Cookie"] = await startSession(env, ownerId);
    return page(request, 200, lang, "SkitchCraft", signedInBody, headers);
  }
  // Which device asked, when, for which account (no place, no address: decision 15); no code to compare any more.
  const t = await translator(lang);
  const device = row.device_label ? t("SkitchCraft on {device}", { device: row.device_label }) : "SkitchCraft";
  const hidden = `<input type="hidden" name="t" value="${escapeHtml(token)}">`;
  return page(request, 200, lang, "SkitchCraft", `<section class="sc-card">
<h1 class="sc-title">${escapeHtml(t("Sign in on this device?"))}</h1>
<p>${escapeHtml(t("A device asked to sign in to your SkitchCraft account. Check that it is yours."))}</p>
<dl class="sc-facts-list">
<dt>${escapeHtml(t("Device"))}</dt><dd>${escapeHtml(device)}</dd>
<dt>${escapeHtml(t("Asked"))}</dt><dd><time datetime="${iso(row.created_at)}">${escapeHtml(timeText(row.created_at, lang))}</time></dd>
<dt>${escapeHtml(t("Account"))}</dt><dd><strong>${escapeHtml(row.email)}</strong></dd>
</dl>
<p class="sc-note">${escapeHtml(t("Only confirm if you asked for this yourself, a moment ago. Nobody from SkitchCraft will ever ask you to."))}</p>
<form method="post" action="/account/confirm">${hidden}<button class="sc-button sc-get sc-wide" type="submit">${escapeHtml(t("Yes, sign in"))}</button></form>
<form method="post" action="/account/confirm">${hidden}<input type="hidden" name="do" value="refuse"><button class="sc-button sc-wide" type="submit">${escapeHtml(t("No, this was not me"))}</button></form>
</section>`);
}
