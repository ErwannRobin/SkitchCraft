// Feedback sent from the app to the site's Worker (site/src/feedback.js). Nothing is sent without the person
// pressing Send, and only what the sheet shows: their message, their e-mail if they typed one, and the diagnostics
// if the box is ticked.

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
