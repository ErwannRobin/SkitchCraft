import { describe, expect, it } from 'vitest';
import { exportsOnePageOnly, pagesLabel, pdfExportLosses } from './pdfExport';

const page = (index: number, o: { docId?: number | null; crop?: boolean; kinds?: string[] } = {}) => ({
  index, docId: o.docId ?? null, crop: o.crop ? { x: 0, y: 0, width: 10, height: 10 } : null,
  annotations: (o.kinds ?? []).map((kind) => ({ kind })) as { kind: 'rect' }[],
});

describe('pdfExportLosses', () => {
  it('has nothing to say for plain annotations', () => {
    expect(pdfExportLosses([page(0, { kinds: ['rect', 'text', 'emoji', 'pen'] }), page(1)])).toEqual([]);
  });
  it('flags pages whose picture was edited (rotation, adjustments…), 1-based and ascending', () => {
    expect(pdfExportLosses([page(4, { docId: 7 }), page(1, { docId: 3 })])).toEqual([{ kind: 'edited', pages: [2, 5] }]);
  });
  it('flags obscured areas and a page edited AND obscured only once (as edited)', () => {
    expect(pdfExportLosses([page(0, { kinds: ['redaction'] }), page(2, { docId: 1, kinds: ['redaction'] })])).toEqual([
      { kind: 'edited', pages: [3] }, { kind: 'obscured', pages: [1] },
    ]);
  });
  it('flags a crop only on a page that stays a PDF page (crop box: the rest stays in the file)', () => {
    expect(pdfExportLosses([page(0, { crop: true }), page(1, { crop: true, docId: 2 }), page(2, { crop: true, kinds: ['redaction'] })])).toEqual([
      { kind: 'edited', pages: [2] }, { kind: 'obscured', pages: [3] }, { kind: 'crop', pages: [1] },
    ]);
  });
});

describe('labels', () => {
  const tr = (s: string, v: Record<string, string | number> = {}) => Object.entries(v).reduce((o, [k, x]) => o.replace(`{${k}}`, String(x)), s);
  it('names one or several pages', () => {
    expect(pagesLabel([3], tr)).toBe('Page 3');
    expect(pagesLabel([3, 5], tr)).toBe('Pages 3, 5');
  });
  it('a picture export of a multi-page PDF writes one page only', () => {
    expect(exportsOnePageOnly(1)).toBe(false);
    expect(exportsOnePageOnly(12)).toBe(true);
  });
});
