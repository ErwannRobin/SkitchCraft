import type { MouseEvent, ReactElement } from 'react';
import { PALETTE, TOOL_KEYS, TOOLS_WITH_VARIANTS, type AnnotatorApi, type PenVariant, type RedactVariant, type ShapeVariant, type SizeId, type StampVariant, type ToolId } from '../annotate/toolState';
import { PenIcon, RedactIcon, ShapeIcon, StampIcon, ToolIcon } from './icons';
import { PopList, usePopover } from './Popover';

const TOOL_LABEL: Record<ToolId, string> = { select: 'Select', arrow: 'Arrow', text: 'Text', shape: 'Shape', pen: 'Pen', stamp: 'Stamp', redact: 'Redact', crop: 'Crop' };
const TOOL_ORDER: ToolId[] = ['select', 'arrow', 'text', 'shape', 'pen', 'stamp', 'redact', 'crop'];

const SHAPES: { id: ShapeVariant; label: string }[] = [
  { id: 'roundRect', label: 'Rounded rectangle' }, { id: 'rect', label: 'Rectangle' }, { id: 'ellipse', label: 'Ellipse' }, { id: 'highlightBox', label: 'Highlight box' },
];
const PENS: { id: PenVariant; label: string }[] = [{ id: 'pen', label: 'Pen' }, { id: 'highlighter', label: 'Highlighter' }];
const STAMPS: { id: StampVariant; label: string }[] = [
  { id: 'check', label: 'Check' }, { id: 'cross', label: 'Cross' }, { id: 'heart', label: 'Heart' }, { id: 'star', label: 'Star' }, { id: 'question', label: 'Question' },
  { id: 'exclamation', label: 'Exclamation' }, { id: 'approved', label: 'Approved' }, { id: 'rejected', label: 'Rejected' }, { id: 'marker', label: 'Numbered marker' },
];
const REDACTS: { id: RedactVariant; label: string }[] = [{ id: 'pixelate', label: 'Obscure (pixelate, not secure)' }, { id: 'solid', label: 'Redact (solid, secure)' }];
const SIZES: { id: SizeId; label: string; dot: number }[] = [{ id: 's', label: 'Small', dot: 6 }, { id: 'm', label: 'Medium', dot: 10 }, { id: 'l', label: 'Large', dot: 15 }, { id: 'xl', label: 'Extra large', dot: 20 }];

const rgb = (c: { r: number; g: number; b: number }) => `rgb(${c.r}, ${c.g}, ${c.b})`;
const cap = (k: string) => k.toUpperCase();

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
  const choose = (patch: Parameters<AnnotatorApi['setStyle']>[0]) => { annot.setStyle(patch); annot.setTool(tool); close(); };
  const label = `${TOOL_LABEL[tool]} (${cap(TOOL_KEYS[tool])})`;
  const list: { id: string; label: string; icon: ReactElement; checked: boolean; patch: Parameters<AnnotatorApi['setStyle']>[0] }[] =
    tool === 'shape' ? SHAPES.map((v) => ({ ...v, icon: <ShapeIcon v={v.id} />, checked: st.shape === v.id, patch: { shape: v.id } }))
    : tool === 'pen' ? PENS.map((v) => ({ ...v, icon: <PenIcon v={v.id} />, checked: st.pen === v.id, patch: { pen: v.id } }))
    : tool === 'stamp' ? STAMPS.map((v) => ({ ...v, icon: <StampIcon v={v.id} />, checked: st.stamp === v.id, patch: { stamp: v.id } }))
    : tool === 'redact' ? REDACTS.map((v) => ({ ...v, icon: <RedactIcon v={v.id} />, checked: st.redact === v.id, patch: { redact: v.id } }))
    : [];
  return (
    <div className="tool-wrap" ref={root}>
      <button type="button" data-trigger className={`tool ${variants ? 'has-variants' : ''}`} aria-pressed={active} aria-label={label} title={label}
        aria-haspopup={variants ? 'menu' : undefined} aria-expanded={variants ? open : undefined} onClick={onClick}
        onKeyDown={(e) => { if (variants && (e.key === 'ArrowRight') ) { e.preventDefault(); e.stopPropagation(); setOpen(true); } }}>
        <ToolIcon tool={tool} shape={st.shape} pen={st.pen} stamp={st.stamp} redact={st.redact} />
      </button>
      {open && variants && (
        <PopList label={`${TOOL_LABEL[tool]} variants`} cols={tool === 'stamp' ? 3 : tool === 'shape' ? 2 : 1} className="side">
          {list.map((v) => (
            <button key={v.id} type="button" data-item role="menuitemradio" aria-checked={v.checked} aria-label={v.label} title={v.label} className="pop-item icon-item" onClick={() => choose(v.patch)}>
              {v.icon}{(tool === 'redact' || tool === 'pen') && <span>{v.label}</span>}
            </button>
          ))}
        </PopList>
      )}
    </div>
  );
}

export function ToolPalette({ annot }: { annot: AnnotatorApi }) {
  const color = usePopover();
  const size = usePopover();
  const cur = SIZES.find((s) => s.id === annot.style.size)!;
  return (
    <nav className="palette" aria-label="Annotation tools">
      <div className="tools">{TOOL_ORDER.map((t) => <ToolButton key={t} tool={t} annot={annot} />)}</div>
      <hr className="divider" />
      <div className="tool-wrap" ref={color.root}>
        <button type="button" data-trigger className="tool has-variants" aria-label="Colour" title="Colour" aria-haspopup="menu" aria-expanded={color.open} onClick={() => color.setOpen(!color.open)}>
          <span className="swatch" style={{ background: rgb(annot.style.color) }} />
        </button>
        {color.open && (
          <PopList label="Colour" cols={3} className="side">
            {PALETTE.map((p) => {
              const on = p.color.r === annot.style.color.r && p.color.g === annot.style.color.g && p.color.b === annot.style.color.b;
              return (
                <button key={p.name} type="button" data-item role="menuitemradio" aria-checked={on} aria-label={p.name} title={p.name} className="pop-item swatch-item"
                  onClick={() => { annot.setStyle({ color: p.color }); color.close(); }}>
                  <span className="swatch" style={{ background: rgb(p.color) }} />
                </button>
              );
            })}
          </PopList>
        )}
      </div>
      <div className="tool-wrap" ref={size.root}>
        <button type="button" data-trigger className="tool has-variants" aria-label={`Size: ${cur.label}`} title={`Size: ${cur.label}`} aria-haspopup="menu" aria-expanded={size.open} onClick={() => size.setOpen(!size.open)}>
          <span className="size-dot" style={{ width: cur.dot, height: cur.dot }} />
        </button>
        {size.open && (
          <PopList label="Size" cols={4} className="side">
            {SIZES.map((s) => (
              <button key={s.id} type="button" data-item role="menuitemradio" aria-checked={annot.style.size === s.id} aria-label={s.label} title={s.label} className="pop-item size-item"
                onClick={() => { annot.setStyle({ size: s.id }); size.close(); }}>
                <span className="size-dot" style={{ width: s.dot, height: s.dot }} />
              </button>
            ))}
          </PopList>
        )}
      </div>
    </nav>
  );
}
