// Dirty tracking (docs/p0-completion.md "Dirty tracking, prompts and quit"). Pure: no React, no backend.
import type { History } from '../annotate/history';
import { mainForm } from '../languages/languages';
import type { Annotation, Backdrop, Rect } from '../lib/types';

/** What was last opened, restored or saved for one navigation key. `'unsaved'` = a document with no file yet (capture, paste). */
export type Baseline = { list: Annotation[]; crop: Rect | null; imageDocId: number | null; backdrop?: Backdrop | null } | 'unsaved';

/** An item opened from a file starts at an empty history. */
export const CLEAN_BASELINE: Baseline = { list: [], crop: null, imageDocId: null };

export const baselineFrom = (h: History): Baseline => ({ list: h.list, crop: h.crop, imageDocId: h.image?.docId ?? null, backdrop: h.backdrop });

const sameCrop = (a: Rect | null, b: Rect | null) =>
  a === b || (!!a && !!b && a.x === b.x && a.y === b.y && a.width === b.width && a.height === b.height);

const sameBackdrop = (a: Backdrop | null | undefined, b: Backdrop | null | undefined) =>
  (a ?? null) === (b ?? null) || (!!a && !!b && JSON.stringify(a) === JSON.stringify(b));

/** Same list by reference (the undo stack shares arrays) or by value. */
export function sameList(a: readonly Annotation[], b: readonly Annotation[]): boolean {
  if (a === b) return true;
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i] && JSON.stringify(a[i]) !== JSON.stringify(b[i])) return false;
  return true;
}

/** `b` undefined = never saved or restored: compared with an empty history. */
export function isDirty(h: History, b: Baseline | undefined): boolean {
  if (b === 'unsaved') return true;
  const base = b ?? CLEAN_BASELINE as Exclude<Baseline, 'unsaved'>;
  // the language shown on screen is not a change of the document
  return !sameList(mainForm(h.list), mainForm(base.list)) || !sameCrop(h.crop, base.crop) || (h.image?.docId ?? null) !== base.imageDocId || !sameBackdrop(h.backdrop, base.backdrop);
}

/** Navigation keys with unsaved changes. `current` (the live annotator state) wins over a stale stored copy. */
export function dirtyKeys(
  current: { key: string; history: History } | null,
  stored: Iterable<[string, History]>,
  baselines: ReadonlyMap<string, Baseline>,
): string[] {
  const out: string[] = [];
  if (current && isDirty(current.history, baselines.get(current.key))) out.push(current.key);
  for (const [k, h] of stored) if (k !== current?.key && isDirty(h, baselines.get(k))) out.push(k);
  return out;
}

/** Whether a history left behind on navigation must be kept: it has undo state, an edited image, or unsaved changes. */
export function shouldKeepHistory(h: History, b: Baseline | undefined): boolean {
  return h.list.length > 0 || h.past.length > 0 || h.future.length > 0 || !!h.crop || !!h.image || !!h.backdrop || isDirty(h, b);
}
