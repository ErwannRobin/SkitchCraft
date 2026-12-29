// The backdrop of a document: its geometry, what the screen draws for it, the presets and the remembered settings. Pure
// (but for the two storage helpers). The geometry mirrors `crates/sc-annotate/src/backdrop.rs`, which draws the export;
// both are checked against `crates/sc-annotate/tests/fixtures/backdrop_geometry.json`.
import type { Annotation, Backdrop, BackdropFill, Color, Rect } from '../lib/types';
import { loadJson, saveJson } from '../ui/storage';

/** Largest padding and corner radius, in percent of the picture's shorter side. */
export const MAX_BACKDROP_PERCENT = 50;
/** What the sliders offer (the format accepts up to `MAX_BACKDROP_PERCENT`). */
export const PADDING_SLIDER_MAX = 30;
export const RADIUS_SLIDER_MAX = 15;

/** A backdrop in pixels, for a picture of a given size. */
export interface BackdropGeometry {
  /** Padding on each side, whole px. */
  pad: number;
  /** Corner radius of the picture, px. */
  radius: number;
  /** Blur of the shadow as CSS `box-shadow` counts it (the Gaussian's sigma is half of it), px. */
  shadowBlur: number;
  /** How far the shadow is moved down, px. */
  shadowOffsetY: number;
  /** Opacity of the shadow (black), 0..1. */
  shadowOpacity: number;
  /** Size of the result: the picture and the padding on both sides. */
  width: number; height: number;
}

const clamped = (v: number, max: number) => (Number.isFinite(v) ? Math.min(Math.max(v, 0), max) : 0);

/**
 * The backdrop in pixels around a picture of `width` x `height`. Every length is a share of the picture's shorter side,
 * so a Retina capture and the same picture at 1x look the same: padding = round(padding % of side), radius = radius % of
 * side; for a shadow strength `s` in 0..1, blur = 0.12 s side, offset = 0.04 s side (down), opacity = 0.2 + 0.4 s.
 */
export function backdropGeometry(b: Backdrop, width: number, height: number): BackdropGeometry {
  const side = Math.min(width, height);
  const pad = Math.round(clamped(b.padding, MAX_BACKDROP_PERCENT) / 100 * side);
  const s = clamped(b.shadow, 100) / 100;
  return {
    pad,
    radius: clamped(b.radius, MAX_BACKDROP_PERCENT) / 100 * side,
    shadowBlur: 0.12 * s * side,
    shadowOffsetY: 0.04 * s * side,
    shadowOpacity: s > 0 ? 0.2 + 0.4 * s : 0,
    width: width + 2 * pad,
    height: height + 2 * pad,
  };
}

/** The picture as the export cuts it: snapped outward to whole px (`snap_crop` in app/src-tauri/src/commands.rs). */
export function snapPicture(r: Rect): Rect {
  const x = Math.floor(r.x), y = Math.floor(r.y);
  return { x, y, width: Math.max(1, Math.ceil(r.x + r.width) - x), height: Math.max(1, Math.ceil(r.y + r.height) - y) };
}

/**
 * Where a backdrop goes around `picture` (document px): the picture as exported, the backdrop in px and the area it
 * covers. The corners and the shadow are the picture's, and every length comes from the picture's size. `canvas` is the
 * canvas grown by annotations that pass the picture (whole px, around the picture): the padding then goes around it, and
 * what the annotations draw outside the picture lies on the backdrop. `Backdrop::layout` in the Rust compositor.
 */
export interface BackdropLayout { picture: Rect; geometry: BackdropGeometry; frame: Rect }
export function backdropLayout(b: Backdrop, picture: Rect, canvas?: Rect | null): BackdropLayout {
  const p = snapPicture(picture), geometry = backdropGeometry(b, p.width, p.height), c = canvas ?? p, pad = geometry.pad;
  return { picture: p, geometry, frame: { x: c.x - pad, y: c.y - pad, width: c.width + 2 * pad, height: c.height + 2 * pad } };
}

/**
 * What the rounded corners leave of what is drawn over the picture, as an SVG path (even-odd) in the units of `box`,
 * the picture's rectangle. Without `within`: the rounded box, nothing outside it (a cropped picture: the crop cuts the
 * annotations too). With `within` (a canvas grown by annotations, or the whole plane): all of it but the four corners
 * of the box, so an annotation that passes the picture's edge goes on over the backdrop. Null when nothing is cut.
 * The export cuts the same way (`compose` in crates/sc-annotate/src/backdrop.rs); the screen and the web build's
 * export both use this path.
 */
export function cornerClipPath(box: Rect, radius: number, within?: Rect | null): string | null {
  const { x, y, width: w, height: h } = box, r = Math.max(0, Math.min(radius, w / 2, h / 2));
  const x1 = x + w, y1 = y + h;
  if (!within) {
    return r > 0
      ? `M${x + r},${y}H${x1 - r}A${r},${r} 0 0 1 ${x1},${y + r}V${y1 - r}A${r},${r} 0 0 1 ${x1 - r},${y1}H${x + r}A${r},${r} 0 0 1 ${x},${y1 - r}V${y + r}A${r},${r} 0 0 1 ${x + r},${y}Z`
      : `M${x},${y}H${x1}V${y1}H${x}Z`;
  }
  if (r <= 0) return null;
  const a = `A${r},${r} 0 0 0 `;
  return `M${within.x},${within.y}H${within.x + within.width}V${within.y + within.height}H${within.x}Z`
    + `M${x},${y}H${x + r}${a}${x},${y + r}Z` + `M${x1},${y}V${y + r}${a}${x1 - r},${y}Z`
    + `M${x1},${y1}H${x1 - r}${a}${x1},${y1 - r}Z` + `M${x},${y1}V${y1 - r}${a}${x + r},${y1}Z`;
}

/**
 * What a backdrop leaves on screen of the committed annotations (an even-odd SVG path, document px), so the screen cuts
 * them where the export does. The export draws them on a raster: the picture (a crop is the picture), or `canvas`, the
 * canvas grown by annotations. Nothing shows past that raster (a redaction or a drop shadow that passes the picture does
 * not grow it), and the picture's rounded corners cut them.
 */
export function annotationClipPath(picture: Rect, radius: number, canvas?: Rect | null): string {
  const raster = canvas ?? picture;
  return cornerClipPath(picture, radius, canvas)
    ?? `M${raster.x},${raster.y}H${raster.x + raster.width}V${raster.y + raster.height}H${raster.x}Z`;
}

export const cssColor = (c: Color): string => (c.a >= 255 ? `rgb(${c.r}, ${c.g}, ${c.b})` : `rgba(${c.r}, ${c.g}, ${c.b}, ${+(c.a / 255).toFixed(4)})`);

/** The CSS `background` of a fill. */
export const fillCss = (f: BackdropFill): string =>
  (f.kind === 'color' ? cssColor(f.color) : `linear-gradient(${f.angle}deg, ${cssColor(f.from)}, ${cssColor(f.to)})`);

/**
 * The color of the fill at the point `(x, y)` of a frame of `width` x `height` (px, from its top left corner), with
 * its alpha: what `fillCss` shows there. `Fill::at` in crates/sc-annotate/src/backdrop.rs.
 */
export function fillAt(f: BackdropFill, width: number, height: number, x: number, y: number): Color {
  if (f.kind === 'color') return f.color;
  const rad = (f.angle * Math.PI) / 180, dx = Math.sin(rad), dy = -Math.cos(rad);
  const len = Math.abs(width * dx) + Math.abs(height * dy);
  const t = len > 0 ? Math.min(1, Math.max(0, ((x - width / 2) * dx + (y - height / 2) * dy) / len + 0.5)) : 0;
  // as CSS: the colors are mixed with their alpha applied
  const a = f.from.a + (f.to.a - f.from.a) * t;
  if (a <= 0) return { r: 0, g: 0, b: 0, a: 0 };
  const mix = (from: number, to: number) => Math.round((from * f.from.a + (to * f.to.a - from * f.from.a) * t) / a);
  return { r: mix(f.from.r, f.to.r), g: mix(f.from.g, f.to.g), b: mix(f.from.b, f.to.b), a: Math.round(a) };
}

/**
 * What shows where a see-through pixel of the picture lies on the backdrop: `pixel` (its color already multiplied by
 * its alpha, as the viewer draws it on a backdrop) over `under` (the fill there). Opaque; null when nothing shows.
 */
export function overFill(pixel: Color, under: Color): Color | null {
  const a = pixel.a / 255, rest = (under.a / 255) * (1 - a), out = a + rest;
  if (out <= 0) return null;
  const ch = (p: number, u: number) => Math.min(255, Math.round((p + u * rest) / out));
  return { r: ch(pixel.r, under.r), g: ch(pixel.g, under.g), b: ch(pixel.b, under.b), a: 255 };
}

/**
 * True when the document point `(x, y)` shows the backdrop's fill and not the picture: inside the frame and outside the
 * picture's rounded box, so on the padding, on the margin of a canvas grown by annotations, or in a cut corner (the
 * picture's own pixel is hidden there).
 */
export function showsFill(layout: BackdropLayout, x: number, y: number): boolean {
  const { frame: f, picture: p } = layout;
  if (!(x >= f.x && y >= f.y && x < f.x + f.width && y < f.y + f.height)) return false;
  if (!(x >= p.x && y >= p.y && x < p.x + p.width && y < p.y + p.height)) return true;
  const r = Math.max(0, Math.min(layout.geometry.radius, p.width / 2, p.height / 2));
  // in a corner square: outside the quarter circle
  const dx = Math.max(p.x + r - x, x - (p.x + p.width - r), 0), dy = Math.max(p.y + r - y, y - (p.y + p.height - r), 0);
  return dx > 0 && dy > 0 && dx * dx + dy * dy > r * r;
}

/**
 * The color on screen at the document point `(x, y)` of a backdrop: its fill there where the fill shows (`showsFill`),
 * else `pixel`, what the viewer drew of the picture (its color multiplied by its alpha; null outside the picture),
 * over the fill. Opaque; null when nothing shows. What the pipette picks on a backdrop.
 */
export function colorOnBackdrop(layout: BackdropLayout, fill: BackdropFill, x: number, y: number, pixel: Color | null): Color | null {
  const f = layout.frame, under = fillAt(fill, f.width, f.height, x - f.x, y - f.y);
  if (showsFill(layout, x, y)) return overFill({ r: 0, g: 0, b: 0, a: 0 }, under);
  return pixel && pixel.a < 255 ? overFill(pixel, under) : pixel;
}

/** The CSS `box-shadow` of the picture at `scale` screen px per picture px, or undefined without a shadow. */
export const shadowCss = (g: BackdropGeometry, scale: number): string | undefined =>
  (g.shadowOpacity > 0 ? `0 ${g.shadowOffsetY * scale}px ${g.shadowBlur * scale}px rgba(0, 0, 0, ${g.shadowOpacity})` : undefined);

/** True when what shows through the backdrop is not fully opaque (the export then keeps an alpha channel). */
export const backdropHasAlpha = (b: Backdrop): boolean =>
  (b.fill.kind === 'color' ? b.fill.color.a < 255 : b.fill.from.a < 255 || b.fill.to.a < 255);

const hex = (h: string): Color => ({ r: parseInt(h.slice(1, 3), 16), g: parseInt(h.slice(3, 5), 16), b: parseInt(h.slice(5, 7), 16), a: 255 });
const gradient = (from: string, to: string, angle = 135): BackdropFill => ({ kind: 'gradient', from: hex(from), to: hex(to), angle });
const look = (fill: BackdropFill): Backdrop => ({ fill, padding: 8, radius: 2, shadow: 50 });

/** The ready-made backdrops (labels are English, translated where shown). */
export const BACKDROP_PRESETS: { id: string; label: string; backdrop: Backdrop }[] = [
  { id: 'sunset', label: 'Sunset', backdrop: look(gradient('#ff7e5f', '#feb47b')) },
  { id: 'ocean', label: 'Ocean', backdrop: look(gradient('#2b5876', '#4e8fd0')) },
  { id: 'violet', label: 'Violet', backdrop: look(gradient('#7f53ac', '#e96aa5')) },
  { id: 'mint', label: 'Mint', backdrop: look(gradient('#11998e', '#7be495')) },
  { id: 'graphite', label: 'Graphite', backdrop: look(gradient('#232526', '#4b5057')) },
  { id: 'white', label: 'White', backdrop: look({ kind: 'color', color: hex('#ffffff') }) },
];
export const DEFAULT_BACKDROP: Backdrop = BACKDROP_PRESETS[0].backdrop;

const isColor = (c: unknown): c is Color => {
  const v = c as Color | null;
  return !!v && typeof v === 'object' && [v.r, v.g, v.b, v.a].every((n) => Number.isInteger(n) && n >= 0 && n <= 255);
};

/** A backdrop read from a file or from storage, with its numbers inside their ranges; null when it is not one. */
export function normalizeBackdrop(value: unknown): Backdrop | null {
  const v = value as Partial<Backdrop> | null;
  if (!v || typeof v !== 'object') return null;
  const f = v.fill as BackdropFill | undefined;
  let fill: BackdropFill;
  if (f?.kind === 'color' && isColor(f.color)) fill = { kind: 'color', color: { ...f.color } };
  else if (f?.kind === 'gradient' && isColor(f.from) && isColor(f.to)) {
    const angle = Number.isFinite(f.angle) ? ((f.angle % 360) + 360) % 360 : 0;
    fill = { kind: 'gradient', from: { ...f.from }, to: { ...f.to }, angle };
  } else return null;
  const n = (x: unknown, max: number) => clamped(typeof x === 'number' ? x : 0, max);
  return { fill, padding: n(v.padding, MAX_BACKDROP_PERCENT), radius: n(v.radius, MAX_BACKDROP_PERCENT), shadow: n(v.shadow, 100) };
}

/**
 * The backdrop of a document being opened: null without one (no key, or null). One that cannot be read (a fill of a kind
 * this app does not know, a color that is not one) refuses the document with the error of a newer version, like
 * `open_document_impl` in app/src-tauri/src/commands.rs: opened without it, the next save would write the document
 * without its backdrop. So a new kind of fill needs a higher document version.
 */
export function documentBackdrop(value: unknown): Backdrop | null {
  if (value == null) return null;
  const b = normalizeBackdrop(value);
  if (!b) throw { code: 'invalid', message: NEWER_DOCUMENT };
  return b;
}
/** What a document from a newer app is refused with. */
export const NEWER_DOCUMENT = 'this document was saved by a newer SkitchCraft; update to open it';

export const sameBackdrop = (a: Backdrop | null | undefined, b: Backdrop | null | undefined): boolean =>
  (a ?? null) === (b ?? null) || (!!a && !!b && JSON.stringify(a) === JSON.stringify(b));

/** The newest `.skitchcraft` version this app reads; a newer file is refused ("saved by a newer SkitchCraft"). `DOC_VERSION` in commands.rs. */
export const DOCUMENT_VERSION = 5;

/**
 * The `.skitchcraft` version a document asks for: 5 with several languages (an older app would lose track of the
 * translations, and could share the picture of a language without its redactions), else 4 with a triangle (an older app does not know it),
 * else 3 with a two-bend arrow (an older app would draw it with one bend),
 * else 2 with a backdrop (an app that only reads version 1 would drop it without a word and lose it at the next save:
 * it refuses the file as "saved by a newer SkitchCraft" instead), else 1. Same rule
 * as `document_version` in app/src-tauri/src/commands.rs: a document is written with the lowest version that reads it.
 */
export const documentVersion = (b: Backdrop | null | undefined, annotations: readonly Annotation[]): number =>
  annotations.some((a) => a.kind === 'highlight' && a.languages) ? 5 : annotations.some((a) => a.kind === 'triangle') ? 4 : annotations.some((a) => a.kind === 'arrow' && a.via && a.via2) ? 3 : b ? 2 : 1;

const LAST_KEY = 'sc.backdrop.last';
/** The backdrop last applied, to start the next one from (the first preset until then). */
export function lastBackdrop(): Backdrop {
  return normalizeBackdrop(loadJson<unknown>(LAST_KEY, null, (_v): _v is unknown => true)) ?? DEFAULT_BACKDROP;
}
export function rememberBackdrop(b: Backdrop): void { saveJson(LAST_KEY, b); }
