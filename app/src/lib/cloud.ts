// SkitchCraft Cloud, stage 1 (issue #243): the one service interface the UI uses to publish a picture to
// skitchcraft.com and manage this device's shared links (PRD §12.4). The work is done by Rust commands
// (src-tauri/src/publish.rs: render, verify the uploaded file, keychain, HTTPS); the browser build has none, so the
// feature is hidden there. Nothing is uploaded unless the user asks.
import { t } from '../i18n';
import { loadJson, saveJson } from '../ui/storage';
import type { Annotation, Color, Padding, Rect } from './types';

export interface Publication {
  id: string; title: string; status: string;
  /** Share page (canonical, /@namespace/slug) and its raw file; permanent /s/<id> addresses. */
  url: string; rawUrl: string; permanentUrl: string; permanentRawUrl: string;
  format: string; width: number; height: number; bytes: number;
  createdAt: string; lastViewedAt: string | null; expiresAt: string | null; views: number;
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
  cloudPublish(docId: number, annotations: Annotation[], crop: Rect | null, pad: Padding | null, title: string, sidecar: Sidecar | null): Promise<Published>;
  cloudList(): Promise<Publication[]>;
  cloudDelete(id: string): Promise<void>;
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

/** A plain message for a failed publish, list or delete (the service's protections are never detailed). */
export function cloudErrorMessage(e: unknown): string {
  const o = (e ?? {}) as { code?: string; message?: string };
  const reason = o.message ?? '';
  if (o.code === 'offline') return t('You are offline, or skitchcraft.com cannot be reached. Try again later.');
  if (o.code === 'redaction_failed') return t('A redaction could not be verified, so nothing was uploaded.');
  if (o.code === 'too_large' || reason === 'too_large' || reason === 'too_many_pixels') return t('This picture is too large to share (25 MB and 100 megapixels at most).');
  if (o.code === 'rejected') {
    if (reason === 'rate_limited' || reason === 'busy') return t('Too many pictures shared for now. Try again later.');
    if (reason === 'unsupported_format' || reason === 'malformed' || reason === 'animated') return t('This picture cannot be shared.');
    if (reason === 'suspended' || reason === 'refused') return t('Sharing is not available for this picture or device.');
  }
  if (o.code === 'not_found') return t('This link no longer exists.');
  return t('Sharing failed. Try again later.');
}

/** The default title: the file name without its extension. */
export const titleFromName = (name: string) => name.replace(/\.[^.]+$/, '').trim();
