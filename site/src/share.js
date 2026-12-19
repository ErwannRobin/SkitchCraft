// SkitchCraft Cloud (issue #243, docs/cloud-implementation-progress.md): the app publishes a flattened picture and gets a
// public link, with no account (stage 1); an account sees every device's pictures and has a plan (stage 2: src/account.js,
// src/share-plans.js, src/billing.js). API, under /api/share (bearer device key except reports):
//   POST   /api/share/exports        publish a picture (multipart: `image` file, `meta` JSON, optional `document`: the
//                                    editable .skitchcraft of a full-sync share) → 201 (200: same picture)
//   GET    /api/share/exports        the device's publications
//   DELETE /api/share/exports/<id>   delete one → 204; its addresses answer 410
//   GET    /api/share/exports/<id>/document  the editable document of a full-sync share (its owner only)
//   POST   /api/share/reports        report a publication (public, from the share page)
//   GET    /api/share/oembed?url=…   oEmbed for unfurls (public)
// The public addresses (/s/…, /@…) are in src/share-public.js. Storage: D1 `SHARE_DB` (migrations/), R2 `SHARE`.
import { json } from "./shared.js";
import { apiError } from "./api-errors.js";
import { clientLabel, clientOf } from "./client.js";
import { bearerKey, ipHash, isPublicId, keyHash, newInternalId, newNamespace, newPublicId, newSlug, sha256Hex } from "./share-ids.js";
import { FORMATS, ImageError, inspectImage } from "./share-image.js";
import { desiredRecipe, makeRendition, storageLimit, storageUsed } from "./share-plans.js";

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
  maxDocumentBytes: 100 * 1024 * 1024,
  maxTitle: 120,
  retentionDays: 365,
  graceDays: 30,
  eventDays: 30,
  listLimit: 500,
  reportsIpHour: 10,
  // Stage 2: storage per plan (the masters' bytes of live pictures), the grace period after going back to Free, and
  // how many strips a plan change renders at once (the daily job renders the rest).
  freeStorageBytes: 250 * 1024 ** 2,
  proStorageBytes: 50 * 1024 ** 3,
  studioStorageBytes: 500 * 1024 ** 3,
  quotaGraceDays: 14,
  watermarkBatch: 20,
  // Sign-in by e-mail link (src/account.js).
  signInMinutes: 30,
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
 * the body is read), so refused uploads count too. The checks are not atomic: a few parallel requests can pass together;
 * the Cloudflare rate-limiting rule on /api/share/ (site/README.md) bounds that.
 */
async function rateLimited(env, owner, ip, bytes) {
  const L = limits(env);
  const t = now(env);
  const byOwner = "SELECT COUNT(*) AS n FROM events WHERE owner_id = ? AND kind = 'attempt' AND created_at > ?";
  if ((await count(env, byOwner, owner.id, t - HOUR)) >= L.deviceHour) return "device_hour";
  if ((await count(env, byOwner, owner.id, t - DAY)) >= L.deviceDay) return "device_day";
  if ((await count(env, "SELECT COUNT(*) AS n FROM events WHERE ip_hash = ? AND kind = 'attempt' AND created_at > ?", ip, t - HOUR)) >= L.ipHour) return "ip_hour";
  const total = await count(env, "SELECT COALESCE(SUM(bytes), 0) AS n FROM events WHERE kind = 'attempt' AND created_at > ?", t - DAY);
  if (total + bytes > L.globalDailyBytes) return "global_bytes";
  return null;
}

// The sidecar (issue #243, "Annotation sidecar"): what each annotation is, where, its colour and text, in order. Only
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

/** The cleaned sidecar, or null when it is missing; throws "bad_sidecar" when it is not a sidecar. */
export function cleanSidecar(value, image) {
  if (value === undefined || value === null) return null;
  if (typeof value !== "object" || Array.isArray(value) || value.schema_version !== SIDECAR_SCHEMA_VERSION || !Array.isArray(value.annotations)) throw new Error("bad_sidecar");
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
  return { schema_version: SIDECAR_SCHEMA_VERSION, image: { width: image.width, height: image.height }, annotations: visible };
}

/** A title: one line of at most maxTitle characters, without control characters. */
export function cleanTitle(value, max) {
  if (typeof value !== "string") return "";
  return [...value.replace(/[\p{C}]/gu, " ").replace(/\s+/g, " ").trim()].slice(0, max).join("");
}

export const PUBLIC_FIELDS = `p.public_id, p.slug, p.status, p.title, p.format, p.width, p.height, p.bytes, p.rendition_format,
  p.rendition_width, p.rendition_height, p.rendition_bytes, p.created_at, p.last_viewed_at, p.expires_at, p.page_views,
  p.raw_hits, p.recipe, p.document_bytes, p.document_updated_at, o.namespace, o.plan`;

export function describe(origin, row) {
  return {
    id: row.public_id,
    title: row.title,
    status: row.status,
    ...addresses(origin, row),
    format: row.rendition_format,
    width: row.rendition_width,
    height: row.rendition_height,
    bytes: row.rendition_bytes,
    created_at: new Date(row.created_at).toISOString(),
    last_viewed_at: row.last_viewed_at ? new Date(row.last_viewed_at).toISOString() : null,
    // A Pro owner's pictures do not expire while subscribed.
    expires_at: row.expires_at && row.plan === "free" ? new Date(row.expires_at).toISOString() : null,
    views: row.page_views + row.raw_hits,
    watermarked: row.recipe !== "none",
    // Full sync: the owner can download the editable document (never public).
    editable: Number(row.document_bytes ?? 0) > 0,
    document_bytes: Number(row.document_bytes ?? 0),
    document_updated_at: row.document_updated_at ? new Date(row.document_updated_at).toISOString() : null,
  };
}

/**
 * Checks that `bytes` look like a `.skitchcraft` document: a ZIP whose first entry is the OpenRaster `mimetype`
 * (stored, "image/openraster"), holding SkitchCraft's `skitchcraft/document.json`. Throws "bad_document" otherwise.
 * The document is only ever given back to its owner, as a download: it is never served on a public address.
 */
export function checkDocument(bytes) {
  const name = "mimetype";
  const type = "image/openraster";
  const text = (from, length) => new TextDecoder("latin1").decode(bytes.subarray(from, from + length));
  if (bytes.length < 30 + name.length + type.length) throw new Error("bad_document");
  if (bytes[0] !== 0x50 || bytes[1] !== 0x4b || bytes[2] !== 0x03 || bytes[3] !== 0x04) throw new Error("bad_document");
  const nameLength = bytes[26] | (bytes[27] << 8);
  const extraLength = bytes[28] | (bytes[29] << 8);
  if (nameLength !== name.length || text(30, nameLength) !== name) throw new Error("bad_document");
  if (text(30 + nameLength + extraLength, type.length) !== type) throw new Error("bad_document");
  // The entry's name is in the central directory, at the end: look there first.
  const tail = text(Math.max(0, bytes.length - 1024 * 1024), 1024 * 1024);
  if (!tail.includes("skitchcraft/document.json")) throw new Error("bad_document");
}

const documentKey = (id) => `d/${id}.skitchcraft`;

async function readUpload(request, L) {
  let form;
  try {
    form = await request.formData();
  } catch {
    throw new Error("bad_request");
  }
  const image = form.get("image");
  if (!image || typeof image === "string") throw new Error("bad_request");
  if (image.size > L.maxBytes) throw new Error("too_large");
  let meta = {};
  const rawMeta = form.get("meta");
  if (typeof rawMeta === "string" && rawMeta) {
    if (rawMeta.length > L.maxSidecarBytes + 4096) throw new Error("bad_sidecar");
    try {
      meta = JSON.parse(rawMeta);
    } catch {
      throw new Error("bad_request");
    }
    if (meta === null || typeof meta !== "object" || Array.isArray(meta)) throw new Error("bad_request");
  }
  // Full sync: the editable document, checked here and stored only once the picture passed every check.
  const doc = form.get("document");
  let document = null;
  if (doc && typeof doc !== "string") {
    if (doc.size > L.maxDocumentBytes) throw new Error("too_large");
    document = new Uint8Array(await doc.arrayBuffer());
    checkDocument(document);
  } else if (doc !== null) {
    throw new Error("bad_request");
  }
  return { bytes: new Uint8Array(await image.arrayBuffer()), meta, document };
}

const STATUS_OF = { bad_request: 400, bad_sidecar: 400, bad_document: 400, too_large: 413, too_many_pixels: 413, unsupported_format: 415, malformed: 422, animated: 415 };

async function handleCreate(request, env, ctx, key) {
  const L = limits(env);
  // A length is required: the limits count it before the body is read, and the body is never buffered blindly.
  const declared = Number(request.headers.get("Content-Length") ?? NaN);
  if (!Number.isSafeInteger(declared) || declared <= 0) return apiError("length_required", 411);
  if (declared > L.maxBytes + L.maxDocumentBytes + L.maxSidecarBytes + 64 * 1024) return apiError("too_large", 413);
  if (env.SHARE_DISABLED === "1") return apiError("unavailable", 503, { "Retry-After": "3600" });
  const ip = await ipHash(request, env);

  let owner = await ownerOfKey(env, key);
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

  // Limits first, before reading the body (the declared size stands for the file until it is read).
  const limited = await rateLimited(env, owner, ip, declared);
  if (limited) {
    await logEvent(env, "refused", { ownerId: owner.id, ip, detail: limited }).run();
    return apiError(limited === "global_bytes" ? "busy" : "rate_limited", 429, { "Retry-After": limited === "device_day" || limited === "global_bytes" ? "86400" : "3600" });
  }
  // The app's version, system, architecture and channel (src/client.js): the numbers of the support window (S6).
  await logEvent(env, "attempt", { ownerId: owner.id, ip, bytes: declared, detail: clientLabel(clientOf(request)) }).run();

  let upload;
  try {
    upload = await readUpload(request, L);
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
  } catch {
    return apiError("bad_sidecar", 400);
  }
  const sidecarText = sidecar ? JSON.stringify(sidecar) : null;
  if (sidecarText && sidecarText.length > L.maxSidecarBytes) return apiError("bad_sidecar", 400);
  const title = cleanTitle(upload.meta.title, L.maxTitle);
  const declaredVersion = typeof upload.meta.app_version === "string" ? upload.meta.app_version : clientOf(request)?.version ?? "";
  const appVersion = declaredVersion.replace(/[^0-9A-Za-z.+-]/g, "").slice(0, 32);
  const origin = new URL(request.url).origin;

  const document = upload.document;

  // The same picture published again by the same device gets the same link. A full sync brings its editable document
  // up to date (the picture is the same, its objects may have moved).
  const same = await env.SHARE_DB.prepare(`SELECT p.id, p.document_key, ${PUBLIC_FIELDS} FROM publications p JOIN owners o ON o.id = p.owner_id WHERE p.owner_id = ? AND p.content_hash = ? AND p.title = ? AND p.status = 'active' LIMIT 1`)
    .bind(owner.id, hash, title).first();
  if (same) {
    if (!document) return json(describe(origin, same), 200);
    const used = await storageUsed(env, owner.id);
    if (used.bytes - Number(same.document_bytes ?? 0) + document.length > storageLimit(L, owner, now(env))) {
      await logEvent(env, "refused", { ownerId: owner.id, ip, detail: "quota" }).run();
      return apiError("quota_exceeded", 403);
    }
    const t = now(env);
    await env.SHARE.put(documentKey(same.id), document, { httpMetadata: { contentType: "application/x-skitchcraft" } });
    await env.SHARE_DB.prepare("UPDATE publications SET document_key = ?, document_bytes = ?, document_updated_at = ? WHERE id = ?").bind(documentKey(same.id), document.length, t, same.id).run();
    return json(describe(origin, { ...same, document_bytes: document.length, document_updated_at: t }), 200);
  }

  // Storage of the owner's plan (stage 2): the masters' bytes of their live pictures, and their editable documents.
  // Identical bytes count again.
  const used = await storageUsed(env, owner.id);
  if (used.bytes + image.bytes.length + (document?.length ?? 0) > storageLimit(L, owner, now(env))) {
    await logEvent(env, "refused", { ownerId: owner.id, ip, detail: "quota" }).run();
    return apiError("quota_exceeded", 403);
  }

  // Master: content-addressed, shared by identical uploads. Recipe "none": the rendition is the master's object.
  const masterKey = `m/${hash}`;
  const id = newInternalId();
  const t = now(env);
  const sidecarKey = sidecarText ? `x/${id}.json` : null;
  const docKey = document ? documentKey(id) : null;
  let row;
  let rendition;
  try {
    if (!(await env.SHARE.head(masterKey))) {
      await env.SHARE.put(masterKey, image.bytes, { httpMetadata: { contentType: FORMATS[image.format].mime }, sha256: hash });
    }
    if (sidecarKey) await env.SHARE.put(sidecarKey, sidecarText, { httpMetadata: { contentType: "application/json" } });
    if (docKey) await env.SHARE.put(docKey, document, { httpMetadata: { contentType: "application/x-skitchcraft" } });
    // The rendition the owner's plan asks for: the master itself, or (Free) the master with the strip under it.
    rendition = await makeRendition(env, origin, { key: masterKey, hash, format: image.format, width: image.width, height: image.height, size: image.bytes.length, bytes: image.bytes },
      desiredRecipe(env, owner.plan, false));
    row = await insertPublication();
  } finally {
    // Nothing stored may stay without a publication: on any failure, drop what no other publication uses.
    if (!row) await dropFiles(env, { id, master_key: masterKey, rendition_key: rendition?.key ?? masterKey, sidecar_key: sidecarKey, document_key: docKey }).catch(() => {});
  }
  if (!row) return apiError("unavailable", 503);
  return json(describe(origin, row), 201);

  async function insertPublication() {
    for (let attempt = 0; attempt < 4; attempt++) {
      const publicId = newPublicId();
      const slug = newSlug(title);
      try {
        await env.SHARE_DB.batch([
          env.SHARE_DB.prepare(
            `INSERT INTO publications (id, public_id, owner_id, slug, title, format, width, height, bytes, content_hash, master_key,
              recipe, rendition_key, rendition_format, rendition_width, rendition_height, rendition_bytes, rendition_version,
              sidecar_key, sidecar_version, app_version, created_at, expires_at, document_key, document_bytes, document_updated_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          ).bind(id, publicId, owner.id, slug, title, image.format, image.width, image.height, image.bytes.length, hash, masterKey,
            rendition.recipe, rendition.key, rendition.format, rendition.width, rendition.height, rendition.bytes, rendition.version,
            sidecarKey, sidecar ? SIDECAR_SCHEMA_VERSION : null, appVersion, t, t + L.retentionDays * DAY, docKey, document?.length ?? 0, docKey ? t : null),
          logEvent(env, "upload", { ownerId: owner.id, ip, bytes: image.bytes.length }),
        ]);
        return { public_id: publicId, slug, status: "active", title, rendition_format: rendition.format, rendition_width: rendition.width,
          rendition_height: rendition.height, rendition_bytes: rendition.bytes, created_at: t, last_viewed_at: null,
          expires_at: t + L.retentionDays * DAY, page_views: 0, raw_hits: 0, recipe: rendition.recipe, namespace: owner.namespace, plan: owner.plan,
          document_bytes: document?.length ?? 0, document_updated_at: docKey ? t : null };
      } catch (error) {
        if (!/UNIQUE/i.test(String(error?.message))) throw error; // a public id or slug already taken: draw again
      }
    }
    return null; // four draws all taken: practically impossible
  }
}

async function handleList(request, env, key) {
  const owner = await ownerOfKey(env, key);
  if (!owner) return json({ exports: [] });
  const origin = new URL(request.url).origin;
  const { results } = await env.SHARE_DB.prepare(
    `SELECT ${PUBLIC_FIELDS} FROM publications p JOIN owners o ON o.id = p.owner_id WHERE p.owner_id = ? AND p.status != 'deleted' ORDER BY p.created_at DESC LIMIT ?`,
  ).bind(owner.id, limits(env).listLimit).all();
  return json({ exports: results.map((r) => describe(origin, r)) });
}

/** Removes a publication's stored files: its sidecar, and its master and rendition unless another publication uses them. */
export async function dropFiles(env, row) {
  if (row.sidecar_key) await env.SHARE.delete(row.sidecar_key);
  if (row.document_key) await env.SHARE.delete(row.document_key);
  for (const k of new Set([row.master_key, row.rendition_key])) {
    const used = await env.SHARE_DB.prepare(
      "SELECT 1 AS x FROM publications WHERE (master_key = ? OR rendition_key = ?) AND id != ? AND status IN ('active', 'expired') LIMIT 1",
    ).bind(k, k, row.id).first();
    if (!used) await env.SHARE.delete(k);
  }
}

/** Ends a publication (deleted, expired or removed): its addresses answer 410 from now on. */
export async function endPublication(env, ctx, row, status, reason = "") {
  await env.SHARE_DB.prepare("UPDATE publications SET status = ?, ended_at = ?, end_reason = ? WHERE id = ?").bind(status, now(env), reason, row.id).run();
  const work = (async () => {
    if (status !== "expired") {
      await dropFiles(env, row);
      await env.SHARE_DB.prepare("UPDATE publications SET files_dropped = 1 WHERE id = ?").bind(row.id).run();
    }
    await purgeCache(row);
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
  const bytes = await object.arrayBuffer();
  return new Response(request?.method === "HEAD" ? null : bytes, {
    status: 200,
    headers: {
      "Content-Type": "application/x-skitchcraft",
      "Content-Length": String(bytes.byteLength),
      "Content-Disposition": `attachment; filename="document.skitchcraft"; filename*=UTF-8''${encodeURIComponent(name)}`,
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
      "Content-Security-Policy": "default-src 'none'; sandbox",
      "X-Robots-Tag": "noindex",
    },
  });
}

const REPORT_REASONS = new Set(["illegal", "abuse", "privacy", "copyright", "spam", "other"]);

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
  const publicId = String(body.id ?? "");
  const reason = REPORT_REASONS.has(body.reason) ? body.reason : "other";
  const ip = await ipHash(request, env);
  const t = now(env);
  if ((await count(env, "SELECT COUNT(*) AS n FROM reports WHERE ip_hash = ? AND created_at > ?", ip, t - HOUR)) >= limits(env).reportsIpHour) {
    return apiError("rate_limited", 429, { "Retry-After": "3600" });
  }
  const row = isPublicId(publicId) ? await env.SHARE_DB.prepare("SELECT id FROM publications WHERE public_id = ?").bind(publicId).first() : null;
  if (!row) return apiError("not_found", 404);
  const message = cleanTitle(String(body.message ?? ""), 2000);
  const email = cleanTitle(String(body.email ?? ""), 254);
  await env.SHARE_DB.batch([
    env.SHARE_DB.prepare("INSERT INTO reports (publication_id, reason, message, email, ip_hash, created_at) VALUES (?, ?, ?, ?, ?, ?)").bind(row.id, reason, message, email, ip, t),
    logEvent(env, "report", { ip, detail: reason }),
  ]);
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
  const one = /^\/api\/share\/exports\/([^/]+)$/.exec(pathname);
  const doc = /^\/api\/share\/exports\/([^/]+)\/document$/.exec(pathname);
  if (pathname !== "/api/share/exports" && !one && !doc) return apiError("not_found", 404);
  // The management API is for the app (a native client): no browser may call it from another site.
  const key = bearerKey(request);
  try {
    if (key && (await keyRevoked(env, key))) return revokedKey();
    if (doc) {
      if (request.method !== "GET") return apiError("method_not_allowed", 405, { Allow: "GET" });
      if (!key) return apiError("unauthorized", 401, { "WWW-Authenticate": "Bearer" });
      const owner = await ownerOfKey(env, key);
      return owner ? await documentResponse(env, owner.id, doc[1], request) : apiError("not_found", 404);
    }
    if (one) {
      if (request.method !== "DELETE") return apiError("method_not_allowed", 405, { Allow: "DELETE" });
      if (!key) return apiError("unauthorized", 401, { "WWW-Authenticate": "Bearer" });
      return await handleDelete(request, env, ctx, key, one[1]);
    }
    if (request.method !== "GET" && request.method !== "POST") return apiError("method_not_allowed", 405, { Allow: "GET, POST" });
    if (!key) return apiError("unauthorized", 401, { "WWW-Authenticate": "Bearer" });
    return request.method === "POST" ? await handleCreate(request, env, ctx, key) : await handleList(request, env, key);
  } catch (error) {
    console.error("share api failed", error?.name, error?.message?.slice(0, 120)); // never the key or the bytes
    return apiError("unavailable", 503);
  }
}
