// SkitchCraft Cloud, stage 2 (issue #243, docs/decisions.md D21): what an owner's plan gives, and the watermark.
//   Free: 250 MB of pictures, a thin strip under each new picture ("Made with SkitchCraft · skitchcraft.com"), and a
//         picture expires after 12 months without a view.
//   Pro:  50 GB, no strip, pictures kept while subscribed.
//   Studio (issue #287, decision 6): everything in Pro with 500 GB; sold only once its Stripe prices are set.
// Every paid plan (any plan but Free) has no strip and no expiry; the storage of each plan is in `planStorage`.
// The strip is a rendition recipe (src/share.js, "Masters and renditions"): the master is never changed, the address
// never changes; only the served rendition and its ETag do. Stage 1 publications are exempt (`watermark_exempt`).
// Renditions with the strip are made by the Cloudflare Images binding (`IMAGES`). When it is missing or fails, the
// publication is served without the strip and the daily job tries again (fail open: a link never breaks for it).
import { FORMATS, inspectImage } from "./share-image.js";
import { cacheKey, limits } from "./share.js";
import { observed } from "./health.js";

const DAY = 24 * 3600_000;
export const NO_RECIPE = "none";
/** The recipe of the strip. A new look of the strip gets a new recipe name, and the daily job makes the renditions again. */
export const WATERMARK_RECIPE = "strip-1";
export const PLANS = new Set(["free", "pro", "studio"]);
/** Whether a plan is a paid one: no strip, no expiry. */
export const isPaid = (plan) => plan !== "free" && PLANS.has(plan);
/** The storage a plan gives, in bytes. */
export function planStorage(L, plan) {
  if (plan === "studio") return L.studioStorageBytes;
  return isPaid(plan) ? L.proStorageBytes : L.freeStorageBytes;
}

const now = (env) => (typeof env.NOW === "function" ? env.NOW() : Date.now());

/** Whether new Free publications get the strip: on unless `SHARE_WATERMARK` is "off". */
export const watermarkEnabled = (env) => env.SHARE_WATERMARK !== "off";

/** The recipe a publication should have, from its owner's plan. */
export function desiredRecipe(env, plan, exempt) {
  return isPaid(plan) || exempt || !watermarkEnabled(env) ? NO_RECIPE : WATERMARK_RECIPE;
}

/** The storage an owner may use, in bytes. Back on Free, the Pro amount stays during the grace period. */
export function storageLimit(L, owner, t) {
  if (isPaid(owner.plan)) return planStorage(L, owner.plan);
  if (owner.quota_grace_until && owner.quota_grace_until > t) return L.proStorageBytes;
  return L.freeStorageBytes;
}

/** What an owner's live publications take (their masters' bytes). */
export async function storageUsed(env, ownerId) {
  const row = await env.SHARE_DB.prepare("SELECT COALESCE(SUM(bytes + document_bytes), 0) AS n, COALESCE(SUM(base_id IS NULL), 0) AS c FROM publications WHERE owner_id = ? AND status = 'active'").bind(ownerId).first();
  return { bytes: Number(row?.n ?? 0), count: Number(row?.c ?? 0) };
}

// ---- the strip ----

const STRIP_BACKGROUND = [246, 246, 244];
const STRIP_TEXT = "#55565a";

/** The strip's height for a picture `width` pixels wide: about 3.5 % of the width, between 22 and 56 pixels. */
export const stripHeight = (width) => Math.max(22, Math.min(56, Math.round(width * 0.035)));

/** The strip's words: the full line when it fits, the address alone on a narrow picture. */
export const stripLabel = (width) => (width >= 360 ? "Made with SkitchCraft · skitchcraft.com" : "skitchcraft.com");

const CRC_TABLE = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
function crc32(bytes) {
  let c = 0xffffffff;
  for (const b of bytes) c = CRC_TABLE[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function chunk(type, data) {
  const out = new Uint8Array(12 + data.length);
  const view = new DataView(out.buffer);
  view.setUint32(0, data.length);
  for (let i = 0; i < 4; i++) out[4 + i] = type.charCodeAt(i);
  out.set(data, 8);
  view.setUint32(8 + data.length, crc32(out.subarray(4, 8 + data.length)));
  return out;
}
async function deflate(bytes) {
  return new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(new CompressionStream("deflate"))).arrayBuffer());
}
const concat = (parts) => {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  parts.reduce((at, p) => (out.set(p, at), at + p.length), 0);
  return out;
};

/** A PNG of `width` × `height` pixels of one opaque color (the strip's background). */
export async function solidPng(width, height, [r, g, b] = STRIP_BACKGROUND) {
  const row = new Uint8Array(1 + width * 3);
  for (let x = 0; x < width; x++) row.set([r, g, b], 1 + x * 3);
  const raw = new Uint8Array(row.length * height);
  for (let y = 0; y < height; y++) raw.set(row, y * row.length);
  const ihdr = new Uint8Array(13);
  new DataView(ihdr.buffer).setUint32(0, width);
  new DataView(ihdr.buffer).setUint32(4, height);
  ihdr.set([8, 2, 0, 0, 0], 8); // 8 bits, RGB
  return concat([Uint8Array.of(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a), chunk("IHDR", ihdr), chunk("IDAT", await deflate(raw)), chunk("IEND", new Uint8Array(0))]);
}

const streamOf = (bytes) => new Blob([bytes]).stream();

/**
 * The master with the strip under it, as checked bytes ({ format, width, height, bytes }): the picture keeps every
 * pixel, the canvas grows by the strip's height. The result must have the master's format and width and the expected
 * height, or it is refused. `origin` serves the strip's font.
 */
export async function renderWatermark(env, origin, master) {
  if (!env.IMAGES) throw new Error("no_images_binding");
  const strip = stripHeight(master.width);
  const size = Math.round(strip * 0.42);
  const margin = Math.round(strip * 0.45);
  const text = env.IMAGES.text(stripLabel(master.width), { font: { url: `${origin}/fonts/gabarito.woff2` }, size, color: STRIP_TEXT });
  const result = await env.IMAGES.input(streamOf(master.bytes))
    .transform({ border: { top: 0, left: 0, right: 0, bottom: strip } })
    .draw(env.IMAGES.input(streamOf(await solidPng(master.width, strip))), { left: 0, bottom: 0 })
    .draw(text, { left: margin, bottom: Math.max(0, Math.round((strip - size * 1.25) / 2)) })
    .output({ format: FORMATS[master.format].mime, ...(master.format === "png" ? {} : { quality: 95 }) });
  const out = inspectImage(new Uint8Array(await new Response(result.image()).arrayBuffer()));
  if (out.format !== master.format || out.width !== master.width || out.height !== master.height + strip) throw new Error("watermark_size");
  return out;
}

const renditionKey = (hash, recipe) => (recipe === NO_RECIPE ? `m/${hash}` : `r/${hash}/${recipe}`);

/**
 * The rendition of a master for a recipe: `{ recipe, key, format, width, height, bytes, version }`. The strip's
 * rendition is stored once per master (identical masters share it). When the strip cannot be made, the answer is the
 * master itself (recipe "none") and `failed` is set.
 */
export async function makeRendition(env, origin, master, recipe) {
  const plain = { recipe: NO_RECIPE, key: master.key, format: master.format, width: master.width, height: master.height, bytes: master.size, version: `${master.hash.slice(0, 16)}-${NO_RECIPE}` };
  if (recipe === NO_RECIPE) return plain;
  const key = renditionKey(master.hash, recipe);
  try {
    const stored = await env.SHARE.head(key);
    let facts;
    if (stored?.customMetadata?.width) {
      facts = { width: Number(stored.customMetadata.width), height: Number(stored.customMetadata.height), bytes: stored.size };
    } else {
      const bytes = master.bytes ?? new Uint8Array(await (await env.SHARE.get(master.key)).arrayBuffer());
      const draw = () => renderWatermark(env, origin, { format: master.format, width: master.width, height: master.height, bytes });
      // Observed for /api/health (images), only where Cloudflare Images is bound.
      const out = env.IMAGES ? await observed(env, "images", draw, (e) => String(e?.message ?? e?.name).slice(0, 40)) : await draw();
      await env.SHARE.put(key, out.bytes, { httpMetadata: { contentType: FORMATS[out.format].mime }, customMetadata: { width: String(out.width), height: String(out.height) } });
      facts = { width: out.width, height: out.height, bytes: out.bytes.length };
    }
    return { recipe, key, format: master.format, ...facts, version: `${master.hash.slice(0, 16)}-${recipe}` };
  } catch (error) {
    if (env.IMAGES) console.error("share watermark failed", error?.name, String(error?.message).slice(0, 80));
    return { ...plain, failed: true };
  }
}

/** Sets a publication's rendition (and drops the former rendition object when nothing uses it any more). */
async function setRendition(env, row, r) {
  await env.SHARE_DB.prepare(
    "UPDATE publications SET recipe = ?, rendition_key = ?, rendition_format = ?, rendition_width = ?, rendition_height = ?, rendition_bytes = ?, rendition_version = ? WHERE id = ?",
  ).bind(r.recipe, r.key, r.format, r.width, r.height, r.bytes, r.version, row.id).run();
  if (typeof caches !== "undefined") await caches.default.delete(cacheKey(row));
  if (row.rendition_key !== row.master_key && row.rendition_key !== r.key) {
    const used = await env.SHARE_DB.prepare("SELECT 1 AS x FROM publications WHERE rendition_key = ? AND status IN ('active', 'expired') LIMIT 1").bind(row.rendition_key).first();
    if (!used) await env.SHARE.delete(row.rendition_key);
  }
}

/**
 * Brings an owner's publications (or every owner's, without `ownerId`) to the recipe their plan asks for. Removing the
 * strip is immediate for all of them (the master is the rendition); adding it renders at most `limit` pictures, and
 * the daily job does the rest. Returns { cleared, marked, failed, left }.
 */
export async function reconcileRenditions(env, origin, { ownerId = null, limit = 20 } = {}) {
  const db = env.SHARE_DB;
  const report = { cleared: 0, marked: 0, failed: 0, left: 0 };
  const owner = ownerId ? "AND p.owner_id = ?" : "";
  const args = ownerId ? [ownerId] : [];
  const marked = watermarkEnabled(env) ? `(o.plan != 'free' OR p.watermark_exempt = 1)` : "1";
  // Pictures that should have no strip and have one: the master becomes the rendition again.
  const { results: clear } = await db.prepare(
    `SELECT p.id, p.master_key, p.content_hash, p.format, p.width, p.height, p.bytes, p.rendition_key, p.rendition_version
     FROM publications p JOIN owners o ON o.id = p.owner_id WHERE p.status = 'active' AND p.recipe != 'none' AND ${marked} ${owner} LIMIT 1000`,
  ).bind(...args).all();
  for (const row of clear) {
    await setRendition(env, row, { recipe: NO_RECIPE, key: row.master_key, format: row.format, width: row.width, height: row.height, bytes: row.bytes, version: `${row.content_hash.slice(0, 16)}-${NO_RECIPE}` });
    report.cleared++;
  }
  if (!watermarkEnabled(env)) return report;
  const { results: mark } = await db.prepare(
    `SELECT p.id, p.master_key, p.content_hash, p.format, p.width, p.height, p.bytes, p.rendition_key, p.rendition_version
     FROM publications p JOIN owners o ON o.id = p.owner_id
     WHERE p.status = 'active' AND p.recipe != ? AND o.plan = 'free' AND p.watermark_exempt = 0 ${owner} ORDER BY p.last_viewed_at DESC LIMIT ?`,
  ).bind(WATERMARK_RECIPE, ...args, limit + 1).all();
  for (const row of mark.slice(0, limit)) {
    const r = await makeRendition(env, origin, { key: row.master_key, hash: row.content_hash, format: row.format, width: row.width, height: row.height, size: row.bytes }, WATERMARK_RECIPE);
    if (r.failed) {
      report.failed++;
      continue;
    }
    await setRendition(env, row, r);
    report.marked++;
  }
  report.left = Math.max(0, mark.length - limit);
  return report;
}

/**
 * Sets an owner's plan. To Pro: the strip goes from every picture at once, and pictures no longer expire. Back to
 * Free: nothing is deleted; the strip comes back on pictures made since stage 2, every picture gets a full year before
 * it can expire, and the owner keeps the Pro storage for the grace period before publishing needs room again.
 */
export async function setPlan(env, ctx, origin, ownerId, plan, reason = "") {
  if (!PLANS.has(plan)) throw new Error("bad plan");
  const db = env.SHARE_DB;
  const owner = await db.prepare("SELECT plan FROM owners WHERE id = ?").bind(ownerId).first();
  if (!owner || owner.plan === plan) return false;
  const t = now(env);
  const L = limits(env);
  const statements = [db.prepare("UPDATE owners SET plan = ?, plan_changed_at = ?, quota_grace_until = ? WHERE id = ?").bind(plan, t, plan === "free" ? t + L.quotaGraceDays * DAY : null, ownerId)];
  if (plan === "free") {
    statements.push(db.prepare("UPDATE publications SET expires_at = MAX(COALESCE(expires_at, 0), ?) WHERE owner_id = ? AND status = 'active'").bind(t + L.retentionDays * DAY, ownerId));
  }
  statements.push(db.prepare("INSERT INTO events (kind, owner_id, detail, created_at) VALUES ('plan', ?, ?, ?)").bind(ownerId, `${owner.plan}>${plan} ${reason}`.slice(0, 200), t));
  await db.batch(statements);
  const work = reconcileRenditions(env, origin, { ownerId, limit: L.watermarkBatch });
  if (ctx?.waitUntil) ctx.waitUntil(work.catch((e) => console.error("share reconcile failed", e?.name)));
  else await work;
  return true;
}

// ---- smaller renditions (issue #287, package 2) ----
// Made from the served rendition (so a Free picture keeps its strip, which is part of the picture) by the Cloudflare
// Images binding, on the first request, and kept in the edge cache only: nothing is stored in R2, so a deleted picture
// leaves nothing behind (its status is read in D1 before any cache). None of them is a view and none moves the expiry.
// When Images is missing or fails, the caller serves the rendition itself (fail open, as the strip does).
//   thumb    the owner's lists (`thumb_url`), WebP, 320 px wide at most
//   w640, w1280, w1920   the share page's `srcset`, WebP
//   preview  `og:image` and `twitter:image`, JPEG, 1200 px wide at most (and 2400 px high, to stay under 1 MB)
export const VARIANTS = {
  thumb: { format: "webp", maxWidth: 320, maxHeight: 960, quality: 80 },
  w640: { format: "webp", maxWidth: 640, quality: 82 },
  w1280: { format: "webp", maxWidth: 1280, quality: 82 },
  w1920: { format: "webp", maxWidth: 1920, quality: 82 },
  preview: { format: "jpeg", maxWidth: 1200, maxHeight: 2400, quality: 82 },
};
/** The widths of the share page's `srcset`, smallest first. */
export const PAGE_WIDTHS = [640, 1280, 1920];

/** The size of a variant of a `width` × `height` picture: scaled down to fit, never up. */
export function variantSize(width, height, variant) {
  const scale = Math.min(1, variant.maxWidth / width, (variant.maxHeight ?? Infinity) / height);
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) };
}

/**
 * A variant of a picture (`source`: { format, width, height, bytes }) as checked bytes ({ format, width, height,
 * bytes }). The result must have the variant's format and the expected size, or it is refused.
 */
export async function renderVariant(env, source, variant) {
  if (!env.IMAGES) throw new Error("no_images_binding");
  const size = variantSize(source.width, source.height, variant);
  const draw = async () => {
    const result = await env.IMAGES.input(streamOf(source.bytes))
      .transform({ width: size.width, height: size.height, fit: "scale-down", ...(variant.format === "jpeg" ? { background: "#FFFFFF" } : {}) })
      .output({ format: FORMATS[variant.format].mime, quality: variant.quality });
    const out = inspectImage(new Uint8Array(await new Response(result.image()).arrayBuffer()));
    if (out.format !== variant.format || Math.abs(out.width - size.width) > 1 || Math.abs(out.height - size.height) > 1) throw new Error("variant_size");
    return out;
  };
  return observed(env, "images", draw, (e) => String(e?.message ?? e?.name).slice(0, 40));
}
