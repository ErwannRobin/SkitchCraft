import { describe, expect, it } from 'vitest';
import { cutsVideo, dragTrim, keptRange, MIN_KEEP, savedLength } from './VideoUnderlay';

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

describe('trim marks and speed', () => {
  it('drops marks at the ends of the video', () => {
    expect(keptRange({ start: 0, end: 10 }, 10)).toBeNull();
    expect(keptRange({ start: 0.005, end: 9.995 }, 10)).toBeNull();
    expect(keptRange({ start: 1, end: 10 }, 10)).toEqual({ start: 1, end: 10 });
    expect(keptRange({ start: 0, end: 8 }, 10)).toEqual({ start: 0, end: 8 });
  });
  it('changes the video only with marks or another speed', () => {
    expect(cutsVideo(undefined)).toBe(false);
    expect(cutsVideo({ range: null, speed: 1 })).toBe(false);
    expect(cutsVideo({ range: null, speed: 2 })).toBe(true);
    expect(cutsVideo({ range: { start: 1, end: 3 }, speed: 1 })).toBe(true);
  });
  it('gives the length of the saved video', () => {
    expect(savedLength(null, 10, 1)).toBe(10);
    expect(savedLength({ start: 2, end: 6 }, 10, 2)).toBe(2);
    expect(savedLength(null, 10, 0.5)).toBe(20);
  });
});
