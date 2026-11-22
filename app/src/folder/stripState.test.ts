import { describe, expect, it } from 'vitest';
import { arrowTarget, folderName, isPdfPath, liveParent, pageCountHint, pagesKeyTarget, parentMode } from './stripState';
import type { PdfParent } from './stripState';

const parent = (pages: number, index = 2, n = 5): PdfParent => ({
  listing: { listingId: 1, folder: '/a/docs', entries: Array.from({ length: n }, (_, i) => ({ path: `/a/docs/${i}.pdf`, name: `${i}.pdf`, size: 1, modifiedMs: 0 })), selectedIndex: index },
  index, pdf: `/a/docs/${index}.pdf`, pages, virtual: null, virtualBase: null,
});

describe('stripState', () => {
  it('knows PDF paths', () => { expect(isPdfPath('/x/A.PDF')).toBe(true); expect(isPdfPath('/x/a.pdf.png')).toBe(false); });
  it('keeps the parent only while a page of its PDF is open', () => {
    const p = parent(3);
    expect(liveParent(p, p.pdf)).toBe(p);
    expect(liveParent(p, '/other.pdf')).toBeNull();
    expect(liveParent(p, null)).toBeNull();
    expect(liveParent(null, p.pdf)).toBeNull();
  });
  it('chooses the strip form from the page count', () => {
    expect(parentMode(null)).toBe('none'); expect(parentMode(parent(1))).toBe('single'); expect(parentMode(parent(0))).toBe('single'); expect(parentMode(parent(2))).toBe('sub');
  });
  it('hints a page count only for several pages', () => { expect(pageCountHint(undefined)).toBeNull(); expect(pageCountHint(1)).toBeNull(); expect(pageCountHint(12)).toBe(12); });
  it('arrows walk the folder for a one-page PDF, and for a longer one until its pages are opened', () => {
    expect(arrowTarget(parent(1, 2), 0, 1)).toEqual({ in: 'folder', index: 3 });
    expect(arrowTarget(parent(1, 0), 0, -1)).toBeNull();
    expect(arrowTarget(parent(1, 4, 5), 0, 1)).toBeNull();
    expect(arrowTarget(parent(1, 2), 0, 1, true)).toEqual({ in: 'folder', index: 3 });
    expect(arrowTarget(parent(6, 2), 3, 1)).toEqual({ in: 'folder', index: 3 });
    expect(arrowTarget(parent(6, 2), 3, -1, false)).toEqual({ in: 'folder', index: 1 });
    expect(arrowTarget(parent(6, 0), 3, -1)).toBeNull();
    expect(arrowTarget(parent(6, 4, 5), null, 1)).toBeNull();
    expect(arrowTarget(parent(6), 3, 1, true)).toEqual({ in: 'listing', index: 4 });
    expect(arrowTarget(parent(6), null, 1, true)).toBeNull();
    expect(arrowTarget(null, 3, -1)).toEqual({ in: 'listing', index: 2 });
    expect(arrowTarget(null, null, 1)).toBeNull();
  });
  it('↑ opens the pages and ↓ closes them, only for a several-page PDF from a folder', () => {
    expect(pagesKeyTarget(parent(6), false, 'up')).toBe(true);
    expect(pagesKeyTarget(parent(6), true, 'up')).toBeNull();
    expect(pagesKeyTarget(parent(6), true, 'down')).toBe(false);
    expect(pagesKeyTarget(parent(6), false, 'down')).toBeNull();
    expect(pagesKeyTarget(parent(1), false, 'up')).toBeNull();
    expect(pagesKeyTarget(null, false, 'up')).toBeNull();
  });
  it('names a folder by its last component', () => { expect(folderName('/a/b/')).toBe('b'); expect(folderName('C:\\x\\y')).toBe('y'); expect(folderName('')).toBe(''); });
});
