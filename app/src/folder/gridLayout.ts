// Grid layout math for GridView: columns, row geometry, visible range, scroll reveal. Pure.

export const THUMB_MIN = 96;
export const THUMB_MAX = 256;
export const GRID_PAD = 12;
export const GRID_GAP = 10;
/** Caption strip under each thumbnail. */
export const CAPTION_H = 22;
/** Thumbnail box aspect (height / width). */
export const THUMB_ASPECT = 0.75;

export interface GridLayout {
  cols: number; rows: number;
  cellW: number; cellH: number;
  /** Distance between row tops (cell height + gap). */
  rowH: number;
  pad: number; gap: number;
  /** Scrollable content height. */
  totalHeight: number;
}

export interface VisibleRange {
  firstRow: number; lastRow: number;
  /** Item index range, inclusive; first > last when empty. */
  first: number; last: number;
}

export function clampThumbSize(px: number): number {
  if (!Number.isFinite(px)) return THUMB_MIN;
  return Math.min(THUMB_MAX, Math.max(THUMB_MIN, Math.round(px)));
}

/** Columns fit at the requested thumbnail size; cells stretch a little to fill the width. */
export function computeLayout(width: number, size: number, count: number, pad = GRID_PAD, gap = GRID_GAP): GridLayout {
  const s = clampThumbSize(size);
  const avail = Math.max(0, width - 2 * pad);
  const cols = Math.max(1, Math.floor((avail + gap) / (s + gap)));
  const n = Math.max(0, count);
  const cellW = Math.max(1, Math.floor((avail - gap * (cols - 1)) / cols)) || s;
  const cellH = Math.round(cellW * THUMB_ASPECT) + CAPTION_H;
  const rowH = cellH + gap;
  const rows = Math.ceil(n / cols);
  return { cols, rows, cellW, cellH, rowH, pad, gap, totalHeight: rows === 0 ? 0 : 2 * pad + rows * rowH - gap };
}

export function rowTop(l: GridLayout, row: number): number { return l.pad + row * l.rowH; }

/** Rows (and item indices) to render for a scroll position, with `overscanRows` extra rows each side. */
export function visibleRange(scrollTop: number, viewportH: number, l: GridLayout, count: number, overscanRows = 1): VisibleRange {
  if (count <= 0 || l.rows === 0 || viewportH <= 0) return { firstRow: 0, lastRow: -1, first: 0, last: -1 };
  const top = Math.max(0, scrollTop) - l.pad;
  const firstVisible = Math.floor(top / l.rowH);
  const lastVisible = Math.floor((top + viewportH) / l.rowH);
  const firstRow = Math.min(l.rows - 1, Math.max(0, firstVisible - overscanRows));
  const lastRow = Math.min(l.rows - 1, Math.max(firstRow, lastVisible + overscanRows));
  return { firstRow, lastRow, first: firstRow * l.cols, last: Math.min(count - 1, (lastRow + 1) * l.cols - 1) };
}

function clampScroll(t: number, l: GridLayout, viewportH: number): number {
  return Math.min(Math.max(0, l.totalHeight - viewportH), Math.max(0, t));
}

/** Smallest scroll change that brings `index` fully into view (unchanged when already visible). */
export function revealScrollTop(index: number, l: GridLayout, scrollTop: number, viewportH: number): number {
  const row = Math.floor(index / l.cols);
  const top = rowTop(l, row), bottom = top + l.cellH;
  let t = scrollTop;
  if (top - l.gap < t) t = top - l.pad;
  else if (bottom + l.pad > t + viewportH) t = bottom + l.pad - viewportH;
  return clampScroll(t, l, viewportH);
}

/** Scroll position that centres `index`'s row. */
export function centerScrollTop(index: number, l: GridLayout, viewportH: number): number {
  const row = Math.floor(index / l.cols);
  return clampScroll(rowTop(l, row) + l.cellH / 2 - viewportH / 2, l, viewportH);
}

/** Scroll position that keeps the first visible item at the top after a layout change. */
export function anchorScrollTop(scrollTop: number, prev: GridLayout, next: GridLayout, viewportH: number): number {
  const prevRow = Math.max(0, Math.floor((scrollTop - prev.pad) / prev.rowH));
  const item = prevRow * prev.cols;
  const row = Math.floor(item / next.cols);
  return clampScroll(row * next.rowH, next, viewportH);
}

/** Rows that fit fully in the viewport (at least 1): the PageUp/PageDown step. */
export function pageRows(viewportH: number, l: GridLayout): number {
  return Math.max(1, Math.floor((viewportH - l.pad) / l.rowH));
}
