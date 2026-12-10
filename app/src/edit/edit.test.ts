import { describe, expect, it } from 'vitest';
import type { Quad } from '../lib/types';
import { commandDisabledReason, IMAGE_COMMANDS } from './commands';
import { mockEditDims } from './editDims';
import { clampMargins, defaultEyeRadius, extendedRect, extendPreset, extendProblem, hitEye, insetQuad, isConvexQuad, orderQuad, perspectiveSize } from './geometry';

describe('extend presets', () => {
  it('adds a percentage on every side', () => {
    expect(extendPreset('pct10', { width: 1000, height: 500 })).toEqual({ left: 100, right: 100, top: 50, bottom: 50 });
    expect(extendPreset('pct25', { width: 1000, height: 400 })).toEqual({ left: 250, right: 250, top: 100, bottom: 100 });
  });
  it('makes a square canvas by growing the short side', () => {
    const m = extendPreset('square', { width: 1000, height: 601 });
    expect(m).toEqual({ left: 0, right: 0, top: 199, bottom: 200 });
  });
  it('makes a 16:9 canvas without cropping', () => {
    const m = extendPreset('wide', { width: 1000, height: 1000 });
    expect(m.left + m.right).toBe(778); // ceil(1000*16/9) - 1000
    expect(m.top + m.bottom).toBe(0);
    const tall = extendPreset('wide', { width: 1920, height: 1080 });
    expect(tall).toEqual({ left: 0, right: 0, top: 0, bottom: 0 });
  });
  it('clamps margins to whole numbers within 2x the side', () => {
    expect(clampMargins({ left: -5, right: 99999, top: 2.6, bottom: NaN }, { width: 100, height: 50 })).toEqual({ left: 0, right: 200, top: 3, bottom: 0 });
  });
  it('reports the new canvas rect and problems', () => {
    expect(extendedRect({ left: 10, top: 20, right: 30, bottom: 40 }, { width: 100, height: 100 })).toEqual({ x: -10, y: -20, width: 140, height: 160 });
    expect(extendProblem({ left: 0, top: 0, right: 0, bottom: 0 }, { width: 10, height: 10 }, 1e9)).not.toBeNull();
    expect(extendProblem({ left: 10, top: 0, right: 0, bottom: 0 }, { width: 10, height: 10 }, 100)).not.toBeNull();
    expect(extendProblem({ left: 10, top: 0, right: 0, bottom: 0 }, { width: 10, height: 10 }, 1e9)).toBeNull();
  });
});

describe('quad helpers', () => {
  const sq: Quad = [{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 10 }, { x: 0, y: 10 }];
  it('orders corners TL, TR, BR, BL', () => {
    expect(orderQuad([sq[2], sq[0], sq[3], sq[1]])).toEqual(sq);
  });
  it('detects convexity', () => {
    expect(isConvexQuad(sq)).toBe(true);
    expect(isConvexQuad([sq[0], sq[1], { x: 5, y: 2 }, sq[3]])).toBe(false);
    expect(isConvexQuad([sq[0], sq[2], sq[1], sq[3]])).toBe(false);
    expect(isConvexQuad([sq[0], sq[1], { x: 20, y: 0 }, sq[3]])).toBe(false);
  });
  it('insets by 5% and sizes the perspective output', () => {
    const q = insetQuad({ width: 200, height: 100 });
    expect(q[0]).toEqual({ x: 10, y: 5 });
    expect(q[2]).toEqual({ x: 190, y: 95 });
    expect(perspectiveSize(q)).toEqual({ width: 180, height: 90 });
  });
});

describe('red eye helpers', () => {
  it('uses the larger of 6 px and 1.5% as default radius', () => {
    expect(defaultEyeRadius({ width: 100, height: 100 })).toBe(6);
    expect(defaultEyeRadius({ width: 4000, height: 2000 })).toBe(30);
  });
  it('hits the topmost circle', () => {
    const eyes = [{ x: 10, y: 10, radius: 10 }, { x: 15, y: 10, radius: 10 }];
    expect(hitEye(eyes, { x: 12, y: 10 }, 1)).toBe(1);
    expect(hitEye(eyes, { x: 0, y: 10 }, 1)).toBe(0);
    expect(hitEye(eyes, { x: 100, y: 100 }, 1)).toBe(-1);
  });
});

describe('command enabling', () => {
  const caps = { removeBackground: ['flat' as const], maxPixels: 1_000_000 };
  const doc = { width: 500, height: 500 };
  it('requires a document and no running edit', () => {
    expect(commandDisabledReason('crop', { doc: null, busy: false, capabilities: caps })).not.toBeNull();
    expect(commandDisabledReason('crop', { doc, busy: true, capabilities: caps })).not.toBeNull();
    expect(commandDisabledReason('crop', { doc, busy: false, capabilities: null })).toBeNull();
  });
  it('gates background removal on capabilities', () => {
    expect(commandDisabledReason('removeBackground', { doc, busy: false, capabilities: null })).not.toBeNull();
    expect(commandDisabledReason('removeBackground', { doc, busy: false, capabilities: { ...caps, removeBackground: [] } })).not.toBeNull();
    expect(commandDisabledReason('removeBackground', { doc, busy: false, capabilities: caps })).toBeNull();
  });
  it('disables upscale when the result exceeds maxPixels', () => {
    expect(commandDisabledReason('upscale2', { doc, busy: false, capabilities: caps })).toBeNull(); // 1,000,000
    expect(commandDisabledReason('upscale4', { doc, busy: false, capabilities: caps })).not.toBeNull();
  });
  it('lists every command once', () => {
    const ids = IMAGE_COMMANDS.map((c) => c.id);
    expect(new Set(ids).size).toBe(17);
  });
  it('keeps resize, rotate by angle and adjust available (limits are shown in the sheet)', () => {
    for (const c of ['resize', 'rotateAngle', 'adjust'] as const) {
      expect(commandDisabledReason(c, { doc, busy: false, capabilities: caps })).toBeNull();
      expect(commandDisabledReason(c, { doc: null, busy: false, capabilities: caps })).not.toBeNull();
    }
  });
  it('with image layers selected, keeps the commands that apply to them and waits on the others', () => {
    const s = { doc, busy: false, capabilities: caps, layers: 1 };
    for (const c of ['adjust', 'rotateAngle', 'rotateLeft', 'flipVertical', 'transparentArea', 'transparentColour', 'removeBackground', 'upscale4'] as const) {
      expect(commandDisabledReason(c, s)).toBeNull();
    }
    for (const c of ['crop', 'extend', 'straighten', 'redEye', 'resize', 'replace'] as const) {
      expect(commandDisabledReason(c, s)).toMatch(/Deselect/);
    }
  });
});

describe('mock edit dimensions', () => {
  const max = 268_435_456;
  it('rotates, flips and keeps size for pixel ops', () => {
    expect(mockEditDims({ op: 'rotate', quarterTurns: 1 }, 300, 200, max)).toEqual({ width: 200, height: 300 });
    expect(mockEditDims({ op: 'rotate', quarterTurns: 2 }, 300, 200, max)).toEqual({ width: 300, height: 200 });
    expect(mockEditDims({ op: 'flip', axis: 'horizontal' }, 300, 200, max)).toEqual({ width: 300, height: 200 });
    expect(mockEditDims({ op: 'redEye', eyes: [] }, 300, 200, max)).toEqual({ width: 300, height: 200 });
  });
  it('crops outward and clips', () => {
    expect(mockEditDims({ op: 'crop', rect: { x: -5, y: 10.5, width: 100.2, height: 50 } }, 300, 200, max)).toEqual({ width: 96, height: 51 });
    expect(() => mockEditDims({ op: 'crop', rect: { x: 400, y: 0, width: 10, height: 10 } }, 300, 200, max)).toThrow();
  });
  it('extends, upscales and rejects oversize', () => {
    expect(mockEditDims({ op: 'extend', left: 10, top: 0, right: 20, bottom: 5 }, 100, 100, max)).toEqual({ width: 130, height: 105 });
    expect(() => mockEditDims({ op: 'extend', left: 201, top: 0, right: 0, bottom: 0 }, 100, 100, max)).toThrow();
    expect(mockEditDims({ op: 'upscale', factor: 2 }, 100, 50, max)).toEqual({ width: 200, height: 100 });
    expect(() => mockEditDims({ op: 'upscale', factor: 2 }, 20000, 15000, max)).toThrowError(expect.objectContaining({ code: 'too_large' }));
  });
  it('sizes perspective output and refuses non-convex quads', () => {
    const q: Quad = [{ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 100, y: 50 }, { x: 0, y: 50 }];
    expect(mockEditDims({ op: 'perspective', quad: q }, 200, 200, max)).toEqual({ width: 100, height: 50 });
    expect(() => mockEditDims({ op: 'perspective', quad: [q[0], q[2], q[1], q[3]] }, 200, 200, max)).toThrow();
  });
});
