// SkitchCraft Cloud: the web library (docs/decisions.md D22). The app shows a small preview of the shared pictures;
// the whole list, with every detail and action, is on skitchcraft.com/library. A browser signs in two ways, with no
// password:
//   - from the app: POST /api/account/web-link (bearer device key) answers a one-time link (a few minutes) that the app
//     opens in the browser; /library/open?t=… signs that browser in to the device's owner (an account, or a device that
//     never signed in);
//   - by e-mail: the form on /library mails a one-time link (30 minutes) to the address of an account; its page asks
//     for a click (a POST, so that a mail scanner opening the link signs nobody in), like the app's sign-in (D21).
// The browser then holds a session cookie (`__Host-sc_library`: HttpOnly, Secure, SameSite=Lax, 30 days); only its
// hash is stored. Every change is a POST from a page of this site (the Origin is checked).
//   GET  /library                    the library, or the sign-in form
//   POST /library/sign-in            mails a link
//   GET  /library/confirm?t=…, POST  the mailed link's page, then signs in
//   GET  /library/open?t=…           the app's link: signs in
//   POST /library/action             delete, rename, sign-out, checkout-month, checkout-year, portal, mails (the optional
//                                    mails: expiry and storage reminders, issue #287 §3.9)
//   GET  /library/portal             the Stripe customer portal of the signed-in account (the mails' "Update your card")
//   GET  /library/delete-account     asks twice (what is erased, then the e-mail address), with no script; POST deletes
//   GET  /library/document/<id>      the editable document of a full-sync share (a download)
//   GET  /library/api/pictures/<id>  the share page's owner bar (issue #287 §3.4): `{owner: false}`, or what the owner
//                                    sees (views, expiry, the app's link); POST `{title}` renames, DELETE deletes. JSON,
//                                    never cached; changes only from a page of this site. Not part of the app's contract.
import { json, normalizeEmail } from "./shared.js";
import { apiError } from "./api-errors.js";
import { bearerKey, ipHash, isPublicId, randomString, sha256Hex } from "./share-ids.js";
import { PUBLIC_FIELDS, cleanTitle, describe, describeOwned, documentResponse, endPublication, keyRevoked, limits, logEvent, openUrl, ownerOfKey, revokedKey, setTitle } from "./share.js";
import { accountState, deleteAccount, translator } from "./account.js";
import { countryOf, handleCheckout, handlePortal } from "./billing.js";
import { escapeHtml, htmlResponse, pageLanguage, shell } from "./share-public.js";
import { libraryMail } from "./sign-in-mail.js";
import { observed } from "./health.js";
import { EXPIRY_NOTICE, mailPreferences, setMailPreference } from "./messages.js";

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
const now = (env) => (typeof env.NOW === "function" ? env.NOW() : Date.now());
export const COOKIE = "__Host-sc_library";
const SESSION_DAYS = 30;
const APP_LINK_MINUTES = 5;
const TOKEN = /^[A-Za-z0-9_-]{43}$/;
const TOKEN_ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";
// same-origin, not no-referrer: with no-referrer, browsers send `Origin: null` on the page's own forms, and the check
// below refuses them. Nothing leaves the site either way.
const NO_STORE = { "Cache-Control": "no-store", "Referrer-Policy": "same-origin" };
const SORTS = ["newest", "oldest", "views", "size", "title"];

const linkHash = (token) => sha256Hex(`skitchcraft-web-link:${token}`);
const sessionHash = (token) => sha256Hex(`skitchcraft-web-session:${token}`);
const newToken = () => randomString(43, TOKEN_ALPHABET);

function cookieOf(request, name) {
  for (const part of (request.headers.get("Cookie") ?? "").split(";")) {
    const [k, ...v] = part.trim().split("=");
    if (k === name) return v.join("=");
  }
  return null;
}

const setCookie = (value, maxAge) => `${COOKIE}=${value}; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age=${maxAge}`;

/** The owner a browser is signed in to (following an account merge), or null. */
export async function sessionOf(request, env) {
  const value = cookieOf(request, COOKIE);
  if (!value || !TOKEN.test(value)) return null;
  const db = env.SHARE_DB;
  const hash = await sessionHash(value);
  const row = await db.prepare("SELECT owner_id, last_used_at, expires_at FROM web_sessions WHERE id_hash = ? AND revoked_at IS NULL").bind(hash).first();
  const t = now(env);
  if (!row || row.expires_at < t) return null;
  let owner = await db.prepare("SELECT id, kind, namespace, state, plan, quota_grace_until, merged_into FROM owners WHERE id = ?").bind(row.owner_id).first();
  // A device signed in to an account later: its pictures moved to the account.
  for (let i = 0; owner?.merged_into && i < 3; i++) {
    owner = await db.prepare("SELECT id, kind, namespace, state, plan, quota_grace_until, merged_into FROM owners WHERE id = ?").bind(owner.merged_into).first();
  }
  if (!owner) return null;
  if (t - row.last_used_at > HOUR) await db.prepare("UPDATE web_sessions SET last_used_at = ? WHERE id_hash = ?").bind(t, hash).run();
  return { hash, owner };
}

/** A new session for `ownerId`: the Set-Cookie header value. */
export async function startSession(env, ownerId) {
  const token = newToken();
  const t = now(env);
  await env.SHARE_DB.batch([
    env.SHARE_DB.prepare("INSERT INTO web_sessions (id_hash, owner_id, created_at, last_used_at, expires_at) VALUES (?, ?, ?, ?, ?)").bind(await sessionHash(token), ownerId, t, t, t + SESSION_DAYS * DAY),
    logEvent(env, "web_sign_in", { ownerId }),
  ]);
  return setCookie(token, SESSION_DAYS * 24 * 3600);
}

/** Uses a one-time link of `kind` once: its row, or null when it is unknown, used or too old. */
async function takeLink(env, token, kind) {
  if (!TOKEN.test(token ?? "")) return null;
  const hash = await linkHash(token);
  const t = now(env);
  const row = await env.SHARE_DB.prepare("SELECT token_hash, owner_id, expires_at, used_at FROM web_links WHERE token_hash = ? AND kind = ?").bind(hash, kind).first();
  if (!row || row.used_at || row.expires_at < t || !row.owner_id) return null;
  const taken = await env.SHARE_DB.prepare("UPDATE web_links SET used_at = ? WHERE token_hash = ? AND used_at IS NULL").bind(t, hash).run();
  return taken?.meta?.changes ? row : null;
}

async function peekLink(env, token, kind) {
  if (!TOKEN.test(token ?? "")) return null;
  const row = await env.SHARE_DB.prepare("SELECT owner_id, email, expires_at, used_at FROM web_links WHERE token_hash = ? AND kind = ?").bind(await linkHash(token), kind).first();
  return row && !row.used_at && row.expires_at >= now(env) && row.owner_id ? row : null;
}

const count = async (env, sql, ...args) => Number((await env.SHARE_DB.prepare(sql).bind(...args).first())?.n ?? 0);

/** POST /api/account/web-link (bearer device key): a one-time link that signs a browser in to this device's owner. */
export async function handleWebLinkApi(request, env) {
  if (!env.SHARE_DB || !env.SHARE || !env.SHARE_SALT) return apiError("unavailable", 503);
  if (request.method !== "POST") return apiError("method_not_allowed", 405, { Allow: "POST" });
  const key = bearerKey(request);
  if (!key) return apiError("unauthorized", 401, { "WWW-Authenticate": "Bearer" });
  try {
    if (await keyRevoked(env, key)) return revokedKey();
    const owner = await ownerOfKey(env, key);
    if (!owner) return apiError("not_found", 404); // nothing was ever shared from this device
    if (owner.state !== "active") return apiError("suspended", 403);
    const t = now(env);
    if ((await count(env, "SELECT COUNT(*) AS n FROM web_links WHERE owner_id = ? AND kind = 'app' AND created_at > ?", owner.id, t - HOUR)) >= 30) {
      return apiError("rate_limited", 429, { "Retry-After": "3600" });
    }
    const token = newToken();
    const expires = t + APP_LINK_MINUTES * MINUTE;
    await env.SHARE_DB.prepare("INSERT INTO web_links (token_hash, kind, owner_id, ip_hash, created_at, expires_at) VALUES (?, 'app', ?, ?, ?, ?)")
      .bind(await linkHash(token), owner.id, await ipHash(request, env), t, expires).run();
    return json({ url: `${new URL(request.url).origin}/library/open?t=${token}`, expires_at: new Date(expires).toISOString() }, 201, { "Cache-Control": "no-store" });
  } catch (error) {
    console.error("web link failed", error?.name);
    return apiError("unavailable", 503);
  }
}

// ---- formatting ----

function bytesText(n, lang) {
  const units = ["B", "KB", "MB", "GB"];
  let v = n, i = 0;
  while (v >= 1024 && i < units.length - 1) { v /= 1024; i++; }
  return `${new Intl.NumberFormat(lang, { maximumFractionDigits: i === 0 ? 0 : 1 }).format(v)} ${units[i]}`;
}
const dateText = (iso, lang) => (iso ? new Date(iso).toLocaleDateString(lang, { year: "numeric", month: "short", day: "numeric" }) : "");

/** The pictures matching `q` (title or address), in `sort` order: the same rule as the app (app/src/lib/cloud.ts). */
export function filterItems(items, q, sort) {
  const query = q.trim().toLocaleLowerCase();
  const found = query ? items.filter((x) => `${x.title} ${x.url} ${x.id}`.toLocaleLowerCase().includes(query)) : items.slice();
  const by = {
    newest: (a, b) => b.created_at.localeCompare(a.created_at),
    oldest: (a, b) => a.created_at.localeCompare(b.created_at),
    views: (a, b) => b.views - a.views || b.created_at.localeCompare(a.created_at),
    size: (a, b) => b.bytes + b.document_bytes - (a.bytes + a.document_bytes) || b.created_at.localeCompare(a.created_at),
    title: (a, b) => a.title.localeCompare(b.title) || b.created_at.localeCompare(a.created_at),
  };
  return found.sort(by[sort] ?? by.newest);
}

// ---- pages ----

function page(request, status, lang, title, body, extra = {}) {
  return htmlResponse(status, shell(lang, `<title>${escapeHtml(title)} · SkitchCraft</title>`, body, ["/share.js", "/library.js"]), request, { ...NO_STORE, ...extra });
}

const redirect = (location, headers = {}) => new Response(null, { status: 303, headers: { Location: location, ...NO_STORE, ...headers } });

async function signInPage(request, env, lang, note = "") {
  const t = await translator(lang);
  return page(request, 200, lang, t("Your SkitchCraft library"), `<h1 class="sc-title">${escapeHtml(t("Your SkitchCraft library"))}</h1>
${note ? `<p class="sc-flash" role="status">${escapeHtml(note)}</p>` : ""}
<p>${escapeHtml(t("Every picture you shared, with its details and actions. Sign in with the e-mail address of your SkitchCraft account: we send you a link, no password."))}</p>
<form class="sc-form" method="post" action="/library/sign-in">
<label><span>${escapeHtml(t("E-mail address"))}</span><input type="email" name="email" required maxlength="254" autocomplete="email"></label>
<button class="sc-button sc-get" type="submit">${escapeHtml(t("Send sign-in link"))}</button>
</form>
<p class="sc-note">${escapeHtml(t("No account yet? In the SkitchCraft app, open Shared links and choose “Open the full library”, or sign in there with your e-mail address."))}</p>`);
}

/** The library: the account, then every picture with its details and actions. */
async function libraryPage(request, env, session, lang) {
  const t = await translator(lang);
  const url = new URL(request.url);
  const { owner } = session;
  if (owner.state !== "active") {
    return page(request, 403, lang, t("Your SkitchCraft library"), `<h1 class="sc-title">${escapeHtml(t("Your SkitchCraft library"))}</h1><p>${escapeHtml(t("Sharing is not available for this account."))}</p>`);
  }
  const [account, list, mails] = await Promise.all([
    accountState(env, owner, countryOf(request), lang),
    env.SHARE_DB.prepare(`SELECT ${PUBLIC_FIELDS} FROM publications p JOIN owners o ON o.id = p.owner_id WHERE p.owner_id = ? AND p.status != 'deleted' ORDER BY p.created_at DESC LIMIT ?`)
      .bind(owner.id, limits(env).listLimit).all(),
    owner.kind === "account" ? mailPreferences(env, owner.id) : null,
  ]);
  // TODO(#287 package 6): page with listPublications (src/share.js) instead of the first listLimit pictures.
  const all = await Promise.all(list.results.map((r) => describeOwned(env, url.origin, r)));
  const q = (url.searchParams.get("q") ?? "").slice(0, 200);
  const sort = SORTS.includes(url.searchParams.get("sort")) ? url.searchParams.get("sort") : "newest";
  const items = filterItems(all, q, sort);
  const done = {
    deleted: t("Deleted: the link no longer works."), renamed: t("Title saved."), unavailable: t("This did not work. Try again later."),
    pro: t("Pro needs an account: sign in from the app with your e-mail address first."),
    mails: t("E-mail preferences saved."),
  }[url.searchParams.get("done")] ?? "";

  const s = account.storage;
  const share = Math.min(1, s.used / Math.max(1, s.limit));
  const who = account.signed_in ? t("Signed in as {email}", { email: account.email ?? "" }) : t("Pictures shared from one device (not signed in)");
  const plan = account.plan === "pro" ? t("Pro plan") : account.plan === "free" ? t("Free plan") : account.plan_label;
  const buttons = [];
  if (account.purchases && account.signed_in && account.plan === "free") {
    buttons.push(actionForm("checkout-month", "", t("Pro monthly · {price}", { price: account.prices.month }), "sc-get"));
    buttons.push(actionForm("checkout-year", "", t("Pro yearly · {price}", { price: account.prices.year }), "sc-get"));
  }
  if (account.purchases && account.signed_in && account.subscription) buttons.push(actionForm("portal", "", t("Manage subscription")));
  buttons.push(actionForm("sign-out", "", t("Sign out")));
  if (account.signed_in) buttons.push(`<a class="sc-button sc-danger" href="/library/delete-account">${escapeHtml(t("Delete account"))}</a>`);

  const option = (v, label) => `<option value="${v}"${v === sort ? " selected" : ""}>${escapeHtml(label)}</option>`;
  const body = `<h1 class="sc-title">${escapeHtml(t("Your SkitchCraft library"))}</h1>
${done ? `<p class="sc-flash" role="status">${escapeHtml(done)}</p>` : ""}
<section class="sc-account" aria-label="${escapeHtml(t("Account"))}">
<p><strong>${escapeHtml(who)}</strong> · ${escapeHtml(plan)}${account.devices > 1 ? ` · ${escapeHtml(t("{n} devices", { n: account.devices }))}` : ""}</p>
<p class="sc-note-left">${escapeHtml(t("{used} of {limit} used", { used: bytesText(s.used, lang), limit: bytesText(s.limit, lang) }))} · ${escapeHtml(t("{n} pictures", { n: s.count }))}</p>
<progress class="sc-storage" max="1" value="${share.toFixed(4)}" aria-label="${escapeHtml(t("Storage used"))}"></progress>
${account.plan === "pro" && account.subscription?.period_end ? `<p class="sc-note-left">${escapeHtml(account.subscription.cancel_at_period_end ? t("Pro ends on {date}.", { date: dateText(account.subscription.period_end, lang) }) : t("Renews on {date}.", { date: dateText(account.subscription.period_end, lang) }))}</p>` : ""}
${s.over ? `<p class="sc-warn" role="alert">${escapeHtml(t("You use more than the Free storage. Delete pictures or move to Pro to share new ones. Nothing is deleted."))}</p>` : ""}
<div class="sc-actions sc-left">${buttons.join("")}</div>
</section>
${mails ? mailsForm(t, mails, lang) : ""}
<form class="sc-tools" method="get" action="/library" role="search">
<input type="search" name="q" value="${escapeHtml(q)}" placeholder="${escapeHtml(t("Search"))}" aria-label="${escapeHtml(t("Search"))}">
<select name="sort" aria-label="${escapeHtml(t("Sort"))}">${option("newest", t("Newest first"))}${option("oldest", t("Oldest first"))}${option("views", t("Most viewed"))}${option("size", t("Largest"))}${option("title", t("By title"))}</select>
<button class="sc-button" type="submit">${escapeHtml(t("Apply"))}</button>
</form>
${all.length === 0 ? `<p class="sc-note">${escapeHtml(t("Nothing shared yet. Use Share link in the app to publish a picture."))}</p>` : items.length === 0 ? `<p class="sc-note">${escapeHtml(t("No picture matches."))}</p>` : ""}
<ul class="sc-library">
${items.map((x) => itemHtml(x, t, lang)).join("\n")}
</ul>
<p class="sc-note">${escapeHtml(t("Anyone with a link can see its picture. Editable files are private: only you can download them."))}</p>`;
  return page(request, 200, lang, t("Your SkitchCraft library"), body);
}

/** The optional mails of the account (decision 21); the others cannot be turned off. */
function mailsForm(t, prefs, lang) {
  const num = (n) => new Intl.NumberFormat(lang).format(n);
  const box = (name, on, label) => `<label class="sc-check-row"><input type="checkbox" name="${name}" value="1"${on ? " checked" : ""}> ${escapeHtml(label)}</label>`;
  return `<form class="sc-account sc-form" method="post" action="/library/action" aria-labelledby="sc-mails">
<input type="hidden" name="do" value="mails">
<h2 id="sc-mails" class="sc-subtitle">${escapeHtml(t("E-mail preferences"))}</h2>
${box("expiry", prefs.expiry, t("Expiry reminders: {days} days and {days2} days before a picture expires", { days: num(EXPIRY_NOTICE[0]), days2: num(EXPIRY_NOTICE[1]) }))}
${box("storage", prefs.storage, t("Storage reminders: when your storage is almost full, and when it is full"))}
<p class="sc-note-left">${escapeHtml(t("Mails about your account, sign-in and billing are always sent."))}</p>
<button class="sc-button" type="submit">${escapeHtml(t("Save"))}</button>
</form>`;
}

function actionForm(action, id, label, extraClass = "", attrs = "") {
  return `<form method="post" action="/library/action"><input type="hidden" name="do" value="${action}">${id ? `<input type="hidden" name="id" value="${escapeHtml(id)}">` : ""}<button class="sc-button ${extraClass}" type="submit"${attrs}>${escapeHtml(label)}</button></form>`;
}

function itemHtml(x, t, lang) {
  const live = x.status === "active";
  const status = { active: "", expired: t("Expired"), removed: t("Removed"), deleted: t("Deleted") }[x.status] ?? x.status;
  const facts = [
    [t("Shared on"), dateText(x.created_at, lang)],
    [t("Last viewed"), x.last_viewed_at ? dateText(x.last_viewed_at, lang) : t("Never")],
    [t("Views"), t("{page} page · {raw} raw file", { page: x.page_views, raw: x.raw_hits })],
    [t("Picture"), `${x.width} × ${x.height} px · ${x.format.toUpperCase()} · ${bytesText(x.bytes, lang)}`],
    [t("Expires"), x.expires_at ? dateText(x.expires_at, lang) : t("Never (Pro)")],
    [t("Strip"), x.watermarked ? t("“Made with SkitchCraft” under the picture") : t("None")],
    [t("Editable file"), x.editable ? t("{size}, updated {date}", { size: bytesText(x.document_bytes, lang), date: dateText(x.document_updated_at, lang) }) : t("None (picture only)")],
    [t("Permanent link"), `<a href="${escapeHtml(x.permanent_url)}">${escapeHtml(x.permanent_url)}</a>`, true],
  ];
  const title = x.title || t("Untitled");
  return `<li class="sc-item${live ? "" : " sc-ended"}">
${live ? `<a class="sc-thumb" href="${escapeHtml(x.url)}"><img src="${escapeHtml(x.thumb_url)}" alt="" loading="lazy" width="${x.width}" height="${x.height}"></a>` : `<span class="sc-thumb"></span>`}
<div class="sc-item-body">
<h2 class="sc-item-title">${escapeHtml(title)}${status ? ` <span class="sc-badge">${escapeHtml(status)}</span>` : ""}${x.editable ? ` <span class="sc-badge sc-badge-sync">${escapeHtml(t("Full sync"))}</span>` : ""}</h2>
${live ? `<p class="sc-link"><a href="${escapeHtml(x.url)}">${escapeHtml(x.url)}</a></p>` : ""}
<dl class="sc-facts-list">${facts.filter((f) => live || f[2] !== true).map(([k, v, html]) => `<dt>${escapeHtml(k)}</dt><dd>${html ? v : escapeHtml(v)}</dd>`).join("")}</dl>
<div class="sc-actions sc-left">
${live ? `<button type="button" class="sc-button" hidden data-copy="${escapeHtml(x.url)}">${escapeHtml(t("Copy link"))}</button>
<button type="button" class="sc-button" hidden data-copy="${escapeHtml(x.raw_url)}">${escapeHtml(t("Copy raw link"))}</button>
<a class="sc-button" href="${escapeHtml(x.url)}" target="_blank" rel="noopener">${escapeHtml(t("Open"))}</a>
<a class="sc-button" href="${escapeHtml(x.raw_url)}" download>${escapeHtml(t("Download picture"))}</a>` : ""}
${live && x.editable ? `<a class="sc-button" href="/library/document/${escapeHtml(x.id)}">${escapeHtml(t("Download editable file"))}</a>` : ""}
${actionForm("delete", x.id, t("Delete"), "sc-danger", ` data-confirm="${escapeHtml(t("Delete “{title}”? The link stops working within minutes. This cannot be undone.", { title }))}"`)}
</div>
${live ? `<details class="sc-rename"><summary>${escapeHtml(t("Rename"))}</summary>
<form method="post" action="/library/action"><input type="hidden" name="do" value="rename"><input type="hidden" name="id" value="${escapeHtml(x.id)}">
<label><span>${escapeHtml(t("Title"))}</span><input name="title" value="${escapeHtml(x.title)}" maxlength="120"></label>
<button class="sc-button" type="submit">${escapeHtml(t("Save"))}</button>
<p class="sc-note-left">${escapeHtml(t("The links stay the same."))}</p>
</form></details>` : ""}
</div>
</li>`;
}

/**
 * A change must come from a page of this site: the browser's Origin says so, or, when it sends no Origin or `null`
 * (a page with a strict referrer policy), its Sec-Fetch-Site.
 */
function fromThisSite(request, url) {
  const origin = request.headers.get("Origin");
  if (origin && origin !== "null") return origin === url.origin;
  return request.headers.get("Sec-Fetch-Site") === "same-origin";
}

async function readForm(request, max = 4096) {
  const text = await request.text();
  if (text.length > max) return null;
  return new URLSearchParams(text);
}

/** POST /library/sign-in: mails a one-time link. Answers the same page whether the address has an account or not. */
async function handleSignIn(request, env, lang, url) {
  const t = await translator(lang);
  const form = await readForm(request);
  const email = normalizeEmail(form?.get("email"));
  if (!email) return signInPage(request, env, lang, t("This e-mail address does not look right."));
  const L = limits(env);
  const ip = await ipHash(request, env);
  const tNow = now(env);
  if ((await count(env, "SELECT COUNT(*) AS n FROM web_links WHERE kind = 'mail' AND email = ? AND created_at > ?", email, tNow - HOUR)) >= L.signInsEmailHour
    || (await count(env, "SELECT COUNT(*) AS n FROM web_links WHERE kind = 'mail' AND ip_hash = ? AND created_at > ?", ip, tNow - HOUR)) >= L.signInsIpHour) {
    return signInPage(request, env, lang, t("Too many sign-in e-mails for now. Try again in an hour."));
  }
  const account = await env.SHARE_DB.prepare("SELECT owner_id FROM accounts WHERE email = ?").bind(email).first();
  const token = newToken();
  await env.SHARE_DB.prepare("INSERT INTO web_links (token_hash, kind, owner_id, email, ip_hash, created_at, expires_at) VALUES (?, 'mail', ?, ?, ?, ?, ?)")
    .bind(await linkHash(token), account?.owner_id ?? null, email, ip, tNow, tNow + L.signInMinutes * MINUTE).run();
  const link = `${url.origin}/library/confirm?t=${token}`;
  const local = env.ACCOUNT_DEV_LINKS === "1" && (url.hostname === "localhost" || url.hostname === "127.0.0.1");
  if (env.EMAIL) {
    try {
      await observed(env, "mail", () => sendMail(env, t, lang, email, account ? link : null, L.signInMinutes));
    } catch (error) {
      console.error("library mail failed", error?.name); // never the address
      return signInPage(request, env, lang, t("The sign-in e-mail could not be sent. Try again later."));
    }
  } else if (!local) {
    return signInPage(request, env, lang, t("The sign-in e-mail could not be sent. Try again later."));
  }
  return page(request, 200, lang, t("Your SkitchCraft library"), `<h1 class="sc-title">${escapeHtml(t("Check your e-mail"))}</h1>
<p>${escapeHtml(t("If {email} belongs to a SkitchCraft account, a sign-in link is on its way. It works once, for {minutes} minutes.", { email, minutes: L.signInMinutes }))}</p>
${!env.EMAIL && local && account ? `<p><a href="${escapeHtml(link)}">${escapeHtml(link)}</a></p>` : ""}`);
}

async function sendMail(env, t, lang, email, link, minutes) {
  const { html, text } = libraryMail({ t, lang, link, minutes });
  await env.EMAIL.send({
    from: { name: "SkitchCraft", email: env.MAIL_FROM ?? "account@skitchcraft.com" },
    to: email,
    subject: t("Your SkitchCraft library"),
    text,
    html,
  });
}

/** POST /library/action: a change made from the library page. */
async function handleAction(request, env, ctx, session, url) {
  if (!fromThisSite(request, url)) return new Response("Forbidden\n", { status: 403, headers: { "Content-Type": "text/plain; charset=utf-8", ...NO_STORE } });
  if (!session) return redirect("/library");
  const form = await readForm(request);
  if (!form) return new Response(null, { status: 413 });
  const { owner } = session;
  const action = form.get("do");
  if (action === "sign-out") {
    await env.SHARE_DB.prepare("UPDATE web_sessions SET revoked_at = ? WHERE id_hash = ?").bind(now(env), session.hash).run();
    return redirect("/library", { "Set-Cookie": setCookie("", 0) });
  }
  if (owner.state !== "active") return redirect("/library");
  const id = form.get("id") ?? "";
  if (action === "delete") {
    if (!isPublicId(id)) return redirect("/library");
    const row = await env.SHARE_DB.prepare("SELECT id, status, master_key, rendition_key, rendition_version, sidecar_key, document_key FROM publications WHERE public_id = ? AND owner_id = ?").bind(id, owner.id).first();
    if (row && (row.status === "active" || row.status === "expired")) {
      await endPublication(env, ctx, row, "deleted", "owner");
      await logEvent(env, "delete", { ownerId: owner.id, detail: "web" }).run();
    }
    // A moderator's removal keeps its status and reason (the audit trail), as in the app.
    return redirect("/library?done=deleted");
  }
  if (action === "rename") {
    if (!isPublicId(id)) return redirect("/library");
    const title = cleanTitle(form.get("title") ?? "", limits(env).maxTitle);
    // As PATCH /api/share/exports/<id>: the slug follows the title, the former address redirects to the new one.
    const row = await env.SHARE_DB.prepare("SELECT id, owner_id, slug, title FROM publications WHERE public_id = ? AND owner_id = ? AND status = 'active'").bind(id, owner.id).first();
    if (row) await setTitle(env, row, title);
    return redirect("/library?done=renamed");
  }
  if (action === "mails") {
    if (owner.kind !== "account") return redirect("/library");
    await setMailPreference(env, owner.id, "expiry", form.get("expiry") === "1");
    await setMailPreference(env, owner.id, "storage", form.get("storage") === "1");
    return redirect("/library?done=mails");
  }
  if (action === "checkout-month" || action === "checkout-year" || action === "portal") {
    if (owner.kind !== "account") return redirect("/library?done=pro");
    const answer = action === "portal"
      ? await handlePortal(env, owner, url.origin)
      : await handleCheckout(new Request(url, { method: "POST", body: JSON.stringify({ interval: action === "checkout-year" ? "year" : "month" }) }), env, owner, url.origin, countryOf(request));
    const target = answer.ok ? (await answer.json()).url : null;
    return typeof target === "string" && target.startsWith("https://") ? redirect(target) : redirect("/library?done=unavailable");
  }
  return redirect("/library");
}

/**
 * /library/api/pictures/<id>: what the share page's owner bar needs, read by its script so that the page itself stays
 * cacheable. Anyone else (no session, another owner, a picture that is gone) gets `{owner: false}`: the answer never
 * says whether a picture exists.
 */
async function handleOwnerApi(request, env, ctx, url, publicId) {
  const headers = { ...NO_STORE, Vary: "Cookie" };
  const notOwner = () => json({ owner: false }, 200, headers);
  const method = request.method;
  if (!["GET", "HEAD", "POST", "DELETE"].includes(method)) return json({ error: "method_not_allowed" }, 405, { ...headers, Allow: "GET, POST, DELETE" });
  if (method !== "GET" && method !== "HEAD" && !fromThisSite(request, url)) return json({ error: "forbidden" }, 403, headers);
  if (!isPublicId(publicId)) return notOwner();
  const session = await sessionOf(request, env);
  if (!session || session.owner.state !== "active") return notOwner();
  const { owner } = session;
  const db = env.SHARE_DB;
  const read = () => db.prepare(`SELECT p.id, p.owner_id, ${PUBLIC_FIELDS} FROM publications p JOIN owners o ON o.id = p.owner_id WHERE p.public_id = ? AND p.owner_id = ? AND p.status = 'active'`).bind(publicId, owner.id).first();
  const row = await read();
  if (!row) return notOwner();
  if (method === "DELETE") {
    const full = await db.prepare("SELECT id, status, master_key, rendition_key, rendition_version, sidecar_key, document_key FROM publications WHERE id = ?").bind(row.id).first();
    await endPublication(env, ctx, full, "deleted", "owner");
    await logEvent(env, "delete", { ownerId: owner.id, detail: "web" }).run();
    return json({ owner: true, deleted: true }, 200, headers);
  }
  if (method === "POST") {
    let body;
    try {
      const text = await request.text();
      body = text.length <= 4096 ? JSON.parse(text) : null;
    } catch {
      body = null;
    }
    if (!body || typeof body.title !== "string") return json({ error: "bad_request" }, 400, headers);
    // As PATCH /api/share/exports/<id>: the slug follows the title, the former address redirects to the new one.
    await setTitle(env, row, cleanTitle(body.title, limits(env).maxTitle));
  }
  const now = method === "POST" ? await read() : row;
  const d = describe(url.origin, now);
  return json({
    owner: true, id: d.id, title: d.title, url: d.url, raw_url: d.raw_url, page_views: d.page_views, raw_hits: d.raw_hits,
    expires_at: d.expires_at, editable: d.editable, open_url: openUrl(d.id), document_url: d.editable ? `/library/document/${d.id}` : null,
    library_url: "/library",
  }, 200, headers);
}

/**
 * /library/delete-account (issue #287, 5.3 K): GET says what is erased; POST step=confirm asks for the e-mail address;
 * POST step=delete with the right address deletes the account (src/account.js, deleteAccount) and ends this session.
 * Only an account can be deleted: a device that never signed in has nothing to delete here.
 */
async function handleDeleteAccountPage(request, env, ctx, session, lang, url) {
  const t = await translator(lang);
  const title = t("Delete account");
  if (!session || session.owner.kind !== "account") return redirect("/library");
  const account = await accountState(env, session.owner, null, lang);
  const ask = (body) => page(request, 200, lang, title, `<section class="sc-card">
<h1 class="sc-title">${escapeHtml(t("Delete your account?"))}</h1>
${body}
<p><a class="sc-button" href="/library">${escapeHtml(t("Cancel"))}</a></p>
</section>`);
  const erased = `<p>${escapeHtml(t("This erases, for good:"))}</p>
<ul>
<li>${escapeHtml(t("Your {n} pictures, their links and editable copies", { n: account.storage.count }))}</li>
<li>${escapeHtml(t("Your folders and tags"))}</li>
${account.subscription && account.subscription.status !== "canceled" ? `<li>${escapeHtml(t("Your subscription, which ends today"))}</li>` : ""}
</ul>
<p class="sc-note-left">${escapeHtml(t("Links stop working at once. Copies in our backups are erased within 30 days."))}</p>`;
  const form = (step, inner, label, cls = "") => `<form class="sc-form" method="post" action="/library/delete-account"><input type="hidden" name="step" value="${step}">${inner}<button class="sc-button ${cls}" type="submit">${escapeHtml(label)}</button></form>`;
  const typeForm = (note = "") => ask(`${note ? `<p class="sc-warn" role="alert">${escapeHtml(note)}</p>` : ""}${form("delete", `<label><span>${escapeHtml(t("Type your e-mail address to confirm"))}</span><input type="email" name="email" required maxlength="254" autocomplete="off"></label>`, t("Delete my account"), "sc-danger")}`);
  if (request.method === "GET" || request.method === "HEAD") return ask(`${erased}${form("confirm", "", t("Continue"))}`);
  if (request.method !== "POST") return new Response(null, { status: 405, headers: { Allow: "GET, POST" } });
  if (!fromThisSite(request, url)) return new Response("Forbidden\n", { status: 403, headers: { "Content-Type": "text/plain; charset=utf-8", ...NO_STORE } });
  const data = await readForm(request);
  if (!data) return new Response(null, { status: 413 });
  if (data.get("step") !== "delete") return typeForm();
  if (normalizeEmail(data.get("email")) !== account.email) return typeForm(t("The address does not match. Nothing was deleted."));
  try {
    await deleteAccount(env, ctx, session.owner.id);
  } catch (error) {
    console.error("account deletion failed", error?.name, String(error?.message).slice(0, 80));
    return typeForm(t("This did not work. Try again later."));
  }
  return page(request, 200, lang, title, `<section class="sc-card">
<p class="sc-check" aria-hidden="true">✓</p>
<h1 class="sc-title">${escapeHtml(t("Account deleted"))}</h1>
<p>${escapeHtml(t("Your account is deleted. Copies in our backups are erased within 30 days."))}</p>
</section>`, { "Set-Cookie": setCookie("", 0) });
}

export async function handleLibrary(request, env, ctx) {
  const url = new URL(request.url);
  const lang = pageLanguage(request);
  if (!env.SHARE_DB || !env.SHARE || !env.SHARE_SALT) return htmlResponse(503, shell(lang, "<title>SkitchCraft</title>", "<p>Please try again in a minute.</p>"), request, NO_STORE);
  const path = url.pathname.replace(/\/$/, "") || "/library";
  const get = request.method === "GET" || request.method === "HEAD";
  try {
    if (path === "/library") {
      if (!get) return new Response(null, { status: 405, headers: { Allow: "GET" } });
      const session = await sessionOf(request, env);
      return session ? await libraryPage(request, env, session, lang) : await signInPage(request, env, lang);
    }
    if (path === "/library/sign-in") {
      if (request.method !== "POST") return redirect("/library");
      if (!fromThisSite(request, url)) return new Response("Forbidden\n", { status: 403, headers: NO_STORE });
      return await handleSignIn(request, env, lang, url);
    }
    if (path === "/library/confirm") {
      const t = await translator(lang);
      const gone = () => page(request, 410, lang, t("Your SkitchCraft library"), `<h1 class="sc-title">${escapeHtml(t("This link no longer works"))}</h1>
<p>${escapeHtml(t("It was already used, or it is too old. Ask for a new one."))}</p><p><a class="sc-button" href="/library">${escapeHtml(t("Your SkitchCraft library"))}</a></p>`);
      if (request.method === "POST") {
        const form = await readForm(request, 512);
        const row = await takeLink(env, form?.get("t"), "mail");
        return row ? redirect("/library", { "Set-Cookie": await startSession(env, row.owner_id) }) : gone();
      }
      if (!get) return new Response(null, { status: 405, headers: { Allow: "GET, POST" } });
      const token = url.searchParams.get("t") ?? "";
      const row = await peekLink(env, token, "mail");
      if (!row) return gone();
      return page(request, 200, lang, t("Your SkitchCraft library"), `<h1 class="sc-title">${escapeHtml(t("Open your SkitchCraft library"))}</h1>
<p>${escapeHtml(t("Account:"))} <strong>${escapeHtml(row.email)}</strong></p>
<form method="post" action="/library/confirm"><input type="hidden" name="t" value="${escapeHtml(token)}"><button class="sc-button sc-get" type="submit">${escapeHtml(t("Sign in"))}</button></form>
<p class="sc-note">${escapeHtml(t("If you did not ask to sign in, close this page."))}</p>`);
    }
    if (path === "/library/open") {
      if (!get) return new Response(null, { status: 405, headers: { Allow: "GET" } });
      const row = await takeLink(env, url.searchParams.get("t"), "app");
      if (!row) {
        const t = await translator(lang);
        return page(request, 410, lang, t("Your SkitchCraft library"), `<h1 class="sc-title">${escapeHtml(t("This link no longer works"))}</h1>
<p>${escapeHtml(t("It was already used, or it is too old. Open the library again from the app."))}</p>`);
      }
      return redirect("/library", { "Set-Cookie": await startSession(env, row.owner_id) });
    }
    if (path === "/library/portal") {
      // The link of the billing mails: the customer portal once signed in (a GET only reads: Stripe makes a session).
      if (!get) return new Response(null, { status: 405, headers: { Allow: "GET" } });
      const session = await sessionOf(request, env);
      if (!session || session.owner.kind !== "account" || session.owner.state !== "active") return redirect("/library");
      const answer = await handlePortal(env, session.owner, url.origin);
      const target = answer.ok ? (await answer.json()).url : null;
      return typeof target === "string" && target.startsWith("https://") ? redirect(target) : redirect("/library?done=unavailable");
    }
    if (path === "/library/delete-account") return await handleDeleteAccountPage(request, env, ctx, await sessionOf(request, env), lang, url);
    if (path === "/library/action") {
      if (request.method !== "POST") return new Response(null, { status: 405, headers: { Allow: "POST" } });
      return await handleAction(request, env, ctx, await sessionOf(request, env), url);
    }
    const doc = /^\/library\/document\/([^/]+)$/.exec(path);
    if (doc) {
      if (!get) return new Response(null, { status: 405, headers: { Allow: "GET" } });
      const session = await sessionOf(request, env);
      if (!session || session.owner.state !== "active") return redirect("/library");
      return await documentResponse(env, session.owner.id, doc[1], request);
    }
    const own = /^\/library\/api\/pictures\/([^/]+)$/.exec(path);
    if (own) return await handleOwnerApi(request, env, ctx, url, own[1]);
    return env.ASSETS.fetch(request);
  } catch (error) {
    console.error("library failed", error?.name, String(error?.message).slice(0, 120)); // never a token or an address
    return htmlResponse(503, shell(lang, "<title>SkitchCraft</title>", "<p>Please try again in a minute.</p>"), request, NO_STORE);
  }
}
