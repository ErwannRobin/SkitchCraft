// Feedback sent from the app to the site's Worker (site/src/feedback.js). Nothing is sent without the person
// pressing Send, and only what the sheet shows: their message, their e-mail if they typed one, and the diagnostics
// if the box is ticked.

import { baseLang } from '../i18n';

export const FEEDBACK_URL = 'https://skitchcraft.com/api/feedback';
export const MAX_MESSAGE_LENGTH = 5000;
/** The Worker refuses bigger diagnostics; keep the end (the newest log lines). */
export const MAX_DIAGNOSTICS_LENGTH = 30_000;

export type FeedbackKind = 'bug' | 'idea' | 'praise' | 'other' | 'crash';
export const FEEDBACK_KINDS: { id: FeedbackKind; label: string }[] = [
  { id: 'bug', label: 'Bug' }, { id: 'idea', label: 'Idea' }, { id: 'praise', label: 'Praise' }, { id: 'other', label: 'Other' },
];

export interface FeedbackDraft {
  kind: FeedbackKind;
  message: string;
  email: string;
  /** null: not attached. */
  diagnostics: string | null;
  /** Base64 JPEG of the attached screenshot; null: none. */
  screenshot: string | null;
}

export type SendResult = 'sent' | 'invalid_email' | 'rate_limited' | 'failed';

/** The system, as the Worker names it. */
export function platformOf(userAgent: string): 'macos' | 'windows' | 'linux' | 'unknown' {
  if (/Mac OS X|Macintosh/i.test(userAgent)) return 'macos';
  if (/Windows/i.test(userAgent)) return 'windows';
  if (/Linux|X11/i.test(userAgent)) return 'linux';
  return 'unknown';
}

/** The end of `text`, at most `max` characters. */
export function keepEnd(text: string, max: number): string {
  return text.length <= max ? text : text.slice(text.length - max);
}

export function feedbackPayload(d: FeedbackDraft, env: { version: string; userAgent: string; locale: string }) {
  return {
    kind: d.kind,
    message: d.message.trim().slice(0, MAX_MESSAGE_LENGTH),
    email: d.email.trim() || undefined,
    diagnostics: d.diagnostics == null ? undefined : keepEnd(d.diagnostics, MAX_DIAGNOSTICS_LENGTH),
    screenshot: d.screenshot ?? undefined,
    version: env.version,
    platform: platformOf(env.userAgent),
    locale: env.locale,
  };
}

/** The start of a bug report about an error of the notification center: the error as the person saw it (`tr`
 * translates), its English text too when that differs (so the team can find it in the code), then an empty line to
 * write on. */
export function errorReportMessage(text: string, detail: string | undefined, tr: (s: string, vars?: Record<string, string>) => string): string {
  const shown = [tr(text), detail && tr(detail)].filter(Boolean).join('\n');
  const english = [text, detail].filter(Boolean).join('\n');
  const quote = shown === english ? shown : `${shown}\n(${english.replace(/\n/g, ' — ')})`;
  return `${tr('This error was shown:')}\n${quote}\n\n`;
}

/** `message` with `block` added after it (an empty line between), unless it already holds it. */
export function appendOnce(message: string, block: string): string {
  if (message.includes(block.trim())) return message;
  return message.trim() ? `${message.trimEnd()}\n\n${block}` : block;
}

/** The diagnostics with a "Build:" line (date and commit of this build) after their first line (the version). */
export function withBuild(diagnostics: string, date: string, commit: string): string {
  const build = `Build: ${date || 'unknown'} · commit ${commit || 'unknown'}`;
  const nl = diagnostics.indexOf('\n');
  return nl < 0 ? `${diagnostics}\n${build}` : `${diagnostics.slice(0, nl)}\n${build}${diagnostics.slice(nl)}`;
}

/** Posts the feedback; never throws. */
export async function sendFeedback(payload: ReturnType<typeof feedbackPayload>, fetchFn: typeof fetch = fetch): Promise<SendResult> {
  try {
    const res = await fetchFn(FEEDBACK_URL, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) });
    if (res.ok) return 'sent';
    if (res.status === 429) return 'rate_limited';
    if (res.status === 400) {
      const body = await res.json().catch(() => null) as { error?: string } | null;
      if (body?.error === 'invalid_email') return 'invalid_email';
    }
    return 'failed';
  } catch {
    return 'failed';
  }
}

// "Continue in your browser": the feedback page of the site (site/public/feedback.html) with the draft and what the
// app knows (version, system, language, diagnostics) in the address's fragment. A fragment never reaches a server: the
// page reads it, and only what the person then sends leaves the browser. The screenshot is too big for an address.

export const FEEDBACK_PAGE_URL = 'https://skitchcraft.com/feedback';
/** Longest address handed to the system: Windows can cut longer ones, other systems take much more (not measured). */
export function maxLinkLength(platform: ReturnType<typeof platformOf>): number {
  return platform === 'windows' ? 2000 : 8000;
}
/** The site's languages (site/public/locales/index.js): the page opens in the app's language when it has it. */
const SITE_LANGS = new Set(['zh', 'es', 'hi', 'ar', 'pt', 'bn', 'ru', 'ja', 'de', 'fr', 'ko', 'it', 'tr', 'vi', 'id', 'pl', 'nl', 'th', 'uk']);
const LOG_MARK = '--- last log lines ---';

export interface FeedbackLinkData {
  kind: FeedbackKind;
  message: string;
  email: string;
  /** The "Attach diagnostics" box. */
  attach: boolean;
  diagnostics: string;
  /** A screenshot was attached in the app (it is not carried). */
  shot: boolean;
  version: string;
  platform: ReturnType<typeof platformOf>;
  locale: string;
}

function base64url(bytes: Uint8Array): string {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

async function deflate(bytes: Uint8Array): Promise<Uint8Array> {
  const stream = new Blob([bytes as BlobPart]).stream().pipeThrough(new CompressionStream('deflate-raw'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

/** `#feedback=z<base64url of the deflated JSON>`, or `j<base64url of the JSON>` where the webview cannot compress. */
export async function encodeFeedbackLink(data: FeedbackLinkData): Promise<string> {
  const json = new TextEncoder().encode(JSON.stringify(data));
  if (typeof CompressionStream === 'function') {
    try { return `#feedback=z${base64url(await deflate(json))}`; } catch { /* below */ }
  }
  return `#feedback=j${base64url(json)}`;
}

/** The diagnostics without the oldest `drop` log lines (the system lines and a crash report stay). */
export function dropLogLines(diagnostics: string, drop: number): string {
  if (drop <= 0) return diagnostics;
  const lines = diagnostics.split('\n');
  const mark = lines.indexOf(LOG_MARK);
  if (mark < 0) return diagnostics;
  const log = lines.slice(mark + 1);
  return [...lines.slice(0, mark + 1), `[${Math.min(drop, log.length)} older log lines left out]`, ...log.slice(drop)].join('\n');
}

/** The largest n in [0, max] for which `fits(n)` holds, when it holds for every smaller n; -1 when not even 0 fits. */
async function largest(max: number, fits: (n: number) => Promise<boolean>): Promise<number> {
  if (await fits(max)) return max;
  let lo = -1, hi = max; // fits(lo) or lo = -1; !fits(hi)
  while (hi - lo > 1) {
    const mid = Math.floor((lo + hi) / 2);
    if (await fits(mid)) lo = mid; else hi = mid;
  }
  return lo;
}

/** The page's address for `data`, at most `maxLength` long: the oldest log lines go first, then the end of the
 * diagnostics, then the end of the message. */
export async function feedbackPageUrl(data: FeedbackLinkData, maxLength = maxLinkLength(data.platform)): Promise<string> {
  const base = SITE_LANGS.has(baseLang(data.locale)) ? FEEDBACK_PAGE_URL.replace('/feedback', `/${baseLang(data.locale)}/feedback`) : FEEDBACK_PAGE_URL;
  const url = async (d: FeedbackLinkData) => base + await encodeFeedbackLink(d);
  const fits = async (d: FeedbackLinkData) => (await url(d)).length <= maxLength;
  let d = data;
  const lines = d.diagnostics.split('\n');
  const logLines = lines.includes(LOG_MARK) ? lines.length - lines.indexOf(LOG_MARK) - 1 : 0;
  const keepLog = await largest(logLines, (n) => fits({ ...d, diagnostics: dropLogLines(d.diagnostics, logLines - n) }));
  if (keepLog >= 0) return url({ ...d, diagnostics: dropLogLines(d.diagnostics, logLines - keepLog) });
  d = { ...d, diagnostics: dropLogLines(d.diagnostics, logLines) };
  const keepDiag = await largest(d.diagnostics.length, (n) => fits({ ...d, diagnostics: d.diagnostics.slice(0, n) }));
  if (keepDiag >= 0) return url({ ...d, diagnostics: d.diagnostics.slice(0, keepDiag) });
  d = { ...d, diagnostics: '' };
  const keepMessage = await largest(d.message.length, (n) => fits({ ...d, message: d.message.slice(0, n) }));
  return url({ ...d, message: d.message.slice(0, Math.max(0, keepMessage)) });
}
