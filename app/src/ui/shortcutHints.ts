// Shortcut hints in the interface (key badges, "(⌘O)" in tooltips, the tool's keys beside the image).
// Shown only in advanced mode, and only while the "Show shortcuts" switch is on. Simple mode never shows them.
// The Keyboard shortcuts sheet always shows its keys.
import { useSyncExternalStore } from 'react';
import { isAdvanced, subscribeAdvanced } from './advancedMode';

/** The switch (per-viewer); kept under the start screen's old key so the choice carries over. */
export const SHOW_KEYS_KEY = 'skitch.emptyShowShortcuts';
const listeners = new Set<() => void>();

function readPref(): boolean {
  try { const v = localStorage.getItem(SHOW_KEYS_KEY); return v == null ? true : JSON.parse(v) === true; } catch { return true; }
}
let pref = readPref();

/** The "Show shortcuts" switch is on (it only matters in advanced mode). */
export const showKeysPref = (): boolean => pref;

export function setShowKeysPref(on: boolean): void {
  pref = on;
  try { localStorage.setItem(SHOW_KEYS_KEY, JSON.stringify(on)); } catch { /* storage off */ }
  changed();
}

/** Shortcut hints are shown now: advanced mode and the switch on. */
export const keysShown = (): boolean => isAdvanced() && pref;

/** `label (keys)` when hints are shown, else `label`. */
export const keyTip = (label: string, keys: string | null | undefined): string => (keys && keysShown() ? `${label} (${keys})` : label);

function changed(): void { syncRoot(); for (const l of listeners) l(); }

/** `<html data-keys="off">` hides every key badge (`kbd`) except the shortcuts sheet's. */
function syncRoot(): void {
  if (typeof document === 'undefined') return;
  document.documentElement.dataset.keys = keysShown() ? 'on' : 'off';
}
syncRoot();
subscribeAdvanced(changed);

function subscribe(l: () => void): () => void { listeners.add(l); return () => { listeners.delete(l); }; }

/** Hints shown (re-renders when advanced mode or the switch changes). */
export function useKeysShown(): boolean { return useSyncExternalStore(subscribe, keysShown, keysShown); }

// Text labels on buttons: one per-viewer switch (under "Show shortcuts" in advanced mode). It applies in both modes,
// so switching advanced mode never changes a button's width.
export const SHOW_LABELS_KEY = 'skitch.showLabels';
function readLabels(): boolean {
  try { const v = localStorage.getItem(SHOW_LABELS_KEY); return v == null ? true : JSON.parse(v) === true; } catch { return true; }
}
let labels = readLabels();

/** Buttons show their text labels. */
export const labelsShown = (): boolean => labels;

export function setLabelsShown(on: boolean): void {
  labels = on;
  try { localStorage.setItem(SHOW_LABELS_KEY, JSON.stringify(on)); } catch { /* storage off */ }
  syncLabels(); for (const l of listeners) l();
}

/** `<html data-labels="off">` hides the `.lbl` texts of buttons. */
function syncLabels(): void {
  if (typeof document === 'undefined') return;
  document.documentElement.dataset.labels = labels ? 'on' : 'off';
}
syncLabels();

/** Labels shown (re-renders when the switch changes). */
export function useLabelsShown(): boolean { return useSyncExternalStore(subscribe, labelsShown, labelsShown); }
