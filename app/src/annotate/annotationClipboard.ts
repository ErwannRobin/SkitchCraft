// Copy / paste of annotations as objects (never with the picture under them): they travel through the system clipboard as
// marked text, so they paste into any picture of any SkitchCraft window. Pure.
import type { Annotation, Point, Rect } from '../lib/types';
import { isLinkNote } from '../viewer/pdfLinks';
import { annotationBounds, newId, translateAnnotation } from './geometry';
import { measureText } from './measure';

const PREFIX = 'application/x-skitchcraft-annotations;v=1\n';
const KINDS = new Set<Annotation['kind']>(['arrow', 'rect', 'ellipse', 'text', 'marker', 'stamp', 'emoji', 'highlight', 'pen', 'redaction', 'image', 'spotlight', 'magnifier']);

/** The clipboard text for `list` (PDF link notes are left out; an edited line of PDF text becomes plain text). */
export function encodeAnnotations(list: Annotation[]): string {
  const items = list.filter((a) => !isLinkNote(a)).map((a) => {
    if (a.kind === 'text' && a.line) { const { line: _line, ...rest } = a; void _line; return rest as Annotation; }
    return a;
  });
  return PREFIX + JSON.stringify(items);
}

/** The annotations of a clipboard text made by `encodeAnnotations`, or null for any other text. */
export function decodeAnnotations(text: string | null | undefined): Annotation[] | null {
  if (!text || !text.startsWith(PREFIX)) return null;
  try {
    const v: unknown = JSON.parse(text.slice(PREFIX.length));
    if (!Array.isArray(v)) return null;
    const list = v.filter((a): a is Annotation => !!a && typeof a === 'object' && KINDS.has((a as Annotation).kind) && typeof (a as Annotation).id === 'string');
    return list.length ? list : null;
  } catch { return null; }
}

function unionBounds(list: Annotation[]): Rect | null {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const a of list) {
    const b = annotationBounds(a, measureText);
    if (![b.x, b.y, b.width, b.height].every(Number.isFinite)) continue;
    x0 = Math.min(x0, b.x); y0 = Math.min(y0, b.y); x1 = Math.max(x1, b.x + b.width); y1 = Math.max(y1, b.y + b.height);
  }
  return x1 >= x0 ? { x: x0, y: y0, width: x1 - x0, height: y1 - y0 } : null;
}

/**
 * Fresh copies of `list` to paste: new ids, moved by `offset` (each paste of the same copy steps a little further). When
 * they would land off the picture (`doc`), they are centred on `centre` instead (or the picture's centre).
 */
export function pasteCopies(list: Annotation[], offset: number, doc: { width: number; height: number }, centre: Point | null): Annotation[] {
  let dx = offset, dy = offset;
  const b = unionBounds(list);
  if (b) {
    const nx = b.x + dx, ny = b.y + dy;
    const off = nx + b.width <= 0 || ny + b.height <= 0 || nx >= doc.width || ny >= doc.height;
    if (off) {
      const c = centre ?? { x: doc.width / 2, y: doc.height / 2 };
      dx = c.x - (b.x + b.width / 2); dy = c.y - (b.y + b.height / 2);
    }
  }
  return list.map((a) => ({ ...translateAnnotation(a, dx, dy), id: newId() }));
}
