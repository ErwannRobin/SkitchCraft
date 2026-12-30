// Names for the steps of the history, worked out by comparing each state with the one before it. Pure.
import type { Annotation } from '../lib/types';
import { canBeDraft } from './draft';
import { isLanguagesNote, languagesOf } from '../languages/languages';
import { isLinkNote } from '../viewer/pdfLinks';
import type { HistoryState } from './useAnnotator';

const isLine = (a: Annotation) => a.kind === 'arrow' && a.head === false;
export const KIND_NAME: Record<Annotation['kind'], string> = {
  arrow: 'Arrow', rect: 'Rectangle', ellipse: 'Ellipse', triangle: 'Triangle', text: 'Text', marker: 'Step', stamp: 'Stamp', emoji: 'Emoji',
  highlight: 'Highlight', pen: 'Drawing', redaction: 'Obscured area', image: 'Image',
};

/** What changed from `a` to `b`: a template (English, with {what} / {n}) and its values. */
export interface StepName { text: string; vars?: Record<string, string | number>; kind?: Annotation['kind'] }

const same = (x: Annotation, y: Annotation) => x === y || JSON.stringify(x) === JSON.stringify(y);
const moved = (x: Annotation, y: Annotation) => {
  const strip = (a: Annotation) => JSON.stringify(a, (k, v) => (['position', 'bounds', 'start', 'end', 'via', 'via2', 'points', 'x', 'y'].includes(k) ? undefined : v));
  return strip(x) === strip(y);
};

const cleaned = (a: Annotation) => (canBeDraft(a) ? { ...a, draft: undefined } : a);

export function describeStep(a: HistoryState, b: HistoryState): StepName {
  if ((a.image?.docId ?? null) !== (b.image?.docId ?? null)) return { text: b.image ? 'Image edited' : 'Original image' };
  if (JSON.stringify(a.crop) !== JSON.stringify(b.crop)) return { text: b.crop ? 'Cropped' : 'Crop removed' };
  if (JSON.stringify(a.backdrop ?? null) !== JSON.stringify(b.backdrop ?? null)) return { text: !b.backdrop ? 'Backdrop removed' : a.backdrop ? 'Backdrop changed' : 'Backdrop added' };
  const before = new Map(a.list.map((x) => [x.id, x])), after = new Map(b.list.map((x) => [x.id, x]));
  const added = b.list.filter((x) => !before.has(x.id));
  const removed = a.list.filter((x) => !after.has(x.id));
  const changed = b.list.filter((x) => before.has(x.id) && !same(before.get(x.id)!, x));
  // a change to the links of a PDF page (invisible notes) is named for what the user did
  const notes = [...added, ...removed, ...changed];
  if (notes.some(isLanguagesNote)) {
    const l = languagesOf(a.list), m = languagesOf(b.list), n = (x: typeof l) => x?.others.length ?? 0;
    return { text: n(m) > n(l) ? 'Language added' : n(m) < n(l) ? 'Language removed' : 'Languages changed' };
  }
  if (notes.length && notes.every(isLinkNote)) {
    const link = (x: Annotation) => (x.kind === 'highlight' ? x.link : undefined);
    const nowGone = added.some((x) => link(x)?.removed) || changed.some((x) => link(x)?.removed && !link(before.get(x.id)!)?.removed) || (removed.length > 0 && !added.length && !changed.length);
    if (nowGone) return { text: 'Link removed' };
    return changed.length || added.some((x) => link(x)?.replaces !== undefined) ? { text: 'Link changed' } : { text: 'Link added' };
  }
  const one = (list: Annotation[]) => (list.length === 1 ? { what: isLine(list[0]) ? 'Line' : KIND_NAME[list[0].kind] } : null);
  if (added.length && removed.length === 1 && added.length === 1 && added[0].kind === 'text' && removed[0].kind === 'rect') return { text: 'Text replaced' };
  if (added.length && !removed.length) {
    if (added.length === 1 && added[0].kind === 'text' && added[0].line) return { text: 'Text replaced' };
    return one(added) ? { text: 'Added {what}', vars: one(added)!, kind: added[0].kind } : { text: 'Added {n} items', vars: { n: added.length } };
  }
  if (removed.length && !added.length) {
    return one(removed) ? { text: 'Deleted {what}', vars: one(removed)!, kind: removed[0].kind } : { text: 'Deleted {n} items', vars: { n: removed.length } };
  }
  if (changed.length && !added.length && !removed.length) {
    if (changed.every((x) => same(cleaned(before.get(x.id)!), cleaned(x)))) return { text: 'Style changed' };
    const allMoved = changed.every((x) => moved(before.get(x.id)!, x));
    if (allMoved) return one(changed) ? { text: 'Moved {what}', vars: one(changed)!, kind: changed[0].kind } : { text: 'Moved {n} items', vars: { n: changed.length } };
    return one(changed) ? { text: 'Changed {what}', vars: one(changed)!, kind: changed[0].kind } : { text: 'Changed {n} items', vars: { n: changed.length } };
  }
  const order = a.list.map((x) => x.id).join() !== b.list.map((x) => x.id).join();
  if (order && !added.length && !removed.length) return { text: 'Reordered' };
  return { text: 'Edited' };
}
