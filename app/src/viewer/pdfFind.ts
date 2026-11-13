// Finding text in a PDF: pure parts. A page's text arrives as the text items pdf.js reads (in the picture's pixels),
// is grouped into lines like the text layer's own lines (runs on one baseline that touch), lines the user edited are
// swapped for their new text, and matches are found case- and accent-insensitively across the runs of a line.
import type { Annotation, Rect } from '../lib/types';
import { LINE_GAP, joinRunTexts, type RunBox } from './pdfLine';

/** One text item of a page in the picture's pixels: `x` left edge, `baseline` y of the baseline, `size` the font size, `w` its width. */
export interface FindItem { str: string; x: number; w: number; baseline: number; size: number }

/** A text line of a page: its text and where each item (an index into the page's items) sits in it. */
export interface FindLine {
  text: string;
  /** The text of an item occupies `[start, end)` of `text`. Empty for a line the user edited. */
  segs: { item: number; start: number; end: number }[];
  /** The line's box (picture pixels). For an edited line it is the box of the original line. */
  box: Rect;
  /** The user's new text stands here instead of the page's own. */
  edited: boolean;
}

/** A line of text the user changed: the original line's box and the new text. */
export interface FindEdit { box: Rect; text: string }

/** One match: the pieces of items it covers (`from`/`to` are character offsets in the item's text), or the box of the edited line. */
export interface FindMatch { page: number; line: number; parts: { item: number; from: number; to: number }[]; box: Rect | null }

const BASELINE_TOL = 0.3;

/** The text lines of one page's items, top to bottom, each left to right (a gap wider than the layer's line gap ends a line). */
export function groupLines(items: FindItem[]): FindLine[] {
  const idx = items.map((_, i) => i).filter((i) => items[i].str !== '');
  idx.sort((a, b) => items[a].baseline - items[b].baseline || items[a].x - items[b].x);
  const clusters: number[][] = [];
  for (const i of idx) {
    const last = clusters[clusters.length - 1];
    const prev = last && items[last[last.length - 1]];
    if (last && prev && Math.abs(items[i].baseline - prev.baseline) <= BASELINE_TOL * Math.max(items[i].size, prev.size)) last.push(i);
    else clusters.push([i]);
  }
  const lines: FindLine[] = [];
  for (const c of clusters) {
    c.sort((a, b) => items[a].x - items[b].x);
    let run: number[] = [];
    const flush = () => { if (run.length) lines.push(lineOf(items, run)); run = []; };
    for (const i of c) {
      const p = run.length ? items[run[run.length - 1]] : null;
      if (p && items[i].x - (p.x + p.w) > LINE_GAP * Math.max(items[i].size, p.size)) flush();
      run.push(i);
    }
    flush();
  }
  return lines;
}

function lineOf(items: FindItem[], run: number[]): FindLine {
  const boxes: RunBox[] = run.map((i) => { const it = items[i]; return { x: it.x, y: it.baseline - it.size, w: it.w, h: it.size, baseline: it.baseline, size: it.size }; });
  const { text, starts } = joinRunTexts(run.map((i, k) => ({ text: items[i].str, box: boxes[k] })));
  const x = Math.min(...boxes.map((b) => b.x)), x2 = Math.max(...boxes.map((b) => b.x + b.w));
  const top = Math.min(...boxes.map((b) => b.y)), bottom = Math.max(...boxes.map((b) => b.baseline + b.size * 0.25));
  return {
    text, edited: false, box: { x, y: top, width: x2 - x, height: bottom - top },
    segs: run.map((i, k) => ({ item: i, start: starts[k], end: starts[k] + items[i].str.length })),
  };
}

/** True when the item sits inside the box of an edited line (its middle does). */
const inside = (it: FindItem, box: Rect) => {
  const cx = it.x + it.w / 2, cy = it.baseline - it.size * 0.3, pad = it.size * 0.2;
  return cx >= box.x - pad && cx <= box.x + box.width + pad && cy >= box.y - pad && cy <= box.y + box.height + pad;
};

/**
 * A page's lines with the user's edits applied: the items of an edited line are left out and the new text stands in its
 * place (a deleted line, new text empty, is just left out). Lines stay in reading order.
 */
export function pageLines(items: FindItem[], edits: FindEdit[]): FindLine[] {
  if (!edits.length) return groupLines(items);
  const kept = items.map((it) => (edits.some((e) => inside(it, e.box)) ? { ...it, str: '' } : it));
  const lines = groupLines(kept);
  for (const e of edits) if (e.text.trim()) lines.push({ text: e.text, segs: [], box: e.box, edited: true });
  const key = (l: FindLine) => l.box.y + l.box.height * 0.8;
  return lines.map((l, i) => ({ l, i })).sort((a, b) => key(a.l) - key(b.l) || a.l.box.x - b.l.box.x || a.i - b.i).map((x) => x.l);
}

/** The edits of a page's annotations (text that still equals the original is not an edit). */
export function findEdits(list: Annotation[]): FindEdit[] {
  const out: FindEdit[] = [];
  for (const a of list) if (a.kind === 'text' && a.line && a.content !== a.line.text) out.push({ box: a.line.box, text: a.content });
  return out;
}

/**
 * `s` for comparing: lower case, accents and ligatures undone, white space runs as one space. `starts[i]` / `ends[i]` are
 * where the i-th output character comes from in `s`.
 */
export function fold(s: string): { text: string; starts: number[]; ends: number[] } {
  let text = '';
  const starts: number[] = [], ends: number[] = [];
  let i = 0;
  for (const ch of s) {
    const at = i; i += ch.length;
    const f = ch.toLowerCase().normalize('NFKD').replace(/\p{M}/gu, '');
    for (const c of f) {
      const out = /\s/u.test(c) ? ' ' : c;
      if (out === ' ' && text.endsWith(' ')) { ends[ends.length - 1] = i; continue; }
      text += out; starts.push(at); ends.push(i);
    }
  }
  return { text, starts, ends };
}

/** The matches of `query` in the lines of page `page` (non-overlapping, in reading order). */
export function searchLines(lines: FindLine[], query: string, page: number): FindMatch[] {
  const q = fold(query.trim()).text;
  if (!q) return [];
  const out: FindMatch[] = [];
  lines.forEach((line, li) => {
    const f = fold(line.text);
    for (let at = f.text.indexOf(q); at >= 0; at = f.text.indexOf(q, at + q.length)) {
      const from = f.starts[at], to = f.ends[at + q.length - 1];
      if (line.edited) { out.push({ page, line: li, parts: [], box: line.box }); continue; }
      const parts = line.segs
        .filter((s) => s.end > from && s.start < to)
        .map((s) => ({ item: s.item, from: Math.max(from, s.start) - s.start, to: Math.min(to, s.end) - s.start }))
        .filter((p) => p.to > p.from);
      if (parts.length) out.push({ page, line: li, parts, box: null });
    }
  });
  return out;
}

/** The match after (`dir` 1) or before (-1) `cursor` among `count`, wrapping round. */
export const stepIndex = (cursor: number, count: number, dir: 1 | -1): number => (count <= 0 ? -1 : (cursor + dir + count) % count);

/** The first match on `page` or after it (the one a new search starts at); 0 when every match is before it. */
export function firstFrom(matches: FindMatch[], page: number): number {
  const i = matches.findIndex((m) => m.page >= page);
  return i < 0 ? 0 : i;
}
