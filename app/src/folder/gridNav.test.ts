import { describe, expect, it } from 'vitest';
import { isNavKey, navigate } from './gridNav';
import type { NavKey } from './gridNav';

// 10 items, 4 columns: rows are 0-3, 4-7, 8-9.
const s = (index: number | null, over: Partial<{ count: number; cols: number; pageRows: number }> = {}) =>
  ({ index, count: 10, cols: 4, pageRows: 2, ...over });
const go = (i: number | null, k: NavKey, o = {}) => navigate(s(i, o), k);

describe('navigate', () => {
  it('moves left and right, stopping at the ends', () => {
    expect(go(5, 'ArrowRight')).toBe(6);
    expect(go(5, 'ArrowLeft')).toBe(4);
    expect(go(0, 'ArrowLeft')).toBe(0);
    expect(go(9, 'ArrowRight')).toBe(9);
  });
  it('moves a row up and down', () => {
    expect(go(5, 'ArrowDown')).toBe(9);
    expect(go(5, 'ArrowUp')).toBe(1);
  });
  it('stays on the first row for Up and the last row for Down', () => {
    expect(go(2, 'ArrowUp')).toBe(2);
    expect(go(9, 'ArrowDown')).toBe(9);
    expect(go(8, 'ArrowDown')).toBe(8);
  });
  it('lands on the last item when the row below is short', () => {
    expect(go(2, 'PageDown', { pageRows: 1 })).toBe(6);
    expect(go(7, 'ArrowDown')).toBe(9);
  });
  it('pages by rows and clamps at the edges', () => {
    expect(go(1, 'PageDown')).toBe(9);
    expect(go(1, 'PageDown', { count: 40, pageRows: 2 })).toBe(9);
    expect(go(9, 'PageUp')).toBe(1);
    expect(go(5, 'PageUp')).toBe(1);
    expect(go(2, 'PageUp')).toBe(2);
  });
  it('Home and End jump to the first and last item', () => {
    expect(go(5, 'Home')).toBe(0);
    expect(go(5, 'End')).toBe(9);
  });
  it('handles empty, single-item and single-column grids', () => {
    expect(go(null, 'ArrowDown', { count: 0 })).toBeNull();
    expect(go(0, 'End', { count: 1 })).toBe(0);
    expect(go(0, 'ArrowDown', { count: 1 })).toBe(0);
    expect(go(3, 'ArrowDown', { cols: 1 })).toBe(4);
    expect(go(3, 'ArrowUp', { cols: 1 })).toBe(2);
    expect(go(9, 'ArrowDown', { cols: 1 })).toBe(9);
  });
  it('starts from an edge when nothing is focused', () => {
    expect(go(null, 'ArrowRight')).toBe(0);
    expect(go(null, 'Home')).toBe(0);
    expect(go(null, 'End')).toBe(9);
  });
  it('clamps a stale out-of-range index', () => {
    expect(go(50, 'ArrowLeft')).toBe(8);
  });
  it('recognises navigation keys', () => {
    expect(isNavKey('PageUp')).toBe(true);
    expect(isNavKey('Enter')).toBe(false);
  });
});
