// SkitchCraft Cloud: the web library (docs/decisions.md D22, issue #287 §3.6). Every shared picture, as a file
// explorer: a sidebar (All pictures, Expiring soon, the folder tree, the tags), three views (List, Details, Preview),
// a preview pane, selection, bulk actions and "Open in SkitchCraft". The page is written on the server and works
// without script (links and forms); its script (public/library.js) turns it into the explorer, reading the JSON of
// /library/api/*. A browser signs in two ways, with no password:
//   - from the app: POST /api/account/web-link (bearer device key) answers a one-time link (a few minutes) that the app
//     opens in the browser; /library/open?t=… signs that browser in to the device's owner (an account, or a device that
//     never signed in);
//   - by e-mail: the form on /library mails a one-time link (30 minutes) to the address of an account; its page asks
//     for a click (a POST, so that a mail scanner opening the link signs nobody in), like the app's sign-in (D21).
// The browser then holds a session cookie (`__Host-sc_library`: HttpOnly, Secure, SameSite=Lax, 30 days); only its
// hash is stored. Every change is a POST (or a JSON call) from a page of this site (the Origin is checked).
//   GET  /library                    the library (?q=&sort=&folder=&tag=&scope=expiring&cursor=), or the sign-in form
//   GET  /library/account            storage (pictures and editable copies apart, largest first), plan, devices, mails,
//                                    sign out, delete account (decision 18)
//   POST /library/sign-in            mails a link
//   GET  /library/confirm?t=…, POST  the mailed link's page, then signs in
//   GET  /library/open?t=…           the app's link: signs in
//   POST /library/action             delete, delete-copy, rename, move, sign-out, sign-out-device, checkout-month,
//                                    checkout-year, portal, mails (the optional mails: expiry and storage reminders, §3.9)
//   GET  /library/portal             the Stripe customer portal of the signed-in account (the mails' "Update your card")
//   GET  /library/delete-account     asks twice (what is erased, then the e-mail address), with no script; POST deletes
//   GET  /library/document/<id>      the editable document of a picture (a download)
//   GET  /library/api/pictures/<id>  the share page's owner bar (issue #287 §3.4): `{owner: false}`, or what the owner
//                                    sees (views, expiry, the app's link); POST `{title}` renames, DELETE deletes.
// The explorer's JSON (session cookie; changes only from a page of this site). It is deployed with the page that uses
// it, so it is not part of the app's contract (§3.6) and can change freely. Each route calls the service's own logic
// (src/share.js, src/share-folders.js): no rule is written twice.
//   GET    /library/api/pictures?limit=&cursor=&q=&sort=&folder=&tag=&scope=expiring  {pictures, next_cursor, total}
//   PATCH  /library/api/pictures/<id>             {title?, folder_id?, tags?} → the picture
//   POST   /library/api/pictures/batch            {ids, change} → {results}; at most limits.batch_max ids
//   DELETE /library/api/pictures/<id>/document    the editable copy only → 204
//   /library/api/folders[/<id>], /library/api/tags[/<name>]  as /api/share/folders and /api/share/tags
//   GET    /library/api/account                   plan and storage, for the header and the status line
import { json, normalizeEmail } from "./shared.js";
import { apiError } from "./api-errors.js";
import { bearerKey, ipHash, isPublicId, randomString, sha256Hex } from "./share-ids.js";
import { LIST_SORT_NAMES, PUBLIC_FIELDS, batchPictures, cleanTitle, deleteDocument, describe, documentResponse, endPublication, endPublications, keyRevoked, limits, logEvent, openUrl, ownedPage, ownerOfKey, patchPicture, revokedKey, setTitle } from "./share.js";
import { handleFolders, handleTags } from "./share-folders.js";
import { accountState, deleteAccount, translator, devicesOf, signOutDevice } from "./account.js";
import { countryOf, handleCheckout, handlePortal } from "./billing.js";
import { escapeHtml, htmlResponse, localPath, pageLanguage, shell, sizeText } from "./share-public.js";
import { RTL } from "../public/locales/index.js";
import { priceText } from "../public/plans.js";
import { SCRIPT_TEXTS } from "../public/library-texts.js";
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
  let owner = await db.prepare("SELECT id, kind, namespace, state, plan, quota_grace_until, merged_into, deleted_at FROM owners WHERE id = ?").bind(row.owner_id).first();
  // A device signed in to an account later: its pictures moved to the account.
  for (let i = 0; owner?.merged_into && i < 3; i++) {
    owner = await db.prepare("SELECT id, kind, namespace, state, plan, quota_grace_until, merged_into, deleted_at FROM owners WHERE id = ?").bind(owner.merged_into).first();
  }
  if (!owner || owner.deleted_at) return null;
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

// ---- formatting (every figure through Intl, in the page's language) ----

const dateText = (iso, lang) => (iso ? new Date(iso).toLocaleDateString(lang, { year: "numeric", month: "short", day: "numeric" }) : "");
const numText = (n, lang) => new Intl.NumberFormat(lang).format(n);
const pctText = (ratio, lang) => new Intl.NumberFormat(lang, { style: "percent", maximumFractionDigits: 0 }).format(ratio);
/** JSON inside a <script> element: no `<` can close it. */
const scriptJson = (value) => JSON.stringify(value).replace(/</g, "\\u003c").replace(/\u2028/g, "\\u2028").replace(/\u2029/g, "\\u2029");

// ---- pages ----

/** Pictures on a page of the library (and the explorer's first page). */
export const PAGE_SIZE = 100;
/** "Expiring soon": a Free picture that expires within this many days (decision 14). */
export const EXPIRING_DAYS = 30;
/** Storage share from which the library warns (as the storage mail, src/messages.js). */
const WARN = 0.8;

/** A page of the library: the cloud tokens, its styles and script, a header; never cached. */
function page(request, status, lang, t, title, body, { extra = {}, header = "", data = null } = {}) {
  const html = `<!doctype html>
<html lang="${lang}"${RTL.has(lang) ? ' dir="rtl"' : ""}>
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<meta name="color-scheme" content="light dark">
<title>${escapeHtml(title)} · SkitchCraft</title>
<link rel="icon" href="/img/icon.png">
<link rel="stylesheet" href="/cloud-tokens.css">
<link rel="stylesheet" href="/library.css">
</head>
<body class="lib-page">
<a class="lib-skip" href="#lib-main">${escapeHtml(t("Skip to content"))}</a>
<header class="wtop"><a class="wbrand" href="${localPath(lang, "/")}"><img src="/img/icon.png" alt="" width="30" height="30"><span class="bt">SkitchCraft</span></a>${header}</header>
${body}
${data ? `<script type="application/json" id="lib-data">${scriptJson(data)}</script>\n` : ""}<script type="module" src="/library.js"></script>
</body>
</html>
`;
  return htmlResponse(status, html, request, { ...NO_STORE, ...extra });
}

/** A centered card: the sign-in, the links' pages, the account deletion. */
const card = (inner) => `<main class="wrap lib-card-page" id="lib-main" tabindex="-1"><section class="cardw lib-card">${inner}</section></main>`;
const h1 = (text) => `<h1 class="lib-h1">${escapeHtml(text)}</h1>`;
const flash = (text, role = "status", tone = "") => (text ? `<p class="sc-banner${tone ? ` ${tone}` : ""}" role="${role}">${escapeHtml(text)}</p>` : "");

const redirect = (location, headers = {}) => new Response(null, { status: 303, headers: { Location: location, ...NO_STORE, ...headers } });

async function signInPage(request, env, lang, note = "") {
  const t = await translator(lang);
  return page(request, 200, lang, t, t("Your SkitchCraft library"), card(`${h1(t("Your SkitchCraft library"))}
${flash(note, "alert", "warning")}
<p>${escapeHtml(t("Every picture you shared, with its details and actions. Sign in with the e-mail address of your SkitchCraft account: we send you a link, no password."))}</p>
<form class="lib-form" method="post" action="/library/sign-in">
<label><span>${escapeHtml(t("E-mail address"))}</span><input class="sc-input" type="email" name="email" required maxlength="254" autocomplete="email"></label>
<button class="sc-btn primary large" type="submit">${escapeHtml(t("Send sign-in link"))}</button>
</form>
<p class="muted cap">${escapeHtml(t("No account yet? In the SkitchCraft app, open the Cloud library and sign in there with your e-mail address."))}</p>`));
}

/** What the library reads of the owner: the account, the limits, the folders and tags (as the app's API answers them). */
async function libraryContext(request, env, owner, lang, url) {
  const L = limits(env);
  const deps = { L, endPublications, ctx: null };
  const read = async (handler) => (await handler(new Request(url, { method: "GET" }), env, owner, null, deps)).json();
  const [account, folders, tags] = await Promise.all([
    accountState(env, owner, countryOf(request), lang),
    read(handleFolders),
    read(handleTags),
  ]);
  return { L, account, folders: folders.folders, tags: tags.tags };
}

/** The query of a library address, checked: what the page lists. */
function libraryQuery(url, folders, tags) {
  const p = url.searchParams;
  const sort = LIST_SORT_NAMES.includes(p.get("sort")) ? p.get("sort") : "newest";
  const q = (p.get("q") ?? "").slice(0, 200);
  const folder = folders.some((f) => f.id === p.get("folder")) ? p.get("folder") : null;
  const tag = folder ? null : tags.find((x) => x.name === p.get("tag"))?.name ?? null;
  const scope = folder ? "folder" : tag ? "tag" : p.get("scope") === "expiring" ? "expiring" : "all";
  return { sort, q, folder, tag, scope, cursor: p.get("cursor") ?? "" };
}

/** The listing's parameters for listPublications: a folder shows what is directly in it; "All pictures" is flat. */
function listParams(query, limit = PAGE_SIZE) {
  const params = new URLSearchParams({ limit: String(limit), sort: query.sort });
  if (query.q) params.set("q", query.q);
  if (query.folder) params.set("folder", query.folder);
  if (query.tag) params.set("tag", query.tag);
  if (query.cursor) params.set("cursor", query.cursor);
  return params;
}
const listOptions = (query) => (query.scope === "expiring" ? { expiringWithin: EXPIRING_DAYS * DAY } : {});

/** The library address of a query (with changes): for links and forms without script. */
function libraryHref(query, change = {}) {
  const q = { ...query, cursor: "", ...change };
  const p = new URLSearchParams();
  if (q.q) p.set("q", q.q);
  if (q.sort && q.sort !== "newest") p.set("sort", q.sort);
  if (q.folder) p.set("folder", q.folder);
  else if (q.tag) p.set("tag", q.tag);
  else if (q.scope === "expiring") p.set("scope", "expiring");
  if (q.cursor) p.set("cursor", q.cursor);
  const s = p.toString();
  return s ? `/library?${s}` : "/library";
}

/** The plan and storage the explorer shows (header chip, status line, banners). */
function accountFacts(account) {
  const s = account.storage;
  return {
    signed_in: account.signed_in, email: account.email, plan: account.plan, plan_label: account.plan_label,
    paid: account.plan_rank > 0, purchases: account.purchases, retention_days: account.retention_days,
    storage: { used: s.used, limit: s.limit, count: s.count, over: s.over },
  };
}

const DONE = {
  deleted: "Deleted: the link no longer works.", renamed: "Title saved.", moved: "Moved.", copy: "Editable copy deleted.",
  unavailable: "This did not work. Try again later.", pro: "Pro needs an account: sign in from the app with your e-mail address first.",
  mails: "E-mail preferences saved.", device: "The device is signed out.",
};

/** The header's right side: the plan chip and the account link (decision 12: a Free user's chip reads "Get Pro"). */
function headerEnd(t, lang, account, here = "library") {
  const s = account.storage;
  const ratio = s.used / Math.max(1, s.limit);
  const meter = t("{used} of {limit} used", { used: sizeText(s.used, lang), limit: sizeText(s.limit, lang) });
  const chips = [];
  if (account.plan_rank === 0 && ratio >= 1) chips.push(`<a class="sc-chip danger" href="/library/account" title="${escapeHtml(meter)}">${icon("alert", 12)}<span>${escapeHtml(t("Storage full"))}</span></a>`);
  else if (account.plan_rank === 0 && ratio >= WARN) chips.push(`<a class="sc-chip warning" href="/library/account" title="${escapeHtml(meter)}">${icon("alert", 12)}<span>${escapeHtml(t("Storage almost full"))}</span><span aria-hidden="true">·</span><span>${escapeHtml(pctText(ratio, lang))}</span></a>`);
  chips.push(account.plan_rank > 0
    ? `<span class="sc-chip success">${icon("pro", 12)}<span>${escapeHtml(account.plan_label)}</span></span>`
    : account.purchases ? `<a class="sc-chip accent" href="/library/account#plan">${icon("pro", 12)}<span>${escapeHtml(t("Get Pro"))}</span></a>` : "");
  const who = account.signed_in ? t("Signed in as {email}", { email: account.email ?? "" }) : t("Pictures shared from one device (not signed in)");
  const link = here === "library"
    ? `<a class="sc-btn quiet lib-acct" href="/library/account" title="${escapeHtml(who)}">${icon("cloud")}<span>${escapeHtml(t("Storage and account"))}</span><span class="vh">${escapeHtml(who)}</span></a>`
    : `<a class="sc-btn quiet lib-acct" href="/library">${icon("folder")}<span>${escapeHtml(t("Library"))}</span></a>`;
  return `<div id="lw-chips" class="lib-end">${chips.join("")}${link}</div>`;
}

/** The library: the explorer's first page, written in full so that it works without script. */
async function libraryPage(request, env, session, lang) {
  const t = await translator(lang);
  const url = new URL(request.url);
  const { owner } = session;
  if (owner.state !== "active") {
    return page(request, 403, lang, t, t("Your SkitchCraft library"), card(`${h1(t("Your SkitchCraft library"))}<p>${escapeHtml(t("Sharing is not available for this account."))}</p>`));
  }
  const { L, account, folders, tags } = await libraryContext(request, env, owner, lang, url);
  const query = libraryQuery(url, folders, tags);
  let list = await ownedPage(env, owner, listParams(query), url.origin, listOptions(query));
  if (!list) list = await ownedPage(env, owner, listParams({ ...query, cursor: "" }), url.origin, listOptions(query)); // an old cursor
  const facts = accountFacts(account);
  const done = DONE[url.searchParams.get("done")] ? t(DONE[url.searchParams.get("done")]) : "";
  const data = {
    lang, strings: Object.fromEntries(SCRIPT_TEXTS.map((s) => [s, t(s)])),
    account: facts,
    limits: { batch_max: L.batchMax, page_max: L.listMax, folders_max: L.foldersMax, folder_depth: L.folderDepth, folder_name_length: L.folderNameLength, tags_per_picture: L.tagsPerPicture, tag_name_length: L.tagNameLength, title_length: L.maxTitle },
    expiring_days: EXPIRING_DAYS, page_size: PAGE_SIZE,
    query: { ...query, cursor: "" }, first: query.cursor ? null : { pictures: list.items, next_cursor: list.next_cursor, total: list.total },
    folders, tags,
    links: { get_app: `${localPath(lang, "/")}#download`, pricing: localPath(lang, "/pricing"), cloud: localPath(lang, "/cloud") },
    flash: done,
  };
  const body = `<div class="lib-static" id="lib-static">
${staticTools(t, query)}
<div class="lib-cols">
${staticSide(t, lang, query, folders, tags, account)}
<main class="lib-main" id="lib-main" tabindex="-1">
${flash(done)}
${staticBanners(t, lang, account, query)}
${staticPath(t, query, folders, tags)}
${staticList(t, lang, query, list, folders, account)}
</main>
</div>
</div>
<div class="libwin" id="libwin" hidden></div>`;
  return page(request, 200, lang, t, t("Your SkitchCraft library"), body, { header: `<h1 class="lw-titletext" id="lw-title">${escapeHtml(t("Library"))}</h1>${headerEnd(t, lang, account)}`, data });
}

/** Search and sort without script: a GET form that keeps the folder, tag or scope. */
function staticTools(t, query) {
  const option = (v, label) => `<option value="${v}"${v === query.sort ? " selected" : ""}>${escapeHtml(label)}</option>`;
  const keep = query.folder ? `<input type="hidden" name="folder" value="${escapeHtml(query.folder)}">` : query.tag ? `<input type="hidden" name="tag" value="${escapeHtml(query.tag)}">` : query.scope === "expiring" ? `<input type="hidden" name="scope" value="expiring">` : "";
  return `<form class="lw-tools lib-tools" method="get" action="/library" role="search">${keep}
<label class="lw-search">${icon("search", 14)}<input type="search" name="q" value="${escapeHtml(query.q)}" placeholder="${escapeHtml(t("Search titles and tags"))}" aria-label="${escapeHtml(t("Search"))}"></label>
<label class="lib-sort"><span>${escapeHtml(t("Sort by"))}</span><select class="sc-input" name="sort">${option("newest", t("Newest first"))}${option("oldest", t("Oldest first"))}${option("title", t("By title"))}${option("views", t("Most viewed"))}${option("size", t("Largest"))}${option("expiry", t("Expires soonest"))}</select></label>
<button class="sc-btn secondary" type="submit">${escapeHtml(t("Apply"))}</button>
</form>`;
}

/** The sidebar without script: links (All pictures, Expiring soon, the folder tree, the tags, Storage and account). */
function staticSide(t, lang, query, folders, tags, account) {
  const row = (href, label, ic, current, count = null, extra = "") => `<li><a class="srow${current ? " cur" : ""}" href="${escapeHtml(href)}"${current ? ' aria-current="page"' : ""}>${ic}<span class="sname">${escapeHtml(label)}</span>${count ? `<span class="scount">${escapeHtml(numText(count, lang))}</span>` : ""}${extra}</a></li>`;
  const smart = [row(libraryHref(query, { folder: null, tag: null, scope: "all" }), t("All pictures"), icon("image"), query.scope === "all")];
  if (account.plan_rank === 0) smart.push(row(libraryHref(query, { folder: null, tag: null, scope: "expiring" }), t("Expiring soon"), icon("clock"), query.scope === "expiring"));
  const tree = (parent) => {
    const kids = folders.filter((f) => (f.parent_id ?? null) === parent);
    if (!kids.length) return "";
    return `<ul>${kids.map((f) => `${row(libraryHref(query, { folder: f.id, tag: null }), f.name, icon("folder"), query.folder === f.id, f.count).replace(/<\/li>$/, "")}${tree(f.id)}</li>`).join("")}</ul>`;
  };
  return `<nav class="lw-side lib-side" aria-label="${escapeHtml(t("Library"))}">
<ul class="smart">${smart.join("")}</ul>
<h2 class="shead">${escapeHtml(t("Folders"))}</h2>
${folders.length ? `<div class="tree">${tree(null)}</div>` : `<p class="sempty">${escapeHtml(t("No folders yet"))}</p>`}
<h2 class="shead">${escapeHtml(t("Tags"))}</h2>
${tags.length ? `<ul class="tags">${tags.map((x) => row(libraryHref(query, { tag: x.name, folder: null }), x.name, dot(x.color), query.tag === x.name, x.count)).join("")}</ul>` : `<p class="sempty">${escapeHtml(t("No tags yet"))}</p>`}
<ul class="sacct">${row("/library/account", t("Storage and account"), icon("cloud"), false)}</ul>
</nav>`;
}

/** A tag's color as an SVG attribute (the page's policy allows no style attribute). */
const dot = (color) => `<svg class="gdot" width="10" height="10" viewBox="0 0 10 10" aria-hidden="true" focusable="false"><circle cx="5" cy="5" r="4.5" fill="${/^#[0-9a-f]{6}$/i.test(color) ? color : "#868e96"}"/></svg>`;

function staticPath(t, query, folders, tags) {
  let parts;
  if (query.folder) {
    const chain = [];
    for (let f = folders.find((x) => x.id === query.folder); f && chain.length < 20; f = folders.find((x) => x.id === f.parent_id)) chain.unshift(f);
    parts = [{ label: t("All pictures"), href: libraryHref(query, { folder: null }) }, ...chain.map((f) => ({ label: f.name, href: libraryHref(query, { folder: f.id }) }))];
  } else {
    parts = [{ label: query.tag ?? (query.scope === "expiring" ? t("Expiring soon") : t("All pictures")) }];
  }
  return `<nav class="lib-path" aria-label="${escapeHtml(t("Path"))}"><ol>${parts.map((p, i) => i === parts.length - 1
    ? `<li><span class="pcur" aria-current="page">${escapeHtml(p.label)}</span></li>`
    : `<li><a class="pbtn" href="${escapeHtml(p.href)}">${escapeHtml(p.label)}</a><span class="psep" aria-hidden="true">${icon("chevs", 12)}</span></li>`).join("")}</ol></nav>`;
}

/** Storage full or almost, and the expiry note of "Expiring soon" (Free only). */
function staticBanners(t, lang, account, query) {
  const s = account.storage;
  const out = [];
  const used = t("{used} of {limit} used.", { used: sizeText(s.used, lang), limit: sizeText(s.limit, lang) });
  if (account.plan_rank === 0 && s.used >= s.limit) {
    out.push(`<div class="sc-banner danger" role="alert">${icon("erroc")}<div class="grow"><p><b>${escapeHtml(t("Your storage is full"))}</b></p><p>${escapeHtml(used)} ${escapeHtml(t("New links are refused until you free up space or move to Pro."))}</p></div><span class="bacts"><a class="sc-btn secondary small" href="/library?sort=size">${escapeHtml(t("Free up space"))}</a><a class="sc-btn secondary small" href="/library/account#plan">${escapeHtml(t("See plans"))}</a></span></div>`);
  } else if (account.plan_rank === 0 && s.used >= WARN * s.limit) {
    out.push(`<div class="sc-banner warning">${icon("alert")}<div class="grow"><p><b>${escapeHtml(t("Your storage is almost full"))}</b></p><p>${escapeHtml(used)}</p></div><span class="bacts"><a class="sc-btn secondary small" href="/library?sort=size">${escapeHtml(t("Free up space"))}</a></span></div>`);
  }
  if (query.scope === "expiring" && account.retention_days) {
    out.push(`<div class="sc-banner warning">${icon("clock")}<div class="grow"><p>${escapeHtml(t("A picture not viewed for {days} days is deleted.", { days: numText(account.retention_days, lang) }))}</p><p>${escapeHtml(t("Pro keeps links for as long as you subscribe."))}</p></div><span class="bacts"><a class="sc-btn quiet small" href="/library/account#plan">${escapeHtml(t("See plans"))}</a></span></div>`);
  }
  return out.join("\n");
}

function staticList(t, lang, query, list, folders, account) {
  const subfolders = query.folder && !query.q ? folders.filter((f) => f.parent_id === query.folder) : [];
  if (!list.total && !subfolders.length) {
    const filtered = query.q || query.scope !== "all";
    if (!filtered && !list.items.length) {
      return `<div class="empty first">${icon("cloud", 48, "eic")}<h2>${escapeHtml(t("Share your first picture"))}</h2><p>${escapeHtml(t("Choose Share link in the editor. Your links show up here, on every device you sign in to."))}</p>
<ul class="facts"><li>${icon("globe")}<span>${escapeHtml(t("Anyone with the link can see this picture."))}</span></li><li>${icon("redact")}<span>${escapeHtml(t("Hidden parts are burned in. Nobody can recover them."))}</span></li><li>${icon("trash")}<span>${escapeHtml(t("You can delete the link at any time."))}</span></li></ul></div>`;
    }
    return `<div class="empty">${icon("search", 40, "eic")}<h2>${escapeHtml(query.q ? t("Nothing matches") : t("Nothing here yet"))}</h2>${query.q ? `<p>${escapeHtml(t("No title or tag contains “{q}”.", { q: query.q }))}</p>` : ""}<p><a class="sc-btn secondary" href="/library">${escapeHtml(t("Clear filters"))}</a></p></div>`;
  }
  const folderItems = subfolders.map((f) => `<li class="lib-item lib-folder"><a class="lib-thumb fold" href="${escapeHtml(libraryHref(query, { folder: f.id, q: "" }))}" tabindex="-1" aria-hidden="true">${icon("folder", 32)}</a><div class="lib-body"><h2 class="lib-title"><a href="${escapeHtml(libraryHref(query, { folder: f.id, q: "" }))}">${escapeHtml(f.name)}</a></h2><p class="muted cap">${escapeHtml(t("Pictures: {n}", { n: numText(f.count, lang) }))}</p></div></li>`);
  const more = list.next_cursor ? `<p class="lib-more"><a class="sc-btn secondary" href="${escapeHtml(libraryHref(query, { cursor: list.next_cursor }))}">${escapeHtml(t("More pictures"))}</a></p>` : "";
  return `<p class="muted cap lib-count">${escapeHtml(t("Pictures: {n}", { n: numText(list.total, lang) }))}</p>
<ul class="lib-list">
${folderItems.join("\n")}
${list.items.map((x) => itemHtml(x, t, lang, folders, account)).join("\n")}
</ul>
${more}`;
}

function folderOptions(folders, current) {
  const out = [];
  const walk = (parent, depth) => {
    for (const f of folders.filter((x) => (x.parent_id ?? null) === parent)) {
      out.push(`<option value="${escapeHtml(f.id)}"${f.id === current ? " selected" : ""}>${"\u2003".repeat(depth)}${escapeHtml(f.name)}</option>`);
      walk(f.id, depth + 1);
    }
  };
  walk(null, 0);
  return out.join("");
}

function actionForm(action, id, label, extraClass = "", attrs = "", back = "") {
  return `<form method="post" action="/library/action"><input type="hidden" name="do" value="${action}">${id ? `<input type="hidden" name="id" value="${escapeHtml(id)}">` : ""}${back ? `<input type="hidden" name="back" value="${escapeHtml(back)}">` : ""}<button class="sc-btn ${extraClass}" type="submit"${attrs}>${escapeHtml(label)}</button></form>`;
}

/** One picture without script: its facts, "Open in SkitchCraft" (with the way out when nothing opens) and its forms. */
function itemHtml(x, t, lang, folders, account) {
  const live = x.status === "active";
  const status = { active: "", expired: t("Expired"), removed: t("Removed"), deleted: t("Deleted") }[x.status] ?? x.status;
  const soon = live && x.expires_at && Date.parse(x.expires_at) - Date.now() <= EXPIRING_DAYS * DAY;
  const folder = folders.find((f) => f.id === x.folder_id);
  const facts = [
    [t("Views"), `${t("Page views: {n}", { n: numText(x.page_views, lang) })} · ${t("File views: {n}", { n: numText(x.raw_hits, lang) })}`],
    [t("Shared on"), dateText(x.created_at, lang)],
    [t("Last viewed"), x.last_viewed_at ? dateText(x.last_viewed_at, lang) : t("Not viewed yet")],
    [t("Expiry"), x.expires_at ? dateText(x.expires_at, lang) : t("No expiry")],
    [t("Size"), `${sizeText(x.bytes, lang)} · ${numText(x.width, lang)} × ${numText(x.height, lang)} · ${String(x.format).toUpperCase()}`],
    [t("The SkitchCraft strip"), x.watermarked ? t("Under the picture") : t("No strip")],
    [t("Editable copy"), x.editable ? `${t("Kept, private to you")} · ${sizeText(x.document_bytes, lang)}` : t("Not kept")],
    [t("Folder"), folder ? folder.name : t("No folder")],
    ...(x.tags.length ? [[t("Tags"), x.tags.join(", ")]] : []),
  ];
  const title = x.title || t("Untitled");
  const download = x.editable ? `/library/document/${x.id}` : x.raw_url;
  return `<li class="lib-item${live ? "" : " sc-ended"}" id="p-${escapeHtml(x.id)}">
${live ? `<a class="lib-thumb" href="${escapeHtml(x.url)}" tabindex="-1" aria-hidden="true"><img src="${escapeHtml(x.thumb_url)}" alt="" loading="lazy" width="${x.width}" height="${x.height}"></a>` : `<span class="lib-thumb"></span>`}
<div class="lib-body">
<h2 class="lib-title">${escapeHtml(title)}${status ? ` <span class="sc-chip">${escapeHtml(status)}</span>` : ""}${x.editable ? ` <span class="sc-chip">${icon("pencil", 12)}<span>${escapeHtml(t("Editable copy"))}</span></span>` : ""}${soon ? ` <span class="sc-chip warning">${icon("clock", 12)}<span>${escapeHtml(t("Expires {date}", { date: dateText(x.expires_at, lang) }))}</span></span>` : ""}</h2>
${live ? `<p class="lib-link"><a href="${escapeHtml(x.url)}">${escapeHtml(x.url)}</a></p>` : ""}
<dl class="facts-dl">${facts.map(([k, v]) => `<dt>${escapeHtml(k)}</dt><dd>${escapeHtml(v)}</dd>`).join("")}<dt>${escapeHtml(t("Permanent link"))}</dt><dd><a href="${escapeHtml(x.permanent_url)}">${escapeHtml(x.permanent_url)}</a></dd></dl>
${live ? `<div class="btnrow">
<a class="sc-btn primary" href="${escapeHtml(x.open_url)}">${icon("open", 14)}<span>${escapeHtml(t("Open in SkitchCraft"))}</span></a>
<a class="sc-btn secondary" href="${escapeHtml(x.url)}" target="_blank" rel="noopener">${escapeHtml(t("Open the page"))}</a>
<a class="sc-btn secondary" href="${escapeHtml(download)}"${x.editable ? "" : " download"}>${escapeHtml(x.editable ? t("Download the editable file") : t("Download the picture"))}</a>
${actionForm("delete", x.id, t("Delete"), "danger", ` data-confirm="${escapeHtml(t("Delete “{title}”? The link stops working within minutes. This cannot be undone.", { title }))}"`)}
</div>
<p class="muted cap">${escapeHtml(t("SkitchCraft did not open?"))} <a href="${escapeHtml(localPath(lang, "/"))}#download">${escapeHtml(t("Get SkitchCraft"))}</a></p>
<details class="lib-more-actions"><summary>${escapeHtml(t("Rename or move"))}</summary>
<form class="lib-form" method="post" action="/library/action"><input type="hidden" name="do" value="rename"><input type="hidden" name="id" value="${escapeHtml(x.id)}">
<label><span>${escapeHtml(t("Title"))}</span><input class="sc-input" name="title" value="${escapeHtml(x.title)}" maxlength="120"></label>
<button class="sc-btn secondary" type="submit">${escapeHtml(t("Save"))}</button></form>
<form class="lib-form" method="post" action="/library/action"><input type="hidden" name="do" value="move"><input type="hidden" name="id" value="${escapeHtml(x.id)}">
<label><span>${escapeHtml(t("Folder"))}</span><select class="sc-input" name="folder"><option value="">${escapeHtml(t("No folder"))}</option>${folderOptions(folders, x.folder_id)}</select></label>
<button class="sc-btn secondary" type="submit">${escapeHtml(t("Move"))}</button></form>
</details>` : `<div class="btnrow">${actionForm("delete", x.id, t("Delete"), "danger")}</div>`}
</div>
</li>`;
}

// ---- storage and account (/library/account, decision 18) ----

/** The owner's largest files: each picture (with its versions in other languages) and each editable copy apart, so that a copy alone can be deleted. */
async function largestFiles(env, ownerId, n = 10) {
  const { results } = await env.SHARE_DB.prepare(
    `SELECT public_id, title, kind, size, rendition_width, rendition_height FROM (
       SELECT public_id, title, 'picture' AS kind, bytes + (SELECT COALESCE(SUM(v.bytes), 0) FROM publications v WHERE v.base_id = p.id AND v.status = 'active') AS size,
         rendition_width, rendition_height, created_at FROM publications p WHERE owner_id = ?1 AND status = 'active' AND base_id IS NULL
       UNION ALL
       SELECT public_id, title, 'copy' AS kind, document_bytes AS size, rendition_width, rendition_height, created_at FROM publications WHERE owner_id = ?1 AND status = 'active' AND document_bytes > 0
     ) ORDER BY size DESC, created_at DESC LIMIT ?2`,
  ).bind(ownerId, n).all();
  return results;
}

async function storageParts(env, ownerId) {
  const row = await env.SHARE_DB.prepare("SELECT COALESCE(SUM(bytes), 0) AS pictures, COALESCE(SUM(document_bytes), 0) AS copies FROM publications WHERE owner_id = ? AND status = 'active'").bind(ownerId).first();
  return { pictures: Number(row?.pictures ?? 0), copies: Number(row?.copies ?? 0) };
}

async function accountPage(request, env, session, lang) {
  const t = await translator(lang);
  const url = new URL(request.url);
  const { owner } = session;
  if (owner.state !== "active") return redirect("/library");
  const [account, parts, big, devices, mails] = await Promise.all([
    accountState(env, owner, countryOf(request), lang),
    storageParts(env, owner.id),
    largestFiles(env, owner.id),
    devicesOf(env, owner.id),
    owner.kind === "account" ? mailPreferences(env, owner.id) : null,
  ]);
  const s = account.storage;
  const lim = Math.max(1, s.limit, s.used);
  const meterText = t("{used} of {limit} used", { used: sizeText(s.used, lang), limit: sizeText(s.limit, lang) });
  const free = Math.max(0, s.limit - s.used);
  const pct = (v) => `${((v / lim) * 100).toFixed(2)}%`;
  const done = DONE[url.searchParams.get("done")] ? t(DONE[url.searchParams.get("done")]) : "";
  const back = "/library/account";

  const storage = `<section class="cardw" aria-labelledby="sg-t" id="storage">
<h2 id="sg-t">${escapeHtml(t("Storage"))}</h2>
<p class="st-top"><b>${escapeHtml(meterText)}</b><span class="muted">${escapeHtml(t("{free} free", { free: sizeText(free, lang) }))}</span></p>
<svg class="stbar" role="meter" aria-valuemin="0" aria-valuemax="${s.limit}" aria-valuenow="${s.used}" aria-valuetext="${escapeHtml(meterText)}" aria-label="${escapeHtml(t("Storage"))}" viewBox="0 0 100 4" preserveAspectRatio="none" focusable="false"><rect class="st-bg" width="100" height="4"/><rect class="st-a" width="${pct(parts.pictures).replace("%", "")}" height="4"/><rect class="st-b" x="${pct(parts.pictures).replace("%", "")}" width="${pct(parts.copies).replace("%", "")}" height="4"/></svg>
<ul class="legend"><li><span class="sw a"></span>${escapeHtml(t("Pictures"))} <b>${escapeHtml(sizeText(parts.pictures, lang))}</b></li><li><span class="sw b"></span>${escapeHtml(t("Editable copies"))} <b>${escapeHtml(sizeText(parts.copies, lang))}</b></li><li><span class="sw c"></span>${escapeHtml(t("Free space"))} <b>${escapeHtml(sizeText(free, lang))}</b></li></ul>
${s.over ? `<p class="sc-banner warning" role="alert">${escapeHtml(t("You use more than the Free storage. Delete pictures or move to Pro to share new ones. Nothing is deleted."))}</p>` : ""}
<h3>${escapeHtml(t("Largest first"))}</h3>
${big.length ? `<ul class="biglist">${big.map((b) => {
    const title = b.title || t("Untitled");
    const copy = b.kind === "copy";
    const confirm = copy ? t("Delete the editable copy of “{title}”? The picture and its link stay.", { title }) : t("Delete “{title}”? The link stops working within minutes. This cannot be undone.", { title });
    return `<li><span class="tt"><b>${escapeHtml(title)}</b><span>${escapeHtml(copy ? t("Editable copy") : t("Picture and its link"))}</span></span><span class="sz">${escapeHtml(sizeText(b.size, lang))}</span>${actionForm(copy ? "delete-copy" : "delete", b.public_id, copy ? t("Delete the copy") : t("Delete"), "quiet danger small", ` data-confirm="${escapeHtml(confirm)}" aria-label="${escapeHtml(`${copy ? t("Delete the copy") : t("Delete")}: ${title}`)}"`, back)}</li>`;
  }).join("")}</ul>` : `<p class="muted">${escapeHtml(t("Nothing shared yet."))}</p>`}
<p><a href="/library?sort=size">${escapeHtml(t("See all, largest first, in the library"))}</a></p>
</section>`;

  const prices = account.prices ?? {};
  let planBody;
  if (account.plan_rank > 0) {
    const end = account.subscription?.period_end ? dateText(account.subscription.period_end, lang) : "";
    planBody = `${end ? `<p class="price-line">${escapeHtml(account.subscription.cancel_at_period_end ? t("{plan} ends on {date}.", { plan: account.plan_label, date: end }) : t("You are on {plan}. It renews on {date}.", { plan: account.plan_label, date: end }))}</p>` : ""}
<div class="btnrow">${account.purchases && account.subscription ? actionForm("portal", "", t("Manage subscription"), "secondary") : ""}<a class="sc-btn quiet" href="${escapeHtml(localPath(lang, "/pricing"))}">${escapeHtml(t("See plans"))}</a></div>`;
  } else {
    const benefits = [t("{storage} of storage", { storage: sizeText(s.free_limit, lang) }), ...(account.watermark ? [t("The SkitchCraft strip under each picture")] : []), ...(account.retention_days ? [t("A picture not viewed for {days} days is deleted.", { days: numText(account.retention_days, lang) })] : [])];
    const buy = account.purchases && account.signed_in
      ? `<div class="btnrow">${actionForm("checkout-year", "", t("Pro yearly · {price}", { price: priceText(prices.year ?? "", lang) }), "primary")}${actionForm("checkout-month", "", t("Pro monthly · {price}", { price: priceText(prices.month ?? "", lang) }), "secondary")}</div>`
      : account.purchases ? `<p class="muted cap">${escapeHtml(t("Pro needs an account: sign in from the app with your e-mail address first."))}</p>` : "";
    planBody = `<ul class="benefits">${benefits.map((b) => `<li>${icon("check")}<span>${escapeHtml(b)}</span></li>`).join("")}</ul>
${buy}
<p class="see-plans"><a href="${escapeHtml(localPath(lang, "/pricing"))}">${escapeHtml(t("See plans"))}</a></p>`;
  }
  const plan = `<section class="cardw" aria-labelledby="pl-t" id="plan">
<h2 id="pl-t"><span>${escapeHtml(t("Plan"))}</span><span class="sc-chip${account.plan_rank > 0 ? " success" : ""}">${escapeHtml(account.plan_label)}</span></h2>
${planBody}
</section>`;

  const devicesCard = `<section class="cardw" aria-labelledby="dv-t">
<h2 id="dv-t">${escapeHtml(t("Devices"))}</h2>
${devices.length ? `<ul class="devs">${devices.map((d) => `<li>${icon("laptop", 20)}<div><b>${escapeHtml(d.label || t("Device"))}</b><span>${escapeHtml(t("Last seen {date}", { date: dateText(new Date(d.last_used_at).toISOString(), lang) }))}</span></div>${owner.kind === "account" ? actionForm("sign-out-device", d.id, t("Sign out"), "quiet small", ` aria-label="${escapeHtml(`${t("Sign out")}: ${d.label || t("Device")}`)}" data-confirm="${escapeHtml(t("Sign out this device? SkitchCraft on it asks to sign in again. Its pictures stay."))}"`, back) : ""}</li>`).join("")}</ul>` : `<p class="muted">${escapeHtml(t("No device is signed in."))}</p>`}
</section>`;

  const who = account.signed_in ? account.email ?? "" : t("Pictures shared from one device (not signed in)");
  const accountCard = `<section class="cardw" aria-labelledby="ac-t">
<h2 id="ac-t">${escapeHtml(t("Account"))}</h2>
<p class="ltr">${escapeHtml(who)}</p>
<div class="btnrow">${actionForm("sign-out", "", t("Sign out of this browser"), "secondary")}${account.signed_in ? `<a class="sc-btn quiet danger" href="/library/delete-account">${escapeHtml(t("Delete account"))}</a>` : ""}</div>
</section>`;

  const body = `<main class="wrap acct" id="lib-main" tabindex="-1">
<p class="crumbs"><a href="/library">${escapeHtml(t("Library"))}</a> <span aria-hidden="true">›</span></p>
<h1 class="lib-h1">${escapeHtml(t("Storage and account"))}</h1>
${flash(done)}
<div class="acct-grid">
<div class="col">${storage}</div>
<div class="col">${plan}${devicesCard}${mails ? mailsForm(t, mails, lang) : ""}${accountCard}</div>
</div>
</main>`;
  return page(request, 200, lang, t, t("Storage and account"), body, { header: headerEnd(t, lang, account, "account") });
}

/** The optional mails of the account (decision 21); the others cannot be turned off. */
function mailsForm(t, prefs, lang) {
  const num = (n) => new Intl.NumberFormat(lang).format(n);
  const box = (name, on, label) => `<label class="sc-check-row"><input type="checkbox" name="${name}" value="1"${on ? " checked" : ""}> <span>${escapeHtml(label)}</span></label>`;
  return `<form class="cardw lib-form" method="post" action="/library/action" aria-labelledby="sc-mails">
<input type="hidden" name="do" value="mails">
<h2 id="sc-mails">${escapeHtml(t("E-mail preferences"))}</h2>
${box("expiry", prefs.expiry, t("Expiry reminders: {days} days and {days2} days before a picture expires", { days: num(EXPIRY_NOTICE[0]), days2: num(EXPIRY_NOTICE[1]) }))}
${box("storage", prefs.storage, t("Storage reminders: when your storage is almost full, and when it is full"))}
<p class="muted cap">${escapeHtml(t("Mails about your account, sign-in and billing are always sent."))}</p>
<button class="sc-btn secondary" type="submit">${escapeHtml(t("Save"))}</button>
</form>`;
}

// ---- icons (drawn for the cloud surfaces, 16 px, currentColor; docs/mockups/cloud/mockup.js) ----

const ICONS = {
  globe: '<circle cx="8" cy="8" r="6"/><path d="M2 8h12M8 2c1.8 1.8 2.5 3.8 2.5 6S9.8 12.2 8 14M8 2C6.2 3.8 5.5 5.8 5.5 8s.7 4.2 2.5 6"/>',
  redact: '<rect x="2" y="4" width="12" height="8" rx="1.5"/><path d="M5 4v8M8 4v8M11 4v8M2 8h12"/>',
  trash: '<path d="M3 4.5h10M6.5 4.5V3h3v1.5M4.5 4.5l.6 8.5h5.8l.6-8.5"/>',
  check: '<path d="M3.5 8.5l3 3 6-7"/>',
  open: '<path d="M9 2.5h4.5V7M13.5 2.5L7.5 8.5"/><path d="M12 9.5v3a1 1 0 0 1-1 1H3.5a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1h3"/>',
  image: '<rect x="2" y="3" width="12" height="10" rx="1.5"/><circle cx="6" cy="6.5" r="1.2"/><path d="M2.5 12l3.5-3.5 2.5 2.5 2-2 3 3"/>',
  folder: '<path d="M2 4.5a1 1 0 0 1 1-1h3l1.5 1.5H13a1 1 0 0 1 1 1V12a1 1 0 0 1-1 1H3a1 1 0 0 1-1-1z"/>',
  alert: '<path d="M8 2l6.5 11.5h-13z"/><path d="M8 6.5v3M8 11.5v.5"/>',
  erroc: '<circle cx="8" cy="8" r="6.2"/><path d="M8 4.8v4M8 10.8v.4"/>',
  clock: '<circle cx="8" cy="8" r="6.2"/><path d="M8 4.5V8l2.5 1.5"/>',
  laptop: '<rect x="3" y="3.5" width="10" height="7" rx="1"/><path d="M1.5 12.5h13"/>',
  chevs: '<path d="M6 4l4 4-4 4"/>',
  cloud: '<path d="M4.5 12.5a3 3 0 0 1-.3-6 4 4 0 0 1 7.6-.8 3.4 3.4 0 0 1 .2 6.8z"/>',
  pro: '<path d="M2.5 11.5L3.5 5l3 3L8 3.5 9.5 8l3-3 1 6.5z"/>',
  search: '<circle cx="7" cy="7" r="4.2"/><path d="M10.2 10.2L13.5 13.5"/>',
  pencil: '<path d="M10.5 3l2.5 2.5L6 12.5 3 13l.5-3z"/>',
};
const MIRROR = new Set(["chevs", "open"]);
function icon(name, size = 16, wrap = "") {
  const svg = `<svg width="${size}" height="${size}" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"${MIRROR.has(name) ? " data-mirror" : ""}>${ICONS[name] ?? ""}</svg>`;
  return wrap ? `<span class="${wrap}">${svg}</span>` : svg;
}

// ---- changes ----

/**
 * A change must come from a page of this site: the browser's Origin says so, or, when it sends no Origin or `null`
 * (a page with a strict referrer policy), its Sec-Fetch-Site.
 */
export function fromThisSite(request, url) {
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
  // Counted again in the same statement: requests sent at the same moment cannot mail more than the limits.
  const kept = await env.SHARE_DB.prepare(
    `INSERT INTO web_links (token_hash, kind, owner_id, email, ip_hash, created_at, expires_at) SELECT ?1, 'mail', ?2, ?3, ?4, ?5, ?6
      WHERE (SELECT COUNT(*) FROM web_links WHERE kind = 'mail' AND email = ?3 AND created_at > ?7) < ?8
        AND (SELECT COUNT(*) FROM web_links WHERE kind = 'mail' AND ip_hash = ?4 AND created_at > ?7) < ?9`,
  ).bind(await linkHash(token), account?.owner_id ?? null, email, ip, tNow, tNow + L.signInMinutes * MINUTE, tNow - HOUR, L.signInsEmailHour, L.signInsIpHour).run();
  if (!kept?.meta?.changes) return signInPage(request, env, lang, t("Too many sign-in e-mails for now. Try again in an hour."));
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
  return page(request, 200, lang, t, t("Your SkitchCraft library"), card(`${h1(t("Check your e-mail"))}
<p>${escapeHtml(t("If {email} belongs to a SkitchCraft account, a sign-in link is on its way. It works once, for {minutes} minutes.", { email, minutes: numText(L.signInMinutes, lang) }))}</p>
${!env.EMAIL && local && account ? `<p><a href="${escapeHtml(link)}">${escapeHtml(link)}</a></p>` : ""}`));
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

/** Where a form sends the browser back: the library or the account page, never anywhere else. */
const backOf = (form) => (form.get("back") === "/library/account" ? "/library/account" : "/library");

/** POST /library/action: a change made from a page of the library without script (the explorer uses the JSON). */
async function handleAction(request, env, ctx, session, url) {
  if (!fromThisSite(request, url)) return new Response("Forbidden\n", { status: 403, headers: { "Content-Type": "text/plain; charset=utf-8", ...NO_STORE } });
  if (!session) return redirect("/library");
  const form = await readForm(request);
  if (!form) return new Response(null, { status: 413 });
  const { owner } = session;
  const action = form.get("do");
  const back = backOf(form);
  const done = (what) => redirect(`${back}?done=${what}`);
  if (action === "sign-out") {
    await env.SHARE_DB.prepare("UPDATE web_sessions SET revoked_at = ? WHERE id_hash = ?").bind(now(env), session.hash).run();
    return redirect("/library", { "Set-Cookie": setCookie("", 0) });
  }
  if (owner.state !== "active") return redirect("/library");
  const id = form.get("id") ?? "";
  // The JSON routes do the work: one rule for the page, the explorer and the app (src/share.js).
  const json = (method, body) => new Request(url, { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  if (action === "delete") {
    if (!isPublicId(id)) return redirect(back);
    // A moderator's removal keeps its status and reason (the audit trail), as in the app.
    await batchPictures(json("POST", { ids: [id], change: { delete: true } }), env, ctx, owner);
    return done("deleted");
  }
  if (action === "delete-copy") {
    if (!isPublicId(id)) return redirect(back);
    await deleteDocument(env, owner, id);
    return done("copy");
  }
  if (action === "rename" || action === "move") {
    if (!isPublicId(id)) return redirect(back);
    // As PATCH /api/share/exports/<id>: the slug follows the title, the former address redirects to the new one.
    const change = action === "rename" ? { title: form.get("title") ?? "" } : { folder_id: form.get("folder") || null };
    const answer = await patchPicture(json("PATCH", change), env, owner, id);
    return done(answer.ok || answer.status === 404 ? (action === "rename" ? "renamed" : "moved") : "unavailable");
  }
  if (action === "sign-out-device") {
    // As POST /api/account/sign-out from that device: its key stops working, its pictures stay with the account.
    if (owner.kind !== "account") return redirect(back);
    await signOutDevice(env, owner.id, id, "web", session.hash);
    return done("device");
  }
  if (action === "mails") {
    if (owner.kind !== "account") return redirect(back);
    await setMailPreference(env, owner.id, "expiry", form.get("expiry") === "1");
    await setMailPreference(env, owner.id, "storage", form.get("storage") === "1");
    return redirect("/library/account?done=mails");
  }
  if (action === "checkout-month" || action === "checkout-year" || action === "portal") {
    if (owner.kind !== "account") return redirect("/library/account?done=pro");
    const answer = action === "portal"
      ? await handlePortal(env, owner, url.origin)
      : await handleCheckout(new Request(url, { method: "POST", body: JSON.stringify({ interval: action === "checkout-year" ? "year" : "month" }) }), env, owner, url.origin, countryOf(request));
    const target = answer.ok ? (await answer.json()).url : null;
    return typeof target === "string" && target.startsWith("https://") ? redirect(target) : redirect("/library/account?done=unavailable");
  }
  return redirect(back);
}

/**
 * /library/api/pictures/<id>: what the share page's owner bar needs, read by its script so that the page itself stays
 * cacheable. Anyone else (no session, another owner, a picture that is gone) gets `{owner: false}`: the answer never
 * says whether a picture exists. PATCH is the explorer's (404 to anyone but the owner).
 */
async function handleOwnerApi(request, env, ctx, url, publicId) {
  const headers = { ...NO_STORE, Vary: "Cookie" };
  const notOwner = () => json({ owner: false }, 200, headers);
  const method = request.method;
  if (!["GET", "HEAD", "POST", "DELETE", "PATCH"].includes(method)) return json({ error: "method_not_allowed" }, 405, { ...headers, Allow: "GET, POST, PATCH, DELETE" });
  if (method !== "GET" && method !== "HEAD" && !fromThisSite(request, url)) return json({ error: "forbidden" }, 403, headers);
  if (method === "PATCH") {
    const session = await sessionOf(request, env);
    if (!session) return json({ error: "unauthorized" }, 401, headers);
    if (session.owner.state !== "active") return json({ error: "suspended" }, 403, headers);
    return withHeaders(await patchPicture(request, env, session.owner, publicId), headers);
  }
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
  const current = method === "POST" ? await read() : row;
  const d = describe(url.origin, current);
  return json({
    owner: true, id: d.id, title: d.title, url: d.url, raw_url: d.raw_url, page_views: d.page_views, raw_hits: d.raw_hits,
    expires_at: d.expires_at, editable: d.editable, open_url: openUrl(d.id), document_url: d.editable ? `/library/document/${d.id}` : null,
    library_url: "/library",
  }, 200, headers);
}

/** The same answer with the library's headers added (never cached, varies with the cookie). */
function withHeaders(response, headers) {
  const out = new Response(response.body, response);
  for (const [k, v] of Object.entries(headers)) out.headers.set(k, v);
  return out;
}

/**
 * /library/api/* (but the owner bar's GET/POST/DELETE): the explorer's JSON, for the session's owner. Changes need a
 * page of this site. The work is the service's own (src/share.js, src/share-folders.js).
 */
async function handleExplorerApi(request, env, ctx, url, path) {
  const headers = { ...NO_STORE, Vary: "Cookie" };
  const method = request.method;
  const reading = method === "GET" || method === "HEAD";
  if (!reading && !fromThisSite(request, url)) return json({ error: "forbidden" }, 403, headers);
  const session = await sessionOf(request, env);
  if (!session) return json({ error: "unauthorized" }, 401, headers);
  const { owner } = session;
  if (owner.state !== "active") return json({ error: "suspended" }, 403, headers);
  const L = limits(env);
  const deps = { L, endPublications, ctx };
  if (path === "/library/api/pictures") {
    if (!reading) return json({ error: "method_not_allowed" }, 405, { ...headers, Allow: "GET" });
    const p = url.searchParams;
    const params = new URLSearchParams();
    for (const k of ["limit", "cursor", "q", "sort", "folder"]) if (p.get(k)) params.set(k, p.get(k));
    for (const tag of p.getAll("tag")) params.append("tag", tag);
    if (!params.get("limit")) params.set("limit", String(PAGE_SIZE));
    const list = await ownedPage(env, owner, params, url.origin, p.get("scope") === "expiring" ? { expiringWithin: EXPIRING_DAYS * DAY } : {});
    if (!list) return json({ error: "bad_request" }, 400, headers);
    return json({ pictures: list.items, next_cursor: list.next_cursor, total: list.total }, 200, headers);
  }
  if (path === "/library/api/pictures/batch") {
    if (method !== "POST") return json({ error: "method_not_allowed" }, 405, { ...headers, Allow: "POST" });
    return withHeaders(await batchPictures(request, env, ctx, owner), headers);
  }
  const doc = /^\/library\/api\/pictures\/([^/]+)\/document$/.exec(path);
  if (doc) {
    if (method !== "DELETE") return json({ error: "method_not_allowed" }, 405, { ...headers, Allow: "DELETE" });
    return withHeaders(await deleteDocument(env, owner, doc[1]), headers);
  }
  const folders = /^\/library\/api\/folders(?:\/([^/]+))?$/.exec(path);
  if (folders) return withHeaders(await handleFolders(request, env, owner, folders[1] ?? null, deps), headers);
  const tags = /^\/library\/api\/tags(?:\/([^/]+))?$/.exec(path);
  if (tags) return withHeaders(await handleTags(request, env, owner, tags[1] ?? null, deps), headers);
  if (path === "/library/api/account") {
    if (!reading) return json({ error: "method_not_allowed" }, 405, { ...headers, Allow: "GET" });
    return json(accountFacts(await accountState(env, owner, countryOf(request), pageLanguage(request))), 200, headers);
  }
  return json({ error: "not_found" }, 404, headers);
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
  const ask = (body) => page(request, 200, lang, t, title, card(`${h1(t("Delete your account?"))}
${body}
<p><a class="sc-btn quiet" href="/library/account">${escapeHtml(t("Cancel"))}</a></p>`));
  const erased = `<p>${escapeHtml(t("This erases, for good:"))}</p>
<ul>
<li>${escapeHtml(t("Your {n} pictures, their links and editable copies", { n: numText(account.storage.count, lang) }))}</li>
<li>${escapeHtml(t("Your folders and tags"))}</li>
${account.subscription && account.subscription.status !== "canceled" ? `<li>${escapeHtml(t("Your subscription, which ends today"))}</li>` : ""}
</ul>
<p class="muted cap">${escapeHtml(t("Links stop working at once. Copies in our backups are erased within 30 days."))}</p>`;
  const form = (step, inner, label, cls = "") => `<form class="lib-form" method="post" action="/library/delete-account"><input type="hidden" name="step" value="${step}">${inner}<button class="sc-btn ${cls}" type="submit">${escapeHtml(label)}</button></form>`;
  const typeForm = (note = "") => ask(`${flash(note, "alert", "danger")}${form("delete", `<label><span>${escapeHtml(t("Type your e-mail address to confirm"))}</span><input class="sc-input" type="email" name="email" required maxlength="254" autocomplete="off"></label>`, t("Delete my account"), "danger-fill")}`);
  if (request.method === "GET" || request.method === "HEAD") return ask(`${erased}${form("confirm", "", t("Continue"), "secondary")}`);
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
  return page(request, 200, lang, t, title, card(`<p class="lib-check" aria-hidden="true">${icon("check", 40)}</p>
${h1(t("Account deleted"))}
<p>${escapeHtml(t("Your account is deleted. Copies in our backups are erased within 30 days."))}</p>`), { extra: { "Set-Cookie": setCookie("", 0) } });
}

const unavailable = (request, lang) => htmlResponse(503, shell(lang, "<title>SkitchCraft</title>", "<p>Please try again in a minute.</p>"), request, NO_STORE);

export async function handleLibrary(request, env, ctx) {
  const url = new URL(request.url);
  const lang = pageLanguage(request);
  const path = url.pathname.replace(/\/$/, "") || "/library";
  const api = path.startsWith("/library/api/");
  if (!env.SHARE_DB || !env.SHARE || !env.SHARE_SALT) return api ? json({ error: "unavailable" }, 503, NO_STORE) : unavailable(request, lang);
  const get = request.method === "GET" || request.method === "HEAD";
  try {
    if (path === "/library" || path === "/library/account") {
      if (!get) return new Response(null, { status: 405, headers: { Allow: "GET" } });
      const session = await sessionOf(request, env);
      if (!session) return path === "/library" ? await signInPage(request, env, lang) : redirect("/library");
      return path === "/library" ? await libraryPage(request, env, session, lang) : await accountPage(request, env, session, lang);
    }
    if (path === "/library/sign-in") {
      if (request.method !== "POST") return redirect("/library");
      if (!fromThisSite(request, url)) return new Response("Forbidden\n", { status: 403, headers: NO_STORE });
      return await handleSignIn(request, env, lang, url);
    }
    if (path === "/library/confirm") {
      const t = await translator(lang);
      const gone = () => page(request, 410, lang, t, t("Your SkitchCraft library"), card(`${h1(t("This link no longer works"))}
<p>${escapeHtml(t("It was already used, or it is too old. Ask for a new one."))}</p><p><a class="sc-btn secondary" href="/library">${escapeHtml(t("Your SkitchCraft library"))}</a></p>`));
      if (request.method === "POST") {
        // Only from this site's own page: another site could otherwise sign a visitor in to a library not theirs.
        if (!fromThisSite(request, url)) return new Response("Forbidden\n", { status: 403, headers: { "Content-Type": "text/plain; charset=utf-8", ...NO_STORE } });
        const form = await readForm(request, 512);
        const row = await takeLink(env, form?.get("t"), "mail");
        return row ? redirect("/library", { "Set-Cookie": await startSession(env, row.owner_id) }) : gone();
      }
      if (!get) return new Response(null, { status: 405, headers: { Allow: "GET, POST" } });
      const token = url.searchParams.get("t") ?? "";
      const row = await peekLink(env, token, "mail");
      if (!row) return gone();
      return page(request, 200, lang, t, t("Your SkitchCraft library"), card(`${h1(t("Open your SkitchCraft library"))}
<p>${escapeHtml(t("Account:"))} <strong>${escapeHtml(row.email)}</strong></p>
<form method="post" action="/library/confirm"><input type="hidden" name="t" value="${escapeHtml(token)}"><button class="sc-btn primary large" type="submit">${escapeHtml(t("Sign in"))}</button></form>
<p class="muted cap">${escapeHtml(t("If you did not ask to sign in, close this page."))}</p>`));
    }
    if (path === "/library/open") {
      if (!get) return new Response(null, { status: 405, headers: { Allow: "GET" } });
      const row = await takeLink(env, url.searchParams.get("t"), "app");
      if (!row) {
        const t = await translator(lang);
        return page(request, 410, lang, t, t("Your SkitchCraft library"), card(`${h1(t("This link no longer works"))}
<p>${escapeHtml(t("It was already used, or it is too old. Open the library again from the app."))}</p>`));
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
      return typeof target === "string" && target.startsWith("https://") ? redirect(target) : redirect("/library/account?done=unavailable");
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
    if (own && own[1] !== "batch") return await handleOwnerApi(request, env, ctx, url, own[1]);
    if (api) return await handleExplorerApi(request, env, ctx, url, path);
    return env.ASSETS.fetch(request);
  } catch (error) {
    console.error("library failed", error?.name, String(error?.message).slice(0, 120)); // never a token or an address
    return api ? json({ error: "unavailable" }, 503, NO_STORE) : unavailable(request, lang);
  }
}
