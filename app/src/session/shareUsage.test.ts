import { beforeEach, describe, expect, it, vi } from 'vitest';
import { buildSendTargets } from './sendTargets';
import {
  QUICK_BUTTON_PX, QUICK_GROUP_PX, QUICK_MAX, USAGE_KEEP, isShareUsage, noteShareUse, quickShareFree, quickShareRoom, quickShareTargets, rankShareUse, recordShareUse, reloadShareUsage,
  setShareUsageOn, shareUsage, shareUsageOn, usedFirst, type ShareUsage,
} from './shareUsage';

const store = new Map<string, string>();
vi.stubGlobal('localStorage', {
  getItem: (k: string) => store.get(k) ?? null,
  setItem: (k: string, v: string) => { store.set(k, v); },
  removeItem: (k: string) => { store.delete(k); },
  clear: () => store.clear(),
});

const svc = (title: string) => ({ title, icon: null });
const cloud = (id: string, name: string, path: string) => ({ id, name, path, icon: null });
const targets = (o: { canCopy?: boolean | string; link?: boolean } = {}) => buildSendTargets({
  canCopy: o.canCopy ?? true, link: o.link,
  services: [svc('AirDrop'), svc('Mail'), svc('Photos')], clouds: [cloud('dropbox', 'Dropbox', '/Users/me/Dropbox')],
});
const uses = (...list: [id: string, n: number, at: number][]): ShareUsage => Object.fromEntries(list.map(([id, n, at]) => [id, { n, at }]));
const ids = (list: { id: string }[]) => list.map((x) => x.id);

describe('share usage: counting', () => {
  it('counts each use and keeps the time of the last one', () => {
    let u = recordShareUse({}, 'system:Photos', 10);
    u = recordShareUse(u, 'system:Photos', 20);
    u = recordShareUse(u, 'copy', 30);
    expect(u).toEqual({ 'system:Photos': { n: 2, at: 20 }, copy: { n: 1, at: 30 } });
  });
  it('does not change the counts it was given', () => {
    const before = uses(['copy', 1, 1]);
    recordShareUse(before, 'copy', 2);
    expect(before).toEqual({ copy: { n: 1, at: 1 } });
  });
  it('forgets the least used destinations beyond the limit, never the one just used', () => {
    let u: ShareUsage = {};
    for (let i = 0; i < USAGE_KEEP; i++) { u = recordShareUse(u, `cloud:/d${i}`, i); u = recordShareUse(u, `cloud:/d${i}`, i); }
    u = recordShareUse(u, 'system:New', 1000);
    expect(Object.keys(u)).toHaveLength(USAGE_KEEP);
    expect(u['system:New']).toEqual({ n: 1, at: 1000 });
    // the oldest of the equally used ones went
    expect(u['cloud:/d0']).toBeUndefined();
    expect(u[`cloud:/d${USAGE_KEEP - 1}`]).toEqual({ n: 2, at: USAGE_KEEP - 1 });
  });
  it('accepts only well-formed stored counts', () => {
    expect(isShareUsage({})).toBe(true);
    expect(isShareUsage({ copy: { n: 2, at: 5 } })).toBe(true);
    expect(isShareUsage(null)).toBe(false);
    expect(isShareUsage([])).toBe(false);
    expect(isShareUsage({ copy: 2 })).toBe(false);
    expect(isShareUsage({ copy: { n: 0, at: 5 } })).toBe(false);
    expect(isShareUsage({ copy: { n: '2', at: 5 } })).toBe(false);
    expect(isShareUsage({ copy: { n: 2 } })).toBe(false);
  });
});

describe('share usage: ranking', () => {
  it('ranks by count, then by the most recent use, then by id', () => {
    expect(rankShareUse(uses(['copy', 2, 1], ['system:Mail', 5, 1], ['system:Photos', 2, 9], ['social:x', 2, 9]))).toEqual(['system:Mail', 'social:x', 'system:Photos', 'copy']);
  });
  it('keeps the order after a share that overtakes nothing', () => {
    let u = uses(['system:Photos', 6, 1], ['copy', 4, 2], ['system:Mail', 1, 3]);
    const before = rankShareUse(u);
    u = recordShareUse(u, 'system:Mail', 50); // 2 < 4: still third
    u = recordShareUse(u, 'copy', 60); // 5 < 6: still second
    expect(rankShareUse(u)).toEqual(before);
    u = recordShareUse(recordShareUse(u, 'copy', 70), 'copy', 80); // 7 > 6: now first
    expect(rankShareUse(u)).toEqual(['copy', 'system:Photos', 'system:Mail']);
  });
});

describe('quick share buttons', () => {
  it('shows nothing until a destination was really used', () => {
    expect(quickShareTargets({}, targets())).toEqual([]);
  });
  it('shows the most used destinations first, three at most', () => {
    const u = uses(['copy', 1, 1], ['system:Photos', 9, 1], ['social:x', 4, 1], ['cloud:/Users/me/Dropbox', 3, 1], ['system:Mail', 2, 1]);
    expect(ids(quickShareTargets(u, targets()))).toEqual(['system:Photos', 'social:x', 'cloud:/Users/me/Dropbox']);
    expect(ids(quickShareTargets(u, targets(), 1))).toEqual(['system:Photos']);
    expect(quickShareTargets(u, targets())).toHaveLength(QUICK_MAX);
  });
  it('shows one button after one use', () => {
    expect(ids(quickShareTargets(recordShareUse({}, 'system:AirDrop', 1), targets()))).toEqual(['system:AirDrop']);
  });
  it('gives the place of a destination that is not offered here to the next one', () => {
    const u = uses(['system:Gone', 9, 1], ['cloud:/no/longer', 8, 1], ['system:Mail', 2, 1], ['copy', 1, 1]);
    expect(ids(quickShareTargets(u, targets()))).toEqual(['system:Mail', 'copy']);
  });
  it('never repeats Share link, which has its own button', () => {
    const u = uses(['link', 9, 1], ['copy', 1, 1]);
    expect(ids(quickShareTargets(u, targets({ link: true })))).toEqual(['copy']);
  });
  it('keeps a destination that cannot take this picture in its place, with the reason', () => {
    const u = uses(['copy', 5, 1], ['system:Mail', 2, 1]);
    const quick = quickShareTargets(u, targets({ canCopy: 'Not for animations' }));
    expect(ids(quick)).toEqual(['copy', 'system:Mail']);
    expect(quick[0].reason).toBe('Not for animations');
    expect(quick[1].reason).toBeUndefined();
  });
});

describe('export sheet: used destinations first', () => {
  it('keeps the order when nothing was used', () => {
    const all = targets({ link: true });
    expect(ids(usedFirst(all, {}))).toEqual(ids(all));
  });
  it('puts the used ones first, most used first, and Share link before them', () => {
    const all = targets({ link: true });
    const u = uses(['system:Photos', 3, 1], ['copy', 1, 1], ['link', 1, 1], ['system:Gone', 7, 1]);
    const sorted = ids(usedFirst(all, u));
    expect(sorted.slice(0, 4)).toEqual(['link', 'system:Photos', 'copy', 'system:AirDrop']);
    // the rest is untouched
    const rest = ids(all).filter((id) => !['link', 'system:Photos', 'copy'].includes(id));
    expect(sorted.slice(3)).toEqual(rest);
    expect(sorted).toHaveLength(all.length);
  });
});

describe('quick share buttons: room in the top bar', () => {
  const need = (n: number) => QUICK_GROUP_PX + n * QUICK_BUTTON_PX;
  it('shows every button when there is room', () => {
    expect(quickShareRoom(500, 3)).toBe(3);
    expect(quickShareRoom(need(3), 3)).toBe(3);
  });
  it('drops them one by one as the bar gets shorter', () => {
    expect(quickShareRoom(need(3) - 1, 3)).toBe(2);
    expect(quickShareRoom(need(2) - 1, 3)).toBe(1);
    expect(quickShareRoom(need(1) - 1, 3)).toBe(0);
  });
  it('leaves the document name its room, in a bar whose side zones share the rest in equal parts', () => {
    // the right zone is the wider one: it takes what it holds
    expect(quickShareFree({ bar: 800, gap: 10, left: 140, center: 300, right: 160 })).toBe(180);
    // the left zone is the wider one: each side gets a half, so the name's room counts twice
    expect(quickShareFree({ bar: 800, gap: 10, left: 140, center: 300, right: 100 })).toBe(200);
    // nothing open: the name keeps no room
    expect(quickShareFree({ bar: 800, gap: 10, left: 0, center: 300, right: 160 })).toBe(320);
    expect(quickShareRoom(quickShareFree({ bar: 640, gap: 10, left: 140, center: 300, right: 100 }), 3)).toBe(1);
    expect(quickShareRoom(quickShareFree({ bar: 520, gap: 10, left: 140, center: 300, right: 100 }), 3)).toBe(0);
  });
  it('shows none without room, or with nothing to show', () => {
    expect(quickShareRoom(0, 3)).toBe(0);
    expect(quickShareRoom(-120, 3)).toBe(0);
    expect(quickShareRoom(Number.NaN, 3)).toBe(0);
    expect(quickShareRoom(500, 0)).toBe(0);
  });
});

describe('share usage: the stored counts and the setting', () => {
  beforeEach(() => { store.clear(); reloadShareUsage(); });

  it('stores the counts on this device and adds to what another window stored', () => {
    noteShareUse('system:Photos', 5);
    expect(JSON.parse(store.get('sc.shareUsage')!)).toEqual({ 'system:Photos': { n: 1, at: 5 } });
    // another window counted meanwhile
    store.set('sc.shareUsage', JSON.stringify({ 'system:Photos': { n: 4, at: 6 }, copy: { n: 1, at: 6 } }));
    noteShareUse('system:Photos', 7);
    expect(shareUsage()).toEqual({ 'system:Photos': { n: 5, at: 7 }, copy: { n: 1, at: 6 } });
  });
  it('off: nothing is counted or shown, and the earlier counts come back when it is on again', () => {
    noteShareUse('copy', 1);
    setShareUsageOn(false);
    expect(shareUsageOn()).toBe(false);
    expect(shareUsage()).toEqual({});
    noteShareUse('copy', 2);
    expect(JSON.parse(store.get('sc.shareUsage')!)).toEqual({ copy: { n: 1, at: 1 } });
    setShareUsageOn(true);
    expect(shareUsage()).toEqual({ copy: { n: 1, at: 1 } });
  });
  it('follows what another window stored', () => {
    store.set('sc.shareUsage', JSON.stringify({ copy: { n: 3, at: 9 } }));
    store.set('sc.shareUsage.off', 'true');
    reloadShareUsage();
    expect(shareUsageOn()).toBe(false);
    store.set('sc.shareUsage.off', 'false');
    reloadShareUsage();
    expect(shareUsage()).toEqual({ copy: { n: 3, at: 9 } });
  });
  it('ignores broken stored counts', () => {
    store.set('sc.shareUsage', '{"copy":"often"}');
    noteShareUse('system:Mail', 3);
    expect(shareUsage()['system:Mail']).toEqual({ n: 1, at: 3 });
  });
});
