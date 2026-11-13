import { useEffect, useRef } from 'react';
import type { PdfDoc } from '../lib/pdf';
import { joinRuns, textLayerTransform, type TextRun } from './pdfText';
import { pdfLineAtPoint, trackPdfSelection, type LineRefusal, type PdfLineHit } from './pdfLine';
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
  /** A click on a line with the Text tool: the line (and where the caret goes), or why it cannot be edited. */
  onEditLine?(line: Promise<PdfLineHit | LineRefusal | null>): void;
}

/**
 * A PDF page's text as pdf.js's own DOM text layer, transparent, exactly over the glyphs: native selection (drag,
 * double-click a word, triple-click a line, shift-click, Select All, Copy). Laid out once per page at the picture's
 * scale; zooming and panning only change its CSS transform.
 */
export function PdfTextLayer({ doc, index, pageScale, view, vp, active, editing, onEditLine }: Props) {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    let live = true, job: { cancel(): void } | null = null;
    void import('../lib/pdf').then(({ layoutPdfText }) => {
      if (!live) return;
      const j = layoutPdfText(doc, index, pageScale, el);
      job = j;
      j.done.catch(() => {});
    });
    return () => { live = false; job?.cancel(); el.replaceChildren(); };
  }, [doc, index, pageScale]);
  useEffect(() => { trackPdfSelection(); }, []);
  // a drag that leaves the text keeps selecting to the end (the `selecting` state lifts the catch-all under the runs)
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const stop = () => { delete el.dataset.selecting; };
    window.addEventListener('pointerup', stop, true);
    window.addEventListener('blur', stop);
    return () => { window.removeEventListener('pointerup', stop, true); window.removeEventListener('blur', stop); };
  }, []);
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
  return (
    <div
      ref={box} className={`pdf-text-layer${active ? ' active' : ''}${editing ? ' edit' : ''}`} aria-hidden="true"
      style={{ transform: textLayerTransform(view, vp) }}
      onPointerDown={(e) => {
        if (editing) { if (e.button === 0) e.stopPropagation(); return; }
        if (e.button === 0 && box.current) box.current.dataset.selecting = '1';
      }}
      onClick={(e) => {
        if (!editing || e.button !== 0 || !onEditLine) return;
        e.stopPropagation();
        onEditLine(pdfLineAtPoint(e.clientX, e.clientY, e.target));
      }}
      // a double-click selects a word (never zooms the picture)
      onDoubleClick={(e) => e.stopPropagation()}
    />
  );
}
