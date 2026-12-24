// The Backdrop panel: presets, background (a colour or a gradient), padding, corner radius and shadow, shown live on
// the picture while it is open. Apply makes it the document's backdrop (one undo step); Remove takes it off.
import { useEffect, useRef, type KeyboardEvent } from 'react';
import { t } from '../i18n';
import type { Backdrop, BackdropFill, Color } from '../lib/types';
import { ColorPicker } from '../ui/ColorPicker';
import { formatHex } from '../ui/color';
import { usePopover } from '../ui/Popover';
import { keyTip, useKeysShown } from '../ui/shortcutHints';
import { BACKDROP_PRESETS, PADDING_SLIDER_MAX, RADIUS_SLIDER_MAX, cssColor, fillCss, sameBackdrop } from './backdrop';
import '../edit/edit.css';
import './backdrop.css';

/** A colour shown as a round swatch; a click opens the colour picker. */
function ColourWell({ label, value, onPick }: { label: string; value: Color; onPick(c: Color): void }) {
  const pop = usePopover(true); // Tab moves between the picker's controls
  const hex = formatHex(value).toUpperCase();
  return (
    <span className="ctx-pop" ref={pop.root}>
      <button type="button" data-trigger className="ctx-sw" title={`${label}: ${hex}`} aria-label={`${label} ${hex}`}
        aria-haspopup="dialog" aria-expanded={pop.open} onClick={() => pop.setOpen(!pop.open)}>
        <span className="swatch" style={{ background: cssColor(value) }} />
      </button>
      {pop.open && (
        <div className="pop center cp-pop" role="dialog" aria-label={label}>
          <ColorPicker value={value} onPick={onPick} onDone={() => pop.close()} />
        </div>
      )}
    </span>
  );
}

/** The shadow strength a shadow switched on again gets when none was set before. */
const SHADOW_ON = 50;
const GRADIENT_END: Color = { r: 254, g: 180, b: 123, a: 255 };

export function BackdropBar({ value, size, canRemove, onChange, onApply, onCancel, onRemove }: {
  /** The backdrop being set (shown on the picture). */
  value: Backdrop;
  /** Size of the result, px. */
  size: { width: number; height: number } | null;
  /** The document has a backdrop to take off. */
  canRemove: boolean;
  onChange(b: Backdrop): void; onApply(): void; onCancel(): void; onRemove(): void;
}) {
  useKeysShown(); // tooltips follow the "Show shortcuts" switch
  const root = useRef<HTMLDivElement>(null);
  const lastShadow = useRef(value.shadow > 0 ? value.shadow : SHADOW_ON);
  if (value.shadow > 0) lastShadow.current = value.shadow;
  // The keyboard starts in the panel: Enter applies and Esc cancels from any of its controls. The focus goes into the
  // panel when it opens, and back to what opened it (a toolbar button) when it closes. It starts where Enter applies
  // what is shown: on the preset in use, else on the padding slider; never on a button whose Enter would change the
  // look (another preset) before anything was chosen.
  useEffect(() => {
    const from = document.activeElement instanceof HTMLElement && document.activeElement !== document.body ? document.activeElement : null;
    (root.current?.querySelector<HTMLElement>('.backdrop-preset[aria-pressed="true"]') ?? root.current?.querySelector<HTMLElement>('input[data-first]'))?.focus();
    return () => { if (from?.isConnected) from.focus(); };
  }, []);
  const onKey = (e: KeyboardEvent<HTMLDivElement>) => {
    const on = e.target as HTMLElement;
    if (e.defaultPrevented || on.closest('.cp-pop')) return; // the colour picker has its own Enter and Esc
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); onCancel(); }
    // Enter on a button presses it, but for the preset in use: pressing it changes nothing, so Enter applies there too
    else if (e.key === 'Enter' && (!(on instanceof HTMLButtonElement) || on.matches('.backdrop-preset[aria-pressed="true"]'))) { e.preventDefault(); e.stopPropagation(); onApply(); }
  };
  const fill = value.fill;
  const setFill = (f: BackdropFill) => onChange({ ...value, fill: f });
  const toColour = () => { if (fill.kind === 'gradient') setFill({ kind: 'color', color: fill.from }); };
  const toGradient = () => { if (fill.kind === 'color') setFill({ kind: 'gradient', from: fill.color, to: GRADIENT_END, angle: 135 }); };
  return (
    <div className="edit-bar backdrop-bar" role="toolbar" aria-label={t('Backdrop')} ref={root} onKeyDown={onKey}>
      <strong>{t('Backdrop')}</strong>
      <span className="edit-group" role="group" aria-label={t('Presets')}>
        {BACKDROP_PRESETS.map((p) => (
          <button key={p.id} type="button" className="backdrop-preset" aria-pressed={sameBackdrop(p.backdrop, value)} aria-label={t(p.label)} title={t(p.label)}
            onClick={() => onChange(p.backdrop)}>
            <span style={{ background: fillCss(p.backdrop.fill) }} />
          </button>
        ))}
      </span>
      <span className="edit-group" role="group" aria-label={t('Background')}>
        <button type="button" aria-pressed={fill.kind === 'color'} onClick={toColour}>{t('Colour')}</button>
        <button type="button" aria-pressed={fill.kind === 'gradient'} onClick={toGradient}>{t('Gradient')}</button>
        {fill.kind === 'color'
          ? <ColourWell label={t('Background colour')} value={fill.color} onPick={(color) => setFill({ kind: 'color', color })} />
          : (
            <>
              <ColourWell label={t('Start colour')} value={fill.from} onPick={(from) => setFill({ ...fill, from })} />
              <ColourWell label={t('End colour')} value={fill.to} onPick={(to) => setFill({ ...fill, to })} />
              <label className="edit-adjust-row">
                <span>{t('Direction')}<output>{Math.round(fill.angle)}°</output></span>
                <input type="range" min={0} max={360} step={15} value={fill.angle} aria-label={t('Gradient direction in degrees')}
                  onChange={(e) => setFill({ ...fill, angle: e.currentTarget.valueAsNumber })} />
              </label>
            </>
          )}
      </span>
      <label className="edit-adjust-row">
        <span>{t('Padding')}<output>{value.padding}%</output></span>
        <input type="range" data-first min={0} max={PADDING_SLIDER_MAX} step={1} value={Math.min(value.padding, PADDING_SLIDER_MAX)} aria-label={t('Padding')}
          aria-valuetext={`${value.padding}%`} onChange={(e) => onChange({ ...value, padding: e.currentTarget.valueAsNumber })} />
      </label>
      <label className="edit-adjust-row">
        <span>{t('Corner radius')}<output>{value.radius}%</output></span>
        <input type="range" min={0} max={RADIUS_SLIDER_MAX} step={0.5} value={Math.min(value.radius, RADIUS_SLIDER_MAX)} aria-label={t('Corner radius')}
          aria-valuetext={`${value.radius}%`} onChange={(e) => onChange({ ...value, radius: e.currentTarget.valueAsNumber })} />
      </label>
      <span className="edit-group">
        <label className="backdrop-check">
          <input type="checkbox" checked={value.shadow > 0} onChange={(e) => onChange({ ...value, shadow: e.currentTarget.checked ? lastShadow.current : 0 })} />
          {t('Shadow')}
        </label>
        <label className={`edit-adjust-row${value.shadow > 0 ? '' : ' off'}`}>
          <span>{t('Strength')}<output>{value.shadow}</output></span>
          <input type="range" min={5} max={100} step={5} value={value.shadow > 0 ? value.shadow : lastShadow.current} disabled={value.shadow <= 0} aria-label={t('Shadow strength')}
            onChange={(e) => onChange({ ...value, shadow: e.currentTarget.valueAsNumber })} />
        </label>
      </span>
      {size && <span className="edit-note">{size.width} × {size.height} px</span>}
      <button type="button" onClick={onRemove} disabled={!canRemove}>{t('Remove backdrop')}</button>
      <button type="button" className="edit-apply" onClick={onApply} title={keyTip(t('Apply'), 'Enter')}>{t('Apply')}</button>
      <button type="button" onClick={onCancel} title={keyTip(t('Cancel'), 'Esc')}>{t('Cancel')}</button>
    </div>
  );
}
