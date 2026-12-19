import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const stored = new Map<string, string>();
vi.stubGlobal('localStorage', {
  getItem: (k: string) => stored.get(k) ?? null,
  setItem: (k: string, v: string) => { stored.set(k, v); },
  removeItem: (k: string) => { stored.delete(k); },
});

import { acceptFirstShare, FirstShareView, needsFirstShare, previewBox, stripLook, textDirection, type FirstShareViewProps, type PreviewState } from './FirstShareSheet';
import { sessionKeyAction } from '../lib/shortcuts';

const noop = () => {};
const view = (state: PreviewState, over: Partial<FirstShareViewProps> = {}) => renderToStaticMarkup(createElement(FirstShareView, {
  size: { width: 1600, height: 1000 }, state, strip: true, online: true, keepCopy: false, howUrl: 'https://skitchcraft.com/cloud',
  onKeepCopy: noop, onRetry: noop, onShare: noop, onCancel: noop, onHow: noop, ...over,
}));
const ready: PreviewState = { kind: 'ready', preview: { url: 'data:image/png;base64,AAAA', width: 1600, height: 1000 } };
/** The visible words of the markup. */
const words = (html: string) => html.replace(/<[^>]+>/g, ' ');
const shareButton = (html: string) => html.match(/<button[^>]*data-first-share-go[^>]*>/)?.[0] ?? '';

describe('first-share sheet', () => {
  it('shows the picture to share with the strip on Free, the three facts, the switch and the actions', () => {
    const html = view(ready);
    expect(html).toContain('role="dialog"');
    expect(html).toContain('aria-labelledby="first-share-title"');
    expect(html).toContain('Share a link to this picture');
    expect(html).toContain('src="data:image/png;base64,AAAA"');
    expect(html).toContain('This is exactly what people with the link will see.');
    expect(html).toContain('Made with SkitchCraft · skitchcraft.com');
    for (const fact of ['Anyone with the link can see this picture.', 'Hidden parts are burned in. Nobody can recover them.', 'You can delete the link at any time.']) expect(html).toContain(fact);
    expect(html).toMatch(/<input type="checkbox" role="switch"/);
    expect(html).toContain('Keep an editable copy (private to you)');
    expect(html).toContain('href="https://skitchcraft.com/cloud"');
    expect(html).toContain('How it works');
    expect(html).toContain('Cancel');
    expect(shareButton(html)).not.toContain('aria-disabled');
  });

  it('shows no strip on a plan without it (Pro)', () => {
    const html = view(ready, { strip: false, keepCopy: true });
    expect(html).not.toContain('sc-strip');
    expect(html).toMatch(/role="switch" checked=""/);
  });

  it('shows a skeleton of the picture\'s size only after a moment, and Share link stays available', () => {
    const early = view({ kind: 'loading', skeleton: false });
    expect(early).not.toContain('sc-skel');
    expect(early).toContain('aria-busy="true"');
    const late = view({ kind: 'loading', skeleton: true });
    expect(late).toContain('class="sc-skel"');
    expect(late).toContain('aspect-ratio:280 / 175');
    expect(late).toContain('Preparing the preview…');
    expect(shareButton(late)).not.toContain('aria-disabled');
  });

  it('says when the preview could not be made, with Try again, and does not share an unseen picture', () => {
    const html = view({ kind: 'error' });
    expect(html).toContain('role="alert"');
    expect(html).toContain('The preview could not be made.');
    expect(html).toContain('Nothing was uploaded.');
    expect(html).toContain('Try again');
    expect(html).not.toContain('role="switch"');
    expect(shareButton(html)).toContain('aria-disabled="true"');
  });

  it('turns Share link off with the reason when offline', () => {
    const html = view(ready, { online: false });
    expect(html).toContain('You are offline. Share link needs a connection.');
    expect(shareButton(html)).toContain('aria-disabled="true"');
    expect(shareButton(html)).toContain('aria-describedby="first-share-offline"');
    expect(html).toContain('id="first-share-offline"');
  });

  it('writes no figure in any of its texts', () => {
    for (const state of [ready, { kind: 'loading', skeleton: true }, { kind: 'error' }] as PreviewState[]) {
      for (const online of [true, false]) expect(words(view(state, { online }))).not.toMatch(/\d/);
    }
  });

  it('draws the strip as the service does (recipe strip-1)', () => {
    expect(stripLook(1000)).toEqual({ height: 35 / 1000, font: 15 / 1000, margin: 16 / 1000, label: 'Made with SkitchCraft · skitchcraft.com' });
    expect(stripLook(300)).toMatchObject({ height: 22 / 300, label: 'skitchcraft.com' });
    expect(stripLook(4000).height).toBe(56 / 4000);
    expect(previewBox(1600, 1000)).toEqual({ width: 280, height: 175 });
    expect(previewBox(200, 100)).toEqual({ width: 200, height: 100 });
    expect(previewBox(400, 2000)).toEqual({ width: 40, height: 200 });
  });

  it('mirrors its layout in right-to-left languages only', () => {
    expect(textDirection('ar')).toBe('rtl');
    expect(textDirection('fr')).toBe('ltr');
  });
});

describe('first-share consent', () => {
  beforeEach(() => stored.clear());

  it('is asked the first time, then the share goes straight', () => {
    expect(needsFirstShare('picture')).toBe(true);
    expect(acceptFirstShare(false)).toBe('picture');
    expect(stored.get('sc-cloud-consent')).toBe('true');
    expect(stored.get('sc-cloud-share-mode')).toBe('"picture"');
    expect(stored.has('sc-cloud-full-consent')).toBe(false);
    expect(needsFirstShare('picture')).toBe(false);
    // the first share with an editable copy is asked once too
    expect(needsFirstShare('full')).toBe(true);
  });

  it('records the switch in the same keys as before: the editable copy becomes the default mode', () => {
    expect(acceptFirstShare(true)).toBe('full');
    expect(stored.get('sc-cloud-consent')).toBe('true');
    expect(stored.get('sc-cloud-full-consent')).toBe('true');
    expect(stored.get('sc-cloud-share-mode')).toBe('"full"');
    expect(needsFirstShare('full')).toBe(false);
    expect(needsFirstShare('picture')).toBe(false);
  });

  it('skips the sheet for someone who consented before this version', () => {
    stored.set('sc-cloud-consent', 'true');
    stored.set('sc-cloud-full-consent', 'true');
    expect(needsFirstShare('picture')).toBe(false);
    expect(needsFirstShare('full')).toBe(false);
  });
});

describe('share shortcut', () => {
  const key = (over: Partial<{ key: string; metaKey: boolean; ctrlKey: boolean; shiftKey: boolean; altKey: boolean }>) =>
    ({ key: 'u', code: 'KeyU', metaKey: false, ctrlKey: false, shiftKey: false, altKey: false, ...over });
  it('is ⇧⌘U (Ctrl+Shift+U) for the default mode, and only that', () => {
    expect(sessionKeyAction(key({ key: 'U', metaKey: true, shiftKey: true }), true)).toBe('shareLink');
    expect(sessionKeyAction(key({ key: 'U', ctrlKey: true, shiftKey: true }), false)).toBe('shareLink');
    expect(sessionKeyAction(key({ metaKey: true, altKey: true }), false)).toBeNull();
    expect(sessionKeyAction(key({ key: 'U', metaKey: true, altKey: true, shiftKey: true }), false)).toBeNull();
  });
});
