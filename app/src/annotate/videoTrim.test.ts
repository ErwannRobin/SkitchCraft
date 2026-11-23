import { describe, expect, it } from 'vitest';
import { dragTrim, MIN_KEEP } from './VideoUnderlay';

describe('dragTrim', () => {
  const all = { start: 0, end: 10 };
  it('moves the dragged end only', () => {
    expect(dragTrim(all, 'start', 2.5, 10)).toEqual({ start: 2.5, end: 10 });
    expect(dragTrim(all, 'end', 7, 10)).toEqual({ start: 0, end: 7 });
  });
  it('stays inside the video', () => {
    expect(dragTrim(all, 'start', -3, 10).start).toBe(0);
    expect(dragTrim(all, 'end', 12, 10).end).toBe(10);
  });
  it('always keeps a short piece', () => {
    expect(dragTrim({ start: 0, end: 4 }, 'start', 9, 10)).toEqual({ start: 4 - MIN_KEEP, end: 4 });
    expect(dragTrim({ start: 3, end: 10 }, 'end', 1, 10)).toEqual({ start: 3, end: 3 + MIN_KEEP });
  });
});
