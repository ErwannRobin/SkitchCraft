import { describe, expect, it } from 'vitest';
import { imageToScreen } from './viewport';
import { joinRuns, textLayerPlacement, textLayerTransform } from './pdfText';

const vp = { width: 1000, height: 700 };

describe('text layer placement', () => {
  it('maps a page pixel to the same screen point as the picture, at every zoom and pan', () => {
    for (const view of [{ scale: 1, cx: 400, cy: 300 }, { scale: 0.37, cx: 120, cy: 900 }, { scale: 5.5, cx: 1500, cy: 80 }]) {
      const p = textLayerPlacement(view, vp);
      for (const pt of [{ x: 0, y: 0 }, { x: 612, y: 792 }, { x: 301.5, y: 77.25 }]) {
        const s = imageToScreen(view, vp, pt);
        expect(p.x + pt.x * p.s).toBeCloseTo(s.x, 6);
        expect(p.y + pt.y * p.s).toBeCloseTo(s.y, 6);
      }
    }
  });
  it('writes a transform with the same origin and scale', () => {
    expect(textLayerTransform({ scale: 2, cx: 100, cy: 50 }, vp)).toBe('translate(300px, 250px) scale(2)');
  });
});

describe('joinRuns', () => {
  const run = (text: string, x: number, y: number, w = text.length * 6, h = 10) => ({ text, x, y, w, h });
  it('joins runs of a line, with a space where there is a gap', () => {
    expect(joinRuns([run('Hello', 0, 0), run('world', 36, 0)])).toBe('Hello world');
  });
  it('does not add a space inside a word or where one is already there', () => {
    expect(joinRuns([run('Hel', 0, 0), run('lo', 18, 0)])).toBe('Hello');
    expect(joinRuns([run('Hello ', 0, 0), run('world', 40, 0)])).toBe('Hello world');
  });
  it('breaks lines when the baseline changes', () => {
    expect(joinRuns([run('one', 0, 0), run('two', 0, 14), run('three', 0, 28)])).toBe('one\ntwo\nthree');
  });
  it('handles right-to-left runs (later in the text, further left)', () => {
    expect(joinRuns([run('abc', 100, 0), run('def', 70, 0)])).toBe('abc def');
  });
  it('skips empty runs and trims line ends', () => {
    expect(joinRuns([run('a ', 0, 0), run('', 5, 0), run('b', 0, 20)])).toBe('a\nb');
  });
});
