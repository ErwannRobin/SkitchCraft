// SkitchCraft Cloud (issue #243): the one service interface the UI uses to publish a picture to skitchcraft.com, manage
// the shared links and, from stage 2, the account behind them (sign-in by e-mail link, Free or Pro plan) (PRD §12.4). The work is done by Rust commands
// (src-tauri/src/publish.rs: render, verify the uploaded file, keychain, HTTPS); the browser build has none, so the
// feature is hidden there. Nothing is uploaded unless the user asks.
import { rectCenter, rotatePoint, trianglePoints } from '../annotate/geometry';
import { highlightColor, isHighlight } from '../annotate/highlight';
import { currentLang, t } from '../i18n';
import { isStringList, loadJson, saveJson } from '../ui/storage';
import { formatBytes } from '../session/fileSize';
import type { Annotation, Color, OpenedDocument, Padding, Rect } from './types';
import { iconLabel } from './stampIcons';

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
  /** `image`, or a later kind this app does not know: shown as a generic card, its file never in an `<img>`. */
  kind?: string;
  /** The owner's thumbnail (a signed address, not counted as a view); older services send none. */
  thumbUrl?: string | null;
  /** Views of the share page and of the file, apart (`views` is their sum). */
  pageViews?: number; rawHits?: number;
  updatedAt?: string | null;
  version?: number;
  /** The `.skitchcraft` version of the editable copy, or null. */
  documentVersion?: number | null;
  folderId?: string | null;
  tags?: string[];
}
/** After publishing: `reused` when this same picture had already been published (same link). */
/** `copyPending`: an editable copy was asked for and waits for `cloudUploadDocument` (5.3 N). */
export type Published = Publication & { reused: boolean; copyPending?: boolean };

/** Progress of an upload (`cloud-upload-progress`): the picture, then its editable copy, each sent apart (5.3 N). */
export interface UploadProgress { upload: string; part: 'picture' | 'copy'; sent: number; total: number }

/** An upload's progress as the Rust side sends it, or null when it cannot be read. */
export function uploadProgressFromWire(v: unknown): UploadProgress | null {
  if (!v || typeof v !== 'object') return null;
  const o = v as Record<string, unknown>;
  const n = (x: unknown) => (typeof x === 'number' && Number.isFinite(x) && x >= 0 ? Math.floor(x) : null);
  const sent = n(o.sent), total = n(o.total);
  if (typeof o.upload !== 'string' || (o.part !== 'picture' && o.part !== 'copy') || sent === null || total === null) return null;
  return { upload: o.upload, part: o.part, sent: Math.min(sent, total), total };
}

/** Whole percent of an upload, 0 to 100 (an empty body is done). */
export const uploadPercent = (p: UploadProgress) => (p.total > 0 ? Math.min(100, Math.floor((p.sent * 100) / p.total)) : 100);

/** A new upload id, for the progress events and `cloudCancelUpload`. */
export const newUploadId = () => `u-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;

/** Whether an error is the person's own cancel (shown as nothing). */
export const isCancelled = (e: unknown) => (e as { code?: string } | null)?.code === 'cancelled';

export interface PublishInput {
  docId: number; annotations: Annotation[]; crop: Rect | null; pad: Padding | null;
  /** Picture size after crop and padding (for the sidecar). */
  width: number; height: number;
  /** Default: the file name without its extension. */
  title: string;
}

/** The languages of a shared picture: the one of its texts (null: not said) and the others it is sent in. */
export interface PictureLanguages { main: string | null; others: string[] }

export interface CloudBackend {
  /**
   * Publishes the picture alone and answers once its link is ready. `document`: an editable copy is asked for, the
   * annotations as the editor keeps them (picture coordinates); null for the picture only. The copy is built from the
   * same state and sent next with `cloudUploadDocument(upload, id)`. `upload` names this share for the progress events
   * and `cloudCancelUpload`.
   */
  cloudPublish(docId: number, annotations: Annotation[], crop: Rect | null, pad: Padding | null, title: string, sidecar: Sidecar | null, document: Annotation[] | null, upload: string, languages?: PictureLanguages | null): Promise<Published>;
  /** Sends the version in `language` of the picture published as `id` (only when `features.languages`; issue #258). */
  cloudPublishLanguage(id: string, language: string, docId: number, annotations: Annotation[], crop: Rect | null, pad: Padding | null, sidecar: Sidecar | null, upload: string): Promise<void>;
  /** Sends the editable copy kept by `cloudPublish` for `upload` (again after a failure): the publication with its copy. */
  cloudUploadDocument(upload: string, id: string): Promise<Publication>;
  /** Stops the picture or copy upload `upload` (it fails with the code `cancelled`). */
  cloudCancelUpload(upload: string): Promise<void>;
  /** Listens to the progress of uploads; answers the function that stops listening. */
  onCloudUploadProgress(cb: (p: UploadProgress) => void): Promise<() => void>;
  cloudList(): Promise<Publication[]>;
  /** One page of the library (5.3 G): read with `listPageFromWire`. */
  cloudListPage(query: ListPageQuery): Promise<ListPage>;
  cloudDelete(id: string): Promise<void>;
  /** A new title: the service gives the picture a new address and keeps the former one as a redirect. */
  cloudRename(id: string, title: string): Promise<Publication>;
  /** The account as the service describes it (snake_case), or null when this device never used the service. */
  /** The picture a share would upload (the same render, redactions burned in), small, with the real picture's size. */
  cloudPreview(docId: number, annotations: Annotation[], crop: Rect | null, pad: Padding | null): Promise<{ url: string; width: number; height: number }>;
  cloudAccount(): Promise<WireAccount | null>;
  /** Mails a link and a code; read the answer with `signInStartFromWire`. The app never gets the code. */
  cloudSignIn(email: string, locale: string): Promise<WireSignIn>;
  /** Read with `signInStatusFromWire`. */
  cloudSignInStatus(request: string): Promise<WireSignIn>;
  /** The code of the mail, typed by the person; read with `codeResultFromWire`. */
  cloudSignInCode(request: string, code: string): Promise<WireSignIn>;
  cloudSignInCancel(request: string): Promise<void>;
  /**
   * Signs this device out. `forget`: also when the service does not answer (its key is then only forgotten here). Only
   * for a device known to be signed in: the key of one that is not is all that owns its pictures.
   */
  cloudSignOut(forget?: boolean): Promise<void>;
  /** The devices of the account, read with `devicesFromWire`; null when the service does not list them (older). */
  cloudDevices(): Promise<unknown>;
  /** Signs another device of the account out. */
  cloudDeviceSignOut(id: string): Promise<void>;
  /** Deletes the account (subscription, pictures, folders, tags, devices); the device key is forgotten. */
  cloudDeleteAccount(): Promise<void>;
  /**
   * A Stripe page: checkout of `plan` (an id of the configuration; none: Pro) for `interval`, or the customer portal for
   * null. Not in the Mac App Store build.
   */
  cloudBillingPage(interval: 'month' | 'year' | null, plan?: string | null): Promise<string>;
  /** The service configuration as the service sends it (snake_case; `features.purchases` follows this build). */
  cloudConfig(): Promise<WireConfig | null>;
  /** Downloads the editable document of a full-sync share and opens it (as `openDocument` does). */
  cloudOpenDocument(id: string, title: string): Promise<OpenedDocument>;
  /** A one-time link that signs the browser in to the web library (skitchcraft.com/library). */
  cloudWebLink(): Promise<string>;
  /** The interface language: the service writes its messages in it (`Accept-Language`). */
  cloudSetLanguage(language: string): Promise<void>;
  // Folders and tags (5.3 R), and a picture's facts (5.3 H). Answers are read with the *FromWire functions below.
  cloudLibraryFolders(): Promise<CloudFolder[]>;
  /** A new folder in `parentId` (null: the root). */
  cloudFolderCreate(name: string, parentId: string | null): Promise<CloudFolder>;
  cloudFolderRename(id: string, name: string): Promise<CloudFolder>;
  /** Moves a folder into `parentId` (null: the root). */
  cloudFolderMove(id: string, parentId: string | null): Promise<CloudFolder>;
  /** What it holds moves to its parent, unless `withPictures` (its folders and pictures are deleted too). */
  cloudFolderDelete(id: string, withPictures: boolean): Promise<void>;
  cloudLibraryTags(): Promise<CloudTag[]>;
  /** Renames (onto an existing name: the two become one) or recolors a tag on every picture. */
  cloudTagUpdate(name: string, change: { name?: string; color?: string }): Promise<CloudTag>;
  cloudTagDelete(name: string): Promise<void>;
  /** A picture's title, folder (null: the root) or tags (the full list); a field left out is not touched. */
  cloudUpdatePicture(id: string, change: FactsChange): Promise<Publication>;
  /** One change, or `{delete: true}`, for many pictures; each id's result, in order. */
  cloudBatch(ids: string[], change: FactsChange | { delete: true }): Promise<BatchResult[]>;
}

// ---- folders and tags (5.3 R) ----

export interface CloudFolder { id: string; name: string; parentId: string | null; count: number; updatedAt: string | null }
/** `color` is `#rrggbb`, or null when the service gave none this app can use. */
export interface CloudTag { name: string; color: string | null; count: number }
export interface FactsChange { title?: string; folderId?: string | null; tags?: string[] }
export interface BatchResult { id: string; ok: boolean; error: string | null }
/** The service's orders of the list (`sort`). */
export type ListSort = 'newest' | 'oldest' | 'title' | 'views' | 'size' | 'expiry';
/** One page of `GET /api/share/exports`: `folder` is a folder id or "root"; every `tags` name is on the picture. */
export interface ListPageQuery { limit: number; cursor: string | null; q: string; sort: ListSort; folder: string | null; tags: string[] }
/** `total`: how many the whole query holds (null from an older service). */
export interface ListPage { items: Publication[]; nextCursor: string | null; total: number | null }

const record = (v: unknown): Record<string, unknown> | null => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : null);
const listOf = <T>(v: unknown, read: (x: unknown) => T | null): T[] => (Array.isArray(v) ? v.map(read).filter((x): x is T => x !== null) : []);

/** A folder from the Rust layer (camelCase), read tolerantly (C1); null without an id. */
export function folderFromWire(v: unknown): CloudFolder | null {
  const w = record(v);
  const id = text(w?.id);
  if (!w || !id) return null;
  return { id, name: text(w.name), parentId: strOrNull(w.parentId), count: num(w.count), updatedAt: strOrNull(w.updatedAt) };
}
export const foldersFromWire = (v: unknown): CloudFolder[] => listOf(v, folderFromWire);

/** A tag from the Rust layer, read tolerantly; null without a name. */
export function tagFromWire(v: unknown): CloudTag | null {
  const w = record(v);
  const name = text(w?.name);
  if (!w || !name) return null;
  const color = text(w.color);
  return { name, color: /^#[0-9a-f]{6}$/i.test(color) ? color : null, count: num(w.count) };
}
export const tagsFromWire = (v: unknown): CloudTag[] => listOf(v, tagFromWire);

/** A page from the Rust layer (`{exports, nextCursor, total}`), read tolerantly. */
export function listPageFromWire(v: unknown): ListPage {
  const w = record(v) ?? {};
  const total = typeof w.total === 'number' && Number.isFinite(w.total) && w.total >= 0 ? Math.floor(w.total) : null;
  return { items: publicationsFromWire(w.exports), nextCursor: strOrNull(w.nextCursor), total };
}

/** The results of a batch; an entry without an id is left out. */
export function batchResultsFromWire(v: unknown): BatchResult[] {
  return listOf(v, (x) => {
    const w = record(x);
    const id = text(w?.id);
    if (!w || !id) return null;
    return { id, ok: w.ok === true, error: w.ok === true ? null : text(w.error) || 'unavailable' };
  });
}

/** How tag names compare (as the service does): Unicode NFC, trimmed, without case. */
export const tagKey = (name: string): string => name.normalize('NFC').trim().replace(/\s+/g, ' ').toLowerCase().normalize('NFC');

/** The tags of a picture with `name` added, unless it has it already (compared as the service does). */
export function withTag(tags: string[], name: string): string[] {
  const clean = name.normalize('NFC').trim().replace(/\s+/g, ' ');
  return !clean || tags.some((t) => tagKey(t) === tagKey(clean)) ? tags : [...tags, clean];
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

// ---- the service configuration (issue #287, 5.3 B) ----

/**
 * What the service says of itself: limits, plans, features, addresses and notices. The app keeps the last good copy
 * and has built-in defaults. Principle C3: a figure shown to the person comes from here (or from the account), never
 * from a string; with the built-in defaults (`source` "defaults"), texts carry no figure at all.
 */
export interface CloudPlan {
  id: string; label: string; rank: number;
  /** Bytes of storage; null when the service does not say. */
  storage: number | null;
  /** New pictures get the strip under them. */
  strip: boolean;
  /** Days a picture without a view is kept; null: kept for as long as the plan lasts. */
  retentionDays: number | null;
  features: string[];
  /** Display strings in the buyer's currency; null for a free plan. */
  prices: { month: string; year: string } | null;
  /** Can be bought now. A plan that cannot is never offered. */
  available: boolean;
}
export type NoticeLevel = 'info' | 'warning' | 'error';
export interface CloudNotice { id: string; level: NoticeLevel; text: string; action: { label: string; url: string } | null }
export interface CloudLimits {
  maxBytes: number; maxPixels: number; maxDocumentBytes: number; titleLength: number;
  uploadsPerHour: number | null; uploadsPerDay: number | null;
  batchMax: number; foldersMax: number; folderDepth: number; tagsPerPicture: number; tagNameLength: number; folderNameLength: number;
  /** Days to go under the lower plan's storage after leaving a paid plan; null when the service does not say. */
  quotaGraceDays: number | null;
}
export interface CloudConfig {
  api: number;
  minAppVersion: string | null;
  limits: CloudLimits;
  /** In the service's order (by rank). Empty when the service sent none (an older service). */
  plans: CloudPlan[];
  features: { publish: boolean; documents: boolean; purchases: boolean; uploadSessions: boolean; video: boolean; /** One version of a picture per language. */ languages: boolean };
  urls: { cloud: string; pricing: string | null; terms: string | null; privacy: string | null; help: string | null; status: string | null; download: string };
  notices: CloudNotice[];
  /** Where it comes from: the service now, the last good copy, or the built-in defaults (no figure is shown then). */
  source: 'service' | 'cache' | 'defaults';
}
/** The configuration as the service sends it. */
export type WireConfig = Record<string, unknown>;

/** The website's page about SkitchCraft Cloud. */
export const CLOUD_URL = 'https://skitchcraft.com/cloud';
/** Where a build without its own updater gets a newer SkitchCraft, when the service names no address. */
export const DOWNLOAD_URL = 'https://skitchcraft.com/';

/**
 * Built-in defaults, for logic only (the service's values at the time of this build): no text shows them, since a
 * figure the service no longer applies would be wrong (C3).
 */
export const DEFAULT_CONFIG: CloudConfig = {
  api: 1,
  minAppVersion: null,
  limits: {
    maxBytes: 25 * 1024 * 1024, maxPixels: 100_000_000, maxDocumentBytes: 100 * 1024 * 1024, titleLength: 120,
    uploadsPerHour: null, uploadsPerDay: null,
    batchMax: 500, foldersMax: 1000, folderDepth: 5, tagsPerPicture: 20, tagNameLength: 40, folderNameLength: 120,
    quotaGraceDays: null,
  },
  plans: [],
  features: { publish: true, documents: true, purchases: false, uploadSessions: false, video: false, languages: false },
  urls: { cloud: CLOUD_URL, pricing: null, terms: null, privacy: null, help: null, status: null, download: DOWNLOAD_URL },
  notices: [],
  source: 'defaults',
};

const num = (v: unknown, d = 0) => (typeof v === 'number' && Number.isFinite(v) ? v : d);
const numOrNull = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : null);
const str = (v: unknown) => (typeof v === 'string' ? v : null);
const obj = (v: unknown) => (v && typeof v === 'object' && !Array.isArray(v) ? v as Record<string, unknown> : {});
const httpsUrl = (u: unknown): string | null => (typeof u === 'string' && /^https:\/\//.test(u) ? u : null);

/** A notice; an unknown level shows as info (S2). Null when it has no id or no text. */
export function noticeFromWire(v: unknown): CloudNotice | null {
  const o = obj(v);
  const id = str(o.id), text = str(o.text);
  if (!id || !text?.trim()) return null;
  const level: NoticeLevel = o.level === 'warning' || o.level === 'error' ? o.level : 'info';
  const a = obj(o.action);
  const url = httpsUrl(a.url);
  return { id, level, text, action: url ? { label: str(a.label)?.trim() || t('Learn more'), url } : null };
}
const noticesFromWire = (v: unknown) => (Array.isArray(v) ? v.map(noticeFromWire).filter((n): n is CloudNotice => n !== null) : []);

function planFromWire(v: unknown): CloudPlan | null {
  const o = obj(v);
  const id = str(o.id);
  if (!id) return null;
  const prices = obj(o.prices);
  const month = str(prices.month), year = str(prices.year);
  return {
    id, label: str(o.label) || id, rank: num(o.rank),
    storage: numOrNull(o.storage), strip: o.strip === true, retentionDays: numOrNull(o.retention_days),
    features: Array.isArray(o.features) ? o.features.filter((f): f is string => typeof f === 'string') : [],
    prices: month && year ? { month, year } : null,
    available: o.available === true,
  };
}

/** The configuration from the service's answer (C1: every field has a default, unknown ones are ignored). */
export function configFromWire(w: WireConfig | null | undefined, source: CloudConfig['source'] = 'service'): CloudConfig {
  if (!w || typeof w !== 'object' || Array.isArray(w)) return DEFAULT_CONFIG;
  const d = DEFAULT_CONFIG;
  const l = obj(w.limits), f = obj(w.features), u = obj(w.urls);
  const plans = Array.isArray(w.plans) ? w.plans.map(planFromWire).filter((p): p is CloudPlan => p !== null) : [];
  return {
    api: num(w.api, 1),
    minAppVersion: str(w.min_app_version),
    limits: {
      maxBytes: num(l.max_bytes, d.limits.maxBytes), maxPixels: num(l.max_pixels, d.limits.maxPixels),
      maxDocumentBytes: num(l.max_document_bytes, d.limits.maxDocumentBytes), titleLength: num(l.title_length, d.limits.titleLength),
      uploadsPerHour: numOrNull(l.uploads_per_hour), uploadsPerDay: numOrNull(l.uploads_per_day),
      batchMax: num(l.batch_max, d.limits.batchMax), foldersMax: num(l.folders_max, d.limits.foldersMax), folderDepth: num(l.folder_depth, d.limits.folderDepth),
      tagsPerPicture: num(l.tags_per_picture, d.limits.tagsPerPicture), tagNameLength: num(l.tag_name_length, d.limits.tagNameLength),
      folderNameLength: num(l.folder_name_length, d.limits.folderNameLength), quotaGraceDays: numOrNull(l.quota_grace_days),
    },
    plans: plans.sort((a, b) => a.rank - b.rank),
    features: {
      publish: f.publish !== false, documents: f.documents !== false, purchases: f.purchases === true,
      uploadSessions: f.upload_sessions === true, video: f.video === true, languages: f.languages === true,
    },
    urls: {
      cloud: httpsUrl(u.cloud) ?? d.urls.cloud, pricing: httpsUrl(u.pricing), terms: httpsUrl(u.terms), privacy: httpsUrl(u.privacy),
      help: httpsUrl(u.help), status: httpsUrl(u.status), download: httpsUrl(u.download) ?? d.urls.download,
    },
    notices: noticesFromWire(w.notices),
    source,
  };
}

const CONFIG_CACHE = 'sc-cloud-config';
const CONFIG_TTL_MS = 5 * 60_000;
let lastConfig: { config: CloudConfig; at: number } | null = null;

/** The configuration known now, without asking: the last answer, the last good copy kept, or the defaults. */
export function currentConfig(): CloudConfig {
  if (lastConfig) return lastConfig.config;
  const cached = loadJson<WireConfig | null>(CONFIG_CACHE, null, (v): v is WireConfig => !!v && typeof v === 'object' && !Array.isArray(v));
  return cached ? configFromWire(cached, 'cache') : DEFAULT_CONFIG;
}

/**
 * Asks the service for its configuration (at most every 5 minutes) and keeps the good answer. When the service cannot
 * be reached, or answers something unreadable, the last good copy is used, else the built-in defaults: never an error.
 */
export async function loadCloudConfig(fetch: (() => Promise<WireConfig | null>) | undefined, now = Date.now()): Promise<CloudConfig> {
  if (lastConfig && lastConfig.config.source === 'service' && now - lastConfig.at < CONFIG_TTL_MS) return lastConfig.config;
  if (!fetch) return currentConfig();
  try {
    const wire = await fetch();
    if (wire && typeof wire === 'object' && !Array.isArray(wire)) {
      saveJson(CONFIG_CACHE, wire);
      lastConfig = { config: configFromWire(wire, 'service'), at: now };
      return lastConfig.config;
    }
  } catch { /* offline, an older service: the copy kept */ }
  return currentConfig();
}
/** Forgets the configuration held in memory (tests). */
export const resetCloudConfig = () => { lastConfig = null; };

// ---- signing in (5.3 J) ----

/** A sign-in answer as the service sends it (snake_case). */
export type WireSignIn = Record<string, unknown>;
export interface SignInStart {
  request: string;
  /** When the code and the link stop working (ms since 1970); null when not said. */
  expiresAt: number | null;
  /** How long to wait between two polls, and before "Send again" (ms). */
  pollAfterMs: number;
  resendAfterMs: number;
}
/** The states a sign-in can be in; `unknown`: a status this version does not know, so it stops waiting. */
export type SignInStatus = 'pending' | 'done' | 'expired' | 'cancelled' | 'unknown';
export type CodeResult =
  | { state: 'done' }
  | { state: 'wrong'; attemptsLeft: number | null }
  | { state: 'expired' }
  | { state: 'unknown' };

const DEFAULT_POLL_MS = 3000;
/** Seconds from the service, as milliseconds within [min, max]; `fallback` when missing or not a number. */
const secondsMs = (v: unknown, fallback: number, min: number, max: number) =>
  typeof v === 'number' && Number.isFinite(v) ? Math.min(max, Math.max(min, v * 1000)) : fallback;
export const pollAfterMs = (v: unknown) => secondsMs(v, DEFAULT_POLL_MS, 1000, 60_000);

export function signInStartFromWire(w: unknown): SignInStart {
  const o = obj(w);
  if (typeof o.request !== 'string' || !o.request) throw new Error('bad_answer');
  const expires = typeof o.expires_at === 'string' ? Date.parse(o.expires_at) : NaN;
  return {
    request: o.request,
    expiresAt: Number.isNaN(expires) ? null : expires,
    pollAfterMs: pollAfterMs(o.poll_after),
    resendAfterMs: secondsMs(o.resend_after, 30_000, 0, 600_000),
  };
}

const SIGN_IN_STATUSES: readonly SignInStatus[] = ['pending', 'done', 'expired', 'cancelled'];
export function signInStatusFromWire(w: unknown): { status: SignInStatus; pollAfterMs: number } {
  const o = obj(w);
  const status = SIGN_IN_STATUSES.find((s) => s === o.status) ?? 'unknown';
  return { status, pollAfterMs: pollAfterMs(o.poll_after) };
}

export function codeResultFromWire(w: unknown): CodeResult {
  const o = obj(w);
  if (o.status === 'done') return { state: 'done' };
  if (o.status === 'expired' || o.status === 'cancelled') return { state: 'expired' };
  if (o.status === 'wrong_code') {
    const left = typeof o.attempts_left === 'number' && Number.isFinite(o.attempts_left) ? Math.max(0, Math.floor(o.attempts_left)) : null;
    return left === 0 ? { state: 'expired' } : { state: 'wrong', attemptsLeft: left };
  }
  return { state: 'unknown' };
}

/**
 * Polls a sign-in at the pace the service asks (`poll_after`) until it is no longer pending, then calls `ended` once
 * with its status: done, expired, cancelled, or unknown (a status this version does not know: polling stops, so the
 * app never waits forever). A failed poll is tried again at the last pace. Returns a function that stops polling.
 */
export function pollSignIn(
  read: () => Promise<{ status: SignInStatus; pollAfterMs: number }>,
  firstMs: number,
  ended: (status: Exclude<SignInStatus, 'pending'>) => void,
): () => void {
  let stop = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let pace = firstMs;
  const next = () => { if (!stop) timer = setTimeout(poll, pace); };
  const poll = () => {
    read().then(({ status, pollAfterMs }) => {
      if (stop) return;
      pace = pollAfterMs;
      if (status === 'pending') next();
      else { stop = true; ended(status); }
    }, next);
  };
  next();
  return () => { stop = true; clearTimeout(timer); };
}

/** The zeros of the digits people type: full width, Arabic, Persian, Devanagari, Bengali, Thai. */
const ZEROS = [0xff10, 0x660, 0x6f0, 0x966, 0x9e6, 0xe50];
const asciiDigit = (c: string) => {
  const zero = ZEROS.find((z) => c.charCodeAt(0) >= z && c.charCodeAt(0) < z + 10);
  return zero === undefined ? c : String(c.charCodeAt(0) - zero);
};

/** What the person typed or pasted, as ASCII digits only (at most 6). */
export const codeDigits = (text: string) => [...text].map(asciiDigit).join('').replace(/\D/g, '').slice(0, 6);

/** A duration as m:ss (a countdown). */
export function countdownText(ms: number): string {
  const s = Math.max(0, Math.ceil(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

// ---- the account (stage 2) ----

/** A plan id as the service gives it ("free", "pro", or one this version does not know). */
export type Plan = string;
export interface CloudAccount {
  signedIn: boolean; email: string | null;
  /** The plan's id: shown through `planLabel`, never tested for behavior (the capabilities below decide). */
  plan: Plan;
  /** The plan's name as the service gives it, in the interface language. */
  planLabel: string;
  /** 0 for the free plan; higher plans have a higher rank. */
  planRank: number;
  /** The plans above this one that can be bought now; null when the service does not say (an older service). */
  canUpgradeTo: string[] | null;
  /** Bytes; `limit` 0 when unknown. */
  storage: { used: number; count: number; limit: number; freeLimit: number; graceUntil: string | null; over: boolean };
  /** New pictures get the strip under them. */
  watermark: boolean;
  /** Pictures that still carry the strip after a move to a plan without it (the count goes down). */
  stripPending: number;
  /** Days a picture without a view is kept; null: no expiry (or not said). */
  retentionDays: number | null;
  subscription: { status: string; interval: string; plan: string | null; periodEnd: string | null; cancelAtPeriodEnd: boolean } | null;
  /** Plans can be bought from here: the service sells them and this build may show it (not the Mac App Store build). */
  purchases: boolean;
  /** Pro's prices (kept for services without a configuration). */
  prices: { month: string; year: string };
  devices: number;
  notices: CloudNotice[];
}
/** The account as the service sends it. */
export type WireAccount = Record<string, unknown>;

/** The name of a plan when the service gives none (an older service): its id, with a capital. */
const planName = (id: string) => (id === 'free' || !id ? t('Free plan') : id[0].toUpperCase() + id.slice(1));

/**
 * The account from the service's answer; null (a device that never used the service) gives a fresh free one. An
 * unknown plan keeps its id and the service's label: it is never shown as Free (5.3 I). `config` gives the free
 * storage of a device that never used the service (0, unknown, without one).
 */
export function accountFromWire(w: WireAccount | null | undefined, config: CloudConfig = currentConfig()): CloudAccount {
  const o = obj(w);
  const s = obj(o.storage);
  const sub = o.subscription && typeof o.subscription === 'object' ? obj(o.subscription) : null;
  const prices = obj(o.prices);
  const plan = str(o.plan) || 'free';
  const freeStorage = config.source === 'defaults' ? 0 : config.plans.find((p) => p.rank === 0)?.storage ?? 0;
  return {
    signedIn: o.signed_in === true,
    email: str(o.email),
    plan,
    planLabel: str(o.plan_label)?.trim() || planName(plan),
    planRank: num(o.plan_rank, plan === 'free' ? 0 : 1),
    canUpgradeTo: Array.isArray(o.can_upgrade_to) ? o.can_upgrade_to.filter((x): x is string => typeof x === 'string') : null,
    storage: { used: num(s.used), count: num(s.count), limit: num(s.limit, freeStorage), freeLimit: num(s.free_limit, freeStorage), graceUntil: str(s.grace_until), over: s.over === true },
    watermark: o.watermark !== false,
    stripPending: num(o.strip_pending),
    retentionDays: numOrNull(o.retention_days),
    subscription: sub ? { status: str(sub.status) ?? '', interval: str(sub.interval) ?? '', plan: str(sub.plan), periodEnd: str(sub.period_end), cancelAtPeriodEnd: sub.cancel_at_period_end === true } : null,
    purchases: o.purchases === true,
    prices: { month: str(prices.month) ?? '', year: str(prices.year) ?? '' },
    devices: num(o.devices),
    notices: noticesFromWire(o.notices),
  };
}

/** A device signed in to the account: `label` is its system ("macOS"), empty when not said. */
export interface CloudDevice { id: string; label: string; lastUsedAt: string | null; current: boolean }

/** The devices, this one first; null when the service does not list them (an older one). */
export function devicesFromWire(w: unknown): CloudDevice[] | null {
  const list = obj(w).devices;
  if (!Array.isArray(list)) return null;
  return list.map(obj).filter((d) => typeof d.id === 'string' && d.id !== '')
    .map((d) => ({ id: d.id as string, label: str(d.label)?.trim() ?? '', lastUsedAt: str(d.last_used_at), current: d.current === true }))
    .sort((a, b) => Number(b.current) - Number(a.current));
}

/**
 * The plans this account may buy now, in order: those the service lists as available, with prices, above the account's
 * plan (`can_upgrade_to` when the service gives it). A service without a configuration: Pro at the account's prices
 * (`id` null: the checkout then names no plan, which means Pro). Nothing where purchases are off.
 */
export type PlanOffer = Omit<CloudPlan, 'id' | 'prices'> & { id: string | null; prices: { month: string; year: string } };
export function planOffers(account: CloudAccount, config: CloudConfig): PlanOffer[] {
  if (!account.purchases) return [];
  if (config.source !== 'defaults' && config.plans.length) {
    return config.plans
      .filter((p): p is CloudPlan & { prices: { month: string; year: string } } => p.available && p.prices !== null && p.rank > account.planRank
        && (account.canUpgradeTo === null || account.canUpgradeTo.includes(p.id)));
  }
  if (account.planRank > 0 || !account.prices.month || !account.prices.year) return [];
  return [{ id: null, label: 'Pro', rank: 1, storage: null, strip: false, retentionDays: null, features: [], prices: account.prices, available: true }];
}

/** The notices of the configuration and of the account, once each, without those the person closed. */
export const NOTICES_CLOSED = 'sc-cloud-notices-closed';
export function visibleNotices(config: CloudConfig, account: CloudAccount | null, closed: readonly string[] = loadJson(NOTICES_CLOSED, [], isStringList)): CloudNotice[] {
  const seen = new Set<string>();
  return [...config.notices, ...(account?.notices ?? [])].filter((n) => !closed.includes(n.id) && !seen.has(n.id) && (seen.add(n.id), true));
}
export const closeNotice = (id: string) => saveJson(NOTICES_CLOSED, [id, ...loadJson(NOTICES_CLOSED, [], isStringList).filter((x) => x !== id)].slice(0, 50));

// ---- figures in texts (C3) ----

/** "25 MB", "50 GB": a size of the service (binary units, as the service counts them). */
export const sizeText = (bytes: number, lang = currentLang()) => formatBytes(bytes, lang, 1024);
/** "100 megapixels". */
export const pixelsText = (pixels: number, lang = currentLang()) =>
  t('{n} megapixels', { n: new Intl.NumberFormat(lang, { maximumFractionDigits: 1 }).format(pixels / 1_000_000) });
/** "1 year", "6 months", "45 days": a retention of the service. */
export function daysText(days: number, lang = currentLang()): string {
  const [n, unit] = days >= 365 && days % 365 === 0 ? [days / 365, 'year'] : days >= 30 && days % 30 === 0 ? [days / 30, 'month'] : [days, 'day'];
  try { return new Intl.NumberFormat(lang, { style: 'unit', unit, unitDisplay: 'long' }).format(n); } catch { return `${n} ${unit}${n > 1 ? 's' : ''}`; }
}
/** Whether texts may show the configuration's figures: only figures the service gave (now or in the copy kept). */
const figuresKnown = (c: CloudConfig) => c.source !== 'defaults';

/** What a plan gives, in short sentences with the service's figures. */
export function planFacts(p: Pick<CloudPlan, 'storage' | 'strip' | 'retentionDays'>): string[] {
  const out: string[] = [];
  if (p.storage) out.push(t('{size} of storage.', { size: sizeText(p.storage) }));
  if (!p.strip) out.push(t('No strip under your pictures.'));
  if (p.retentionDays === null) out.push(t('Pictures kept for as long as you subscribe.'));
  return out;
}

/** The limits of the service in a sentence, or a sentence with no figure when they are not known. */
export function limitsText(c: CloudConfig = currentConfig()): string {
  if (!figuresKnown(c)) return t('Each picture has a maximum size, and the number of uploads is limited; animations and videos cannot be shared.');
  const { maxBytes, maxPixels, uploadsPerHour, uploadsPerDay } = c.limits;
  const picture = t('Limits: {size} and {pixels} per picture; no animations or videos.', { size: sizeText(maxBytes), pixels: pixelsText(maxPixels) });
  return uploadsPerHour && uploadsPerDay ? `${picture} ${t('At most {hour} uploads per hour and {day} per day.', { hour: uploadsPerHour, day: uploadsPerDay })}` : picture;
}
/** How long a link nobody views lasts on the free plan, in a sentence; empty when not known. */
export function expiryText(c: CloudConfig = currentConfig()): string {
  const days = figuresKnown(c) ? c.plans.find((p) => p.rank === 0)?.retentionDays : null;
  return days ? t('A link nobody views for {time} expires.', { time: daysText(days) }) : '';
}

// ---- publications as the service layer gives them (5.3 F) ----

const text = (v: unknown, d = ''): string => (typeof v === 'string' ? v : d);
const strOrNull = (v: unknown): string | null => (typeof v === 'string' && v ? v : null);

/**
 * A publication from the Rust layer (camelCase), read tolerantly (C1): only `id` is required, every other field has a
 * default, and a value of an odd type falls back to it. Null when it has no id.
 */
export function publicationFromWire(v: unknown): Publication | null {
  if (!v || typeof v !== 'object') return null;
  const w = v as Record<string, unknown>;
  const id = text(w.id);
  if (!id) return null;
  const pageViews = num(w.pageViews);
  const rawHits = num(w.rawHits);
  return {
    id, title: text(w.title), status: text(w.status),
    url: text(w.url), rawUrl: text(w.rawUrl), permanentUrl: text(w.permanentUrl), permanentRawUrl: text(w.permanentRawUrl),
    format: text(w.format), width: num(w.width), height: num(w.height), bytes: num(w.bytes),
    createdAt: text(w.createdAt), lastViewedAt: strOrNull(w.lastViewedAt), expiresAt: strOrNull(w.expiresAt),
    views: num(w.views, pageViews + rawHits),
    watermarked: w.watermarked === true, editable: w.editable === true,
    documentBytes: num(w.documentBytes), documentUpdatedAt: strOrNull(w.documentUpdatedAt),
    kind: text(w.kind, 'image') || 'image', thumbUrl: strOrNull(w.thumbUrl), pageViews, rawHits,
    updatedAt: strOrNull(w.updatedAt), version: num(w.version, 1),
    documentVersion: typeof w.documentVersion === 'number' ? w.documentVersion : null,
    folderId: strOrNull(w.folderId),
    tags: Array.isArray(w.tags) ? w.tags.filter((x): x is string => typeof x === 'string') : [],
  };
}

/** The publications of a list; an entry that cannot be read is left out alone. */
export function publicationsFromWire(v: unknown): Publication[] {
  return Array.isArray(v) ? v.map(publicationFromWire).filter((x): x is Publication => x !== null) : [];
}

/**
 * The address of a publication's thumbnail: `thumbUrl` only (small, and not counted as a view; 5.3 F). Never the file
 * itself, and null for a kind this app does not know.
 */
export function thumbnailOf(p: Publication): string | null {
  if ((p.kind ?? 'image') !== 'image') return null;
  return p.thumbUrl || null;
}

/** A picture the library shows: live ones only (a status this version does not know is not live). */
export const isLive = (p: Pick<Publication, 'status'>) => p.status === 'active';

// ---- the annotation sidecar (issue #243 "Annotation sidecar"; versions: #287, 5.3 O) ----

/**
 * The sidecar schema this app writes. The service takes every version up to its own and stores each with its number;
 * readers (sidecarFromWire here, readSidecar in site/src/share.js) upgrade an older one when they read it.
 */
export const SIDECAR_SCHEMA_VERSION = 1;
/** The kinds this app writes. A reader shows any other kind as `generic` (docs/cloud-compatibility.md, section 4). */
export const SIDECAR_KINDS: readonly string[] = ['arrow', 'rect', 'ellipse', 'triangle', 'text', 'marker', 'stamp', 'emoji', 'highlight', 'redaction', 'pen', 'highlighter', 'image'];

export interface SidecarAnnotation {
  kind: string; x?: number; y?: number; width?: number; height?: number; rotation?: number;
  color?: string; fill?: string; stroke_width?: number; font_size?: number; opacity?: number;
  text?: string; label?: string; number?: number; method?: string; shape?: string; points?: [number, number][];
  /** Set by a reader when `kind` is `generic`: the kind as it was written (by a newer app). */
  original_kind?: string;
}
export interface Sidecar { schema_version: number; image: { width: number; height: number }; annotations: SidecarAnnotation[] }

type SidecarUpgrade = (doc: Record<string, unknown>) => Record<string, unknown>;
/** SIDECAR_UPGRADES[n] turns a version n sidecar into a version n + 1 one. Empty while only version 1 exists. */
export const SIDECAR_UPGRADES: Record<number, SidecarUpgrade> = {};

const numberOr = (v: unknown): number | undefined => (typeof v === 'number' && Number.isFinite(v) ? v : undefined);
const stringOr = (v: unknown): string | undefined => (typeof v === 'string' ? v : undefined);

/**
 * A sidecar as the service or a file gives it, read as the current schema (C1): upgraded from its own version, unknown
 * fields ignored, an annotation of an unknown kind kept as `{ kind: 'generic', original_kind }` with its place, color
 * and text. Null when it cannot be read; it never throws. A newer file (after a rollback) is read as far as it can be.
 */
export function sidecarFromWire(value: unknown, current = SIDECAR_SCHEMA_VERSION, upgrades: Record<number, SidecarUpgrade> = SIDECAR_UPGRADES): Sidecar | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  let doc = value as Record<string, unknown>;
  let version = doc.schema_version === undefined ? 1 : doc.schema_version;
  if (typeof version !== 'number' || !Number.isInteger(version) || version < 1) return null;
  while (version < current) {
    const step = upgrades[version];
    if (typeof step !== 'function') return null;
    doc = step(doc);
    version += 1;
  }
  const image = (doc.image && typeof doc.image === 'object' ? doc.image : {}) as Record<string, unknown>;
  const annotations: SidecarAnnotation[] = [];
  for (const raw of Array.isArray(doc.annotations) ? doc.annotations : []) {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) continue;
    const a = raw as Record<string, unknown>;
    const kind = stringOr(a.kind) ?? '';
    const o: SidecarAnnotation = SIDECAR_KINDS.includes(kind) ? { kind } : { kind: 'generic', original_kind: kind };
    for (const k of ['x', 'y', 'width', 'height', 'rotation', 'stroke_width', 'font_size', 'opacity', 'number'] as const) {
      const n = numberOr(a[k]);
      if (n !== undefined) o[k] = n;
    }
    for (const k of ['color', 'fill', 'text', 'label', 'method', 'shape'] as const) {
      const t = stringOr(a[k]);
      if (t !== undefined) o[k] = t;
    }
    if (Array.isArray(a.points)) {
      o.points = a.points.filter((p): p is [number, number] => Array.isArray(p) && p.length === 2 && p.every((n) => typeof n === 'number' && Number.isFinite(n)));
    }
    annotations.push(o);
  }
  return { schema_version: version, image: { width: numberOr(image.width) ?? 0, height: numberOr(image.height) ?? 0 }, annotations };
}

const hex = (c: Color | null | undefined): string | undefined => {
  if (!c) return undefined;
  const h = (n: number) => Math.round(Math.max(0, Math.min(255, n))).toString(16).padStart(2, '0');
  return `#${h(c.r)}${h(c.g)}${h(c.b)}${c.a < 255 ? h(c.a) : ''}`;
};
const r2 = (n: number) => Math.round(n * 100) / 100;

/**
 * Keeps what can show in the published picture: drops an annotation wholly outside it (cropped away) and cuts the pen
 * points outside it, so that the sidecar tells nothing the picture does not. Bounds are generous (a box may be anchored
 * at its corner or its center; a text's width is estimated high), so nothing visible is lost. The server applies the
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
 * What each annotation is, where, its color and text, in drawing order, in the published picture's coordinates.
 * It holds no pixels, and a redaction keeps only its place and method: never anything about what it hides. Link notes
 * (invisible), pasted pictures' data and PDF line edits are left out. `offset`: how far a backdrop moves the picture
 * right and down in the published picture (`width` x `height` then count the backdrop).
 */
export function buildSidecar(annotations: Annotation[], crop: Rect | null, width: number, height: number, offset = 0): Sidecar {
  const dx = offset - (crop?.x ?? 0), dy = offset - (crop?.y ?? 0);
  const box = (b: Rect) => ({ x: r2(b.x + dx), y: r2(b.y + dy), width: r2(b.width), height: r2(b.height) });
  const at = (x: number, y: number) => ({ x: r2(x + dx), y: r2(y + dy) });
  const out: SidecarAnnotation[] = [];
  for (const a of annotations) {
    if (isHighlight(a)) { out.push({ kind: 'highlight', ...box(a.bounds), color: hex(highlightColor(a)), rotation: a.rotation }); continue; }
    switch (a.kind) {
      case 'arrow': {
        const pts: [number, number][] = [[a.start.x + dx, a.start.y + dy], ...(a.via ? [a.via, ...(a.via2 ? [a.via2] : [])] : []).map((p): [number, number] => [p.x + dx, p.y + dy]), [a.end.x + dx, a.end.y + dy]];
        out.push({ kind: 'arrow', ...at(a.start.x, a.start.y), color: hex(a.stroke.color), stroke_width: a.stroke.width, points: pts.map(([x, y]) => [r2(x), r2(y)]) });
        break;
      }
      case 'rect': case 'ellipse':
        out.push({ kind: a.kind, ...box(a.bounds), color: hex(a.stroke?.color), fill: hex(a.fill), stroke_width: a.stroke?.width, rotation: a.rotation });
        break;
      case 'triangle': {
        const c = rectCenter(a.bounds), points = trianglePoints(a.bounds, a.apex).map((p) => rotatePoint(p, c, a.rotation ?? 0));
        out.push({ kind: 'triangle', ...box(a.bounds), color: hex(a.stroke?.color), fill: hex(a.fill), stroke_width: a.stroke?.width, rotation: a.rotation, points: points.map((p) => [r2(p.x + dx), r2(p.y + dy)]) });
        break;
      }
      case 'text':
        if (a.line) break;
        out.push({ kind: 'text', ...at(a.position.x, a.position.y), text: a.content, color: hex(a.color), fill: hex(a.background), font_size: a.size, rotation: a.rotation });
        break;
      case 'marker':
        out.push({ kind: 'marker', ...at(a.position.x, a.position.y), number: a.number, color: hex(a.color), width: r2(a.radius * 2), height: r2(a.radius * 2) });
        break;
      case 'stamp':
        out.push({ kind: 'stamp', ...at(a.position.x, a.position.y), label: a.label ?? (typeof a.icon === 'string' && a.icon ? iconLabel(a.icon) : a.symbol), color: hex(a.color), width: r2(a.radius * 2), height: r2(a.radius * 2), rotation: a.rotation });
        break;
      case 'emoji':
        out.push({ kind: 'emoji', ...at(a.center.x, a.center.y), text: a.glyph, width: a.size, height: a.size, rotation: a.rotation });
        break;
      case 'highlight':
        if (a.link || a.languages) break;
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
  return { schema_version: SIDECAR_SCHEMA_VERSION, image: { width, height }, annotations: visible };
}

// ---- consent, messages ----

const CONSENT = 'sc-cloud-consent';
/** The first publish shows what sharing means; afterwards it goes straight. */
export const hasConsented = () => loadJson(CONSENT, false, (v): v is boolean => typeof v === 'boolean');
export const rememberConsent = () => saveJson(CONSENT, true);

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
  const c = currentConfig();
  if (reason === 'document_too_large') {
    return figuresKnown(c) ? t('The editable copy is too large ({size} at most). Share the picture only.', { size: sizeText(c.limits.maxDocumentBytes) })
      : t('The editable copy is too large. Share the picture only.');
  }
  if (o.code === 'too_large' || reason === 'too_large' || reason === 'too_many_pixels') {
    return figuresKnown(c) ? t('This picture is too large to share ({size} and {pixels} at most).', { size: sizeText(c.limits.maxBytes), pixels: pixelsText(c.limits.maxPixels) })
      : t('This picture is too large to share.');
  }
  if (o.code === 'rejected') {
    if (reason === 'quota_exceeded') return t('Your cloud storage is full. Delete pictures in the Cloud library, or choose a plan with more room.');
    if (reason === 'invalid_email') return t('This e-mail address does not look right.');
    if (reason === 'already_signed_in') return t('This device is already signed in.');
    if (reason === 'sign_in_required') return t('Sign in first.');
    if (reason === 'already_pro') return t('This account already has Pro.');
    if (reason === 'rate_limited' || reason === 'busy') {
      return wait ? t('Too many requests for now. Try again in {time}.', { time: waitText(wait) }) : t('Too many pictures shared for now. Try again later.');
    }
    if (reason === 'unsupported_format' || reason === 'malformed' || reason === 'animated') return t('This picture cannot be shared.');
    if (reason === 'bad_document') return t('The editable copy could not be uploaded. Share the picture only.');
    if (reason === 'suspended' || reason === 'refused') return t('Sharing is not available for this picture or device.');
  }
  if (o.code === 'not_found') return t('This link no longer exists.');
  if (reason === 'mail_failed') return t('The sign-in e-mail could not be sent. Try again later.');
  // A code this version does not know: the service's own sentence (C4), else the text of its kind: refused (4xx) or
  // failed (5xx, network), with no figure.
  if (said) return said;
  if (o.code === 'rejected') return t('SkitchCraft Cloud could not do this.');
  return t('Sharing failed. Try again later.');
}

/**
 * The next step a refusal offers: update the app (426 upgrade_required), reconnect this device (its key was revoked),
 * or an address the service gave. Null when there is none.
 */
export type CloudFix = { kind: 'upgrade'; url: string | null } | { kind: 'reconnect' } | { kind: 'open'; label: string; url: string };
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

// ---- skitchcraft:// links (issue #287, 5.3 P; parsed and rate-limited in src-tauri/src/deep_link.rs) ----

/** What a link asks for. `folder`: where the library opens. */
export type CloudLink = { action: 'open'; id: string } | { action: 'library'; folder: string | null } | { action: 'account' };

/** A public id as the service makes them (site/src/share-ids.js): 10 symbols, no look-alikes. */
const PUBLIC_ID = /^[2-9A-HJ-NP-Za-km-z]{10}$/;
const FOLDER_ID = /^[A-Za-z0-9_-]{1,64}$/;

/**
 * A link as Rust sends it (`{action, id?, folder?}`), checked again; null for anything else (the window then does
 * nothing more: Rust already brought it to the front).
 */
export function cloudLinkFromWire(v: unknown): CloudLink | null {
  const o = obj(v);
  if (o.action === 'open') return typeof o.id === 'string' && PUBLIC_ID.test(o.id) ? { action: 'open', id: o.id } : null;
  if (o.action === 'library') return { action: 'library', folder: typeof o.folder === 'string' && FOLDER_ID.test(o.folder) ? o.folder : null };
  if (o.action === 'account') return { action: 'account' };
  return null;
}

/**
 * What an `open` link does with the owner's publication of that id: open its editable copy, or show the Cloud
 * library with why not (not in this account's list, no editable copy, a kind this version does not know).
 */
export type LinkOpening = { kind: 'open'; publication: Publication } | { kind: 'sheet'; reason: 'missing' | 'no_copy' };
export function linkOpening(id: string, list: readonly Publication[]): LinkOpening {
  const p = list.find((x) => x.id === id);
  if (!p) return { kind: 'sheet', reason: 'missing' };
  if ((p.kind ?? 'image') !== 'image' || !p.editable) return { kind: 'sheet', reason: 'no_copy' };
  return { kind: 'open', publication: p };
}
