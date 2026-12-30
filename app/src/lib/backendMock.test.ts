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

  it('lists a released session until it is discarded, and not one still in use', async () => {
    const kept = new Map<string, string>();
    vi.stubGlobal('localStorage', { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => { kept.set(k, v); } });
    const doc = await backend.openImage('/mock/photos/a.jpg');
    const item = { key: 'capture:1', sourcePath: null, fileName: 'Shot.png', annotations: [], crop: null, backdrop: null, imageDocId: doc.docId, sourceModifiedMs: null, sourceSize: null };
    const id = await backend.recoveryBegin();
    expect(await backend.recoveryRelease(id)).toBeNull();
    await backend.recoverySave(id, [item]);
    expect(await backend.recoveryList()).toEqual([]);
    expect(await backend.recoveryRelease(id)).toMatchObject({ id, items: [{ fileName: 'Shot.png', edited: true }] });
    expect((await backend.recoveryList()).map((s) => s.id)).toEqual([id]);
    const [back] = await backend.recoveryRestore(id);
    expect([back.image!.width, back.image!.height]).toEqual([doc.width, doc.height]);
    // saving to it again takes it back
    await backend.recoverySave(id, [item]);
    expect(await backend.recoveryList()).toEqual([]);
    await backend.recoveryRelease(id);
    await backend.recoveryDiscard(id);
    expect(await backend.recoveryList()).toEqual([]);
  });
});
