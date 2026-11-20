import type { Annotation, Color } from '../lib/types';
import { ARROW_WIDTH, roundedCornerRadius } from './geometry';
import { SIZE_FACTORS, STAMPS, type SizeId, type ToolStyle } from './toolState';
import { t } from '../i18n';

const sameRgb = (a: Color, b: Color) => a.r === b.r && a.g === b.g && a.b === b.b;

/**
 * Recolour one annotation. Highlighter keeps its alpha; redaction and emoji are untouched. A stamp takes the symbol that goes
 * with its new colour (green = check, orange = warning...), and its text too while it still shows a stamp's default text.
 */
export function recolourAnnotation(a: Annotation, color: Color): Annotation {
  switch (a.kind) {
    case 'arrow': return { ...a, stroke: { ...a.stroke, color } };
    case 'rect': case 'ellipse': return { ...a, stroke: a.stroke && { ...a.stroke, color }, fill: a.fill && color };
    case 'text': case 'marker': return { ...a, color };
    case 'stamp': {
      const kind = Object.values(STAMPS).find((s) => sameRgb(s.color, color));
      if (!kind) return { ...a, color };
      const defaultText = a.label == null || Object.values(STAMPS).some((s) => a.label === s.label || a.label === t(s.label));
      return { ...a, color, symbol: kind.symbol, label: defaultText && a.label != null ? t(kind.label) : a.label };
    }
    case 'highlight': return { ...a, color: { ...color, a: a.color.a } };
    case 'pen': return { ...a, stroke: { ...a.stroke, color: a.highlighter ? { ...color, a: a.stroke.color.a } : color } };
    case 'redaction': case 'emoji': case 'image': return a;
  }
}

/** Set the halo ("border") colour on the kinds that have one. */
export function outlineAnnotation(a: Annotation, outline: Color): Annotation {
  switch (a.kind) {
    case 'highlight': case 'redaction': case 'image': return a;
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
    case 'arrow': return { ...a, stroke: { ...a.stroke, width: (a.head === false ? 1 : ARROW_WIDTH) * w } };
    case 'rect': return a.stroke ? { ...a, stroke: { ...a.stroke, width: w }, cornerRadius: a.cornerRadius > 0 ? roundedCornerRadius(a.bounds.width, a.bounds.height, w) : 0 } : a;
    case 'ellipse': return a.stroke ? { ...a, stroke: { ...a.stroke, width: w } } : a;
    case 'pen': return { ...a, stroke: { ...a.stroke, width: a.highlighter ? 6 * w : w } };
    case 'text': return { ...a, size: 8 * w };
    case 'marker': case 'stamp': return { ...a, radius: 5 * w };
    case 'emoji': return { ...a, size: 14 * w };
    case 'highlight': case 'redaction': case 'image': return a;
  }
}

/** Apply a colour, border colour, size step and/or fill to one annotation (undefined = leave that property alone). */
export function restyleAnnotation(a: Annotation, color: Color | undefined, w: number | undefined, outline?: Color, filled?: boolean): Annotation {
  let out = color ? recolourAnnotation(a, color) : a;
  if (outline) out = outlineAnnotation(out, outline);
  if (filled !== undefined) out = fillAnnotation(out, filled);
  return w === undefined ? out : resizeAnnotation(out, w);
}

/** The colour, border, size step and fill an element was drawn with (what the chrome shows while it is selected). */
export function styleOfAnnotation(a: Annotation, base: number): Partial<ToolStyle> {
  const out: Partial<ToolStyle> = {};
  let w: number | null = null;
  switch (a.kind) {
    case 'arrow': out.color = a.stroke.color; w = a.stroke.width / (a.head === false ? 1 : ARROW_WIDTH); break;
    case 'rect': case 'ellipse': {
      const c = a.stroke?.color ?? a.fill; if (c) out.color = { ...c, a: 255 };
      out.shapeFill = a.fill != null; w = a.stroke?.width ?? null; break;
    }
    case 'pen': out.color = { ...a.stroke.color, a: 255 }; w = a.stroke.width / (a.highlighter ? 6 : 1); break;
    case 'text': out.color = a.color; w = a.size / 8; break;
    case 'marker': case 'stamp': out.color = a.color; w = a.radius / 5; break;
    case 'emoji': w = a.size / 14; break;
    case 'highlight': out.color = { ...a.color, a: 255 }; break;
    case 'redaction': case 'image': break;
  }
  if (a.kind !== 'image' && 'outline' in a && a.outline) out.outline = a.outline;
  if (w != null && base > 0) {
    let best: SizeId = 'l', d = Infinity;
    for (const [id, f] of Object.entries(SIZE_FACTORS) as [SizeId, number][]) { const e = Math.abs(Math.log(w / (base * f))); if (e < d) { d = e; best = id; } }
    out.size = best;
  }
  return out;
}

/** Everything a new element would take from `a`: its colour, border, size and fill, plus which shape, pen or obscure
 * variant it is. Selecting an element makes these the settings for the next one drawn. */
export function toolStyleFromAnnotation(a: Annotation, base: number): Partial<ToolStyle> {
  const out = styleOfAnnotation(a, base);
  switch (a.kind) {
    case 'arrow': if (a.head === false) out.shape = 'line'; break;
    case 'rect': out.shape = a.cornerRadius > 0 ? 'roundRect' : 'rect'; break;
    case 'ellipse': out.shape = 'ellipse'; break;
    case 'highlight': out.shape = 'highlightBox'; break;
    case 'pen': out.pen = a.highlighter ? 'highlighter' : 'pen'; break;
    case 'redaction':
      if (a.method !== 'solid') out.redact = a.method === 'erase' ? (a.shape === 'ellipse' ? 'eraseRound' : 'erase') : (a.shape === 'ellipse' ? 'round' : 'pixelate');
      break;
    default: break;
  }
  return out;
}
