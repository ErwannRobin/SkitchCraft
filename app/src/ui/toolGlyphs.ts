// Tool glyphs drawn for this project (24x24 grid). One source for the left tool strip (React) and the
// floating tool badge on the canvas cursor (an SVG data URL), so both always look the same.
import type { PenVariant, RedactVariant, ShapeFill, ShapeVariant, ToolId } from '../annotate/toolState';
import type { SmartShape } from '../annotate/recognize';
import type { StampSymbol } from '../lib/types';

/** One shape of a glyph: filled (default) or stroked with `stroke` width. */
export interface GlyphPart { d: string; stroke?: number; opacity?: number }
export type Glyph = GlyphPart[];

const circle = (cx: number, cy: number, r: number) => `M${cx - r} ${cy}a${r} ${r} 0 1 0 ${2 * r} 0a${r} ${r} 0 1 0 ${-2 * r} 0`;
const rrect = (x: number, y: number, w: number, h: number, r: number) =>
  `M${x + r} ${y}h${w - 2 * r}a${r} ${r} 0 0 1 ${r} ${r}v${h - 2 * r}a${r} ${r} 0 0 1 ${-r} ${r}h${-(w - 2 * r)}a${r} ${r} 0 0 1 ${-r} ${-r}v${-(h - 2 * r)}a${r} ${r} 0 0 1 ${r} ${-r}z`;

export const GLYPH = {
  select: [{ d: 'M5.6 3.4c0-.6.7-.9 1.1-.6l12.1 8.4c.5.4.3 1.1-.3 1.2l-4.9.8 2.8 5.3c.2.4 0 .9-.4 1.1l-1.7.9c-.4.2-.9 0-1.1-.4l-2.8-5.4-3.6 3.3c-.4.4-1.2.1-1.2-.5z' }],
  // a tapered, gently curved arrow from the top right to the bottom left (thin tail, broad head)
  arrow: [{ d: 'M3.1 20.9c-.2-.2-.3-.5-.2-.8l1.6-8.1c.1-.6.9-.8 1.3-.4l2.4 2.4C11.6 10.9 15.4 6.9 19.7 3.3c.4-.3.9-.3 1.2.1.3.3.3.8 0 1.1-3.6 4.3-7.6 8.1-10.7 11.5l2.4 2.4c.4.4.2 1.2-.4 1.3l-8.1 1.6c-.4.1-.8 0-1-.4z' }],
  text: [
    { d: 'M7.4 8.9c1-.95 2.35-1.45 3.85-1.45 2.75 0 4.45 1.5 4.45 4.15v7.6', stroke: 3 },
    { d: circle(11.2, 15.3, 3.6), stroke: 3 },
  ],
  marker: [{ d: circle(12, 12, 8.6), stroke: 2.4 }, { d: 'M10.2 9.6l2.3-1.4v8.1', stroke: 2.6 }],
  crop: [{ d: 'M7 3.2v12.6c0 .6.5 1.1 1.1 1.1h12.7', stroke: 2.7 }, { d: 'M3.2 7h12.7c.6 0 1.1.5 1.1 1.1v12.7', stroke: 2.7 }],
  // a ruler lying flat, with its marks along the top edge
  measure: [{ d: rrect(2.6, 7.2, 18.8, 9.6, 2), stroke: 2.4 }, { d: 'M7.3 7.6v3.6M12 7.6v5.2M16.7 7.6v3.6', stroke: 2 }],
} satisfies Record<string, Glyph>;

export const SHAPE_GLYPH: Record<ShapeVariant, Glyph> = {
  roundRect: [{ d: rrect(3.8, 5.8, 16.4, 12.4, 4.4), stroke: 2.6 }],
  rect: [{ d: rrect(3.8, 5.8, 16.4, 12.4, 0.6), stroke: 2.6 }],
  ellipse: [{ d: 'M3.6 12a8.4 6.3 0 1 0 16.8 0a8.4 6.3 0 1 0 -16.8 0', stroke: 2.6 }],
  triangle: [{ d: 'M12 4.6L20.6 19H3.4z', stroke: 2.6 }],
  line: [{ d: 'M5 19L19 5', stroke: 2.6 }],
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
  // the marker, smaller, over the clean oval its line becomes
  smart: [
    { d: 'M12.6 8.2C7.2 7.4 2.8 10 2.8 13.9c0 3.7 3.7 6.3 8.2 6.3s8.2-2.6 8.2-6.3', stroke: 2.4, opacity: 0.6 },
    { d: 'M18.2 2.6c.4-.4 1-.4 1.4 0l1.9 1.9c.4.4.4 1 0 1.4l-7 7-3.3-3.3z' },
    { d: 'M10.4 10.6l3 3-3.5 1c-.3.1-.6-.2-.5-.5z', opacity: 0.8 },
  ],
};

/** What a smart drawing can become. */
export const SMART_GLYPH: Record<SmartShape, Glyph> = {
  arrow: GLYPH.arrow, rect: SHAPE_GLYPH.roundRect, ellipse: SHAPE_GLYPH.ellipse, triangle: SHAPE_GLYPH.triangle,
  square: [{ d: rrect(4.6, 4.6, 14.8, 14.8, 4), stroke: 2.6 }], circle: [{ d: circle(12, 12, 7.6), stroke: 2.6 }],
};

// Pixel squares on a 4 x 4 grid, touching (no gaps), in different shades: a scrambled patch, not a puzzle cube.
const CELL = 4.4, ORIGIN = 3.2;
const cell = (c: number, r: number, o: number): GlyphPart => ({ d: `M${ORIGIN + c * CELL} ${ORIGIN + r * CELL}h${CELL}v${CELL}h${-CELL}z`, opacity: o });
const cells = (spec: [number, number, number][]): Glyph => spec.map(([c, r, o]) => cell(c, r, o));
const dots = (keep: (c: number, r: number) => boolean): Glyph => [0, 1, 2, 3].flatMap((r) => [0, 1, 2, 3].filter((c) => keep(c, r)).map((c) => {
  const edge = Number(c % 3 === 0) + Number(r % 3 === 0);
  return { d: circle(4.5 + c * 5, 4.5 + r * 5, [2.2, 1.7, 1.2][edge]), opacity: [1, 0.75, 0.55][edge] };
}));
export const REDACT_GLYPH: Record<RedactVariant, Glyph> = {
  // a loose cluster of squares (after the original's pixelate icon)
  pixelate: cells([[0, 0, 0.85], [2, 0, 0.55], [1, 1, 0.55], [2, 1, 1], [3, 1, 0.4], [1, 2, 1], [2, 2, 0.45], [0, 3, 0.7], [1, 3, 0.4], [3, 3, 0.9]]),
  // the same squares filling a round shape, without an outline
  round: cells([[1, 0, 0.6], [2, 0, 0.9], [0, 1, 0.5], [1, 1, 1], [2, 1, 0.55], [3, 1, 0.8], [0, 2, 0.85], [1, 2, 0.45], [2, 2, 1], [3, 2, 0.5], [1, 3, 0.75], [2, 3, 0.45]]),
  // dots that get smaller away from the middle: out of focus
  blur: dots(() => true), blurRound: dots((c, r) => c % 3 !== 0 || r % 3 !== 0),
  // "remove": the area fades into its surroundings
  erase: [3, 7.5, 12, 16.5].map((x, k) => ({ d: `M${x} 6.5h4.5v11h-4.5z`, opacity: [0.25, 0.5, 0.75, 1][k] })),
  eraseRound: [{ d: 'M3 12a9 9 0 1 0 18 0a9 9 0 1 0 -18 0', opacity: 0.3 }, { d: 'M5.8 12a6.2 6.2 0 1 0 12.4 0a6.2 6.2 0 1 0 -12.4 0', opacity: 0.45 }, { d: 'M8.6 12a3.4 3.4 0 1 0 6.8 0a3.4 3.4 0 1 0 -6.8 0', opacity: 0.9 }],
};

// fill options look like a paint bucket (empty / pouring), not like one more shape
const BUCKET = 'M3.6 11.2l7-7c.4-.4 1-.4 1.4 0l6.4 6.4c.4.4.4 1 0 1.4l-7 7c-.4.4-1 .4-1.4 0l-6.4-6.4c-.4-.4-.4-1 0-1.4z';
const HANDLE = 'M7.2 7.6C5.6 5 6.6 2.6 8.8 2.9c1.6.2 3.2 1.8 4.4 3.6';
const DROP = 'M19.8 14.4c1.3 1.7 2 2.9 2 3.8a2 2 0 0 1-4 0c0-.9.7-2.1 2-3.8z';
// spotlight: a dimmed picture with a clear hole in it (the hole is wound the other way, so it stays empty), outlined
const HOLE = 'M7.6 8.6v6.8h8.8v-6.8z';
export const FILL_GLYPH: Record<ShapeFill, Glyph> = {
  outline: [{ d: BUCKET, stroke: 2 }, { d: HANDLE, stroke: 1.8 }, { d: DROP, stroke: 1.4 }],
  filled: [{ d: BUCKET }, { d: HANDLE, stroke: 1.8 }, { d: DROP }],
  // lines of text, one of them under a translucent band
  highlight: [{ d: rrect(2.2, 7.4, 19.6, 9.2, 2), opacity: 0.4 }, { d: 'M5.4 4.4h13.2M5.4 12h13.2M5.4 19.6h8', stroke: 1.8 }],
  // a magnifying glass with a plus in it
  magnifier: [{ d: 'M3.6 10.2a6.6 6.6 0 1 0 13.2 0a6.6 6.6 0 1 0 -13.2 0M15 15l5.6 5.6', stroke: 2 }, { d: 'M10.2 7.4v5.6M7.4 10.2h5.6', stroke: 1.8 }],
  spotlight: [{ d: rrect(2.6, 4.2, 18.8, 15.6, 2.6) + HOLE, opacity: 0.5 }, { d: HOLE, stroke: 1.8 }],
};

/** The Style button: one smooth curve, or a scribble. */
export const STYLE_GLYPH: Record<'clean' | 'draft', Glyph> = {
  clean: [{ d: 'M3.6 15.6c3.4-9.4 6.4-9.4 8.4-3.6s5 5.8 8.4-3.6', stroke: 2.6 }],
  draft: [{ d: 'M3.2 8.4c4.2-1.9 9.6-3.8 11.1-2.9 1.9 1.1-9.7 6.1-8.7 7.8.9 1.5 11.3-4.7 12.5-3 1.1 1.6-7.9 5.9-7 7.5.8 1.5 6.3-1.7 9.5-2.4', stroke: 2.2 }],
};

export function toolGlyph(tool: ToolId, shape: ShapeVariant, pen: PenVariant, redact: RedactVariant): Glyph {
  switch (tool) {
    case 'shape': return SHAPE_GLYPH[shape];
    case 'pen': return PEN_GLYPH[pen];
    case 'redact': return REDACT_GLYPH[redact];
    case 'stamp': return GLYPH.marker;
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
 * drawn in the current ink color with a white keyline so it reads on any image.
 */
export function toolCursor(g: Glyph, ink: string, kind: 'cross' | 'beam' = 'cross'): string {
  const keyline = g.map((p) => p.stroke
    ? `<path d="${esc(p.d)}" fill="none" stroke="#fff" stroke-width="${p.stroke + 3}" stroke-linecap="round" stroke-linejoin="round"/>`
    : `<path d="${esc(p.d)}" fill="#fff" stroke="#fff" stroke-width="3" stroke-linejoin="round"/>`).join('');
  return cursorWith(`<g transform="translate(26 1) scale(1.1)">${keyline}${glyphMarkup(g, ink)}</g>`, kind);
}

/** The step marker tool's cursor: the crosshair and, as its badge, the disc the next click places with its number. */
export function markerCursor(n: number, ink: string): string {
  const s = String(n), size = s.length > 2 ? 9 : s.length > 1 ? 11.5 : 14;
  return cursorWith(`<circle cx="39.2" cy="14.2" r="12.6" fill="#fff"/><circle cx="39.2" cy="14.2" r="11" fill="${esc(ink)}"/>`
    + `<text x="39.2" y="14.2" dy="0.36em" text-anchor="middle" font-family="-apple-system, system-ui, 'Segoe UI', sans-serif" font-weight="700" font-size="${size}" fill="#fff">${s}</text>`, 'cross');
}

/** A 56 px cursor: `badge` floats top right at the size of the tool strip's icons, the crosshair (hotspot) sits bottom left. */
function cursorWith(badge: string, kind: 'cross' | 'beam'): string {
  const hx = 10, hy = 45;
  const lines = kind === 'beam'
    ? `M${hx - 3} ${hy - 8}h6M${hx - 3} ${hy + 8}h6M${hx} ${hy - 8}v16`
    : `M${hx} ${hy - 9}v6M${hx} ${hy + 3}v6M${hx - 9} ${hy}h6M${hx + 3} ${hy}h6`;
  const cross = `<path d="${lines}" stroke="#fff" stroke-width="3.4" stroke-linecap="round"/><path d="${lines}" stroke="#111" stroke-width="1.4" stroke-linecap="round"/>`;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="56" height="56" viewBox="0 0 56 56">${cross}${badge}</svg>`;
  return `url("data:image/svg+xml,${encodeURIComponent(svg)}") ${hx} ${hy}, ${kind === 'beam' ? 'text' : 'crosshair'}`;
}
/** Small white symbols for the stamp buttons (same meaning as the stamps' own symbols). */
export const STAMP_GLYPH: Record<StampSymbol, Glyph> = {
  check: [{ d: 'M5 12.5l4.5 4.5L19 7.5', stroke: 3.4 }],
  cross: [{ d: 'M6.5 6.5l11 11M17.5 6.5l-11 11', stroke: 3.4 }],
  heart: [{ d: 'M12 20.5c-1-.8-8.5-5.6-8.5-11 0-2.8 2.1-4.8 4.6-4.8 1.7 0 3 .9 3.9 2.3.9-1.4 2.2-2.3 3.9-2.3 2.5 0 4.6 2 4.6 4.8 0 5.4-7.5 10.2-8.5 11z' }],
  star: [{ d: 'M12 3l2.7 5.6 6.1.8-4.5 4.2 1.1 6.1L12 16.8l-5.4 2.9 1.1-6.1-4.5-4.2 6.1-.8z' }],
  question: [{ d: 'M8.5 9a3.5 3.5 0 1 1 5.3 3c-1.1.7-1.8 1.4-1.8 2.8', stroke: 3 }, { d: 'M10.4 19.2a1.6 1.6 0 1 0 3.2 0a1.6 1.6 0 1 0 -3.2 0' }],
  exclamation: [{ d: 'M12 4.5v9', stroke: 3.4 }, { d: 'M10.3 19a1.7 1.7 0 1 0 3.4 0a1.7 1.7 0 1 0 -3.4 0' }],
  info: [{ d: 'M12 10.5v9', stroke: 3.4 }, { d: 'M10.3 5.5a1.7 1.7 0 1 0 3.4 0a1.7 1.7 0 1 0 -3.4 0' }],
  flag: [{ d: 'M7 21V3.5', stroke: 2.6 }, { d: 'M8 3.5l11 4.6L8 12.7z' }],
  lock: [{ d: 'M5.5 11h13v9.5h-13z' }, { d: 'M8.5 11V8a3.5 3.5 0 0 1 7 0v3', stroke: 2.6 }],
  pause: [{ d: 'M6.5 5h3.6v14H6.5zM13.9 5h3.6v14h-3.6z' }],
};
