import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type MouseEvent, type ReactElement, type ReactNode } from 'react';
import { t } from '../i18n';
import {
  COLOR_CHOICES, OUTLINE_CHOICES, PALETTE, TOOL_KEYS, TOOLS_WITH_VARIANTS, borderFor, drawsHighlight, fillFor, paletteTools, shapeFillOf, shapeFillPatch, shapeFills, sizeVariant, takesFill,
  type AnnotatorApi, type PenVariant, type RedactVariant, type ShapeFill, type ShapeVariant, type SizeId, type ToolId,
} from '../annotate/toolState';
import { canBeDraft } from '../annotate/draft';
import { canBeTransparent } from '../annotate/restyle';
import type { Color } from '../lib/types';
import { TOOL_LABEL } from './commands';
import { GlyphIcon, PenIcon, RedactIcon, ShapeIcon, ToolIcon } from './icons';
import { FILL_GLYPH, STYLE_GLYPH, type Glyph } from './toolGlyphs';
import { PopList, keepTyping, usePopover } from './Popover';
import { ColorPicker, PipetteIcon } from './ColorPicker';
import { formatHex } from './color';
import { startEyedropper } from './eyedropper';
import { SIZE_IDS, SIZE_NAMES, SIZE_SCALE_PX, LineWeightIcon, sizeContext, sizeSubject, sizeTitle, sizeToolGlyph, type SizeContext } from './sizeGlyphs';
import { keyTip, useKeysShown } from './shortcutHints';
import { useAdvanced } from './advancedMode';

const SHAPES: { id: ShapeVariant; label: string }[] = [
  { id: 'roundRect', label: 'Rounded rectangle' }, { id: 'rect', label: 'Rectangle' }, { id: 'line', label: 'Line' }, { id: 'ellipse', label: 'Ellipse' }, { id: 'triangle', label: 'Triangle' },
];
const FILL_LABEL: Record<ShapeFill, string> = { outline: 'Outline', filled: 'Filled', highlight: 'Highlight', spotlight: 'Spotlight', magnifier: 'Magnifier' };
const PENS: { id: PenVariant; label: string }[] = [{ id: 'pen', label: 'Pen' }, { id: 'highlighter', label: 'Highlighter' }, { id: 'smart', label: 'Smart draw' }];
const REDACTS: { id: RedactVariant; label: string }[] = [
  { id: 'pixelate', label: 'Obscure: rectangle (pixelate, not secure)' }, { id: 'round', label: 'Obscure: round (pixelate, not secure)' },
  { id: 'blur', label: 'Obscure: rectangle (blur, not secure)' }, { id: 'blurRound', label: 'Obscure: round (blur, not secure)' },
  { id: 'erase', label: 'Remove: rectangle (blend of the colors around)' }, { id: 'eraseRound', label: 'Remove: round (blend of the colors around)' },
];

const DISABLED_STYLE = { opacity: 0.38, cursor: 'default' } as const;
const rgb = (c: Color) => `rgb(${c.r}, ${c.g}, ${c.b})`;
const sameColor = (a: Color, b: Color) => a.r === b.r && a.g === b.g && a.b === b.b && a.a === b.a;
type StylePatch = Parameters<AnnotatorApi['setStyle']>[0];

/** Places a flyout next to its button, in window coordinates: the strip scrolls, so a flyout positioned inside it would be
 *  cut off. It stays inside the window and follows the strip while it scrolls. */
function Flyout({ children }: { children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const host = ref.current, pop = host?.firstElementChild as HTMLElement | null, wrap = host?.parentElement;
    if (!pop || !wrap) return;
    const place = () => {
      const r = wrap.getBoundingClientRect();
      pop.style.left = `${r.right + 7}px`;
      pop.style.top = `${Math.max(4, Math.min(r.top, window.innerHeight - pop.offsetHeight - 4))}px`;
    };
    place();
    const strip = wrap.closest('.palette');
    strip?.addEventListener('scroll', place);
    window.addEventListener('resize', place);
    return () => { strip?.removeEventListener('scroll', place); window.removeEventListener('resize', place); };
  });
  return <div ref={ref} className="flyout-host">{children}</div>;
}

function ToolButton({ tool, annot, disabled }: { tool: ToolId; annot: AnnotatorApi; disabled?: boolean }) {
  useKeysShown(); // tooltips follow the "Show shortcuts" switch
  const { open, setOpen, root, close } = usePopover();
  useEffect(() => { if (disabled) setOpen(false); }, [disabled, setOpen]);
  // crop options live in the options bar above the image, not in a flyout
  const variants = TOOLS_WITH_VARIANTS.includes(tool) && tool !== 'crop';
  const active = !disabled && annot.tool === tool;
  const st = annot.style;
  const hold = useRef<{ timer: number; fired: boolean }>({ timer: 0, fired: false });
  const openFlyout = () => { if (disabled) return; if (!active) annot.setTool(tool); setOpen(true); };
  // Click: pick the tool, or put it down when it is already picked (no tool = select and move).
  // The corner triangle, a long press or a right-click opens the variants.
  const onClick = (e: MouseEvent<HTMLButtonElement>) => {
    if (disabled) return;
    if (hold.current.fired) { hold.current.fired = false; return; }
    const r = e.currentTarget.getBoundingClientRect();
    const inCorner = variants && e.clientX > r.right - 16 && e.clientY > r.bottom - 16 && e.detail > 0;
    if (inCorner) { if (open) close(); else openFlyout(); return; }
    if (open) close();
    annot.setTool(active ? 'select' : tool);
  };
  const onPointerDown = () => {
    if (!variants || disabled) return;
    window.clearTimeout(hold.current.timer);
    hold.current.fired = false;
    hold.current.timer = window.setTimeout(() => { hold.current.fired = true; openFlyout(); }, 420);
  };
  const endHold = () => window.clearTimeout(hold.current.timer);
  const choose = (patch: StylePatch) => { annot.setStyle(patch); annot.setTool(tool); close(); };
  const [advanced] = useAdvanced();
  const fill = fillFor(st.shape, shapeFillOf(st)), fills = shapeFills(advanced, fill).map((id) => ({ id, label: FILL_LABEL[id] }));
  const chooseFill = (f: ShapeFill) => {
    if (!takesFill(st.shape, f)) return;
    annot.setStyle(shapeFillPatch(f));
    if (annot.selectedIds.length === 0) annot.setTool(tool); // keep a selection: switching tool would clear it
    close();
  };
  const name = keyTip(t(TOOL_LABEL[tool]), TOOL_KEYS[tool].toUpperCase());
  const label = disabled ? name : `${name}${active ? ` — ${t('click again to put it down')}` : ''}${variants ? `; ${t('hold or right-click for options')}` : ''}`;
  const list: { id: string; label: string; icon: ReactElement; checked: boolean; patch: StylePatch }[] =
    tool === 'shape' ? SHAPES.map((v) => ({ ...v, icon: <ShapeIcon v={v.id} />, checked: st.shape === v.id, patch: { shape: v.id } }))
    : tool === 'pen' ? PENS.map((v) => ({ ...v, icon: <PenIcon v={v.id} />, checked: st.pen === v.id, patch: { pen: v.id } }))
    : tool === 'redact' ? REDACTS.map((v) => ({ ...v, icon: <RedactIcon v={v.id} />, checked: st.redact === v.id, patch: { redact: v.id } }))
    : [];
  return (
    <div className="tool-wrap" ref={root}>
      <button type="button" data-trigger className={`tool ${variants ? 'has-variants' : ''}`} aria-pressed={active} aria-label={label} title={label} disabled={disabled}
        aria-haspopup={variants ? 'menu' : undefined} aria-expanded={variants ? open && !disabled : undefined} onClick={onClick}
        onPointerDown={onPointerDown} onPointerUp={endHold} onPointerLeave={endHold}
        onContextMenu={(e) => { if (!variants || disabled) return; e.preventDefault(); openFlyout(); }}
        onKeyDown={(e) => { if (variants && !disabled && e.key === 'ArrowRight') { e.preventDefault(); e.stopPropagation(); setOpen(true); } }}>
        <ToolIcon tool={tool} shape={st.shape} pen={st.pen} redact={st.redact} />
      </button>
      {open && variants && !disabled && (
        <Flyout>
        <PopList label={`${TOOL_LABEL[tool]} variants`} cols={list.length + (tool === 'shape' ? fills.length : 0)} className="side flyout">
          {list.map((v) => (
            <button key={v.id} type="button" data-item role="menuitemradio" aria-checked={v.checked} aria-label={t(v.label)} title={t(v.label)} className="pop-item icon-item" onClick={() => choose(v.patch)}>
              {v.icon}
            </button>
          ))}
          {tool === 'shape' && fills.map((f) => (
            <button key={f.id} type="button" data-item role="menuitemradio" aria-checked={takesFill(st.shape, f.id) && fill === f.id} aria-disabled={!takesFill(st.shape, f.id)} aria-label={t(f.label)}
              title={t(f.label)} className={`pop-item icon-item${f.id === 'outline' ? ' gap-before' : ''}`} style={takesFill(st.shape, f.id) ? undefined : DISABLED_STYLE} onClick={() => chooseFill(f.id)}>
              <GlyphIcon g={FILL_GLYPH[f.id]} />
            </button>
          ))}
        </PopList>
        </Flyout>
      )}
    </div>
  );
}

function Swatch({ color }: { color: Color }) {
  return color.a === 0 ? <span className="swatch swatch-none" /> : <span className="swatch" style={{ background: rgb(color) }} />;
}

/** The border well: a plain white disc ringed with the border color (none: the struck-through swatch). */
function RingSwatch({ color }: { color: Color }) {
  return color.a === 0 ? <span className="swatch swatch-none" /> : <span className="swatch ring-swatch" style={{ borderColor: rgb(color) }} />;
}

function ColorWell({ label, choices, value, onPick, ring, disabled }: {
  disabled?: boolean; label: string; choices: { name: string; color: Color }[]; value: Color; onPick(c: Color): void; ring?: boolean;
}) {
  // the flyout shows the preset swatches, or (after "Custom color…") the color picker, where Tab moves between its controls
  const [custom, setCustom] = useState(false);
  const pop = usePopover(custom);
  useEffect(() => { if (disabled) pop.setOpen(false); }, [disabled, pop.setOpen]);
  const current = choices.find((c) => sameColor(c.color, value));
  const isCustom = !current && value.a > 0;
  const title = `${t(label)}${current ? `: ${t(current.name)}` : isCustom ? `: ${formatHex(value).toUpperCase()}` : ''}`;
  const pipette = () => { pop.close(); startEyedropper(onPick); };
  return (
    <div className="tool-wrap" ref={pop.root}>
      <button type="button" data-trigger className={`tool has-variants${ring ? ' ring-well' : ''}`} aria-label={title} title={title} disabled={disabled} aria-haspopup="menu" aria-expanded={pop.open && !disabled}
        onClick={() => { if (disabled) return; setCustom(false); pop.setOpen(!pop.open); }}>
        {ring ? <RingSwatch color={value} /> : <Swatch color={value} />}
      </button>
      {pop.open && !disabled && !custom && (
        <Flyout>
        <PopList label={label} cols={Math.min(choices.length + 2, 6)} className="side flyout swatches">
          {choices.map((p) => (
            <button key={p.name} type="button" data-item role="menuitemradio" aria-checked={sameColor(p.color, value)} aria-label={t(p.name)} title={t(p.name)} className="pop-item swatch-item"
              onClick={() => { onPick(p.color); pop.close(); }}>
              <Swatch color={p.color} />
            </button>
          ))}
          <button type="button" data-item role="menuitemradio" aria-checked={isCustom} aria-label={t('Custom color…')} title={isCustom ? `${t('Custom color…')} (${formatHex(value).toUpperCase()})` : t('Custom color…')} className="pop-item swatch-item"
            onClick={() => setCustom(true)}>
            {isCustom ? <Swatch color={value} /> : <span className="swatch swatch-custom" />}
          </button>
          <button type="button" data-item role="menuitem" aria-label={t('Pick a color from the image')} title={t('Pick a color from the image')} className="pop-item swatch-item pipette-item" onClick={pipette}>
            <PipetteIcon />
          </button>
        </PopList>
        </Flyout>
      )}
      {pop.open && !disabled && custom && (
        <Flyout>
        <div className="pop side flyout cp-flyout" role="dialog" aria-label={t('Custom color')}>
          <ColorPicker value={value} onPick={onPick} onDone={() => pop.close()} onPipette={pipette} />
        </div>
        </Flyout>
      )}
    </div>
  );
}

/** The size of what the active tool (or the selection) draws, shown as that tool's own mark small and big, with the step's letter.
 *  Always rendered (so the strip never shifts); grayed out when the tool has no size or there is no image. */
function SizeWell({ annot, size: current, ctx, glyph, disabled }: { annot: AnnotatorApi; size: SizeId; ctx: SizeContext | null; glyph: Glyph; disabled?: boolean }) {
  const size = usePopover();
  const off = disabled || !ctx;
  useEffect(() => { if (off) size.setOpen(false); }, [off, size.setOpen]);
  const title = ctx && !disabled ? sizeTitle(ctx, current) : t('Size: not for this tool');
  return (
    <div className="tool-wrap" ref={size.root} onMouseDown={keepTyping}>
      <button type="button" data-trigger className={`tool size-well${off ? '' : ' has-variants'}`} aria-label={title} title={title} disabled={off} aria-haspopup="menu" aria-expanded={!off && size.open}
        onClick={() => { if (!off) size.setOpen(!size.open); }}>
        <LineWeightIcon />
      </button>
      {size.open && ctx && !off && (
        <Flyout>
        <PopList label={t(ctx.label)} cols={SIZE_IDS.length} className="side flyout">
          {SIZE_IDS.map((id) => (
            <button key={id} type="button" data-item role="menuitemradio" aria-checked={current === id} aria-label={t(SIZE_NAMES[id])} title={`${t(ctx.label)}: ${t(SIZE_NAMES[id])}`} className="pop-item size-item"
              style={{ '--gpx': `${SIZE_SCALE_PX[id]}px` } as CSSProperties} onClick={() => { annot.setStyle({ size: id }); size.close(); }}>
              <GlyphIcon g={glyph} />
            </button>
          ))}
        </PopList>
        </Flyout>
      )}
    </div>
  );
}

const STYLES = [{ id: 'clean', label: 'Clean', draft: false }, { id: 'draft', label: 'Draft', draft: true }] as const;

/** Advanced mode: Clean or Draft (drawn by hand), for the next elements and the selection; grayed out when nothing there takes a style. */
function StyleWell({ draft, off, onPick }: { draft: boolean; off?: boolean; onPick(draft: boolean): void }) {
  const pop = usePopover();
  useEffect(() => { if (off) pop.setOpen(false); }, [off, pop.setOpen]);
  const now = STYLES[draft ? 1 : 0], title = off ? t('Style: not for this tool') : `${t('Style')}: ${t(now.label)}`;
  return (
    <div className="tool-wrap" ref={pop.root}>
      <button type="button" data-trigger className={`tool${off ? '' : ' has-variants'}`} aria-label={title} title={title} disabled={off} aria-haspopup="menu" aria-expanded={!off && pop.open}
        onClick={() => { if (!off) pop.setOpen(!pop.open); }}>
        <GlyphIcon g={STYLE_GLYPH[now.id]} />
      </button>
      {pop.open && !off && (
        <Flyout>
        <PopList label={t('Style')} cols={STYLES.length} className="side flyout">
          {STYLES.map((s) => (
            <button key={s.id} type="button" data-item role="menuitemradio" aria-checked={s.draft === draft} aria-label={t(s.label)} title={t(s.label)} className="pop-item icon-item"
              onClick={() => { onPick(s.draft); pop.close(); }}>
              <GlyphIcon g={STYLE_GLYPH[s.id]} />
            </button>
          ))}
        </PopList>
        </Flyout>
      )}
    </div>
  );
}

/** The active tool is drawn in the current ink color; a very dark ink gets a light well (dark theme) and a very pale
 *  one a dark well (light theme), so it stays visible. */
function inkVars(c: Color): { style: CSSProperties; dark: boolean; light: boolean } {
  const lum = (0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b) / 255;
  return { style: { '--ink': rgb(c) } as CSSProperties, dark: c.a !== 0 && lum < 0.3, light: c.a !== 0 && lum > 0.7 };
}

export function ToolPalette({ annot, disabled }: { annot: AnnotatorApi; disabled?: boolean }) {
  const [advanced] = useAdvanced();
  // with a selection, the wells show (and change) the selected element's settings
  const shown = { ...annot.style, ...(annot.selectionStyle ?? {}) };
  const ink = inkVars(shown.color);
  // transparent is offered where it can apply: not for highlights and stamps
  const { tool, style } = annot, picked = annot.annotations.filter((a) => annot.selectedIds.includes(a.id));
  const clearable = picked.length ? picked.some(canBeTransparent)
    : !(tool === 'pen' && style.pen === 'highlighter') && !(tool === 'shape' && drawsHighlight(style)) && tool !== 'stamp';
  // the style is for arrows, lines, texts, shapes (not highlights), pen strokes, steps and stamps; with no tool in hand it is set for the next ones
  const styled = picked.length ? picked.some(canBeDraft)
    : tool === 'select' || tool === 'arrow' || tool === 'text' || (tool === 'shape' && !drawsHighlight(style)) || (tool === 'pen' && style.pen !== 'highlighter') || tool === 'marker' || (tool === 'stamp' && annot.stampItem?.type !== 'emoji');
  // a transparent element is only its border: "none" is not offered then
  const borders = shown.color.a === 0 ? OUTLINE_CHOICES.filter((c) => c.color.a > 0) : OUTLINE_CHOICES;
  const selected = annot.annotations.find((a) => annot.selectedIds.includes(a.id));
  const sizeCtx = sizeContext(annot.tool, sizeVariant(annot.tool, annot.style), selected ? sizeSubject(selected) : null);
  const glyph = sizeToolGlyph(annot.tool, annot.style.shape, annot.style.pen, selected);
  return (
    <nav className="palette" aria-label={t('Annotation tools')} style={ink.style} data-ink={ink.dark ? 'dark' : ink.light ? 'light' : undefined}>
      <div className="tools">{paletteTools(advanced).filter((t) => t !== 'select').map((t) => <ToolButton key={t} tool={t} annot={annot} disabled={disabled} />)}</div>
      <hr className="divider" />
      <ColorWell label={t('Color')} choices={clearable ? COLOR_CHOICES : PALETTE} value={shown.color} onPick={(color) => annot.setStyle({ color })} disabled={disabled} />
      <ColorWell label={t('Border')} choices={borders} value={borderFor(shown.color, shown.outline)} onPick={(outline) => annot.setStyle({ outline })} ring disabled={disabled} />
      <SizeWell annot={annot} size={shown.size} ctx={sizeCtx} glyph={glyph} disabled={disabled} />
      {advanced && <StyleWell draft={shown.draft} off={disabled || !styled} onPick={(draft) => annot.setStyle({ draft })} />}
    </nav>
  );
}
