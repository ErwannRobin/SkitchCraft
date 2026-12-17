// SkitchCraft Cloud in the app: the sidecar sent with a published picture, the messages, and where the action lives.
import { describe, expect, it } from 'vitest';
import { accountFromWire, buildSidecar, cloudErrorMessage, filterLibrary, FREE_STORAGE, isQuotaError, titleFromName, type Publication } from './cloud';
import type { Annotation } from './types';
import { buildSendTargets, parseSendId } from '../session/sendTargets';
import { sessionKeyAction } from './shortcuts';

const red = { r: 255, g: 0, b: 0, a: 255 };

describe('sidecar', () => {
  const list: Annotation[] = [
    { kind: 'arrow', id: 'a', start: { x: 110, y: 60 }, end: { x: 150, y: 90 }, stroke: { color: red, width: 4 } },
    { kind: 'redaction', id: 'r', bounds: { x: 120, y: 70, width: 30, height: 10 }, method: 'solid' },
    { kind: 'text', id: 't', position: { x: 100, y: 50 }, content: 'fix this margin', color: red, size: 18, background: null },
    { kind: 'highlight', id: 'h', bounds: { x: 0, y: 0, width: 5, height: 5 }, color: red, link: { url: 'https://private.example' } },
    { kind: 'image', id: 'i', bounds: { x: 100, y: 50, width: 10, height: 10 }, src: 'data:image/png;base64,SECRET' },
  ];
  const s = buildSidecar(list, { x: 100, y: 50, width: 200, height: 100 }, 200, 100);

  it('is versioned, in the published picture\'s coordinates, in drawing order', () => {
    expect(s.schema_version).toBe(1);
    expect(s.image).toEqual({ width: 200, height: 100 });
    expect(s.annotations.map((a) => a.kind)).toEqual(['arrow', 'redaction', 'text', 'image']);
    expect(s.annotations[0]).toMatchObject({ x: 10, y: 10, color: '#ff0000', stroke_width: 4, points: [[10, 10], [50, 40]] });
    expect(s.annotations[2]).toMatchObject({ x: 0, y: 0, text: 'fix this margin' });
  });

  it('keeps nothing of a redaction but its place, and no hidden note or pasted pixels', () => {
    expect(s.annotations[1]).toEqual({ kind: 'redaction', x: 20, y: 20, width: 30, height: 10, method: 'solid', shape: 'rect' });
    const text = JSON.stringify(s);
    expect(text).not.toContain('private.example');
    expect(text).not.toContain('SECRET');
  });

  it('leaves out what the crop removed, and cuts pen strokes at the edge', () => {
    const cropped = buildSidecar([
      { kind: 'text', id: 'x', position: { x: 900, y: 900 }, content: 'cropped secret', color: red, size: 18, background: null },
      { kind: 'pen', id: 'p', points: [{ x: 110, y: 60 }, { x: 900, y: 60 }], stroke: { color: red, width: 2 } },
    ] as Annotation[], { x: 100, y: 50, width: 200, height: 100 }, 200, 100);
    expect(JSON.stringify(cropped)).not.toContain('cropped secret');
    expect(cropped.annotations).toHaveLength(1);
    expect(cropped.annotations[0].points).toEqual([[10, 10]]);
  });
});

describe('messages', () => {
  it('say plainly why a publish failed', () => {
    expect(cloudErrorMessage({ code: 'offline', message: 'no_connection' })).toMatch(/offline/);
    expect(cloudErrorMessage({ code: 'rejected', message: 'too_large' })).toMatch(/too large/);
    expect(cloudErrorMessage({ code: 'too_large', message: 'too_many_pixels' })).toMatch(/too large/);
    expect(cloudErrorMessage({ code: 'rejected', message: 'rate_limited' })).toMatch(/Try again later/);
    expect(cloudErrorMessage({ code: 'redaction_failed', message: 'x' })).toMatch(/nothing was uploaded/);
    expect(cloudErrorMessage({ code: 'unavailable', message: 'http_503' })).toBe('Sharing failed. Try again later.');
    expect(cloudErrorMessage(null)).toBe('Sharing failed. Try again later.');
  });
  it('the title is the file name without its extension', () => {
    expect(titleFromName('Checkout redesign.png')).toBe('Checkout redesign');
  });
});

describe('where Share link lives', () => {
  it('is the first "Send to" tile when the app can publish', () => {
    const tiles = buildSendTargets({ canCopy: true, services: [], clouds: [], link: true });
    expect(tiles[0]).toMatchObject({ id: 'link', group: 'copy' });
    expect(parseSendId('link')).toEqual({ kind: 'link' });
    expect(buildSendTargets({ canCopy: true, services: [], clouds: [] }).some((x) => x.id === 'link')).toBe(false);
    expect(buildSendTargets({ canCopy: true, services: [], clouds: [], link: 'no' })[0].reason).toBe('no');
  });
  it('has the ⇧⌘U shortcut', () => {
    const key = (k: string, shift: boolean) => ({ key: k, code: '', metaKey: true, ctrlKey: false, shiftKey: shift, altKey: false });
    expect(sessionKeyAction(key('u', true), false)).toBe('shareLink');
    expect(sessionKeyAction(key('u', false), false)).toBeNull();
  });
});

describe('account (stage 2)', () => {
  it('reads the service\'s account, and gives a fresh Free one for a device that never used it', () => {
    const fresh = accountFromWire(null);
    expect(fresh).toMatchObject({ signedIn: false, plan: 'free', purchases: false, subscription: null });
    expect(fresh.storage.limit).toBe(FREE_STORAGE);
    const pro = accountFromWire({
      signed_in: true, email: 'ada@example.com', plan: 'pro', watermark: false, purchases: true, devices: 2,
      storage: { used: 10, count: 1, limit: 50, free_limit: 5, grace_until: null, over: false },
      subscription: { status: 'active', interval: 'year', period_end: '2027-01-01T00:00:00.000Z', cancel_at_period_end: true },
      prices: { month: '€3.99', year: '€39' },
    });
    expect(pro).toMatchObject({ signedIn: true, email: 'ada@example.com', plan: 'pro', watermark: false, purchases: true, devices: 2 });
    expect(pro.subscription).toEqual({ status: 'active', interval: 'year', periodEnd: '2027-01-01T00:00:00.000Z', cancelAtPeriodEnd: true });
    expect(accountFromWire({ plan: 'platinum' }).plan).toBe('free');
  });

  it('searches and sorts the library', () => {
    const item = (id: string, title: string, createdAt: string, views: number, bytes: number): Publication => ({
      id, title, status: 'active', url: `https://skitchcraft.com/@u-x/${id}`, rawUrl: '', permanentUrl: '', permanentRawUrl: '',
      format: 'webp', width: 1, height: 1, bytes, createdAt, lastViewedAt: null, expiresAt: null, views,
    });
    const items = [item('a', 'Checkout', '2026-01-02', 5, 300), item('b', 'Login bug', '2026-01-03', 9, 100), item('c', 'checkout v2', '2026-01-01', 1, 200)];
    expect(filterLibrary(items, '', 'newest').map((x) => x.id)).toEqual(['b', 'a', 'c']);
    expect(filterLibrary(items, '', 'oldest').map((x) => x.id)).toEqual(['c', 'a', 'b']);
    expect(filterLibrary(items, '', 'views').map((x) => x.id)).toEqual(['b', 'a', 'c']);
    expect(filterLibrary(items, '', 'size').map((x) => x.id)).toEqual(['a', 'c', 'b']);
    expect(filterLibrary(items, 'CHECKOUT', 'newest').map((x) => x.id)).toEqual(['a', 'c']);
    expect(items.map((x) => x.id)).toEqual(['a', 'b', 'c']); // the list itself is untouched
  });

  it('says plainly why an account action failed', () => {
    const quota = { code: 'rejected', message: 'quota_exceeded' };
    expect(isQuotaError(quota)).toBe(true);
    expect(isQuotaError({ code: 'rejected', message: 'rate_limited' })).toBe(false);
    for (const reason of ['quota_exceeded', 'invalid_email', 'already_signed_in', 'sign_in_required', 'already_pro']) {
      expect(cloudErrorMessage({ code: 'rejected', message: reason })).not.toBe(cloudErrorMessage({}));
    }
    expect(cloudErrorMessage({ code: 'unavailable', message: 'mail_failed' })).toMatch(/e-mail/);
  });
});
