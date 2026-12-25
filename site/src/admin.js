// The admin page: /admin/ shows a home summary with links to related pages, the waitlist, the feedback sent from the app, the downloads, the releases and Cloud. Everything under /admin needs the
// password in the Worker secret ADMIN_PASSWORD; without that secret /admin is a 404. The password is typed in a form
// (/admin/login), so password managers fill it on every preview host, and the Worker answers with a session cookie
// signed with the password (changing the password ends every session). Scripts may send it as HTTP Basic auth instead
// (any user name); the Worker never asks for that, so the browser shows no password dialog.
//   GET /admin/login                the login form (POST it: password=…; answers 303 to /admin/ with the cookie)
//   POST /admin/logout              ends the session
//   GET /admin/                     the page (its scripts and styles are in public/admin/)
//   GET /admin/api/waitlist         every sign-up: { records: [{ email, platform, locale, country, source, createdAt,
//                                   sentAt, tags }], pending }
//   POST /admin/api/waitlist/update { email, sent?: boolean, tags?: [string] }  marks a sign-up sent (or not), sets its
//                                   tags; answers { record } with the new metadata
//   GET /admin/api/feedback         every message, short: { records: [{ key, kind, createdAt, …, preview }], pending }
//   GET /admin/api/feedback/item    ?key=feedback:…  one message, whole
//   GET /admin/api/screenshot       ?key=feedback-shot:…  its screenshot
//   GET /admin/api/downloads        every counted download (src/downloads.js): { records: [{ createdAt, version, file,
//                                   platform, kind, source, origin, referrer, country }], pending }
//   GET /admin/api/clicks           every counted click on the "Star on GitHub" link (src/clicks.js): { records:
//                                   [{ createdAt, target, source, referrer, country }], pending }
//   GET /admin/api/releases         what the R2 bucket holds (src/downloads.js readCatalog): { latest: { version,
//                                   downloads, updates }, releases: [{ version, date, manifest, files, updates }] }
//   GET /admin/api/releases/file    ?key=<version>/<file> | notes/<version>.json | latest.json  one file of the bucket,
//                                   not counted as a download (JSON and signatures shown, the rest downloaded)
//   GET /admin/api/share/…          SkitchCraft Cloud (src/share-admin.js): stats, publications, publication?id=,
//                                   file?id= (preview, not counted as a view), reports, log, health (src/health.js:
//                                   /api/health with each part's detail, the indicators with counts, the volumes)
//   POST /admin/api/share/action    moderation: remove, block a file, suspend or reactivate an owner, dismiss a report
//   POST /admin/api/feedback/delete { key: "feedback:…" }  deletes one message and its screenshot
//   POST /admin/api/feedback/update { key: "feedback:…", done: boolean }  marks a message done (or not); answers
//                                   { record } with the new metadata
// The POST routes take JSON from this page's own origin only (with the Origin check, another site cannot post here even
// if a browser sent the cookie).
// The lists come from KV metadata (src/shared.js). Records stored before the metadata existed are read one by one and
// stored again with it, at most BACKFILL_LIMIT per request; `pending` counts those left for the next load.
import { isCatalogKey, readCatalog } from "./downloads.js";
import { clickMeta, downloadMeta, feedbackMeta, json, MAX_METADATA_BYTES, normalizeTags, waitlistMeta } from "./shared.js";
import { shareAction, shareFile, shareLog, sharePublication, sharePublications, shareReports, shareStats } from "./share-admin.js";
import { adminHealth } from "./health.js";

const COOKIE = "__Host-skitchcraft-admin";
const SESSION_SECONDS = 30 * 24 * 3600;
const FAIL_LIMIT = 10; // wrong passwords per address and hour
const FAIL_WINDOW_SECONDS = 3600;
const BACKFILL_LIMIT = 200;
const MAX_BODY_BYTES = 4096;

const PAGE_HEADERS = {
  "Cache-Control": "no-store",
  "X-Robots-Tag": "noindex, nofollow",
  // Not no-referrer: with it, Chrome sends "Origin: null" with a form, and the login and logout forms need the origin.
  "Referrer-Policy": "same-origin",
  "X-Content-Type-Options": "nosniff",
};
const PAGE_CSP =
  "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' blob:; connect-src 'self'; " +
  "frame-ancestors 'none'; base-uri 'none'; form-action 'self'";

export const isAdmin = (pathname) => pathname === "/admin" || pathname.startsWith("/admin/");

async function sha256(text) {
  return new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text)));
}

/** Compares the digests, so the time taken says nothing about the password. */
async function samePassword(given, expected) {
  const [a, b] = await Promise.all([sha256(given), sha256(expected)]);
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a[i] ^ b[i];
  return diff === 0;
}

/** The password of a Basic Authorization header, or null. */
export function basicPassword(header) {
  const match = /^Basic\s+([A-Za-z0-9+/=]+)\s*$/i.exec(header ?? "");
  if (!match) return null;
  let decoded;
  try {
    decoded = new TextDecoder().decode(Uint8Array.from(atob(match[1]), (c) => c.charCodeAt(0)));
  } catch {
    return null;
  }
  const colon = decoded.indexOf(":");
  return colon === -1 ? null : decoded.slice(colon + 1);
}

async function failKey(request) {
  const address = request.headers.get("CF-Connecting-IP");
  if (!address) return null;
  const digest = await sha256(`skitchcraft-admin:${address}`);
  return `rate:admin:${[...digest.slice(0, 12)].map((b) => b.toString(16).padStart(2, "0")).join("")}`;
}

const hex = (bytes) => [...bytes].map((b) => b.toString(16).padStart(2, "0")).join("");

async function sign(text, secret) {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return hex(new Uint8Array(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(text))));
}

/** A session token: its expiry (seconds) and a signature made with the password. */
export async function sessionToken(env, now = Date.now()) {
  const expires = Math.floor(now / 1000) + SESSION_SECONDS;
  return `${expires}.${await sign(`admin-session:${expires}`, env.ADMIN_PASSWORD)}`;
}

function cookieValue(request, name) {
  for (const part of (request.headers.get("Cookie") ?? "").split(";")) {
    const at = part.indexOf("=");
    if (at !== -1 && part.slice(0, at).trim() === name) return part.slice(at + 1).trim();
  }
  return null;
}

async function validSession(request, env) {
  const match = /^(\d{1,12})\.([0-9a-f]{64})$/.exec(cookieValue(request, COOKIE) ?? "");
  if (!match || Number(match[1]) * 1000 <= Date.now()) return false;
  return samePassword(match[2], await sign(`admin-session:${match[1]}`, env.ADMIN_PASSWORD));
}

// Lax, not Strict: with Strict, a link to /admin from another site (GitHub, a mail…) arrives without the cookie and shows
// the form, as if the session had ended. Lax still keeps the cookie off cross-site POSTs, which also check the Origin.
// The site's pages (public/theme.js) read this hint and show the links to the pages not announced yet (Cloud, Pricing).
// It gives no access to anything: the session cookie, which scripts cannot read, is the only one checked.
const hintCookie = (maxAge) => `sc-admin=${maxAge ? 1 : ""}; Path=/; Max-Age=${maxAge}; Secure; SameSite=Lax`;
const withHint = (response, maxAge) => {
  const out = new Response(response.body, response);
  out.headers.append("Set-Cookie", hintCookie(maxAge));
  return out;
};

const sessionCookie = (token, maxAge) => `${COOKIE}=${token}; Path=/; Max-Age=${maxAge}; Secure; HttpOnly; SameSite=Lax`;

/** "ok", "wrong" or "locked"; counts the wrong ones per address. */
async function checkPassword(request, env, password) {
  const key = await failKey(request);
  const failures = key ? Number((await env.WAITLIST.get(key)) ?? 0) : 0;
  if (failures >= FAIL_LIMIT) return "locked";
  if (await samePassword(password, env.ADMIN_PASSWORD)) return "ok";
  if (key) await env.WAITLIST.put(key, String(failures + 1), { expirationTtl: FAIL_WINDOW_SECONDS });
  return "wrong";
}

/** null when the request may go on; otherwise the response to send: the page goes to the form, the rest gets 401. */
async function authorize(request, env, url) {
  if (await validSession(request, env)) return null;
  const password = basicPassword(request.headers.get("Authorization"));
  const result = password === null ? "wrong" : await checkPassword(request, env, password);
  if (result === "ok") return null;
  if (result === "locked") return json({ error: "too_many_attempts" }, 429, PAGE_HEADERS);
  if (password === null && (url.pathname === "/admin" || url.pathname === "/admin/")) return withHint(redirect("/admin/login"), 0);
  return json({ error: "unauthorized" }, 401, PAGE_HEADERS);
}

const redirect = (location, headers = {}) => new Response(null, { status: 303, headers: { ...PAGE_HEADERS, Location: location, ...headers } });

const LOGIN_MESSAGES = {
  wrong: "Wrong password.",
  locked: "Too many wrong passwords. Try again in an hour.",
  origin: "This form must be sent from its own page.",
};

function loginPage(error = null, status = 200) {
  const message = error ? `<p class="login-error" role="alert">${LOGIN_MESSAGES[error]}</p>` : "";
  return new Response(LOGIN_HTML.replace("<!--error-->", message), {
    status,
    headers: { ...PAGE_HEADERS, "Content-Type": "text/html; charset=utf-8", "Content-Security-Policy": PAGE_CSP },
  });
}

async function login(request, env, url) {
  if (request.method !== "POST") return (await validSession(request, env)) ? redirect("/admin/") : loginPage();
  if (request.headers.get("Origin") !== url.origin) return loginPage("origin", 403);
  if (!/^application\/x-www-form-urlencoded\b/i.test(request.headers.get("Content-Type") ?? "")) return loginPage("wrong", 415);
  const text = await request.text();
  if (text.length > MAX_BODY_BYTES) return loginPage("wrong", 413);
  const password = new URLSearchParams(text).get("password") ?? "";
  const result = await checkPassword(request, env, password);
  if (result === "locked") return loginPage("locked", 429);
  if (result === "wrong") return loginPage("wrong", 401);
  return redirect("/admin/", { "Set-Cookie": sessionCookie(await sessionToken(env), SESSION_SECONDS) });
}

function logout(request, url) {
  if (request.headers.get("Origin") !== url.origin) return json({ error: "forbidden" }, 403);
  return withHint(redirect("/admin/login", { "Set-Cookie": sessionCookie("", 0) }), 0);
}

/** Every key under `prefix`, with its metadata. */
async function listAll(store, prefix) {
  const keys = [];
  let cursor;
  do {
    const page = await store.list({ prefix, cursor });
    keys.push(...page.keys);
    cursor = page.list_complete ? undefined : page.cursor;
  } while (cursor);
  return keys;
}

/**
 * The metadata of every key under `prefix`, in key order. A key without metadata is read, and stored again with
 * `toMeta(record)` as metadata (the value is unchanged), while the budget lasts; the others are counted in `pending`.
 */
async function indexed(store, prefix, toMeta) {
  const entries = [];
  let pending = 0;
  let budget = BACKFILL_LIMIT;
  for (const { name, metadata } of await listAll(store, prefix)) {
    if (metadata) {
      entries.push({ name, meta: metadata });
    } else if (budget > 0) {
      budget--;
      const text = await store.get(name);
      if (text === null) continue;
      let record;
      try {
        record = JSON.parse(text);
      } catch {
        continue;
      }
      const meta = toMeta(record);
      await store.put(name, text, { metadata: meta });
      entries.push({ name, meta });
    } else {
      pending++;
    }
  }
  return { entries, pending };
}

async function waitlist(env) {
  const { entries, pending } = await indexed(env.WAITLIST, "email:", waitlistMeta);
  const records = entries.map(({ name, meta }) => ({ email: name.slice("email:".length), ...meta }));
  return json({ records, pending });
}

async function feedbackList(env) {
  const { entries, pending } = await indexed(env.WAITLIST, "feedback:", feedbackMeta);
  return json({ records: entries.map(({ name, meta }) => ({ key: name, ...meta })), pending });
}

async function downloads(env) {
  const { entries, pending } = await indexed(env.WAITLIST, "download:", downloadMeta);
  return json({ records: entries.map(({ meta }) => meta), pending });
}

async function clicks(env) {
  const { entries, pending } = await indexed(env.WAITLIST, "click:", clickMeta);
  return json({ records: entries.map(({ meta }) => meta), pending });
}

async function releases(env) {
  if (!env.RELEASES) return json({ latest: null, releases: [] });
  return json(await readCatalog(env.RELEASES));
}

async function releaseFile(request, url, env) {
  const key = url.searchParams.get("key") ?? "";
  if (!isCatalogKey(key)) return json({ error: "bad_request" }, 400);
  const object = env.RELEASES ? (request.method === "HEAD" ? await env.RELEASES.head(key) : await env.RELEASES.get(key)) : null;
  if (object === null) return json({ error: "not_found" }, 404);
  const name = key.slice(key.lastIndexOf("/") + 1);
  const shown = /\.json$/.test(name) ? "application/json; charset=utf-8" : /\.sig$/.test(name) ? "text/plain; charset=utf-8" : null;
  return new Response(request.method === "HEAD" ? null : object.body, {
    headers: {
      ...PAGE_HEADERS,
      "Content-Type": shown ?? "application/octet-stream",
      ...(object.size != null && { "Content-Length": String(object.size) }),
      "Content-Disposition": `${shown ? "inline" : "attachment"}; filename="${name}"`,
      "Content-Security-Policy": "default-src 'none'; sandbox",
    },
  });
}

async function feedbackItem(url, env) {
  const key = url.searchParams.get("key") ?? "";
  if (!key.startsWith("feedback:")) return json({ error: "bad_request" }, 400);
  const text = await env.WAITLIST.get(key);
  if (text === null) return json({ error: "not_found" }, 404);
  return new Response(text, { headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" } });
}

async function screenshot(url, env) {
  const key = url.searchParams.get("key") ?? "";
  const match = /^feedback-shot:.+\.(jpg|png)$/.exec(key);
  if (!match) return json({ error: "bad_request" }, 400);
  const bytes = await env.WAITLIST.get(key, "arrayBuffer");
  if (bytes === null) return json({ error: "not_found" }, 404);
  return new Response(bytes, {
    headers: {
      ...PAGE_HEADERS,
      "Content-Type": match[1] === "jpg" ? "image/jpeg" : "image/png",
      "Cache-Control": "private, max-age=86400",
      "Content-Security-Policy": "default-src 'none'; sandbox",
    },
  });
}

/** The JSON object body of a POST from this page, or a Response refusing it. */
async function postedJson(request, url) {
  if (request.headers.get("Origin") !== url.origin) return json({ error: "forbidden" }, 403);
  if (!/^application\/json\b/i.test(request.headers.get("Content-Type") ?? "")) return json({ error: "unsupported_media_type" }, 415);
  const text = await request.text();
  if (new TextEncoder().encode(text).length > MAX_BODY_BYTES) return json({ error: "payload_too_large" }, 413);
  try {
    const body = JSON.parse(text);
    if (body !== null && typeof body === "object" && !Array.isArray(body)) return body;
  } catch {
    // falls through
  }
  return json({ error: "bad_request" }, 400);
}

async function deleteFeedback(body, env) {
  const key = typeof body.key === "string" ? body.key : "";
  if (!/^feedback:./.test(key)) return json({ error: "bad_request" }, 400);
  const text = await env.WAITLIST.get(key);
  if (text === null) return json({ error: "not_found" }, 404);
  let shot = null;
  try {
    shot = JSON.parse(text).screenshot;
  } catch {
    // a broken record still goes
  }
  if (typeof shot === "string" && shot.startsWith("feedback-shot:")) await env.WAITLIST.delete(shot);
  await env.WAITLIST.delete(key);
  return json({ ok: true });
}

async function updateFeedback(body, env) {
  const key = typeof body.key === "string" ? body.key : "";
  if (!/^feedback:./.test(key) || typeof body.done !== "boolean") return json({ error: "bad_request" }, 400);
  const text = await env.WAITLIST.get(key);
  if (text === null) return json({ error: "not_found" }, 404);
  let record;
  try {
    record = JSON.parse(text);
  } catch {
    return json({ error: "unavailable" }, 500);
  }
  record.doneAt = body.done ? (record.doneAt ?? new Date().toISOString()) : null;
  const meta = feedbackMeta(record);
  await env.WAITLIST.put(key, JSON.stringify(record), { metadata: meta });
  return json({ record: { key, ...meta } });
}

async function updateSignUp(body, env) {
  if (typeof body.email !== "string" || body.email === "") return json({ error: "bad_request" }, 400);
  const key = `email:${body.email}`;
  const text = await env.WAITLIST.get(key);
  if (text === null) return json({ error: "not_found" }, 404);
  let record;
  try {
    record = JSON.parse(text);
  } catch {
    return json({ error: "unavailable" }, 500);
  }
  if ("sent" in body) {
    if (typeof body.sent !== "boolean") return json({ error: "bad_request" }, 400);
    record.sentAt = body.sent ? (record.sentAt ?? new Date().toISOString()) : null;
  }
  if ("tags" in body) {
    const tags = normalizeTags(body.tags);
    if (!tags) return json({ error: "bad_tags" }, 400);
    record.tags = tags;
  }
  const meta = waitlistMeta(record);
  if (new TextEncoder().encode(JSON.stringify(meta)).length > MAX_METADATA_BYTES) return json({ error: "bad_tags" }, 400);
  await env.WAITLIST.put(key, JSON.stringify(record), { metadata: meta });
  return json({ record: { email: body.email, ...meta } });
}

const POST_ROUTES = {
  "/admin/api/feedback/delete": deleteFeedback,
  "/admin/api/feedback/update": updateFeedback,
  "/admin/api/waitlist/update": updateSignUp,
  "/admin/api/share/action": shareAction,
};

/** The page; opened with a session, it renews the cookie, so the session lasts SESSION_SECONDS after the last visit. */
async function page(request, env) {
  const headers = { ...PAGE_HEADERS, "Content-Type": "text/html; charset=utf-8", "Content-Security-Policy": PAGE_CSP };
  if (await validSession(request, env)) headers["Set-Cookie"] = sessionCookie(await sessionToken(env), SESSION_SECONDS);
  return new Response(PAGE_HTML, { headers });
}

export async function handleAdmin(request, env) {
  const url = new URL(request.url);
  if (!env.ADMIN_PASSWORD) return json({ error: "not_found" }, 404);
  const post = POST_ROUTES[url.pathname];
  const allowed = post || url.pathname === "/admin/logout" ? "POST" : url.pathname === "/admin/login" ? "GET, HEAD, POST" : "GET, HEAD";
  if (!allowed.split(", ").includes(request.method)) return json({ error: "method_not_allowed" }, 405, { Allow: allowed });
  try {
    // The form, its styles and the logout are open; everything else needs the session or the password.
    if (url.pathname === "/admin/login") return await login(request, env, url);
    if (url.pathname === "/admin/admin.css") return await asset(request, env);
    if (url.pathname === "/admin/logout") return logout(request, url);
    const refused = await authorize(request, env, url);
    if (refused) return refused;
    if (post) {
      const body = await postedJson(request, url);
      return body instanceof Response ? body : await post(body, env);
    }
    switch (url.pathname) {
      case "/admin":
        return Response.redirect(`${url.origin}/admin/`, 308);
      case "/admin/":
        return withHint(await page(request, env), SESSION_SECONDS);
      case "/admin/api/waitlist":
        return await waitlist(env);
      case "/admin/api/feedback":
        return await feedbackList(env);
      case "/admin/api/feedback/item":
        return await feedbackItem(url, env);
      case "/admin/api/screenshot":
        return await screenshot(url, env);
      case "/admin/api/downloads":
        return await downloads(env);
      case "/admin/api/clicks":
        return await clicks(env);
      case "/admin/api/releases":
        return await releases(env);
      case "/admin/api/share/stats":
        return await shareStats(env);
      case "/admin/api/share/publications":
        return await sharePublications(request, env);
      case "/admin/api/share/publication":
        return await sharePublication(request, env);
      case "/admin/api/share/file":
        return await shareFile(request, env, PAGE_HEADERS);
      case "/admin/api/share/reports":
        return await shareReports(request, env);
      case "/admin/api/share/log":
        return await shareLog(env);
      case "/admin/api/share/health":
        return await adminHealth(env);
      case "/admin/api/releases/file":
        return await releaseFile(request, url, env);
      case "/admin/app.js":
      case "/admin/cloud.js":
      case "/admin/home.js":
      case "/admin/origins.js":
        return await asset(request, env);
      default:
        return json({ error: "not_found" }, 404);
    }
  } catch (error) {
    console.error("admin failed", error?.name); // no content in logs
    return json({ error: "unavailable" }, 500);
  }
}

async function asset(request, env) {
  const file = await env.ASSETS.fetch(request);
  const response = new Response(file.body, file);
  response.headers.set("Cache-Control", "no-store");
  return response;
}

const REPO = "https://github.com/SkitchCraft/SkitchCraft";
/** A list of links that open in a new tab, so the admin page stays. */
const links = (list) => `<ul>${list.map(([href, text]) => `<li><a href="${href}" target="_blank" rel="noopener">${text} <span aria-hidden="true">↗</span></a></li>`).join("")}</ul>`;

/** Line icons (24×24, drawn with the text colour) for the header. */
const ICONS = {
  menu: '<path d="M4 6h16M4 12h16M4 18h16"/>',
  users: '<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75"/>',
  message: '<path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/>',
  download: '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4M7 10l5 5 5-5M12 15V3"/>',
  tag: '<path d="M20.59 13.41 13.42 20.58a2 2 0 0 1-2.83 0L2 12V2h10l8.59 8.59a2 2 0 0 1 0 2.82z"/><circle cx="7" cy="7" r="1"/>',
  cloud: '<path d="M18 10h-1.26A8 8 0 1 0 9 20h9a5 5 0 0 0 0-10z"/>',
  calendar: '<rect x="3" y="4" width="18" height="18" rx="2"/><path d="M16 2v4M8 2v4M3 10h18"/>',
  logout: '<path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4M16 17l5-5-5-5M21 12H9"/>',
};
const icon = (name) => `<svg class="icon" viewBox="0 0 24 24" aria-hidden="true">${ICONS[name]}</svg>`;

const PAGE_HTML = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex, nofollow">
<title>SkitchCraft admin</title>
<link rel="stylesheet" href="/admin/admin.css">
<script type="module" src="/admin/app.js"></script>
</head>
<body>
<header class="top">
  <h1><a href="#home" id="logo" title="Home and reload the data">SkitchCraft <span>admin</span></a></h1>
  <label class="period" id="period-box">${icon("calendar")}<select class="filter boxed" id="period" aria-label="Period">
    <option value="7">Last 7 days</option>
    <option value="30">Last 30 days</option>
    <option value="90">Last 90 days</option>
    <option value="365">Last year</option>
    <option value="0">All time</option>
  </select></label>
  <button class="icon-btn menu-btn" id="menu-btn" type="button" aria-expanded="false" aria-controls="menu" aria-label="Menu">${icon("menu")}</button>
  <div class="menu" id="menu">
    <nav class="tabs" role="tablist" aria-label="Sections">
      <button role="tab" id="tab-waitlist" aria-controls="waitlist" aria-selected="false" tabindex="-1">${icon("users")}<span>Waitlist</span></button>
      <button role="tab" id="tab-feedback" aria-controls="feedback" aria-selected="false" tabindex="-1">${icon("message")}<span>Feedback</span></button>
      <button role="tab" id="tab-downloads" aria-controls="downloads" aria-selected="false" tabindex="-1">${icon("download")}<span>Downloads</span></button>
      <button role="tab" id="tab-releases" aria-controls="releases" aria-selected="false" tabindex="-1">${icon("tag")}<span>Releases</span></button>
      <button role="tab" id="tab-cloud" aria-controls="cloud" aria-selected="false" tabindex="-1">${icon("cloud")}<span>Cloud</span><span class="badge" id="cl-badge" hidden></span></button>
    </nav>
    <form method="post" action="/admin/logout"><button class="icon-btn logout" type="submit" title="Log out" aria-label="Log out">${icon("logout")}<span>Log out</span></button></form>
  </div>
</header>
<main>
  <p class="note" id="status" role="status"></p>
  <section id="home" aria-label="Home">
    <div class="tiles kpis" id="hm-tiles"></div>
    <div class="pair">
      <div><h2>Needs attention</h2><div class="card feed" id="hm-attention"></div></div>
      <div><h2>Latest open messages</h2><div class="card feed" id="hm-messages"></div></div>
    </div>
    <h2>Releases and installs</h2>
    <div class="breakdowns">
      <div class="card breakdown release" id="hm-release"></div>
      <div class="contents" id="hm-sources"></div>
    </div>
    <h2>Related pages</h2>
    <nav class="breakdowns links" aria-label="Related pages">
      <div class="card breakdown">
        <h3>Website</h3>
        ${links([["/", "Home page"], ["/feedback", "Feedback form"], ["/linux", "Linux downloads"], ["/assets", "Assets"], ["/privacy", "Privacy policy"], ["https://skitchcraft.app", "Browser demo"]])}
      </div>
      <div class="card breakdown">
        <h3>Project</h3>
        ${links([[REPO, "GitHub repository"], [`${REPO}/issues`, "Issues"], [`${REPO}/pulls`, "Pull requests"], [`${REPO}/actions`, "CI runs"], [`${REPO}/releases`, "GitHub releases"]])}
      </div>
      <div class="card breakdown">
        <h3>Operations</h3>
        ${links([["https://dash.cloudflare.com/?to=/:account/workers-and-pages", "Cloudflare: Workers and logs"], ["https://dash.cloudflare.com/?to=/:account/r2/overview", "Cloudflare: R2 buckets"], ["https://dash.cloudflare.com/?to=/:account/workers/d1", "Cloudflare: D1 databases"], ["/download/latest.json", "Update manifest"], ["/openapi.json", "API description"]])}
      </div>
    </nav>
  </section>
  <section id="waitlist" role="tabpanel" aria-labelledby="tab-waitlist" hidden>
    <div class="tiles" id="wl-tiles"></div>
    <h2>Sign-ups</h2>
    <div class="charts">
      <figure class="card"><figcaption>Total on the list</figcaption><div class="chart" id="wl-total"></div></figure>
      <figure class="card"><figcaption>New sign-ups per day</figcaption><div class="chart" id="wl-daily"></div></figure>
    </div>
    <h2>Who signed up</h2>
    <div class="breakdowns" id="wl-breakdowns"></div>
    <div class="row">
      <h2>All sign-ups</h2>
      <div class="tools">
        <input type="search" id="wl-search" placeholder="Search" aria-label="Search sign-ups">
        <button class="btn" id="wl-csv" type="button">Download CSV</button>
      </div>
    </div>
    <div class="card table-wrap"><table id="wl-table"></table></div>
  </section>
  <section id="feedback" role="tabpanel" aria-labelledby="tab-feedback" hidden>
    <div class="tiles" id="fb-tiles"></div>
    <figure class="card spaced"><figcaption>Messages per week</figcaption><div class="chart" id="fb-weekly"></div></figure>
    <div class="row">
      <h2>Messages</h2>
      <div class="tools">
        <div class="seg" id="fb-status" role="group" aria-label="Status"></div>
        <div class="seg" id="fb-kinds" role="group" aria-label="Kind"></div>
        <input type="search" id="fb-search" placeholder="Search" aria-label="Search messages">
      </div>
    </div>
    <div class="inbox">
      <ul class="card list" id="fb-list"></ul>
      <article class="card detail" id="fb-detail" aria-live="polite"><p class="muted">Pick a message.</p></article>
    </div>
  </section>
  <section id="downloads" role="tabpanel" aria-labelledby="tab-downloads" hidden>
    <div class="tiles" id="dl-tiles"></div>
    <div class="row">
      <h2>Downloads</h2>
      <div class="tools">
        <span class="tools" id="dl-filters"></span>
        <div class="seg" id="dl-kind" role="group" aria-label="Kind">
          <button type="button" data-kind="install" aria-pressed="true">Installs</button>
          <button type="button" data-kind="update" aria-pressed="false">Updates</button>
        </div>
      </div>
    </div>
    <p class="muted">Counted once per address, file and day: a retry or a second click the same day is not counted again, but a click on a tagged link adds its source to an untagged download.</p>
    <div class="charts">
      <figure class="card"><figcaption>Total downloads</figcaption><div class="chart" id="dl-total"></div></figure>
      <figure class="card"><figcaption>Downloads per day</figcaption><div class="chart" id="dl-daily"></div></figure>
    </div>
    <h2>Where they come from</h2>
    <p class="muted">Origin: the site or app that led the visitor to ours. Source: the button or tagged link they clicked. An origin is often unknown: many apps and browsers do not tell it.</p>
    <div class="breakdowns" id="dl-breakdowns"></div>
    <h2>Latest downloads</h2>
    <div class="card table-wrap"><table id="dl-table"></table></div>
  </section>
  <section id="releases" role="tabpanel" aria-labelledby="tab-releases" hidden>
    <div class="tiles" id="rl-tiles"></div>
    <h2>Versions by target</h2>
    <p class="muted">✓ an installer is in the bucket · <b>Live</b> the one /download/&lt;target&gt; serves now · ↻ a signed update bundle (the in-app updater offers the newest version's) · – nothing.</p>
    <div class="card table-wrap"><table id="rl-table" class="matrix"></table></div>
    <h2>Files</h2>
    <div id="rl-files"></div>
  </section>
  <section id="cloud" role="tabpanel" aria-labelledby="tab-cloud" hidden>
    <div class="seg subnav" id="cl-views" role="group" aria-label="Cloud view">
      <button type="button" data-view="overview" aria-pressed="true">Overview</button>
      <button type="button" data-view="pictures" aria-pressed="false">Pictures</button>
      <button type="button" data-view="reports" aria-pressed="false">Reports</button>
      <button type="button" data-view="log" aria-pressed="false">Log</button>
    </div>
    <p class="note" id="cl-status" role="status"></p>
    <div id="cl-overview">
      <div id="cl-alerts"></div>
      <div class="tiles" id="cl-tiles"></div>
      <h2>Service health</h2>
      <p class="note" id="cl-health-note"></p>
      <div class="card table-wrap"><table id="cl-health"></table></div>
      <div class="card table-wrap"><table id="cl-indicators"></table></div>
      <h2>Activity</h2>
      <div class="charts">
        <figure class="card"><figcaption>Pictures shared</figcaption><div class="chart" id="cl-uploads"></div></figure>
        <figure class="card"><figcaption>New devices</figcaption><div class="chart" id="cl-devices"></div></figure>
        <figure class="card"><figcaption>Reports received</figcaption><div class="chart" id="cl-reported"></div></figure>
      </div>
      <h2>What is stored</h2>
      <div class="breakdowns" id="cl-breakdowns"></div>
      <h2>Limits in force</h2>
      <div class="card table-wrap"><table id="cl-limits"></table></div>
    </div>
    <div id="cl-pictures" hidden>
      <div class="row">
        <h2>Shared pictures</h2>
        <div class="tools">
          <span class="chip" id="cl-owner" hidden></span>
          <select class="filter boxed" id="cl-state" aria-label="Status">
            <option value="">Status: all</option>
            <option value="active">Active</option>
            <option value="expired">Expired</option>
            <option value="deleted">Deleted by owner</option>
            <option value="removed">Removed</option>
          </select>
          <select class="filter boxed" id="cl-sort" aria-label="Sort by">
            <option value="newest">Newest</option>
            <option value="views">Most viewed</option>
            <option value="today">Most viewed today</option>
            <option value="viewed">Last viewed</option>
            <option value="size">Largest</option>
          </select>
          <input type="search" id="cl-search" placeholder="Title, id or share link" aria-label="Search pictures">
        </div>
      </div>
      <div class="card table-wrap"><table id="cl-table"></table></div>
      <div class="pager"><button class="btn" id="cl-prev" type="button">Previous</button><span class="muted" id="cl-page"></span><button class="btn" id="cl-next" type="button">Next</button></div>
    </div>
    <div id="cl-reports" hidden>
      <div class="row">
        <h2>Reports</h2>
        <div class="seg" id="cl-report-status" role="group" aria-label="Report status"></div>
      </div>
      <div class="card table-wrap"><table id="cl-report-table"></table></div>
    </div>
    <div id="cl-log" hidden>
      <h2>Blocked files</h2>
      <div class="card table-wrap"><table id="cl-blocked"></table></div>
      <h2>Latest events</h2>
      <p class="muted">Kept 30 days. Upload attempts are left out.</p>
      <div class="card table-wrap"><table id="cl-events"></table></div>
    </div>
  </section>
</main>
<dialog class="card preview" id="cl-dialog" aria-label="Shared picture"></dialog>
</body>
</html>
`;

// The username field is there for password managers, which save and fill a username with the password.
const LOGIN_HTML = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex, nofollow">
<title>SkitchCraft admin</title>
<link rel="stylesheet" href="/admin/admin.css">
</head>
<body class="login">
<main>
  <form class="card login-card" method="post" action="/admin/login">
    <h1>SkitchCraft <span>admin</span></h1>
    <!--error-->
    <input class="visually-hidden" type="text" name="username" autocomplete="username" value="admin" readonly tabindex="-1" aria-hidden="true">
    <label for="password">Password</label>
    <input id="password" type="password" name="password" autocomplete="current-password" required autofocus>
    <button class="btn primary" type="submit">Log in</button>
  </form>
</main>
</body>
</html>
`;
