// POST /api/feedback: messages sent from the app's "Send feedback" sheet, or from the site's feedback page
// (public/feedback.html, `source: "web"`). Bug reports, crash reports and ideas become public GitHub issues
// (src/github.js), without the sender's e-mail; praise and "other" are stored in Workers KV. A report with an e-mail is
// also stored in KV, before the issue is filed, so the admin page can answer it: the copy keeps the issue's address
// (`issue`) and the issue links to the copy on the admin page. When GitHub cannot take an issue (not set up, or an
// error), the message is stored in KV like the others, so none is lost.
//
// The app's webview is another origin (tauri://localhost on macOS and Linux, http://tauri.localhost on Windows), and so
// is the browser demo on GitHub Pages (DEMO_ORIGINS), so this endpoint answers CORS for those origins. Nothing is stored about the sender except what they typed and the
// diagnostics and screenshot they chose to attach; the rate limit keys on a hash of the address, kept for one hour.
// A screenshot (base64 JPEG or PNG) is stored in KV, whatever the kind, under `feedback-shot:<same suffix>`, as raw bytes.
// GET /api/feedback/screenshot/<same suffix>.<jpg|png> serves it to anyone who has the address (handleScreenshot):
// people who send one agree to share it, and GitHub issues show it inline.
import { canFileIssue, fileIssue } from "./github.js";
import { adminFeedbackUrl, feedbackMeta, json, normalizeEmail, normalizePlatform, sanitizeTag, screenshotKey } from "./shared.js";

const MAX_BODY_BYTES = 4 * 1024 * 1024;
const MAX_SCREENSHOT_BYTES = 2_500_000;
const MAX_MESSAGE_LENGTH = 5000;
const MAX_DIAGNOSTICS_LENGTH = 32 * 1024;
const KINDS = new Set(["bug", "idea", "praise", "other", "crash"]);
const RATE_LIMIT = 20; // per address and hour
const RATE_WINDOW_SECONDS = 3600;
// The app in a window, the app in a browser during development, and the site itself.
const APP_ORIGINS = new Set(["tauri://localhost", "http://tauri.localhost", "https://tauri.localhost", "http://localhost:1420"]);
// The browser demo on GitHub Pages (scripts/demo/build.mjs), at its own domain and at GitHub's address (which now
// redirects to it): its messages are marked `source: "demo"`.
export const DEMO_ORIGINS = new Set(["https://skitchcraft.app", "https://erwannrobin.github.io"]);

export function allowedOrigin(request, url) {
  const origin = request.headers.get("Origin");
  if (origin === null) return null; // not a browser: no CORS headers needed
  if (APP_ORIGINS.has(origin) || DEMO_ORIGINS.has(origin)) return origin;
  try {
    if (new URL(origin).host === url.host) return origin;
  } catch {
    // "null" and other unparsable origins
  }
  return false;
}

function cors(origin) {
  if (!origin) return {};
  return {
    "Access-Control-Allow-Origin": origin,
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type",
    "Access-Control-Max-Age": "86400",
    Vary: "Origin",
  };
}

/** The bytes of a base64 JPEG or PNG; null when it is something else or too big. */
export function decodeScreenshot(value) {
  if (typeof value !== "string" || value.length === 0 || value.length > Math.ceil(MAX_SCREENSHOT_BYTES / 3) * 4) return null;
  let binary;
  try {
    binary = atob(value);
  } catch {
    return null;
  }
  const bytes = Uint8Array.from(binary, (c) => c.charCodeAt(0));
  const jpeg = bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
  const png = bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47;
  return jpeg || png ? { bytes, type: jpeg ? "jpg" : "png" } : null;
}

export function sanitizeVersion(value) {
  if (typeof value !== "string") return "";
  return value.replace(/[^0-9A-Za-z.+-]/g, "").slice(0, 32);
}

/** `value` as trimmed text of at most `max` characters, or "" when it is not text. */
export function cleanText(value, max) {
  if (typeof value !== "string") return "";
  // drop control characters except tab and newlines
  return value.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, "").trim().slice(0, max);
}

async function hashAddress(address) {
  const bytes = new TextEncoder().encode(`skitchcraft-feedback:${address}`);
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return [...new Uint8Array(digest).slice(0, 12)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/** True when this address already sent RATE_LIMIT messages this hour (counts this one otherwise). */
async function overLimit(request, store) {
  const address = request.headers.get("CF-Connecting-IP");
  if (!address) return false;
  const key = `rate:feedback:${await hashAddress(address)}`;
  const count = Number((await store.get(key)) ?? 0);
  if (count >= RATE_LIMIT) return true;
  await store.put(key, String(count + 1), { expirationTtl: RATE_WINDOW_SECONDS });
  return false;
}

export async function handleFeedback(request, env) {
  const url = new URL(request.url);
  const origin = allowedOrigin(request, url);
  if (origin === false) return json({ error: "forbidden" }, 403);
  const headers = cors(origin);
  if (request.method === "OPTIONS") return new Response(null, { status: 204, headers });
  if (request.method !== "POST") return json({ error: "method_not_allowed" }, 405, { Allow: "POST, OPTIONS", ...headers });

  const declared = Number(request.headers.get("Content-Length") ?? 0);
  if (declared > MAX_BODY_BYTES) return json({ error: "payload_too_large" }, 413, headers);
  const text = await request.text();
  if (new TextEncoder().encode(text).length > MAX_BODY_BYTES) return json({ error: "payload_too_large" }, 413, headers);

  let body;
  try {
    body = JSON.parse(text);
  } catch {
    return json({ error: "bad_request" }, 400, headers);
  }
  if (body === null || typeof body !== "object" || Array.isArray(body)) return json({ error: "bad_request" }, 400, headers);

  const message = cleanText(body.message, MAX_MESSAGE_LENGTH);
  if (!message) return json({ error: "empty_message" }, 400, headers);
  let screenshot = null;
  if (body.screenshot != null) {
    screenshot = decodeScreenshot(body.screenshot);
    if (!screenshot) return json({ error: "bad_screenshot" }, 400, headers);
  }
  let email = null;
  if (typeof body.email === "string" && body.email.trim() !== "") {
    email = normalizeEmail(body.email);
    if (!email) return json({ error: "invalid_email" }, 400, headers);
  }

  try {
    if (await overLimit(request, env.WAITLIST)) return json({ error: "rate_limited" }, 429, headers);
    const createdAt = new Date().toISOString();
    const record = {
      kind: KINDS.has(body.kind) ? body.kind : "other",
      source: DEMO_ORIGINS.has(request.headers.get("Origin")) ? "demo" : body.source === "web" ? "web" : "app",
      message,
      email,
      version: sanitizeVersion(body.version),
      platform: normalizePlatform(body.platform),
      locale: sanitizeTag(body.locale),
      diagnostics: cleanText(body.diagnostics, MAX_DIAGNOSTICS_LENGTH) || null,
      screenshot: null,
      country: request.cf?.country ?? null,
      createdAt,
    };
    // Time first: the keys list in the order the messages came.
    const suffix = `${createdAt}:${crypto.randomUUID()}`;
    if (screenshot) {
      record.screenshot = `feedback-shot:${suffix}.${screenshot.type}`;
      await env.WAITLIST.put(record.screenshot, screenshot.bytes);
    }
    const key = `feedback:${suffix}`;
    const store = () => env.WAITLIST.put(key, JSON.stringify(record), { metadata: feedbackMeta(record) });
    if (canFileIssue(record, env)) {
      // With an e-mail, the private copy is stored first, so the message is kept whatever GitHub answers.
      if (record.email) await store();
      try {
        record.issue = await fileIssue(record, env, url.origin, record.email ? adminFeedbackUrl(key, url.origin) : null);
        if (record.email) await store();
        return json({ ok: true }, 200, headers);
      } catch (error) {
        console.error("feedback issue failed", error?.message); // the status only, no content
        if (record.email) return json({ ok: true }, 200, headers);
      }
    }
    await store();
  } catch (error) {
    console.error("feedback storage failed", error?.name); // no content in logs
    return json({ error: "unavailable" }, 500, headers);
  }
  return json({ ok: true }, 200, headers);
}

/** GET (or HEAD) SCREENSHOT_PATH + "<time>:<uuid>.<jpg|png>": the screenshot's bytes, public and cacheable. */
export async function handleScreenshot(request, env) {
  if (request.method !== "GET" && request.method !== "HEAD") return json({ error: "method_not_allowed" }, 405, { Allow: "GET, HEAD" });
  const shot = screenshotKey(new URL(request.url).pathname);
  if (!shot) return json({ error: "not_found" }, 404);
  const bytes = await env.WAITLIST.get(shot.key, "arrayBuffer");
  if (bytes === null) return json({ error: "not_found" }, 404);
  return new Response(request.method === "HEAD" ? null : bytes, {
    headers: {
      "Content-Type": shot.type === "jpg" ? "image/jpeg" : "image/png",
      "Content-Length": String(bytes.byteLength),
      "Cache-Control": "public, max-age=86400",
      "X-Content-Type-Options": "nosniff",
      "Content-Security-Policy": "default-src 'none'; sandbox",
    },
  });
}
