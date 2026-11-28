// Reads what the app hands the feedback page in its address (app/src/support/feedback.ts, feedbackPageUrl):
// `#feedback=z<base64url of the deflated JSON>`, or `j<base64url of the JSON>`. The fragment never reaches the server.
// No DOM here, so the tests can run it.

const KINDS = new Set(['bug', 'idea', 'praise', 'other', 'crash']);
const PLATFORMS = new Set(['macos', 'windows', 'linux', 'unknown']);
const MAX_MESSAGE_LENGTH = 5000;
const MAX_DIAGNOSTICS_LENGTH = 30_000;

const text = (v, max) => (typeof v === 'string' ? v.slice(0, max) : '');

function bytesOf(b64url) {
  const b64 = b64url.replace(/-/g, '+').replace(/_/g, '/');
  return Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
}

async function inflate(bytes) {
  const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

/**
 * The draft in `hash` (location.hash), checked field by field; null when there is none or it cannot be read.
 * { kind, message, email, attach, diagnostics, shot, version, platform, locale }
 */
export async function decodeFeedbackLink(hash) {
  const m = /^#?feedback=([zj])([A-Za-z0-9_-]+)$/.exec(hash ?? '');
  if (!m) return null;
  let data;
  try {
    const bytes = bytesOf(m[2]);
    data = JSON.parse(new TextDecoder().decode(m[1] === 'z' ? await inflate(bytes) : bytes));
  } catch {
    return null;
  }
  if (data === null || typeof data !== 'object' || Array.isArray(data)) return null;
  return {
    kind: KINDS.has(data.kind) ? data.kind : 'bug',
    message: text(data.message, MAX_MESSAGE_LENGTH),
    email: text(data.email, 254),
    attach: data.attach !== false,
    diagnostics: text(data.diagnostics, MAX_DIAGNOSTICS_LENGTH),
    shot: data.shot === true,
    version: text(data.version, 32).replace(/[^0-9A-Za-z.+-]/g, ''),
    platform: PLATFORMS.has(data.platform) ? data.platform : 'unknown',
    locale: text(data.locale, 32).replace(/[^A-Za-z0-9_-]/g, ''),
  };
}

/** The system, as the Worker names it, from a browser's user agent (phones and tablets are `unknown`). */
export function platformOf(userAgent) {
  if (/iPhone|iPad|iPod|Android/i.test(userAgent)) return 'unknown';
  if (/Mac OS X|Macintosh/i.test(userAgent)) return 'macos';
  if (/Windows/i.test(userAgent)) return 'windows';
  if (/Linux|X11|CrOS/i.test(userAgent)) return 'linux';
  return 'unknown';
}
