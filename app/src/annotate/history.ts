import { showLanguage } from '../languages/languages';
import type { Annotation, Backdrop, ImageSummary, Rect } from '../lib/types';

/**
 * Undo state (v3). `pastCrop`/`pastImage`/`pastBackdrop` and `futureCrop`/`futureImage`/`futureBackdrop` run parallel to
 * `past`/`future`: the applied crop, the image and the backdrop that went with each list snapshot. `image` null = the
 * navigation document's own image; `backdrop` null = none.
 */
export interface History {
  list: Annotation[]; crop: Rect | null; image: ImageSummary | null; backdrop: Backdrop | null;
  past: Annotation[][]; pastCrop: (Rect | null)[]; pastImage: (ImageSummary | null)[]; pastBackdrop: (Backdrop | null)[];
  future: Annotation[][]; futureCrop: (Rect | null)[]; futureImage: (ImageSummary | null)[]; futureBackdrop: (Backdrop | null)[];
}

export const EMPTY_HISTORY: History = {
  list: [], crop: null, image: null, backdrop: null,
  past: [], pastCrop: [], pastImage: [], pastBackdrop: [], future: [], futureCrop: [], futureImage: [], futureBackdrop: [],
};

/** Undo memory limit (PRD §6.2): older steps are dropped together with their crop and image entries. */
export const MAX_UNDO_STEPS = 100;
const capped = (s: History): History => {
  const extra = s.past.length - MAX_UNDO_STEPS;
  return extra <= 0 ? s : { ...s, past: s.past.slice(extra), pastCrop: s.pastCrop.slice(extra), pastImage: s.pastImage.slice(extra), pastBackdrop: s.pastBackdrop.slice(extra) };
};

/** A new undo step; clears the redo stack. Crop, image and backdrop default to the current ones. */
export function historyPush(s: History, list: Annotation[], crop: Rect | null = s.crop, image: ImageSummary | null = s.image, backdrop: Backdrop | null = s.backdrop): History {
  return capped({
    ...s, list, crop, image, backdrop,
    past: [...s.past, s.list], pastCrop: [...s.pastCrop, s.crop], pastImage: [...s.pastImage, s.image], pastBackdrop: [...s.pastBackdrop, s.backdrop],
    future: [], futureCrop: [], futureImage: [], futureBackdrop: [],
  });
}
/** Record `base` (the list before a drag) as one undo step; the live list is already updated. */
export function historyCommit(s: History, base: Annotation[]): History {
  return capped({
    ...s, past: [...s.past, base], pastCrop: [...s.pastCrop, s.crop], pastImage: [...s.pastImage, s.image], pastBackdrop: [...s.pastBackdrop, s.backdrop],
    future: [], futureCrop: [], futureImage: [], futureBackdrop: [],
  });
}
export function historySetCrop(s: History, crop: Rect | null): History {
  return JSON.stringify(s.crop) === JSON.stringify(crop) ? s : historyPush(s, s.list, crop);
}
/** Sets, changes or removes (null) the backdrop: one undo step, none when nothing changes. */
export function historySetBackdrop(s: History, backdrop: Backdrop | null): History {
  return JSON.stringify(s.backdrop) === JSON.stringify(backdrop) ? s : historyPush(s, s.list, s.crop, s.image, backdrop);
}
/** Every state, the past and future ones too, read in `lang` (languages/languages.ts). Not an undo step: only the view changes. */
export function historyShowLanguage(s: History, lang: string): History {
  const show = (l: Annotation[]) => showLanguage(l, lang);
  const list = show(s.list);
  return list === s.list ? s : { ...s, list, past: s.past.map(show), future: s.future.map(show) };
}
export function historyUndo(s: History): History {
  if (!s.past.length) return s;
  return {
    list: s.past[s.past.length - 1], crop: s.pastCrop[s.pastCrop.length - 1] ?? null, image: s.pastImage[s.pastImage.length - 1] ?? null,
    backdrop: s.pastBackdrop[s.pastBackdrop.length - 1] ?? null,
    past: s.past.slice(0, -1), pastCrop: s.pastCrop.slice(0, -1), pastImage: s.pastImage.slice(0, -1), pastBackdrop: s.pastBackdrop.slice(0, -1),
    future: [s.list, ...s.future], futureCrop: [s.crop, ...s.futureCrop], futureImage: [s.image, ...s.futureImage], futureBackdrop: [s.backdrop, ...s.futureBackdrop],
  };
}
export function historyRedo(s: History): History {
  if (!s.future.length) return s;
  return {
    list: s.future[0], crop: s.futureCrop[0] ?? null, image: s.futureImage[0] ?? null, backdrop: s.futureBackdrop[0] ?? null,
    past: [...s.past, s.list], pastCrop: [...s.pastCrop, s.crop], pastImage: [...s.pastImage, s.image], pastBackdrop: [...s.pastBackdrop, s.backdrop],
    future: s.future.slice(1), futureCrop: s.futureCrop.slice(1), futureImage: s.futureImage.slice(1), futureBackdrop: s.futureBackdrop.slice(1),
  };
}

/**
 * Takes annotations out of every state, the past and future ones too, so undo and redo never bring them back. Steps that
 * then change nothing go. This is not an undo step.
 */
export function historyForget(s: History, ids: ReadonlySet<string>): History {
  if (!ids.size) return s;
  const without = (l: Annotation[]) => (l.some((a) => ids.has(a.id)) ? l.filter((a) => !ids.has(a.id)) : l);
  const list = without(s.list);
  const past = s.past.map((l, i) => ({ list: without(l), crop: s.pastCrop[i], image: s.pastImage[i], backdrop: s.pastBackdrop[i] }));
  const future = s.future.map((l, i) => ({ list: without(l), crop: s.futureCrop[i], image: s.futureImage[i], backdrop: s.futureBackdrop[i] }));
  const now = { list, crop: s.crop, image: s.image, backdrop: s.backdrop };
  type State = typeof now;
  const same = (a: State, b: State) => a.crop === b.crop && a.image === b.image && a.backdrop === b.backdrop
    && a.list.length === b.list.length && a.list.every((x, i) => x === b.list[i]);
  // each state is compared with its neighbor on the side of the current one, which stays
  const p = past.filter((x, i) => !same(x, past[i + 1] ?? now)), f = future.filter((x, i) => !same(x, future[i - 1] ?? now));
  return {
    ...now,
    past: p.map((x) => x.list), pastCrop: p.map((x) => x.crop), pastImage: p.map((x) => x.image), pastBackdrop: p.map((x) => x.backdrop),
    future: f.map((x) => x.list), futureCrop: f.map((x) => x.crop), futureImage: f.map((x) => x.image), futureBackdrop: f.map((x) => x.backdrop),
  };
}

/**
 * True when `next` is `cur` moved one step forward in its own history: its annotations, crop, picture and backdrop are
 * those of the next step (the same values, not equal copies). Such a change drops no later step, so nothing is asked.
 * Every part counts: a step that only changes the crop or the backdrop keeps the list of the step before it, so the
 * list alone would take a new backdrop (or crop, or picture edit) made right before such a step for a redo.
 */
export function isRedoOf(cur: History, next: History): boolean {
  return next.past.length === cur.past.length + 1 && cur.future.length > 0 && next.list === cur.future[0]
    && next.crop === (cur.futureCrop[0] ?? null) && next.image === (cur.futureImage[0] ?? null) && next.backdrop === (cur.futureBackdrop[0] ?? null);
}

/** docIds of every image a stored history references (current, past and future steps). */
export function historyDocIds(h: History): number[] {
  const ids = new Set<number>();
  for (const im of [h.image, ...h.pastImage, ...h.futureImage]) if (im) ids.add(im.docId);
  return [...ids];
}

/** Undo of the image edit that produced `docId`, only while it is the latest step; null otherwise. */
export function historyUndoImageEdit(s: History, docId: number): History | null {
  if (s.image?.docId !== docId || !s.past.length) return null;
  const prev = s.pastImage[s.pastImage.length - 1] ?? null;
  return prev?.docId === docId ? null : historyUndo(s);
}
