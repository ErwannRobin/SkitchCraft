// Tool glyphs drawn for this project (24x24 grid). One source for the left tool strip (React) and the
// floating tool badge on the canvas cursor (an SVG data URL), so both always look the same.
import type { PenVariant, RedactVariant, ShapeVariant, ToolId } from '../annotate/toolState';

/** One shape of a glyph: filled (default) or stroked with `stroke` width. */
export interface GlyphPart { d: string; stroke?: number; opacity?: number }
export type Glyph = GlyphPart[];

const circle = (cx: number, cy: number, r: number) => `M${cx - r} ${cy}a${r} ${r} 0 1 0 ${2 * r} 0a${r} ${r} 0 1 0 ${-2 * r} 0`;
const rrect = (x: number, y: number, w: number, h: number, r: number) =>
  `M${x + r} ${y}h${w - 2 * r}a${r} ${r} 0 0 1 ${r} ${r}v${h - 2 * r}a${r} ${r} 0 0 1 ${-r} ${r}h${-(w - 2 * r)}a${r} ${r} 0 0 1 ${-r} ${-r}v${-(h - 2 * r)}a${r} ${r} 0 0 1 ${r} ${-r}z`;

export const GLYPH = {
  select: [{ d: 'M5.6 3.4c0-.6.7-.9 1.1-.6l12.1 8.4c.5.4.3 1.1-.3 1.2l-4.9.8 2.8 5.3c.2.4 0 .9-.4 1.1l-1.7.9c-.4.2-.9 0-1.1-.4l-2.8-5.4-3.6 3.3c-.4.4-1.2.1-1.2-.5z' }],
  // a tapered arrow, thin at the tail, like the annotation it draws
  arrow: [{ d: 'M3.7 20.3c-.4-.4-.3-1 .1-1.3L14.9 9.6l-2.5-2.6c-.5-.5-.2-1.4.6-1.4h6.4c.5 0 .9.4.9.9v6.4c0 .8-.9 1.1-1.4.6l-2.5-2.5L5 20.4c-.4.3-.9.3-1.3-.1z' }],
  text: [
    { d: 'M7.4 8.9c1-.95 2.35-1.45 3.85-1.45 2.75 0 4.45 1.5 4.45 4.15v7.6', stroke: 3 },
    { d: circle(11.2, 15.3, 3.6), stroke: 3 },
  ],
  marker: [{ d: circle(12, 12, 8.6), stroke: 2.4 }, { d: 'M10.2 9.6l2.3-1.4v8.1', stroke: 2.6 }],
  crop: [{ d: 'M7 3.2v12.6c0 .6.5 1.1 1.1 1.1h12.7', stroke: 2.7 }, { d: 'M3.2 7h12.7c.6 0 1.1.5 1.1 1.1v12.7', stroke: 2.7 }],
} satisfies Record<string, Glyph>;

export const SHAPE_GLYPH: Record<ShapeVariant, Glyph> = {
  roundRect: [{ d: rrect(3.8, 5.8, 16.4, 12.4, 3.4), stroke: 2.6 }],
  rect: [{ d: rrect(3.8, 5.8, 16.4, 12.4, 0.6), stroke: 2.6 }],
  ellipse: [{ d: 'M3.6 12a8.4 6.3 0 1 0 16.8 0a8.4 6.3 0 1 0 -16.8 0', stroke: 2.6 }],
  highlightBox: [{ d: rrect(3.6, 5.6, 16.8, 12.8, 2), opacity: 0.45 }, { d: rrect(3.6, 5.6, 16.8, 12.8, 2), stroke: 1.8 }],
};

export const PEN_GLYPH: Record<PenVariant, Glyph> = {
  // felt-tip marker, tip down-left
  pen: [
    { d: 'M15.9 3.6c.5-.5 1.3-.5 1.8 0l2.7 2.7c.5.5.5 1.3 0 1.8L10.1 18.4l-4.5-4.5z' },
    { d: 'M4.7 15.1l4.2 4.2-4.9 1.3c-.4.1-.7-.2-.6-.6z', opacity: 0.7 },
  ],
  // chisel highlighter over a translucent stroke
  highlighter: [
    { d: 'M3 20.2h10.5', stroke: 3.4, opacity: 0.45 },
    { d: 'M14.6 3.3c.4-.4 1-.4 1.4 0l4.7 4.7c.4.4.4 1 0 1.4l-7.4 7.4-6.1-6.1z' },
    { d: 'M6.4 11.5l6.1 6.1-1.7 1.7H6.1l-1.6-1.6v-4.5z', opacity: 0.7 },
  ],
};

const px = (x: number, y: number, o?: number): GlyphPart => ({ d: rrect(x, y, 5.2, 5.2, 1.1), opacity: o });
export const REDACT_GLYPH: Record<RedactVariant, Glyph> = {
  pixelate: [px(3.4, 3.4), px(9.4, 3.4, 0.45), px(15.4, 3.4), px(3.4, 9.4, 0.45), px(9.4, 9.4), px(15.4, 9.4, 0.45), px(3.4, 15.4), px(9.4, 15.4, 0.45), px(15.4, 15.4)],
  solid: [{ d: rrect(3, 7.4, 18, 9.2, 2.2) }],
};

export const FILL_GLYPH: Record<'outline' | 'filled', Glyph> = {
  outline: [{ d: rrect(4.5, 6.5, 15, 11, 2.6), stroke: 2.4 }],
  filled: [{ d: rrect(4.5, 6.5, 15, 11, 2.6) }],
};

export function toolGlyph(tool: ToolId, shape: ShapeVariant, pen: PenVariant, redact: RedactVariant): Glyph {
  switch (tool) {
    case 'shape': return SHAPE_GLYPH[shape];
    case 'pen': return PEN_GLYPH[pen];
    case 'redact': return REDACT_GLYPH[redact];
    default: return GLYPH[tool];
  }
}

const esc = (s: string) => s.replace(/"/g, '&quot;');
/** SVG markup of a glyph's parts, painted with `color`. */
export function glyphMarkup(g: Glyph, color: string): string {
  return g.map((p) => p.stroke
    ? `<path d="${esc(p.d)}" fill="none" stroke="${color}" stroke-width="${p.stroke}" stroke-linecap="round" stroke-linejoin="round"${p.opacity != null ? ` stroke-opacity="${p.opacity}"` : ''}/>`
    : `<path d="${esc(p.d)}" fill="${color}"${p.opacity != null ? ` fill-opacity="${p.opacity}"` : ''}/>`).join('');
}

/**
 * Canvas cursor for a drawing tool: a crosshair (hotspot) with the tool's glyph floating at its top right,
 * drawn in the current ink colour with a white keyline so it reads on any image.
 */
export function toolCursor(g: Glyph, ink: string, kind: 'cross' | 'beam' = 'cross'): string {
  const hx = 9, hy = 23;
  const cross = kind === 'beam'
    ? `<path d="M${hx - 3} ${hy - 7}h6M${hx - 3} ${hy + 7}h6M${hx} ${hy - 7}v14" stroke="#fff" stroke-width="3.2" stroke-linecap="round"/><path d="M${hx - 3} ${hy - 7}h6M${hx - 3} ${hy + 7}h6M${hx} ${hy - 7}v14" stroke="#111" stroke-width="1.3" stroke-linecap="round"/>`
    : `<path d="M${hx} ${hy - 8}v5M${hx} ${hy + 3}v5M${hx - 8} ${hy}h5M${hx + 3} ${hy}h5" stroke="#fff" stroke-width="3.2" stroke-linecap="round"/><path d="M${hx} ${hy - 8}v5M${hx} ${hy + 3}v5M${hx - 8} ${hy}h5M${hx + 3} ${hy}h5" stroke="#111" stroke-width="1.3" stroke-linecap="round"/>`;
  const badge = `<g transform="translate(15 0) scale(0.72)"><g stroke="#fff" stroke-width="3.2" stroke-linejoin="round">${glyphMarkup(g.map((p) => ({ ...p, stroke: p.stroke ? p.stroke + 3.2 : undefined, opacity: undefined })), '#fff')}${g.filter((p) => !p.stroke).map((p) => `<path d="${esc(p.d)}" fill="none" stroke="#fff" stroke-width="3.2" stroke-linejoin="round"/>`).join('')}</g>${glyphMarkup(g, ink)}</g>`;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="34" height="34" viewBox="0 0 34 34">${cross}${badge}</svg>`;
  return `url("data:image/svg+xml,${encodeURIComponent(svg)}") ${hx} ${hy}, ${kind === 'beam' ? 'text' : 'crosshair'}`;
}
