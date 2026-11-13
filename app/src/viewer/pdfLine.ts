// Finding the line of a PDF page's own text that the user means, from the text layer: its exact box and baseline (the
// runs pdf.js laid out on the glyphs), its font, size, weight and slant, its ink and paper. All geometry is in the
// picture pixels of the page, like the layer itself.
import type { Color, PdfLine } from '../lib/types';
import { pdfLayers, pdfRuns } from './pdfRuns';
import { fontLook } from './pdfLook';
import { forgetLineWidths, lineWidth } from '../annotate/lineFont';

const LAYER = '.pdf-text-layer';
/** Runs further apart than this (in font sizes) are not one line. */
export const LINE_GAP = 0.6;
/** Baselines closer than this (in font sizes) are the same baseline. */
const BASELINE_TOL = 0.3;

/** A run's box in picture pixels (`y`: top of its em box), its baseline and its font size. */
export interface RunBox { x: number; y: number; w: number; h: number; baseline: number; size: number }

/** The runs (indices into `boxes`, left to right) that make up the line `at` belongs to: same baseline, each touching the next. */
export function lineMembers(boxes: RunBox[], at: number): number[] {
  const me = boxes[at];
  const same = boxes.map((b, i) => (i === at || Math.abs(b.baseline - me.baseline) <= BASELINE_TOL * Math.max(b.size, me.size) ? i : -1)).filter((i) => i >= 0);
  same.sort((a, b) => boxes[a].x - boxes[b].x);
  let lo = same.indexOf(at), hi = lo;
  const gap = (a: RunBox, b: RunBox) => b.x - (a.x + a.w);
  while (lo > 0 && gap(boxes[same[lo - 1]], boxes[same[lo]]) <= LINE_GAP * boxes[same[lo]].size) lo--;
  while (hi < same.length - 1 && gap(boxes[same[hi]], boxes[same[hi + 1]]) <= LINE_GAP * boxes[same[hi]].size) hi++;
  return same.slice(lo, hi + 1);
}

/** The line's text (runs read left to right, a space where a gap is visible and none is written) and where each run starts in it. */
export function joinRunTexts(runs: { text: string; box: RunBox }[]): { text: string; starts: number[] } {
  let text = '';
  const starts: number[] = [];
  runs.forEach((r, i) => {
    if (i > 0) {
      const p = runs[i - 1].box, gap = r.box.x - (p.x + p.w);
      if (gap > 0.15 * Math.min(p.size, r.box.size) && !/\s$/.test(text) && !/^\s/.test(r.text)) text += ' ';
    }
    starts.push(text.length);
    text += r.text;
  });
  return { text, starts };
}

/** The run (a span of the text layer) an event target or node is in. */
export function pdfSpanOf(n: EventTarget | Node | null): HTMLElement | null {
  const el = n && (n as Node).nodeType === 1 ? (n as Element) : (n as Node | null)?.parentElement ?? null;
  const span = el?.closest?.('span[role="presentation"]') as HTMLElement | null;
  return span && span.closest(LAYER) ? span : null;
}

/** The run and character offset the current selection starts at (the first of its ends in document order); null outside PDF text. */
export function selectionStart(): { span: HTMLElement; offset: number } | null {
  const sel = window.getSelection();
  if (!sel || !sel.rangeCount) return null;
  const r = sel.getRangeAt(0);
  const span = pdfSpanOf(r.startContainer);
  if (!span) {
    // it starts on the layer itself (Select All) or between two runs: the first run it holds
    const at = r.startContainer.nodeType === 1 ? (r.startContainer as Element) : r.startContainer.parentElement;
    const layer = at?.closest(LAYER);
    const first = layer && !sel.isCollapsed ? [...layer.querySelectorAll<HTMLElement>('span[role="presentation"]')].find((s) => !!s.textContent?.trim() && r.intersectsNode(s)) : null;
    return first ? { span: first, offset: 0 } : null;
  }
  const node = span.firstChild;
  const offset = r.startContainer === node ? r.startOffset : r.startContainer === span && r.startOffset > 0 ? (node?.textContent?.length ?? 0) : 0;
  return { span, offset };
}

/** The run last holding the selection's start in a PDF page (kept when focus moves to a palette or a menu). */
let lastStart: { span: HTMLElement; offset: number } | null = null;
let tracking = false;
/** Starts remembering where PDF text selections start (once). */
export function trackPdfSelection(): void {
  if (tracking || typeof document === 'undefined') return;
  tracking = true;
  document.addEventListener('selectionchange', () => {
    const sel = window.getSelection();
    if (!sel) return;
    const s = selectionStart();
    if (s && !sel.isCollapsed) lastStart = s;
    // the selection went elsewhere (a click on the page): forget it, unless it only moved into a field being typed in
    else if (!(document.activeElement && /^(INPUT|TEXTAREA)$/.test(document.activeElement.tagName))) lastStart = null;
  });
}
/** Where the user's PDF text selection starts, when there still is one on the page. */
export function pdfSelectionStart(): { span: HTMLElement; offset: number } | null {
  const now = selectionStart();
  if (now && !window.getSelection()?.isCollapsed) return now;
  return lastStart?.span.isConnected ? lastStart : null;
}

export type LineRefusal = 'turned' | 'unknown';
export interface PdfLineHit {
  line: PdfLine;
  /** Font size in picture pixels. */
  size: number;
  /** The ink colour of the line. */
  color: Color;
  /** Where the new text starts (left of the first run, `y` the top of the line box the annotation convention uses). */
  at: { x: number; y: number };
  /** The character of the line's text the caret goes to. */
  caret: number;
  /** The word at the caret (start and end in the line's text), for selecting it as the editor opens. */
  word: [number, number];
}

const WORD = /[\p{L}\p{N}\p{M}_'’-]/u;
/** The word of `text` at character `at` (the one that ends there when none starts there); empty at `at` when there is none. */
export function wordRange(text: string, at: number): [number, number] {
  const n = text.length, i = Math.min(Math.max(0, at), n);
  const isWord = (k: number) => k >= 0 && k < n && WORD.test(text[k]);
  let from = i, to = i;
  if (!isWord(i) && !isWord(i - 1)) return [i, i];
  while (isWord(from - 1)) from--;
  while (isWord(to)) to++;
  return [from, to];
}

/**
 * The run of the page's text layer under a client point, by its box: it does not depend on what takes the pointer (the
 * runs let it through while a drawing tool is picked).
 */
export function pdfSpanAtPoint(clientX: number, clientY: number, layer: HTMLElement | null = typeof document === 'undefined' ? null : document.querySelector<HTMLElement>(LAYER)): HTMLElement | null {
  if (!layer) return null;
  let best: HTMLElement | null = null, area = Infinity;
  layer.querySelectorAll<HTMLElement>('span[role="presentation"]').forEach((s) => {
    if (!s.textContent?.trim()) return;
    const r = s.getBoundingClientRect();
    if (clientX < r.left || clientX > r.right || clientY < r.top || clientY > r.bottom) return;
    const a = r.width * r.height;
    if (a < area) { best = s; area = a; }
  });
  return best;
}

/** The character boundary of the run nearest to a client x (measured on its glyphs). */
export function offsetInSpan(span: HTMLElement, clientX: number): number {
  const node = span.firstChild;
  if (!node || node.nodeType !== 3) return 0;
  const range = document.createRange();
  let lo = 0, hi = node.textContent?.length ?? 0;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    range.setStart(node, mid); range.setEnd(node, mid + 1);
    const r = range.getBoundingClientRect();
    if (clientX > (r.left + r.right) / 2) lo = mid + 1; else hi = mid;
  }
  return lo;
}

/** A run's box and baseline in the layer's pixels. */
function measure(span: HTMLElement, layer: HTMLElement, L: DOMRect): RunBox {
  const kx = layer.offsetWidth / L.width, ky = layer.offsetHeight / L.height;
  const r = span.getBoundingClientRect();
  // an empty inline block sits on the baseline: its bottom edge is the baseline of the run's own font
  const probe = document.createElement('i');
  probe.style.cssText = 'display:inline-block;width:0;height:0;vertical-align:baseline;';
  span.append(probe);
  const base = probe.getBoundingClientRect().bottom;
  probe.remove();
  // the PDF's own baseline when the run has one on record (exact); the stand-in font's otherwise
  const own = pdfRuns.get(span)?.baseline;
  return { x: (r.left - L.left) * kx, y: (r.top - L.top) * ky, w: r.width * kx, h: r.height * ky, baseline: own ?? (base - L.top) * ky, size: parseFloat(getComputedStyle(span).fontSize) || r.height * ky };
}

const turned = (span: HTMLElement) => span.style.getPropertyValue('--rotate') !== '' || !['ltr', 'rtl'].includes(span.dir || 'ltr');

/** Letter spacing beyond this (in font sizes) is not letter spacing: the run is drawn with another font than measured. */
const MAX_TRACKING = 0.12;

/**
 * The letter spacing (in font sizes) that gives `text`, set in `look` at `size` px, the width `width` the page gives
 * it: what the PDF adds after each letter (its character spacing, or the tracking of the typeface at that size).
 */
export function trackingOf(width: number, natural: number, letters: number, size: number): number {
  if (!(natural > 0) || !(width > 0) || letters < 2 || !(size > 0)) return 0;
  const t = (width - natural) / letters / size;
  return Math.abs(t) < 0.0005 ? 0 : Math.min(MAX_TRACKING, Math.max(-MAX_TRACKING, Math.round(t * 1e4) / 1e4));
}

/** What pdf.js loaded for the run's font: weight, slant and the CSS families to draw it with. */
async function fontOf(span: HTMLElement, layer: HTMLElement): Promise<{ family: string; bold: boolean; italic: boolean; weight: number }> {
  const run = pdfRuns.get(span), info = pdfLayers.get(layer);
  let f: { name?: string; fallbackName?: string; loadedName?: string; bold?: boolean; black?: boolean; italic?: boolean } | null = null;
  try {
    if (run && info) {
      const page = await info.doc.getPage(info.index + 1);
      f = page.commonObjs.has(run.fontName) ? page.commonObjs.get(run.fontName) : null;
    }
  } catch { f = null; }
  const fallback = run?.fallback || f?.fallbackName || span.style.fontFamily || 'sans-serif';
  const generic = /mono/i.test(fallback) ? 'monospace' : /serif/i.test(fallback) && !/sans/i.test(fallback) ? 'serif' : 'sans-serif';
  // the page's own font first (the very letters of the page; a subset: it has only the letters the document uses), then
  // the same typeface as installed, then its kind
  const look = fontLook(f?.name ?? '', generic);
  const weight = f?.black ? 900 : f?.bold && look.weight < 600 ? 700 : look.weight;
  return {
    family: [f?.loadedName ? `"${f.loadedName}"` : '', ...look.families].filter(Boolean).join(', '),
    bold: weight >= 600, weight, italic: !!f?.italic || look.italic,
  };
}

/**
 * The line of PDF text holding `span` (and the caret at `offset` characters into that run): its geometry from the
 * text layer, its font from pdf.js, its colours read off the drawn page. `'turned'` for text that is not upright
 * and left to right (it can be selected and copied, not edited), null when the run has nothing to edit.
 */
export async function pdfLineAt(span: HTMLElement, offset: number): Promise<PdfLineHit | LineRefusal | null> {
  const layer = span.closest(LAYER) as HTMLElement | null, info = layer && pdfLayers.get(layer);
  if (!layer || !info || !span.textContent?.trim()) return null;
  if (turned(span)) return 'turned';
  const L = layer.getBoundingClientRect();
  if (L.width < 1 || L.height < 1) return null;
  const mine = measure(span, layer, L);
  // only runs on this line's band need measuring
  const near = [...layer.querySelectorAll<HTMLElement>('span[role="presentation"]')].filter((s) => {
    if (s === span || !s.textContent?.trim() || turned(s)) return false;
    const r = s.getBoundingClientRect(), ky = layer.offsetHeight / L.height;
    return Math.abs((r.top + r.bottom) / 2 - L.top - (mine.y + mine.h / 2) / ky) < mine.size / ky;
  });
  const spans = [span, ...near];
  const boxes = [mine, ...near.map((s) => measure(s, layer, L))];
  const members = lineMembers(boxes, 0);
  const runs = members.map((i) => ({ text: spans[i].textContent ?? '', box: boxes[i] }));
  const { text, starts } = joinRunTexts(runs);
  const first = runs[0].box, last = runs[runs.length - 1].box;
  const top = Math.min(...runs.map((r) => r.box.y)), bottom = Math.max(...runs.map((r) => r.box.y + r.box.h));
  const pad = 0.06 * mine.size;
  const box = { x: first.x - pad, y: top - pad / 2, width: last.x + last.w - first.x + 2 * pad, height: bottom - top + pad };
  const font = await fontOf(span, layer);
  // the spacing the page gives the letters of the run under the pointer, kept for what is typed
  forgetLineWidths();
  const own = span.textContent ?? '';
  const tracking = trackingOf(mine.w, lineWidth(own, mine.size, { ...font, tracking: 0 }), [...own].length, mine.size);
  const { samplePdfInk } = await import('../lib/pdf');
  const { ink, paper } = await samplePdfInk(info.doc, info.index, info.scale, box).catch(() => ({ ink: { r: 0, g: 0, b: 0, a: 255 }, paper: { r: 255, g: 255, b: 255, a: 255 } }));
  const mi = members.indexOf(0);
  const caret = Math.min(text.length, (starts[mi] ?? 0) + Math.max(0, offset));
  return {
    line: { box, baseline: mine.baseline, text, ...font, tracking, paper },
    size: mine.size, color: ink,
    at: { x: first.x, y: mine.baseline - 0.8 * mine.size },
    caret, word: wordRange(text, caret),
  };
}

/**
 * The line under a client point of the page's text layer (the run there: `target` when the press was on one, else the
 * run whose box holds the point), with the caret where the point falls in it.
 */
export function pdfLineAtPoint(clientX: number, clientY: number, target: EventTarget | null): Promise<PdfLineHit | LineRefusal | null> {
  const span = pdfSpanOf(target) ?? pdfSpanAtPoint(clientX, clientY);
  if (!span) return Promise.resolve(null);
  return pdfLineAt(span, offsetInSpan(span, clientX));
}
