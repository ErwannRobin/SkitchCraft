import { useCallback, useEffect, useRef, useState } from 'react';
import { t } from '../i18n';
import type { PdfDoc } from '../lib/pdf';
import { mergeLineBoxes } from './pdfLinks';
import { joinRuns, textLayerTransform, type TextRun } from './pdfText';
import { pdfLineAt, pdfLineAtPoint, selectionStart, trackPdfSelection, type LineRefusal, type PdfLineHit } from './pdfLine';
import { pdfItemDivs } from './pdfRuns';
import type { FindMatch } from './pdfFind';
import type { Size, View } from './viewport';

const LAYER = '.pdf-text-layer';
const layerOf = (n: Node | null): HTMLElement | null => ((n && n.nodeType === 1 ? (n as Element) : n?.parentElement)?.closest(LAYER) as HTMLElement | null) ?? null;

/** The text the user selected in a PDF page's text layer ('' when nothing is selected there), lines kept as on the page. */
export function selectedPdfText(): string {
  const sel = window.getSelection();
  if (!sel || sel.isCollapsed || !sel.rangeCount) return '';
  const range = sel.getRangeAt(0);
  const layer = layerOf(range.commonAncestorContainer);
  if (!layer) return '';
  const runs: TextRun[] = [];
  layer.querySelectorAll<HTMLElement>('span[role="presentation"]').forEach((span) => {
    const node = span.firstChild;
    if (!node || node.nodeType !== 3 || !range.intersectsNode(span)) return;
    const full = node.textContent ?? '';
    let a = 0, b = full.length;
    if (range.startContainer === node) a = range.startOffset;
    else if (range.startContainer === span) a = range.startOffset > 0 ? b : 0;
    if (range.endContainer === node) b = range.endOffset;
    else if (range.endContainer === span) b = range.endOffset > 0 ? full.length : 0;
    const text = full.slice(a, Math.max(a, b));
    if (!text) return;
    const r = span.getBoundingClientRect();
    runs.push({ text, x: r.left, y: r.top, w: r.width, h: r.height });
  });
  return joinRuns(runs);
}

let lastRange: Range | null = null, trackingRange = false;
/** Starts remembering the PDF text selection (once), so a command that takes the focus (the palette) still finds it. */
function trackPdfRange(): void {
  if (trackingRange || typeof document === 'undefined') return;
  trackingRange = true;
  document.addEventListener('selectionchange', () => {
    const sel = window.getSelection();
    if (!sel) return;
    if (!sel.isCollapsed && sel.rangeCount && layerOf(sel.getRangeAt(0).commonAncestorContainer)) lastRange = sel.getRangeAt(0).cloneRange();
    // the selection went elsewhere: forget it, unless it only moved into a field being typed in
    else if (!(document.activeElement && /^(INPUT|TEXTAREA)$/.test(document.activeElement.tagName))) lastRange = null;
  });
}

/** One box per line of the selected PDF text (the selection the user made, still remembered while a field has the focus), in the text layer's own pixels (the page picture's); empty when there is none. */
export function selectedPdfBoxes(): { x: number; y: number; w: number; h: number }[] {
  const sel = window.getSelection();
  const live = sel && !sel.isCollapsed && sel.rangeCount ? sel.getRangeAt(0) : null;
  const range = live && layerOf(live.commonAncestorContainer) ? live : lastRange && lastRange.commonAncestorContainer.isConnected ? lastRange : null;
  const layer = range && layerOf(range.commonAncestorContainer);
  const L = layer?.getBoundingClientRect();
  if (!range || !layer || !L || L.width < 1 || L.height < 1) return [];
  const kx = layer.offsetWidth / L.width, ky = layer.offsetHeight / L.height, rects: { x: number; y: number; w: number; h: number }[] = [];
  layer.querySelectorAll<HTMLElement>('span[role="presentation"]').forEach((span) => {
    const node = span.firstChild;
    if (!node || node.nodeType !== 3 || !node.textContent?.trim() || !range.intersectsNode(span)) return;
    const len = node.textContent.length;
    let a = 0, b = len;
    if (range.startContainer === node) a = range.startOffset;
    else if (range.startContainer === span) a = range.startOffset > 0 ? b : 0;
    if (range.endContainer === node) b = range.endOffset;
    else if (range.endContainer === span) b = range.endOffset > 0 ? len : 0;
    if (b <= a) return;
    // only the selected part of the run: a selection may start or end inside it
    const part = document.createRange();
    part.setStart(node, a); part.setEnd(node, b);
    const r = part.getBoundingClientRect();
    if (r.width > 0 && r.height > 0) rects.push({ x: (r.left - L.left) * kx, y: (r.top - L.top) * ky, w: r.width * kx, h: r.height * ky });
  });
  return mergeLineBoxes(rects);
}

/** Where the selection ends on screen (the box of its last piece of text), null when it is not in `layer`. */
function selectionEndRect(layer: HTMLElement): DOMRect | null {
  const sel = window.getSelection();
  if (!sel || sel.isCollapsed || !sel.rangeCount) return null;
  const range = sel.getRangeAt(0);
  if (layerOf(range.commonAncestorContainer) !== layer) return null;
  let last: DOMRect | null = null;
  layer.querySelectorAll<HTMLElement>('span[role="presentation"]').forEach((span) => {
    const node = span.firstChild;
    if (!node || node.nodeType !== 3 || !node.textContent?.trim() || !range.intersectsNode(span)) return;
    let r = span.getBoundingClientRect();
    if (range.endContainer === node) {
      if (range.endOffset === 0) return;
      const part = document.createRange();
      part.setStart(node, range.startContainer === node ? range.startOffset : 0); part.setEnd(node, range.endOffset);
      r = part.getBoundingClientRect();
    }
    if (r.width > 0 && r.height > 0) last = r;
  });
  return last;
}

/** Puts `text` on the clipboard (the selection stays as it is). */
function writeClipboard(text: string): void {
  void navigator.clipboard?.writeText(text).catch(() => {
    const sel = window.getSelection();
    const ranges = sel ? Array.from({ length: sel.rangeCount }, (_, i) => sel.getRangeAt(i)) : [];
    const ta = document.createElement('textarea'); ta.value = text; document.body.appendChild(ta); ta.select();
    document.execCommand('copy'); ta.remove();
    sel?.removeAllRanges(); ranges.forEach((r) => sel?.addRange(r));
  });
}

/** Copies the selected PDF text; false when none is selected (the caller copies the picture then). */
export function copyPdfText(): boolean {
  const text = selectedPdfText();
  if (!text) return false;
  writeClipboard(text);
  return true;
}

/** Selects all of the page's text; false when the page has no text layer on screen. */
export function selectAllPdfText(): boolean {
  const layer = document.querySelector<HTMLElement>(LAYER);
  const sel = window.getSelection();
  if (!layer || !sel || !layer.querySelector('span[role="presentation"]')) return false;
  sel.selectAllChildren(layer);
  return true;
}

/** The matches of a find on this page, and which one is the current one. */
export interface PageFind { matches: FindMatch[]; /** Index into `matches`, -1 for none. */ current: number; /** Changes when the current match should be brought into view. */ token: number }
interface Hit { x: number; y: number; w: number; h: number; cur: boolean }
/** The most highlights drawn on one page. */
const MAX_HITS = 1500;

/** Where the pieces of `m` are in the layer's pixels (measured on the runs, so they sit on the glyphs). */
function hitRects(layer: HTMLElement, m: FindMatch, cur: boolean): Hit[] {
  if (m.box) return [{ x: m.box.x, y: m.box.y, w: m.box.width, h: m.box.height, cur }];
  const divs = pdfItemDivs.get(layer), L = layer.getBoundingClientRect();
  if (!divs || L.width < 1 || L.height < 1) return [];
  const kx = layer.offsetWidth / L.width, ky = layer.offsetHeight / L.height, out: Hit[] = [];
  for (const p of m.parts) {
    const node = divs[p.item]?.firstChild;
    if (!node || node.nodeType !== 3) continue;
    const len = node.textContent?.length ?? 0;
    const range = document.createRange();
    range.setStart(node, Math.min(p.from, len)); range.setEnd(node, Math.min(p.to, len));
    for (const r of range.getClientRects()) if (r.width > 0) out.push({ x: (r.left - L.left) * kx, y: (r.top - L.top) * ky, w: r.width * kx, h: r.height * ky, cur });
  }
  return out;
}

interface Props {
  doc: PdfDoc;
  index: number;
  /** Picture pixels per PDF point of the page's picture. */
  pageScale: number;
  view: View;
  vp: Size;
  /** The pointer (select) tool is active: the text takes the pointer. */
  active: boolean;
  /** The Text tool is active: a click on the text edits its line (the text takes the pointer, but not for selecting). */
  editing?: boolean;
  /** A text is being typed: the layer lets the pointer through to it (its field sits on the line it edits). */
  inert?: boolean;
  /** A click on a line with the Text tool: the line (and where the caret goes), or why it cannot be edited. */
  onEditLine?(line: Promise<PdfLineHit | LineRefusal | null>): void;
  /** The user asks to make a link of the selected text: its boxes, one per line, in the page picture's pixels. */
  onAddLink?(boxes: { x: number; y: number; w: number; h: number }[]): void;
  /** A text annotation of the user sits at this point: with the Text tool it wins over the PDF line under it. */
  annotationAt?(clientX: number, clientY: number): boolean;
  /** Found text on this page, drawn as highlights. */
  find?: PageFind | null;
  /** The current match's box in the page's pixels, once it is laid out (to bring it into view). */
  onReveal?(box: { x: number; y: number; width: number; height: number }): void;
}

/**
 * A PDF page's text as pdf.js's own DOM text layer, transparent, exactly over the glyphs: native selection (drag,
 * shift-click, Select All, Copy), with the selection's own buttons (Edit text, Copy text) at its end. A double-click
 * edits the line (see `onTextDoubleClick` of the canvas). Laid out once per page at the picture's
 * scale; zooming and panning only change its CSS transform.
 */
export function PdfTextLayer({ doc, index, pageScale, view, vp, active: activeProp, editing: editingProp, inert, onEditLine, onAddLink, annotationAt, find, onReveal }: Props) {
  const active = activeProp && !inert, editing = !!editingProp && !inert;
  const box = useRef<HTMLDivElement>(null);
  /** Where the selection's own buttons go (the layer's parent's pixels), while text is selected and no drag is going on. */
  const [pill, setPill] = useState<{ x: number; y: number } | null>(null);
  const [copied, setCopied] = useState(false);
  const canLink = !!onAddLink;
  const placePill = useCallback(() => {
    const el = box.current, host = el?.parentElement?.getBoundingClientRect();
    const end = el && active && !el.dataset.selecting ? selectionEndRect(el) : null;
    if (!end || !host) { setPill(null); setCopied(false); return; }
    const x = Math.min(Math.max(8, end.right - host.left + 6), Math.max(8, host.width - (canLink ? 300 : 190)));
    const y = Math.min(Math.max(8, end.bottom - host.top + 6), Math.max(8, host.height - 36));
    setPill((p) => (p && Math.abs(p.x - x) < 0.5 && Math.abs(p.y - y) < 0.5 ? p : { x, y }));
  }, [active, canLink]);
  useEffect(() => {
    const onSel = () => { setCopied(false); placePill(); };
    document.addEventListener('selectionchange', onSel);
    return () => document.removeEventListener('selectionchange', onSel);
  }, [placePill]);
  // the buttons follow the text when the view moves
  useEffect(() => { placePill(); }, [placePill, view, vp]);
  /** The page the layer is laid out for (its runs exist), so highlights can be measured. */
  const [laid, setLaid] = useState<string | null>(null);
  const [hits, setHits] = useState<Hit[]>([]);
  const revealed = useRef(-1);
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    let live = true, job: { cancel(): void } | null = null;
    void import('../lib/pdf').then(({ layoutPdfText }) => {
      if (!live) return;
      const j = layoutPdfText(doc, index, pageScale, el);
      job = j;
      j.done.then(() => { if (live) setLaid(`${index}@${pageScale}`); }, (e) => { if (live) console.error('PDF text layer failed', e); });
    });
    return () => { live = false; job?.cancel(); el.replaceChildren(); setLaid(null); };
  }, [doc, index, pageScale]);
  useEffect(() => { trackPdfSelection(); trackPdfRange(); }, []);
  // highlights of found text, measured on the laid out runs; the current match is reported once per step
  const ms = find?.matches, cur = find?.current ?? -1, token = find?.token ?? 0;
  useEffect(() => {
    const el = box.current;
    if (!el || laid !== `${index}@${pageScale}` || !ms?.length) { setHits([]); return; }
    const out: Hit[] = [];
    let curBox: Hit | null = null;
    ms.forEach((m, i) => {
      if (out.length >= MAX_HITS && i !== cur) return;
      const r = hitRects(el, m, i === cur);
      out.push(...r);
      if (i === cur) curBox = r[0] ?? null;
    });
    setHits(out);
    const c = curBox as Hit | null;
    if (c && token !== revealed.current && onReveal) { revealed.current = token; onReveal({ x: c.x, y: c.y, width: c.w, height: c.h }); }
  }, [laid, index, pageScale, ms, cur, token, onReveal]);
  // a drag that leaves the text keeps selecting to the end (the `selecting` state lifts the catch-all under the runs)
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const stop = () => { if (el.dataset.selecting) { delete el.dataset.selecting; placePill(); } };
    window.addEventListener('pointerup', stop, true);
    window.addEventListener('blur', stop);
    return () => { window.removeEventListener('pointerup', stop, true); window.removeEventListener('blur', stop); };
  }, [placePill]);
  // the browser's own copy (Edit menu, context menu) puts the same text, with the page's line breaks, on the clipboard
  useEffect(() => {
    const onCopy = (e: ClipboardEvent) => {
      const text = selectedPdfText();
      if (!text || !e.clipboardData) return;
      e.clipboardData.setData('text/plain', text);
      e.preventDefault();
    };
    document.addEventListener('copy', onCopy);
    return () => document.removeEventListener('copy', onCopy);
  }, []);
  return (<>
    <div className="pdf-find-layer" aria-hidden="true" style={{ transform: textLayerTransform(view, vp) }}>
      {hits.map((h, i) => <div key={i} className={`pdf-find-hit${h.cur ? ' current' : ''}`} style={{ left: h.x, top: h.y, width: h.w, height: h.h }} />)}
    </div>
    <div
      ref={box} className={`pdf-text-layer${active ? ' active' : ''}${editing ? ' edit' : ''}`} aria-hidden="true"
      style={{ transform: textLayerTransform(view, vp) }}
      onPointerDown={(e) => {
        if (editing) { if (e.button === 0 && !annotationAt?.(e.clientX, e.clientY)) e.stopPropagation(); return; }
        if (e.button === 0 && box.current) { box.current.dataset.selecting = '1'; setPill(null); }
      }}
      onClick={(e) => {
        if (!editing || e.button !== 0 || !onEditLine || annotationAt?.(e.clientX, e.clientY)) return;
        e.stopPropagation();
        onEditLine(pdfLineAtPoint(e.clientX, e.clientY, e.target));
      }}
    />
    {pill && onEditLine && (
      <div className="pdf-sel-bar" style={{ left: pill.x, top: pill.y }} onPointerDown={(e) => { e.stopPropagation(); e.preventDefault(); }} onMouseDown={(e) => e.preventDefault()}
        onDoubleClick={(e) => e.stopPropagation()}>
        <button type="button" className="text-copy primary" onClick={() => { const s = selectionStart(); if (s) onEditLine(pdfLineAt(s.span, s.offset)); }}>{t('Edit text')}<kbd>↩</kbd></button>
        {onAddLink && <button type="button" className="text-copy" onClick={() => { const b = selectedPdfBoxes(); if (b.length) onAddLink(b); }}>{t('Add link…')}</button>}
        <button type="button" className="text-copy" onClick={() => setCopied(copyPdfText())}>{copied ? t('Copied') : t('Copy text')}{!copied && <kbd>⌘C</kbd>}</button>
      </div>
    )}
  </>);
}
