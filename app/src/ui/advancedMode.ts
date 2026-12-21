// The Advanced switch of the top bar: shows the advanced image tools, the info / history / notification panels
// and every option of the Save As and Export sheets. Kept in localStorage; every hook user re-renders when it changes.
import { useSyncExternalStore } from 'react';

const KEY = 'sc.advancedBar';
const listeners = new Set<() => void>();

function read(): boolean { try { return localStorage.getItem(KEY) === '1'; } catch { return false; } }
let current = read();

/** Advanced mode is on (read outside React, e.g. when a dialog opens). */
export function isAdvanced(): boolean { return current; }

export function setAdvanced(on: boolean): void {
  current = on;
  try { localStorage.setItem(KEY, on ? '1' : '0'); } catch { /* storage off */ }
  for (const l of listeners) l();
}

/** Called when advanced mode changes (outside React). */
export function subscribeAdvanced(l: () => void): () => void { listeners.add(l); return () => { listeners.delete(l); }; }

/** [advanced, setAdvanced] */
export function useAdvanced(): [boolean, (on: boolean) => void] {
  return [useSyncExternalStore(subscribeAdvanced, isAdvanced, isAdvanced), setAdvanced];
}
