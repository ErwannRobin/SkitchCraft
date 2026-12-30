// The messages of SkitchCraft Cloud (issue #287 §3.9, package 8): when each mail of src/mails.js is sent, once, in the
// account's language, and the facts the service states in the app as notices.
//   welcome         the first sign-in of an account (claimDevice, src/account.js)
//   expiry-30, -7   the daily job: Free pictures of an account that expire within 30, then 7 days; one mail per account
//                   and day, listing them all
//   storage-80, -full  after a share or an editable copy is stored, and when one is refused for the storage; once per
//                   crossing (the daily job re-arms them when the account goes well under the line)
//   pro-welcome, payment-failed, cancelled, grace-started  the Stripe webhook (src/billing.js)
//   grace-3days, grace-ended  the daily job, while the account is still over the Free storage
// What was sent is in `mails_sent` (migration 0008): a row is claimed before sending and released when the sending fails.
// Optional mails (decision 21: expiry and storage reminders) are not sent once the account turned their category off;
// they carry a link to /account/mail?u=<token> and the one-click unsubscribe headers (RFC 8058). The token is an HMAC
// of the owner and the category with SHARE_SALT: it never expires and only turns that category off (or on again).
import { MAILS, MAIL_CATEGORIES, mailContext } from "./mails.js";
import { translator } from "./translate.js";
import { observed } from "./health.js";
import { limits } from "./share.js";
import { isPaid, storageLimit, storageUsed } from "./share-plans.js";
import { escapeHtml, htmlResponse, pageLanguage, shell } from "./share-public.js";
import { siteUrls } from "./cloud-config.js";
import { LANGUAGES } from "../public/locales/index.js";

const DAY = 24 * 3600_000;
const now = (env) => (typeof env.NOW === "function" ? env.NOW() : Date.now());
/** The expiry reminders, in days before the expiry (the mail says both). */
export const EXPIRY_NOTICE = [30, 7];
/** Storage reminders: the first at this share of the plan's storage, re-armed under REARM; full re-armed under FULL_REARM. */
export const STORAGE_WARN = 0.8;
const STORAGE_REARM = 0.7;
const FULL_REARM = 0.9;
/** Pictures listed in an expiry reminder (the rest is a count). */
const EXPIRY_ROWS = 10;
/** Mails the daily job sends at most in one run (the rest waits for the next day). */
const MAILS_PER_RUN = 300;
const CATEGORY_LETTER = { expiry: "e", storage: "s" };

const siteOrigin = (env, origin) => origin ?? env.SITE_ORIGIN ?? "https://skitchcraft.com";
const dayOf = (t) => new Date(t).toISOString().slice(0, 10);

// ---- unsubscribe tokens ----

async function mac(env, text) {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(`skitchcraft-unsubscribe:${env.SHARE_SALT}`), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const bytes = new Uint8Array(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(text)));
  return [...bytes.slice(0, 16)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/** The token of the unsubscribe link of an owner's mail category. */
export async function unsubscribeToken(env, ownerId, category) {
  const letter = CATEGORY_LETTER[category];
  return `${ownerId}.${letter}.${await mac(env, `${ownerId}:${letter}`)}`;
}

/** { ownerId, category } of a token, or null. */
export async function readUnsubscribeToken(env, token) {
  const m = /^([0-9a-f]{32})\.([es])\.([0-9a-f]{32})$/.exec(typeof token === "string" ? token : "");
  if (!m || !env.SHARE_SALT) return null;
  const expected = await mac(env, `${m[1]}:${m[2]}`);
  let diff = 0;
  for (let i = 0; i < expected.length; i++) diff |= expected.charCodeAt(i) ^ m[3].charCodeAt(i);
  if (diff) return null;
  return { ownerId: m[1], category: Object.keys(CATEGORY_LETTER).find((k) => CATEGORY_LETTER[k] === m[2]) };
}

/** Turns an optional category of mails on or off. */
export async function setMailPreference(env, ownerId, category, on) {
  if (!MAIL_CATEGORIES.includes(category)) throw new Error("bad category");
  await env.SHARE_DB.prepare(`UPDATE accounts SET mail_${category} = ? WHERE owner_id = ?`).bind(on ? 1 : 0, ownerId).run();
}

/** The preferences of an account: { expiry: bool, storage: bool }, or null without an account. */
export async function mailPreferences(env, ownerId) {
  const row = await env.SHARE_DB.prepare("SELECT mail_expiry, mail_storage FROM accounts WHERE owner_id = ?").bind(ownerId).first();
  return row ? { expiry: Boolean(row.mail_expiry), storage: Boolean(row.mail_storage) } : null;
}

// ---- sending ----

/** The addresses a mail may use. */
async function linksFor(env, origin, ownerId, category) {
  const o = siteOrigin(env, origin);
  const links = {
    site: o, library: `${o}/library`, largest: `${o}/library?sort=size`, expiring: `${o}/library?sort=oldest`,
    pricing: siteUrls(env, o).pricing, portal: `${o}/library/portal`,
  };
  if (category) links.optOut = `${o}/account/mail?u=${await unsubscribeToken(env, ownerId, category)}`;
  return links;
}

/**
 * Sends the mail `kind` to the account `ownerId`, once: `ref` names what it is about (the claim is (owner, kind, ref),
 * or (owner, claim.kind, claim.ref) when given); `marks` are more rows written once it is sent. `data`: the mail's facts
 * (src/mails.js), the address is added. Never throws: answers sent, off (turned off), already, no_account, no_mail
 * (no EMAIL binding) or failed (the claim is released, so a later trigger tries again).
 */
export async function sendMail(env, { ownerId, kind, ref = "", data = {}, origin, claim, marks = [] }) {
  const mail = MAILS[kind];
  if (!mail) throw new Error(`unknown mail ${kind}`);
  if (!env.EMAIL || !env.SHARE_DB) return "no_mail";
  const db = env.SHARE_DB;
  try {
    const account = await db.prepare("SELECT a.email, a.locale, a.mail_expiry, a.mail_storage FROM accounts a JOIN owners o ON o.id = a.owner_id WHERE a.owner_id = ? AND o.state = 'active'").bind(ownerId).first();
    if (!account) return "no_account";
    if (!mail.required && !account[`mail_${mail.category}`]) return "off";
    const key = [ownerId, claim?.kind ?? kind, claim?.ref ?? ref];
    const claimed = await db.prepare("INSERT OR IGNORE INTO mails_sent (owner_id, kind, ref, sent_at) VALUES (?, ?, ?, ?)").bind(...key, now(env)).run();
    if (!claimed?.meta?.changes) return "already";
    try {
      const lang = knownLanguage(account.locale);
      const t = await translator(lang);
      const links = await linksFor(env, origin, ownerId, mail.required ? null : mail.category);
      const built = mail.build(mailContext({ t, lang, links }), { ...data, email: account.email });
      const message = { from: { name: "SkitchCraft", email: env.MAIL_FROM ?? "account@skitchcraft.com" }, to: account.email, subject: built.subject, text: built.text, html: built.html };
      // RFC 8058: mail clients show their own unsubscribe button, which POSTs to the same address.
      if (links.optOut) message.headers = { "List-Unsubscribe": `<${links.optOut}>`, "List-Unsubscribe-Post": "List-Unsubscribe=One-Click" };
      await observed(env, "mail", () => env.EMAIL.send(message));
    } catch (error) {
      await db.prepare("DELETE FROM mails_sent WHERE owner_id = ? AND kind = ? AND ref = ?").bind(...key).run();
      console.error("mail failed", kind, error?.name); // never the address
      return "failed";
    }
    for (const m of marks) await db.prepare("INSERT OR IGNORE INTO mails_sent (owner_id, kind, ref, sent_at) VALUES (?, ?, ?, ?)").bind(ownerId, m.kind, m.ref, now(env)).run();
    return "sent";
  } catch (error) {
    console.error("mail failed", kind, error?.name);
    return "failed";
  }
}

const knownLanguage = (code) => (LANGUAGES.some((l) => l.code === code) ? code : "en");

/** Runs a mail after the answer when `ctx` allows, else at once. */
export function later(ctx, work) {
  const p = Promise.resolve().then(work).catch((e) => console.error("mail failed", e?.name));
  if (ctx?.waitUntil) ctx.waitUntil(p);
  return ctx?.waitUntil ? undefined : p;
}

// ---- triggers ----

/** The welcome mail, after the first sign-in of an account. */
export function welcomeMail(env, ownerId, origin) {
  return sendMail(env, { ownerId, kind: "welcome", origin, data: { freeStorage: limits(env).freeStorageBytes } });
}

/**
 * The storage reminders of an owner, after a share or an editable copy was stored (`refused`: one was refused for the
 * storage). Only for an account on its own plan's storage: during and just after a grace period the grace mails speak.
 */
export async function checkStorage(env, owner, origin, { refused = false } = {}) {
  if (!owner || owner.kind !== "account" || !env.EMAIL) return null;
  const t = now(env);
  if (owner.quota_grace_until && t < owner.quota_grace_until + 30 * DAY) return null;
  const L = limits(env);
  const limit = storageLimit(L, owner, t);
  const used = (await storageUsed(env, owner.id)).bytes;
  const data = { used, limit, free: !isPaid(owner.plan), proStorage: L.proStorageBytes };
  if (refused || used >= limit) return sendMail(env, { ownerId: owner.id, kind: "storage-full", origin, data: { ...data, full: true } });
  if (used >= limit * STORAGE_WARN) {
    const full = await env.SHARE_DB.prepare("SELECT 1 AS x FROM mails_sent WHERE owner_id = ? AND kind = 'storage-full'").bind(owner.id).first();
    if (full) return "already";
    return sendMail(env, { ownerId: owner.id, kind: "storage-80", origin, data: { ...data, full: false } });
  }
  return null;
}

/**
 * The mails of a subscription change (src/billing.js, after the subscription is stored and the plan set). `before`: the
 * stored row before ({ status, cancel_at_period_end } or null); `sub`: { id, status, cancel_at_period_end, period_end,
 * price (text), retry (ms or null) }; `planChanged`: the plan moved; `paid`: the new plan is a paid one.
 */
export async function subscriptionMails(env, origin, ownerId, { before, sub, planChanged, paid }) {
  const L = limits(env);
  const period = sub.period_end ?? 0;
  const out = [];
  if (planChanged && paid) {
    const pending = await env.SHARE_DB.prepare("SELECT COUNT(*) AS n FROM publications WHERE owner_id = ? AND status = 'active' AND recipe != 'none'").bind(ownerId).first();
    out.push(await sendMail(env, { ownerId, kind: "pro-welcome", ref: sub.id, origin, data: { proStorage: L.proStorageBytes, stripPending: Number(pending?.n ?? 0), renew: sub.cancel_at_period_end ? null : sub.period_end, price: sub.price } }));
  }
  if (paid && sub.status === "past_due" && before?.status !== "past_due") {
    out.push(await sendMail(env, { ownerId, kind: "payment-failed", ref: `${sub.id}:${period}`, origin, data: { price: sub.price, retry: sub.retry } }));
  }
  if (paid && sub.cancel_at_period_end && !before?.cancel_at_period_end && sub.period_end) {
    const used = (await storageUsed(env, ownerId)).bytes;
    out.push(await sendMail(env, { ownerId, kind: "cancelled", ref: `${sub.id}:${period}`, origin, data: { proEnd: sub.period_end, graceEnd: sub.period_end + L.quotaGraceDays * DAY, graceDays: L.quotaGraceDays, freeStorage: L.freeStorageBytes, used } }));
  }
  if (planChanged && !paid) out.push(await graceStarted(env, origin, ownerId));
  return out;
}

/** Grace started: Pro ended and the account holds more than the Free storage. */
export async function graceStarted(env, origin, ownerId) {
  const owner = await env.SHARE_DB.prepare("SELECT quota_grace_until FROM owners WHERE id = ?").bind(ownerId).first();
  if (!owner?.quota_grace_until) return null;
  const L = limits(env);
  const used = (await storageUsed(env, ownerId)).bytes;
  if (used <= L.freeStorageBytes) return null;
  return sendMail(env, { ownerId, kind: "grace-started", ref: String(owner.quota_grace_until), origin, data: graceData(L, owner.quota_grace_until, used, now(env)) });
}

const graceData = (L, until, used, t) => ({
  graceEnd: until, graceDays: L.quotaGraceDays, daysLeft: Math.max(1, Math.ceil((until - t) / DAY)), used,
  freeStorage: L.freeStorageBytes, proStorage: L.proStorageBytes,
});

// ---- the daily job ----

/** The mails of the daily job (src/share-jobs.js): expiry reminders, grace reminders, storage reminders re-armed. */
export async function runMailJobs(env, at, origin) {
  const report = { expiry: 0, grace: 0, rearmed: 0, failed: 0 };
  if (!env.SHARE_DB) return report;
  const db = env.SHARE_DB;
  const L = limits(env);
  let budget = MAILS_PER_RUN;
  const count = (result, key) => {
    if (result === "sent") report[key]++;
    if (result === "failed") report.failed++;
    if (result === "sent" || result === "failed") budget--;
  };

  if (env.EMAIL) {
    // Expiry reminders: the last one first, so that an account gets one expiry mail a day.
    const day = dayOf(at);
    for (const [level, from, to] of [[EXPIRY_NOTICE[1], at, at + EXPIRY_NOTICE[1] * DAY], [EXPIRY_NOTICE[0], at + EXPIRY_NOTICE[1] * DAY, at + EXPIRY_NOTICE[0] * DAY]]) {
      const kind = `expiry-${level}`;
      const { results } = await db.prepare(`SELECT p.id, p.owner_id, p.title, p.expires_at FROM publications p
        JOIN owners o ON o.id = p.owner_id JOIN accounts a ON a.owner_id = p.owner_id
        WHERE p.status = 'active' AND p.base_id IS NULL AND o.plan = 'free' AND o.state = 'active' AND a.mail_expiry = 1 AND p.expires_at > ? AND p.expires_at <= ?
          AND NOT EXISTS (SELECT 1 FROM mails_sent m WHERE m.owner_id = p.owner_id AND m.kind = ? AND m.ref = p.id || ':' || p.expires_at)
        ORDER BY p.owner_id, p.expires_at LIMIT 5000`).bind(from, to, kind).all();
      const byOwner = new Map();
      for (const r of results) byOwner.set(r.owner_id, [...(byOwner.get(r.owner_id) ?? []), r]);
      for (const [ownerId, pictures] of byOwner) {
        if (budget <= 0) break;
        const result = await sendMail(env, {
          ownerId, kind, origin, claim: { kind: "expiry-day", ref: day },
          marks: pictures.map((p) => ({ kind, ref: `${p.id}:${p.expires_at}` })),
          data: {
            level, pictures: pictures.slice(0, EXPIRY_ROWS).map((p) => ({ title: p.title, expires_at: p.expires_at })),
            more: Math.max(0, pictures.length - EXPIRY_ROWS), total: pictures.length, months: Math.round(L.retentionDays / 30.4),
            notice: EXPIRY_NOTICE, daysLeft: Math.max(1, Math.ceil((pictures[0].expires_at - at) / DAY)),
          },
        });
        count(result, "expiry");
      }
    }

    // Grace reminders: 3 days before its end, and once it ended (within a week), while still over the Free storage.
    const { results: graces } = await db.prepare(`SELECT o.id, o.quota_grace_until FROM owners o JOIN accounts a ON a.owner_id = o.id
      WHERE o.plan = 'free' AND o.state = 'active' AND o.quota_grace_until IS NOT NULL AND o.quota_grace_until > ? AND o.quota_grace_until <= ?`)
      .bind(at - 7 * DAY, at + 3 * DAY).all();
    for (const g of graces) {
      if (budget <= 0) break;
      const kind = g.quota_grace_until > at ? "grace-3days" : "grace-ended";
      if (await db.prepare("SELECT 1 AS x FROM mails_sent WHERE owner_id = ? AND kind = ? AND ref = ?").bind(g.id, kind, String(g.quota_grace_until)).first()) continue;
      const used = (await storageUsed(env, g.id)).bytes;
      if (used <= L.freeStorageBytes) continue;
      count(await sendMail(env, { ownerId: g.id, kind, ref: String(g.quota_grace_until), origin, data: graceData(L, g.quota_grace_until, used, at) }), "grace");
    }
  }

  // Storage reminders are re-armed once the account is well under the line again (pictures deleted, a bigger plan).
  const { results: armed } = await db.prepare("SELECT m.owner_id, m.kind, o.plan, o.quota_grace_until FROM mails_sent m JOIN owners o ON o.id = m.owner_id WHERE m.kind IN ('storage-80', 'storage-full')").all();
  for (const row of armed) {
    const used = (await storageUsed(env, row.owner_id)).bytes;
    const limit = storageLimit(L, { plan: row.plan, quota_grace_until: row.quota_grace_until }, at);
    if (used < limit * (row.kind === "storage-full" ? FULL_REARM : STORAGE_REARM)) {
      await db.prepare("DELETE FROM mails_sent WHERE owner_id = ? AND kind = ?").bind(row.owner_id, row.kind).run();
      report.rearmed++;
    }
  }
  // What was sent is kept as long as it matters: the expiry marks two months, the rest (but the welcome) 400 days.
  await db.prepare("DELETE FROM mails_sent WHERE (kind LIKE 'expiry-%' AND sent_at < ?) OR (kind != 'welcome' AND sent_at < ?)").bind(at - 60 * DAY, at - 400 * DAY).run();
  return report;
}

// ---- notices (§3.9, in the app) ----

/**
 * The notices the service states about an owner, in the account answer (src/account.js), after those of NOTICES:
 *   grace-<date>     warning: Pro ended and the account is over the Free storage, until the date
 *   paused-<date>    error: the grace period ended and the account is still over it (new shares are refused)
 *   expiring-<date>  info: a device with no account has pictures that expire within 30 days (accounts get the mail)
 * The id carries a date, so a notice the person closed comes back for a new grace period or a new expiry.
 */
export async function serviceNotices(env, owner, usedBytes, tr, lang) {
  if (!owner) return [];
  const L = limits(env);
  const t = now(env);
  const c = mailContext({ t: tr, lang });
  const out = [];
  if (!isPaid(owner.plan) && owner.quota_grace_until && usedBytes > L.freeStorageBytes) {
    const date = c.date(owner.quota_grace_until);
    const limit = c.bytes(L.freeStorageBytes);
    if (owner.quota_grace_until > t) {
      out.push({ id: `grace-${dayOf(owner.quota_grace_until)}`, level: "warning", text: tr("Pro has ended. Until {date}, everything works as before; after that, new shares stop until you go under {limit}. Nothing is deleted.", { date, limit }) });
    } else {
      out.push({ id: `paused-${dayOf(owner.quota_grace_until)}`, level: "error", text: tr("New shares are paused until you go under {limit}. Your links keep working, and nothing is deleted.", { limit }) });
    }
  }
  if (owner.kind !== "account" && !isPaid(owner.plan)) {
    const soon = await env.SHARE_DB.prepare("SELECT COUNT(*) AS n, MIN(expires_at) AS first FROM publications WHERE owner_id = ? AND status = 'active' AND base_id IS NULL AND expires_at > ? AND expires_at <= ?")
      .bind(owner.id, t, t + EXPIRY_NOTICE[0] * DAY).first();
    const n = Number(soon?.n ?? 0);
    if (n > 0) {
      const date = c.date(soon.first);
      out.push({ id: `expiring-${dayOf(soon.first)}`, level: "info", text: c.count("A picture shared from this device expires on {date}. Opening its link keeps it.", "Pictures shared from this device start to expire on {date} ({n} within {days} days). Opening a link keeps its picture.", n, { date, days: c.num(EXPIRY_NOTICE[0]) }) });
    }
  }
  return out;
}

// ---- the unsubscribe page: /account/mail?u=<token> ----

const NO_STORE = { "Cache-Control": "no-store", "Referrer-Policy": "no-referrer" };

/**
 * GET shows what the link does and a button (a POST, so that a mail scanner opening the link changes nothing); POST
 * turns the category off, or on again with `on=1`. A POST with `List-Unsubscribe=One-Click` (RFC 8058, the mail
 * client's own button) turns it off with no page.
 */
export async function handleMailPage(request, env) {
  const url = new URL(request.url);
  const lang = pageLanguage(request);
  const tr = await translator(lang);
  const page = (status, body) => htmlResponse(status, shell(lang, `<title>${escapeHtml(tr("E-mail preferences"))} · SkitchCraft</title>`, `<section class="sc-card">${body}</section>`), request, NO_STORE);
  if (!env.SHARE_DB) return page(503, "<p>Please try again in a minute.</p>");
  if (!["GET", "HEAD", "POST"].includes(request.method)) return new Response(null, { status: 405, headers: { Allow: "GET, POST" } });
  let token = url.searchParams.get("u") ?? "";
  let on = false;
  let oneClick = false;
  if (request.method === "POST") {
    const text = await request.text();
    if (text.length > 512) return new Response(null, { status: 413 });
    const form = new URLSearchParams(text);
    token = form.get("u") ?? token;
    on = form.get("on") === "1";
    oneClick = form.get("List-Unsubscribe") === "One-Click";
  }
  const who = await readUnsubscribeToken(env, token);
  const account = who ? await env.SHARE_DB.prepare("SELECT email FROM accounts WHERE owner_id = ?").bind(who.ownerId).first() : null;
  if (!account) {
    if (oneClick) return new Response(null, { status: 404, headers: NO_STORE });
    return page(404, `<h1 class="sc-title">${escapeHtml(tr("This link no longer works"))}</h1>
<p>${escapeHtml(tr("The account of this mail no longer exists, or the link is incomplete."))}</p>`);
  }
  const expiry = who.category === "expiry";
  const num = mailContext({ t: tr, lang }).num;
  const words = {
    off: expiry ? tr("Expiry reminders are off") : tr("Storage reminders are off"),
    on: expiry ? tr("Expiry reminders are on") : tr("Storage reminders are on"),
    ask: expiry ? tr("Turn off expiry reminders?") : tr("Turn off storage reminders?"),
  };
  if (request.method === "POST") {
    await setMailPreference(env, who.ownerId, who.category, on);
    if (oneClick) return new Response(null, { status: 200, headers: NO_STORE });
  }
  const current = (await mailPreferences(env, who.ownerId))[who.category];
  const hidden = `<input type="hidden" name="u" value="${escapeHtml(token)}">`;
  const switchForm = (value, label, cls) => `<form method="post" action="/account/mail">${hidden}${value ? '<input type="hidden" name="on" value="1">' : ""}<button class="sc-button ${cls} sc-wide" type="submit">${escapeHtml(label)}</button></form>`;
  const what = expiry
    ? tr("On the Free plan, we mail you {days} days and {days2} days before a picture expires.", { days: num(EXPIRY_NOTICE[0]), days2: num(EXPIRY_NOTICE[1]) })
    : tr("We mail you when your storage is almost full, and when it is full.");
  const body = request.method === "POST"
    ? `<p class="sc-check" aria-hidden="true">✓</p>
<h1 class="sc-title">${escapeHtml(current ? words.on : words.off)}</h1>
<p>${escapeHtml(tr("Account:"))} <strong>${escapeHtml(account.email)}</strong></p>
<p>${escapeHtml(tr("Mails about your account, sign-in and billing are still sent: they are needed to use SkitchCraft Cloud."))}</p>
${current ? "" : switchForm(true, tr("Turn them back on"), "")}`
    : `<h1 class="sc-title">${escapeHtml(current ? words.ask : words.off)}</h1>
<p>${escapeHtml(tr("Account:"))} <strong>${escapeHtml(account.email)}</strong></p>
<p>${escapeHtml(what)}</p>
${current ? switchForm(false, tr("Turn off"), "sc-get") : switchForm(true, tr("Turn them back on"), "sc-get")}
<p class="sc-note">${escapeHtml(tr("You can change this at any time in your library on the web."))}</p>`;
  return page(200, body);
}
