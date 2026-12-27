import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  addCustomColor, CUSTOM_COLORS_KEY, formatHex, getCustomColors, hsvToRgb, parseHex, resetCustomColors, rgbToHsv, sameColor, subscribeCustomColors,
} from './color';

const store = new Map<string, string>();
vi.stubGlobal('localStorage', {
  getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => { store.set(k, v); },
  removeItem: (k: string) => { store.delete(k); }, clear: () => store.clear(),
});

const c = (r: number, g: number, b: number, a = 255) => ({ r, g, b, a });

describe('hex', () => {
  it('parses #rrggbb, #rgb, any case, with or without #', () => {
    expect(parseHex('#FF8000')).toEqual(c(255, 128, 0));
    expect(parseHex('ff8000')).toEqual(c(255, 128, 0));
    expect(parseHex('#f80')).toEqual(c(255, 136, 0));
    expect(parseHex('  #AbC ')).toEqual(c(170, 187, 204));
  });
  it('rejects anything else', () => {
    for (const bad of ['', '#', '#12', '#1234', '#12345', '#1234567', '#ggg', 'red', '#ff80008']) expect(parseHex(bad)).toBeNull();
  });
  it('formats lower-case six digits and clamps', () => {
    expect(formatHex(c(255, 0, 10))).toBe('#ff000a');
    expect(formatHex(c(300, -4, 15.4))).toBe('#ff000f');
    expect(parseHex(formatHex(c(1, 2, 3)))).toEqual(c(1, 2, 3));
  });
});

describe('hsv', () => {
  it('converts the primaries and grays', () => {
    expect(rgbToHsv(c(255, 0, 0))).toEqual({ h: 0, s: 1, v: 1 });
    expect(rgbToHsv(c(0, 255, 0)).h).toBe(120);
    expect(rgbToHsv(c(0, 0, 255)).h).toBe(240);
    expect(rgbToHsv(c(0, 0, 0))).toEqual({ h: 0, s: 0, v: 0 });
    expect(rgbToHsv(c(128, 128, 128)).s).toBe(0);
    expect(hsvToRgb({ h: 60, s: 1, v: 1 })).toEqual(c(255, 255, 0));
    expect(hsvToRgb({ h: 360, s: 1, v: 1 })).toEqual(c(255, 0, 0));
    expect(hsvToRgb({ h: -120, s: 1, v: 1 })).toEqual(c(0, 0, 255));
    expect(hsvToRgb({ h: 10, s: 0, v: 0.5 })).toEqual(c(128, 128, 128));
  });
  it('round-trips every 17th color', () => {
    for (let r = 0; r < 256; r += 17) for (let g = 0; g < 256; g += 17) for (let b = 0; b < 256; b += 17) {
      expect(hsvToRgb(rgbToHsv(c(r, g, b)))).toEqual(c(r, g, b));
    }
  });
});

describe('sameColor', () => {
  it('compares all four channels and tolerates null', () => {
    expect(sameColor(c(1, 2, 3), c(1, 2, 3))).toBe(true);
    expect(sameColor(c(1, 2, 3), c(1, 2, 3, 0))).toBe(false);
    expect(sameColor(null, c(1, 2, 3))).toBe(false);
    expect(sameColor(undefined, null)).toBe(false);
  });
});

describe('custom colors', () => {
  beforeEach(() => { localStorage.clear(); resetCustomColors(); });
  it('starts empty and ignores a corrupt store', () => {
    expect(getCustomColors()).toEqual([]);
    localStorage.setItem(CUSTOM_COLORS_KEY, '{"nope":1}'); resetCustomColors();
    expect(getCustomColors()).toEqual([]);
  });
  it('keeps the most recent first, de-duplicated, at most 8', () => {
    for (let i = 0; i < 10; i++) addCustomColor(c(i, 0, 0));
    const list = getCustomColors();
    expect(list).toHaveLength(8);
    expect(list[0]).toEqual(c(9, 0, 0));
    addCustomColor(c(5, 0, 0));
    expect(getCustomColors()[0]).toEqual(c(5, 0, 0));
    expect(getCustomColors().filter((x) => sameColor(x, c(5, 0, 0)))).toHaveLength(1);
    expect(getCustomColors()).toHaveLength(8);
  });
  it('persists as hex strings and reloads them', () => {
    addCustomColor(c(255, 0, 0)); addCustomColor(c(0, 0, 255));
    expect(JSON.parse(localStorage.getItem(CUSTOM_COLORS_KEY)!)).toEqual(['#0000ff', '#ff0000']);
    resetCustomColors();
    expect(getCustomColors()).toEqual([c(0, 0, 255), c(255, 0, 0)]);
  });
  it('notifies subscribers and changes identity only on change', () => {
    const fn = vi.fn();
    const off = subscribeCustomColors(fn);
    const before = getCustomColors();
    expect(getCustomColors()).toBe(before);
    addCustomColor(c(1, 1, 1));
    expect(fn).toHaveBeenCalledTimes(1);
    expect(getCustomColors()).not.toBe(before);
    off(); addCustomColor(c(2, 2, 2));
    expect(fn).toHaveBeenCalledTimes(1);
  });
});
