import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import {
  canonicalJson, checkLink, chipKind, chipLabel, fingerprintOf, hashText, linkOf, lookupIn, sharedLinkFromWire, storedViews, viewsCache, type SharedLink,
} from './sharedChipModel';
import { SharedChipView, type SharedChipViewProps } from './SharedChip';
import type { Annotation } from '../lib/types';
import type { Publication, Published } from '../lib/cloud';

const pub = (over: Partial<Publication> = {}): Publication => ({
  id: 'k7Qm2xTb3a', title: 'Login [bug]', status: 'active', url: 'https://skitchcraft.com/@ana/login-bug', rawUrl: 'https://skitchcraft.com/@ana/login-bug.png',
  permanentUrl: 'https://skitchcraft.com/s/k7Qm2xTb3a', permanentRawUrl: 'https://skitchcraft.com/s/k7Qm2xTb3a.png', format: 'png', width: 1600, height: 1000,
  bytes: 512000, createdAt: '2026-12-19T10:00:00Z', lastViewedAt: null, expiresAt: null, views: 27, pageViews: 24, rawHits: 3, ...over,
});
const arrow = { id: 'a1', kind: 'arrow', x1: 1, y1: 2, x2: 30, y2: 40, color: '#f0326e' } as unknown as Annotation;
const link: SharedLink = {
  docKey: '/shots/login.png', publicationId: 'k7Qm2xTb3a', url: 'https://skitchcraft.com/@ana/login-bug', rawUrl: 'https://skitchcraft.com/@ana/login-bug.png',
  title: 'Login [bug]', fingerprint: 'v1:x', sharedAt: Date.UTC(2026, 11, 19), pageViews: 24, rawHits: 3, viewsAt: Date.UTC(2026, 11, 19, 12),
};

describe('fingerprint', () => {
  it('is the same for the same state, whatever the key order', () => {
    expect(canonicalJson({ b: 1, a: [{ d: 2, c: null }] })).toBe(canonicalJson({ a: [{ c: null, d: 2 }], b: 1 }));
    const a = fingerprintOf({ list: [arrow], crop: null, image: null });
    const b = fingerprintOf({ list: [JSON.parse(JSON.stringify({ color: '#f0326e', y2: 40, x2: 30, y1: 2, x1: 1, kind: 'arrow', id: 'a1' }))], crop: null, image: null });
    expect(a).toBe(b);
    expect(a).toMatch(/^v1:[0-9a-f]{14}$/);
  });
  it('changes with the annotations, the crop and an edited picture', () => {
    const base = fingerprintOf({ list: [arrow], crop: null, image: null });
    expect(fingerprintOf({ list: [{ ...(arrow as object), x2: 31 } as unknown as Annotation], crop: null, image: null })).not.toBe(base);
    expect(fingerprintOf({ list: [arrow], crop: { x: 0, y: 0, width: 10, height: 10 }, image: null })).not.toBe(base);
    expect(fingerprintOf({ list: [arrow], crop: null, image: { docId: 7 } })).not.toBe(base);
    expect(fingerprintOf({ list: [], crop: null, image: null })).not.toBe(base);
  });
  it('hashes differently texts that differ by one character', () => {
    expect(hashText('abc')).not.toBe(hashText('abd'));
    expect(hashText('abc')).toBe(hashText('abc'));
  });
});

describe('pairing', () => {
  it('records the link of a share with its views', () => {
    const p: Published = { ...pub(), reused: false };
    expect(linkOf('/a.png', p, 'v1:f', 1000)).toEqual({
      docKey: '/a.png', publicationId: p.id, url: p.url, rawUrl: p.rawUrl, title: p.title, fingerprint: 'v1:f', sharedAt: 1000, pageViews: 24, rawHits: 3, viewsAt: 1000,
    });
    const noViews: Published = { ...pub({ pageViews: undefined, rawHits: undefined }), reused: true };
    expect(linkOf('/a.png', noViews, 'v1:f', 1000)).toMatchObject({ pageViews: null, rawHits: null, viewsAt: null });
  });
  it('reads the Rust row and refuses a broken one', () => {
    expect(sharedLinkFromWire({ ...link })).toEqual(link);
    expect(sharedLinkFromWire({ ...link, pageViews: null, rawHits: null, viewsAt: null })).toMatchObject({ pageViews: null });
    expect(sharedLinkFromWire({ ...link, publicationId: '' })).toBeNull();
    expect(sharedLinkFromWire(null)).toBeNull();
    expect(sharedLinkFromWire({ docKey: '/a' })).toBeNull();
  });
  it('says "Changed since shared" when the fingerprint differs', () => {
    expect(chipKind(link, 'v1:x')).toBe('shared');
    expect(chipKind(link, 'v1:y')).toBe('changed');
    expect(chipKind(link, null)).toBe('shared');
  });
  it('keeps the last known views', () => {
    expect(storedViews(link)).toEqual({ kind: 'known', page: 24, raw: 3, at: link.viewsAt });
    expect(storedViews({ ...link, pageViews: null })).toEqual({ kind: 'unknown' });
  });
  it('names the chip with its views', () => {
    expect(chipLabel('shared', { kind: 'known', page: 24, raw: 3, at: 0 })).toBe('Shared, 27 views');
    expect(chipLabel('shared', { kind: 'known', page: 1, raw: 0, at: 0 })).toBe('Shared, 1 view');
    expect(chipLabel('shared', { kind: 'loading' })).toBe('Shared');
    expect(chipLabel('changed', { kind: 'unknown' })).toBe('Changed since shared');
  });
});

describe('views from the service', () => {
  it('finds the views, or says the link is gone', () => {
    expect(lookupIn([pub()], 'k7Qm2xTb3a')).toEqual({ kind: 'found', page: 24, raw: 3 });
    expect(lookupIn([pub()], 'other')).toEqual({ kind: 'gone' });
    expect(lookupIn([pub({ status: 'deleted' })], 'k7Qm2xTb3a')).toEqual({ kind: 'gone' });
    expect(lookupIn([], 'k7Qm2xTb3a')).toEqual({ kind: 'gone' });
  });
  it('reads the list once per period and again after a failure', async () => {
    let now = 0;
    const read = vi.fn<() => Promise<Publication[]>>().mockRejectedValueOnce({ code: 'offline' }).mockResolvedValue([pub()]);
    const c = viewsCache(read, 60_000, () => now);
    await expect(c.lookup('k7Qm2xTb3a')).rejects.toEqual({ code: 'offline' });
    await expect(c.lookup('k7Qm2xTb3a')).resolves.toEqual({ kind: 'found', page: 24, raw: 3 });
    await c.lookup('k7Qm2xTb3a');
    expect(read).toHaveBeenCalledTimes(2);
    now = 61_000;
    await c.lookup('k7Qm2xTb3a');
    expect(read).toHaveBeenCalledTimes(3);
    c.clear();
    await c.lookup('k7Qm2xTb3a');
    expect(read).toHaveBeenCalledTimes(4);
  });
});

describe('checking a pairing', () => {
  it('drops a link that is gone, keeps it offline, and updates its views', async () => {
    expect(await checkLink(async () => ({ kind: 'gone' }), link)).toEqual({ kind: 'drop' });
    expect(await checkLink(async () => { throw { code: 'offline' }; }, link)).toEqual({ kind: 'keep', views: storedViews(link) });
    expect(await checkLink(async () => { throw { code: 'unavailable' }; }, { ...link, pageViews: null })).toEqual({ kind: 'keep', views: { kind: 'unknown' } });
    const r = await checkLink(async () => ({ kind: 'found', page: 40, raw: 5 }), link, 9000);
    expect(r).toEqual({ kind: 'views', link: { ...link, pageViews: 40, rawHits: 5, viewsAt: 9000 }, views: { kind: 'known', page: 40, raw: 5, at: 9000 } });
  });
  it('drops a link deleted from elsewhere, through the cached list', async () => {
    const c = viewsCache(async () => [pub({ id: 'other' })]);
    expect(await checkLink((id) => c.lookup(id), link)).toEqual({ kind: 'drop' });
  });
});

const noop = () => {};
const chip = (over: Partial<SharedChipViewProps> = {}) => renderToStaticMarkup(createElement(SharedChipView, {
  link, kind: 'shared', online: true, views: storedViews(link), open: false, copied: false, deleting: false,
  onToggle: noop, onCopy: noop, onOpen: noop, onLibrary: noop, onDelete: noop, onUndo: noop, onShareNew: noop, ...over,
}));
const words = (html: string) => html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');

describe('the chip', () => {
  it('shows "Shared" with the views, closed', () => {
    const h = chip();
    expect(h).toContain('aria-haspopup="menu"');
    expect(h).toContain('aria-expanded="false"');
    expect(h).toContain('aria-label="Shared, 27 views"');
    expect(h).toContain('sc-chip sc-shared-chip accent');
    expect(words(h)).toContain('Shared · 27 views');
    expect(h).not.toContain('role="menu"');
  });
  it('opens a menu with the views and the actions', () => {
    const h = chip({ open: true });
    expect(h).toContain('role="menu"');
    expect(h).toContain('aria-controls="sc-chip-menu"');
    const w = words(h);
    for (const s of ['skitchcraft.com/@ana/login-bug', '24 page views', '3 file views', 'Copy link', 'Copy image link', 'Copy Markdown', 'Open', 'Show in the Cloud library', 'Delete link']) expect(w).toContain(s);
    expect(h).not.toContain('aria-disabled');
  });
  it('shows skeletons while the views are read', () => {
    const h = chip({ open: true, views: { kind: 'loading' } });
    expect(h).toContain('aria-busy="true"');
    expect(h).toContain('sc-skel');
  });
  it('says the picture changed and offers a new link', () => {
    const h = chip({ open: true, kind: 'changed' });
    expect(h).toContain('sc-chip sc-shared-chip warning');
    const w = words(h);
    expect(w).toContain('Changed since shared');
    expect(w).toContain('You changed this picture after sharing it on');
    expect(w).toContain('Share a new link');
    expect(w).toContain('Copy the old link');
    expect(w).toContain('Delete the old link');
    expect(w).not.toContain('27 views');
  });
  it('works offline from local data, with the network actions disabled and the reason given', () => {
    const h = chip({ open: true, online: false });
    expect(h).not.toContain(' accent');
    const w = words(h);
    expect(w).toContain('You are offline. Views may be out of date.');
    expect(w).toContain('24 page views');
    expect(w).toContain('As of');
    expect(w).toContain('Copy link');
    expect(w).not.toContain('Show in the Cloud library');
    expect(h.match(/aria-disabled="true"/g)).toHaveLength(2);
    expect(w).toContain('Needs a connection');
    const changed = chip({ open: true, online: false, kind: 'changed' });
    expect(changed.match(/aria-disabled="true"/g)).toHaveLength(3);
  });
  it('says "Copied" for a moment, and waits for Undo after Delete', () => {
    expect(words(chip({ copied: true }))).toContain('Copied');
    const h = chip({ deleting: true });
    expect(words(h)).toContain('Link deleted.');
    expect(words(h)).toContain('Undo');
    expect(h).not.toContain('aria-haspopup');
  });
  it('leaves out what it cannot do', () => {
    const w = words(chip({ open: true, onLibrary: undefined, link: { ...link, rawUrl: '' } }));
    expect(w).not.toContain('Copy image link');
    expect(w).not.toContain('Copy Markdown');
    expect(w).not.toContain('Show in the Cloud library');
  });
});
