import { describe, expect, it } from 'vitest';
import { findEdits, firstFrom, fold, groupLines, pageLines, searchLines, stepIndex, type FindItem } from './pdfFind';
import { revealView } from './viewport';
import type { Annotation } from '../lib/types';

/** An item of a 12 px line at baseline `y`, set `w` wide. */
const item = (str: string, x: number, y = 100, w = str.length * 6, size = 12): FindItem => ({ str, x, w, baseline: y, size });

describe('fold', () => {
  it('ignores case, accents and ligatures, and collapses white space', () => {
    expect(fold('Éléphant').text).toBe('elephant');
    expect(fold('ﬁnal  \n offer').text).toBe('final offer');
    expect(fold('Straße').text).toBe('straße');
  });
  it('maps every output character back to its source', () => {
    const f = fold('aé  b');
    expect(f.text).toBe('ae b');
    expect(f.starts).toEqual([0, 1, 2, 4]);
    expect(f.ends).toEqual([1, 2, 4, 5]);
  });
});

describe('groupLines', () => {
  it('joins the runs of one line and separates lines, top to bottom', () => {
    const lines = groupLines([item('world', 36, 100), item('Second line', 0, 130), item('Hello', 0, 100)]);
    expect(lines.map((l) => l.text)).toEqual(['Hello world', 'Second line']);
  });
  it('puts a space where runs are apart, none where they touch', () => {
    expect(groupLines([item('foo', 0), item('bar', 18)])[0].text).toBe('foobar');
    expect(groupLines([item('foo', 0), item('bar', 22)])[0].text).toBe('foo bar');
  });
  it('splits a line at a wide gap (another column)', () => {
    expect(groupLines([item('left', 0), item('right', 300)]).map((l) => l.text)).toEqual(['left', 'right']);
  });
});

describe('searchLines', () => {
  const lines = groupLines([item('Café ', 0, 100), item('Crème', 30, 100), item('Brûlée au café', 0, 130)]);
  it('is case- and accent-insensitive', () => {
    expect(searchLines(lines, 'CAFE', 0)).toHaveLength(2);
    expect(searchLines(lines, 'brulee', 0)).toHaveLength(1);
  });
  it('matches across the runs of a line and says which pieces', () => {
    const [m] = searchLines(lines, 'café crème', 3);
    expect(m.page).toBe(3);
    expect(m.parts.map((p) => p.item)).toEqual([0, 1]);
    expect(m.parts[0]).toEqual({ item: 0, from: 0, to: 5 });
    expect(m.parts[1]).toEqual({ item: 1, from: 0, to: 5 });
  });
  it('finds several in one line, never overlapping, and nothing for an empty query', () => {
    expect(searchLines(groupLines([item('aaaa', 0)]), 'aa', 0)).toHaveLength(2);
    expect(searchLines(lines, '  ', 0)).toEqual([]);
  });
  it('does not match across lines', () => {
    expect(searchLines(lines, 'crème brûlée', 0)).toEqual([]);
  });
});

describe('edited lines', () => {
  const items = [item('Old title', 0, 100), item('Keep me', 0, 130)];
  const edit = { box: { x: 0, y: 88, width: 60, height: 16 }, text: 'New headline' };
  it('are searched with their new text, not the old', () => {
    const lines = pageLines(items, [edit]);
    expect(lines.map((l) => l.text)).toEqual(['New headline', 'Keep me']);
    expect(searchLines(lines, 'old', 0)).toEqual([]);
    const [m] = searchLines(lines, 'headline', 0);
    expect(m.box).toEqual(edit.box);
  });
  it('are dropped when emptied (the line is deleted)', () => {
    expect(pageLines(items, [{ ...edit, text: '' }]).map((l) => l.text)).toEqual(['Keep me']);
  });
  it('come from the text annotations that carry a changed line', () => {
    const line = { box: edit.box, baseline: 100, text: 'Old title', family: 'x', bold: false, italic: false, paper: { r: 255, g: 255, b: 255, a: 255 } };
    const base = { kind: 'text', position: { x: 0, y: 90 }, color: { r: 0, g: 0, b: 0, a: 255 }, size: 12, background: null } as const;
    const list: Annotation[] = [
      { ...base, id: 'a', content: 'New headline', line }, { ...base, id: 'b', content: 'Old title', line }, { ...base, id: 'c', content: 'plain note' },
    ];
    expect(findEdits(list)).toEqual([{ box: edit.box, text: 'New headline' }]);
  });
});

describe('stepping', () => {
  it('wraps round both ways', () => {
    expect(stepIndex(2, 3, 1)).toBe(0);
    expect(stepIndex(0, 3, -1)).toBe(2);
    expect(stepIndex(0, 0, 1)).toBe(-1);
  });
  it('starts a search at the page shown', () => {
    const m = (page: number) => ({ page, line: 0, parts: [], box: null });
    expect(firstFrom([m(0), m(1), m(1), m(3)], 1)).toBe(1);
    expect(firstFrom([m(0), m(1)], 5)).toBe(0);
    expect(firstFrom([], 2)).toBe(0);
  });
});

describe('revealView', () => {
  const vp = { width: 800, height: 600 }, v = { scale: 2, cx: 400, cy: 300 };
  it('leaves the view alone when the rect is in sight', () => {
    expect(revealView(v, vp, { x: 380, y: 290, width: 40, height: 20 })).toBeNull();
  });
  it('centres a rect that is out of sight or under the top edge, keeping the zoom', () => {
    const r = revealView(v, vp, { x: 900, y: 700, width: 50, height: 20 })!;
    expect(r).toEqual({ scale: 2, cx: 925, cy: 710 });
    expect(revealView(v, vp, { x: 380, y: 160, width: 40, height: 10 })).not.toBeNull();
  });
});
