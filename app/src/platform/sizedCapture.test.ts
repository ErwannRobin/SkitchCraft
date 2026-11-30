import { describe, expect, it } from 'vitest';
import { MAX_SIDE, SIZE_PRESETS, loadChoice, orientationOf, oriented, parseSide, saveChoice } from './sizedCapture';

describe('capture sized window', () => {
  it('takes whole sides in range only', () => {
    expect(parseSide(' 1280 ')).toBe(1280);
    expect(parseSide('0')).toBeNull();
    expect(parseSide(String(MAX_SIDE + 1))).toBeNull();
    expect(parseSide('12.5')).toBeNull();
    expect(parseSide('')).toBeNull();
    expect(parseSide('-4')).toBeNull();
  });

  it('offers valid presets, Retina 15" included', () => {
    expect(SIZE_PRESETS).toContainEqual({ w: 2880, h: 1800 });
    for (const p of SIZE_PRESETS) expect([parseSide(String(p.w)), parseSide(String(p.h))]).toEqual([p.w, p.h]);
  });

  it('turns a size to landscape or portrait', () => {
    expect(orientationOf(1280, 720)).toBe('landscape');
    expect(orientationOf(720, 1280)).toBe('portrait');
    expect(orientationOf(800, 800)).toBeNull();
    expect(oriented({ w: 1280, h: 720 }, 'portrait')).toEqual({ w: 720, h: 1280 });
    expect(oriented({ w: 1280, h: 720 }, 'landscape')).toEqual({ w: 1280, h: 720 });
    expect(oriented({ w: 720, h: 1280 }, 'landscape')).toEqual({ w: 1280, h: 720 });
    expect(oriented({ w: 800, h: 800 }, 'portrait')).toEqual({ w: 800, h: 800 });
  });

  it('keeps the last choice and ignores bad stored values', () => {
    const store = new Map<string, string>();
    const s = { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => { store.set(k, v); } };
    expect(loadChoice(s)).toEqual({ width: 1280, height: 800, restore: true });
    saveChoice({ width: 1920, height: 1080, restore: false }, s);
    expect(loadChoice(s)).toEqual({ width: 1920, height: 1080, restore: false });
    store.set('sc.sizedCapture', '{"width": 0, "height": "x", "restore": 3}');
    expect(loadChoice(s)).toEqual({ width: 1280, height: 800, restore: true });
    store.set('sc.sizedCapture', 'not json');
    expect(loadChoice(s)).toEqual({ width: 1280, height: 800, restore: true });
    expect(loadChoice(null)).toEqual({ width: 1280, height: 800, restore: true });
  });
});
