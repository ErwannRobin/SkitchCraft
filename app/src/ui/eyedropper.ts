// The pipette: a tiny module store. Whoever asks for a colour (a colour well, the options bar) calls `startEyedropper`;
// ImageCanvas shows the overlay while `useEyedropper()` is true and reports the pick through `finishEyedropper`.
import { useSyncExternalStore } from 'react';
import type { Color } from '../lib/types';
import { addCustomColour } from './color';

let pending: ((c: Color) => void) | null = null;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());

/** Starts picking a colour from the image. Only one pipette at a time: an earlier one is dropped without a pick. */
export function startEyedropper(onPick: (c: Color) => void): void {
  pending = onPick;
  emit();
}

/** Ends the mode without a pick. */
export function cancelEyedropper(): void {
  if (!pending) return;
  pending = null;
  emit();
}

/** The overlay's pick: ends the mode, remembers the colour among the custom ones and hands it to the asker. */
export function finishEyedropper(c: Color): void {
  const done = pending;
  if (!done) return;
  pending = null;
  addCustomColour(c);
  emit();
  done(c);
}

export const eyedropperActive = (): boolean => pending !== null;

const subscribe = (l: () => void) => { listeners.add(l); return () => { listeners.delete(l); }; };

/** True while the pipette is waiting for a click on the image. */
export function useEyedropper(): boolean {
  return useSyncExternalStore(subscribe, eyedropperActive);
}
