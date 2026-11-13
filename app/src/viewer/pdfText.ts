// Pure parts of the PDF text layer: where it sits on the stage, and how selected runs become copied text.
import type { Size, View } from './viewport';

/**
 * The text layer is laid out once per page, in the pixels of the page's picture (PDF points x the page's render
 * scale), and follows the view with a CSS transform: the same mapping as the picture and the vector underlay
 * (`screen = origin + pixel * scale`), so glyph boxes stay on the glyphs at every zoom and pan.
 */
export function textLayerPlacement(view: View, vp: Size): { x: number; y: number; s: number } {
  const s = view.scale;
  return { x: vp.width / 2 - view.cx * s, y: vp.height / 2 - view.cy * s, s };
}

/** The CSS `transform` of the text layer for `view`. */
export const textLayerTransform = (view: View, vp: Size): string => {
  const p = textLayerPlacement(view, vp);
  return `translate(${p.x}px, ${p.y}px) scale(${p.s})`;
};

export interface TextRun { text: string; x: number; y: number; w: number; h: number }

/**
 * Joins selected runs (in document order, boxes in any one coordinate space) into text: runs on the same line are
 * joined (with a space when there is a visible gap and none is there already), each new line starts a new line.
 */
export function joinRuns(runs: TextRun[]): string {
  let out = '';
  let prev: TextRun | null = null;
  for (const r of runs) {
    if (!r.text) continue;
    if (prev) {
      const h = Math.max(1e-6, Math.min(r.h, prev.h));
      const sameLine = Math.abs(r.y + r.h / 2 - (prev.y + prev.h / 2)) < h * 0.5;
      if (sameLine) {
        const gap = Math.max(r.x - (prev.x + prev.w), prev.x - (r.x + r.w));
        if (gap > h * 0.15 && !/\s$/.test(out) && !/^\s/.test(r.text)) out += ' ';
      } else {
        out = out.replace(/[ \t]+$/, '') + '\n';
      }
    }
    out += r.text;
    prev = r;
  }
  return out.replace(/[ \t]+$/, '');
}
