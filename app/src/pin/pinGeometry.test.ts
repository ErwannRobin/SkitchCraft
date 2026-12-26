import { describe, expect, it } from 'vitest';
import {
  arrowDelta, clampOpacity, clampScale, closesOnDoubleClick, DRAG_GUARD_MS, isDrag, KEEP, keepReachable, KEY_ZOOM, largestScreen, MAX_ZOOM,
  MIN_OPACITY, percent, pinKeyAction, resizeBox, scaleLimits, sizeAt, stepOpacity, stepScale, wheelFactor, wheelOpacity, wheelScale,
  type Box, type PinKey,
} from './pinGeometry';

const SCREEN: Box = { x: 0, y: 0, w: 1440, h: 900 };
const key = (k: string, extra: Partial<PinKey> = {}): PinKey => ({ key: k, metaKey: false, ctrlKey: false, shiftKey: false, altKey: false, ...extra });

describe('size of a pinned picture', () => {
  const natural = { w: 400, h: 300 };
  const lim = scaleLimits(natural, SCREEN);

  it('goes from a size that can be grabbed to the screen, at most 8 times the picture', () => {
    // 64 px on the long side; the screen allows 3 times (900 / 300)
    expect(lim.min).toBeCloseTo(0.16);
    expect(lim.max).toBeCloseTo(3);
    expect(scaleLimits({ w: 20, h: 20 }, SCREEN)).toEqual({ min: 3.2, max: MAX_ZOOM });
    expect(scaleLimits(natural, null).max).toBe(MAX_ZOOM);
  });
  it('counts the short side of a thin picture, as far as the screen allows', () => {
    // 2000 x 8: the short side wants 2 times, the screen allows 0.72
    const thin = scaleLimits({ w: 2000, h: 8 }, SCREEN);
    expect(thin.max).toBeCloseTo(0.72);
    expect(thin.min).toBe(thin.max);
  });
  it('keeps the ratio at every size', () => {
    for (const s of [lim.min, 0.5, 1, 1.37, lim.max]) {
      const { w, h } = sizeAt(natural, s);
      expect(Math.abs(w / h - 4 / 3)).toBeLessThan(0.02);
    }
    expect(sizeAt(natural, 0.5)).toEqual({ w: 200, h: 150 });
    // never an empty window
    expect(sizeAt({ w: 2000, h: 2 }, 0.1)).toEqual({ w: 200, h: 1 });
  });
  it('the wheel makes it larger (up) or smaller (down), within the limits', () => {
    expect(wheelFactor(-100)).toBeGreaterThan(1);
    expect(wheelFactor(100)).toBeLessThan(1);
    expect(wheelFactor(0)).toBe(1);
    expect(wheelFactor(NaN)).toBe(1);
    // one notch never jumps
    expect(wheelFactor(-10_000)).toBe(1.25);
    expect(wheelFactor(10_000)).toBe(0.8);
    // a pinch sends small steps that count more
    expect(wheelFactor(-10, true)).toBeGreaterThan(wheelFactor(-10));
    expect(wheelScale(1, -100, lim)).toBeCloseTo(Math.exp(0.2));
    expect(wheelScale(lim.max, -100, lim)).toBe(lim.max);
    expect(wheelScale(lim.min, 100, lim)).toBe(lim.min);
    // up then down by the same amount comes back
    expect(wheelScale(wheelScale(1, -50, lim), 50, lim)).toBeCloseTo(1);
  });
  it('+ and − step it, within the limits', () => {
    expect(stepScale(1, 1, lim)).toBeCloseTo(KEY_ZOOM);
    expect(stepScale(1, -1, lim)).toBeCloseTo(1 / KEY_ZOOM);
    expect(stepScale(stepScale(1, 1, lim), -1, lim)).toBeCloseTo(1);
    expect(stepScale(lim.max, 1, lim)).toBe(lim.max);
    expect(stepScale(lim.min, -1, lim)).toBe(lim.min);
    expect(clampScale(100, lim)).toBe(lim.max);
    expect(clampScale(0, lim)).toBe(lim.min);
  });
  it('resizes around its centre', () => {
    expect(resizeBox({ x: 100, y: 100, w: 400, h: 300 }, { w: 200, h: 150 })).toEqual({ x: 200, y: 175, w: 200, h: 150 });
    expect(resizeBox({ x: 100, y: 100, w: 400, h: 300 }, { w: 800, h: 600 })).toEqual({ x: -100, y: -50, w: 800, h: 600 });
  });
});

describe('place of a pinned picture', () => {
  const left: Box = { x: -1920, y: 0, w: 1920, h: 1080 };

  it('arrow keys move it, further with Shift', () => {
    expect(arrowDelta('ArrowLeft', false)).toEqual({ dx: -10, dy: 0 });
    expect(arrowDelta('ArrowDown', true)).toEqual({ dx: 0, dy: 50 });
    expect(arrowDelta('ArrowUp', false)).toEqual({ dx: 0, dy: -10 });
    expect(arrowDelta('ArrowRight', true)).toEqual({ dx: 50, dy: 0 });
    expect(arrowDelta('a', false)).toBeNull();
  });
  it('stays where it is when enough of it is on a screen', () => {
    const b: Box = { x: 1400, y: 880, w: 400, h: 300 };
    expect(keepReachable({ x: 100, y: 100, w: 400, h: 300 }, [SCREEN])).toEqual({ x: 100, y: 100, w: 400, h: 300 });
    // partly out is fine
    expect(keepReachable({ ...b, x: 1300, y: 800 }, [SCREEN])).toEqual({ ...b, x: 1300, y: 800 });
  });
  it('comes back when it would leave every screen', () => {
    expect(keepReachable({ x: 3000, y: 100, w: 400, h: 300 }, [SCREEN])).toEqual({ x: 1440 - KEEP, y: 100, w: 400, h: 300 });
    expect(keepReachable({ x: -900, y: -900, w: 400, h: 300 }, [SCREEN])).toEqual({ x: KEEP - 400, y: KEEP - 300, w: 400, h: 300 });
    // a pin smaller than the margin stays whole
    expect(keepReachable({ x: 5000, y: 5000, w: 20, h: 20 }, [SCREEN])).toEqual({ x: 1420, y: 880, w: 20, h: 20 });
  });
  it('can go to another screen, and is brought to the nearest one', () => {
    const onLeft: Box = { x: -1000, y: 200, w: 400, h: 300 };
    expect(keepReachable(onLeft, [SCREEN, left])).toEqual(onLeft);
    expect(keepReachable({ x: 700, y: 2000, w: 400, h: 300 }, [left, SCREEN])).toEqual({ x: 700, y: 900 - KEEP, w: 400, h: 300 });
    // the taller screen on the left is nearer from here
    expect(keepReachable({ x: 100, y: 2000, w: 400, h: 300 }, [left, SCREEN])).toEqual({ x: -KEEP, y: 1080 - KEEP, w: 400, h: 300 });
    // no screen known: nothing to do
    expect(keepReachable(onLeft, [])).toEqual(onLeft);
  });
  it('finds the largest screen', () => {
    expect(largestScreen([SCREEN, left])).toBe(left);
    expect(largestScreen([])).toBeNull();
  });
});

describe('opacity of a pinned picture', () => {
  it('moves on 10 % steps and stays visible', () => {
    expect(stepOpacity(1, -1)).toBeCloseTo(0.9);
    expect(stepOpacity(0.9, 1)).toBe(1);
    expect(stepOpacity(1, 1)).toBe(1);
    expect(stepOpacity(0.3, -1)).toBeCloseTo(MIN_OPACITY);
    expect(stepOpacity(MIN_OPACITY, -1)).toBe(MIN_OPACITY);
    // from a value between two steps (a menu choice, the wheel) it goes to the next step
    expect(stepOpacity(0.75, 1)).toBeCloseTo(0.8);
    expect(stepOpacity(0.75, -1)).toBeCloseTo(0.7);
    expect(stepOpacity(0.25, -1)).toBeCloseTo(MIN_OPACITY);
  });
  it('clamps', () => {
    expect(clampOpacity(2)).toBe(1);
    expect(clampOpacity(0)).toBe(MIN_OPACITY);
    expect(clampOpacity(NaN)).toBe(1);
    expect(percent(0.75)).toBe(75);
  });
  it('the wheel with Alt fades it: up is more opaque', () => {
    expect(wheelOpacity(0.5, 100)).toBeCloseTo(0.3);
    expect(wheelOpacity(0.5, -100)).toBeCloseTo(0.7);
    expect(wheelOpacity(0.5, 10_000)).toBe(MIN_OPACITY);
    expect(wheelOpacity(0.5, -10_000)).toBe(1);
    // small trackpad steps add up
    expect(wheelOpacity(wheelOpacity(0.5, 2), 2)).toBeCloseTo(0.492);
  });
});

describe('drag and double-click', () => {
  it('a small move is still a click', () => {
    expect(isDrag(2, 2)).toBe(false);
    expect(isDrag(4, 0)).toBe(true);
    expect(isDrag(-3, -3)).toBe(true);
  });
  it('a double-click closes, but not the one that ends a drag', () => {
    expect(closesOnDoubleClick(1000, null)).toBe(true);
    expect(closesOnDoubleClick(1000, 900)).toBe(false);
    expect(closesOnDoubleClick(1000 + DRAG_GUARD_MS, 1000)).toBe(false);
    expect(closesOnDoubleClick(1001 + DRAG_GUARD_MS, 1000)).toBe(true);
  });
});

describe('keys of a pin window', () => {
  it('every mouse gesture has a key', () => {
    expect(pinKeyAction(key('Escape'))).toEqual({ kind: 'close' });
    expect(pinKeyAction(key('+', { shiftKey: true }))).toEqual({ kind: 'zoom', dir: 1 });
    expect(pinKeyAction(key('='))).toEqual({ kind: 'zoom', dir: 1 });
    expect(pinKeyAction(key('-'))).toEqual({ kind: 'zoom', dir: -1 });
    expect(pinKeyAction(key('1'))).toEqual({ kind: 'actualSize' });
    expect(pinKeyAction(key(']'))).toEqual({ kind: 'opacity', dir: 1 });
    expect(pinKeyAction(key('['))).toEqual({ kind: 'opacity', dir: -1 });
    expect(pinKeyAction(key('ArrowLeft'))).toEqual({ kind: 'move', dx: -10, dy: 0 });
    expect(pinKeyAction(key('ArrowDown', { shiftKey: true }))).toEqual({ kind: 'move', dx: 0, dy: 50 });
  });
  it('the menu opens from the keyboard', () => {
    expect(pinKeyAction(key('ContextMenu'))).toEqual({ kind: 'menu' });
    expect(pinKeyAction(key('F10', { shiftKey: true }))).toEqual({ kind: 'menu' });
    expect(pinKeyAction(key('m'))).toEqual({ kind: 'menu' });
    expect(pinKeyAction(key('F10'))).toBeNull();
  });
  it('copy, save and close use the usual chords, with ⌘ or Ctrl', () => {
    expect(pinKeyAction(key('c', { metaKey: true }))).toEqual({ kind: 'copy' });
    expect(pinKeyAction(key('S', { ctrlKey: true }))).toEqual({ kind: 'save' });
    expect(pinKeyAction(key('w', { metaKey: true }))).toEqual({ kind: 'close' });
    // other chords are not the pin's
    expect(pinKeyAction(key('s', { metaKey: true, shiftKey: true }))).toBeNull();
    expect(pinKeyAction(key('z', { metaKey: true }))).toBeNull();
    expect(pinKeyAction(key('ArrowLeft', { metaKey: true }))).toBeNull();
    expect(pinKeyAction(key('[', { altKey: true }))).toBeNull();
  });
  it('leaves Tab, Space and Enter to the buttons', () => {
    for (const k of ['Tab', ' ', 'Enter', 'a']) expect(pinKeyAction(key(k))).toBeNull();
  });
});
