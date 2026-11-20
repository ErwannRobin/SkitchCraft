import { useRef, useState, type CSSProperties, type MouseEvent, type ReactElement } from 'react';
import { t } from '../i18n';
import {
  OUTLINE_CHOICES, PALETTE, PALETTE_TOOLS, TOOL_KEYS, TOOLS_WITH_VARIANTS,
  type AnnotatorApi, type PenVariant, type RedactVariant, type ShapeVariant, type SizeId, type ToolId,
} from '../annotate/toolState';
import type { Color } from '../lib/types';
import { TOOL_LABEL } from './commands';
import { GlyphIcon, PenIcon, RedactIcon, ShapeIcon, ToolIcon } from './icons';
import { FILL_GLYPH } from './toolGlyphs';
import { PopList, usePopover } from './Popover';
import { ColorPicker, PipetteIcon } from './ColorPicker';
import { formatHex } from './color';
import { startEyedropper } from './eyedropper';
import { SIZE_IDS, SIZE_NAMES, SizeGlyph, sizeContext, sizeSubject, sizeTitle, type SizeContext } from './sizeGlyphs';

const SHAPES: { id: ShapeVariant; label: string }[] = [
  { id: 'roundRect', label: 'Rounded rectangle' }, { id: 'rect', label: 'Rectangle' }, { id: 'line', label: 'Line' }, { id: 'ellipse', label: 'Ellipse' }, { id: 'highlightBox', label: 'Highlight box' },
];
const PENS: { id: PenVariant; label: string }[] = [{ id: 'pen', label: 'Pen' }, { id: 'highlighter', label: 'Highlighter' }];
const REDACTS: { id: RedactVariant; label: string }[] = [
  { id: 'pixelate', label: 'Obscure: rectangle (pixelate, not secure)' }, { id: 'round', label: 'Obscure: round (pixelate, not secure)' },
  { id: 'erase', label: 'Remove: rectangle (blend of the colours around)' }, { id: 'eraseRound', label: 'Remove: round (blend of the colours around)' },
];

const DISABLED_STYLE = { opacity: 0.38, cursor: 'default' } as const;
const rgb = (c: Color) => `rgb(${c.r}, ${c.g}, ${c.b})`;
const sameColor = (a: Color, b: Color) => a.r === b.r && a.g === b.g && a.b === b.b && a.a === b.a;
type StylePatch = Parameters<AnnotatorApi['setStyle']>[0];

function ToolButton({ tool, annot }: { tool: ToolId; annot: AnnotatorApi }) {
  const { open, setOpen, root, close } = usePopover();
  // crop options live in the options bar above the image, not in a flyout
  const variants = TOOLS_WITH_VARIANTS.includes(tool) && tool !== 'crop';
  const active = annot.tool === tool;
  const st = annot.style;
  const hold = useRef<{ timer: number; fired: boolean }>({ timer: 0, fired: false });
  const openFlyout = () => { if (!active) annot.setTool(tool); setOpen(true); };
  // Click: pick the tool, or put it down when it is already picked (no tool = select and move).
  // The corner triangle, a long press or a right-click opens the variants.
  const onClick = (e: MouseEvent<HTMLButtonElement>) => {
    if (hold.current.fired) { hold.current.fired = false; return; }
    const r = e.currentTarget.getBoundingClientRect();
    const inCorner = variants && e.clientX > r.right - 16 && e.clientY > r.bottom - 16 && e.detail > 0;
    if (inCorner) { if (open) close(); else openFlyout(); return; }
    if (open) close();
    annot.setTool(active ? 'select' : tool);
  };
  const onPointerDown = () => {
    if (!variants) return;
    window.clearTimeout(hold.current.timer);
    hold.current.fired = false;
    hold.current.timer = window.setTimeout(() => { hold.current.fired = true; openFlyout(); }, 420);
  };
  const endHold = () => window.clearTimeout(hold.current.timer);
  const choose = (patch: StylePatch) => { annot.setStyle(patch); annot.setTool(tool); close(); };
  const fillable = st.shape !== 'highlightBox' && st.shape !== 'line';
  const chooseFill = (shapeFill: boolean) => {
    if (!fillable) return;
    annot.setStyle({ shapeFill });
    if (annot.selectedIds.length === 0) annot.setTool(tool); // keep a selection: switching tool would clear it
    close();
  };
  const label = `${t(TOOL_LABEL[tool])} (${TOOL_KEYS[tool].toUpperCase()})${active ? ` — ${t('click again to put it down')}` : ''}${variants ? `; ${t('hold or right-click for options')}` : ''}`;
  const list: { id: string; label: string; icon: ReactElement; checked: boolean; patch: StylePatch }[] =
    tool === 'shape' ? SHAPES.map((v) => ({ ...v, icon: <ShapeIcon v={v.id} />, checked: st.shape === v.id, patch: { shape: v.id } }))
    : tool === 'pen' ? PENS.map((v) => ({ ...v, icon: <PenIcon v={v.id} />, checked: st.pen === v.id, patch: { pen: v.id } }))
    : tool === 'redact' ? REDACTS.map((v) => ({ ...v, icon: <RedactIcon v={v.id} />, checked: st.redact === v.id, patch: { redact: v.id } }))
    : [];
  return (
    <div className="tool-wrap" ref={root}>
      <button type="button" data-trigger className={`tool ${variants ? 'has-variants' : ''}`} aria-pressed={active} aria-label={label} title={label}
        aria-haspopup={variants ? 'menu' : undefined} aria-expanded={variants ? open : undefined} onClick={onClick}
        onPointerDown={onPointerDown} onPointerUp={endHold} onPointerLeave={endHold}
        onContextMenu={(e) => { if (!variants) return; e.preventDefault(); openFlyout(); }}
        onKeyDown={(e) => { if (variants && e.key === 'ArrowRight') { e.preventDefault(); e.stopPropagation(); setOpen(true); } }}>
        <ToolIcon tool={tool} shape={st.shape} pen={st.pen} redact={st.redact} />
      </button>
      {open && variants && (
        <PopList label={`${TOOL_LABEL[tool]} variants`} cols={list.length + (tool === 'shape' ? 2 : 0)} className="side flyout">
          {list.map((v) => (
            <button key={v.id} type="button" data-item role="menuitemradio" aria-checked={v.checked} aria-label={t(v.label)} title={t(v.label)} className="pop-item icon-item" onClick={() => choose(v.patch)}>
              {v.icon}
            </button>
          ))}
          {tool === 'shape' && [{ id: 'outline' as const, label: 'Outline', on: false }, { id: 'filled' as const, label: 'Filled', on: true }].map((f) => (
            <button key={f.id} type="button" data-item role="menuitemradio" aria-checked={fillable && st.shapeFill === f.on} aria-disabled={!fillable} aria-label={t(f.label)}
              title={fillable ? f.label : `${f.label} (not for highlight box or line)`} className={`pop-item icon-item${f.id === 'outline' ? ' gap-before' : ''}`} style={fillable ? undefined : DISABLED_STYLE} onClick={() => chooseFill(f.on)}>
              <GlyphIcon g={FILL_GLYPH[f.id]} />
            </button>
          ))}
        </PopList>
      )}
    </div>
  );
}

function Swatch({ color }: { color: Color }) {
  return color.a === 0 ? <span className="swatch swatch-none" /> : <span className="swatch" style={{ background: rgb(color) }} />;
}

function ColorWell({ label, choices, value, onPick, ring }: {
  label: string; choices: { name: string; color: Color }[]; value: Color; onPick(c: Color): void; ring?: boolean;
}) {
  // the flyout shows the preset swatches, or (after "Custom colour…") the colour picker, where Tab moves between its controls
  const [custom, setCustom] = useState(false);
  const pop = usePopover(custom);
  const current = choices.find((c) => sameColor(c.color, value));
  const isCustom = !current && value.a > 0;
  const title = `${t(label)}${current ? `: ${t(current.name)}` : isCustom ? `: ${formatHex(value).toUpperCase()}` : ''}`;
  const pipette = () => { pop.close(); startEyedropper(onPick); };
  return (
    <div className="tool-wrap" ref={pop.root}>
      <button type="button" data-trigger className={`tool has-variants${ring ? ' ring-well' : ''}`} aria-label={title} title={title} aria-haspopup="menu" aria-expanded={pop.open}
        onClick={() => { setCustom(false); pop.setOpen(!pop.open); }}>
        <Swatch color={value} />
      </button>
      {pop.open && !custom && (
        <PopList label={label} cols={Math.min(choices.length + 2, 6)} className="side flyout swatches">
          {choices.map((p) => (
            <button key={p.name} type="button" data-item role="menuitemradio" aria-checked={sameColor(p.color, value)} aria-label={t(p.name)} title={t(p.name)} className="pop-item swatch-item"
              onClick={() => { onPick(p.color); pop.close(); }}>
              <Swatch color={p.color} />
            </button>
          ))}
          <button type="button" data-item role="menuitemradio" aria-checked={isCustom} aria-label={t('Custom colour…')} title={isCustom ? `${t('Custom colour…')} (${formatHex(value).toUpperCase()})` : t('Custom colour…')} className="pop-item swatch-item"
            onClick={() => setCustom(true)}>
            {isCustom ? <Swatch color={value} /> : <span className="swatch swatch-custom" />}
          </button>
          <button type="button" data-item role="menuitem" aria-label={t('Pick a colour from the image')} title={t('Pick a colour from the image')} className="pop-item swatch-item pipette-item" onClick={pipette}>
            <PipetteIcon />
          </button>
        </PopList>
      )}
      {pop.open && custom && (
        <div className="pop side flyout cp-flyout" role="dialog" aria-label={t('Custom colour')}>
          <ColorPicker value={value} onPick={onPick} onDone={() => pop.close()} onPipette={pipette} />
        </div>
      )}
    </div>
  );
}

/** The size of what the active tool (or the selection) draws, shown as that tool's own mark: line, stroke, border, letter or disc. */
function SizeWell({ annot, size: current, ctx }: { annot: AnnotatorApi; size: SizeId; ctx: SizeContext }) {
  const size = usePopover();
  const title = sizeTitle(ctx, current);
  return (
    <div className="tool-wrap" ref={size.root}>
      <button type="button" data-trigger className="tool has-variants" aria-label={title} title={title} aria-haspopup="menu" aria-expanded={size.open} onClick={() => size.setOpen(!size.open)}>
        <SizeGlyph glyph={ctx.glyph} size={current} />
      </button>
      {size.open && (
        <PopList label={t(ctx.label)} cols={SIZE_IDS.length} className="side flyout">
          {SIZE_IDS.map((id) => (
            <button key={id} type="button" data-item role="menuitemradio" aria-checked={current === id} aria-label={t(SIZE_NAMES[id])} title={`${t(ctx.label)}: ${t(SIZE_NAMES[id])}`} className="pop-item size-item"
              onClick={() => { annot.setStyle({ size: id }); size.close(); }}>
              <SizeGlyph glyph={ctx.glyph} size={id} />
            </button>
          ))}
        </PopList>
      )}
    </div>
  );
}

/** The active tool is drawn in the current ink colour; a very dark ink gets a light well so it stays visible. */
function inkVars(c: Color): { style: CSSProperties; dark: boolean } {
  const lum = (0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b) / 255;
  return { style: { '--ink': rgb(c) } as CSSProperties, dark: c.a !== 0 && lum < 0.3 };
}

export function ToolPalette({ annot }: { annot: AnnotatorApi }) {
  // with a selection, the wells show (and change) the selected element's settings
  const shown = { ...annot.style, ...(annot.selectionStyle ?? {}) };
  const ink = inkVars(shown.color);
  const selected = annot.annotations.find((a) => annot.selectedIds.includes(a.id));
  const sizeCtx = sizeContext(annot.tool, annot.tool === 'pen' ? annot.style.pen : annot.style.shape, selected ? sizeSubject(selected) : null);
  return (
    <nav className="palette" aria-label={t('Annotation tools')} style={ink.style} data-ink={ink.dark ? 'dark' : undefined}>
      <div className="tools">{PALETTE_TOOLS.filter((t) => t !== 'select').map((t) => <ToolButton key={t} tool={t} annot={annot} />)}</div>
      <hr className="divider" />
      <ColorWell label={t('Colour')} choices={PALETTE} value={shown.color} onPick={(color) => annot.setStyle({ color })} />
      <ColorWell label={t('Border')} choices={OUTLINE_CHOICES} value={shown.outline} onPick={(outline) => annot.setStyle({ outline })} ring />
      {sizeCtx && <SizeWell annot={annot} size={shown.size} ctx={sizeCtx} />}
    </nav>
  );
}
