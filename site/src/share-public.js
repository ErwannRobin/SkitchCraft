// Public addresses of SkitchCraft Cloud (issue #243). Every request passes here and reads the publication's status in
// D1 first, so a deleted, expired or removed picture answers 410 everywhere at once.
//   /s/<id>                  share page (permanent)          /@<namespace>/<slug>        share page (canonical)
//   /s/<id>.<ext>            raw file (permanent)            /@<namespace>/<slug>.<ext>  raw file (canonical)
//   /s/<id>/raw              302 to the raw file             /@<namespace>/<slug>/raw    302 to the raw file
//   /@<namespace>            profile: lists nothing in stage 1
//   /s/<id>.webp?w=640|1280|1920   a smaller copy for the page's srcset   /s/<id>.jpg?w=1200   the link preview picture
// The smaller copies (issue #287, package 2) are never views. Without them (no Cloudflare Images), they answer the
// rendition itself.
// A former namespace or slug answers 301 to the current one. Raw files are always the bytes (or a short text error),
// never HTML. Pages and raw files are `noindex`: sharing works without search engines (docs/decisions.md).
import { LANGUAGES, RTL } from "../public/locales/index.js";
import { addresses, cacheKey, limits } from "./share.js";
import { isNamespace, isPublicId, isSlug } from "./share-ids.js";
import { FORMATS } from "./share-image.js";
import { wantsMarkdown } from "./agents.js";
import { PAGE_WIDTHS, VARIANTS, renderVariant, variantSize } from "./share-plans.js";

const DAY = 24 * 3600_000;
const now = (env) => (typeof env.NOW === "function" ? env.NOW() : Date.now());
const EXTS = { png: "png", jpg: "jpeg", jpeg: "jpeg", webp: "webp" };

/** What a public path names, or null. */
export function parseSharePath(pathname) {
  let m = /^\/s\/([^/.]+)(?:\.([A-Za-z]+)|\/(raw))?$/.exec(pathname);
  if (m) return isPublicId(m[1]) ? { kind: "id", id: m[1], ext: m[2]?.toLowerCase() ?? null, raw: Boolean(m[3]) } : null;
  m = /^\/@([^/.]+)\/?$/.exec(pathname);
  if (m) return isNamespace(m[1]) ? { kind: "profile", namespace: m[1] } : null;
  m = /^\/@([^/.]+)\/([^/.]+)(?:\.([A-Za-z]+)|\/(raw))?$/.exec(pathname);
  if (m) return isNamespace(m[1]) && isSlug(m[2]) ? { kind: "slug", namespace: m[1], slug: m[2], ext: m[3]?.toLowerCase() ?? null, raw: Boolean(m[4]) } : null;
  return null;
}

export const isSharePath = (pathname) => pathname.startsWith("/s/") || pathname.startsWith("/@");

const FIELDS = `p.id, p.owner_id, p.public_id, p.slug, p.status, p.title, p.rendition_key, p.rendition_format, p.rendition_width,
  p.rendition_height, p.rendition_bytes, p.rendition_version, p.recipe, p.traffic_day, p.hits_today, p.bytes_today, p.created_at,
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

const isLive = (row) => row.status === "active" && row.owner_state === "active";
const today = (t) => new Date(t).toISOString().slice(0, 10);

/** Counts a view (a served GET of the page or the raw file) and moves the expiry 12 months ahead. */
export function recordView(env, row, kind, bytes) {
  const t = now(env);
  const day = today(t);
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
  const L = limits(env);
  const t = now(env);
  if (row.traffic_day === today(t) && (row.hits_today >= L.publicationDailyHits || row.bytes_today >= L.publicationDailyBytes)) {
    return text(429, "Too many requests for this picture today\n", { "Retry-After": String(Math.ceil((DAY - (t % DAY)) / 1000)) });
  }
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

/** The page's language: the first of Accept-Language that the site speaks. */
export function pageLanguage(request) {
  const codes = new Set(LANGUAGES.map((l) => l.code));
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
      "Cache-Control": status === 200 ? "public, max-age=60" : "public, max-age=60",
      "X-Robots-Tag": "noindex",
      "X-Content-Type-Options": "nosniff",
      "Referrer-Policy": "strict-origin-when-cross-origin",
      "Content-Security-Policy": PAGE_CSP,
      Vary: "Accept, Accept-Language",
      ...extra,
    },
  });
}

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

/** The width the share page's picture takes: its column (`.sc-main` in public/share.css). */
const PAGE_SIZES = "(max-width: 1132px) calc(100vw - 32px), 1100px";

/**
 * The share page: the picture (no script needed), its title, links to copy, the download and a report form. With
 * `renditions` (Cloudflare Images is bound), the picture comes in smaller copies (`srcset`; the default `src` is at most
 * 1280 px wide, so no phone loads the full file) and the link preview is a JPEG of at most 1200 px.
 */
export function renderSharePage(row, origin, lang, { renditions = false } = {}) {
  const a = addresses(origin, row);
  const widths = renditions ? PAGE_WIDTHS.filter((w) => w < row.rendition_width) : [];
  const fallback = widths.filter((w) => w <= 1280).at(-1);
  const src = fallback ? variantUrl(origin, row, `w${fallback}`) : a.raw_url;
  const srcset = widths.length ? ` srcset="${[...widths.map((w) => `${variantUrl(origin, row, `w${w}`)} ${w}w`), `${a.raw_url} ${row.rendition_width}w`].join(", ")}" sizes="${PAGE_SIZES}"` : "";
  const preview = renditions
    ? { url: variantUrl(origin, row, "preview"), mime: "image/jpeg", ...variantSize(row.rendition_width, row.rendition_height, VARIANTS.preview) }
    : { url: a.raw_url, mime: FORMATS[row.rendition_format].mime, width: row.rendition_width, height: row.rendition_height };
  const title = row.title || "";
  const alt = title || "Shared picture";
  const markdown = `[![${title.replace(/[[\]]/g, "")}](${a.raw_url})](${a.url})`;
  const html = `<a href="${a.url}"><img src="${a.raw_url}" alt="${escapeHtml(alt)}" width="${row.rendition_width}" height="${row.rendition_height}"></a>`;
  const format = FORMATS[row.rendition_format];
  const oembed = `${origin}/api/share/oembed?url=${encodeURIComponent(a.url)}`;
  const head = `<title>${escapeHtml(title ? `${title} · SkitchCraft` : "Shared with SkitchCraft")}</title>
<link rel="canonical" href="${a.url}">
<link rel="alternate" type="application/json+oembed" href="${escapeHtml(oembed)}" title="${escapeHtml(alt)}">
<link rel="alternate" type="text/markdown" href="${a.permanent_url}">
<meta name="description" content="Annotated with SkitchCraft">
<meta property="og:type" content="website">
<meta property="og:site_name" content="SkitchCraft">
<meta property="og:title" content="${escapeHtml(title || "Shared with SkitchCraft")}">
<meta property="og:description" content="Annotated with SkitchCraft">
<meta property="og:url" content="${a.url}">
<meta property="og:image" content="${escapeHtml(preview.url)}">
<meta property="og:image:type" content="${preview.mime}">
<meta property="og:image:width" content="${preview.width}">
<meta property="og:image:height" content="${preview.height}">
<meta property="og:image:alt" content="${escapeHtml(alt)}">
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:title" content="${escapeHtml(title || "Shared with SkitchCraft")}">
<meta name="twitter:image" content="${escapeHtml(preview.url)}">`;
  const body = `<figure class="sc-figure">
${title ? `<h1 class="sc-title">${escapeHtml(title)}</h1>` : ""}
<a href="${a.raw_url}"><img class="sc-picture" src="${escapeHtml(src)}"${srcset} alt="${escapeHtml(alt)}" width="${row.rendition_width}" height="${row.rendition_height}"></a>
<figcaption class="sc-facts">${row.rendition_width} × ${row.rendition_height} px · ${format.ext.toUpperCase()}</figcaption>
</figure>
<div class="sc-actions">
<button type="button" hidden data-copy="${escapeHtml(a.url)}" data-t>Copy link</button>
<button type="button" hidden data-copy="${escapeHtml(a.raw_url)}" data-t>Copy raw link</button>
<button type="button" hidden data-copy="${escapeHtml(markdown)}" data-t>Copy Markdown</button>
<button type="button" hidden data-copy="${escapeHtml(html)}" data-t>Copy HTML</button>
<a class="sc-button" href="${a.raw_url}" download="${row.slug}.${format.ext}" data-t>Download</a>
<a class="sc-button" href="${a.raw_url}" data-t>Raw file</a>
</div>
<details class="sc-embed">
<summary data-t>Embed</summary>
<label><span data-t>Markdown</span><textarea readonly rows="2">${escapeHtml(markdown)}</textarea></label>
<label><span data-t>HTML</span><textarea readonly rows="3">${escapeHtml(html)}</textarea></label>
<label><span data-t>Command line</span><textarea readonly rows="1">curl -fsSLO ${escapeHtml(a.raw_url)}</textarea></label>
</details>
<p class="sc-made"><span data-t>Made with SkitchCraft, free screenshot annotation for macOS, Windows and Linux.</span> <a class="sc-button sc-get" href="/#download" data-t>Get SkitchCraft</a></p>
<p class="sc-note" data-t>Anyone with the link can see this picture.</p>
<details class="sc-report">
<summary data-t>Report this picture</summary>
<form method="post" action="/api/share/reports">
<input type="hidden" name="id" value="${row.public_id}">
<label><span data-t>Reason</span><select name="reason">
<option value="illegal" data-t>Illegal content</option>
<option value="abuse" data-t>Harassment or abuse</option>
<option value="privacy" data-t>Personal information</option>
<option value="copyright" data-t>Copyright</option>
<option value="spam" data-t>Spam or scam</option>
<option value="other" data-t>Other</option>
</select></label>
<label><span data-t>Details (optional)</span><textarea name="message" rows="3" maxlength="2000"></textarea></label>
<label><span data-t>Your e-mail (optional)</span><input type="email" name="email" maxlength="254"></label>
<button type="submit" data-t>Send report</button>
</form>
</details>`;
  return shell(lang, head, body);
}

function goneBody(request, lang) {
  return htmlResponse(410, shell(lang, "<title>Gone · SkitchCraft</title>", `<h1 class="sc-title" data-t>This picture is no longer available</h1>
<p data-t>Its owner deleted it, or it expired after a year without views, or it was removed.</p>
<p class="sc-made"><span data-t>Made with SkitchCraft, free screenshot annotation for macOS, Windows and Linux.</span> <a class="sc-button sc-get" href="/#download" data-t>Get SkitchCraft</a></p>`), request, { "Cache-Control": "public, max-age=60" });
}

function notFoundPage(request, env) {
  return env.ASSETS.fetch(new Request(new URL("/404.html", request.url), { method: "GET" })).then(
    (r) => new Response(request.method === "HEAD" ? null : r.body, { status: 404, headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "public, max-age=60", "X-Robots-Tag": "noindex" } }),
  );
}

/** A title as Markdown text: every character Markdown or HTML could read as syntax is escaped. */
const markdownText = (s) => s.replace(/[\\`*_{}[\]()<>#+\-.!|~&"']/g, "\\$&");

function markdownPage(row, origin) {
  const a = addresses(origin, row);
  const title = markdownText(row.title || "Shared picture");
  return `# ${title}\n\n![${title}](${a.raw_url})\n\n- Picture: ${a.raw_url} (${row.rendition_width} × ${row.rendition_height} px, ${FORMATS[row.rendition_format].mime})\n- Page: ${a.url}\n- Permanent address: ${a.permanent_url}\n- Download: \`curl -fsSLO ${a.raw_url}\`\n\nShared with SkitchCraft (https://skitchcraft.com).\n`;
}

export async function handleSharePublic(request, env, ctx) {
  const url = new URL(request.url);
  const path = parseSharePath(url.pathname);
  const isRawish = path ? path.ext !== null || path.raw : /\.[A-Za-z]+$|\/raw$/.test(url.pathname);
  if (!env.SHARE_DB || !env.SHARE) return isRawish ? text(503, "Unavailable\n") : env.ASSETS.fetch(request);
  if (!path) return isRawish ? text(404, "Not found\n") : notFoundPage(request, env);
  if (request.method !== "GET" && request.method !== "HEAD") return text(405, "Method not allowed\n", { Allow: "GET, HEAD" });
  const lang = pageLanguage(request);

  if (path.kind === "profile") {
    const owner = await env.SHARE_DB.prepare("SELECT namespace, state FROM owners WHERE namespace = ?").bind(path.namespace).first()
      ?? await env.SHARE_DB.prepare("SELECT o.namespace, o.state, 1 AS alias FROM namespace_aliases a JOIN owners o ON o.id = a.owner_id WHERE a.namespace = ?").bind(path.namespace).first();
    if (!owner) return notFoundPage(request, env);
    if (owner.alias) return Response.redirect(`${url.origin}/@${owner.namespace}`, 301);
    if (owner.state !== "active") return goneBody(request, lang);
    // Stage 1: a profile lists nothing (profile_visibility 'unlisted'); each picture is reached by its own link.
    return htmlResponse(200, shell(lang, `<title>@${escapeHtml(owner.namespace)} · SkitchCraft</title>`, `<h1 class="sc-title">@${escapeHtml(owner.namespace)}</h1>
<p data-t>Pictures shared from this device are only visible to people who have their link.</p>
<p class="sc-made"><span data-t>Made with SkitchCraft, free screenshot annotation for macOS, Windows and Linux.</span> <a class="sc-button sc-get" href="/#download" data-t>Get SkitchCraft</a></p>`), request);
  }

  let found;
  try {
    found = await resolve(env, path);
  } catch (error) {
    console.error("share lookup failed", error?.name);
    return isRawish ? text(503, "Unavailable\n", { "Retry-After": "60" }) : htmlResponse(503, shell(lang, "<title>SkitchCraft</title>", "<p>Please try again in a minute.</p>"), request, { "Cache-Control": "no-store" });
  }
  if (!found) return isRawish ? text(404, "Not found\n") : notFoundPage(request, env);
  if (found.redirect) {
    const suffix = path.raw ? "/raw" : path.ext ? `.${path.ext}` : "";
    return new Response(null, { status: 301, headers: { Location: `${url.origin}${found.redirect}${suffix}`, "Cache-Control": "public, max-age=300" } });
  }
  const { row } = found;
  if (!isLive(row)) return isRawish ? text(410, "Gone: this picture is no longer available\n", { "Cache-Control": "public, max-age=60" }) : goneBody(request, lang);

  const a = addresses(url.origin, row);
  const prefix = path.kind === "id" ? `${url.origin}/s/${row.public_id}` : a.url;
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
  const over = overDailyCeiling(env, row);
  if (over) return over;
  if (request.method === "GET") countView(request, env, ctx, row, "page", 0);
  if (wantsMarkdown(request)) {
    return new Response(request.method === "HEAD" ? null : markdownPage(row, url.origin), {
      headers: { "Content-Type": "text/markdown; charset=utf-8", "Cache-Control": "public, max-age=60", "X-Robots-Tag": "noindex", "X-Content-Type-Options": "nosniff", Vary: "Accept, Accept-Language", Link: `<${a.url}>; rel="canonical"` },
    });
  }
  return htmlResponse(200, renderSharePage(row, url.origin, lang, { renditions: Boolean(env.IMAGES) }), request, { Link: `<${a.url}>; rel="canonical"` });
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
