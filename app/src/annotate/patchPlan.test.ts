// What a magnifier's patch is made of, and the `mask` its cached picture is kept under: it changes whenever something
// that the patch shows does.
import { describe, expect, it } from 'vitest';
import type { ImageSummary } from '../lib/types';
import { patchPlan, type ImageLayer, type Redaction } from './PixelatePreview';

const doc = { docId: 7, width: 800, height: 600, tileSize: 256, levels: [{ width: 800, height: 600, cols: 4, rows: 3 }] } as unknown as ImageSummary;
const grown = { x: 0, y: 0, width: 64, height: 64 };
const layer = (x: number, extra: Partial<ImageLayer> = {}): ImageLayer => ({ kind: 'image', id: 'l', bounds: { x, y: 10, width: 40, height: 30 }, src: 'data:image/png;base64,AAAA', ...extra } as ImageLayer);
const redaction = (method: Redaction['method'], x = 40, width = 400): Redaction => ({ kind: 'redaction', id: 'r', bounds: { x, y: 5, width, height: 40 }, method } as Redaction);
const mask = (redactions: Redaction[], layers: ImageLayer[]) => patchPlan(doc, grown, redactions, layers).mask;

describe('the mask of a magnifier\'s patch', () => {
  it('names the image layers under a pixelate or "remove" redaction that touches the patch, also those outside its own cells', () => {
    for (const method of ['pixelate', 'erase'] as const) {
      // the redaction reaches the patch (0..64) and runs on to x 440; the layer lies at 300..340, far outside the patch
      const plan = patchPlan(doc, grown, [redaction(method)], [layer(300)]);
      expect(plan.layers, method).toEqual([]);
      expect(plan.hidden.map((a) => a.id), method).toEqual(['r']);
      const base = plan.mask;
      expect(mask([redaction(method)], []), method).not.toBe(base); // the layer removed
      expect(mask([redaction(method)], [layer(310)]), method).not.toBe(base); // moved
      expect(mask([redaction(method)], [layer(300, { opacity: 0.5 })]), method).not.toBe(base); // made lighter
      expect(mask([redaction(method)], [layer(300, { src: 'data:image/png;base64,BBBB' })]), method).not.toBe(base); // another picture
      expect(mask([redaction(method)], [layer(300)]), method).toBe(base);
    }
  });

  it('leaves out what the patch does not show: a layer under a solid block, or under no redaction that touches it', () => {
    expect(mask([redaction('solid')], [layer(300)])).toBe(mask([redaction('solid')], [layer(310)]));
    // a pixelate redaction that does not reach the patch
    expect(mask([redaction('pixelate', 200, 300)], [layer(300)])).toBe(mask([redaction('pixelate', 200, 300)], [layer(310)]));
    expect(mask([], [layer(300)])).toBe(mask([], []));
  });

  it('still names the layers and the redactions in the patch itself', () => {
    const base = mask([redaction('pixelate')], [layer(20)]);
    expect(mask([redaction('pixelate')], [layer(21)])).not.toBe(base);
    expect(mask([redaction('pixelate', 41)], [layer(20)])).not.toBe(base);
    expect(mask([redaction('erase')], [layer(20)])).not.toBe(base);
  });
});
