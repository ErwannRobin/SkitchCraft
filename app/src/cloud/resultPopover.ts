// The result popover's states and their rules (issue #287 §3.3, docs/ui/cloud.md §4.8, mock-up
// docs/mockups/cloud/result-popover.html). Pure functions only: ResultPopover.tsx draws them, App.tsx runs the share.
import { t } from '../i18n';
import { loadJson, saveJson } from '../ui/storage';
import { cloudErrorFix, cloudErrorMessage, isCancelled, type CloudFix, type Published, type UploadProgress } from '../lib/cloud';
import type { CloudPreview } from './FirstShareSheet';

/** The editable copy of a share, sent after the picture (5.3 N). */
export type CopyState =
  | { kind: 'none' }
  | { kind: 'sending'; sent: number; total: number }
  | { kind: 'done' }
  | { kind: 'failed'; message: string; retry: boolean }
  | { kind: 'stopped' };

/** What went wrong, as the popover says it: a title written by the app, the service's line under it, a way out. */
export interface ErrorView {
  kind: 'service' | 'upgrade' | 'revoked' | 'rate' | 'offline' | 'quota';
  title: string;
  /** The service's `message` (or the app's own line when the service sent none). */
  detail: string | null;
  /** The service's `action`: update, reconnect, or an address. */
  fix: CloudFix | null;
  /** 429: when "Try again" turns on by itself (ms since the epoch); null when the service gave no wait. */
  retryAt: number | null;
  /** "Try again" makes sense (not for a picture refused for good). */
  canRetry: boolean;
}

export type ResultState =
  | { kind: 'uploading'; sent: number; total: number }
  | { kind: 'done'; pub: Published; clipboard: boolean; copy: CopyState; deleteAt: number | null; deleteError: string | null }
  | { kind: 'deleted' }
  | { kind: 'error'; error: ErrorView };

/** One share as the popover shows it. */
export interface ResultSession {
  /** The upload id (progress events and cancel). */
  upload: string;
  /** The picture as uploaded (the preview render), when there is one. */
  preview: CloudPreview | null;
  /** Free plan, moment 1 of §3.8: the picture with its strip and the "Without the strip" switch. `price`: Pro's from the service. */
  free: { price: string | null } | null;
  /** Storage figures of a refused share (formatted), from the account. */
  storage: { used: string; limit: string } | null;
  state: ResultState;
}

export const newSession = (upload: string, preview: CloudPreview | null = null): ResultSession =>
  ({ upload, preview, free: null, storage: null, state: { kind: 'uploading', sent: 0, total: 0 } });

/** A progress event applied to the session: the picture while uploading, the copy once the link is ready. */
export function withProgress(s: ResultSession, p: UploadProgress): ResultSession {
  if (p.upload !== s.upload) return s;
  const st = s.state;
  if (p.part === 'picture' && st.kind === 'uploading') return { ...s, state: { kind: 'uploading', sent: p.sent, total: p.total } };
  if (p.part === 'copy' && st.kind === 'done' && (st.copy.kind === 'sending' || st.copy.kind === 'failed')) {
    return { ...s, state: { ...st, copy: { kind: 'sending', sent: p.sent, total: p.total } } };
  }
  return s;
}

/** The link is ready (and on the clipboard unless `clipboard` is false); the copy follows when one was asked for. */
export const withDone = (s: ResultSession, pub: Published, clipboard: boolean): ResultSession =>
  ({ ...s, state: { kind: 'done', pub, clipboard, copy: pub.copyPending ? { kind: 'sending', sent: 0, total: 0 } : { kind: 'none' }, deleteAt: null, deleteError: null } });

/** The editable copy's new state (only while the link is shown). */
export const withCopy = (s: ResultSession, copy: CopyState): ResultSession =>
  (s.state.kind === 'done' ? { ...s, state: { ...s.state, copy } } : s);

/** Reasons a picture is refused for good: trying again cannot help. */
const FINAL = new Set(['too_large', 'too_many_pixels', 'unsupported_format', 'malformed', 'animated', 'suspended', 'refused', 'redaction_failed']);

/** A failed share as the popover shows it. `now` starts the 429 countdown. */
export function errorViewOf(e: unknown, now = Date.now()): ErrorView {
  const o = (e && typeof e === 'object' ? e : {}) as { code?: string; message?: string; serviceMessage?: string; retryAfter?: number };
  const said = typeof o.serviceMessage === 'string' && o.serviceMessage.trim() ? o.serviceMessage.trim() : null;
  const reason = o.message ?? '';
  const fix = cloudErrorFix(e);
  const base = { fix, retryAt: null, canRetry: true };
  if (o.code === 'offline') return { ...base, kind: 'offline', title: t('You are offline'), detail: t('Connect to the internet to make a link.'), fix: null };
  if (reason === 'upgrade_required') {
    return { ...base, kind: 'upgrade', title: t('Update SkitchCraft to share links'), detail: said ?? t('This version of SkitchCraft no longer works with SkitchCraft Cloud.'), canRetry: false };
  }
  if (reason === 'key_revoked') {
    return { ...base, kind: 'revoked', title: t('This device is no longer connected to your account'), detail: said ?? t('It was removed from the list of devices.'), canRetry: false };
  }
  if (reason === 'quota_exceeded') return { ...base, kind: 'quota', title: t('Your storage is full'), detail: said, fix: null, canRetry: false };
  if (reason === 'rate_limited' || reason === 'busy') {
    const wait = typeof o.retryAfter === 'number' && o.retryAfter > 0 ? o.retryAfter : null;
    return { ...base, kind: 'rate', title: t('Too many links in a short time'), detail: wait ? null : cloudErrorMessage(e), retryAt: wait ? now + wait * 1000 : null };
  }
  return { ...base, kind: 'service', title: t('The link could not be made'), detail: cloudErrorMessage(e), canRetry: !FINAL.has(o.code ?? '') && !FINAL.has(reason) };
}

/** A failed share: shown, unless it was the person's own cancel (null: close the popover). */
export const withError = (s: ResultSession, e: unknown, now = Date.now()): ResultSession | null =>
  (isCancelled(e) ? null : { ...s, state: { kind: 'error', error: errorViewOf(e, now) } });

/** Whether trying the copy again can help (not when it was refused for good: too large, not readable, picture gone). */
export function copyRetryable(e: unknown): boolean {
  const o = (e && typeof e === 'object' ? e : {}) as { code?: string; message?: string };
  return o.code !== 'too_large' && o.code !== 'not_found' && o.message !== 'bad_document' && o.message !== 'too_large' && o.message !== 'document_too_large';
}

// ---- the copy actions ----

/** Markdown that shows the picture and links to its page. Brackets in the title are escaped. */
export function markdownOf(pub: Pick<Published, 'title' | 'url' | 'rawUrl'>): string {
  const alt = (pub.title || 'SkitchCraft').replace(/[[\]\\]/g, (c) => `\\${c}`);
  return `[![${alt}](${pub.rawUrl})](${pub.url})`;
}
export type CopyKind = 'link' | 'image' | 'markdown';
/** The text each copy button puts on the clipboard. */
export const copyText = (pub: Pick<Published, 'title' | 'url' | 'rawUrl'>, kind: CopyKind): string =>
  (kind === 'link' ? pub.url : kind === 'image' ? pub.rawUrl : markdownOf(pub));

/** The link as shown in the popover: without the scheme. */
export const shownLink = (url: string) => url.replace(/^https?:\/\//, '');

/** How long Delete waits for Undo. */
export const UNDO_MS = 5000;

// ---- the strip moment (§3.8 moment 1) ----

/** When the strip preview was last shown (ms since the epoch). */
export const STRIP_MOMENT = 'sc-cloud-moment-strip';
/** At most once in this period. */
export const MOMENT_PERIOD_MS = 30 * 24 * 3600 * 1000;
const isNumber = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
export const stripMomentDue = (now = Date.now()) => now - loadJson(STRIP_MOMENT, 0, isNumber) >= MOMENT_PERIOD_MS;
export const rememberStripMoment = (now = Date.now()) => saveJson(STRIP_MOMENT, now);

/**
 * Whether this share shows the strip moment: a Free picture (with the strip), where plans can be bought from the app
 * (never in the Mac App Store build), a plan to offer, not the share that just went through the first-share sheet (it
 * showed the strip already), and not shown in this period.
 */
export function showStripMoment(o: { watermarked: boolean; purchases: boolean; offers: number; firstShare: boolean; now?: number }): boolean {
  return o.watermarked && o.purchases && o.offers > 0 && !o.firstShare && stripMomentDue(o.now);
}

/** What the live region says for a state (polite). */
export function announcement(s: ResultSession): string {
  const st = s.state;
  if (st.kind === 'uploading') return t('Uploading…');
  if (st.kind === 'deleted') return t('Deleted: the link no longer works.');
  if (st.kind === 'error') return [st.error.title, st.error.detail].filter(Boolean).join('. ');
  if (st.deleteAt !== null) return t('Link deleted.');
  if (st.copy.kind === 'done') return t('Editable copy uploaded');
  if (st.copy.kind === 'failed') return t('The editable copy could not be uploaded.');
  return st.clipboard ? t('Link copied') : t('Link ready: the clipboard could not be used');
}
