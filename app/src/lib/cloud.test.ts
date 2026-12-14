// SkitchCraft Cloud in the app: the sidecar sent with a published picture, the messages, and where the action lives.
import { describe, expect, it } from 'vitest';
import { buildSidecar, cloudErrorMessage, titleFromName } from './cloud';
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
