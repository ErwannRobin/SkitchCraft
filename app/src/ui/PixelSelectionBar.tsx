// Floating action bar of the pixel selection (pointer tool): copy, cut, delete, lift as a layer, filters.
import { useLayoutEffect, useRef, useState, type MouseEvent as RMouseEvent, type PointerEvent as RPointerEvent, type ReactNode } from 'react';
import { t } from '../i18n';
import { FILTER_PRESETS, presetOp, type PixelOps } from '../annotate/usePixelOps';
import { placePixelBar, toScreen } from '../annotate/pixelSelection';
import { displayShortcut, isMacPlatform } from '../lib/shortcuts';
import type { Rect } from '../lib/types';
import type { Size, View } from '../viewer/viewport';
import { ChevronIcon, CopyIcon, Svg, TrashIcon } from './icons';
import { PopList, usePopover } from './Popover';

const CutIcon = () => <Svg size={18}><circle cx="6.5" cy="17.5" r="2.5" /><circle cx="17.5" cy="17.5" r="2.5" /><path d="M8.2 15.7L18 4.5M15.8 15.7L6 4.5" /></Svg>;
const LiftIcon = () => <Svg size={18}><rect x="4" y="12" width="12" height="8" rx="1.5" opacity=".55" /><rect x="8" y="4" width="12" height="8" rx="1.5" /><path d="M14 9V7M13 8l1-1 1 1" /></Svg>;
const FiltersIcon = () => <Svg size={18}><path d="M5 7h8M17 7h2M5 17h2M11 17h8" /><circle cx="15" cy="7" r="2" /><circle cx="9" cy="17" r="2" /></Svg>;

interface Props {
  rect: Rect; view: View; vp: Size; ops: PixelOps;
  /** Why an image command cannot run now (null: it can). */
  disabled(cmd: 'removeBackground' | 'redEye'): string | null;
  busy: boolean;
}

export function PixelSelectionBar({ rect, view, vp, ops, disabled, busy }: Props) {
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ x: number; y: number } | null>(null);
  const s = view.scale, tx = vp.width / 2 - view.cx * s, ty = vp.height / 2 - view.cy * s;
  const sel = toScreen(rect, s, tx, ty);
  useLayoutEffect(() => {
    const el = ref.current; if (!el) return;
    const p = placePixelBar(vp.width, vp.height, el.offsetWidth, el.offsetHeight, sel);
    setPos((q) => (q && Math.abs(q.x - p.x) < 0.5 && Math.abs(q.y - p.y) < 0.5 ? q : p));
  });
  const mac = isMacPlatform();
  const key = (k: string) => displayShortcut(k, mac);
  const stop = { onPointerDown: (e: RPointerEvent) => e.stopPropagation(), onDoubleClick: (e: RMouseEvent) => e.stopPropagation() };
  const btn = (label: string, icon: ReactNode, run: () => void, shortcut?: string, danger = false) => {
    const title = shortcut ? `${t(label)} (${key(shortcut)})` : t(label);
    return <button type="button" className={`ctx-icon${danger ? ' danger' : ''}`} title={title} aria-label={t(label)} disabled={busy} onClick={run}>{icon}</button>;
  };
  return (
    <div ref={ref} className="px-bar" {...stop} style={pos ? { left: pos.x, top: pos.y } : { left: 0, top: 0, visibility: 'hidden' }}>
      <div className="ctxbar" role="toolbar" aria-label={t('Selected pixels')}>
        {btn('Copy', <CopyIcon />, () => { void ops.copy(); }, '⌘C')}
        {btn('Cut', <CutIcon />, () => { void ops.cut(); }, '⌘X')}
        {btn('Delete', <TrashIcon />, ops.del, '⌫', true)}
        {btn('Move as layer', <LiftIcon />, () => { void ops.lift(); })}
        <FiltersMenu ops={ops} disabled={disabled} busy={busy} up={!!pos && pos.y > vp.height / 2} />
      </div>
    </div>
  );
}

function FiltersMenu({ ops, disabled, busy, up }: { ops: PixelOps; disabled: Props['disabled']; busy: boolean; up: boolean }) {
  const pop = usePopover();
  const bg = disabled('removeBackground'), eyes = disabled('redEye');
  const item = (label: string, run: () => void, reason: string | null = null) => (
    <button key={label} type="button" data-item role="menuitem" className="pop-item" disabled={!!reason} title={reason ?? undefined} onClick={() => { pop.close(); run(); }}>{t(label)}</button>
  );
  return (
    <span className="ctx-pop" ref={pop.root}>
      <button type="button" data-trigger className="ctx-icon px-filters" title={t('Filters')} aria-label={t('Filters')} aria-haspopup="menu" aria-expanded={pop.open} disabled={busy}
        onClick={() => pop.setOpen(!pop.open)}><FiltersIcon /><ChevronIcon /></button>
      {pop.open && (
        <PopList label={t('Filters')} align="end" up={up}>
          {FILTER_PRESETS.map((p) => item(p.label, () => ops.filter(presetOp(p))))}
          {item('Pixelate', ops.pixelate)}
          {item('Remove background', () => ops.filter({ op: 'removeBackground', method: 'auto' }), bg)}
          {item('Fix red eyes', ops.fixRedEye, eyes)}
        </PopList>
      )}
    </span>
  );
}
