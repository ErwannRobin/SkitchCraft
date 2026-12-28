import type { Annotation, Color } from '../lib/types';
import { ARROW_WIDTH, roundedCornerRadius } from './geometry';
import { SIZE_FACTORS, STAMPS, borderFor, highlightInk, shapeFillPatch, stepSizeId, type PlaceItem, type SizeId, type StampId, type ToolStyle } from './toolState';
import { canBeDraft, draftSeed } from './draft';
import { isHighlight } from './highlight';
import { iconOf } from '../lib/stampIcons';
import { t } from '../i18n';
import { clampDim, isSpotlight } from './spotlight';
import { clampZoom, isMagnifier, withLook, type MagnifierLook } from './magnifier';

const sameRgb = (a: Color, b: Color) => a.r === b.r && a.g === b.g && a.b === b.b;

/** `c` without translucency; transparent stays transparent. */
const solid = (c: Color): Color => (c.a === 0 ? c : { ...c, a: 255 });

type Stamp = Extract<Annotation, { kind: 'stamp' }>;

// A click on a stamp kind (Approved, Rejected...: a sign and a color together), the same rule in the options bar and
// in the right panel. Advanced mode has an Icon section, so an icon picked there is kept: the kind sets the color, the
// text and the symbol under the icon. Simple mode has none, so the click gives exactly what the kind shows.

/** A placed stamp given the kind `id`. Text typed by hand is kept; a stamp's default text becomes the new kind's. */
export function stampOfKind(a: Stamp, id: StampId, advanced: boolean): Stamp {
  const k = STAMPS[id], { icon, ...rest } = a;
  const defaultText = a.label === null || Object.values(STAMPS).some((s) => a.label === t(s.label));
  return { ...rest, symbol: k.symbol, color: k.color, label: defaultText ? t(k.label) : a.label, ...(advanced && icon !== undefined ? { icon } : {}) };
}

/** What the stamp tool places next once the kind `id` is picked, `armed` being what it places now. */
export function armedOfKind(armed: PlaceItem | null, id: StampId, advanced: boolean): PlaceItem {
  return { type: 'stamp', stamp: id, ...(advanced && armed?.type === 'stamp' && armed.icon ? { icon: armed.icon } : {}) };
}

/** Whether a placed stamp draws the sign of the kind `id` in its color (false with an icon of its own). */
export function stampShowsKind(a: Stamp, id: StampId): boolean {
  const k = STAMPS[id];
  return iconOf(a) === null && a.symbol === k.symbol && sameRgb(a.color, k.color) && a.color.a === k.color.a;
}

/** Whether the stamp tool places the kind `id` with its own sign (false with an icon or another symbol picked). */
export function armedShowsKind(armed: PlaceItem | null, id: StampId): boolean {
  return armed?.type === 'stamp' && armed.stamp === id && !armed.icon && (armed.symbol ?? STAMPS[id].symbol) === STAMPS[id].symbol;
}

/** Whether `a` can be transparent (only its border drawn): not what has no border (a highlight), a stamp (its sign needs the disc) or a
 * line of a PDF page's own text. */
export function canBeTransparent(a: Annotation): boolean {
  switch (a.kind) {
    case 'rect': case 'ellipse': case 'triangle': return !isHighlight(a);
    case 'arrow': case 'marker': return true;
    case 'pen': return !a.highlighter;
    case 'text': return !a.line;
    default: return false;
  }
}

/** The color an element is drawn in, when it can be transparent. */
const inkOf = (a: Annotation): Color | null => {
  switch (a.kind) {
    case 'arrow': case 'pen': return a.stroke.color;
    case 'rect': case 'ellipse': case 'triangle': return a.stroke?.color ?? a.fill;
    case 'text': case 'marker': return a.color;
    default: return null;
  }
};

/** A transparent element without a border would not be seen: it gets the white one. */
function keepVisible(a: Annotation): Annotation {
  const ink = inkOf(a);
  if (!ink || !canBeTransparent(a) || !('outline' in a) || !a.outline) return a;
  const outline = borderFor(ink, a.outline);
  return outline === a.outline ? a : { ...a, outline };
}

/**
 * Recolor one annotation. What cannot be transparent keeps its color when given none. Highlighter keeps its alpha; redaction and emoji are untouched. A stamp takes the symbol that goes
 * with its new color (green = check, orange = warning...) while it still shows the symbol of its old color: a symbol picked
 * by hand (a star on a green stamp) is kept. Its text follows too while it still shows a stamp's default text.
 */
export function recolorAnnotation(a: Annotation, color: Color): Annotation {
  if (color.a === 0 && !canBeTransparent(a)) return a;
  switch (a.kind) {
    case 'arrow': return { ...a, stroke: { ...a.stroke, color } };
    case 'rect': case 'ellipse': case 'triangle': return { ...a, stroke: a.stroke && { ...a.stroke, color }, fill: a.fill && color };
    case 'text': case 'marker': return { ...a, color };
    case 'stamp': {
      const kind = Object.values(STAMPS).find((s) => sameRgb(s.color, color));
      if (!kind) return { ...a, color };
      const defaultText = a.label == null || Object.values(STAMPS).some((s) => a.label === s.label || a.label === t(s.label));
      const wasKind = Object.values(STAMPS).some((s) => sameRgb(s.color, a.color) && s.symbol === a.symbol);
      return { ...a, color, symbol: wasKind ? kind.symbol : a.symbol, label: defaultText && a.label != null ? t(kind.label) : a.label };
    }
    case 'highlight': return { ...a, color: { ...color, a: a.color.a } };
    case 'pen': return { ...a, stroke: { ...a.stroke, color: a.highlighter ? { ...color, a: a.stroke.color.a } : color } };
    case 'redaction': case 'emoji': case 'image': return a;
  }
}

/** Set the halo ("border") color on the kinds that have one. */
export function outlineAnnotation(a: Annotation, outline: Color): Annotation {
  if (isHighlight(a)) return a;
  switch (a.kind) {
    case 'highlight': case 'redaction': case 'image': return a;
    case 'pen': return a.highlighter ? a : { ...a, outline };
    default: return { ...a, outline };
  }
}

/**
 * Turn the fill of a rect / ellipse / triangle on (opaque, in its stroke color; transparent with a transparent one) or off. Other kinds, and shapes without a stroke
 * (which would vanish), are untouched.
 */
export function fillAnnotation(a: Annotation, filled: boolean): Annotation {
  if (a.kind !== 'rect' && a.kind !== 'ellipse' && a.kind !== 'triangle') return a;
  if (filled) {
    const c = a.stroke?.color ?? a.fill;
    return c ? { ...a, fill: solid(c) } : a;
  }
  return a.stroke ? { ...a, fill: null } : a;
}

/**
 * Turn a rect / ellipse / triangle into a spotlight of strength `dim` (an outline: a fill would cover the area to show), or back.
 * Other kinds, and shapes without a stroke, are untouched.
 */
export function spotlightAnnotation(a: Annotation, on: boolean, dim: number): Annotation {
  if ((a.kind !== 'rect' && a.kind !== 'ellipse' && a.kind !== 'triangle') || on === isSpotlight(a)) return a;
  if (on) return a.stroke ? { ...a, fill: null, spotlight: dim } : a;
  const { spotlight: _, ...rest } = a;
  return rest;
}

/**
 * Turn a rect / ellipse into a magnifier of `zoom` with the look `look` (an outline: a fill would cover what it shows), or back. Other kinds,
 * and shapes without a stroke, are untouched.
 */
export function magnifyAnnotation(a: Annotation, on: boolean, zoom: number, look: Partial<MagnifierLook> = {}): Annotation {
  if ((a.kind !== 'rect' && a.kind !== 'ellipse') || on === isMagnifier(a)) return a;
  if (on) return a.stroke ? withLook({ ...a, fill: null, magnify: clampZoom(zoom) }, look) : a;
  const { magnify: _, glass: _g, castShadow: _s, ...rest } = a;
  return rest;
}

/** An old highlight (the `highlight` kind: a rectangle with nothing but a color) as the shape it is now; its line, `w` wide, is not drawn. */
const highlightRect = ({ color, link: _, ...a }: Extract<Annotation, { kind: 'highlight' }>, w: number): Extract<Annotation, { kind: 'rect' }> =>
  ({ ...a, kind: 'rect', stroke: { color: { ...color, a: 255 }, width: w }, fill: null, cornerRadius: 0, highlight: true });

/**
 * Turn a rect / ellipse / triangle into a highlight (only its area, translucent; it is never filled, a spotlight or a magnifier), or back. A
 * transparent one takes the classic yellow. `w`: the line width an old highlight gets as an outline. Other kinds, and shapes without a stroke, are untouched.
 */
export function highlightAnnotation(a: Annotation, on: boolean, w: number): Annotation {
  if (a.kind === 'highlight') return a.link || on ? a : highlightAnnotation(highlightRect(a, w), false, w);
  if ((a.kind !== 'rect' && a.kind !== 'ellipse' && a.kind !== 'triangle') || on === isHighlight(a)) return a;
  if (!on) { const { highlight: _, ...rest } = a; return rest; }
  if (!a.stroke) return a;
  const plain = magnifyAnnotation(spotlightAnnotation(a, false, 0), false, 0) as typeof a;
  return { ...plain, stroke: { ...a.stroke, color: solid(highlightInk(a.stroke.color)) }, fill: null, highlight: true };
}

/** Resize one annotation to the size step whose base width is `w` (same mapping as new annotations). A highlight has no size. */
export function resizeAnnotation(a: Annotation, w: number): Annotation {
  if (isHighlight(a)) return a;
  switch (a.kind) {
    case 'arrow': return { ...a, stroke: { ...a.stroke, width: (a.head === false ? 1 : ARROW_WIDTH) * w } };
    case 'rect': return a.stroke ? { ...a, stroke: { ...a.stroke, width: w }, cornerRadius: a.cornerRadius > 0 ? roundedCornerRadius(a.bounds.width, a.bounds.height, w) : 0 } : a;
    case 'ellipse': case 'triangle': return a.stroke ? { ...a, stroke: { ...a.stroke, width: w } } : a;
    case 'pen': return { ...a, stroke: { ...a.stroke, width: a.highlighter ? 6 * w : w } };
    case 'text': return { ...a, size: 8 * w };
    case 'marker': case 'stamp': return { ...a, radius: 5 * w };
    case 'emoji': return { ...a, size: 14 * w };
    case 'highlight': case 'redaction': case 'image': return a;
  }
}

/** Apply a color, border color, size step and/or fill to one annotation (undefined = leave that property alone). */
export function restyleAnnotation(a: Annotation, color: Color | undefined, w: number | undefined, outline?: Color, filled?: boolean): Annotation {
  let out = color ? recolorAnnotation(a, color) : a;
  if (outline) out = outlineAnnotation(out, outline);
  if (filled !== undefined) out = fillAnnotation(out, filled);
  if (color || outline) out = keepVisible(out);
  return w === undefined ? out : resizeAnnotation(out, w);
}

/** The color, border, size step and fill an element was drawn with (what the chrome shows while it is selected). */
export function styleOfAnnotation(a: Annotation, base: number): Partial<ToolStyle> {
  const out: Partial<ToolStyle> = canBeDraft(a) ? { draft: draftSeed(a) !== null } : {};
  let w: number | null = null;
  switch (a.kind) {
    case 'arrow': out.color = a.stroke.color; w = a.stroke.width / (a.head === false ? 1 : ARROW_WIDTH); break;
    case 'rect': case 'ellipse': case 'triangle': {
      const c = a.stroke?.color ?? a.fill; if (c) out.color = solid(c);
      out.shapeFill = a.fill != null; out.shapeHighlight = isHighlight(a); out.shapeSpotlight = isSpotlight(a); if (isSpotlight(a)) out.spotlightDim = clampDim(a.spotlight);
      out.shapeMagnifier = isMagnifier(a); if (isMagnifier(a)) { out.magnifierZoom = clampZoom(a.magnify); out.magnifierGlass = !!a.glass; out.magnifierShadow = !!a.castShadow; }
      w = isHighlight(a) ? null : a.stroke?.width ?? null; break;
    }
    case 'pen': out.color = solid(a.stroke.color); w = a.stroke.width / (a.highlighter ? 6 : 1); break;
    case 'text': out.color = a.color; w = a.size / 8; break;
    case 'marker': case 'stamp': out.color = a.color; w = a.radius / 5; break;
    case 'emoji': w = a.size / 14; break;
    case 'highlight': out.color = { ...a.color, a: 255 }; if (!a.link) Object.assign(out, shapeFillPatch('highlight')); break;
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

/**
 * Moves one element `delta` size steps from its own size step (Shift + wheel), so selected elements of different sizes
 * each keep their own size. Elements without a size, or already at the end of the range, are returned unchanged.
 */
export function stepAnnotationSize(a: Annotation, delta: number, base: number): Annotation {
  const size = styleOfAnnotation(a, base).size;
  if (!size) return a;
  const next = stepSizeId(size, delta);
  return next === size ? a : resizeAnnotation(a, base * SIZE_FACTORS[next]);
}

/** Everything a new element would take from `a`: its color, border, size and fill, plus which shape, pen or obscure
 * variant it is. Selecting an element makes these the settings for the next one drawn. */
export function toolStyleFromAnnotation(a: Annotation, base: number): Partial<ToolStyle> {
  const out = styleOfAnnotation(a, base);
  switch (a.kind) {
    case 'arrow': if (a.head === false) out.shape = 'line'; break;
    case 'rect': out.shape = a.cornerRadius > 0 ? 'roundRect' : 'rect'; break;
    case 'ellipse': case 'triangle': out.shape = a.kind; break;
    case 'highlight': if (!a.link) out.shape = 'rect'; break;
    case 'pen': out.pen = a.highlighter ? 'highlighter' : 'pen'; break;
    case 'redaction':
      if (a.method !== 'solid') out.redact = a.method === 'erase' ? (a.shape === 'ellipse' ? 'eraseRound' : 'erase') : (a.shape === 'ellipse' ? 'round' : 'pixelate');
      break;
    default: break;
  }
  return out;
}

/** The shapes a box can switch between (the shape tool's variants but the line). */
export type BoxShape = 'roundRect' | 'rect' | 'ellipse' | 'triangle';
export const BOX_SHAPES: BoxShape[] = ['roundRect', 'rect', 'ellipse', 'triangle'];

/** Which box shape `a` is, or null when it is no box (a link note is none either). */
export function boxShapeOf(a: Annotation): BoxShape | null {
  switch (a.kind) {
    case 'rect': return a.cornerRadius > 0 ? 'roundRect' : 'rect';
    case 'ellipse': case 'triangle': return a.kind;
    case 'highlight': return a.link ? null : 'rect';
    default: return null;
  }
}

/**
 * The box `a` as another shape, same place, color, fill, border, style and turn. `w` is the line width of an old highlight
 * (it has none). A triangle is no magnifier: it drops the zoom. Anything but a box is returned as is.
 */
export function convertBoxShape(a: Annotation, to: BoxShape, w: number): Annotation {
  const from = boxShapeOf(a);
  if (!from || from === to) return a;
  const box = a.kind === 'highlight' ? highlightRect(a, w) : a as Extract<Annotation, { kind: 'rect' | 'ellipse' | 'triangle' }>;
  const { id, bounds, stroke, fill, rotation, outline, draft } = box;
  const base = {
    id, bounds, stroke, fill, ...(outline ? { outline } : {}), ...(draft !== undefined ? { draft } : {}), ...(isHighlight(box) ? { highlight: true } : {}), ...(rotation ? { rotation } : {}),
    ...(isSpotlight(box) ? { spotlight: box.spotlight } : {}),
  };
  if (to === 'triangle') return { kind: 'triangle', ...base };
  const lens = isMagnifier(box) ? { magnify: box.magnify, ...(box.glass ? { glass: true } : {}), ...(box.castShadow ? { castShadow: true } : {}) } : {};
  if (to === 'ellipse') return { kind: 'ellipse', ...base, ...lens };
  return { kind: 'rect', ...base, cornerRadius: to === 'roundRect' ? roundedCornerRadius(bounds.width, bounds.height, stroke?.width ?? w) : 0, ...lens };
}
