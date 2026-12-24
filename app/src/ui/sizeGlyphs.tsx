// The size control, drawn for what it changes: arrow/line thickness, pen stroke, border width, letter size, disc size.
// `sizeContext` decides whether a size applies (and what it is called); `SizeGlyph` draws one step of it (24x24, currentColor).
import { t } from '../i18n';
import { keepTyping } from './Popover';
import type { PenVariant, ShapeVariant, SizeId, ToolId } from '../annotate/toolState';
import type { Annotation } from '../lib/types';
import { GLYPH, MAGNIFIER_GLYPH, PEN_GLYPH, REDACT_GLYPH, SHAPE_GLYPH, SPOTLIGHT_GLYPH, type Glyph } from './toolGlyphs';

export const SIZE_IDS: SizeId[] = ['s', 'm', 'l', 'xl', 'xxl'];
/** Full names (tooltips, menu items); the short chip letters stay in the context bar. */
export const SIZE_NAMES: Record<SizeId, string> = { s: 'Small', m: 'Medium', l: 'Large', xl: 'Extra large', xxl: 'Huge' };

export type SizeGlyphKind = 'arrow' | 'line' | 'stroke' | 'highlighter' | 'border' | 'text' | 'disc';
/** What a selected element is, as far as its size goes (an arrow without a head is a line, a highlighter is not a pen). */
export type SizeSubject = Annotation['kind'] | 'line' | 'highlighter';

export interface SizeContext { label: string; glyph: SizeGlyphKind }

const CTX = {
  arrow: { label: 'Line width', glyph: 'arrow' },
  line: { label: 'Line width', glyph: 'line' },
  stroke: { label: 'Stroke width', glyph: 'stroke' },
  highlighter: { label: 'Stroke width', glyph: 'highlighter' },
  border: { label: 'Border width', glyph: 'border' },
  text: { label: 'Text size', glyph: 'text' },
  marker: { label: 'Marker size', glyph: 'disc' },
  emoji: { label: 'Emoji size', glyph: 'disc' },
} as const satisfies Record<string, SizeContext>;

/** The subject of a selected element for `sizeContext`. */
export function sizeSubject(a: Annotation): SizeSubject {
  if (a.kind === 'arrow' && a.head === false) return 'line';
  if (a.kind === 'pen' && a.highlighter) return 'highlighter';
  return a.kind;
}

/**
 * The size control for the active tool (`variant` is the shape variant of the shape tool; for the pen tool pass 'highlighter'
 * or anything else for the pen), or for the selection when there is one. null = this has no size, so the control is hidden.
 */
export function sizeContext(tool: ToolId, variant?: ShapeVariant | 'pen' | 'highlighter' | string, selectionKind?: SizeSubject | null): SizeContext | null {
  if (tool === 'crop' || tool === 'redact' || tool === 'spotlight') return null;
  if (selectionKind) return bySubject(selectionKind);
  switch (tool) {
    case 'select': return null;
    case 'arrow': return CTX.arrow;
    case 'text': return CTX.text;
    case 'marker': case 'stamp': return CTX.marker;
    case 'pen': return variant === 'highlighter' ? CTX.highlighter : CTX.stroke;
    case 'shape': return variant === 'highlightBox' ? null : variant === 'line' ? CTX.line : CTX.border;
    case 'magnifier': return CTX.border;
    default: return null;
  }
}

function bySubject(k: SizeSubject): SizeContext | null {
  switch (k) {
    case 'arrow': return CTX.arrow;
    case 'line': return CTX.line;
    case 'pen': return CTX.stroke;
    case 'highlighter': return CTX.highlighter;
    case 'rect': case 'ellipse': case 'magnifier': return CTX.border;
    case 'text': return CTX.text;
    case 'marker': case 'stamp': return CTX.marker;
    case 'emoji': return CTX.emoji;
    default: return null; // highlight box, obscured area, image, spotlight: no size
  }
}

/** Short step letters for the size well's caption ("S M L XL XXL"). */

/** A smiley (the sticker look) for the emoji size. */
const ring = (cx: number, cy: number, r: number) => `M${cx - r} ${cy}a${r} ${r} 0 1 0 ${2 * r} 0a${r} ${r} 0 1 0 ${-2 * r} 0`;
export const EMOJI_GLYPH: Glyph = [
  { d: ring(12, 12, 8.6), stroke: 2.2 },
  { d: 'M8.2 14.2c.9 1.5 2.1 2.2 3.8 2.2s2.9-.7 3.8-2.2', stroke: 2 },
  { d: ring(9, 9.6, 1.2) }, { d: ring(15, 9.6, 1.2) },
];

/** The glyph the size control shows: the selected element's own look when there is one, else the active tool (and its variant). */
export function sizeToolGlyph(tool: ToolId, shape: ShapeVariant, pen: PenVariant, selected?: Annotation | null): Glyph {
  // crop, obscure and spotlight never follow a selection (they have no size, see `sizeContext`)
  const sel = tool === 'crop' || tool === 'redact' || tool === 'spotlight' ? null : selected;
  if (sel) {
    switch (sizeSubject(sel)) {
      case 'arrow': return GLYPH.arrow;
      case 'line': return SHAPE_GLYPH.line;
      case 'pen': return PEN_GLYPH.pen;
      case 'highlighter': return PEN_GLYPH.highlighter;
      case 'rect': return SHAPE_GLYPH[sel.kind === 'rect' && sel.cornerRadius > 0 ? 'roundRect' : 'rect'];
      case 'ellipse': return SHAPE_GLYPH.ellipse;
      case 'text': return GLYPH.text;
      case 'marker': case 'stamp': return GLYPH.marker;
      case 'emoji': return EMOJI_GLYPH;
      case 'highlight': return SHAPE_GLYPH.highlightBox;
      case 'redaction': return REDACT_GLYPH.pixelate;
      case 'spotlight': return SPOTLIGHT_GLYPH[sel.kind === 'spotlight' ? sel.shape : 'rect'];
      case 'magnifier': return MAGNIFIER_GLYPH[sel.kind === 'magnifier' && sel.shape === 'rect' ? 'rect' : 'ellipse'];
      case 'image': return GLYPH.select;
    }
  }
  switch (tool) {
    case 'shape': return SHAPE_GLYPH[shape];
    case 'pen': return PEN_GLYPH[pen];
    case 'redact': return REDACT_GLYPH.pixelate;
    case 'spotlight': return SPOTLIGHT_GLYPH.rect;
    case 'magnifier': return MAGNIFIER_GLYPH.ellipse;
    case 'stamp': return GLYPH.marker;
    default: return GLYPH[tool];
  }
}

/** Pixel size of the tool glyph at each step in the flyout (S smallest ... XXL full size). */
export const SIZE_SCALE_PX: Record<SizeId, number> = { s: 11, m: 14, l: 17.5, xl: 21, xxl: 24 };

/** The size well's face: the tool's own glyph small then big (like the "A A" font-size buttons) over the step's letter. */
/** The size well's face: the usual line-weight icon, three horizontal lines growing thicker (24x24, currentColor). */
export function LineWeightIcon({ px = 24 }: { px?: number }) {
  return (
    <svg width={px} height={px} viewBox="0 0 24 24" aria-hidden="true" focusable="false" className="glyph">
      <g stroke="currentColor" strokeLinecap="round"><path d="M5 6.5h14" strokeWidth={1.2} /><path d="M5 12h14" strokeWidth={2.4} /><path d="M5 18h14" strokeWidth={4} /></g>
    </svg>
  );
}

/** "Line width: Large" (translated parts). */
export const sizeTitle = (c: SizeContext, size: SizeId) => `${t(c.label)}: ${t(SIZE_NAMES[size])}`;

const STROKE = [1.1, 1.9, 2.8, 3.9, 5.2];
const MARK = [0.9, 1.6, 2.6, 3.7, 5];
const BORDER = [1, 1.8, 2.6, 3.6, 4.8];
const DISC = [2.4, 3.9, 5.6, 7.7, 10];
const HI = [2, 3.4, 5, 6.8, 8.8];
const LETTER = [0.42, 0.56, 0.7, 0.85, 1];
const WAVE = 'M3 15C6 6 9.5 6 12 12S18 18 21 9';
const WAVE_HI = 'M3.5 14.5C7 9 10 9 12 12S17 15.5 20.5 10';

/** One step (0..4) of the size scale, drawn for `glyph`. Uses currentColor. */
export function SizeGlyph({ glyph, size, px = 24 }: { glyph: SizeGlyphKind; size: SizeId; px?: number }) {
  const i = Math.max(0, SIZE_IDS.indexOf(size));
  const round = { strokeLinecap: 'round', strokeLinejoin: 'round' } as const;
  let body;
  switch (glyph) {
    case 'arrow':
      body = <g fill="none" stroke="currentColor" strokeWidth={STROKE[i]} {...round}><path d="M3.5 19.5L19 5" /><path d="M10.5 5H19v8.5" /></g>;
      break;
    case 'line':
      body = <path d="M4.5 19.5L19.5 4.5" fill="none" stroke="currentColor" strokeWidth={STROKE[i]} {...round} />;
      break;
    case 'stroke':
      body = <path d={WAVE} fill="none" stroke="currentColor" strokeWidth={MARK[i]} {...round} />;
      break;
    case 'highlighter':
      body = <path d={WAVE_HI} fill="none" stroke="currentColor" strokeOpacity={0.5} strokeWidth={HI[i]} strokeLinecap="butt" />;
      break;
    case 'border': {
      const w = BORDER[i], o = 2 + w / 2;
      body = <rect x={o} y={4 + w / 2} width={24 - 2 * o} height={16 - w} rx={3.5} fill="none" stroke="currentColor" strokeWidth={w} />;
      break;
    }
    case 'text': {
      // a capital A on a fixed baseline, growing from the centre
      const s = LETTER[i], b = 21;
      const top = b - 18 * s, half = 9 * s, bar = b - 6.5 * s;
      body = <g fill="none" stroke="currentColor" strokeWidth={2.2} {...round}>
        <path d={`M${12 - half} ${b}L12 ${top}L${12 + half} ${b}`} /><path d={`M${12 - half * 0.58} ${bar}H${12 + half * 0.58}`} />
      </g>;
      break;
    }
    case 'disc':
      body = <circle cx={12} cy={12} r={DISC[i]} fill="currentColor" />;
      break;
  }
  return <svg width={px} height={px} viewBox="0 0 24 24" aria-hidden="true" focusable="false" className="glyph size-glyph">{body}</svg>;
}

/** The size steps as a chip group (floating context bar): the glyph of each step, the full name as its tooltip. */
export function SizeChips({ ctx, value, onPick }: { ctx: SizeContext; value: SizeId; onPick(id: SizeId): void }) {
  return (
    <div className="ctx-group" role="radiogroup" aria-label={t(ctx.label)}>
      {SIZE_IDS.map((id) => {
        const title = sizeTitle(ctx, id);
        return <button key={id} type="button" role="radio" aria-checked={value === id} className="ctx-chip" title={title} aria-label={title} onMouseDown={keepTyping} onClick={() => onPick(id)}><SizeGlyph glyph={ctx.glyph} size={id} px={16} /></button>;
      })}
    </div>
  );
}
