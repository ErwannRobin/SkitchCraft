// "Timed capture": the area is picked, then a countdown runs before the picture, so a menu, a tooltip or a hover state can be opened first.
import type { CaptureMode } from '../lib/types';
import { loadJson, saveJson } from '../ui/storage';

/** Seconds offered before the capture. */
export const TIMED_DELAYS = [3, 5, 10] as const;
const MODES: readonly CaptureMode[] = ['region', 'window', 'screen'];
const KEY = 'sc.timedCapture';

export interface TimedChoice { mode: CaptureMode; delay: number }

const valid = (v: unknown): v is TimedChoice => {
  const c = v as TimedChoice | null;
  return !!c && MODES.includes(c.mode) && (TIMED_DELAYS as readonly number[]).includes(c.delay);
};

/** The last choice, kept to a mode offered here (`modes`, in menu order). */
export function loadTimedChoice(modes: readonly CaptureMode[]): TimedChoice {
  const c = loadJson<TimedChoice>(KEY, { mode: 'region', delay: 5 }, valid);
  return modes.length && !modes.includes(c.mode) ? { ...c, mode: modes[0] } : c;
}

export function saveTimedChoice(c: TimedChoice): void { saveJson(KEY, c); }
