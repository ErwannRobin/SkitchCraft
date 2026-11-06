import type { CSSProperties, MouseEvent, ReactElement } from 'react';
import {
  CROP_RATIOS, OUTLINE_CHOICES, PALETTE, PALETTE_TOOLS, TOOL_KEYS, TOOLS_WITH_VARIANTS,
  type AnnotatorApi, type PenVariant, type RedactVariant, type ShapeVariant, type SizeId, type ToolId,
} from '../annotate/toolState';
import type { Color } from '../lib/types';
import { TOOL_LABEL } from './commands';
import { GlyphIcon, PenIcon, RedactIcon, ShapeIcon, ToolIcon } from './icons';
import { FILL_GLYPH } from './toolGlyphs';
import { PopList, usePopover } from './Popover';

const SHAPES: { id: ShapeVariant; label: string }[] = [
  { id: 'roundRect', label: 'Rounded rectangle' }, { id: 'rect', label: 'Rectangle' }, { id: 'ellipse', label: 'Ellipse' }, { id: 'highlightBox', label: 'Highlight box' },
];
const PENS: { id: PenVariant; label: string }[] = [{ id: 'pen', label: 'Pen' }, { id: 'highlighter', label: 'Highlighter' }];
const REDACTS: { id: RedactVariant; label: string }[] = [{ id: 'pixelate', label: 'Obscure (pixelate, not secure)' }, { id: 'solid', label: 'Redact (solid, secure)' }];
const SIZES: { id: SizeId; label: string; dot: number }[] = [{ id: 's', label: 'Small', dot: 6 }, { id: 'm', label: 'Medium', dot: 10 }, { id: 'l', label: 'Large', dot: 15 }, { id: 'xl', label: 'Extra large', dot: 20 }];

const DISABLED_STYLE = { opacity: 0.38, cursor: 'default' } as const;
const rgb = (c: Color) => `rgb(${c.r}, ${c.g}, ${c.b})`;
const sameColor = (a: Color, b: Color) => a.r === b.r && a.g === b.g && a.b === b.b && a.a === b.a;
type StylePatch = Parameters<AnnotatorApi['setStyle']>[0];

function ToolButton({ tool, annot }: { tool: ToolId; annot: AnnotatorApi }) {
  const { open, setOpen, root, close } = usePopover();
  const variants = TOOLS_WITH_VARIANTS.includes(tool);
  const active = annot.tool === tool;
  const st = annot.style;
  const onClick = (e: MouseEvent<HTMLButtonElement>) => {
    if (!variants) { annot.setTool(tool); return; }
    const r = e.currentTarget.getBoundingClientRect();
    const inCorner = e.clientX > r.right - 14 && e.clientY > r.bottom - 14 && e.detail > 0;
    if (!active) { annot.setTool(tool); if (inCorner) setOpen(true); } else setOpen(!open);
  };
  const choose = (patch: StylePatch) => { annot.setStyle(patch); annot.setTool(tool); close(); };
  const fillable = st.shape !== 'highlightBox';
  const chooseFill = (shapeFill: boolean) => {
    if (!fillable) return;
    annot.setStyle({ shapeFill });
    if (annot.selectedIds.length === 0) annot.setTool(tool); // keep a selection: switching tool would clear it
    close();
  };
  const ratio = annot.cropRatio;
  const portraitOk = ratio.id !== 'free' && ratio.id !== '1:1';
  const chooseRatio = (id: (typeof CROP_RATIOS)[number]['id']) => { annot.setCropRatio({ id, portrait: ratio.portrait }); annot.setTool(tool); close(); };
  const togglePortrait = () => { if (!portraitOk) return; annot.setCropRatio({ ...ratio, portrait: !ratio.portrait }); annot.setTool(tool); close(); };
  const label = `${TOOL_LABEL[tool]} (${TOOL_KEYS[tool].toUpperCase()})`;
  const list: { id: string; label: string; icon: ReactElement; checked: boolean; patch: StylePatch }[] =
    tool === 'shape' ? SHAPES.map((v) => ({ ...v, icon: <ShapeIcon v={v.id} />, checked: st.shape === v.id, patch: { shape: v.id } }))
    : tool === 'pen' ? PENS.map((v) => ({ ...v, icon: <PenIcon v={v.id} />, checked: st.pen === v.id, patch: { pen: v.id } }))
    : tool === 'redact' ? REDACTS.map((v) => ({ ...v, icon: <RedactIcon v={v.id} />, checked: st.redact === v.id, patch: { redact: v.id } }))
    : [];
  return (
    <div className="tool-wrap" ref={root}>
      <button type="button" data-trigger className={`tool ${variants ? 'has-variants' : ''}`} aria-pressed={active} aria-label={label} title={label}
        aria-haspopup={variants ? 'menu' : undefined} aria-expanded={variants ? open : undefined} onClick={onClick}
        onKeyDown={(e) => { if (variants && e.key === 'ArrowRight') { e.preventDefault(); e.stopPropagation(); setOpen(true); } }}>
        <ToolIcon tool={tool} shape={st.shape} pen={st.pen} redact={st.redact} />
      </button>
      {open && variants && tool === 'crop' && (
        <PopList label="Crop aspect ratio" cols={CROP_RATIOS.length + 1} className="side flyout chips">
          {CROP_RATIOS.map((r) => (
            <button key={r.id} type="button" data-item role="menuitemradio" aria-checked={ratio.id === r.id} aria-label={r.label} title={r.label} className="pop-item" onClick={() => chooseRatio(r.id)}>
              <span>{r.label}</span>
            </button>
          ))}
          <button type="button" data-item role="menuitemcheckbox" aria-checked={portraitOk && ratio.portrait} aria-disabled={!portraitOk} aria-label="Portrait" title={portraitOk ? 'Portrait' : 'Portrait (not for free or square)'} className="pop-item"
            style={portraitOk ? undefined : DISABLED_STYLE} onClick={togglePortrait}>
            <span>Portrait</span>
          </button>
        </PopList>
      )}
      {open && variants && tool !== 'crop' && (
        <PopList label={`${TOOL_LABEL[tool]} variants`} cols={list.length + (tool === 'shape' ? 2 : 0)} className="side flyout">
          {list.map((v) => (
            <button key={v.id} type="button" data-item role="menuitemradio" aria-checked={v.checked} aria-label={v.label} title={v.label} className="pop-item icon-item" onClick={() => choose(v.patch)}>
              {v.icon}
            </button>
          ))}
          {tool === 'shape' && [{ id: 'outline' as const, label: 'Outline', on: false }, { id: 'filled' as const, label: 'Filled', on: true }].map((f) => (
            <button key={f.id} type="button" data-item role="menuitemradio" aria-checked={fillable && st.shapeFill === f.on} aria-disabled={!fillable} aria-label={f.label}
              title={fillable ? f.label : `${f.label} (not for highlight box)`} className={`pop-item icon-item${f.id === 'outline' ? ' gap-before' : ''}`} style={fillable ? undefined : DISABLED_STYLE} onClick={() => chooseFill(f.on)}>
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
  const pop = usePopover();
  const current = choices.find((c) => sameColor(c.color, value));
  const title = `${label}${current ? `: ${current.name}` : ''}`;
  return (
    <div className="tool-wrap" ref={pop.root}>
      <button type="button" data-trigger className={`tool has-variants${ring ? ' ring-well' : ''}`} aria-label={title} title={title} aria-haspopup="menu" aria-expanded={pop.open} onClick={() => pop.setOpen(!pop.open)}>
        <Swatch color={value} />
      </button>
      {pop.open && (
        <PopList label={label} cols={Math.min(choices.length, 6)} className="side flyout swatches">
          {choices.map((p) => (
            <button key={p.name} type="button" data-item role="menuitemradio" aria-checked={sameColor(p.color, value)} aria-label={p.name} title={p.name} className="pop-item swatch-item"
              onClick={() => { onPick(p.color); pop.close(); }}>
              <Swatch color={p.color} />
            </button>
          ))}
        </PopList>
      )}
    </div>
  );
}

function SizeWell({ annot }: { annot: AnnotatorApi }) {
  const size = usePopover();
  const cur = SIZES.find((s) => s.id === annot.style.size) ?? SIZES[1];
  return (
    <div className="tool-wrap" ref={size.root}>
      <button type="button" data-trigger className="tool has-variants" aria-label={`Size: ${cur.label}`} title={`Size: ${cur.label}`} aria-haspopup="menu" aria-expanded={size.open} onClick={() => size.setOpen(!size.open)}>
        <span className="size-dot" style={{ width: cur.dot, height: cur.dot }} />
      </button>
      {size.open && (
        <PopList label="Size" cols={4} className="side flyout">
          {SIZES.map((s) => (
            <button key={s.id} type="button" data-item role="menuitemradio" aria-checked={annot.style.size === s.id} aria-label={s.label} title={s.label} className="pop-item size-item"
              onClick={() => { annot.setStyle({ size: s.id }); size.close(); }}>
              <span className="size-dot" style={{ width: s.dot, height: s.dot }} />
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
  const ink = inkVars(annot.style.color);
  return (
    <nav className="palette" aria-label="Annotation tools" style={ink.style} data-ink={ink.dark ? 'dark' : undefined}>
      <div className="tools">{PALETTE_TOOLS.map((t) => <ToolButton key={t} tool={t} annot={annot} />)}</div>
      <hr className="divider" />
      <ColorWell label="Colour" choices={PALETTE} value={annot.style.color} onPick={(color) => annot.setStyle({ color })} />
      <ColorWell label="Border" choices={OUTLINE_CHOICES} value={annot.style.outline} onPick={(outline) => annot.setStyle({ outline })} ring />
      <SizeWell annot={annot} />
    </nav>
  );
}
