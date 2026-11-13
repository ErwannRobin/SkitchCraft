import { describe, expect, it } from 'vitest';
import type { Annotation, PdfLine } from '../lib/types';
import { bakeLines } from './bakeLine';
import { pdfLineEdits, pdfSaveLimits } from './pdfLineEdits';

const line: PdfLine = { box: { x: 10, y: 20, width: 100, height: 20 }, baseline: 36, text: 'Old text', family: 'serif', bold: false, italic: true, paper: { r: 250, g: 250, b: 250, a: 255 } };
const text = (content: string, over: Partial<Extract<Annotation, { kind: 'text' }>> = {}): Annotation =>
  ({ kind: 'text', id: 't', position: { x: 10, y: 20 }, content, color: { r: 0, g: 0, b: 0, a: 255 }, size: 20, background: null, line, ...over });

describe('pdfLineEdits', () => {
  it('lists changed lines with their baseline (not plain labels, not lines left as they were)', () => {
    expect(pdfLineEdits([text('New text'), text('Old text', { id: 'u' }), text('label', { id: 'v', line: undefined })])).toMatchObject([
      { text: 'New text', original: 'Old text', baseline: 36, x: 10, size: 20, italic: true, bold: false },
    ]);
  });
  it('keeps a deleted line (no text left) as an edit', () => {
    expect(pdfLineEdits([text('')])[0].text).toBe('');
  });
});

describe('bakeLines', () => {
  it('turns an edited line into paper and plain text, and leaves other objects alone', () => {
    const arrow: Annotation = { kind: 'arrow', id: 'a', start: { x: 0, y: 0 }, end: { x: 1, y: 1 }, stroke: { color: { r: 0, g: 0, b: 0, a: 255 }, width: 2 } };
    const out = bakeLines([arrow, text('New')]);
    expect(out.map((a) => a.kind)).toEqual(['arrow', 'rect', 'text']);
    expect(out[1]).toMatchObject({ bounds: line.box, fill: { r: 250 } });
    expect((out[2] as { line?: unknown }).line).toBeUndefined();
  });
});

describe('pdfSaveLimits', () => {
  it('says nothing when everything was exact, and each limit with its count otherwise', () => {
    expect(pdfSaveLimits({ standardFont: 0, covered: 0, flattenedPages: 0, lostChars: 0 })).toEqual([]);
    expect(pdfSaveLimits({ standardFont: 2, covered: 0, flattenedPages: 1, lostChars: 0 }).map((l) => l.n)).toEqual([2, 1]);
  });
});
