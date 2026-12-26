// Which share destinations this person uses most (issue #327). Counted on this device only: the counts live in
// localStorage and are never sent anywhere. The most used destinations become one-click buttons next to the Share
// button and come first in the Export sheet.
import { useSyncExternalStore } from 'react';
import { loadJson, saveJson } from '../ui/storage';
import type { SendTarget } from './sendTargets';

/** How many times a destination was used, and when it last was (ms since the epoch). */
export interface ShareUse { n: number; at: number }
/** By target id (`SendTarget.id`). */
export type ShareUsage = Readonly<Record<string, ShareUse>>;

/** At most this many quick buttons next to Share. */
export const QUICK_MAX = 3;
/** Destinations remembered: services and cloud folders come and go, the list must not grow for ever. */
export const USAGE_KEEP = 40;

const isUse = (u: unknown): u is ShareUse => typeof u === 'object' && u !== null
  && Number.isFinite((u as ShareUse).n) && (u as ShareUse).n > 0 && Number.isFinite((u as ShareUse).at);
export const isShareUsage = (v: unknown): v is ShareUsage => typeof v === 'object' && v !== null && !Array.isArray(v) && Object.values(v).every(isUse);

/**
 * Ids, most used first. Equal counts: the most recently used first (then by id, so the order never depends on how the
 * counts are stored). The order only changes when one destination overtakes another, not after every share.
 */
export function rankShareUse(usage: ShareUsage): string[] {
  return Object.keys(usage).sort((a, b) => usage[b].n - usage[a].n || usage[b].at - usage[a].at || (a < b ? -1 : a > b ? 1 : 0));
}

/** `usage` after one more use of `id` at `now`. Beyond `USAGE_KEEP` destinations the least used ones are forgotten. */
export function recordShareUse(usage: ShareUsage, id: string, now: number): ShareUsage {
  const next: Record<string, ShareUse> = { ...usage, [id]: { n: (usage[id]?.n ?? 0) + 1, at: now } };
  const ids = rankShareUse(next);
  if (ids.length <= USAGE_KEEP) return next;
  // the one just used always stays, even as the least used of all
  const keep = [...ids.filter((x) => x !== id).slice(0, USAGE_KEEP - 1), id];
  return Object.fromEntries(keep.map((x) => [x, next[x]]));
}

/**
 * The quick buttons: the `max` most used destinations among `targets` (what can be offered here, now), most used
 * first. Nothing until a destination was really used. A destination that is not offered here (a service of another
 * system, a cloud folder that is gone) leaves its place to the next one; one that is offered but cannot take this
 * picture (`reason`) keeps its place, so the buttons do not move from one picture to the next.
 * Share link is never one of them: it has its own button next to Share.
 */
export function quickShareTargets(usage: ShareUsage, targets: readonly SendTarget[], max = QUICK_MAX): SendTarget[] {
  const byId = new Map(targets.map((x) => [x.id, x]));
  const out: SendTarget[] = [];
  for (const id of rankShareUse(usage)) {
    if (out.length >= max) break;
    const x = id === 'link' ? undefined : byId.get(id);
    if (x) out.push(x);
  }
  return out;
}

/**
 * The tiles of the Export sheet with the used destinations first, most used first. The others keep their order, and
 * Share link keeps the first place.
 */
export function usedFirst(targets: readonly SendTarget[], usage: ShareUsage): SendTarget[] {
  const rank = new Map(rankShareUse(usage).map((id, i) => [id, i]));
  const place = (x: SendTarget) => (x.id === 'link' ? -1 : rank.get(x.id) ?? Number.MAX_SAFE_INTEGER);
  return targets.map((x, i) => ({ x, i })).sort((a, b) => place(a.x) - place(b.x) || a.i - b.i).map((o) => o.x);
}

/** Width of one quick button, and of what their group adds (its border, the gap before it), in px: styles.css `.quick-share`. */
export const QUICK_BUTTON_PX = 32;
export const QUICK_GROUP_PX = 6;

/**
 * Width (px) the top bar has left for the quick buttons once everything else has its room. `bar` is the bar without
 * its padding, `gap` the space between its three zones, `center` and `right` what those zones hold without the quick
 * buttons, and `left` the room the document's name keeps. The left and right zones share what the centre leaves in
 * equal parts, so the left one gets the smaller of a half and what the right one leaves.
 */
export function quickShareFree(o: { bar: number; gap: number; left: number; center: number; right: number }): number {
  return o.bar - o.center - 2 * o.gap - o.left - Math.max(o.left, o.right);
}

/**
 * How many of `count` quick buttons the top bar has room for, with `free` px left for them (`quickShareFree`): the
 * buttons are the first thing to go in a narrow window, the least used one first.
 */
export function quickShareRoom(free: number, count: number): number {
  if (!(free > 0) || !(count > 0)) return 0;
  return Math.max(0, Math.min(Math.floor(count), Math.floor((free - QUICK_GROUP_PX) / QUICK_BUTTON_PX)));
}

// ---- the stored counts and the setting (Settings, "Export defaults")

const USAGE_KEY = 'sc.shareUsage';
const OFF_KEY = 'sc.shareUsage.off';
const NONE: ShareUsage = Object.freeze({});
const isBool = (v: unknown): v is boolean => typeof v === 'boolean';
const listeners = new Set<() => void>();

let usage: ShareUsage = loadJson<ShareUsage>(USAGE_KEY, NONE, isShareUsage);
let on = !loadJson(OFF_KEY, false, isBool);

/** Reads the stored counts and the setting again (another window changed them). */
export function reloadShareUsage(): void {
  usage = loadJson<ShareUsage>(USAGE_KEY, NONE, isShareUsage);
  on = !loadJson(OFF_KEY, false, isBool);
  for (const l of listeners) l();
}
// another window of the app shared a picture, or changed the setting
if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
  window.addEventListener('storage', (e) => { if (e.key === null || e.key === USAGE_KEY || e.key === OFF_KEY) reloadShareUsage(); });
}

/** The most used destinations are remembered and put first (the setting; on by default). */
export function shareUsageOn(): boolean { return on; }

/** Turning it off hides the quick buttons and stops the counting; the counts so far are kept for when it comes back. */
export function setShareUsageOn(value: boolean): void {
  on = value;
  saveJson(OFF_KEY, !value);
  for (const l of listeners) l();
}

/** The counts to rank with: none while the setting is off. */
export function shareUsage(): ShareUsage { return on ? usage : NONE; }

/** A picture really went to the destination `id` (never called for a cancelled or failed share). */
export function noteShareUse(id: string, now: number = Date.now()): void {
  if (!on || !id) return;
  // read again first: another window may have counted since
  usage = recordShareUse(loadJson<ShareUsage>(USAGE_KEY, usage, isShareUsage), id, now);
  saveJson(USAGE_KEY, usage);
  for (const l of listeners) l();
}

function subscribe(l: () => void): () => void { listeners.add(l); return () => { listeners.delete(l); }; }

/** The counts (none while the setting is off); the component renders again when they change. */
export function useShareUsage(): ShareUsage { return useSyncExternalStore(subscribe, shareUsage, shareUsage); }
