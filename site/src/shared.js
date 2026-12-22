// Helpers shared by the Worker's endpoints.
import DISPOSABLE_LIST from "./disposable-domains.js";

export const MAX_EMAIL_LENGTH = 254;
const PLATFORMS = new Set(["macos", "windows", "linux", "unknown"]);
// One @, no spaces, at least one dot in the domain, no empty domain labels.
const EMAIL_PATTERN = /^[^\s@]+@[^\s@.]+(?:\.[^\s@.]+)+$/;

export function normalizeEmail(value) {
  if (typeof value !== "string") return null;
  const email = value.trim().toLowerCase();
  if (email.length === 0 || email.length > MAX_EMAIL_LENGTH) return null;
  return EMAIL_PATTERN.test(email) ? email : null;
}

const DISPOSABLE = new Set(DISPOSABLE_LIST.split("\n"));

/** True when the address (already normalized) is at a throwaway domain, or at a subdomain of one. */
export function isDisposableEmail(email) {
  const labels = email.slice(email.lastIndexOf("@") + 1).split(".");
  for (let i = 0; i < labels.length - 1; i++) if (DISPOSABLE.has(labels.slice(i).join("."))) return true;
  return false;
}

export function normalizePlatform(value) {
  return PLATFORMS.has(value) ? value : "unknown";
}

export function sanitizeTag(value) {
  if (typeof value !== "string") return "";
  return value.replace(/[^A-Za-z0-9_-]/g, "").slice(0, 32);
}

export function json(body, status = 200, headers = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", ...headers },
  });
}

// Screenshots sent with feedback are public at SCREENSHOT_PATH + "<time>:<uuid>.<jpg|png>" (src/feedback.js), so that a
// GitHub issue can show them inline: GitHub fetches images through its proxy, without any password. The random uuid is
// what keeps the address unguessable.
export const SCREENSHOT_PATH = "/api/feedback/screenshot/";
const SCREENSHOT_KEY = /^feedback-shot:(\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d+)?Z:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(jpg|png))$/;

/** The public address of the screenshot stored under `key` ("feedback-shot:…"), or null for any other key. */
export function screenshotUrl(key, siteOrigin) {
  const match = SCREENSHOT_KEY.exec(key);
  return match ? `${siteOrigin}${SCREENSHOT_PATH}${match[1]}` : null;
}

/** The KV key and type of the screenshot a public path names, or null when it names nothing that can be shown. */
export function screenshotKey(pathname) {
  if (!pathname.startsWith(SCREENSHOT_PATH)) return null;
  let name;
  try {
    name = decodeURIComponent(pathname.slice(SCREENSHOT_PATH.length));
  } catch {
    return null;
  }
  const match = SCREENSHOT_KEY.exec(`feedback-shot:${name}`);
  return match ? { key: match[0], type: match[2] } : null;
}

// The admin page opens one feedback message from its address: /admin/#feedback/<key, URI-encoded> (public/admin/app.js).
export function adminFeedbackUrl(key, siteOrigin) {
  return `${siteOrigin}/admin/#feedback/${encodeURIComponent(key)}`;
}

// KV metadata (at most 1024 bytes) copied from each record when it is stored, so the admin page (src/admin.js) can
// read the lists with one `list` call per 1000 keys instead of one `get` per record. The e-mail of a sign-up is in
// its key; it is left out of the waitlist metadata.
export const MAX_METADATA_BYTES = 1024;
const PREVIEW_LENGTH = 160;

export function waitlistMeta(record) {
  const { platform, locale, country, source, createdAt } = record;
  return { platform, locale, country: country ?? null, source, createdAt, sentAt: record.sentAt ?? null, tags: record.tags ?? [] };
}

// Tags the admin adds to a sign-up (src/admin.js): short labels, no duplicates, few enough to fit in the metadata.
export const MAX_TAGS = 8;
export const MAX_TAG_LENGTH = 24;

/** The cleaned tags, or null when `value` is not a list of short strings. */
export function normalizeTags(value) {
  if (!Array.isArray(value) || value.length > MAX_TAGS) return null;
  const tags = [];
  for (const item of value) {
    if (typeof item !== "string") return null;
    const tag = item.replace(/[\p{C}]/gu, "").replace(/\s+/g, " ").trim();
    if ([...tag].length > MAX_TAG_LENGTH) return null;
    if (tag && !tags.some((t) => t.toLowerCase() === tag.toLowerCase())) tags.push(tag);
  }
  return tags;
}

/** The feedback's metadata: the record's short fields and the start of its message, cut to fit. */
export function feedbackMeta(record) {
  const meta = {
    kind: record.kind,
    source: record.source ?? "app",
    createdAt: record.createdAt,
    version: record.version,
    platform: record.platform,
    locale: record.locale,
    country: record.country ?? null,
    email: record.email ?? null,
    shot: Boolean(record.screenshot),
    diag: Boolean(record.diagnostics),
    doneAt: record.doneAt ?? null,
    issue: record.issue ?? null,
    preview: "",
  };
  let preview = [...String(record.message ?? "").replace(/\s+/g, " ").trim()].slice(0, PREVIEW_LENGTH);
  const size = () => new TextEncoder().encode(JSON.stringify({ ...meta, preview: preview.join("") })).length;
  while (preview.length > 0 && size() > MAX_METADATA_BYTES) preview = preview.slice(0, -8);
  meta.preview = preview.join("");
  return meta;
}

/** A download's metadata (src/downloads.js): the whole record, which is short. */
export function downloadMeta(record) {
  const { createdAt, version, file, platform, kind, source, origin, referrer, country } = record;
  return { createdAt, version, file, platform, kind, source: source ?? "", origin: origin ?? "", referrer: referrer ?? "", country: country ?? null };
}

/** A counted click on an outbound link (src/clicks.js): the whole record, which is short. */
export function clickMeta(record) {
  const { createdAt, target, source, referrer, country } = record;
  return { createdAt, target, source: source ?? "", referrer: referrer ?? "", country: country ?? null };
}
