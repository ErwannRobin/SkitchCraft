import { describe, expect, it } from 'vitest';
import {
  GRID_GAP, GRID_PAD, THUMB_MAX, THUMB_MIN, anchorScrollTop, centerScrollTop, clampThumbSize, computeLayout, pageRows, revealScrollTop, rowTop, visibleRange,
} from './gridLayout';

describe('computeLayout', () => {
  it('fits columns for the width and stretches cells to fill', () => {
    const l = computeLayout(1000, 100, 50);
    const avail = 1000 - 2 * GRID_PAD;
    expect(l.cols).toBe(Math.floor((avail + GRID_GAP) / (100 + GRID_GAP)));
    expect(l.cols * l.cellW + (l.cols - 1) * GRID_GAP).toBeLessThanOrEqual(avail);
    expect(l.cellW).toBeGreaterThanOrEqual(100);
    expect(l.rows).toBe(Math.ceil(50 / l.cols));
    expect(l.rowH).toBe(l.cellH + GRID_GAP);
    expect(l.totalHeight).toBe(2 * GRID_PAD + l.rows * l.rowH - GRID_GAP);
  });
  it('always has at least one column, even when unmeasured or narrow', () => {
    expect(computeLayout(0, 128, 10).cols).toBe(1);
    expect(computeLayout(50, 256, 10).cols).toBe(1);
  });
  it('has zero height with no items', () => {
    const l = computeLayout(800, 128, 0);
    expect(l.rows).toBe(0);
    expect(l.totalHeight).toBe(0);
  });
  it('clamps the thumbnail size', () => {
    expect(clampThumbSize(10)).toBe(THUMB_MIN);
    expect(clampThumbSize(999)).toBe(THUMB_MAX);
    expect(clampThumbSize(Number.NaN)).toBe(THUMB_MIN);
    expect(computeLayout(800, 10, 5).cellW).toBe(computeLayout(800, THUMB_MIN, 5).cellW);
  });
});

describe('visibleRange', () => {
  const l = computeLayout(1000, 128, 10_000);
  it('returns an empty range with no items or no viewport', () => {
    expect(visibleRange(0, 600, computeLayout(1000, 128, 0), 0).last).toBe(-1);
    expect(visibleRange(0, 0, l, 10_000).last).toBe(-1);
  });
  it('starts at row 0 with one overscan row below', () => {
    const r = visibleRange(0, 600, l, 10_000);
    expect(r.firstRow).toBe(0);
    expect(r.first).toBe(0);
    const lastVisible = Math.floor((600 - l.pad) / l.rowH);
    expect(r.lastRow).toBe(lastVisible + 1);
    expect(r.last).toBe((r.lastRow + 1) * l.cols - 1);
  });
  it('renders only a small window for 10 000 entries', () => {
    const r = visibleRange(l.totalHeight / 2, 600, l, 10_000);
    expect(r.last - r.first + 1).toBeLessThan(l.cols * 10);
    expect(r.first % l.cols).toBe(0);
    expect(rowTop(l, r.firstRow)).toBeLessThanOrEqual(l.totalHeight / 2);
  });
  it('clamps at the end and handles a partial last row', () => {
    const small = computeLayout(1000, 128, 23);
    const r = visibleRange(1e9, 600, small, 23);
    expect(r.lastRow).toBe(small.rows - 1);
    expect(r.last).toBe(22);
    expect(r.firstRow).toBeLessThanOrEqual(r.lastRow);
  });
  it('tolerates a negative scroll (overscroll bounce)', () => {
    expect(visibleRange(-50, 600, l, 10_000).firstRow).toBe(0);
  });
});

describe('scroll helpers', () => {
  const l = computeLayout(1000, 128, 1000);
  const vh = 500;
  it('does not move when the item is already visible', () => {
    expect(revealScrollTop(0, l, 0, vh)).toBe(0);
  });
  it('scrolls down just enough to reveal a lower row', () => {
    const idx = l.cols * 10;
    const t = revealScrollTop(idx, l, 0, vh);
    expect(t + vh).toBe(rowTop(l, 10) + l.cellH + l.pad);
  });
  it('scrolls up to reveal a row above the viewport', () => {
    const t = revealScrollTop(l.cols * 2, l, 5000, vh);
    expect(t).toBe(rowTop(l, 2) - l.pad);
  });
  it('clamps to the content bounds', () => {
    expect(revealScrollTop(999, l, 0, vh)).toBe(l.totalHeight - vh);
    expect(centerScrollTop(0, l, vh)).toBe(0);
    expect(centerScrollTop(999, l, vh)).toBe(l.totalHeight - vh);
  });
  it('centres a middle row', () => {
    const idx = l.cols * 20;
    expect(centerScrollTop(idx, l, vh)).toBeCloseTo(rowTop(l, 20) + l.cellH / 2 - vh / 2, 5);
  });
  it('keeps the top item after a column change', () => {
    const prev = computeLayout(1000, 128, 1000), next = computeLayout(1000, 256, 1000);
    const topItem = prev.cols * 12;
    const t = anchorScrollTop(rowTop(prev, 12), prev, next, vh);
    expect(Math.floor(topItem / next.cols)).toBe(Math.round(t / next.rowH));
  });
  it('pageRows is at least one', () => {
    expect(pageRows(10, l)).toBe(1);
    expect(pageRows(1000, l)).toBeGreaterThan(1);
  });
});
