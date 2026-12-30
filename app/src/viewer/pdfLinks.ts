import type { Annotation, LinkNote, Rect } from '../lib/types';

/** A link of a PDF page: its box in the page picture's pixels, and where it goes. */
export interface PdfLink {
  x: number; y: number; w: number; h: number;
  /** A web or mail address, as the PDF writes it (not checked). */
  url?: string;
  /** Another page of the same PDF (0-based). */
  page?: number;
  /** The PDF's own annotation id of the link (what a link note `replaces`); set on a link that comes from the PDF. */
  id?: string;
  /** The id of the link-note annotation this link comes from; set on a link the user made or changed. */
  note?: string;
}

/** The link under a point (picture pixels): the smallest box holding it; null for none. */
export function linkAt(links: PdfLink[], x: number, y: number): PdfLink | null {
  let best: PdfLink | null = null;
  for (const l of links) if (x >= l.x && x <= l.x + l.w && y >= l.y && y <= l.y + l.h && (!best || l.w * l.h < best.w * best.h)) best = l;
  return best;
}

const MAX_URL = 2000;
/** The address as it may be opened: http, https and mailto only (parsed with `new URL`, returned as `href`); null for anything else (javascript:, file:, data:, relative, with spaces or control characters, longer than 2000 chars). A PDF is untrusted, so nothing else may reach the system. */
export function safeLinkUrl(url: string): string | null {
  if (!url || url.length > MAX_URL || /[\s\u0000-\u001f\u007f]/.test(url)) return null;
  try {
    const u = new URL(url);
    return u.protocol === 'http:' || u.protocol === 'https:' || u.protocol === 'mailto:' ? u.href : null;
  } catch { return null; }
}

/** What a link shows on hover: the address (middle-ellipsized to at most `max` chars, default 80), or null for a page link (the caller says "Page n"). */
export function linkText(link: PdfLink, max = 80): string | null {
  const u = link.url;
  if (u === undefined) return null;
  if (u.length <= max) return u;
  const keep = Math.max(2, max - 1), head = Math.ceil(keep * 0.6), tail = keep - head;
  return `${u.slice(0, head)}…${u.slice(u.length - tail)}`;
}

/** The link change an annotation carries, or null for any other annotation. */
const noteOf = (a: Annotation): LinkNote | null => (a.kind === 'highlight' && a.link ? a.link : null);

/** True for an annotation that is a note, not something the user sees or picks: a link change, or the document's languages. */
export const isLinkNote = (a: Annotation): boolean => noteOf(a) !== null || (a.kind === 'highlight' && !!a.languages);

/** The links of a page as they are now: the PDF's own (`own`) without those a note replaces or removes, then the notes that are links (not `removed`), each with `note` set to its annotation id (and `id` = what it replaces, if any). */
export function effectiveLinks(own: PdfLink[], list: Annotation[]): PdfLink[] {
  const replaced = new Set<string>(), out: PdfLink[] = [];
  for (const a of list) { const n = noteOf(a); if (n?.replaces !== undefined) replaced.add(n.replaces); }
  for (const l of own) if (l.id === undefined || !replaced.has(l.id)) out.push(l);
  for (const a of list) {
    const n = noteOf(a);
    if (!n || n.removed || (n.url === undefined && n.page === undefined) || a.kind !== 'highlight') continue;
    const link: PdfLink = { x: a.bounds.x, y: a.bounds.y, w: a.bounds.width, h: a.bounds.height, note: a.id };
    if (n.url !== undefined) link.url = n.url;
    if (n.page !== undefined) link.page = n.page;
    if (n.replaces !== undefined) link.id = n.replaces;
    out.push(link);
  }
  return out;
}

/** What the user typed as a link target → a target, or null when it is neither: a whole number 1..pages is that page (0-based in the result); else an address — `safeLinkUrl` as typed, or with `https://` put in front when it has no scheme and looks like a host (`example.com/x`), or `mailto:` in front of something like `a@b.c`. */
export function parseLinkTarget(input: string, pages: number): { url: string } | { page: number } | null {
  const s = input.trim();
  if (!s) return null;
  if (/^\d+$/.test(s)) { const n = Number(s); return n >= 1 && n <= pages ? { page: n - 1 } : null; }
  const url = /^[a-z][a-z0-9+.-]*:/i.test(s) ? s
    : /^[^\s/@:]+@[^\s/@:]+\.[a-z]+$/i.test(s) ? `mailto:${s}`
    // a host needs a dot and a letters-only ending, so that `2.5` is not taken for an address
    : /^[^\s/@:?#]+\.[a-z]{2,}(?::\d+)?(?:[/?#]\S*)?$/i.test(s) ? `https://${s}` : null;
  const safe = url && safeLinkUrl(url);
  return safe ? { url: safe } : null;
}

/** What a link target reads as in the field that edits it: the address, or the page number (1-based). */
export function linkTargetText(link: { url?: string; page?: number }): string {
  return link.url !== undefined ? link.url : link.page !== undefined ? String(link.page + 1) : '';
}

const meets = (a: Rect, b: Rect) => a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;

/** The links to write for a page being saved (see PdfPageSpec.links): `effectiveLinks`, minus those whose box meets a `redaction` annotation of `list` (an obscured link must not survive in the file), as `{ box, url?, page? }`, addresses passed through `safeLinkUrl` (dropped when it refuses). */
export function linksToSave(own: PdfLink[], list: Annotation[]): { box: Rect; url?: string; page?: number }[] {
  const redactions = list.flatMap((a) => (a.kind === 'redaction' ? [a.bounds] : []));
  const out: { box: Rect; url?: string; page?: number }[] = [];
  for (const l of effectiveLinks(own, list)) {
    const box = { x: l.x, y: l.y, width: l.w, height: l.h };
    if (redactions.some((r) => meets(box, r))) continue;
    if (l.url !== undefined) { const u = safeLinkUrl(l.url); if (u) out.push({ box, url: u }); }
    else if (l.page !== undefined) out.push({ box, page: l.page });
  }
  return out;
}

/** Boxes that share a line (they overlap vertically by more than half of the shorter one) become one box, from the leftmost to the rightmost; the order of the lines is that of their first box. For a text selection: one link box per line. */
export function mergeLineBoxes(boxes: { x: number; y: number; w: number; h: number }[]): { x: number; y: number; w: number; h: number }[] {
  const lines: { left: number; top: number; right: number; bottom: number }[] = [];
  for (const b of boxes) {
    const top = b.y, bottom = b.y + b.h;
    const line = lines.find((l) => Math.min(l.bottom, bottom) - Math.max(l.top, top) > 0.5 * Math.min(l.bottom - l.top, b.h));
    if (line) { line.left = Math.min(line.left, b.x); line.right = Math.max(line.right, b.x + b.w); line.top = Math.min(line.top, top); line.bottom = Math.max(line.bottom, bottom); }
    else lines.push({ left: b.x, top, right: b.x + b.w, bottom });
  }
  return lines.map((l) => ({ x: l.left, y: l.top, w: l.right - l.left, h: l.bottom - l.top }));
}

/** Where a link goes, as the editor hands it over. */
export type LinkTarget = { url: string } | { page: number };

const CLEAR = { r: 0, g: 0, b: 0, a: 0 };
/** A link note: an invisible highlight (alpha 0, so it draws nothing even where annotations are rasterized) that carries `link`. */
const makeNote = (id: string, box: { x: number; y: number; w: number; h: number }, link: LinkNote): Annotation =>
  ({ kind: 'highlight', id, bounds: { x: box.x, y: box.y, width: box.w, height: box.h }, color: CLEAR, link });

/** `list` with one link made over each box (`ids` name the new notes, one per box), all going to `target`. */
export function addLinks(list: Annotation[], boxes: { x: number; y: number; w: number; h: number }[], target: LinkTarget, ids: string[]): Annotation[] {
  return [...list, ...boxes.map((b, i) => makeNote(ids[i], b, { ...target }))];
}

/** `list` with `link` (a link of `effectiveLinks`) going to `target`: a link the user made has its note changed (it keeps what it replaces); one of the PDF's own gets a note (named `id`) over its box. */
export function changeLink(list: Annotation[], link: PdfLink, target: LinkTarget, id: string): Annotation[] {
  if (link.note === undefined) return link.id === undefined ? list : [...list, makeNote(id, link, { ...target, replaces: link.id })];
  return list.map((a) => (a.id === link.note && a.kind === 'highlight' ? { ...a, link: { ...target, ...(a.link?.replaces !== undefined ? { replaces: a.link.replaces } : {}) } } : a));
}

/** `list` without `link`: the note of a link the user made is dropped (when it replaced a link of the PDF, it says that one is removed instead); a link of the PDF gets a note (named `id`) saying it is removed. */
export function removeLink(list: Annotation[], link: PdfLink, id: string): Annotation[] {
  if (link.note === undefined) return link.id === undefined ? list : [...list, makeNote(id, link, { replaces: link.id, removed: true })];
  if (link.id === undefined) return list.filter((a) => a.id !== link.note);
  return list.map((a) => (a.id === link.note && a.kind === 'highlight' ? { ...a, link: { replaces: link.id, removed: true } } : a));
}
