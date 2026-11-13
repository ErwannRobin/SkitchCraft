// Notification centre: every notification is kept here (newest last), and each type of notification has a display
// policy: show (a toast), mute (only in the centre, counted as unread) or hide (not even kept).
import { useSyncExternalStore } from 'react';

export type NotifyPolicy = 'show' | 'mute' | 'hide';
export const POLICIES: NotifyPolicy[] = ['show', 'mute', 'hide'];
export interface NotifyEntry { id: number; kind: 'info' | 'error'; text: string; detail?: string; at: number; type: string }

const KEY = 'skitchcraft.notificationPolicies';
const MAX_ENTRIES = 200;

/** The type of a notification: its text without the parts that change (names in quotes, numbers). */
export const notifyType = (text: string): string =>
  text.replace(/“[^”]*”/g, '“…”').replace(/"[^"]*"/g, '"…"').replace(/\d+([.,]\d+)*/g, '#').trim();

function load(): Record<string, NotifyPolicy> {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Record<string, unknown>;
    return Object.fromEntries(Object.entries(v).filter((e): e is [string, NotifyPolicy] => POLICIES.includes(e[1] as NotifyPolicy)));
  } catch { return {}; }
}

interface State { entries: NotifyEntry[]; policies: Record<string, NotifyPolicy>; unread: number; samples: Record<string, string> }
let state: State = { entries: [], policies: typeof localStorage === 'undefined' ? {} : load(), unread: 0, samples: {} };
let nextId = 1;
const subs = new Set<() => void>();
const set = (s: State) => { state = s; subs.forEach((f) => f()); };

export const policyOf = (type: string): NotifyPolicy => state.policies[type] ?? 'show';

export function setPolicy(type: string, p: NotifyPolicy) {
  const policies = { ...state.policies };
  if (p === 'show') delete policies[type]; else policies[type] = p;
  try { localStorage.setItem(KEY, JSON.stringify(policies)); } catch { /* kept for this session */ }
  set({ ...state, policies });
}

/** Records a notification; returns how it should be shown. */
export function record(kind: NotifyEntry['kind'], text: string, detail?: string): NotifyPolicy {
  const type = notifyType(text);
  const p = policyOf(type);
  if (p === 'hide') return p;
  const e: NotifyEntry = { id: nextId++, kind, text, detail, at: Date.now(), type };
  set({ ...state, entries: [...state.entries, e].slice(-MAX_ENTRIES), unread: state.unread + (p === 'mute' ? 1 : 0), samples: { ...state.samples, [type]: text } });
  return p;
}

export const markRead = () => { if (state.unread) set({ ...state, unread: 0 }); };
export const clearEntries = () => set({ ...state, entries: [], unread: 0 });

/** Types the user can set: those seen in this session and those with a stored policy. */
export function knownTypes(s: State = state): { type: string; sample: string }[] {
  const types = new Set([...Object.keys(s.policies), ...s.entries.map((e) => e.type)]);
  return [...types].map((type) => ({ type, sample: s.samples[type] ?? type })).sort((a, b) => a.sample.localeCompare(b.sample));
}

export function useNotifications(): State {
  return useSyncExternalStore((f) => { subs.add(f); return () => subs.delete(f); }, () => state);
}
