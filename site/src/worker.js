// Cloudflare Worker: serves the static site (from ./public) and handles POST /api/waitlist.

const MAX_BODY_BYTES = 2048;
const MAX_EMAIL_LENGTH = 254;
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

function isSameOrigin(request, url) {
  const origin = request.headers.get("Origin");
  if (origin === null) return true;
  try {
    return new URL(origin).host === url.host;
  } catch {
    return false; // "null" and other unparsable origins
  }
}

export async function handleWaitlist(request, env) {
  const url = new URL(request.url);
  if (request.method !== "POST") return json({ error: "method_not_allowed" }, 405, { Allow: "POST" });
  if (!isSameOrigin(request, url)) return json({ error: "forbidden" }, 403);

  const declared = Number(request.headers.get("Content-Length") ?? 0);
  if (declared > MAX_BODY_BYTES) return json({ error: "payload_too_large" }, 413);
  const text = await request.text();
  if (new TextEncoder().encode(text).length > MAX_BODY_BYTES) return json({ error: "payload_too_large" }, 413);

  let body;
  try {
    body = JSON.parse(text);
  } catch {
    return json({ error: "bad_request" }, 400);
  }
  if (body === null || typeof body !== "object" || Array.isArray(body)) return json({ error: "bad_request" }, 400);

  // Honeypot: look like a success, store nothing.
  if (typeof body.website === "string" && body.website !== "") return json({ ok: true });

  const email = normalizeEmail(body.email);
  if (!email) return json({ error: "invalid_email" }, 400);

  const key = `email:${email}`;
  try {
    // Never overwrite and never tell the caller whether the address was already known.
    if ((await env.WAITLIST.get(key)) === null) {
      const record = {
        email,
        platform: normalizePlatform(body.platform),
        source: sanitizeTag(body.source),
        locale: sanitizeTag(body.locale),
        country: request.cf?.country ?? null,
        createdAt: new Date().toISOString(),
      };
      await env.WAITLIST.put(key, JSON.stringify(record));
    }
  } catch (error) {
    console.error("waitlist storage failed", error?.name); // no address in logs
    return json({ error: "unavailable" }, 500);
  }
  return json({ ok: true });
}

export default {
  async fetch(request, env) {
    const { pathname } = new URL(request.url);
    if (pathname === "/api/waitlist") return handleWaitlist(request, env);
    if (pathname.startsWith("/api/")) return json({ error: "not_found" }, 404);
    return env.ASSETS.fetch(request);
  },
};
