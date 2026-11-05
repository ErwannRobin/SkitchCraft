import { describe, expect, it } from 'vitest';
import { editField, initialFields, parseSize, resizeProblem } from './resize';

const BASE = { width: 400, height: 200 };
const MAX = 100_000_000;

describe('resize fields', () => {
  it('starts at the original size and 100 %', () => {
    expect(initialFields(BASE)).toEqual({ width: '400', height: '200', widthPct: '100', heightPct: '100' });
  });
  it('locked: width drives height and percents', () => {
    const f = editField(initialFields(BASE), 'width', '100', BASE, true);
    expect(f).toEqual({ width: '100', height: '50', widthPct: '25', heightPct: '25' });
  });
  it('locked: percent drives px', () => {
    const f = editField(initialFields(BASE), 'heightPct', '50', BASE, true);
    expect(parseSize(f)).toEqual({ width: 200, height: 100 });
    expect(f.widthPct).toBe('50');
  });
  it('unlocked: dimensions are independent', () => {
    const f = editField(initialFields(BASE), 'width', '100', BASE, false);
    expect(parseSize(f)).toEqual({ width: 100, height: 200 });
    expect(f.widthPct).toBe('25'); expect(f.heightPct).toBe('100');
  });
  it('empty input is kept and reported', () => {
    const f = editField(initialFields(BASE), 'width', '', BASE, true);
    expect(f.width).toBe('');
    expect(resizeProblem(parseSize(f), BASE, MAX)).toMatch(/Enter/);
  });
  it('never locks a side below 1 px', () => {
    const f = editField({ width: '4000', height: '1', widthPct: '100', heightPct: '100' }, 'width', '1', { width: 4000, height: 1 }, true);
    expect(f.height).toBe('1');
  });
});

describe('resizeProblem', () => {
  const p = (w: number | null, h: number | null, max: number | null = MAX) => resizeProblem({ width: w, height: h }, BASE, max);
  it('accepts a valid size', () => { expect(p(100, 50)).toBeNull(); });
  it('rejects out of range and fractional sizes', () => {
    expect(p(0, 10)).toMatch(/between 1 and 65536/);
    expect(p(65_537, 10)).toMatch(/between 1 and 65536/);
    expect(p(10.5, 10)).toMatch(/whole/);
    expect(p(65_536, 1)).toBeNull();
  });
  it('rejects over maxPixels', () => {
    expect(p(20_000, 20_000)).toMatch(/limit/);
    expect(p(20_000, 20_000, null)).toBeNull();
  });
  it('flags an unchanged size', () => { expect(p(400, 200)).toMatch(/unchanged/); });
});
