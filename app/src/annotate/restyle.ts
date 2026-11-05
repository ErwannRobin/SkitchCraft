import type { Annotation, Color } from '../lib/types';
import { ARROW_WIDTH } from './geometry';

/** Recolour one annotation. Highlighter keeps its alpha; redaction and emoji are untouched; approved/rejected stamps keep their green/red. */
export function recolourAnnotation(a: Annotation, color: Color): Annotation {
  switch (a.kind) {
    case 'arrow': return { ...a, stroke: { ...a.stroke, color } };
    case 'rect': case 'ellipse': return { ...a, stroke: a.stroke && { ...a.stroke, color }, fill: a.fill && color };
    case 'text': case 'marker': return { ...a, color };
    case 'stamp': return a.label === 'Approved' || a.label === 'Rejected' ? a : { ...a, color };
    case 'highlight': return { ...a, color: { ...color, a: a.color.a } };
    case 'pen': return { ...a, stroke: { ...a.stroke, color: a.highlighter ? { ...color, a: a.stroke.color.a } : color } };
    case 'redaction': case 'emoji': return a;
  }
}

/** Set the halo ("border") colour on the kinds that have one. */
export function outlineAnnotation(a: Annotation, outline: Color): Annotation {
  switch (a.kind) {
    case 'highlight': case 'redaction': return a;
    case 'pen': return a.highlighter ? a : { ...a, outline };
    default: return { ...a, outline };
  }
}

/**
 * Turn the fill of a rect / ellipse on (opaque, in its stroke colour) or off. Other kinds, and shapes without a stroke
 * (which would vanish), are untouched.
 */
export function fillAnnotation(a: Annotation, filled: boolean): Annotation {
  if (a.kind !== 'rect' && a.kind !== 'ellipse') return a;
  if (filled) {
    const c = a.stroke?.color ?? a.fill;
    return c ? { ...a, fill: { ...c, a: 255 } } : a;
  }
  return a.stroke ? { ...a, fill: null } : a;
}

/** Resize one annotation to the size step whose base width is `w` (same mapping as new annotations). */
export function resizeAnnotation(a: Annotation, w: number): Annotation {
  switch (a.kind) {
    case 'arrow': return { ...a, stroke: { ...a.stroke, width: ARROW_WIDTH * w } };
    case 'rect': return a.stroke ? { ...a, stroke: { ...a.stroke, width: w }, cornerRadius: a.cornerRadius * (w / a.stroke.width) } : a;
    case 'ellipse': return a.stroke ? { ...a, stroke: { ...a.stroke, width: w } } : a;
    case 'pen': return { ...a, stroke: { ...a.stroke, width: a.highlighter ? 6 * w : w } };
    case 'text': return { ...a, size: 8 * w };
    case 'marker': case 'stamp': return { ...a, radius: 5 * w };
    case 'emoji': return { ...a, size: 14 * w };
    case 'highlight': case 'redaction': return a;
  }
}

/** Apply a colour, border colour, size step and/or fill to one annotation (undefined = leave that property alone). */
export function restyleAnnotation(a: Annotation, color: Color | undefined, w: number | undefined, outline?: Color, filled?: boolean): Annotation {
  let out = color ? recolourAnnotation(a, color) : a;
  if (outline) out = outlineAnnotation(out, outline);
  if (filled !== undefined) out = fillAnnotation(out, filled);
  return w === undefined ? out : resizeAnnotation(out, w);
}
