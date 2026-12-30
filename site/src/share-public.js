// Public addresses of SkitchCraft Cloud (issue #243). Every request passes here and reads the publication's status in
// D1 first, so a deleted, expired or removed picture answers 410 everywhere at once.
//   /s/<id>                  share page (permanent)          /@<namespace>/<slug>        share page (canonical)
//   /s/<id>.<ext>            raw file (permanent)            /@<namespace>/<slug>.<ext>  raw file (canonical)
//   /s/<id>/raw              302 to the raw file             /@<namespace>/<slug>/raw    302 to the raw file
//   /@<namespace>            profile: lists nothing in stage 1
// A picture with several languages (issue #258) has one page, which shows the version in the visitor's language; the
// version's own /s/<id> leads there, its file stays at /s/<id>.<ext>.
//   /s/<id>/report           the report form (GET), and its post (POST): works without script
//   /s/<id>.webp?w=640|1280|1920   a smaller copy for the page's srcset   /s/<id>.jpg?w=1200   the link preview picture
// The smaller copies (issue #287, package 2) are never views. Without them (no Cloudflare Images), they answer the
// rendition itself.
// A former namespace or slug answers 301 to the current one. Raw files are always the bytes (or a short text error),
// never HTML. Pages and raw files are `noindex`: sharing works without search engines (docs/decisions.md).
import { LANGUAGES, RTL } from "../public/locales/index.js";
import { addresses, cacheKey, limits, readSidecar, saveReport, thumbUrl } from "./share.js";
import { translator } from "./translate.js";
import { SCRIPT_TEXTS } from "../public/share-texts.js";
import { isNamespace, isPublicId, isSlug, networkOf } from "./share-ids.js";
import { FORMATS } from "./share-image.js";
import { wantsMarkdown } from "./agents.js";
import { PAGE_WIDTHS, VARIANTS, renderVariant, variantSize } from "./share-plans.js";

const DAY = 24 * 3600_000;
const now = (env) => (typeof env.NOW === "function" ? env.NOW() : Date.now());
const EXTS = { png: "png", jpg: "jpeg", jpeg: "jpeg", webp: "webp" };

/** What a public path names, or null. */
export function parseSharePath(pathname) {
  let m = /^\/s\/([^/.]+)(?:\.([A-Za-z]+)|\/(raw|report))?$/.exec(pathname);
  if (m) return isPublicId(m[1]) ? { kind: "id", id: m[1], ext: m[2]?.toLowerCase() ?? null, raw: m[3] === "raw", report: m[3] === "report" } : null;
  m = /^\/@([^/.]+)\/?$/.exec(pathname);
  if (m) return isNamespace(m[1]) ? { kind: "profile", namespace: m[1] } : null;
  m = /^\/@([^/.]+)\/([^/.]+)(?:\.([A-Za-z]+)|\/(raw))?$/.exec(pathname);
  if (m) return isNamespace(m[1]) && isSlug(m[2]) ? { kind: "slug", namespace: m[1], slug: m[2], ext: m[3]?.toLowerCase() ?? null, raw: Boolean(m[4]) } : null;
  return null;
}

export const isSharePath = (pathname) => pathname.startsWith("/s/") || pathname.startsWith("/@");

const FIELDS = `p.id, p.owner_id, p.public_id, p.slug, p.status, p.title, p.rendition_key, p.rendition_format, p.rendition_width,
  p.rendition_height, p.rendition_bytes, p.rendition_version, p.recipe, p.sidecar_key, p.traffic_day, p.hits_today, p.bytes_today, p.created_at, p.base_id, p.lang,
  o.namespace, o.state AS owner_state`;

/** The publication a path names: `{ row }`, `{ redirect }` (a former name), or null. */
async function resolve(env, path) {
  const db = env.SHARE_DB;
  if (path.kind === "id") {
    const row = await db.prepare(`SELECT ${FIELDS} FROM publications p JOIN owners o ON o.id = p.owner_id WHERE p.public_id = ?`).bind(path.id).first();
    return row ? { row } : null;
  }
  const row = await db.prepare(`SELECT ${FIELDS} FROM owners o JOIN publications p ON p.owner_id = o.id WHERE o.namespace = ? AND p.slug = ?`).bind(path.namespace, path.slug).first();
  if (row) return { row };
  // A former namespace, then a former slug: point to the current address.
  let owner = await db.prepare("SELECT id, namespace FROM owners WHERE namespace = ?").bind(path.namespace).first();
  if (!owner) owner = await db.prepare("SELECT o.id, o.namespace FROM namespace_aliases a JOIN owners o ON o.id = a.owner_id WHERE a.namespace = ?").bind(path.namespace).first();
  if (!owner) return null;
  const current = await db.prepare("SELECT slug FROM publications WHERE owner_id = ? AND slug = ?").bind(owner.id, path.slug).first()
    ?? await db.prepare("SELECT p.slug FROM slug_aliases a JOIN publications p ON p.id = a.publication_id WHERE a.owner_id = ? AND a.slug = ?").bind(owner.id, path.slug).first();
  if (!current) return null;
  return { redirect: `/@${owner.namespace}/${current.slug}` };
}

/** The main version of a version in another language, or null when it is gone. */
const mainOf = (env, row) => env.SHARE_DB.prepare(`SELECT ${FIELDS} FROM publications p JOIN owners o ON o.id = p.owner_id WHERE p.id = ? AND p.status = 'active'`).bind(row.base_id).first();

/** The version of `row` for a visitor who reads `lang` (issue #258): in that language, else in English, else the main one. */
async function versionFor(env, row, lang) {
  if (!row.lang || row.lang === lang) return row; // one language only, or the visitor's own
  const { results } = await env.SHARE_DB.prepare(`SELECT ${FIELDS} FROM publications p JOIN owners o ON o.id = p.owner_id WHERE p.base_id = ? AND p.status = 'active' AND p.lang IN (?, 'en') ORDER BY p.created_at DESC`).bind(row.id, lang).all();
  return results.find((v) => v.lang === lang) ?? (row.lang === "en" ? row : results[0] ?? row);
}

const isLive = (row) => row.status === "active" && row.owner_state === "active";
const today = (t) => new Date(t).toISOString().slice(0, 10);

/** Counts a view (a served GET of the page or the raw file) and moves the expiry 12 months ahead. */
export async function recordView(env, row, kind, bytes) {
  const t = now(env);
  const day = today(t);
  // the file of a version in another language keeps its main one alive, and counts there: that is what the owner sees
  if (row.base_id) {
    await env.SHARE_DB.prepare("UPDATE publications SET raw_hits = raw_hits + 1, last_viewed_at = ?, expires_at = ? WHERE id = ? AND status = 'active'").bind(t, t + limits(env).retentionDays * DAY, row.base_id).run();
  }
  return env.SHARE_DB.prepare(
    `UPDATE publications SET page_views = page_views + ?, raw_hits = raw_hits + ?, last_viewed_at = ?, expires_at = ?,
      hits_today = CASE WHEN traffic_day = ? THEN hits_today + 1 ELSE 1 END,
      bytes_today = CASE WHEN traffic_day = ? THEN bytes_today + ? ELSE ? END,
      traffic_day = ? WHERE id = ? AND status = 'active'`,
  ).bind(kind === "page" ? 1 : 0, kind === "raw" ? 1 : 0, t, t + limits(env).retentionDays * DAY, day, day, bytes, bytes, day, row.id).run();
}

/**
 * Link-preview robots (chat and social unfurls): they fetch a page or a file once when a link is pasted, and nobody
 * looks at it then. GitHub's image proxy (camo) is not one: it fetches when people read the page.
 */
const PREVIEW_BOTS = /slackbot|twitterbot|facebookexternalhit|facebookcatalog|discordbot|whatsapp|telegrambot|linkedinbot|skypeuripreview|microsoftpreview|redditbot|pinterest|embedly|iframely|vkshare|mastodon|bluesky|cardyb|applebot|googlebot|bingbot|bingpreview|yandex|duckduckbot|baiduspider|mattermost|rocket\.chat|zulip|snapchat|viber|kakaotalk|google-pagerenderer|quora link preview|tumblr|bitlybot|preview/i;
export const isPreviewBot = (request) => PREVIEW_BOTS.test(request.headers.get("User-Agent") ?? "");

/**
 * Counts a view unless it is the owner's own (5.3 F, "views people can trust"): a browser signed in to the owner's web
 * library (its session cookie) is not counted, nor is a link-preview robot. The check runs after the answer, and only when that cookie is sent.
 */
function countView(request, env, ctx, row, kind, bytes) {
  if (isPreviewBot(request)) return;
  later(ctx, (async () => {
    if ((request.headers.get("Cookie") ?? "").includes("__Host-sc_library=")) {
      const { sessionOf } = await import("./library.js");
      if ((await sessionOf(request, env))?.owner.id === row.owner_id) return;
    }
    await recordView(env, row, kind, bytes);
  })());
}

function later(ctx, promise) {
  const safe = promise.catch((e) => console.error("share view count failed", e?.name));
  if (ctx?.waitUntil) ctx.waitUntil(safe);
}

const RAW_HEADERS = {
  "X-Content-Type-Options": "nosniff",
  "Content-Security-Policy": "default-src 'none'; sandbox",
  "Access-Control-Allow-Origin": "*",
  "Cross-Origin-Resource-Policy": "cross-origin",
  "X-Robots-Tag": "noindex",
  "Referrer-Policy": "no-referrer",
};

function text(status, body, headers = {}) {
  return new Response(body, { status, headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store", ...RAW_HEADERS, ...headers } });
}

/** The bytes of a publication's rendition (from the cache, else R2), or null. */
export async function renditionBytes(env, ctx, row) {
  const key = new Request(cacheKey(row));
  const cache = typeof caches !== "undefined" ? caches.default : null;
  const hit = cache ? await cache.match(key) : null;
  if (hit) return new Uint8Array(await hit.arrayBuffer());
  const object = await env.SHARE.get(row.rendition_key);
  if (!object) return null;
  const bytes = new Uint8Array(await object.arrayBuffer());
  if (cache) later(ctx, cache.put(key, new Response(bytes, { headers: { "Cache-Control": "public, max-age=604800" } })));
  return bytes;
}

/**
 * A smaller copy of a publication's rendition (`VARIANTS` of src/share-plans.js; `row` has the rendition fields), from
 * the edge cache or made by Cloudflare Images: `{ bytes, format, width, height, variant: true }`. Without Images, or
 * when it fails, the rendition itself (`variant: false`). Null when the file is missing.
 */
export async function variantBytes(env, ctx, row, name) {
  const variant = VARIANTS[name];
  const plain = async () => {
    const bytes = await renditionBytes(env, ctx, row);
    return bytes && { bytes, format: row.rendition_format, width: row.rendition_width, height: row.rendition_height, variant: false };
  };
  if (!env.IMAGES || !variant) return plain();
  const key = new Request(`${cacheKey(row)}/${name}`);
  const cache = typeof caches !== "undefined" ? caches.default : null;
  const hit = cache ? await cache.match(key) : null;
  if (hit) return { bytes: new Uint8Array(await hit.arrayBuffer()), format: variant.format, ...variantSize(row.rendition_width, row.rendition_height, variant), variant: true };
  const source = await renditionBytes(env, ctx, row);
  if (!source) return null;
  try {
    const out = await renderVariant(env, { format: row.rendition_format, width: row.rendition_width, height: row.rendition_height, bytes: source }, variant);
    if (cache) later(ctx, cache.put(key, new Response(out.bytes, { headers: { "Cache-Control": "public, max-age=2592000" } })));
    return { ...out, variant: true };
  } catch (error) {
    console.error("share variant failed", name, error?.name, String(error?.message).slice(0, 80));
    return { bytes: source, format: row.rendition_format, width: row.rendition_width, height: row.rendition_height, variant: false };
  }
}

/** The variant a rendition address names (`/s/<id>.webp?w=640`, `/s/<id>.jpg?w=1200`), or null. */
export function variantOf(ext, w) {
  if (ext === "webp" && PAGE_WIDTHS.map(String).includes(w)) return `w${w}`;
  if (ext === "jpg" && w === "1200") return "preview";
  return null;
}

/** The address of a variant (the permanent form, so that a new title never moves it). */
export function variantUrl(origin, row, name) {
  return name === "preview" ? `${origin}/s/${row.public_id}.jpg?w=1200` : `${origin}/s/${row.public_id}.webp?w=${name.slice(1)}`;
}

/** A 429 when the publication has used its daily traffic (pages and file together), or null. */
function overDailyCeiling(env, row) {
  const wait = dailyWait(env, row);
  return wait === null ? null : text(429, "Too many requests for this picture today\n", { "Retry-After": String(wait) });
}

/** The seconds until a publication's daily traffic starts again (the next UTC day), or null when it is under it. */
function dailyWait(env, row) {
  const L = limits(env);
  const t = now(env);
  if (row.traffic_day === today(t) && (row.hits_today >= L.publicationDailyHits || row.bytes_today >= L.publicationDailyBytes)) return Math.ceil((DAY - (t % DAY)) / 1000);
  return null;
}

async function serveRaw(request, env, ctx, row, canonicalPage) {
  if (request.method !== "GET" && request.method !== "HEAD") return text(405, "Method not allowed\n", { Allow: "GET, HEAD" });
  const over = overDailyCeiling(env, row);
  if (over) return over;
  const format = FORMATS[row.rendition_format];
  const etag = `"${row.rendition_version}"`;
  const headers = {
    ...RAW_HEADERS,
    "Content-Type": format.mime,
    "Cache-Control": "public, max-age=300",
    ETag: etag,
    "Content-Disposition": `inline; filename="${row.slug}.${format.ext}"`,
    Link: `<${canonicalPage}>; rel="canonical"`,
  };
  const matches = (request.headers.get("If-None-Match") ?? "").split(",").some((v) => v.trim() === etag || v.trim() === `W/${etag}`);
  if (matches) {
    if (request.method === "GET") countView(request, env, ctx, row, "raw", 0);
    return new Response(null, { status: 304, headers });
  }
  if (request.method === "HEAD") return new Response(null, { status: 200, headers: { ...headers, "Content-Length": String(row.rendition_bytes) } });
  const bytes = await renditionBytes(env, ctx, row);
  if (!bytes) {
    console.error("share rendition missing");
    return text(404, "Not found\n");
  }
  countView(request, env, ctx, row, "raw", bytes.length);
  return new Response(bytes, { status: 200, headers: { ...headers, "Content-Length": String(bytes.length) } });
}

/** A smaller copy for the page or a link preview: never a view, never moves the expiry. */
async function serveVariant(request, env, ctx, row, name, canonicalPage) {
  const over = overDailyCeiling(env, row);
  if (over) return over;
  const etag = env.IMAGES ? `"${row.rendition_version}-${name}"` : `"${row.rendition_version}"`;
  const headers = { ...RAW_HEADERS, "Cache-Control": "public, max-age=300", ETag: etag, Link: `<${canonicalPage}>; rel="canonical"` };
  const matches = (request.headers.get("If-None-Match") ?? "").split(",").some((v) => v.trim() === etag || v.trim() === `W/${etag}`);
  if (matches) return new Response(null, { status: 304, headers });
  const out = await variantBytes(env, ctx, row, name);
  if (!out) {
    console.error("share rendition missing");
    return text(404, "Not found\n");
  }
  const format = FORMATS[out.format];
  Object.assign(headers, {
    "Content-Type": format.mime,
    "Content-Length": String(out.bytes.length),
    "Content-Disposition": `inline; filename="${row.slug}-${name}.${format.ext}"`,
  });
  // Cloudflare Images failed: the rendition itself, for a short time and under its own ETag.
  if (env.IMAGES && !out.variant) Object.assign(headers, { "Cache-Control": "public, max-age=60", ETag: `"${row.rendition_version}"` });
  return new Response(request.method === "HEAD" ? null : out.bytes, { status: 200, headers });
}

/** The page's language: ?lang= (picked in the header), else the first of Accept-Language that the site speaks. */
export function pageLanguage(request) {
  const codes = new Set(LANGUAGES.map((l) => l.code));
  const picked = new URL(request.url).searchParams.get("lang");
  if (codes.has(picked)) return picked;
  for (const part of (request.headers.get("Accept-Language") ?? "").split(",")) {
    const tag = part.split(";")[0].trim().toLowerCase();
    const code = tag.split("-")[0];
    if (codes.has(code)) return code;
  }
  return "en";
}

export const escapeHtml = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

const PAGE_CSP = "default-src 'none'; img-src 'self'; style-src 'self'; script-src 'self'; connect-src 'self'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'";

export function htmlResponse(status, body, request, extra = {}) {
  return new Response(request.method === "HEAD" ? null : body, {
    status,
    headers: {
      "Content-Type": "text/html; charset=utf-8",
      "Cache-Control": "public, max-age=60",
      "X-Robots-Tag": "noindex",
      "X-Content-Type-Options": "nosniff",
      "Referrer-Policy": "strict-origin-when-cross-origin",
      "Content-Security-Policy": PAGE_CSP,
      Vary: "Accept, Accept-Language",
      ...extra,
    },
  });
}

/** The page of the web library and the account pages (public/share.css). */
export function shell(lang, head, body, scripts = ["/share.js"]) {
  return `<!doctype html>
<html lang="${lang}"${RTL.has(lang) ? ' dir="rtl"' : ""}>
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<link rel="icon" href="/img/icon.png">
<link rel="stylesheet" href="/share.css">
${head}
</head>
<body>
<header class="sc-top"><a class="sc-brand" href="/"><img src="/img/icon.png" alt="" width="28" height="28"> SkitchCraft</a></header>
<main class="sc-main">
${body}
</main>
${scripts.map((src) => `<script type="module" src="${src}"></script>`).join("\n")}
</body>
</html>
`;
}

// ---- the share page and its error pages (issue #287 §3.4; docs/mockups/cloud/share-page.html, error-pages.html) ----
// Written in the visitor's language by the Worker, complete without script. The script (public/share-page.js) adds
// the copy buttons, the menu, the full-screen viewer, the owner bar and the 429 countdown; it reads its texts from
// the JSON block of the page (`sp-data`), so it never loads a locale file.

/** The JSON of the page's script: its texts in the page's language, and what it works on. `<` never closes the block. */
function pageData(t, data = {}) {
  const strings = Object.fromEntries(SCRIPT_TEXTS.map((s) => [s, t(s)]));
  return JSON.stringify({ ...data, strings }).replace(/</g, "\\u003c");
}

export const localPath = (lang, path) => (lang === "en" ? path : `/${lang}${path}`);

// The home page's links, then its header controls (public/share-header.js).
const SECTIONS = [["/#capture", "Features"], ["/compare", "Compare"], ["/changelog", "Changelog"], ["/faq", "FAQ"]];
const SVG = (cls, path) => `<svg class="${cls}" viewBox="0 0 24 24" aria-hidden="true">${path}</svg>`;

function headerBlock(t, lang) {
  const home = localPath(lang, "/");
  const e = (s) => escapeHtml(t(s));
  return `<header class="sp-top">
<a class="sp-brand" href="${home}"><img src="/img/icon.png" alt="" width="32" height="32"><bdi dir="ltr">SkitchCraft <span class="sp-cloud">Cloud</span></bdi></a>
<nav class="sp-nav" id="sp-nav" aria-label="${e("Sections")}">${SECTIONS.map(([path, label]) => `<a href="${localPath(lang, path)}">${e(label)}</a>`).join("")}</nav>
<label class="sp-lang" data-code="${lang}">${SVG("sp-globe", '<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c2.5 2.6 3.8 5.6 3.8 9s-1.3 6.4-3.8 9c-2.5-2.6-3.8-5.6-3.8-9S9.5 5.6 12 3z"/>')}
<select aria-label="${e("Language")}" autocomplete="off" data-lang-pick>${LANGUAGES.map((l) => `<option value="${l.code}" lang="${l.code}"${l.code === lang ? " selected" : ""}>${l.name}</option>`).join("")}</select></label>
<button class="sp-theme" type="button" role="switch" aria-checked="false" aria-label="${e("Dark mode")}" data-theme-toggle>${SVG("sp-sun", '<circle cx="12" cy="12" r="4.2"/><path d="M12 2.8v2.4M12 18.8v2.4M2.8 12h2.4M18.8 12h2.4M5.5 5.5l1.7 1.7M16.8 16.8l1.7 1.7M5.5 18.5l1.7-1.7M16.8 7.2l1.7-1.7"/>')}${SVG("sp-moon", '<path d="M19.5 14.6A8 8 0 0 1 9.4 4.5a8 8 0 1 0 10.1 10.1z"/>')}</button>
<a class="sp-get" href="${home}#download">${e("Download")}</a>
<button class="sp-burger" type="button" aria-label="${e("Menu")}" aria-expanded="false" aria-controls="sp-nav" data-menu>${SVG("sp-bars", '<path d="M4 7h16M4 12h16M4 17h16"/>')}</button>
</header>`;
}

/** The page of a share address: the cloud tokens, a header, the body, a footer with the report link, the script. */
function sharePageShell(lang, t, { head, body, data = {}, report = null, script = true }) {
  return `<!doctype html>
<html lang="${lang}"${RTL.has(lang) ? ' dir="rtl"' : ""}>
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<meta name="color-scheme" content="light dark">
<link rel="icon" href="/img/icon.png">
<link rel="stylesheet" href="/cloud-tokens.css">
<link rel="stylesheet" href="/share-page.css">
<script src="/share-header.js"></script>
${head}
</head>
<body class="sp">
<a class="sp-skip" href="#sp-main">${escapeHtml(t("Skip to content"))}</a>
${headerBlock(t, lang)}
${body}
<footer class="sp-foot"><div class="sp-wrap">
${report ? `<span>${escapeHtml(t("Anyone with the link can see this picture."))}</span>` : ""}<span class="sp-grow"></span>
${report ? `<a href="${escapeHtml(report)}">${escapeHtml(t("Report"))}</a>` : ""}<a href="${localPath(lang, "/privacy")}">${escapeHtml(t("Privacy policy"))}</a><span>© 2026 SkitchCraft</span>
</div></footer>
${script ? `<script type="application/json" id="sp-data">${pageData(t, data)}</script>
<script type="module" src="/share-page.js"></script>` : ""}
</body>
</html>
`;
}

/**
 * "Made with SkitchCraft": on every share page (a Pro owner's included) and, smaller, on the 404 and 410 pages. The
 * three systems are links without script; the script puts the visitor's own first, as the home page does.
 */
function madeBlock(t, lang, { small = false } = {}) {
  const get = (os, href, label) => `<a class="sp-btn sp-secondary" data-os="${os}" href="${href}">${escapeHtml(t(label))}</a>`;
  return `<section class="sp-made${small ? " sp-made-small" : ""}" id="made" aria-labelledby="made-t">
<h2 id="made-t"><img src="/img/icon.png" alt="" width="32" height="32"><span>${escapeHtml(t("Made with SkitchCraft"))}</span></h2>
<p>${escapeHtml(t("Free screenshot annotation for macOS, Windows and Linux. Capture, point at what matters, hide what is private, and share a link in one click."))}</p>
<div class="sp-row" data-get>${get("macos", "/download/macos?src=share", "Download for macOS")}${get("windows", "/download/windows?src=share", "Download for Windows")}${get("linux", `${localPath(lang, "/linux")}?src=share`, "Download for Linux")}</div>
<p class="sp-other"><a href="${localPath(lang, "/")}">${escapeHtml(t(small ? "Get SkitchCraft" : "Other systems"))}</a></p>
</section>`;
}

/** "3 days ago", "yesterday", "1 minute ago" in the page's language. */
export function agoText(then, t, lang) {
  const rtf = new Intl.RelativeTimeFormat(lang, { numeric: "auto" });
  const s = Math.max(0, Math.round((t - then) / 1000));
  // Under a minute reads as "1 minute ago": "Shared now" is awkward in several languages.
  if (s < 3600) return rtf.format(-Math.max(1, Math.floor(s / 60)), "minute");
  if (s < 86400) return rtf.format(-Math.floor(s / 3600), "hour");
  if (s < 30 * 86400) return rtf.format(-Math.floor(s / 86400), "day");
  if (s < 365 * 86400) return rtf.format(-Math.floor(s / (30 * 86400)), "month");
  return rtf.format(-Math.floor(s / (365 * 86400)), "year");
}

/** A file size with its unit in the page's language. */
export function sizeText(bytes, lang) {
  const units = ["byte", "kilobyte", "megabyte", "gigabyte"];
  let v = bytes, i = 0;
  while (v >= 1024 && i < units.length - 1) { v /= 1024; i++; }
  return new Intl.NumberFormat(lang, { style: "unit", unit: units[i], unitDisplay: "short", maximumFractionDigits: i < 2 ? 0 : 1 }).format(v);
}

/** A wait in the page's language ("45 seconds", "12 minutes", "3 hours"), rounded up. */
export function waitText(seconds, lang) {
  const [n, unit] = seconds < 60 ? [Math.max(1, Math.ceil(seconds)), "second"] : seconds < 3600 ? [Math.ceil(seconds / 60), "minute"] : [Math.ceil(seconds / 3600), "hour"];
  return new Intl.NumberFormat(lang, { style: "unit", unit, unitDisplay: "long" }).format(n);
}

// The words of the alternative text, by annotation kind (src/share.js SIDECAR_KINDS); "generic" is a newer app's kind.
const KIND_WORDS = {
  arrow: "arrow", rect: "rectangle", ellipse: "ellipse", triangle: "triangle", marker: "numbered marker", stamp: "stamp", emoji: "emoji",
  highlight: "highlight", highlighter: "highlight", redaction: "hidden area", pen: "drawing", image: "inserted picture",
};
const MAX_NOTES = 6;
const MAX_NOTE = 100;

/**
 * The picture's alternative text, from its annotations (the sidecar, already cut to what the picture shows): each
 * note's text, then each other kind once ("Picture with annotations: note “fix this margin”, arrow and rectangle").
 * Nothing about a hidden area but that it is there. `fallback` when there is no annotation.
 */
export function altText(sidecar, t, lang, fallback) {
  const parts = [];
  const kinds = new Set();
  let notes = 0;
  for (const a of sidecar?.annotations ?? []) {
    const raw = a.kind === "redaction" || a.kind === "emoji" ? "" : typeof a.text === "string" && a.text.trim() ? a.text : typeof a.label === "string" ? a.label : "";
    const text = raw.replace(/\s+/g, " ").trim();
    if (text && (a.kind === "text" || a.kind === "stamp" || a.kind === "generic")) {
      if (notes++ < MAX_NOTES) parts.push(t("note “{text}”", { text: [...text].length > MAX_NOTE ? `${[...text].slice(0, MAX_NOTE - 1).join("")}…` : text }));
      continue;
    }
    const word = KIND_WORDS[a.kind] ?? (a.kind === "text" ? null : "annotation");
    if (word && !kinds.has(word)) {
      kinds.add(word);
      parts.push(t(word));
    }
  }
  if (!parts.length) return fallback;
  let list;
  try {
    list = new Intl.ListFormat(lang, { style: "long", type: "conjunction" }).format(parts);
  } catch {
    list = parts.join(", ");
  }
  return t("Picture with annotations: {list}", { list });
}

/** The annotations of a publication (its sidecar, edge-cached; it never changes), or null. Never throws. */
async function annotationsOf(env, ctx, row) {
  if (!row.sidecar_key) return null;
  try {
    const key = new Request(`https://share-cache.skitchcraft.invalid/${row.sidecar_key}`);
    const cache = typeof caches !== "undefined" ? caches.default : null;
    const hit = cache ? await cache.match(key) : null;
    if (hit) return readSidecar(await hit.text());
    const object = await env.SHARE.get(row.sidecar_key);
    if (!object) return null;
    const stored = await object.text();
    if (cache) later(ctx, cache.put(key, new Response(stored, { headers: { "Cache-Control": "public, max-age=2592000" } })));
    return readSidecar(stored);
  } catch (error) {
    console.error("share sidecar read failed", error?.name);
    return null;
  }
}

/** The width the share page's picture takes: its stage (`.sp-stage` in public/share-page.css). */
const PAGE_SIZES = "(max-width: 1132px) calc(100vw - 32px), 1100px";

const ICON = {
  link: '<svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M10 13a5 5 0 0 0 7.5.5l3-3a5 5 0 0 0-7-7l-1.7 1.7"/><path d="M14 11a5 5 0 0 0-7.5-.5l-3 3a5 5 0 0 0 7 7l1.7-1.7"/></svg>',
  down: '<svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 4v12"/><path d="m7 11 5 5 5-5"/><path d="M5 20h14"/></svg>',
  chev: '<svg aria-hidden="true" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="m6 9 6 6 6-6"/></svg>',
  zoom: '<svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5M11 8v6M8 11h6"/></svg>',
};

/** The address of the file shown: a version in another language has only the permanent one. */
const rawUrlOf = (origin, row, version) => (version === row ? addresses(origin, row).raw_url : addresses(origin, version).permanent_raw_url);

/**
 * The share page: the picture first, fitted on a neutral canvas (no script needed; a click opens the file, or the
 * full-screen viewer with script), its title, when it was shared and its size, "Copy link" and "Download", the other
 * ways to use it, "Made with SkitchCraft", and a footer with the report link. With `renditions` (Cloudflare Images is
 * bound), the picture comes in smaller copies (`srcset`; the default `src` is at most 1280 px wide, so no phone loads
 * the full file) and the link preview is a JPEG of at most 1200 px. `t`: the page language's translations; `alt`: the
 * alternative text (from the annotations); `now`: the time, for "Shared 3 days ago"; `version`: the version of the picture
 * in the visitor's language, when it has several (issue #258).
 */
export function renderSharePage(row, origin, lang, { renditions = false, t = (s, v = {}) => Object.entries(v).reduce((o, [k, x]) => o.split(`{${k}}`).join(String(x)), s), alt = null, now: time = Date.now(), version = row } = {}) {
  // the page is the main version's; the picture on it, and what copies or downloads the picture, `version`'s
  const a = { url: addresses(origin, row).url, permanent_url: addresses(origin, row).permanent_url, raw_url: rawUrlOf(origin, row, version) };
  const widths = renditions ? PAGE_WIDTHS.filter((w) => w < version.rendition_width) : [];
  const fallback = widths.filter((w) => w <= 1280).at(-1);
  const src = fallback ? variantUrl(origin, version, `w${fallback}`) : a.raw_url;
  const srcset = widths.length ? ` srcset="${[...widths.map((w) => `${variantUrl(origin, version, `w${w}`)} ${w}w`), `${a.raw_url} ${version.rendition_width}w`].join(", ")}" sizes="${PAGE_SIZES}"` : "";
  const preview = renditions
    ? { url: variantUrl(origin, version, "preview"), mime: "image/jpeg", ...variantSize(version.rendition_width, version.rendition_height, VARIANTS.preview) }
    : { url: a.raw_url, mime: FORMATS[version.rendition_format].mime, width: version.rendition_width, height: version.rendition_height };
  const title = row.title || "";
  const named = title || t("Shared with SkitchCraft");
  const altText = alt || title || t("Shared picture");
  const markdown = `[![${title.replace(/[[\]]/g, "")}](${a.raw_url})](${a.url})`;
  const html = `<a href="${a.url}"><img src="${a.raw_url}" alt="${escapeHtml(altText)}" width="${version.rendition_width}" height="${version.rendition_height}"></a>`;
  const command = `curl -fsSLO ${a.raw_url}`;
  const format = FORMATS[version.rendition_format];
  const download = `${row.slug}.${format.ext}`;
  const oembed = `${origin}/api/share/oembed?url=${encodeURIComponent(a.url)}`;
  const description = t("Annotated with SkitchCraft");
  const head = `<title>${escapeHtml(title ? `${title} · SkitchCraft` : named)}</title>
<link rel="canonical" href="${a.url}">
<link rel="alternate" type="application/json+oembed" href="${escapeHtml(oembed)}" title="${escapeHtml(altText)}">
<link rel="alternate" type="text/markdown" href="${a.permanent_url}">
<meta name="description" content="${escapeHtml(description)}">
<meta property="og:type" content="website">
<meta property="og:site_name" content="SkitchCraft">
<meta property="og:title" content="${escapeHtml(named)}">
<meta property="og:description" content="${escapeHtml(description)}">
<meta property="og:url" content="${a.url}">
<meta property="og:image" content="${escapeHtml(preview.url)}">
<meta property="og:image:type" content="${preview.mime}">
<meta property="og:image:width" content="${preview.width}">
<meta property="og:image:height" content="${preview.height}">
<meta property="og:image:alt" content="${escapeHtml(altText)}">
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:title" content="${escapeHtml(named)}">
<meta name="twitter:image" content="${escapeHtml(preview.url)}">
<meta name="twitter:image:alt" content="${escapeHtml(altText)}">`;
  const copyItem = (label, value) => `<button type="button" role="menuitem" data-copy="${escapeHtml(value)}"><span>${escapeHtml(t(label))}</span><code>${escapeHtml(value)}</code></button>`;
  const field = (label, value, rows = 1) => `<label><span>${escapeHtml(t(label))}</span><textarea readonly rows="${rows}">${escapeHtml(value)}</textarea></label>`;
  const body = `<section class="sp-owner" id="sp-owner" aria-label="${escapeHtml(t("Your picture"))}" hidden></section>
<main id="sp-main" tabindex="-1">
<div class="sp-stage">
<a href="${a.raw_url}"><img class="sc-picture" src="${escapeHtml(src)}"${srcset} alt="${escapeHtml(altText)}" width="${version.rendition_width}" height="${version.rendition_height}"></a>
<span class="sp-zoom" aria-hidden="true" hidden>${ICON.zoom}</span>
<span class="sp-vh" id="sp-zoom-d">${escapeHtml(t("Opens the picture full screen"))}</span>
</div>
<div class="sp-wrap sp-info">
<div class="sp-titleblock">
<h1 class="sp-title" id="sp-title">${escapeHtml(title || t("Shared picture"))}</h1>
<p class="sp-facts"><span>${escapeHtml(t("Shared {ago}", { ago: agoText(row.created_at, time, lang) }))}</span><span class="sp-sep" aria-hidden="true">·</span><bdi dir="ltr">${version.rendition_width} × ${version.rendition_height}</bdi><span class="sp-sep" aria-hidden="true">·</span><span>${escapeHtml(sizeText(version.rendition_bytes, lang))}</span></p>
</div>
<div class="sp-acts" data-acts hidden>
<div class="sp-row">
<button type="button" class="sp-btn sp-primary" data-copy="${escapeHtml(a.url)}" data-copy-main>${ICON.link}<span>${escapeHtml(t("Copy link"))}</span></button>
<a class="sp-btn sp-secondary" href="${a.raw_url}" download="${escapeHtml(download)}">${ICON.down}<span>${escapeHtml(t("Download"))}</span></a>
<button type="button" class="sp-btn sp-quiet" id="sp-more" aria-haspopup="menu" aria-expanded="false" aria-controls="sp-menu"><span>${escapeHtml(t("More ways to use it"))}</span>${ICON.chev}</button>
</div>
<div class="sp-menu" role="menu" id="sp-menu" aria-labelledby="sp-more" hidden>
${copyItem("Copy image link", a.raw_url)}
${copyItem("Copy Markdown", markdown)}
${copyItem("Copy HTML", html)}
${copyItem("Copy command line", command)}
</div>
<p class="sp-vh" role="status" data-live></p>
</div>
<div class="sp-fallback" data-fallback>
<div class="sp-row"><a class="sp-btn sp-primary" href="${a.raw_url}" download="${escapeHtml(download)}">${ICON.down}<span>${escapeHtml(t("Download"))}</span></a><a class="sp-btn sp-secondary" href="${a.raw_url}"><span>${escapeHtml(t("Image link"))}</span></a></div>
<details class="sp-embed"><summary>${escapeHtml(t("More ways to use it"))}</summary>
${field("Image link", a.raw_url)}
${field("Markdown", markdown, 2)}
${field("HTML", html, 3)}
${field("Command line", command)}
</details>
</div>
</div>
<div class="sp-wrap">${madeBlock(t, lang)}</div>
</main>`;
  return sharePageShell(lang, t, {
    head,
    body,
    report: `/s/${row.public_id}/report`,
    data: { page: "share", id: row.public_id, title: named, url: a.url, raw: a.raw_url },
  });
}

/** A status page: an icon, a heading, its lines, one next step, the code in small (for people who report a problem). */
function statusPage(lang, t, { title, icon = "", tone = "", lines = [], strong = "", action = "", code, made = false, live = false, data = null }) {
  const body = `<main id="sp-main" tabindex="-1">
<div class="sp-status"${live ? ' role="status"' : ""}>
<span class="sp-eic${tone ? ` sp-${tone}` : ""}" aria-hidden="true">${icon}</span>
<h1>${escapeHtml(title)}</h1>
${lines.map((l) => `<p>${escapeHtml(l)}</p>`).join("\n")}
${strong ? `<p><b>${escapeHtml(strong)}</b></p>` : ""}
${action}
${code ? `<span class="sp-code">${code}</span>` : ""}
</div>
${made ? `<div class="sp-wrap">${madeBlock(t, lang, { small: true })}</div>` : ""}
${data ? '<p class="sp-vh" role="status" data-live></p>' : ""}
</main>`;
  return sharePageShell(lang, t, { head: `<title>${escapeHtml(title)} · SkitchCraft</title>`, body, data: data ?? {}, script: Boolean(data) });
}

const BIG = (path) => `<svg width="40" height="40" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${path}</svg>`;
const BIG_ICONS = {
  trash: BIG('<path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3"/>'),
  clock: BIG('<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>'),
  alert: BIG('<path d="M12 3 2 21h20L12 3z"/><path d="M12 10v5M12 18v.01"/>'),
  search: BIG('<circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/>'),
  cloud: BIG('<path d="M7 18h10a4 4 0 0 0 .5-8 6 6 0 0 0-11.5 1.5A3.3 3.3 0 0 0 7 18z"/>'),
  check: BIG('<circle cx="12" cy="12" r="9"/><path d="m8 12 3 3 5-6"/>'),
  retry: '<svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M20 11a8 8 0 1 0-2.3 5.7"/><path d="M20 4v7h-7"/></svg>',
};

/**
 * 410: deleted by its owner, expired, or removed (a moderator, or a suspended owner). Never the title: the owner deleted
 * it, so its title is gone too.
 */
async function gonePage(request, env, lang, why) {
  const t = await translator(lang);
  const months = Math.round(limits(env).retentionDays / 30.4);
  const pages = {
    deleted: { title: t("This picture was deleted"), icon: BIG_ICONS.trash, lines: [t("Its owner deleted it, so this link will not work again.")], strong: t("Ask the person who sent you the link for a new one."), made: true },
    expired: { title: t("This link expired"), icon: BIG_ICONS.clock, lines: [t("Nobody viewed it for {months} months, so the picture was deleted.", { months: new Intl.NumberFormat(lang).format(months) })], strong: t("Ask the person who sent you the link for a new one."), made: true },
    removed: { title: t("This picture was removed"), icon: BIG_ICONS.alert, tone: "warn", lines: [t("It broke the rules of SkitchCraft Cloud and was taken down after a report.")], action: `<div class="sp-row sp-center"><a class="sp-btn sp-secondary" href="${localPath(lang, "/cloud")}#rules">${escapeHtml(t("Read the rules"))}</a></div>` },
  };
  return htmlResponse(410, statusPage(lang, t, { ...pages[why], code: 410 }), request, { "Cache-Control": "public, max-age=60" });
}

/** Why a publication is gone: its status, or its owner's (a suspended owner's pictures read as removed). */
function goneReason(row) {
  if (row.owner_state && row.owner_state !== "active") return row.owner_state === "suspended" ? "removed" : "deleted";
  return row.status === "expired" ? "expired" : row.status === "removed" ? "removed" : "deleted";
}

/** 404 at a share address: no picture there. */
async function notFoundPage(request, lang) {
  const t = await translator(lang);
  return htmlResponse(404, statusPage(lang, t, {
    title: t("There is no picture at this address"), icon: BIG_ICONS.search, lines: [t("Check the link: a letter may be missing or wrong.")],
    action: `<div class="sp-row sp-center"><a class="sp-btn sp-primary" href="${localPath(lang, "/")}">${escapeHtml(t("Go to the home page"))}</a></div>`, code: 404, made: true,
  }), request, { "Cache-Control": "public, max-age=60" });
}

/** 429 on the page: the wait from Retry-After, counted down by the script; without it "Try again" is a plain link. */
async function slowPage(request, lang, seconds, retryUrl, lines) {
  const t = await translator(lang);
  return htmlResponse(429, statusPage(lang, t, {
    title: t("Too many requests"), icon: BIG_ICONS.clock, tone: "warn",
    lines: lines ?? [t("This picture was opened very often in a short time. Wait a moment, then try again.")],
    action: `<div class="sp-row sp-center"><a class="sp-btn sp-primary" href="${escapeHtml(retryUrl)}" data-retry data-wait="${seconds}">${BIG_ICONS.retry}<span>${escapeHtml(t("Try again in {wait}", { wait: waitText(seconds, lang) }))}</span></a></div>`,
    code: 429, data: { page: "wait", wait: seconds, lang },
  }), request, { "Cache-Control": "no-store", "Retry-After": String(seconds) });
}

/** 503 on a page: the service could not answer. */
async function downPage(request, lang) {
  const t = await translator(lang);
  return htmlResponse(503, statusPage(lang, t, {
    title: t("SkitchCraft Cloud is unavailable for a moment"), icon: BIG_ICONS.cloud, tone: "danger",
    lines: [t("The picture is safe and its link still works. We are on it: try again in a few minutes.")],
    action: `<div class="sp-row sp-center"><a class="sp-btn sp-primary" href="${escapeHtml(new URL(request.url).pathname)}">${BIG_ICONS.retry}<span>${escapeHtml(t("Try again"))}</span></a></div>`,
    code: 503,
  }), request, { "Cache-Control": "no-store", "Retry-After": "60" });
}

// The reasons of the report form, as stored (src/share.js REPORT_REASONS).
const REPORT_CHOICES = [
  ["privacy", "It shows private information about me"],
  ["illegal", "It is illegal or abusive"],
  ["copyright", "It infringes my rights (copyright, trademark)"],
  ["other", "Something else"],
];

/** /s/<id>/report: the report form, a plain form post (no script needed). */
function reportPage(row, origin, lang, t, thumb) {
  const back = `/s/${row.public_id}`;
  const body = `<main id="sp-main" tabindex="-1">
<form class="sp-report" method="post" action="/s/${row.public_id}/report">
<h1>${escapeHtml(t("Report this picture"))}</h1>
<div class="sp-thumbline"><img src="${escapeHtml(thumb)}" alt="" width="72" height="${Math.max(1, Math.round((72 * row.rendition_height) / row.rendition_width))}"><div><b>${escapeHtml(row.title || t("Shared picture"))}</b><br><bdi dir="ltr" class="sp-muted">${escapeHtml(`${origin}/s/${row.public_id}`.replace(/^https?:\/\//, ""))}</bdi></div></div>
<fieldset>
<legend>${escapeHtml(t("What is wrong with it?"))}</legend>
${REPORT_CHOICES.map(([value, label], i) => `<label class="sp-opt"><input type="radio" name="reason" value="${value}"${i === 0 ? " checked" : ""}><span>${escapeHtml(t(label))}</span></label>`).join("\n")}
</fieldset>
<div class="sp-field"><label for="rp-d">${escapeHtml(t("Tell us more (optional)"))}</label><textarea id="rp-d" name="message" rows="3" maxlength="2000"></textarea></div>
<div class="sp-field"><label for="rp-e">${escapeHtml(t("Your e-mail address (optional, for our answer)"))}</label><input id="rp-e" type="email" name="email" maxlength="254" autocomplete="email"></div>
<div class="sp-row"><button type="submit" class="sp-btn sp-primary">${escapeHtml(t("Send the report"))}</button><a class="sp-btn sp-quiet" href="${back}">${escapeHtml(t("Back to the picture"))}</a></div>
</form>
</main>`;
  return sharePageShell(lang, t, { head: `<title>${escapeHtml(t("Report this picture"))} · SkitchCraft</title>`, body, script: false });
}

/** GET and POST /s/<id>/report. */
async function handleReportPage(request, env, ctx, row, lang) {
  const t = await translator(lang);
  const url = new URL(request.url);
  if (request.method === "POST") {
    const text = await request.text();
    if (text.length > 8192) return new Response(null, { status: 413 });
    const form = new URLSearchParams(text);
    const saved = await saveReport(request, env, { id: row.public_id, reason: form.get("reason"), message: form.get("message") ?? "", email: form.get("email") ?? "" });
    if (saved === "rate_limited") return slowPage(request, lang, 3600, `/s/${row.public_id}/report`, [t("You sent many reports in a short time. Try again later.")]);
    if (saved === "not_found") return notFoundPage(request, lang);
    return htmlResponse(200, statusPage(lang, t, {
      title: t("Thank you, we got your report"), icon: BIG_ICONS.check, tone: "ok", live: true,
      lines: [t("We look at every report. Pictures that are illegal or abusive are removed.")],
      action: `<div class="sp-row sp-center"><a class="sp-btn sp-secondary" href="/s/${row.public_id}">${escapeHtml(t("Back to the picture"))}</a></div>`, code: "",
    }), request, { "Cache-Control": "no-store" });
  }
  const thumb = await thumbUrl(env, url.origin, row.public_id);
  // The form posts back here: a page of its own, never cached with someone's choice.
  return htmlResponse(200, reportPage(row, url.origin, lang, t, thumb), request, { "Cache-Control": "public, max-age=60", "Referrer-Policy": "same-origin" });
}

/** A title as Markdown text: every character Markdown or HTML could read as syntax is escaped. */
const markdownText = (s) => s.replace(/[\\`*_{}[\]()<>#+\-.!|~&"']/g, "\\$&");

function markdownPage(row, origin, version) {
  const a = { ...addresses(origin, row), raw_url: rawUrlOf(origin, row, version) };
  const title = markdownText(row.title || "Shared picture");
  return `# ${title}\n\n![${title}](${a.raw_url})\n\n- Picture: ${a.raw_url} (${version.rendition_width} × ${version.rendition_height} px, ${FORMATS[version.rendition_format].mime})\n- Page: ${a.url}\n- Permanent address: ${a.permanent_url}\n- Download: \`curl -fsSLO ${a.raw_url}\`\n\nShared with SkitchCraft (https://skitchcraft.com).\n`;
}

// Unknown addresses: a client that asks for too many of them in a minute (MISS_LIMIT, a Workers rate limiting
// binding; without it, no limit) waits, and is answered without reading the database. Kept in the memory of this
// instance only, never stored: it bounds the cost of a scan; the ids themselves cannot be guessed (~58 bits).
const MISS_WAIT = 60;
const MISS_MAX = 10_000;
const missing = new Map(); // client address → until when (ms)

async function missedTooOften(request, env) {
  if (!env.MISS_LIMIT) return;
  const client = networkOf(request.headers.get("CF-Connecting-IP") ?? "unknown");
  const { success } = await env.MISS_LIMIT.limit({ key: client }).catch(() => ({ success: true }));
  if (success) return;
  if (missing.size >= MISS_MAX) missing.clear();
  missing.set(client, now(env) + MISS_WAIT * 1000);
}

/** Seconds this client must wait after too many unknown addresses, or 0. */
function missWait(request, env) {
  if (!missing.size) return 0;
  const client = networkOf(request.headers.get("CF-Connecting-IP") ?? "unknown");
  const left = (missing.get(client) ?? 0) - now(env);
  if (left > 0) return Math.ceil(left / 1000);
  missing.delete(client);
  return 0;
}

/** GET /s/…, /@…: the public addresses; a client that asked for too many unknown ones gets 429 for a minute. */
export async function handleSharePublic(request, env, ctx) {
  const wait = missWait(request, env);
  if (wait > 0) {
    const url = new URL(request.url);
    return parseSharePath(url.pathname)?.ext || url.pathname.endsWith("/raw")
      ? text(429, "Too many requests\n", { "Retry-After": String(wait) })
      : slowPage(request, pageLanguage(request), wait, url.pathname, []);
  }
  const response = await servePublic(request, env, ctx);
  if (response.status === 404) await missedTooOften(request, env);
  return response;
}

async function servePublic(request, env, ctx) {
  const url = new URL(request.url);
  const path = parseSharePath(url.pathname);
  const isRawish = path ? path.ext !== null || path.raw : /\.[A-Za-z]+$|\/raw$/.test(url.pathname);
  if (!env.SHARE_DB || !env.SHARE) return isRawish ? text(503, "Unavailable\n") : env.ASSETS.fetch(request);
  const lang = pageLanguage(request);
  if (!path) return isRawish ? text(404, "Not found\n") : notFoundPage(request, lang);
  const report = path.report && request.method === "POST";
  if (request.method !== "GET" && request.method !== "HEAD" && !report) return text(405, "Method not allowed\n", { Allow: path.report ? "GET, HEAD, POST" : "GET, HEAD" });

  if (path.kind === "profile") {
    const owner = await env.SHARE_DB.prepare("SELECT namespace, state FROM owners WHERE namespace = ?").bind(path.namespace).first()
      ?? await env.SHARE_DB.prepare("SELECT o.namespace, o.state, 1 AS alias FROM namespace_aliases a JOIN owners o ON o.id = a.owner_id WHERE a.namespace = ?").bind(path.namespace).first();
    if (!owner) return notFoundPage(request, lang);
    if (owner.alias) return Response.redirect(`${url.origin}/@${owner.namespace}`, 301);
    if (owner.state !== "active") return gonePage(request, env, lang, owner.state === "suspended" ? "removed" : "deleted");
    // Stage 1: a profile lists nothing (profile_visibility 'unlisted'); each picture is reached by its own link.
    const t = await translator(lang);
    return htmlResponse(200, statusPage(lang, t, {
      title: `@${owner.namespace}`, lines: [t("Pictures shared from this device are only visible to people who have their link.")], code: "", made: true,
    }), request);
  }

  let found;
  try {
    found = await resolve(env, path);
  } catch (error) {
    console.error("share lookup failed", error?.name);
    return isRawish ? text(503, "Unavailable\n", { "Retry-After": "60" }) : downPage(request, lang);
  }
  if (!found) return isRawish ? text(404, "Not found\n") : notFoundPage(request, lang);
  if (found.redirect) {
    const suffix = path.raw ? "/raw" : path.ext ? `.${path.ext}` : "";
    return new Response(null, { status: 301, headers: { Location: `${url.origin}${found.redirect}${suffix}`, "Cache-Control": "public, max-age=300" } });
  }
  const { row } = found;
  if (!isLive(row)) return isRawish ? text(410, "Gone: this picture is no longer available\n", { "Cache-Control": "public, max-age=60" }) : gonePage(request, env, lang, goneReason(row));
  // A version in another language: its file has an address of its own, its page is the main one's in that language.
  const main = row.base_id ? await mainOf(env, row) : row;
  if (!main) return isRawish ? text(410, "Gone: this picture is no longer available\n", { "Cache-Control": "public, max-age=60" }) : gonePage(request, env, lang, "deleted");
  if (path.report) return handleReportPage(request, env, ctx, row, lang);

  const a = addresses(url.origin, main);
  const prefix = path.kind === "id" ? `${url.origin}/s/${row.public_id}` : addresses(url.origin, row).url;
  const ext = FORMATS[row.rendition_format].ext;
  const variant = path.kind === "id" && path.ext !== null ? variantOf(path.ext, url.searchParams.get("w")) : null;
  if (variant) return serveVariant(request, env, ctx, row, variant, a.url);
  if (path.raw) return new Response(null, { status: 302, headers: { Location: `${prefix}.${ext}`, "Cache-Control": "public, max-age=300", ...RAW_HEADERS } });
  if (path.ext !== null) {
    if (EXTS[path.ext] === undefined) return text(404, "Not found\n");
    if (EXTS[path.ext] !== row.rendition_format || path.ext !== ext) {
      return new Response(null, { status: 302, headers: { Location: `${prefix}.${ext}`, "Cache-Control": "public, max-age=300", ...RAW_HEADERS } });
    }
    return serveRaw(request, env, ctx, row, a.url);
  }
  if (main !== row) return new Response(null, { status: 302, headers: { Location: `${a.url}?lang=${row.lang}`, "Cache-Control": "public, max-age=300" } });
  const wait = dailyWait(env, row);
  if (wait !== null) return wantsMarkdown(request) ? overDailyCeiling(env, row) : slowPage(request, lang, wait, url.pathname);
  if (request.method === "GET") countView(request, env, ctx, row, "page", 0);
  if (wantsMarkdown(request)) {
    return new Response(request.method === "HEAD" ? null : markdownPage(row, url.origin, await versionFor(env, row, lang)), {
      headers: { "Content-Type": "text/markdown; charset=utf-8", "Cache-Control": "public, max-age=60", "X-Robots-Tag": "noindex", "X-Content-Type-Options": "nosniff", Vary: "Accept, Accept-Language", Link: `<${a.url}>; rel="canonical"` },
    });
  }
  const version = await versionFor(env, row, lang);
  const [t, sidecar] = await Promise.all([translator(lang), annotationsOf(env, ctx, version)]);
  const alt = altText(sidecar, t, lang, null);
  return htmlResponse(200, renderSharePage(row, url.origin, lang, { renditions: Boolean(env.IMAGES), t, alt, now: now(env), version }), request, { Link: `<${a.url}>; rel="canonical"` });
}

/** GET /api/share/oembed?url=<share page>: a "photo" oEmbed answer, for unfurls. */
export async function handleOembed(request, env) {
  const url = new URL(request.url);
  let target;
  try {
    target = new URL(url.searchParams.get("url") ?? "");
  } catch {
    return new Response(JSON.stringify({ error: "bad_request" }), { status: 400, headers: { "Content-Type": "application/json" } });
  }
  const path = target.host === url.host ? parseSharePath(target.pathname) : null;
  const found = path && path.kind !== "profile" ? await resolve(env, path) : null;
  const row = found?.row;
  if (!row || !isLive(row)) return new Response(JSON.stringify({ error: "not_found" }), { status: 404, headers: { "Content-Type": "application/json", "Cache-Control": "no-store" } });
  const a = addresses(url.origin, row);
  return new Response(JSON.stringify({
    version: "1.0",
    type: "photo",
    url: a.raw_url,
    width: row.rendition_width,
    height: row.rendition_height,
    title: row.title || "Shared with SkitchCraft",
    provider_name: "SkitchCraft",
    provider_url: `${url.origin}/`,
  }), { headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "public, max-age=300", "Access-Control-Allow-Origin": "*", "X-Robots-Tag": "noindex" } });
}
