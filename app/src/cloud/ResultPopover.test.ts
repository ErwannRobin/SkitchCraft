import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const stored = new Map<string, string>();
vi.stubGlobal('localStorage', {
  getItem: (k: string) => stored.get(k) ?? null,
  setItem: (k: string, v: string) => { stored.set(k, v); },
  removeItem: (k: string) => { stored.delete(k); },
});

import { folderLabels, ResultAnnouncer, ResultPopoverView, type Filing, type ResultPopoverViewProps } from './ResultPopover';
import {
  announcement, copyRetryable, copyText, errorViewOf, markdownOf, MOMENT_PERIOD_MS, newSession, rememberStripMoment, showStripMoment, shownLink,
  stripMomentDue, withCopy, withDone, withError, withProgress, type ResultSession,
} from './resultPopoverModel';
import type { Published } from '../lib/cloud';

const noop = () => {};
const pub: Published = {
  id: 'k7Qm2xTb3a', title: 'Login [bug]', status: 'active', url: 'https://skitchcraft.com/@ana/login-bug', rawUrl: 'https://skitchcraft.com/@ana/login-bug.png',
  permanentUrl: 'https://skitchcraft.com/s/k7Qm2xTb3a', permanentRawUrl: 'https://skitchcraft.com/s/k7Qm2xTb3a.png', format: 'png', width: 1600, height: 1000,
  bytes: 512000, createdAt: '2026-12-19T10:00:00Z', lastViewedAt: null, expiresAt: null, views: 0, reused: false,
};
const preview = { url: 'data:image/png;base64,AAAA', width: 1600, height: 1000 };
const filing = (over: Partial<Filing> = {}): Filing => ({
  folders: [{ id: 'f1', name: 'Bugs', parentId: null, count: 1, updatedAt: null }], known: [{ name: 'client-x', color: '#e0245e', count: 1 }],
  folderId: 'f1', tags: ['client-x'], maxTags: 20, tagLength: 40, error: null, onFolder: noop, onTags: noop, ...over,
});
const view = (session: ResultSession, over: Partial<ResultPopoverViewProps> = {}) => renderToStaticMarkup(createElement(ResultPopoverView, {
  session, now: 1000, copied: session.state.kind === 'done' && session.state.clipboard ? 'link' : null, stripOff: false, more: false, filing: null, purchases: true,
  canCopyPicture: true, onCancel: noop, onClose: noop, onCopy: noop, onOpen: noop, onDelete: noop, onUndo: noop, onStopCopy: noop, onRetryCopy: noop, onRetry: noop,
  onFix: noop, onCopyPicture: noop, onFreeUp: noop, onPlans: noop, onStripOff: noop, onMore: noop, ...over,
}));
const words = (html: string) => html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
const base = newSession('u-1', preview);
const done = withDone(base, pub, true);

beforeEach(() => stored.clear());

describe('result popover: states', () => {
  it('uploading: thumbnail, a determinate progress bar from the events, Cancel', () => {
    const s = withProgress(base, { upload: 'u-1', part: 'picture', sent: 2_000_000, total: 4_000_000 });
    const html = view(s);
    expect(html).toContain('role="dialog"');
    expect(html).toContain('aria-busy="true"');
    expect(html).toContain('Uploading…');
    expect(html).toMatch(/role="progressbar"[^>]*aria-valuenow="50"/);
    expect(html).toContain('src="data:image/png;base64,AAAA"');
    expect(words(html)).toMatch(/2 MB of 3\.8 MB|1\.9 MB of 3\.8 MB/);
    expect(html).toContain('Cancel');
  });

  it('done: the link with "Copied", the copy actions, Open, Delete and the filing fields', () => {
    const html = view(done, { filing: filing() });
    expect(html).toContain('Your link is ready');
    expect(html).toContain('skitchcraft.com/@ana/login-bug');
    expect(html).not.toContain('https://skitchcraft.com/@ana/login-bug<');
    expect(html).toContain('Copied');
    for (const w of ['Copy link', 'Copy image link', 'Copy Markdown', 'Open', 'Delete', 'Folder', 'No folder', 'Tags', 'client-x', 'Add tag']) expect(words(html)).toContain(w);
    expect(html).toContain('aria-label="Remove the tag client-x"');
    expect(html).toMatch(/<option value="f1" selected="">Bugs<\/option>/);
  });

  it('done without the clipboard: says so, no "Copied"', () => {
    const html = view(withDone(base, pub, false));
    expect(html).toContain('Link ready: the clipboard could not be used');
    expect(html).not.toContain('sc-copied');
  });

  it('the copy buttons show "Copied" for what was copied last', () => {
    expect(words(view(done, { copied: 'markdown' }))).not.toContain('Copy Markdown');
    expect(words(view(done, { copied: 'image' }))).not.toContain('Copy image link');
  });

  it('link ready while the editable copy uploads: its own progress and stop', () => {
    const s = withProgress(withDone(base, { ...pub, copyPending: true }, true), { upload: 'u-1', part: 'copy', sent: 1, total: 4 });
    const html = view(s);
    expect(html).toContain('Editable copy');
    expect(html).toMatch(/aria-valuenow="25"[^>]*aria-label="Editable copy"/);
    expect(html).toContain('aria-label="Stop uploading the editable copy"');
  });

  it('partial: the link works, the copy failed, Try again for the copy only', () => {
    const html = view(withCopy(done, { kind: 'failed', message: 'Too slow.', retry: true }));
    expect(html).toContain('The editable copy could not be uploaded.');
    expect(html).toContain('The link works. Only the editable copy is missing.');
    expect(html).toContain('Try again');
    expect(html).toContain('Copy link');
    expect(view(withCopy(done, { kind: 'failed', message: '', retry: false }))).not.toContain('Try again');
    expect(view(withCopy(done, { kind: 'done' }))).toContain('Editable copy uploaded');
  });

  it('delete waits for Undo, then says the link is gone', () => {
    const pending = done.state.kind === 'done' ? { ...done, state: { ...done.state, deleteAt: 6000 } } : done;
    const html = view(pending);
    expect(html).toContain('Link deleted.');
    expect(html).toContain('Undo');
    expect(html).not.toContain('Copy image link');
    expect(view({ ...done, state: { kind: 'deleted' } })).toContain('Deleted: the link no longer works.');
  });

  it('error: the service message, Try again and Copy without uploading', () => {
    const s = withError(base, { code: 'unavailable', message: 'x', serviceMessage: 'The service is busy right now.' })!;
    const html = view(s);
    expect(html).toContain('role="alertdialog"');
    expect(html).toContain('aria-describedby="sc-result-desc"');
    expect(html).toContain('The link could not be made');
    expect(html).toContain('The service is busy right now.');
    expect(html).toContain('Try again');
    expect(html).toContain('Copy without uploading');
    expect(view(s, { canCopyPicture: false })).not.toContain('Copy without uploading');
  });

  it("error: the service's action is a button", () => {
    const s = withError(base, { code: 'rejected', message: 'x', serviceMessage: 'Read this.', action: { label: 'Status page', url: 'https://status.skitchcraft.com' } })!;
    expect(view(s)).toContain('Status page');
  });

  it('426: update the app; key_revoked: reconnect this device', () => {
    const upd = view(withError(base, { code: 'rejected', message: 'upgrade_required' })!);
    expect(upd).toContain('Update SkitchCraft to share links');
    expect(upd).toContain('Update SkitchCraft<');
    expect(upd).not.toContain('Try again');
    const rev = view(withError(base, { code: 'rejected', message: 'key_revoked', serviceMessage: 'Removed from the web library.' })!);
    expect(rev).toContain('This device is no longer connected to your account');
    expect(rev).toContain('Removed from the web library.');
    expect(rev).toContain('Reconnect this device');
  });

  it('429: counts down, and Try again turns on at zero', () => {
    const s = withError(base, { code: 'rejected', message: 'rate_limited', retryAfter: 90 }, 0)!;
    const waiting = view(s, { now: 0 });
    expect(waiting).toContain('Too many links in a short time');
    expect(waiting).toContain('You can try again in 1:30.');
    expect(waiting).toMatch(/aria-disabled="true"[^>]*>.*Try again in 1:30/);
    const later = view(s, { now: 89_500 });
    expect(later).toContain('in 0:01');
    const now = view(s, { now: 90_000 });
    expect(now).toContain('You can try again now.');
    expect(now).not.toContain('aria-disabled');
  });

  it('offline and storage full', () => {
    const off = view(withError(base, { code: 'offline', message: 'offline' })!);
    expect(off).toContain('You are offline');
    expect(off).toContain('Connect to the internet to make a link.');
    expect(off).toContain('Try again');
    const full = { ...withError(base, { code: 'rejected', message: 'quota_exceeded' })!, storage: { used: '250 MB', limit: '250 MB' } };
    const html = view(full);
    expect(html).toContain('Your storage is full');
    expect(html).toContain('250 MB of 250 MB used.');
    expect(html.match(/sc-btn secondary small/g)).toHaveLength(2);
    expect(html).toContain('Free up space');
    expect(html).toContain('See plans');
    expect(view(full, { purchases: false })).not.toContain('See plans');
  });

  it('Free: the picture with its strip, the switch, and the way to the plans when it is on', () => {
    const free = { ...done, free: { price: '€3.99' } };
    const html = view(free);
    expect(html).toContain('Made with SkitchCraft');
    expect(html).toMatch(/<input type="checkbox" role="switch"/);
    expect(html).toContain('Without the strip');
    expect(html).toContain('More');
    expect(html).not.toContain('Copy Markdown');
    expect(view(free, { more: true })).toContain('Copy Markdown');
    const on = view(free, { stripOff: true });
    expect(on).not.toContain('Made with SkitchCraft');
    expect(on).toContain('Pro removes the strip, also from pictures already shared. From €3.99 a month.');
    expect(on).toContain('See plans');
    expect(view({ ...done, free: { price: null } }, { stripOff: true })).toContain('Pro removes the strip, also from pictures already shared.<');
  });
});

describe('result popover: progress events', () => {
  it('applies only the events of its own upload, to the part on screen', () => {
    expect(withProgress(base, { upload: 'other', part: 'picture', sent: 5, total: 10 })).toBe(base);
    expect(withProgress(base, { upload: 'u-1', part: 'copy', sent: 5, total: 10 })).toBe(base);
    expect(withProgress(done, { upload: 'u-1', part: 'picture', sent: 5, total: 10 })).toBe(done);
    const sending = withDone(base, { ...pub, copyPending: true }, true);
    const s = withProgress(sending, { upload: 'u-1', part: 'copy', sent: 5, total: 10 });
    expect(s.state.kind === 'done' && s.state.copy).toEqual({ kind: 'sending', sent: 5, total: 10 });
    expect(withDone(base, pub, true).state).toMatchObject({ copy: { kind: 'none' } });
  });

  it('a cancel closes the popover; other failures become its error state', () => {
    expect(withError(base, { code: 'cancelled' })).toBeNull();
    expect(withError(base, { code: 'offline' })?.state.kind).toBe('error');
  });

  it('pictures refused for good have no Try again', () => {
    expect(errorViewOf({ code: 'too_large', message: 'too_large' }).canRetry).toBe(false);
    expect(errorViewOf({ code: 'redaction_failed' }).canRetry).toBe(false);
    expect(errorViewOf({ code: 'unavailable', message: 'busy_x' }).canRetry).toBe(true);
    expect(copyRetryable({ code: 'too_large' })).toBe(false);
    expect(copyRetryable({ code: 'offline' })).toBe(true);
  });

  it('the live region says what happened', () => {
    expect(announcement(base)).toBe('Uploading…');
    expect(announcement(done)).toBe('Link copied');
    expect(announcement(withCopy(done, { kind: 'done' }))).toBe('Editable copy uploaded');
    expect(announcement(withError(base, { code: 'offline' })!)).toBe('You are offline. Connect to the internet to make a link.');
    expect(renderToStaticMarkup(createElement(ResultAnnouncer, { session: done }))).toMatch(/role="status" aria-live="polite">Link copied</);
  });
});

describe('result popover: copy actions and filing', () => {
  it('copies the link, the image link and Markdown', () => {
    expect(copyText(pub, 'link')).toBe(pub.url);
    expect(copyText(pub, 'image')).toBe(pub.rawUrl);
    expect(markdownOf(pub)).toBe('[![Login \\[bug\\]](https://skitchcraft.com/@ana/login-bug.png)](https://skitchcraft.com/@ana/login-bug)');
    expect(shownLink('https://skitchcraft.com/s/abc')).toBe('skitchcraft.com/s/abc');
  });

  it('names folders with their parents, in order', () => {
    expect(folderLabels([
      { id: 'b', name: 'X', parentId: 'a', count: 0, updatedAt: null },
      { id: 'a', name: 'Clients', parentId: null, count: 0, updatedAt: null },
      { id: 'c', name: 'Bugs', parentId: null, count: 0, updatedAt: null },
    ])).toEqual([{ id: 'c', label: 'Bugs' }, { id: 'a', label: 'Clients' }, { id: 'b', label: 'Clients / X' }]);
  });

  it('follows the limits of the configuration and shows a filing error', () => {
    expect(view(done, { filing: filing({ maxTags: 1 }) })).not.toContain('Add tag');
    expect(view(done, { filing: filing({ folderId: null, tags: [] }) })).toMatch(/<option value="" selected="">No folder<\/option>/);
    expect(view(done, { filing: filing({ error: 'This folder no longer exists.' }) })).toContain('This folder no longer exists.');
    expect(view(done)).not.toContain('Folder');
  });
});

describe('result popover: the strip moment (§3.8 moment 1)', () => {
  const ok = { watermarked: true, purchases: true, offers: 1, firstShare: false, now: 10 * MOMENT_PERIOD_MS };
  it('shows after a Free share where plans can be bought, at most once per period', () => {
    expect(showStripMoment(ok)).toBe(true);
    rememberStripMoment(ok.now);
    expect(stripMomentDue(ok.now + 1000)).toBe(false);
    expect(showStripMoment({ ...ok, now: ok.now + MOMENT_PERIOD_MS - 1 })).toBe(false);
    expect(showStripMoment({ ...ok, now: ok.now + MOMENT_PERIOD_MS })).toBe(true);
  });
  it('never in the Mac App Store build, without the strip, without a plan or right after the first-share sheet', () => {
    expect(showStripMoment({ ...ok, purchases: false })).toBe(false);
    expect(showStripMoment({ ...ok, watermarked: false })).toBe(false);
    expect(showStripMoment({ ...ok, offers: 0 })).toBe(false);
    expect(showStripMoment({ ...ok, firstShare: true })).toBe(false);
  });
});
