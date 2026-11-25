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
