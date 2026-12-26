// Notification centre: every notification is kept here (newest last). Each notification has one of a fixed set of
// types (the catalogue below), and each type has a display policy: show (a toast), mute (only in the centre, counted
// as unread) or hide (not even kept). Errors can be muted but never hidden.
import { useSyncExternalStore } from 'react';
import { currentLang } from '../i18n';

export type NotifyPolicy = 'show' | 'mute' | 'hide';
export const POLICIES: NotifyPolicy[] = ['show', 'mute', 'hide'];

export type NotifyType = 'save' | 'capture' | 'clipboard' | 'edit' | 'file-change' | 'pdf' | 'share' | 'text' | 'app' | 'error';

export interface NotifyTypeInfo {
  id: NotifyType;
  /** English text, run through t() when shown. */
  label: string;
  description: string;
  defaultPolicy: NotifyPolicy;
  /** False for types that must always be kept (errors). */
  canHide: boolean;
  /**
   * True for the result of something just done (saved, captured, copied, shared): a new popup of this type takes the
   * place of the one on screen, whatever it says. The centre keeps them all.
   */
  latestOnly?: boolean;
}

/** Every type of notification, in the order they are listed in the centre and in Settings. */
export const NOTIFY_TYPES: readonly NotifyTypeInfo[] = [
  { id: 'save', label: 'Saved and exported', description: 'A file was saved or exported', defaultPolicy: 'show', canHide: true, latestOnly: true },
  { id: 'capture', label: 'Screenshots', description: 'A screenshot was captured or imported', defaultPolicy: 'show', canHide: true, latestOnly: true },
  { id: 'clipboard', label: 'Clipboard', description: 'Something was copied or pasted', defaultPolicy: 'show', canHide: true, latestOnly: true },
  { id: 'edit', label: 'Edits and undo', description: 'An edit was applied, or something can be undone', defaultPolicy: 'show', canHide: true },
  { id: 'file-change', label: 'Changes on disk', description: 'A file changed, moved or was recovered', defaultPolicy: 'show', canHide: true },
  { id: 'pdf', label: 'PDF', description: 'Something about a PDF document', defaultPolicy: 'show', canHide: true },
  { id: 'share', label: 'Sharing', description: 'An image was shared or handed to another app', defaultPolicy: 'show', canHide: true, latestOnly: true },
  { id: 'text', label: 'Text in images', description: 'Text was recognised or copied from an image', defaultPolicy: 'show', canHide: true, latestOnly: true },
  { id: 'app', label: 'App and system', description: 'Updates, permissions and other app messages', defaultPolicy: 'show', canHide: true },
  { id: 'error', label: 'Errors', description: 'Something went wrong. Can be muted, never hidden', defaultPolicy: 'show', canHide: false },
];

export const typeInfo = (type: NotifyType): NotifyTypeInfo => NOTIFY_TYPES.find((i) => i.id === type) ?? NOTIFY_TYPES[NOTIFY_TYPES.length - 1];
/** The policies a type can take. */
export const policiesFor = (type: NotifyType): NotifyPolicy[] => (typeInfo(type).canHide ? POLICIES : POLICIES.filter((p) => p !== 'hide'));

export interface NotifyEntry { id: number; kind: 'info' | 'error'; text: string; detail?: string; at: number; type: NotifyType }

const KEY = 'skitchcraft.notificationPolicies';
const MAX_ENTRIES = 200;

/** The stored policies that still mean something: known types only, valid values, only what differs from the default. */
export function migratePolicies(raw: unknown): Partial<Record<NotifyType, NotifyPolicy>> {
  const out: Partial<Record<NotifyType, NotifyPolicy>> = {};
  if (!raw || typeof raw !== 'object') return out;
  for (const info of NOTIFY_TYPES) {
    const p = (raw as Record<string, unknown>)[info.id];
    if (typeof p === 'string' && policiesFor(info.id).includes(p as NotifyPolicy) && p !== info.defaultPolicy) out[info.id] = p as NotifyPolicy;
  }
  return out;
}

function load(): Partial<Record<NotifyType, NotifyPolicy>> {
  try {
    const stored = localStorage.getItem(KEY);
    if (stored === null) return {};
    const kept = migratePolicies(JSON.parse(stored));
    localStorage.setItem(KEY, JSON.stringify(kept)); // drops keys of the old, text-based types
    return kept;
  } catch { return {}; }
}

interface State { entries: NotifyEntry[]; policies: Partial<Record<NotifyType, NotifyPolicy>>; unread: number }
let state: State = { entries: [], policies: typeof localStorage === 'undefined' ? {} : load(), unread: 0 };
let nextId = 1;
const subs = new Set<() => void>();
const set = (s: State) => { state = s; subs.forEach((f) => f()); };
const save = (policies: State['policies']) => { try { localStorage.setItem(KEY, JSON.stringify(policies)); } catch { /* kept for this session */ } };

export const policyOf = (type: NotifyType): NotifyPolicy => state.policies[type] ?? typeInfo(type).defaultPolicy;

export function setPolicy(type: NotifyType, p: NotifyPolicy) {
  const info = typeInfo(type);
  const next = policiesFor(type).includes(p) ? p : 'mute';
  const policies = { ...state.policies };
  if (next === info.defaultPolicy) delete policies[type]; else policies[type] = next;
  save(policies);
  set({ ...state, policies });
}

export function resetPolicies() {
  save({});
  set({ ...state, policies: {} });
}

/** Records a notification (an `error` type is drawn as an error); returns how it should be shown. */
export function record(type: NotifyType, text: string, detail?: string): NotifyPolicy {
  const p = policyOf(type);
  if (p === 'hide') return p;
  const e: NotifyEntry = { id: nextId++, kind: type === 'error' ? 'error' : 'info', text, detail, at: Date.now(), type };
  // a repeat of the last entry replaces it, so the centre keeps one line with the latest time
  const last = state.entries[state.entries.length - 1];
  const repeat = !!last && last.type === type && last.text === text && last.detail === detail;
  const kept = repeat ? state.entries.slice(0, -1) : state.entries;
  const counts = p === 'mute' && !(repeat && state.unread);
  set({ ...state, entries: [...kept, e].slice(-MAX_ENTRIES), unread: state.unread + (counts ? 1 : 0) });
  return p;
}

export const markRead = () => { if (state.unread) set({ ...state, unread: 0 }); };
export const clearEntries = () => set({ ...state, entries: [], unread: 0 });
export const clearType = (type: NotifyType) => set({ ...state, entries: state.entries.filter((e) => e.type !== type) });

export interface NotifySection { info: NotifyTypeInfo; entries: NotifyEntry[] }

/** One section per catalogue type that has entries, in catalogue order; entries newest first. */
export function sectionsOf(entries: readonly NotifyEntry[]): NotifySection[] {
  const out: NotifySection[] = [];
  for (const info of NOTIFY_TYPES) {
    const mine = entries.filter((e) => e.type === info.id).sort((a, b) => b.at - a.at || b.id - a.id);
    if (mine.length) out.push({ info, entries: mine });
  }
  return out;
}

/** "now", "5 min. ago", "2 hr. ago", "yesterday"… in the interface language. */
export function relativeTime(at: number, now = Date.now(), lang = currentLang()): string {
  const secs = Math.round((at - now) / 1000);
  const rtf = new Intl.RelativeTimeFormat(lang, { numeric: 'auto', style: 'short' });
  const abs = Math.abs(secs);
  if (abs < 45) return rtf.format(0, 'second');
  if (abs < 3600) return rtf.format(Math.round(secs / 60), 'minute');
  if (abs < 86400) return rtf.format(Math.round(secs / 3600), 'hour');
  return rtf.format(Math.round(secs / 86400), 'day');
}

/** The current state, for code outside React. */
export const notificationsNow = (): State => state;

export function useNotifications(): State {
  return useSyncExternalStore((f) => { subs.add(f); return () => subs.delete(f); }, () => state);
}
