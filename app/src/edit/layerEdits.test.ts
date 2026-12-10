import { describe, expect, it } from 'vitest';
import type { Annotation } from '../lib/types';
import { adjustPixel } from './adjust';
import { adjustPixels, layerHit, layerPixelAt, selectedLayers, type ImageLayer } from './layerEdits';

const layer = (id: string, x: number, y: number, w: number, h: number, rotation?: number): ImageLayer =>
  ({ kind: 'image', id, bounds: { x, y, width: w, height: h }, src: 'data:image/png;base64,', rotation });

describe('selectedLayers', () => {
  it('keeps the selected image layers only, in z-order', () => {
    const list: Annotation[] = [layer('a', 0, 0, 1, 1), { kind: 'marker', id: 'm', center: { x: 0, y: 0 }, n: 1 } as unknown as Annotation, layer('b', 0, 0, 1, 1)];
    expect(selectedLayers(list, ['b', 'm', 'a']).map((a) => a.id)).toEqual(['a', 'b']);
    expect(selectedLayers(list, ['m'])).toEqual([]);
    expect(selectedLayers(list, [])).toEqual([]);
  });
});

describe('layerPixelAt', () => {
  it('maps a document point to the stretched picture', () => {
    const l = layer('a', 100, 50, 200, 100);
    expect(layerPixelAt(l, { width: 400, height: 50 }, { x: 150, y: 75 })).toEqual({ x: 100, y: 12.5 });
    expect(layerPixelAt(l, { width: 400, height: 50 }, { x: 99, y: 75 })).toBeNull();
    expect(layerPixelAt(l, { width: 400, height: 50 }, { x: 300, y: 75 })).toBeNull();
  });

  it('follows the rotation of the layer', () => {
    // turned 90° clockwise about its centre (100, 100): its top-left corner is now at the top right
    const l = layer('a', 50, 75, 100, 50, 90);
    const p = layerPixelAt(l, { width: 100, height: 50 }, { x: 124, y: 51 })!;
    expect(p.x).toBeCloseTo(1);
    expect(p.y).toBeCloseTo(1);
    expect(layerPixelAt(l, { width: 100, height: 50 }, { x: 60, y: 100 })).toBeNull();
  });

  it('picks the topmost layer under the point', () => {
    const n = { width: 10, height: 10 };
    const hit = layerHit([{ layer: layer('low', 0, 0, 10, 10), natural: n }, { layer: layer('high', 5, 5, 10, 10), natural: n }], { x: 6, y: 6 });
    expect(hit?.layer.id).toBe('high');
    expect(hit?.point).toEqual({ x: 1, y: 1 });
    expect(layerHit([{ layer: layer('low', 0, 0, 10, 10), natural: n }], { x: 20, y: 0 })).toBeNull();
  });
});

describe('adjustPixels', () => {
  it('matches the reference formula within one step', () => {
    const adj = { exposure: 20, temperature: -35, brightness: 15, contrast: 30, saturation: -40 };
    const px = [[0, 0, 0, 255], [255, 255, 255, 255], [200, 30, 90, 128], [12, 180, 240, 0], [128, 128, 128, 255]] as const;
    const data = new Uint8ClampedArray(px.flat());
    adjustPixels(data, adj);
    px.forEach((p, i) => {
      const want = adjustPixel(p, adj);
      for (let c = 0; c < 4; c++) expect(Math.abs(data[i * 4 + c] - want[c])).toBeLessThanOrEqual(1);
    });
  });

  it('leaves the pixels alone without adjustments', () => {
    const data = new Uint8ClampedArray([1, 2, 3, 4]);
    adjustPixels(data, { exposure: 0, temperature: 0, brightness: 0, contrast: 0, saturation: 0 });
    expect([...data]).toEqual([1, 2, 3, 4]);
  });
});
