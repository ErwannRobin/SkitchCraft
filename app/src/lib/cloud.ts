// SkitchCraft Cloud (issue #243): the one service interface the UI uses to publish a picture to skitchcraft.com, manage
// the shared links and, from stage 2, the account behind them (sign-in by e-mail link, Free or Pro plan) (PRD §12.4). The work is done by Rust commands
// (src-tauri/src/publish.rs: render, verify the uploaded file, keychain, HTTPS); the browser build has none, so the
// feature is hidden there. Nothing is uploaded unless the user asks.
import { currentLang, t } from '../i18n';
import { loadJson, saveJson } from '../ui/storage';
import type { Annotation, Color, OpenedDocument, Padding, Rect } from './types';

export interface Publication {
  id: string; title: string; status: string;
  /** Share page (canonical, /@namespace/slug) and its raw file; permanent /s/<id> addresses. */
  url: string; rawUrl: string; permanentUrl: string; permanentRawUrl: string;
  format: string; width: number; height: number; bytes: number;
  createdAt: string; lastViewedAt: string | null; expiresAt: string | null; views: number;
  /** Served with the "Made with SkitchCraft" strip under it (Free plan). */
  watermarked?: boolean;
  /** Full sync: its owner can download the editable `.skitchcraft` document and open it in the app. */
  editable?: boolean;
  documentBytes?: number;
  documentUpdatedAt?: string | null;
}
/** After publishing: `reused` when this same picture had already been published (same link). */
export type Published = Publication & { reused: boolean };

export interface PublishInput {
  docId: number; annotations: Annotation[]; crop: Rect | null; pad: Padding | null;
  /** Picture size after crop and padding (for the sidecar). */
  width: number; height: number;
  /** Default: the file name without its extension. */
  title: string;
}

export interface CloudBackend {
  /** `document`: full sync, the annotations as the editor keeps them (picture coordinates); null for the picture only. */
  cloudPublish(docId: number, annotations: Annotation[], crop: Rect | null, pad: Padding | null, title: string, sidecar: Sidecar | null, document: Annotation[] | null): Promise<Published>;
  cloudList(): Promise<Publication[]>;
  cloudDelete(id: string): Promise<void>;
  /** The account as the service describes it (snake_case), or null when this device never used the service. */
  cloudAccount(): Promise<WireAccount | null>;
  cloudSignIn(email: string, locale: string): Promise<{ request: string; code: string; expires_at: string }>;
  cloudSignInStatus(request: string): Promise<{ status: string; account?: WireAccount }>;
  cloudSignInCancel(request: string): Promise<void>;
  cloudSignOut(): Promise<void>;
  /** A Stripe page: checkout for `interval`, or the customer portal for null. Not in the Mac App Store build. */
  cloudBillingPage(interval: 'month' | 'year' | null): Promise<string>;
  /** Downloads the editable document of a full-sync share and opens it (as `openDocument` does). */
  cloudOpenDocument(id: string, title: string): Promise<OpenedDocument>;
  /** A one-time link that signs the browser in to the web library (skitchcraft.com/library). */
  cloudWebLink(): Promise<string>;
  /** The interface language: the service writes its messages in it (`Accept-Language`). */
  cloudSetLanguage(language: string): Promise<void>;
}

// ---- share modes (full sync) ----

/**
 * How Share link publishes: the flattened picture only, or also the editable document ("full sync": private to its
 * owner, who can open it in the app on any of their devices; redactions are burned into it first).
 */
export type ShareMode = 'picture' | 'full';
export const SHARE_MODE_PREF = 'sc-cloud-share-mode';
const isShareMode = (v: unknown): v is ShareMode => v === 'picture' || v === 'full';
/** The default share mode of Settings (picture only until changed). */
export const shareModePref = (): ShareMode => loadJson(SHARE_MODE_PREF, 'picture', isShareMode);
export const setShareModePref = (m: ShareMode) => saveJson(SHARE_MODE_PREF, m);

const FULL_CONSENT = 'sc-cloud-full-consent';
/** The first full sync says what is uploaded; afterwards it goes straight. */
export const hasFullSyncConsent = () => loadJson(FULL_CONSENT, false, (v): v is boolean => typeof v === 'boolean');
export const rememberFullSyncConsent = () => saveJson(FULL_CONSENT, true);

// ---- the account (stage 2) ----

export type Plan = 'free' | 'pro';
export interface CloudAccount {
  signedIn: boolean; email: string | null; plan: Plan;
  storage: { used: number; count: number; limit: number; freeLimit: number; graceUntil: string | null; over: boolean };
  /** New pictures get the strip under them. */
  watermark: boolean;
  subscription: { status: string; interval: string; periodEnd: string | null; cancelAtPeriodEnd: boolean } | null;
  /** Pro can be bought from here: the service sells it and this build may show it (not the Mac App Store build). */
  purchases: boolean;
  prices: { month: string; year: string };
  devices: number;
}
/** The account as the service sends it. */
export type WireAccount = Record<string, unknown>;

/** The Free storage, for a device that never used the service (the service sends the real figure otherwise). */
export const FREE_STORAGE = 250 * 1024 ** 2;

const num = (v: unknown, d = 0) => (typeof v === 'number' && Number.isFinite(v) ? v : d);
const str = (v: unknown) => (typeof v === 'string' ? v : null);

/** The account from the service's answer; null (a device that never used the service) gives a fresh Free one. */
export function accountFromWire(w: WireAccount | null | undefined): CloudAccount {
  const o = (w ?? {}) as Record<string, unknown>;
  const s = (o.storage ?? {}) as Record<string, unknown>;
  const sub = o.subscription as Record<string, unknown> | null | undefined;
  const prices = (o.prices ?? {}) as Record<string, unknown>;
  return {
    signedIn: o.signed_in === true,
    email: str(o.email),
    plan: o.plan === 'pro' ? 'pro' : 'free',
    storage: { used: num(s.used), count: num(s.count), limit: num(s.limit, FREE_STORAGE), freeLimit: num(s.free_limit, FREE_STORAGE), graceUntil: str(s.grace_until), over: s.over === true },
    watermark: o.watermark !== false,
    subscription: sub ? { status: str(sub.status) ?? '', interval: str(sub.interval) ?? '', periodEnd: str(sub.period_end), cancelAtPeriodEnd: sub.cancel_at_period_end === true } : null,
    purchases: o.purchases === true,
    prices: { month: str(prices.month) ?? '', year: str(prices.year) ?? '' },
    devices: num(o.devices),
  };
}

/** How many pictures the app's preview shows; the whole list is in the web library. */
export const PREVIEW_SIZE = 6;

/** The app's preview of the library: the newest live pictures, at most `n`. */
export function libraryPreview(items: Publication[], n = PREVIEW_SIZE): Publication[] {
  return items.filter((x) => x.status === 'active').sort((a, b) => b.createdAt.localeCompare(a.createdAt)).slice(0, n);
}

// ---- the annotation sidecar (schema_version 1, issue #243 "Annotation sidecar") ----

export interface SidecarAnnotation {
  kind: string; x?: number; y?: number; width?: number; height?: number; rotation?: number;
  color?: string; fill?: string; stroke_width?: number; font_size?: number; opacity?: number;
  text?: string; label?: string; number?: number; method?: string; shape?: string; points?: [number, number][];
}
export interface Sidecar { schema_version: 1; image: { width: number; height: number }; annotations: SidecarAnnotation[] }

const hex = (c: Color | null | undefined): string | undefined => {
  if (!c) return undefined;
  const h = (n: number) => Math.round(Math.max(0, Math.min(255, n))).toString(16).padStart(2, '0');
  return `#${h(c.r)}${h(c.g)}${h(c.b)}${c.a < 255 ? h(c.a) : ''}`;
};
const r2 = (n: number) => Math.round(n * 100) / 100;

/**
 * Keeps what can show in the published picture: drops an annotation wholly outside it (cropped away) and cuts the pen
 * points outside it, so that the sidecar tells nothing the picture does not. Bounds are generous (a box may be anchored
 * at its corner or its centre; a text's width is estimated high), so nothing visible is lost. The server applies the
 * same rule (site/src/share.js, keepVisible): keep both in step.
 */
export function keepVisible(o: SidecarAnnotation, width: number, height: number): SidecarAnnotation | null {
  const m = o.stroke_width ?? 0;
  if (o.points && (o.kind === 'pen' || o.kind === 'highlighter')) {
    o.points = o.points.filter(([x, y]) => x >= -m && x <= width + m && y >= -m && y <= height + m);
    if (!o.points.length) return null;
  }
  const xs: number[] = [], ys: number[] = [];
  for (const [x, y] of o.points ?? []) { xs.push(x - m, x + m); ys.push(y - m, y + m); }
  if (o.x !== undefined && o.y !== undefined) {
    let w = o.width ?? 0, h = o.height ?? 0;
    if (o.text !== undefined && o.width === undefined) {
      const lines = o.text.split('\n');
      const size = o.font_size ?? 16;
      w = Math.max(...lines.map((l) => [...l].length)) * size;
      h = lines.length * size * 1.5;
    }
    const r = o.rotation ? Math.hypot(w, h) : 0;
    xs.push(o.x - Math.max(w, r) - m, o.x + Math.max(w, r) + m);
    ys.push(o.y - Math.max(h, r) - m, o.y + Math.max(h, r) + m);
  }
  if (!xs.length) return null;
  return Math.max(...xs) >= 0 && Math.min(...xs) <= width && Math.max(...ys) >= 0 && Math.min(...ys) <= height ? o : null;
}

/**
 * What each annotation is, where, its colour and text, in drawing order, in the published picture's coordinates.
 * It holds no pixels, and a redaction keeps only its place and method: never anything about what it hides. Link notes
 * (invisible), pasted pictures' data and PDF line edits are left out.
 */
export function buildSidecar(annotations: Annotation[], crop: Rect | null, width: number, height: number): Sidecar {
  const dx = -(crop?.x ?? 0), dy = -(crop?.y ?? 0);
  const box = (b: Rect) => ({ x: r2(b.x + dx), y: r2(b.y + dy), width: r2(b.width), height: r2(b.height) });
  const at = (x: number, y: number) => ({ x: r2(x + dx), y: r2(y + dy) });
  const out: SidecarAnnotation[] = [];
  for (const a of annotations) {
    switch (a.kind) {
      case 'arrow': {
        const pts: [number, number][] = [[a.start.x + dx, a.start.y + dy], ...(a.via ? [[a.via.x + dx, a.via.y + dy] as [number, number]] : []), [a.end.x + dx, a.end.y + dy]];
        out.push({ kind: 'arrow', ...at(a.start.x, a.start.y), color: hex(a.stroke.color), stroke_width: a.stroke.width, points: pts.map(([x, y]) => [r2(x), r2(y)]) });
        break;
      }
      case 'rect': case 'ellipse':
        out.push({ kind: a.kind, ...box(a.bounds), color: hex(a.stroke?.color), fill: hex(a.fill), stroke_width: a.stroke?.width, rotation: a.rotation });
        break;
      case 'text':
        if (a.line) break;
        out.push({ kind: 'text', ...at(a.position.x, a.position.y), text: a.content, color: hex(a.color), fill: hex(a.background), font_size: a.size, rotation: a.rotation });
        break;
      case 'marker':
        out.push({ kind: 'marker', ...at(a.position.x, a.position.y), number: a.number, color: hex(a.color), width: r2(a.radius * 2), height: r2(a.radius * 2) });
        break;
      case 'stamp':
        out.push({ kind: 'stamp', ...at(a.position.x, a.position.y), label: a.label ?? a.symbol, color: hex(a.color), width: r2(a.radius * 2), height: r2(a.radius * 2), rotation: a.rotation });
        break;
      case 'emoji':
        out.push({ kind: 'emoji', ...at(a.center.x, a.center.y), text: a.glyph, width: a.size, height: a.size, rotation: a.rotation });
        break;
      case 'highlight':
        if (a.link) break;
        out.push({ kind: 'highlight', ...box(a.bounds), color: hex(a.color), rotation: a.rotation });
        break;
      case 'redaction':
        out.push({ kind: 'redaction', ...box(a.bounds), method: a.method, shape: a.shape ?? 'rect' });
        break;
      case 'pen':
        out.push({ kind: a.highlighter ? 'highlighter' : 'pen', color: hex(a.stroke.color), stroke_width: a.stroke.width, points: a.points.slice(0, 1000).map((p) => [r2(p.x + dx), r2(p.y + dy)]) });
        break;
      case 'image':
        out.push({ kind: 'image', ...box(a.bounds), rotation: a.rotation, opacity: a.opacity });
        break;
    }
  }
  for (const o of out) for (const k of Object.keys(o) as (keyof SidecarAnnotation)[]) if (o[k] === undefined) delete o[k];
  const visible = out.map((o) => keepVisible(o, width, height)).filter((o): o is SidecarAnnotation => o !== null);
  return { schema_version: 1, image: { width, height }, annotations: visible };
}

// ---- consent, messages ----

/** The website's page about SkitchCraft Cloud. */
export const CLOUD_URL = 'https://skitchcraft.com/cloud';

const CONSENT = 'sc-cloud-consent';
/** The first publish shows what sharing means; afterwards it goes straight. */
export const hasConsented = () => loadJson(CONSENT, false, (v): v is boolean => typeof v === 'boolean');
export const rememberConsent = () => saveJson(CONSENT, true);

/** Where a build without its own updater gets a newer SkitchCraft, when the service names no address. */
export const DOWNLOAD_URL = 'https://skitchcraft.com/';

/**
 * A refusal of the service as the Rust commands give it (publish.rs, `service_error`): the reason in `message`, and
 * what the service said beside it (issue #287, 5.3 C). Every field may be missing.
 */
interface CloudFailure {
  code?: string; message?: string;
  serviceMessage?: string; action?: { label?: string; url?: string }; retryAfter?: number;
}
const failure = (e: unknown): CloudFailure => (e && typeof e === 'object' ? e as CloudFailure : {});

/** "3 minutes", "1 hour", "2 days" in the interface language: a delay of the service, rounded up. */
export function waitText(seconds: number, lang = currentLang()): string {
  const [n, unit] = seconds >= 86400 ? [Math.ceil(seconds / 86400), 'day'] : seconds >= 3600 ? [Math.ceil(seconds / 3600), 'hour'] : [Math.max(1, Math.ceil(seconds / 60)), 'minute'];
  try { return new Intl.NumberFormat(lang, { style: 'unit', unit, unitDisplay: 'long' }).format(n); } catch { return `${n} ${unit}${n > 1 ? 's' : ''}`; }
}

/** A plain message for a failed publish, list or delete (the service's protections are never detailed). */
export function cloudErrorMessage(e: unknown): string {
  const o = failure(e);
  const reason = typeof o.message === 'string' ? o.message : '';
  const said = typeof o.serviceMessage === 'string' && o.serviceMessage.trim() ? o.serviceMessage : null;
  const wait = typeof o.retryAfter === 'number' && o.retryAfter > 0 ? o.retryAfter : null;
  if (o.code === 'offline') return t('You are offline, or skitchcraft.com cannot be reached. Try again later.');
  if (o.code === 'redaction_failed') return t('A redaction could not be verified, so nothing was uploaded.');
  if (reason === 'upgrade_required') return t('Update SkitchCraft to keep sharing.');
  if (reason === 'key_revoked') return t('This device is no longer connected to your account. Reconnect it to keep sharing.');
  if (reason === 'document_too_large') return t('The editable file is too large to sync (100 MB at most). Share the picture only.');
  if (o.code === 'too_large' || reason === 'too_large' || reason === 'too_many_pixels') return t('This picture is too large to share (25 MB and 100 megapixels at most).');
  if (o.code === 'rejected') {
    if (reason === 'quota_exceeded') return t('Your cloud storage is full. Delete pictures in Shared links, or move to Pro for more room.');
    if (reason === 'invalid_email') return t('This e-mail address does not look right.');
    if (reason === 'already_signed_in') return t('This device is already signed in.');
    if (reason === 'sign_in_required') return t('Sign in first.');
    if (reason === 'already_pro') return t('This account already has Pro.');
    if (reason === 'rate_limited' || reason === 'busy') {
      return wait ? t('Too many requests for now. Try again in {time}.', { time: waitText(wait) }) : t('Too many pictures shared for now. Try again later.');
    }
    if (reason === 'unsupported_format' || reason === 'malformed' || reason === 'animated') return t('This picture cannot be shared.');
    if (reason === 'bad_document') return t('The editable file could not be synced. Share the picture only.');
    if (reason === 'suspended' || reason === 'refused') return t('Sharing is not available for this picture or device.');
  }
  if (o.code === 'not_found') return t('This link no longer exists.');
  if (reason === 'mail_failed') return t('The sign-in e-mail could not be sent. Try again later.');
  // A code this version does not know: the service's own sentence (C4), else a text with no figure.
  if (said) return said;
  return t('Sharing failed. Try again later.');
}

/**
 * The next step a refusal offers: update the app (426 upgrade_required), reconnect this device (its key was revoked),
 * or an address the service gave. Null when there is none.
 */
export type CloudFix = { kind: 'upgrade'; url: string | null } | { kind: 'reconnect' } | { kind: 'open'; label: string; url: string };
const httpsUrl = (u: unknown): string | null => (typeof u === 'string' && /^https:\/\//.test(u) ? u : null);
export function cloudErrorFix(e: unknown): CloudFix | null {
  const o = failure(e);
  const url = httpsUrl(o.action?.url);
  if (o.message === 'upgrade_required') return { kind: 'upgrade', url };
  if (o.message === 'key_revoked') return { kind: 'reconnect' };
  if (url) return { kind: 'open', label: typeof o.action?.label === 'string' && o.action.label.trim() ? o.action.label : t('Learn more'), url };
  return null;
}
/** The button of a next step. */
export const cloudFixLabel = (f: CloudFix) => (f.kind === 'upgrade' ? t('Update SkitchCraft') : f.kind === 'reconnect' ? t('Reconnect this device') : f.label);

/** Whether a failed publish was refused for lack of storage (the app then offers the plans). */
export const isQuotaError = (e: unknown) => (e as { message?: string } | null)?.message === 'quota_exceeded';

/** The default title: the file name without its extension. */
export const titleFromName = (name: string) => name.replace(/\.[^.]+$/, '').trim();
