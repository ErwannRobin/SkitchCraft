import type { Annotation } from '../lib/types';

/**
 * Edited lines of a PDF page become what they cover once the page's picture is changed (turned, resized...): the
 * original line sits in the picture's pixels, which no longer match the page, so the edit turns into plain objects
 * (paper over the old text, the new text) that move with the picture.
 */
export function bakeLines(list: Annotation[]): Annotation[] {
  return list.flatMap((a): Annotation[] => {
    if (a.kind !== 'text' || !a.line) return [a];
    const { line, ...text } = a;
    return [
      { kind: 'rect', id: `${a.id}-paper`, bounds: line.box, stroke: null, fill: { ...line.paper, a: 255 }, cornerRadius: 0 },
      { ...text, outline: { r: 0, g: 0, b: 0, a: 0 } },
    ];
  });
}
