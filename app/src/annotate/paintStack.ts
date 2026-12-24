// What the annotation layer draws, from the bottom up, and the part of it a magnifier shows enlarged. Pure.
import type { Annotation, Rect } from '../lib/types';
import { annotationBounds, padRect, rectsIntersect, type Measure } from './geometry';
import { drawableLens, isMagnifier } from './magnifier';

/** One thing drawn: an annotation (`live`: the one being drawn) or the spotlights' dim layer. */
export type StackEntry = { t: 'item'; a: Annotation; live?: boolean } | { t: 'dim' };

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

/** The area an annotation may paint on: its body, its halo and the tail of its shadow (a generous bound). */
function reach(a: Annotation, measure?: Measure): Rect {
  const b = annotationBounds(a, measure);
  const pad = isMagnifier(a) ? 0.7 * Math.max(0, a.stroke?.width) : 0.7 * Math.min(b.width, b.height);
  return padRect(b, (Number.isFinite(pad) ? pad : 0) + 2);
}

/** True for what belongs to the picture itself: the image layers and the redactions. A bubble shows them through its
 * picture (`PicturePatch` burns them into the pixels it enlarges), never as elements of their own, so no element of a
 * bubble holds pixels a redaction hides. */
const inPicture = (e: StackEntry): boolean => e.t === 'item' && (e.a.kind === 'image' || e.a.kind === 'redaction');

/**
 * What the magnifier at `index` of the stack shows in its bubble besides the picture: the entries under it that
 * reach its `source`, in order. The dim layer always counts (it covers the picture); what is above the magnifier never
 * does, itself included, so a magnifier is never drawn inside its own bubble. The image layers and the redactions are
 * not listed: they are in the picture the bubble shows.
 */
export function shownUnder(stack: StackEntry[], index: number, source: Rect, measure?: Measure): StackEntry[] {
  return stack.slice(0, index).filter((e) => !inPicture(e) && (e.t === 'dim' || rectsIntersect(reach(e.a, measure), source)));
}

/** Bubbles drawn inside a bubble (a magnifier whose source holds the bubble of another, and so on) on screen: a
 * bubble that deep stays empty (its outline only). The exporter has no such limit: it reads the pixels already drawn. */
export const MAX_NESTING = 3;

/**
 * For every entry of the stack: the places in the stack of what its bubble shows (`shownUnder`), or null when it is
 * not a magnifier that can be drawn. Worked out once for a stack, not at each drawing of each bubble.
 */
export function bubbleContents(stack: StackEntry[], measure?: Measure): (number[] | null)[] {
  const reaches = stack.map((e) => (e.t === 'dim' || inPicture(e) ? null : reach(e.a, measure)));
  return stack.map((e, index) => {
    const source = e.t === 'item' && isMagnifier(e.a) ? drawableLens(e.a)?.source : null;
    if (!source) return null;
    const under: number[] = [];
    for (let i = 0; i < index; i++) {
      const r = reaches[i];
      if (stack[i].t === 'dim' || (r && rectsIntersect(r, source))) under.push(i);
    }
    return under;
  });
}

/** What the bubble of the magnifier at `index` shows when it is drawn `depth` bubbles deep (0: on the picture):
 * the places in the stack of what is under it, or null past the nesting limit: that bubble stays empty. */
export function insideBubble(contents: (number[] | null)[], index: number, depth: number): number[] | null {
  return depth < MAX_NESTING ? contents[index] ?? [] : null;
}
