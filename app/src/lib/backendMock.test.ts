// The browser mock gives every picture it opens an id of its own, as the engine does: what the page keeps by that id
// (the tiles a redaction's preview and a magnifier's picture are made from, annotate/PixelatePreview.tsx) can then
// never be taken for another picture's.
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { createBackend, type Backend } from './backend';

describe('the browser mock', () => {
  let backend: Backend;
  beforeAll(async () => {
    vi.stubGlobal('document', { createElement: () => ({}) });
    vi.stubGlobal('window', { location: { search: '', href: 'http://localhost/' } });
    backend = await createBackend();
  });
  afterAll(() => vi.unstubAllGlobals());

  it('gives each opened picture its own id, also the same file opened again', async () => {
    const a = await backend.openImage('/mock/photos/a.jpg'), b = await backend.openImage('/mock/photos/b.jpg'), again = await backend.openImage('/mock/photos/a.jpg');
    expect(new Set([a.docId, b.docId, again.docId]).size).toBe(3);
    expect([a.fileName, b.fileName, again.fileName]).toEqual(['a.jpg', 'b.jpg', 'a.jpg']);
  });

  it('keeps the size of each open picture under its id: another one opened after it does not change it', async () => {
    const photo = await backend.openImage('/mock/photos/a.jpg'), page = await backend.openImage('/mock/doc/p0001.png');
    expect([page.width, page.height]).toEqual([1854, 2400]);
    expect([photo.width, photo.height]).not.toEqual([page.width, page.height]);
    // what is asked of the first picture is still answered from it: its content is 84 % of its own size
    const box = await backend.contentBounds(photo.docId);
    expect(box).toMatchObject({ width: Math.round(photo.width * 0.84), height: Math.round(photo.height * 0.84) });
  });
});
