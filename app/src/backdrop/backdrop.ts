// The backdrop of a document: its geometry, what the screen draws for it, the presets and the remembered settings. Pure
// (but for the two storage helpers). The geometry mirrors `crates/sc-annotate/src/backdrop.rs`, which draws the export;
// both are checked against `crates/sc-annotate/tests/fixtures/backdrop_geometry.json`.
import type { Backdrop, BackdropFill, Color, Rect } from '../lib/types';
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

/** Where a backdrop goes around `picture` (document px): the picture as exported, the backdrop in px and the area it covers. */
export interface BackdropLayout { picture: Rect; geometry: BackdropGeometry; frame: Rect }
export function backdropLayout(b: Backdrop, picture: Rect): BackdropLayout {
  const p = snapPicture(picture), geometry = backdropGeometry(b, p.width, p.height);
  return { picture: p, geometry, frame: { x: p.x - geometry.pad, y: p.y - geometry.pad, width: geometry.width, height: geometry.height } };
}

export const cssColor = (c: Color): string => (c.a >= 255 ? `rgb(${c.r}, ${c.g}, ${c.b})` : `rgba(${c.r}, ${c.g}, ${c.b}, ${+(c.a / 255).toFixed(4)})`);

/** The CSS `background` of a fill. */
export const fillCss = (f: BackdropFill): string =>
  (f.kind === 'color' ? cssColor(f.color) : `linear-gradient(${f.angle}deg, ${cssColor(f.from)}, ${cssColor(f.to)})`);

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

export const sameBackdrop = (a: Backdrop | null | undefined, b: Backdrop | null | undefined): boolean =>
  (a ?? null) === (b ?? null) || (!!a && !!b && JSON.stringify(a) === JSON.stringify(b));

/** The newest `.skitchcraft` version this app reads; a newer file is refused ("saved by a newer SkitchCraft"). `DOC_VERSION` in commands.rs. */
export const DOCUMENT_VERSION = 2;

/**
 * The `.skitchcraft` version a backdrop asks for: 2 with one (an app that only reads version 1 would drop it without a
 * word and lose it at the next save: it refuses the file as "saved by a newer SkitchCraft" instead), else 1. Same rule
 * as `document_version` in app/src-tauri/src/commands.rs: a document is written with the lowest version that reads it.
 */
export const backdropDocumentVersion = (b: Backdrop | null | undefined): number => (b ? 2 : 1);

const LAST_KEY = 'sc.backdrop.last';
/** The backdrop last applied, to start the next one from (the first preset until then). */
export function lastBackdrop(): Backdrop {
  return normalizeBackdrop(loadJson<unknown>(LAST_KEY, null, (_v): _v is unknown => true)) ?? DEFAULT_BACKDROP;
}
export function rememberBackdrop(b: Backdrop): void { saveJson(LAST_KEY, b); }
