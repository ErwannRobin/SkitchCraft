// SkitchCraft Cloud (issue #243, docs/cloud-implementation-progress.md): the app publishes a flattened picture and gets a
// public link, with no account (stage 1); an account sees every device's pictures and has a plan (stage 2: src/account.js,
// src/share-plans.js, src/billing.js). API, under /api/share (bearer device key except reports):
//   POST   /api/share/exports        publish a picture (multipart: `image` file, `meta` JSON) → 201 (200: same picture);
//                                    a `document` part is refused (400 document_separate): the copy travels apart
//   PUT    /api/share/exports/<id>/document  its editable copy, the .skitchcraft file as the raw body (streamed, 5.3 N)
//   DELETE /api/share/exports/<id>/document  removes the editable copy only
//   GET    /api/share/exports        the device's publications, by page: ?limit=&cursor=&q=&sort=&folder=&tag= →
//                                    {exports, next_cursor, total} (no parameter: the newest first, as before)
//   PATCH  /api/share/exports/<id>   change its facts: {title?, folder_id?, tags?} → the publication
//   POST   /api/share/exports/batch  one change for many: {ids, change} → {results: [{id, ok, error?}]}
//   DELETE /api/share/exports/<id>   delete one → 204; its addresses answer 410
//   /api/share/folders[/<id>], /api/share/tags[/<name>]  the owner's folders and tags (src/share-folders.js)
//   GET    /api/share/thumb/<id>?e=…&s=…  the owner's thumbnail (a signed address from the list; not a view)
//   GET    /api/share/exports/<id>/document  the editable copy (its owner only)
//   POST   /api/share/reports        report a publication (public, from the share page)
//   GET    /api/share/oembed?url=…   oEmbed for unfurls (public)
// The public addresses (/s/…, /@…) are in src/share-public.js. Storage: D1 `SHARE_DB` (migrations/), R2 `SHARE`.
import { json } from "./shared.js";
import { apiError } from "./api-errors.js";
import { clientLabel, clientOf } from "./client.js";
import { bearerKey, ipHash, isPublicId, keyHash, newInternalId, newNamespace, newPublicId, newSlug, sameText, sha256Hex, slugBase } from "./share-ids.js";
import { FORMATS, ImageError, inspectImage } from "./share-image.js";
import { existingFolder, handleFolders, handleTags, readFolderId, readTags, tagKey, tagStatements } from "./share-folders.js";
import { desiredRecipe, isPaid, makeRendition, storageLimit, storageUsed } from "./share-plans.js";
import { checkStorage, later } from "./messages.js";
import { LANGUAGES } from "../public/locales/index.js";

const HOUR = 3600_000;
const DAY = 24 * HOUR;

// Starting values (issue #243, "Protections at launch"). A JSON object in the variable SHARE_LIMITS overrides any of
// them without a code change.
export const DEFAULT_LIMITS = {
  maxBytes: 25 * 1024 * 1024,
  maxPixels: 100_000_000,
  deviceHour: 30,
  deviceDay: 200,
  ipHour: 60,
  newDevicesPerIpDay: 10,
  globalDailyBytes: 50 * 1024 ** 3,
  publicationDailyHits: 100_000,
  publicationDailyBytes: 20 * 1024 ** 3,
  maxSidecarBytes: 256 * 1024,
  // Full sync: the editable document (an OpenRaster file holding the picture, its layers and the annotations).
  // Sent apart and streamed (5.3 N): 90 MB, under the 100 MB a request may carry through Cloudflare's edge.
  maxDocumentBytes: 90 * 1024 * 1024,
  maxTitle: 120,
  retentionDays: 365,
  graceDays: 30,
  eventDays: 30,
  // GET /exports (5.3 G): the page size when the request names none (today's whole list: S3), and the largest page.
  listLimit: 500,
  listMax: 500,
  // POST /exports/batch: ids at most (decision 9).
  batchMax: 500,
  // Folders and tags (5.3 R): folders an owner may have, how deep, a folder's name, tags on a picture, a tag's name
  // (characters). In the configuration as folders_max, folder_depth, folder_name_length, tags_per_picture,
  // tag_name_length.
  foldersMax: 1000,
  folderDepth: 5,
  folderNameLength: 120,
  tagsPerPicture: 20,
  tagNameLength: 40,
  reportsIpHour: 10,
  // Stage 2: storage per plan (the masters' bytes of live pictures), the grace period after going back to Free, and
  // how many strips a plan change renders at once (the daily job renders the rest).
  freeStorageBytes: 250 * 1024 ** 2,
  proStorageBytes: 50 * 1024 ** 3,
  studioStorageBytes: 500 * 1024 ** 3,
  quotaGraceDays: 14,
  watermarkBatch: 20,
  // Sign-in by e-mail link: the library's mail (src/library.js), and the app's request with its typed code
  // (src/account.js; the link and the code of one request last as long).
  signInMinutes: 30,
  signInCodeMinutes: 10,
  signInsEmailHour: 5,
  signInsIpHour: 20,
  signInsDeviceHour: 10,
};

export function limits(env) {
  if (!env.SHARE_LIMITS) return DEFAULT_LIMITS;
  try {
    const extra = typeof env.SHARE_LIMITS === "string" ? JSON.parse(env.SHARE_LIMITS) : env.SHARE_LIMITS;
    return { ...DEFAULT_LIMITS, ...extra };
  } catch {
    return DEFAULT_LIMITS;
  }
}

const now = (env) => (typeof env.NOW === "function" ? env.NOW() : Date.now());
/**
 * The newest sidecar schema this service knows (issue #287, 5.3 O). An upload may carry any version from 1 up to this
 * one: it is cleaned and stored with its own number (in the file and in `publications.sidecar_version`). A higher one is
 * refused with `sidecar_too_new`. Readers go through readSidecar, which upgrades a stored file to this version.
 */
export const SIDECAR_SCHEMA_VERSION = 1;

/** The public addresses of a publication. `row` has public_id, slug, rendition_format and the owner's namespace. */
export function addresses(origin, row) {
  const ext = FORMATS[row.rendition_format].ext;
  const page = `${origin}/@${row.namespace}/${row.slug}`;
  return {
    url: page,
    raw_url: `${page}.${ext}`,
    permanent_url: `${origin}/s/${row.public_id}`,
    permanent_raw_url: `${origin}/s/${row.public_id}.${ext}`,
  };
}

/** Logs a security event (no key, no address: only its salted hash). */
export function logEvent(env, kind, { ownerId = null, ip = null, bytes = 0, detail = "" } = {}) {
  return env.SHARE_DB.prepare("INSERT INTO events (kind, owner_id, ip_hash, bytes, detail, created_at) VALUES (?, ?, ?, ?, ?, ?)")
    .bind(kind, ownerId, ip, bytes, String(detail).slice(0, 200), now(env));
}

async function count(env, sql, ...args) {
  const row = await env.SHARE_DB.prepare(sql).bind(...args).first();
  return Number(row?.n ?? 0);
}

/** The owner of a device key, or null. Updates the key's last use at most once an hour. */
export async function ownerOfKey(env, key) {
  const hash = await keyHash(key);
  const row = await env.SHARE_DB.prepare(
    "SELECT o.id, o.kind, o.namespace, o.state, o.plan, o.quota_grace_until, k.last_used_at FROM device_keys k JOIN owners o ON o.id = k.owner_id WHERE k.key_hash = ? AND k.revoked_at IS NULL",
  ).bind(hash).first();
  if (row && now(env) - row.last_used_at > HOUR) {
    await env.SHARE_DB.prepare("UPDATE device_keys SET last_used_at = ? WHERE key_hash = ?").bind(now(env), hash).run();
  }
  return row ? { id: row.id, kind: row.kind, namespace: row.namespace, state: row.state, plan: row.plan, quota_grace_until: row.quota_grace_until } : null;
}

/**
 * Whether a device key was revoked (its device signed out, or was removed from the account): such a key never works
 * again, and the app must sign in again with a new one (401 key_revoked). A key never seen is not revoked.
 */
export async function keyRevoked(env, key) {
  const row = await env.SHARE_DB.prepare("SELECT 1 AS x FROM device_keys WHERE key_hash = ? AND revoked_at IS NOT NULL").bind(await keyHash(key)).first();
  return Boolean(row);
}

/** The answer to a request made with a revoked device key. */
export const revokedKey = () => apiError("key_revoked", 401, { "WWW-Authenticate": "Bearer" });

/** Registers a new device key: a new owner with an anonymous namespace. `client`: the app's label, for the event. */
export async function registerDevice(env, key, ip, client = "") {
  const id = newInternalId();
  const t = now(env);
  const hash = await keyHash(key);
  for (let attempt = 0; attempt < 3; attempt++) {
    const namespace = newNamespace();
    try {
      await env.SHARE_DB.batch([
        env.SHARE_DB.prepare("INSERT INTO owners (id, kind, namespace, created_at) VALUES (?, 'device', ?, ?)").bind(id, namespace, t),
        env.SHARE_DB.prepare("INSERT INTO device_keys (key_hash, owner_id, created_at, last_used_at) VALUES (?, ?, ?, ?)").bind(hash, id, t, t),
        logEvent(env, "register", { ownerId: id, ip, detail: client }),
      ]);
      return { id, kind: "device", namespace, state: "active", plan: "free", quota_grace_until: null };
    } catch (error) {
      if (!/UNIQUE/i.test(String(error?.message))) throw error;
      const existing = await ownerOfKey(env, key); // the same key registered at the same moment
      if (existing) return existing;
    }
  }
  throw new Error("could not register the device");
}

/**
 * Why an upload must wait, or null. Limits count attempts (an "attempt" event, with the declared size, is logged before
 * the body is read), so refused uploads count too. This gives the reason; `admit` then counts and logs in one statement,
 * so that parallel requests cannot pass together.
 */
async function rateLimited(env, owner, ip, bytes) {
  const L = limits(env);
  const t = now(env);
  const byOwner = "SELECT COUNT(*) AS n FROM events WHERE owner_id = ? AND kind = 'attempt' AND created_at > ?";
  if ((await count(env, byOwner, owner.id, t - HOUR)) >= L.deviceHour) return "device_hour";
  if ((await count(env, byOwner, owner.id, t - DAY)) >= L.deviceDay) return "device_day";
  if ((await count(env, "SELECT COUNT(*) AS n FROM events WHERE ip_hash = ? AND kind = 'attempt' AND created_at > ?", ip, t - HOUR)) >= L.ipHour) return "ip_hour";
  const total = await count(env, "SELECT COALESCE(SUM(bytes), 0) AS n FROM events WHERE kind IN ('attempt', 'document') AND created_at > ?", t - DAY);
  if (total + bytes > L.globalDailyBytes) return "global_bytes";
  return null;
}

/**
 * Logs an upload (`kind`: "attempt" for a picture, "document" for an editable copy) only while its owner, its address
 * and the whole service are under their limits: one statement, so D1 runs it alone. False when a request that ran at
 * the same moment took the last place.
 */
async function admit(env, kind, owner, ip, bytes, detail = "") {
  const L = limits(env);
  const t = now(env);
  const done = await env.SHARE_DB.prepare(
    `INSERT INTO events (kind, owner_id, ip_hash, bytes, detail, created_at) SELECT ?1, ?2, ?3, ?4, ?5, ?6
      WHERE (SELECT COUNT(*) FROM events WHERE owner_id = ?2 AND kind = ?1 AND created_at > ?7) < ?9
        AND (?1 != 'attempt' OR (SELECT COUNT(*) FROM events WHERE owner_id = ?2 AND kind = 'attempt' AND created_at > ?8) < ?10)
        AND (?1 != 'attempt' OR (SELECT COUNT(*) FROM events WHERE ip_hash = ?3 AND kind = 'attempt' AND created_at > ?7) < ?11)
        AND (SELECT COALESCE(SUM(bytes), 0) FROM events WHERE kind IN ('attempt', 'document') AND created_at > ?8) + ?4 <= ?12`,
  ).bind(kind, owner.id, ip, bytes, String(detail).slice(0, 200), t, t - HOUR, t - DAY, L.deviceHour, L.deviceDay, L.ipHour, L.globalDailyBytes).run();
  return Boolean(done?.meta?.changes);
}

// The sidecar (issue #243, "Annotation sidecar"): what each annotation is, where, its color and text, in order. Only
// known fields are kept, and a redaction keeps nothing but its place: the server never stores what it hides.
const SIDECAR_NUMBERS = ["x", "y", "width", "height", "rotation", "stroke_width", "font_size", "opacity"];
const SIDECAR_STRINGS = { kind: 32, color: 32, fill: 32, style: 32, method: 32, shape: 32, text: 2000, label: 200 };
const MAX_ANNOTATIONS = 2000;
const MAX_POINTS = 1000;

/**
 * What of an annotation can show in a width × height picture, or null: the same rule as the app's keepVisible
 * (app/src/lib/cloud.ts): an annotation wholly outside is dropped, pen points outside are cut. Bounds are generous.
 */
export function keepVisible(o, width, height) {
  const m = o.stroke_width ?? 0;
  if (o.points && (o.kind === "pen" || o.kind === "highlighter")) {
    o.points = o.points.filter(([x, y]) => x >= -m && x <= width + m && y >= -m && y <= height + m);
    if (!o.points.length) return null;
  }
  const xs = [], ys = [];
  for (const [x, y] of o.points ?? []) {
    xs.push(x - m, x + m);
    ys.push(y - m, y + m);
  }
  if (o.x !== undefined && o.y !== undefined) {
    let w = o.width ?? 0, h = o.height ?? 0;
    if (o.text !== undefined && o.width === undefined) {
      const lines = o.text.split("\n");
      const size = o.font_size ?? 16;
      w = Math.max(...lines.map((l) => [...l].length)) * size;
      h = lines.length * size * 1.5;
    }
    const r = o.rotation ? Math.hypot(w, h) : 0;
    xs.push(o.x - Math.max(w, r) - m, o.x + Math.max(w, r) + m);
    ys.push(o.y - Math.max(h, r) - m, o.y + Math.max(h, r) + m);
  }
  if (!xs.length) return null;
  return Math.max(...xs) >= 0 && Math.min(...xs) <= width && Math.max(...ys) >= 0 && Math.min(...ys) <= height ? o : null;
}

// The kinds the app draws today (docs/cloud-compatibility.md, section 4). Any other kind is stored as it came, and a
// reader shows it as a generic annotation (readSidecar): a newer app's kind is never dropped and never breaks a reader.
export const SIDECAR_KINDS = new Set(["arrow", "rect", "ellipse", "triangle", "text", "marker", "stamp", "emoji", "highlight", "redaction", "pen", "highlighter", "image"]);

// Steps from one schema version to the next, for readers: SIDECAR_UPGRADES[n] turns a version n sidecar into a version
// n + 1 one. Empty while only version 1 exists; a version 2 adds its step here, and version 1 files stay readable.
export const SIDECAR_UPGRADES = {};

/** The schema version of a sidecar: a whole number from 1 to `current`; throws "sidecar_too_new" or "bad_sidecar". */
export function sidecarVersion(value, current = SIDECAR_SCHEMA_VERSION) {
  const v = value?.schema_version;
  if (!Number.isInteger(v) || v < 1) throw new Error("bad_sidecar");
  if (v > current) throw new Error("sidecar_too_new");
  return v;
}

/**
 * The cleaned sidecar, or null when it is missing. It keeps the version it came with (1 to SIDECAR_SCHEMA_VERSION).
 * Throws "sidecar_too_new" for a newer version, "bad_sidecar" when it is not a sidecar.
 */
export function cleanSidecar(value, image, current = SIDECAR_SCHEMA_VERSION) {
  if (value === undefined || value === null) return null;
  if (typeof value !== "object" || Array.isArray(value)) throw new Error("bad_sidecar");
  const version = sidecarVersion(value, current);
  if (!Array.isArray(value.annotations)) throw new Error("bad_sidecar");
  if (value.annotations.length > MAX_ANNOTATIONS) throw new Error("bad_sidecar");
  const annotations = value.annotations.map((a, index) => {
    if (a === null || typeof a !== "object" || Array.isArray(a)) throw new Error("bad_sidecar");
    const out = { order: index };
    for (const [k, max] of Object.entries(SIDECAR_STRINGS)) if (typeof a[k] === "string") out[k] = a[k].slice(0, max);
    for (const k of SIDECAR_NUMBERS) if (Number.isFinite(a[k])) out[k] = Math.round(a[k] * 100) / 100;
    if (Number.isInteger(a.number)) out.number = a.number;
    if (Array.isArray(a.points)) {
      out.points = a.points.slice(0, MAX_POINTS).filter((p) => Array.isArray(p) && p.length === 2 && p.every(Number.isFinite)).map(([x, y]) => [Math.round(x * 100) / 100, Math.round(y * 100) / 100]);
    }
    if (typeof out.kind !== "string") throw new Error("bad_sidecar");
    if (out.kind === "redaction") {
      for (const k of Object.keys(out)) if (!["order", "kind", "x", "y", "width", "height", "method", "shape"].includes(k)) delete out[k];
    }
    return out;
  });
  const visible = annotations.map((a) => keepVisible(a, image.width, image.height)).filter(Boolean);
  return { schema_version: version, image: { width: image.width, height: image.height }, annotations: visible };
}

/**
 * A stored sidecar (its JSON text or the parsed value) as the current schema, for every reader: upgraded step by step
 * from its own version, with each annotation of an unknown kind kept as `{ kind: "generic", original_kind, …its place,
 * color and text }`. Tolerant (C1): a file it cannot read, or one from a newer schema (after a rollback), gives what
 * can be read of it, or null; it never throws.
 */
export function readSidecar(stored, { current = SIDECAR_SCHEMA_VERSION, upgrades = SIDECAR_UPGRADES, kinds = SIDECAR_KINDS } = {}) {
  let doc = stored;
  if (typeof doc === "string") {
    try {
      doc = JSON.parse(doc);
    } catch {
      return null;
    }
  }
  if (!doc || typeof doc !== "object" || Array.isArray(doc)) return null;
  // A file without a number predates versioning: version 1.
  let version = doc.schema_version === undefined ? 1 : doc.schema_version;
  if (!Number.isInteger(version) || version < 1) return null;
  doc = { ...doc, schema_version: version };
  while (version < current) {
    const step = upgrades[version];
    if (typeof step !== "function") return null;
    doc = { ...step(doc), schema_version: ++version };
  }
  const annotations = (Array.isArray(doc.annotations) ? doc.annotations : []).filter((a) => a && typeof a === "object" && !Array.isArray(a)).map((a) => {
    if (typeof a.kind === "string" && kinds.has(a.kind)) return a;
    return { ...a, kind: "generic", original_kind: typeof a.kind === "string" ? a.kind : "" };
  });
  const width = Number(doc.image?.width), height = Number(doc.image?.height);
  return { ...doc, image: { width: Number.isFinite(width) ? width : 0, height: Number.isFinite(height) ? height : 0 }, annotations };
}

/** A title: one line of at most maxTitle characters, without control characters. */
export function cleanTitle(value, max) {
  if (typeof value !== "string") return "";
  return [...value.replace(/[\p{C}]/gu, " ").replace(/\s+/g, " ").trim()].slice(0, max).join("");
}

export const PUBLIC_FIELDS = `p.public_id, p.slug, p.status, p.title, p.format, p.width, p.height, p.bytes, p.rendition_format,
  p.rendition_width, p.rendition_height, p.rendition_bytes, p.created_at, p.last_viewed_at, p.expires_at, p.page_views,
  p.raw_hits, p.recipe, p.document_bytes, p.document_updated_at, p.updated_at, p.document_version, o.namespace, o.plan,
  (SELECT f.id FROM folders f WHERE f.id = p.folder_id AND f.owner_id = p.owner_id) AS folder_id,
  (SELECT json_group_array(name) FROM (SELECT t.name FROM publication_tags pt JOIN tags t ON t.id = pt.tag_id WHERE pt.publication_id = p.id ORDER BY t.name_key)) AS tag_names`;

/** What a publication is. Only pictures today; a later kind (video…) is shown by older apps as a generic card. */
export const KIND_IMAGE = "image";
const iso = (t) => (t ? new Date(t).toISOString() : null);

/** The tag names of a row (a JSON list from PUBLIC_FIELDS), or none. */
function tagNames(value) {
  if (Array.isArray(value)) return value;
  try {
    const list = JSON.parse(value ?? "[]");
    return Array.isArray(list) ? list.filter((n) => typeof n === "string") : [];
  } catch {
    return [];
  }
}

export function describe(origin, row) {
  const editable = Number(row.document_bytes ?? 0) > 0;
  return {
    id: row.public_id,
    kind: KIND_IMAGE,
    title: row.title,
    status: row.status,
    ...addresses(origin, row),
    format: row.rendition_format,
    width: row.rendition_width,
    height: row.rendition_height,
    bytes: row.rendition_bytes,
    created_at: iso(row.created_at),
    // The last change of its facts or of its editable copy (5.3 F).
    updated_at: iso(Math.max(row.created_at, row.updated_at ?? 0, row.document_updated_at ?? 0)),
    last_viewed_at: iso(row.last_viewed_at),
    // A Pro owner's pictures do not expire while subscribed.
    expires_at: row.expires_at && row.plan === "free" ? iso(row.expires_at) : null,
    // Views of the share page and of the file, apart; `views` is their sum (kept: S1).
    views: Number(row.page_views ?? 0) + Number(row.raw_hits ?? 0),
    page_views: Number(row.page_views ?? 0),
    raw_hits: Number(row.raw_hits ?? 0),
    watermarked: row.recipe !== "none",
    // The file's version: 1 until a picture can be replaced (S5: a new endpoint then).
    version: 1,
    // Full sync: the owner can download the editable document (never public).
    editable,
    document_bytes: Number(row.document_bytes ?? 0),
    document_updated_at: iso(row.document_updated_at),
    // The `.skitchcraft` version of the editable copy, so an older app can say it needs a newer one before it
    // downloads. Copies sent before the version was recorded are all version 1.
    document_version: editable ? Number(row.document_version ?? 1) : null,
    // Folders and tags (5.3 R), private to the owner. A folder that no longer exists reads as the root (null).
    folder_id: row.folder_id ?? null,
    tags: tagNames(row.tag_names),
  };
}

// ---- thumbnails (5.3 F) ----
// The owner's lists show a thumbnail through an opaque signed address: it is not a view (it neither counts nor moves the
// expiry) and it needs no key, so an <img> can load it. It is valid until the end of the next UTC day, so the address
// stays the same for a day and the browser's cache works.
// The picture is the "thumb" variant (src/share-plans.js: WebP, 320 px wide at most) made by Cloudflare Images from the
// served rendition, or the rendition itself when Images is missing or fails.
const THUMB_SIGNATURE = 32;
let thumbKey = null;

async function thumbSignature(env, text) {
  if (!thumbKey || thumbKey.salt !== env.SHARE_SALT) {
    const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(`skitchcraft-thumb:${env.SHARE_SALT}`), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
    thumbKey = { salt: env.SHARE_SALT, key };
  }
  const mac = new Uint8Array(await crypto.subtle.sign("HMAC", thumbKey.key, new TextEncoder().encode(text)));
  return btoa(String.fromCharCode(...mac)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "").slice(0, THUMB_SIGNATURE);
}

/** The signed thumbnail address of a publication, for its owner. */
export async function thumbUrl(env, origin, publicId) {
  const expires = (Math.floor(now(env) / DAY) + 2) * (DAY / 1000);
  return `${origin}/api/share/thumb/${publicId}?e=${expires}&s=${await thumbSignature(env, `${publicId}.${expires}`)}`;
}

/**
 * The app's link that opens a publication's editable copy (issue #287, 5.3 P). The service gives it, so that the web
 * library never builds it and its form can evolve; a link holds the public id only.
 */
export const openUrl = (publicId) => `skitchcraft://cloud/open?id=${encodeURIComponent(publicId)}`;

/** A publication as its owner sees it: `describe`, the thumbnail and the app's link. */
export async function describeOwned(env, origin, row) {
  const out = describe(origin, row);
  out.thumb_url = await thumbUrl(env, origin, row.public_id);
  out.open_url = openUrl(row.public_id);
  return out;
}

/** GET /api/share/thumb/<id>?e=&s=: the picture for an owner's list. Never counted as a view. */
async function handleThumb(request, env, ctx, publicId) {
  if (request.method !== "GET" && request.method !== "HEAD") return apiError("method_not_allowed", 405, { Allow: "GET, HEAD" });
  const url = new URL(request.url);
  const expires = Number(url.searchParams.get("e"));
  const signature = url.searchParams.get("s") ?? "";
  if (!isPublicId(publicId) || !Number.isSafeInteger(expires) || expires * 1000 < now(env) || signature.length !== THUMB_SIGNATURE
    || !sameText(signature, await thumbSignature(env, `${publicId}.${expires}`))) {
    return apiError("not_found", 404);
  }
  const row = await env.SHARE_DB.prepare("SELECT p.public_id, p.slug, p.rendition_key, p.rendition_format, p.rendition_version, p.rendition_bytes, p.rendition_width, p.rendition_height FROM publications p JOIN owners o ON o.id = p.owner_id WHERE p.public_id = ? AND p.status = 'active' AND o.state = 'active'")
    .bind(publicId).first();
  if (!row) return apiError("not_found", 404);
  const { variantBytes } = await import("./share-public.js");
  const out = await variantBytes(env, ctx, row, "thumb");
  if (!out) return apiError("not_found", 404);
  return new Response(request.method === "HEAD" ? null : out.bytes, {
    status: 200,
    headers: {
      "Content-Type": FORMATS[out.format].mime,
      "Content-Length": String(out.bytes.length),
      "Cache-Control": "private, max-age=86400",
      "X-Content-Type-Options": "nosniff",
      "Content-Security-Policy": "default-src 'none'; sandbox",
      "Cross-Origin-Resource-Policy": "cross-origin",
      "Referrer-Policy": "no-referrer",
      "X-Robots-Tag": "noindex",
    },
  });
}

/**
 * Checks that `bytes` look like a `.skitchcraft` document: a ZIP whose first entry is the OpenRaster `mimetype`
 * (stored, "image/openraster"), holding SkitchCraft's `skitchcraft/document.json`. Throws "bad_document" otherwise.
 * The document is only ever given back to its owner, as a download: it is never served on a public address.
 */
export function checkDocument(bytes) {
  checkDocumentEnds(bytes, bytes.subarray(Math.max(0, bytes.length - DOCUMENT_TAIL_BYTES)));
}

// What is read back from storage to recognize a stored copy (5.3 N): the local header of the first entry (30 bytes,
// its name, an extra field of at most 64 KiB, then the `mimetype` text) and the end of the file, where the central
// directory names the entries.
const DOCUMENT_HEAD_BYTES = 30 + 8 + 65_535 + 16;
const DOCUMENT_TAIL_BYTES = 1024 * 1024;

/** checkDocument on the first bytes (`head`) and the last bytes (`tail`) of a file, as read from storage. */
export function checkDocumentEnds(head, tail) {
  const name = "mimetype";
  const type = "image/openraster";
  const text = (bytes, from, length) => new TextDecoder("latin1").decode(bytes.subarray(from, from + length));
  if (head.length < 30 + name.length + type.length) throw new Error("bad_document");
  if (head[0] !== 0x50 || head[1] !== 0x4b || head[2] !== 0x03 || head[3] !== 0x04) throw new Error("bad_document");
  const nameLength = head[26] | (head[27] << 8);
  const extraLength = head[28] | (head[29] << 8);
  if (nameLength !== name.length || text(head, 30, nameLength) !== name) throw new Error("bad_document");
  if (text(head, 30 + nameLength + extraLength, type.length) !== type) throw new Error("bad_document");
  // The entry's name is in the central directory, at the end: look there.
  if (!text(tail, 0, tail.length).includes("skitchcraft/document.json")) throw new Error("bad_document");
}

const documentKey = (id) => `d/${id}.skitchcraft`;

/** The first index of `needle` in `bytes` at or after `from`, or -1. */
function indexOfBytes(bytes, needle, from) {
  const first = needle[0];
  for (let at = bytes.indexOf(first, from); at !== -1 && at + needle.length <= bytes.length; at = bytes.indexOf(first, at + 1)) {
    let k = 1;
    while (k < needle.length && bytes[at + k] === needle[k]) k++;
    if (k === needle.length) return at;
  }
  return -1;
}

/**
 * The parts of a `multipart/form-data` body, by name (the first part of each name): `{ data, file }`, where `data` is
 * a view into `body` (no copy) and `file` tells a file part from a text field. Throws "bad_request" when malformed.
 * Parsed here rather than with `request.formData()` so that the picture is held once in memory, not three times (the
 * body, the form's copy, then the part's bytes): see "5.3 N memory note" in docs/cloud-compatibility.md.
 */
export function parseMultipart(body, contentType) {
  const m = /;\s*boundary=(?:"([^"]+)"|([^;\s]+))/i.exec(contentType ?? "");
  if (!/^multipart\/form-data\s*;/i.test(contentType ?? "") || !m) throw new Error("bad_request");
  const enc = new TextEncoder();
  const delimiter = enc.encode(`--${m[1] ?? m[2]}`);
  const next = enc.encode(`\r\n--${m[1] ?? m[2]}`);
  const headEnd = enc.encode("\r\n\r\n");
  const parts = new Map();
  let at = indexOfBytes(body, delimiter, 0);
  if (at === -1) throw new Error("bad_request");
  at += delimiter.length;
  for (;;) {
    if (body[at] === 0x2d && body[at + 1] === 0x2d) return parts; // the closing delimiter
    if (body[at] !== 0x0d || body[at + 1] !== 0x0a) throw new Error("bad_request");
    const start = at + 2;
    const end = indexOfBytes(body, headEnd, start);
    if (end === -1 || end - start > 8192) throw new Error("bad_request");
    const head = new TextDecoder().decode(body.subarray(start, end));
    const close = indexOfBytes(body, next, end + 4);
    if (close === -1) throw new Error("bad_request");
    const disposition = /^content-disposition:\s*form-data\s*;(.*)$/im.exec(head)?.[1] ?? "";
    const name = /(?:^|;)\s*name="([^"]*)"/i.exec(disposition)?.[1];
    if (name === undefined) throw new Error("bad_request");
    if (!parts.has(name)) parts.set(name, { data: body.subarray(end + 4, close), file: /(?:^|;)\s*filename\*?=/i.test(disposition) });
    at = close + next.length;
  }
}

async function readUpload(request, L, declared) {
  let body;
  try {
    body = new Uint8Array(await request.arrayBuffer());
  } catch {
    throw new Error("bad_request");
  }
  if (body.length > declared) throw new Error("too_large");
  const form = parseMultipart(body, request.headers.get("Content-Type"));
  // The editable copy travels apart since 5.3 N (PUT /exports/<id>/document): a build that still sends it in the form
  // is told so, rather than having its copy dropped without a word.
  if (form.has("document")) throw new Error("document_separate");
  const image = form.get("image");
  if (!image || !image.file) throw new Error("bad_request");
  if (image.data.length > L.maxBytes) throw new Error("too_large");
  let meta = {};
  const rawMeta = form.get("meta");
  if (rawMeta && !rawMeta.file && rawMeta.data.length) {
    if (rawMeta.data.length > L.maxSidecarBytes + 4096) throw new Error("bad_sidecar");
    try {
      meta = JSON.parse(new TextDecoder().decode(rawMeta.data));
    } catch {
      throw new Error("bad_request");
    }
    if (meta === null || typeof meta !== "object" || Array.isArray(meta)) throw new Error("bad_request");
  }
  return { bytes: image.data, meta };
}

const STATUS_OF = { bad_request: 400, document_separate: 400, bad_sidecar: 400, bad_document: 400, too_large: 413, too_many_pixels: 413, unsupported_format: 415, malformed: 422, animated: 415 };

const LANGUAGE_CODES = new Set(LANGUAGES.map((l) => l.code));

/**
 * What the main version says of its languages (`meta.language`, `meta.languages`; issue #258): its own, and the full list
 * of the others. The versions that are no longer in the list end. An app that names none changes nothing.
 */
async function applyLanguages(env, ctx, id, meta) {
  if (!Array.isArray(meta.languages)) return;
  const others = meta.languages.filter((l) => LANGUAGE_CODES.has(l));
  await env.SHARE_DB.prepare("UPDATE publications SET lang = ? WHERE id = ?").bind(LANGUAGE_CODES.has(meta.language) ? meta.language : null, id).run();
  const { results } = await env.SHARE_DB.prepare(
    "SELECT id, rendition_key, rendition_version FROM publications WHERE base_id = ? AND status = 'active' AND (lang IS NULL OR lang NOT IN (SELECT value FROM json_each(?)))",
  ).bind(id, JSON.stringify(others)).all();
  await endPublications(env, ctx, results, "deleted", "language");
}

/** What an app gets for a version in another language: the main page's address in that language, and its own file. */
const describeLanguage = (origin, base, row, lang) => ({ id: row.public_id, language: lang, url: `${addresses(origin, base).url}?lang=${lang}`, raw_url: addresses(origin, row).permanent_raw_url });

/** POST /exports publishes a picture; with `version` ({ id, lang }), PUT /exports/<id>/languages/<lang>: its version in another language. */
async function handleCreate(request, env, ctx, key, version = null) {
  if (version && !LANGUAGE_CODES.has(version.lang)) return apiError("bad_request", 400);
  const L = limits(env);
  // A length is required: the limits count it before the body is read, and the body is never buffered blindly.
  const declared = Number(request.headers.get("Content-Length") ?? NaN);
  if (!Number.isSafeInteger(declared) || declared <= 0) return apiError("length_required", 411);
  // The picture and its facts only (5.3 N): the editable copy is sent apart, so the form is never much larger.
  if (declared > L.maxBytes + L.maxSidecarBytes + 64 * 1024) return apiError("too_large", 413);
  if (env.SHARE_DISABLED === "1") return apiError("unavailable", 503, { "Retry-After": "3600" });
  const ip = await ipHash(request, env);

  let owner = await ownerOfKey(env, key);
  if (!owner && version) return apiError("not_found", 404);
  if (!owner) {
    const recent = await count(env, "SELECT COUNT(*) AS n FROM events WHERE ip_hash = ? AND kind = 'register' AND created_at > ?", ip, now(env) - DAY);
    if (recent >= L.newDevicesPerIpDay) {
      await logEvent(env, "refused", { ip, detail: "new_devices" }).run();
      return apiError("rate_limited", 429, { "Retry-After": "3600" });
    }
    owner = await registerDevice(env, key, ip, clientLabel(clientOf(request)));
  }
  if (owner.state !== "active") {
    await logEvent(env, "refused", { ownerId: owner.id, ip, detail: "suspended" }).run();
    return apiError("suspended", 403);
  }
  // The main version this one belongs to; another device's, a version in another language or an ended one: not found.
  let base = null;
  if (version) {
    base = isPublicId(version.id) ? await env.SHARE_DB.prepare(`SELECT p.id, p.lang, ${PUBLIC_FIELDS} FROM publications p JOIN owners o ON o.id = p.owner_id WHERE p.public_id = ? AND p.owner_id = ? AND p.status = 'active' AND p.base_id IS NULL`)
      .bind(version.id, owner.id).first() : null;
    if (!base) return apiError("not_found", 404);
    if (base.lang === version.lang) return apiError("bad_request", 400); // the main version is in that language
  }

  // Limits first, before reading the body (the declared size stands for the file until it is read).
  const limited = await rateLimited(env, owner, ip, declared);
  if (limited) {
    await logEvent(env, "refused", { ownerId: owner.id, ip, detail: limited }).run();
    return apiError(limited === "global_bytes" ? "busy" : "rate_limited", 429, { "Retry-After": limited === "device_day" || limited === "global_bytes" ? "86400" : "3600" });
  }
  // The app's version, system, architecture and channel (src/client.js): the numbers of the support window (S6).
  if (!(await admit(env, "attempt", owner, ip, declared, clientLabel(clientOf(request))))) return apiError("rate_limited", 429, { "Retry-After": "3600" });

  let upload;
  try {
    upload = await readUpload(request, L, declared);
  } catch (error) {
    return apiError(error.message, STATUS_OF[error.message] ?? 400);
  }
  let image;
  try {
    image = inspectImage(upload.bytes);
  } catch (error) {
    if (error instanceof ImageError) {
      await logEvent(env, "refused", { ownerId: owner.id, ip, detail: error.code }).run();
      return apiError(error.code, STATUS_OF[error.code] ?? 422);
    }
    throw error;
  }
  if (image.width * image.height > L.maxPixels) return apiError("too_many_pixels", 413);
  if (image.bytes.length > L.maxBytes) return apiError("too_large", 413);

  const hash = await sha256Hex(image.bytes);
  if (await env.SHARE_DB.prepare("SELECT 1 AS x FROM blocked_hashes WHERE content_hash = ?").bind(hash).first()) {
    await logEvent(env, "refused", { ownerId: owner.id, ip, detail: "blocked_hash" }).run();
    return apiError("refused", 403);
  }

  // Everything that can refuse the upload is checked before anything is stored.
  let sidecar;
  try {
    sidecar = cleanSidecar(upload.meta.sidecar, image);
  } catch (error) {
    return apiError(error?.message === "sidecar_too_new" ? "sidecar_too_new" : "bad_sidecar", 400);
  }
  const sidecarText = sidecar ? JSON.stringify(sidecar) : null;
  if (sidecarText && sidecarText.length > L.maxSidecarBytes) return apiError("bad_sidecar", 400);
  const title = base ? base.title : cleanTitle(upload.meta.title, L.maxTitle);
  const declaredVersion = typeof upload.meta.app_version === "string" ? upload.meta.app_version : clientOf(request)?.version ?? "";
  const appVersion = declaredVersion.replace(/[^0-9A-Za-z.+-]/g, "").slice(0, 32);
  const origin = new URL(request.url).origin;

  // The same picture published again by the same device gets the same link (and keeps its editable copy, if any).
  const same = await env.SHARE_DB.prepare(`SELECT p.id, p.document_key, ${PUBLIC_FIELDS} FROM publications p JOIN owners o ON o.id = p.owner_id WHERE p.owner_id = ? AND p.content_hash = ? AND p.status = 'active' AND ${base ? "p.base_id = ? AND p.lang = ?" : "p.base_id IS NULL AND p.title = ?"} LIMIT 1`)
    .bind(owner.id, hash, ...(base ? [base.id, version.lang] : [title])).first();
  if (same && base) return json(describeLanguage(origin, base, same, version.lang), 200);
  if (same) {
    await applyLanguages(env, ctx, same.id, upload.meta);
    return json(await describeOwned(env, origin, same), 200);
  }

  // Storage of the owner's plan (stage 2): the masters' bytes of their live pictures, and their editable copies.
  // Identical bytes count again.
  const used = await storageUsed(env, owner.id);
  if (used.bytes + image.bytes.length > storageLimit(L, owner, now(env))) {
    await logEvent(env, "refused", { ownerId: owner.id, ip, detail: "quota" }).run();
    await later(ctx, () => checkStorage(env, owner, origin, { refused: true }));
    return apiError("quota_exceeded", 403);
  }

  // Master: content-addressed, shared by identical uploads. Recipe "none": the rendition is the master's object.
  const masterKey = `m/${hash}`;
  const id = newInternalId();
  const t = now(env);
  const sidecarKey = sidecarText ? `x/${id}.json` : null;
  let row;
  let rendition;
  try {
    if (!(await env.SHARE.head(masterKey))) {
      await env.SHARE.put(masterKey, image.bytes, { httpMetadata: { contentType: FORMATS[image.format].mime }, sha256: hash });
    }
    if (sidecarKey) await env.SHARE.put(sidecarKey, sidecarText, { httpMetadata: { contentType: "application/json" } });
    // The rendition the owner's plan asks for: the master itself, or (Free) the master with the strip under it.
    rendition = await makeRendition(env, origin, { key: masterKey, hash, format: image.format, width: image.width, height: image.height, size: image.bytes.length, bytes: image.bytes },
      desiredRecipe(env, owner.plan, false));
    row = await insertPublication();
  } finally {
    // Nothing stored may stay without a publication: on any failure, drop what no other publication uses.
    if (!row) await dropFiles(env, { id, master_key: masterKey, rendition_key: rendition?.key ?? masterKey, sidecar_key: sidecarKey }).catch(() => {});
  }
  if (!row) return apiError("unavailable", 503);
  // Someone else's copy of the same picture may have been deleted since the check above, and its files with it: this
  // publication is now in the database (so nothing deletes them any more), and what is missing is stored again.
  if (!(await env.SHARE.head(masterKey))) {
    await env.SHARE.put(masterKey, image.bytes, { httpMetadata: { contentType: FORMATS[image.format].mime }, sha256: hash });
  }
  if (rendition.key !== masterKey && !(await env.SHARE.head(rendition.key))) {
    await makeRendition(env, origin, { key: masterKey, hash, format: image.format, width: image.width, height: image.height, size: image.bytes.length, bytes: image.bytes }, rendition.recipe);
  }
  // The storage reminders (issue #287 §3.9): 80 %, then full.
  await later(ctx, () => checkStorage(env, owner, origin));
  if (base) {
    // the version it replaces ends once the new one is there
    const { results } = await env.SHARE_DB.prepare("SELECT id, rendition_key, rendition_version FROM publications WHERE base_id = ? AND lang = ? AND id != ? AND status = 'active'").bind(base.id, version.lang, id).all();
    await endPublications(env, ctx, results, "deleted", "language");
    return json(describeLanguage(origin, base, row, version.lang), 201);
  }
  await applyLanguages(env, ctx, id, upload.meta);
  return json(await describeOwned(env, origin, row), 201);

  async function insertPublication() {
    for (let attempt = 0; attempt < 4; attempt++) {
      const publicId = newPublicId();
      const slug = newSlug(title);
      try {
        // Only for an owner that still stands: the account may have been deleted, suspended, or this device merged into
        // an account, while the picture was on its way (the app's next try then finds the right owner, or key_revoked).
        const inserted = await env.SHARE_DB.prepare(
            `INSERT INTO publications (id, public_id, owner_id, slug, title, format, width, height, bytes, content_hash, master_key,
              recipe, rendition_key, rendition_format, rendition_width, rendition_height, rendition_bytes, rendition_version,
              sidecar_key, sidecar_version, app_version, created_at, expires_at, base_id, lang)
             SELECT ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?
              WHERE EXISTS (SELECT 1 FROM owners WHERE id = ? AND state = 'active' AND merged_into IS NULL AND deleted_at IS NULL)
                AND ${base ? "EXISTS (SELECT 1 FROM publications WHERE id = ? AND status = 'active')" : "1"}`,
          ).bind(id, publicId, owner.id, slug, title, image.format, image.width, image.height, image.bytes.length, hash, masterKey,
            rendition.recipe, rendition.key, rendition.format, rendition.width, rendition.height, rendition.bytes, rendition.version,
            sidecarKey, sidecar ? sidecar.schema_version : null, appVersion, t, t + L.retentionDays * DAY, base?.id ?? null, version?.lang ?? null, owner.id, ...(base ? [base.id] : [])).run();
        if (!inserted?.meta?.changes) return null;
        await logEvent(env, "upload", { ownerId: owner.id, ip, bytes: image.bytes.length }).run();
        return { public_id: publicId, slug, status: "active", title, rendition_format: rendition.format, rendition_width: rendition.width,
          rendition_height: rendition.height, rendition_bytes: rendition.bytes, created_at: t, last_viewed_at: null,
          expires_at: t + L.retentionDays * DAY, page_views: 0, raw_hits: 0, recipe: rendition.recipe, namespace: owner.namespace, plan: owner.plan,
          document_bytes: 0, document_updated_at: null, updated_at: null, document_version: null };
      } catch (error) {
        if (!/UNIQUE/i.test(String(error?.message))) throw error; // a public id or slug already taken: draw again
      }
    }
    return null; // four draws all taken: practically impossible
  }
}

// ---- the list, by page (5.3 G) ----

// Each order is one key and the public id to break ties, both in the same direction, so a cursor ("after this key and
// this id") is stable while pictures are added or removed.
const LIST_SORTS = {
  newest: { key: () => "p.created_at", desc: true },
  oldest: { key: () => "p.created_at", desc: false },
  title: { key: () => "p.title COLLATE NOCASE", desc: false },
  views: { key: () => "(p.page_views + p.raw_hits)", desc: true },
  size: { key: () => "(p.rendition_bytes + p.document_bytes)", desc: true },
  // The soonest to expire first; a paid plan's pictures do not expire (the order is then the public id).
  expiry: { key: (owner) => (isPaid(owner.plan) ? "0" : "COALESCE(p.expires_at, 9000000000000000)"), desc: false },
};
export const LIST_SORT_NAMES = Object.keys(LIST_SORTS);

const toBase64Url = (text) => btoa(String.fromCharCode(...new TextEncoder().encode(text))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
function fromBase64Url(text) {
  const bin = atob(text.replace(/-/g, "+").replace(/_/g, "/"));
  return new TextDecoder().decode(Uint8Array.from(bin, (c) => c.charCodeAt(0)));
}

/** An opaque cursor: the order, then the last key and id of the page. */
const encodeCursor = (sort, key, id) => toBase64Url(JSON.stringify([sort, key, id]));
function decodeCursor(text, sort) {
  try {
    if (text.length > 600) return null;
    const [s, key, id] = JSON.parse(fromBase64Url(text));
    return s === sort && (typeof key === "number" || typeof key === "string") && isPublicId(id) ? { key, id } : null;
  } catch {
    return null;
  }
}

/** A search for LIKE: its wildcards are taken literally. */
const likePattern = (q) => `%${q.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;

/**
 * One page of an owner's publications. `params`: URLSearchParams of the request. Throws "bad_request" on a value it
 * cannot read. With no parameter: the first `listLimit` publications, newest first (S3).
 */
export async function listPublications(env, owner, params, { expiringWithin = 0 } = {}) {
  const L = limits(env);
  const sort = params.get("sort") || "newest";
  if (!LIST_SORTS[sort]) throw new Error("bad_request");
  let limit = L.listLimit;
  if (params.get("limit")) {
    limit = Number(params.get("limit"));
    if (!Number.isSafeInteger(limit) || limit < 1) throw new Error("bad_request");
  }
  limit = Math.min(limit, L.listMax);
  const where = ["p.owner_id = ?", "p.status != 'deleted'", "p.base_id IS NULL"]; // a version in another language follows its main one
  const args = [owner.id];
  const q = (params.get("q") ?? "").normalize("NFC").trim().slice(0, 200);
  if (q) {
    // Titles, tag names (compared as tags are: without case) and the address, as the web library does.
    where.push(`(p.title LIKE ? ESCAPE '\\' OR p.slug LIKE ? ESCAPE '\\' OR p.public_id = ?
      OR EXISTS (SELECT 1 FROM publication_tags pt JOIN tags t ON t.id = pt.tag_id WHERE pt.publication_id = p.id AND t.name_key LIKE ? ESCAPE '\\'))`);
    args.push(likePattern(q), likePattern(q), q, likePattern(tagKey(q)));
  }
  // Folders (5.3 R): what is directly in a folder, or at the root (no folder, or one that no longer exists). With no
  // `folder`, every picture: folders never hide a picture from an app that does not know them (S3).
  const folder = params.get("folder");
  if (folder === "root" || folder === "none") {
    where.push("(p.folder_id IS NULL OR NOT EXISTS (SELECT 1 FROM folders f WHERE f.id = p.folder_id AND f.owner_id = p.owner_id))");
  } else if (folder) {
    where.push("p.folder_id = ? AND EXISTS (SELECT 1 FROM folders f WHERE f.id = p.folder_id AND f.owner_id = p.owner_id)");
    args.push(folder.slice(0, 64));
  }
  // Tags: every `tag` given is on the picture (names compared as tags are).
  for (const name of params.getAll("tag").slice(0, 20)) {
    const key = tagKey(name.normalize("NFC").replace(/\s+/g, " ").trim());
    if (!key) continue;
    where.push("EXISTS (SELECT 1 FROM publication_tags pt JOIN tags t ON t.id = pt.tag_id WHERE pt.publication_id = p.id AND t.name_key = ?)");
    args.push(key);
  }
  // The web library's "Expiring soon" (not a parameter of the app's API): live pictures of a plan that expires, whose
  // expiry is within `expiringWithin` ms. A paid plan's pictures never expire: none.
  if (expiringWithin > 0) {
    if (isPaid(owner.plan)) where.push("0");
    else {
      where.push("p.status = 'active' AND p.expires_at IS NOT NULL AND p.expires_at <= ?");
      args.push(now(env) + expiringWithin);
    }
  }
  const total = await count(env, `SELECT COUNT(*) AS n FROM publications p WHERE ${where.join(" AND ")}`, ...args);

  const order = LIST_SORTS[sort];
  const key = order.key(owner);
  const dir = order.desc ? "DESC" : "ASC";
  const cmp = order.desc ? "<" : ">";
  const page = [...where];
  const pageArgs = [...args];
  const cursorText = params.get("cursor");
  if (cursorText) {
    const cursor = decodeCursor(cursorText, sort);
    if (!cursor) throw new Error("bad_request");
    page.push(`(${key} ${cmp} ? OR (${key} = ? AND p.public_id ${cmp} ?))`);
    pageArgs.push(cursor.key, cursor.key, cursor.id);
  }
  const { results } = await env.SHARE_DB.prepare(
    `SELECT ${PUBLIC_FIELDS}, ${key} AS sort_key FROM publications p JOIN owners o ON o.id = p.owner_id WHERE ${page.join(" AND ")}
     ORDER BY ${key} ${dir}, p.public_id ${dir} LIMIT ?`,
  ).bind(...pageArgs, limit + 1).all();
  const rows = results.slice(0, limit);
  const last = rows.at(-1);
  return { rows, total, next_cursor: results.length > limit ? encodeCursor(sort, last.sort_key, last.public_id) : null };
}

async function handleList(request, env, key) {
  const owner = await ownerOfKey(env, key);
  if (!owner) return json({ exports: [], next_cursor: null, total: 0 });
  const url = new URL(request.url);
  const page = await ownedPage(env, owner, url.searchParams, url.origin);
  return page ? json({ exports: page.items, next_cursor: page.next_cursor, total: page.total }) : apiError("bad_request", 400);
}

/**
 * One page of an owner's publications as the owner sees them (describeOwned): `{items, next_cursor, total}`, or null
 * when a parameter cannot be read. Shared by the app's API and the web library (src/library.js).
 */
export async function ownedPage(env, owner, params, origin, options = {}) {
  let page;
  try {
    page = await listPublications(env, owner, params, options);
  } catch (error) {
    if (error.message === "bad_request") return null;
    throw error;
  }
  const items = await Promise.all(page.rows.map((r) => describeOwned(env, origin, r)));
  return { items, next_cursor: page.next_cursor, total: page.total };
}

// ---- changing a picture's facts (5.3 H, R) ----

const CHANGE_KEYS = ["title", "folder_id", "tags"];

/**
 * The change a request body asks for: any of `{title, folder_id, tags}`, or `{delete: true}` when `allowDelete`. A
 * field left out is not touched; unknown fields are ignored. `folder_id`: an id or null (the root); `tags`: the full
 * list of the picture's tags. Throws an error code.
 */
export function readChange(body, L, allowDelete = false) {
  if (!body || typeof body !== "object" || Array.isArray(body)) throw new Error("bad_request");
  if (allowDelete && body.delete !== undefined) {
    if (body.delete !== true || CHANGE_KEYS.some((f) => f in body)) throw new Error("bad_request");
    return { delete: true };
  }
  const change = {};
  if ("title" in body) {
    if (typeof body.title !== "string") throw new Error("bad_request");
    change.title = cleanTitle(body.title, L.maxTitle);
  }
  if ("folder_id" in body) change.folder_id = readFolderId(body.folder_id);
  if ("tags" in body) change.tags = readTags(body.tags, L);
  return change;
}

/** The statements that give `row` the title `title` at `t`, and the row after them; null when it is the same title. */
function titleChange(env, row, title, t) {
  if (title === row.title) return null;
  const db = env.SHARE_DB;
  if (slugBase(title) === slugBase(row.title)) {
    return { statements: [db.prepare("UPDATE publications SET title = ?, updated_at = ? WHERE id = ?").bind(title, t, row.id)], row: { ...row, title, updated_at: t } };
  }
  const slug = newSlug(title);
  return {
    statements: [
      db.prepare("INSERT OR REPLACE INTO slug_aliases (owner_id, slug, publication_id, created_at) VALUES (?, ?, ?, ?)").bind(row.owner_id, row.slug, row.id, t),
      db.prepare("DELETE FROM slug_aliases WHERE owner_id = ? AND slug = ?").bind(row.owner_id, slug),
      db.prepare("UPDATE publications SET title = ?, slug = ?, updated_at = ? WHERE id = ?").bind(title, slug, t, row.id),
    ],
    row: { ...row, title, slug, updated_at: t },
  };
}

/**
 * Gives a publication a new title. The slug follows the title, and the former slug stays an alias that redirects to
 * the new one (src/share-public.js); the permanent /s/<id> address never changes.
 */
export async function setTitle(env, row, title) {
  for (let attempt = 0; attempt < 4; attempt++) {
    const change = titleChange(env, row, title, now(env));
    if (!change) return row;
    try {
      await env.SHARE_DB.batch(change.statements);
      return change.row;
    } catch (error) {
      if (!/UNIQUE/i.test(String(error?.message))) throw error; // the new slug is taken: draw again
    }
  }
  throw new Error("could not draw a slug");
}

const CHANGE_FIELDS = `p.id, p.owner_id, p.master_key, p.rendition_key, p.rendition_version, p.sidecar_key, p.document_key, ${PUBLIC_FIELDS}`;

/** The rows of `ids` that belong to `ownerId` (D1 binds at most 100 values a statement). */
async function ownedRows(env, ownerId, ids) {
  const rows = new Map();
  for (let i = 0; i < ids.length; i += 90) {
    const chunk = ids.slice(i, i + 90);
    const { results } = await env.SHARE_DB.prepare(
      `SELECT ${CHANGE_FIELDS} FROM publications p JOIN owners o ON o.id = p.owner_id WHERE p.owner_id = ? AND p.public_id IN (${chunk.map(() => "?").join(", ")})`,
    ).bind(ownerId, ...chunk).all();
    for (const r of results) rows.set(r.public_id, r);
  }
  return rows;
}

/** Whether a row's facts can change: a deleted picture, or one a moderator removed, has none any more. */
const changeable = (row) => Boolean(row) && (row.status === "active" || row.status === "expired");

/**
 * Applies one change to some of the owner's rows, in a bounded number of database calls (one batch, whatever the
 * number of pictures). Rows that cannot change are skipped. The last write wins on each field. Returns the rows changed.
 */
async function applyChanges(env, ownerId, rows, change) {
  const live = rows.filter(changeable);
  if (!live.length) return live;
  const db = env.SHARE_DB;
  const t = now(env);
  const ids = live.map((r) => r.id);
  const statements = [];
  if (change.folder_id !== undefined) {
    // A folder that no longer exists (deleted on another device): the pictures land in the root.
    const folder = await existingFolder(env, ownerId, change.folder_id);
    statements.push(db.prepare("UPDATE publications SET folder_id = ?, updated_at = ? WHERE id IN (SELECT value FROM json_each(?))").bind(folder, t, JSON.stringify(ids)));
  }
  if (change.tags !== undefined) {
    statements.push(...tagStatements(env, ownerId, ids, change.tags, t));
    statements.push(db.prepare("UPDATE publications SET updated_at = ? WHERE id IN (SELECT value FROM json_each(?))").bind(t, JSON.stringify(ids)));
  }
  const titles = change.title === undefined ? [] : live.map((r) => titleChange(env, r, change.title, t)).filter(Boolean);
  const all = [...statements, ...titles.flatMap((c) => c.statements)];
  if (!all.length) return live;
  try {
    await db.batch(all);
  } catch (error) {
    // A new slug already taken (practically never): the other fields first, then each title with fresh draws.
    if (!titles.length || !/UNIQUE/i.test(String(error?.message))) throw error;
    if (statements.length) await db.batch(statements);
    for (const r of live) await setTitle(env, r, change.title);
  }
  return live;
}

async function readJson(request, max) {
  const text = await request.text();
  if (text.length > max) throw new Error("too_large");
  try {
    return JSON.parse(text);
  } catch {
    throw new Error("bad_request");
  }
}

const CHANGE_STATUS = { bad_request: 400, invalid_name: 400, too_many_tags: 400, too_large: 413 };

/** PATCH /api/share/exports/<id>: changes the facts given, answers the publication. */
async function handlePatch(request, env, key, publicId) {
  return patchPicture(request, env, await ownerOfKey(env, key), publicId);
}

/** PATCH of one publication for `owner` (the app's key or a web library session): the change, then the publication. */
export async function patchPicture(request, env, owner, publicId) {
  if (!owner || !isPublicId(publicId)) return apiError("not_found", 404);
  let change;
  try {
    change = readChange(await readJson(request, 16 * 1024), limits(env));
  } catch (error) {
    return apiError(error.message, CHANGE_STATUS[error.message] ?? 400);
  }
  const row = (await ownedRows(env, owner.id, [publicId])).get(publicId);
  if (!changeable(row)) return apiError("not_found", 404);
  await applyChanges(env, owner.id, [row], change);
  if (Object.keys(change).length) await logEvent(env, "change", { ownerId: owner.id, detail: Object.keys(change).join(",") }).run();
  const after = (await ownedRows(env, owner.id, [publicId])).get(publicId);
  return json(await describeOwned(env, new URL(request.url).origin, after));
}

/**
 * POST /api/share/exports/batch: `{ids, change}`, the change of PATCH or `{delete: true}`, for at most `batchMax` ids
 * (more: 413 too_large; the app splits a larger selection). Answers each id's result, so a partial success shows.
 * Whatever the number of ids, it makes a bounded number of calls (Workers limit subrequests per request).
 */
async function handleBatch(request, env, ctx, key) {
  return batchPictures(request, env, ctx, await ownerOfKey(env, key));
}

/** POST …/batch for `owner` (the app's key or a web library session; null: an owner never seen). */
export async function batchPictures(request, env, ctx, owner) {
  const L = limits(env);
  let ids, change;
  try {
    const body = await readJson(request, 256 * 1024);
    if (!body || typeof body !== "object" || !Array.isArray(body.ids) || body.ids.some((id) => typeof id !== "string")) throw new Error("bad_request");
    if (body.ids.length > L.batchMax) throw new Error("too_large");
    change = readChange(body.change, L, true);
    ids = body.ids;
  } catch (error) {
    return apiError(error.message, CHANGE_STATUS[error.message] ?? 400);
  }
  if (!owner) return json({ results: ids.map((id) => ({ id, ok: false, error: "not_found" })) });
  const unique = [...new Set(ids.filter(isPublicId))];
  const rows = await ownedRows(env, owner.id, unique);
  const ok = new Set();
  if (change.delete) {
    const live = [...rows.values()].filter(changeable);
    await endPublications(env, ctx, live, "deleted", "owner");
    if (live.length) await logEvent(env, "delete", { ownerId: owner.id, detail: `batch:${live.length}` }).run();
    // Already deleted, or removed by a moderator: gone either way, as DELETE answers 204.
    for (const id of rows.keys()) ok.add(id);
  } else {
    const changed = await applyChanges(env, owner.id, [...rows.values()], change);
    for (const r of changed) ok.add(r.public_id);
    if (changed.length && Object.keys(change).length) await logEvent(env, "change", { ownerId: owner.id, detail: `batch:${changed.length}:${Object.keys(change).join(",")}` }).run();
  }
  return json({ results: ids.map((id) => (ok.has(id) ? { id, ok: true } : { id, ok: false, error: "not_found" })) });
}

/** Removes a publication's stored files: its sidecar, and its master and rendition unless another publication uses them. */
export async function dropFiles(env, row) {
  await dropFilesMany(env, [row]);
}

/** R2 deletes at most this many keys a call. */
const R2_DELETE_MAX = 1000;

/**
 * Removes the stored files of several publications in a bounded number of calls: one query for the masters and
 * renditions still used by another live publication, then R2 deletes of up to 1000 keys each.
 */
export async function dropFilesMany(env, rows) {
  if (!rows.length) return;
  const own = new Set();
  const shared = new Set();
  for (const row of rows) {
    for (const k of [row.sidecar_key, row.document_key]) if (k) own.add(k);
    for (const k of [row.master_key, row.rendition_key]) if (k) shared.add(k);
  }
  if (shared.size) {
    const { results } = await env.SHARE_DB.prepare(
      `SELECT k.value AS k FROM json_each(?) k WHERE EXISTS (SELECT 1 FROM publications p WHERE (p.master_key = k.value OR p.rendition_key = k.value)
        AND p.status IN ('active', 'expired') AND p.files_dropped = 0 AND p.id NOT IN (SELECT e.value FROM json_each(?) e))`,
    ).bind(JSON.stringify([...shared]), JSON.stringify(rows.map((r) => r.id))).all();
    const used = new Set(results.map((r) => r.k));
    for (const k of shared) if (!used.has(k)) own.add(k);
  }
  const keys = [...own];
  for (let i = 0; i < keys.length; i += R2_DELETE_MAX) await env.SHARE.delete(keys.slice(i, i + R2_DELETE_MAX));
}

/** Ends a publication (deleted, expired or removed): its addresses answer 410 from now on. */
export async function endPublication(env, ctx, row, status, reason = "") {
  await endPublications(env, ctx, [row], status, reason);
}

// Cached renditions purged at most per request: purging is tidiness only (every public request reads the status in
// D1 first, so a deleted picture is never served from the cache), and each purge is a subrequest.
const PURGE_MAX = 50;

/**
 * Ends several publications at once, in a bounded number of calls whatever their number: one update, then (after the
 * answer) their files in bulk (dropFilesMany).
 */
export async function endPublications(env, ctx, rows, status, reason = "") {
  if (!rows.length) return;
  const t = now(env);
  const db = env.SHARE_DB;
  // the versions in other languages end with their main one
  const { results: versions } = await db.prepare("SELECT id, rendition_key, rendition_version FROM publications WHERE base_id IN (SELECT value FROM json_each(?)) AND status IN ('active', 'expired')")
    .bind(JSON.stringify(rows.map((r) => r.id))).all();
  rows = [...rows, ...versions];
  const ids = JSON.stringify(rows.map((r) => r.id));
  await db.prepare("UPDATE publications SET status = ?, ended_at = ?, end_reason = ? WHERE id IN (SELECT value FROM json_each(?))").bind(status, t, reason, ids).run();
  const work = (async () => {
    if (status !== "expired") {
      // Read again now that nothing can change them: an editable copy may have arrived since `rows` were read.
      const { results: ended } = await db.prepare("SELECT id, master_key, rendition_key, sidecar_key, document_key FROM publications WHERE id IN (SELECT value FROM json_each(?))").bind(ids).all();
      await dropFilesMany(env, ended);
      await db.prepare("UPDATE publications SET files_dropped = 1 WHERE id IN (SELECT value FROM json_each(?))").bind(ids).run();
    }
    for (const row of rows.slice(0, PURGE_MAX)) await purgeCache(row);
  })();
  if (ctx?.waitUntil) ctx.waitUntil(work.catch((e) => console.error("share cleanup failed", e?.name)));
  else await work;
}

// Cache of rendition bytes (Cache API), keyed by the rendition's key and version: never shared between publications'
// states, since every public request reads the status in D1 first. See src/share-public.js.
export const cacheKey = (row) => `https://share-cache.skitchcraft.invalid/${row.rendition_key}/${row.rendition_version}`;

export async function purgeCache(row) {
  if (typeof caches === "undefined") return;
  await caches.default.delete(cacheKey(row));
}

async function handleDelete(request, env, ctx, key, publicId) {
  const owner = await ownerOfKey(env, key);
  if (!owner || !isPublicId(publicId)) return apiError("not_found", 404);
  const row = await env.SHARE_DB.prepare("SELECT id, status, master_key, rendition_key, rendition_version, sidecar_key, document_key FROM publications WHERE public_id = ? AND owner_id = ?")
    .bind(publicId, owner.id).first();
  if (!row) return apiError("not_found", 404); // also another device's: nothing tells them apart
  // A moderator's removal keeps its status and reason (the audit trail); the owner sees it gone either way.
  if (row.status === "active" || row.status === "expired") {
    await endPublication(env, ctx, row, "deleted", "owner");
    await logEvent(env, "delete", { ownerId: owner.id }).run();
  }
  return new Response(null, { status: 204, headers: { "Cache-Control": "no-store" } });
}

/**
 * The editable document of `publicId` for its owner `ownerId` (the app's device key or a web session), as a download;
 * 404 when it is another owner's, has none, or is no longer live. Never cached, never shown inline.
 */
export async function documentResponse(env, ownerId, publicId, request) {
  if (!isPublicId(publicId)) return apiError("not_found", 404);
  const row = await env.SHARE_DB.prepare("SELECT slug, title, document_key FROM publications WHERE public_id = ? AND owner_id = ? AND status = 'active'").bind(publicId, ownerId).first();
  const object = row?.document_key ? await env.SHARE.get(row.document_key) : null;
  if (!object) return apiError("not_found", 404);
  const name = `${(row.title || row.slug).replace(/[^\p{L}\p{N} ._-]/gu, "").trim().slice(0, 80) || "document"}.skitchcraft`;
  // Streamed from storage: a copy of up to 90 MB is never held whole in memory (5.3 N).
  return new Response(request?.method === "HEAD" ? null : object.body, {
    status: 200,
    headers: {
      "Content-Type": "application/x-skitchcraft",
      "Content-Length": String(object.size),
      "Content-Disposition": `attachment; filename="document.skitchcraft"; filename*=UTF-8''${encodeURIComponent(name)}`,
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
      "Content-Security-Policy": "default-src 'none'; sandbox",
      "X-Robots-Tag": "noindex",
    },
  });
}

// ---- the editable copy, sent apart (5.3 N) ----

/** A copy's `.skitchcraft` version, from X-SkitchCraft-Document-Version: 1 when absent, null when malformed. */
export function documentVersionOf(header) {
  if (header === null || header === undefined) return 1;
  if (!/^[0-9]{1,3}$/.test(header.trim())) return null;
  const v = Number(header.trim());
  return v >= 1 && v < 1000 ? v : null;
}

/**
 * PUT /api/share/exports/<id>/document: the owner's editable copy of a picture, the `.skitchcraft` file as the raw
 * body. Every limit is checked on the declared length before a byte is read; the body then goes straight to storage
 * (never whole in memory), under a new key each time, so that a copy that fails its check leaves the previous one in
 * place. Once stored, the copy's first and last bytes are read back to recognize the file; anything else is erased.
 * Sending the same file again gives the same result: the method is idempotent by nature.
 */
async function handleDocumentPut(request, env, ctx, key, publicId) {
  const L = limits(env);
  const owner = await ownerOfKey(env, key);
  if (!owner || !isPublicId(publicId)) return apiError("not_found", 404);
  if (owner.state !== "active") return apiError("suspended", 403);
  const declared = Number(request.headers.get("Content-Length") ?? NaN);
  if (!Number.isSafeInteger(declared) || declared <= 0 || !request.body) return apiError("length_required", 411);
  if (declared > L.maxDocumentBytes) return apiError("too_large", 413);
  const version = documentVersionOf(request.headers.get("X-SkitchCraft-Document-Version"));
  if (version === null) return apiError("bad_request", 400);
  if (env.SHARE_DISABLED === "1") return apiError("unavailable", 503, { "Retry-After": "3600" });
  const row = await env.SHARE_DB.prepare("SELECT id, document_key, document_bytes FROM publications WHERE public_id = ? AND owner_id = ? AND status = 'active'")
    .bind(publicId, owner.id).first();
  if (!row) return apiError("not_found", 404); // also another device's: nothing tells them apart
  const ip = await ipHash(request, env);
  // The previous copy is replaced: only the difference counts against the storage.
  const used = await storageUsed(env, owner.id);
  if (used.bytes - Number(row.document_bytes ?? 0) + declared > storageLimit(L, owner, now(env))) {
    await logEvent(env, "refused", { ownerId: owner.id, ip, detail: "quota" }).run();
    await later(ctx, () => checkStorage(env, owner, new URL(request.url).origin, { refused: true }));
    return apiError("quota_exceeded", 403);
  }
  const t = now(env);
  const sent = await count(env, "SELECT COUNT(*) AS n FROM events WHERE owner_id = ? AND kind = 'document' AND created_at > ?", owner.id, t - HOUR);
  const total = await count(env, "SELECT COALESCE(SUM(bytes), 0) AS n FROM events WHERE kind IN ('attempt', 'document') AND created_at > ?", t - DAY);
  if (sent >= L.deviceHour || total + declared > L.globalDailyBytes) {
    await logEvent(env, "refused", { ownerId: owner.id, ip, detail: sent >= L.deviceHour ? "document_hour" : "global_bytes" }).run();
    return apiError(sent >= L.deviceHour ? "rate_limited" : "busy", 429, { "Retry-After": sent >= L.deviceHour ? "3600" : "86400" });
  }
  if (!(await admit(env, "document", owner, ip, declared))) return apiError("rate_limited", 429, { "Retry-After": "3600" });

  const newKey = `d/${row.id}-${t.toString(36)}-${crypto.randomUUID().slice(0, 8)}.skitchcraft`;
  // A body of a known length (R2 needs one); FixedLengthStream also fails a body longer or shorter than declared.
  let body = request.body;
  if (typeof FixedLengthStream === "function") {
    const { readable, writable } = new FixedLengthStream(declared);
    request.body.pipeTo(writable).catch(() => {});
    body = readable;
  }
  const drop = () => env.SHARE.delete(newKey).catch(() => {});
  try {
    await env.SHARE.put(newKey, body, { httpMetadata: { contentType: "application/x-skitchcraft" } });
  } catch {
    await drop();
    return apiError("bad_request", 400); // the body ended early or ran over its length
  }
  const stored = await env.SHARE.head(newKey);
  try {
    if (!stored || stored.size !== declared) throw new Error("bad_document");
    const head = await env.SHARE.get(newKey, { range: { offset: 0, length: Math.min(stored.size, DOCUMENT_HEAD_BYTES) } });
    const tail = await env.SHARE.get(newKey, { range: { suffix: Math.min(stored.size, DOCUMENT_TAIL_BYTES) } });
    checkDocumentEnds(new Uint8Array(await head.arrayBuffer()), new Uint8Array(await tail.arrayBuffer()));
  } catch {
    await drop();
    await logEvent(env, "refused", { ownerId: owner.id, ip, detail: "bad_document" }).run();
    return apiError("bad_document", 400);
  }
  const done = now(env);
  const replaced = await swapDocument(env, row.id, newKey, declared, done, version);
  if (replaced === undefined) {
    await drop(); // deleted while the copy was on its way
    return apiError("not_found", 404);
  }
  if (replaced) await env.SHARE.delete(replaced).catch(() => {});
  await later(ctx, () => checkStorage(env, owner, new URL(request.url).origin));
  const fresh = await env.SHARE_DB.prepare(`SELECT p.id, ${PUBLIC_FIELDS} FROM publications p JOIN owners o ON o.id = p.owner_id WHERE p.id = ?`).bind(row.id).first();
  return json(await describeOwned(env, new URL(request.url).origin, fresh), 200);
}

/**
 * Puts the editable copy `key` (null: none) on the live publication `id` and gives back the key it replaced (null: none),
 * which the caller erases; undefined when the publication is no longer live. The change is made only over the key just
 * read, so two copies sent at the same moment cannot leave a file that no publication names.
 */
async function swapDocument(env, id, key, bytes, at, version) {
  const db = env.SHARE_DB;
  for (let attempt = 0; attempt < 5; attempt++) {
    const row = await db.prepare("SELECT document_key FROM publications WHERE id = ? AND status = 'active'").bind(id).first();
    if (!row) return undefined;
    const change = key === null
      ? db.prepare("UPDATE publications SET document_key = NULL, document_bytes = 0, document_updated_at = NULL, document_version = NULL, updated_at = ? WHERE id = ? AND status = 'active' AND document_key IS ?").bind(at, id, row.document_key)
      : db.prepare("UPDATE publications SET document_key = ?, document_bytes = ?, document_updated_at = ?, document_version = ? WHERE id = ? AND status = 'active' AND document_key IS ?").bind(key, bytes, at, version, id, row.document_key);
    if ((await change.run()).meta?.changes) return row.document_key ?? null;
  }
  throw new Error("editable copy busy");
}

/** DELETE /api/share/exports/<id>/document: removes the editable copy only; the picture and its link stay. */
async function handleDocumentDelete(request, env, key, publicId) {
  return deleteDocument(env, await ownerOfKey(env, key), publicId);
}

/** Removes the editable copy of `publicId` for `owner` (the app's key or a web library session): 204, or 404. */
export async function deleteDocument(env, owner, publicId) {
  if (!owner || !isPublicId(publicId)) return apiError("not_found", 404);
  const row = await env.SHARE_DB.prepare("SELECT id, document_key FROM publications WHERE public_id = ? AND owner_id = ? AND status = 'active'").bind(publicId, owner.id).first();
  if (!row) return apiError("not_found", 404);
  if (row.document_key) {
    const replaced = await swapDocument(env, row.id, null, 0, now(env), null);
    if (replaced) await env.SHARE.delete(replaced);
  }
  return new Response(null, { status: 204, headers: { "Cache-Control": "no-store" } });
}

const REPORT_REASONS = new Set(["illegal", "abuse", "privacy", "copyright", "spam", "other"]);

/**
 * Stores a report about a publication (`body`: id, reason, message, email): "ok", "rate_limited" (too many from this
 * address in an hour) or "not_found". Used by POST /api/share/reports and the share page's form (/s/<id>/report).
 */
export async function saveReport(request, env, body) {
  const publicId = String(body.id ?? "");
  const reason = REPORT_REASONS.has(body.reason) ? body.reason : "other";
  const ip = await ipHash(request, env);
  const t = now(env);
  if ((await count(env, "SELECT COUNT(*) AS n FROM reports WHERE ip_hash = ? AND created_at > ?", ip, t - HOUR)) >= limits(env).reportsIpHour) return "rate_limited";
  const row = isPublicId(publicId) ? await env.SHARE_DB.prepare("SELECT id FROM publications WHERE public_id = ?").bind(publicId).first() : null;
  if (!row) return "not_found";
  const message = cleanTitle(String(body.message ?? ""), 2000);
  const email = cleanTitle(String(body.email ?? ""), 254);
  await env.SHARE_DB.batch([
    env.SHARE_DB.prepare("INSERT INTO reports (publication_id, reason, message, email, ip_hash, created_at) VALUES (?, ?, ?, ?, ?, ?)").bind(row.id, reason, message, email, ip, t),
    logEvent(env, "report", { ip, detail: reason }),
  ]);
  return "ok";
}

/** POST /api/share/reports: JSON from a script, or the share page's plain form (answers a small page). */
async function handleReport(request, env) {
  const form = (request.headers.get("Content-Type") ?? "").startsWith("application/x-www-form-urlencoded");
  let body;
  try {
    const text = await request.text();
    if (text.length > 8192) return apiError("too_large", 413);
    body = form ? Object.fromEntries(new URLSearchParams(text)) : JSON.parse(text);
  } catch {
    return apiError("bad_request", 400);
  }
  if (!body || typeof body !== "object") return apiError("bad_request", 400);
  const saved = await saveReport(request, env, body);
  if (saved === "rate_limited") return apiError("rate_limited", 429, { "Retry-After": "3600" });
  if (saved === "not_found") return apiError("not_found", 404);
  if (form) {
    return new Response(
      `<!doctype html><meta charset="utf-8"><meta name="robots" content="noindex"><meta name="viewport" content="width=device-width"><title>Thank you · SkitchCraft</title><body style="font:16px system-ui;max-width:32rem;margin:4rem auto;padding:0 1rem"><h1>Thank you</h1><p>Your report was received. We review every report.</p><p><a href="/">SkitchCraft</a></p>`,
      { status: 200, headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store", "X-Robots-Tag": "noindex", "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'" } },
    );
  }
  return json({ ok: true }, 201);
}

export async function handleShareApi(request, env, ctx) {
  const { pathname } = new URL(request.url);
  if (!env.SHARE_DB || !env.SHARE || !env.SHARE_SALT) return apiError("unavailable", 503);
  if (pathname === "/api/share/reports") {
    if (request.method !== "POST") return apiError("method_not_allowed", 405, { Allow: "POST" });
    return handleReport(request, env);
  }
  if (pathname === "/api/share/oembed") {
    const { handleOembed } = await import("./share-public.js");
    return handleOembed(request, env);
  }
  const thumb = /^\/api\/share\/thumb\/([^/]+)$/.exec(pathname);
  if (thumb) return handleThumb(request, env, ctx, thumb[1]).catch((error) => {
    console.error("share thumb failed", error?.name);
    return apiError("unavailable", 503);
  });
  const folders = /^\/api\/share\/folders(?:\/([^/]+))?$/.exec(pathname);
  const tags = /^\/api\/share\/tags(?:\/([^/]+))?$/.exec(pathname);
  const batch = pathname === "/api/share/exports/batch";
  const one = batch ? null : /^\/api\/share\/exports\/([^/]+)$/.exec(pathname);
  const doc = /^\/api\/share\/exports\/([^/]+)\/document$/.exec(pathname);
  const version = /^\/api\/share\/exports\/([^/]+)\/languages\/([^/]+)$/.exec(pathname);
  if (pathname !== "/api/share/exports" && !one && !doc && !version && !batch && !folders && !tags) return apiError("not_found", 404);
  // The management API is for the app (a native client): no browser may call it from another site.
  const key = bearerKey(request);
  try {
    if (key && (await keyRevoked(env, key))) return revokedKey();
    if (doc) {
      if (!["GET", "PUT", "DELETE"].includes(request.method)) return apiError("method_not_allowed", 405, { Allow: "GET, PUT, DELETE" });
      if (!key) return apiError("unauthorized", 401, { "WWW-Authenticate": "Bearer" });
      if (request.method === "PUT") return await handleDocumentPut(request, env, ctx, key, doc[1]);
      if (request.method === "DELETE") return await handleDocumentDelete(request, env, key, doc[1]);
      const owner = await ownerOfKey(env, key);
      return owner ? await documentResponse(env, owner.id, doc[1], request) : apiError("not_found", 404);
    }
    if (version) {
      if (request.method !== "PUT") return apiError("method_not_allowed", 405, { Allow: "PUT" });
      if (!key) return apiError("unauthorized", 401, { "WWW-Authenticate": "Bearer" });
      return await handleCreate(request, env, ctx, key, { id: version[1], lang: version[2] });
    }
    if (folders || tags) {
      if (!key) return apiError("unauthorized", 401, { "WWW-Authenticate": "Bearer" });
      const owner = await ownerOfKey(env, key);
      const deps = { L: limits(env), endPublications, ctx };
      return folders ? await handleFolders(request, env, owner, folders[1] ?? null, deps) : await handleTags(request, env, owner, tags[1] ?? null, deps);
    }
    if (batch) {
      if (request.method !== "POST") return apiError("method_not_allowed", 405, { Allow: "POST" });
      if (!key) return apiError("unauthorized", 401, { "WWW-Authenticate": "Bearer" });
      return await handleBatch(request, env, ctx, key);
    }
    if (one) {
      if (request.method !== "DELETE" && request.method !== "PATCH") return apiError("method_not_allowed", 405, { Allow: "DELETE, PATCH" });
      if (!key) return apiError("unauthorized", 401, { "WWW-Authenticate": "Bearer" });
      return request.method === "PATCH" ? await handlePatch(request, env, key, one[1]) : await handleDelete(request, env, ctx, key, one[1]);
    }
    if (request.method !== "GET" && request.method !== "POST") return apiError("method_not_allowed", 405, { Allow: "GET, POST" });
    if (!key) return apiError("unauthorized", 401, { "WWW-Authenticate": "Bearer" });
    return request.method === "POST" ? await handleCreate(request, env, ctx, key) : await handleList(request, env, key);
  } catch (error) {
    console.error("share api failed", error?.name, error?.message?.slice(0, 120)); // never the key or the bytes
    return apiError("unavailable", 503);
  }
}
