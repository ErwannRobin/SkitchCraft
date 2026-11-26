// Helpers shared by the Worker's endpoints.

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

// KV metadata (at most 1024 bytes) copied from each record when it is stored, so the admin page (src/admin.js) can
// read the lists with one `list` call per 1000 keys instead of one `get` per record. The e-mail of a sign-up is in
// its key; it is left out of the waitlist metadata.
export const MAX_METADATA_BYTES = 1024;
const PREVIEW_LENGTH = 160;

export function waitlistMeta(record) {
  const { platform, locale, country, source, createdAt } = record;
  return { platform, locale, country: country ?? null, source, createdAt };
}

/** The feedback's metadata: the record's short fields and the start of its message, cut to fit. */
export function feedbackMeta(record) {
  const meta = {
    kind: record.kind,
    createdAt: record.createdAt,
    version: record.version,
    platform: record.platform,
    locale: record.locale,
    country: record.country ?? null,
    email: record.email ?? null,
    shot: Boolean(record.screenshot),
    diag: Boolean(record.diagnostics),
    preview: "",
  };
  let preview = [...String(record.message ?? "").replace(/\s+/g, " ").trim()].slice(0, PREVIEW_LENGTH);
  const size = () => new TextEncoder().encode(JSON.stringify({ ...meta, preview: preview.join("") })).length;
  while (preview.length > 0 && size() > MAX_METADATA_BYTES) preview = preview.slice(0, -8);
  meta.preview = preview.join("");
  return meta;
}
