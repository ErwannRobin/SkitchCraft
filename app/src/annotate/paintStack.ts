// What the annotation layer draws, from the bottom up, and the part of it a magnifier shows enlarged. Pure.
import type { Annotation, Rect } from '../lib/types';
import { drawnBounds } from './draft';
import { padRect, rectsIntersect, type Measure } from './geometry';
import { isMagnifier, lensOf } from './magnifier';

/** One thing drawn: an annotation (`live`: the one being drawn) or the spotlights' dim layer. */
export type StackEntry = { t: 'item'; a: Annotation; live?: boolean } | { t: 'dim' };

/**
 * `ordered` (paint order) with the edited lines of a PDF page's own text moved under everything drawn on the page:
 * just after the image layers and the redactions, before any other annotation. They are the page's content, so the
 * spotlights' dim layer darkens them and a magnifier shows them, wherever these are in the list, as in the saved PDF
 * (where they are text of the page, or drawn first on a page saved as a picture: `with_baked_edits`). The same array
 * when nothing moves.
 */
export function pageTextFirst(ordered: Annotation[]): Annotation[] {
  const isLine = (a: Annotation) => a.kind === 'text' && !!a.line;
  const drawn = (a: Annotation) => a.kind !== 'image' && a.kind !== 'redaction' && !isLine(a);
  const i = ordered.findIndex(drawn);
  if (i < 0 || !ordered.slice(i + 1).some(isLine)) return ordered;
  return [...ordered.slice(0, i), ...ordered.slice(i).filter(isLine), ...ordered.slice(i).filter((a) => !isLine(a))];
}

/**
 * The stack of the layer. `ordered`: the annotations in paint order. The dim layer comes just under the spotlight
 * `dimAt`. A redaction being drawn sits with the redactions (after the entry `draftAfter`, or first when that is -1),
 * any other draft on top. `hidden`: the text being edited, shown by its editor instead.
 */
export function paintStack(ordered: Annotation[], o: { dimAt?: string; draft?: Annotation | null; draftAfter?: number; hidden?: string | null }): StackEntry[] {
  const out: StackEntry[] = [], draft = o.draft ?? null, redaction = draft?.kind === 'redaction' ? draft : null;
  if (redaction && (o.draftAfter ?? -1) < 0) out.push({ t: 'item', a: redaction, live: true });
  ordered.forEach((a, i) => {
    if (o.dimAt !== undefined && a.id === o.dimAt) out.push({ t: 'dim' });
    if (a.id !== o.hidden) out.push({ t: 'item', a });
    if (redaction && i === o.draftAfter) out.push({ t: 'item', a: redaction, live: true });
  });
  if (draft && o.dimAt !== undefined && o.dimAt === draft.id) out.push({ t: 'dim' });
  if (draft && !redaction) out.push({ t: 'item', a: draft, live: true });
  return out;
}

const reaches = new WeakMap<Annotation, Rect>();
/** The area an annotation may paint on: its body, its halo and the tail of its shadow (a generous bound). Kept: an annotation
 * is never changed in place, and what stands still is asked for at every step of a drag. */
export function reach(a: Annotation, measure?: Measure): Rect {
  const hit = reaches.get(a);
  if (hit) return hit;
  const b = drawnBounds(a, measure), pad = 0.7 * Math.min(b.width, b.height);
  const r = padRect(b, (Number.isFinite(pad) ? pad : 0) + 2);
  reaches.set(a, r);
  return r;
}

/** True for what belongs to the picture itself: the image layers and the redactions. A magnifier shows them through its
 * picture (`PicturePatch` burns them into the pixels it enlarges), never as elements of their own, so no element in it
 * holds pixels a redaction hides. */
const inPicture = (e: StackEntry): boolean => e.t === 'item' && (e.a.kind === 'image' || e.a.kind === 'redaction');

/** Magnifiers drawn inside a magnifier (one behind another, and so on) on screen: one that deep shows nothing enlarged,
 * only its outline. The exporter has no such limit: it reads the pixels already drawn. */
export const MAX_NESTING = 3;

/**
 * For every entry of the stack, null when it is not a magnifier that can be drawn, else the places in the stack of what it
 * shows besides the picture: the entries under it that reach its `source`, in order. The dim layer always counts (it
 * covers the picture); what is above the magnifier never does, itself included. The image layers and the redactions are not
 * listed: they are in the picture shown. `room`: also what is that far from the `source`, in parts of its size. Worked out once for a stack, not at each drawing of each magnifier.
 */
export function shownBehind(stack: StackEntry[], measure?: Measure, room = 0): (number[] | null)[] {
  if (!stack.some((e) => e.t === 'item' && isMagnifier(e.a))) return stack.map(() => null);
  const areas = stack.map((e) => (e.t === 'dim' || inPicture(e) ? null : reach(e.a, measure)));
  return stack.map((e, index) => {
    const shown = e.t === 'item' && isMagnifier(e.a) ? lensOf(e.a)?.source : null;
    if (!shown) return null;
    const source = room ? { x: shown.x - room * shown.width, y: shown.y - room * shown.height, width: (1 + 2 * room) * shown.width, height: (1 + 2 * room) * shown.height } : shown;
    const under: number[] = [];
    for (let i = 0; i < index; i++) {
      const r = areas[i];
      if (stack[i].t === 'dim' || (r && rectsIntersect(r, source))) under.push(i);
    }
    return under;
  });
}
