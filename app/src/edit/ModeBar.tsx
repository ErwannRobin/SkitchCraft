import { useState } from 'react';
import { t } from '../i18n';
import type { Margins, Dims, ExtendPreset } from './geometry';
import type { Adjustments, AngleFill } from '../lib/types';
import { ADJUSTMENT_KEYS } from './adjust';
import { extendedSize } from './geometry';
import './edit.css';
import { keyTip, useKeysShown } from '../ui/shortcutHints';

type Side = keyof Margins;
const SIDES: { key: Side; label: string }[] = [
  { key: 'left', label: 'Left' }, { key: 'top', label: 'Top' }, { key: 'right', label: 'Right' }, { key: 'bottom', label: 'Bottom' },
];
const PRESETS: { id: ExtendPreset; label: string }[] = [
  { id: 'pct10', label: '+10%' }, { id: 'pct25', label: '+25%' }, { id: 'square', label: 'Square' }, { id: 'wide', label: '16:9' },
];

interface Common { onApply(): void; onCancel(): void; applyDisabled: string | null }

function Actions({ onApply, onCancel, applyDisabled }: Common) {
  useKeysShown(); // tooltips follow the "Show shortcuts" switch
  return (
    <>
      <button type="button" className="edit-apply" onClick={onApply} disabled={applyDisabled !== null} title={applyDisabled ?? 'Apply (Enter)'}>{t('Apply')}</button>
      <button type="button" onClick={onCancel} title={keyTip(t('Cancel'), 'Esc')}>{t('Cancel')}</button>
    </>
  );
}

export function ExtendBar({ image, margins, problem, onPreset, onChange, ...common }: Common & {
  image: Dims; margins: Margins; problem: string | null; onPreset(p: ExtendPreset): void; onChange(side: Side, value: number): void;
}) {
  const size = extendedSize(margins, image);
  return (
    <div className="edit-bar" role="toolbar" aria-label={t('Extend canvas')}>
      <strong>{t('Extend canvas')}</strong>
      <span className="edit-group">
        {PRESETS.map((p) => <button key={p.id} type="button" onClick={() => onPreset(p.id)}>{t(p.label)}</button>)}
      </span>
      <span className="edit-group">
        {SIDES.map((s) => (
          <label key={s.key} className="edit-field">{t(s.label)}
            <input type="number" min={0} inputMode="numeric" placeholder="0" value={margins[s.key] || ''}
              onChange={(e) => onChange(s.key, e.currentTarget.valueAsNumber)} aria-label={t('{side} margin in pixels', { side: t(s.label) })} />
          </label>
        ))}
      </span>
      <span className="edit-note">{size.width} × {size.height} px</span>
      <Actions {...common} applyDisabled={problem} />
    </div>
  );
}

export function StraightenBar({ detecting, problem, onDetect, ...common }: Common & { detecting: boolean; problem: string | null; onDetect(): void }) {
  return (
    <div className="edit-bar" role="toolbar" aria-label={t('Straighten')}>
      <strong>{t('Straighten')}</strong>
      <span className="edit-note">{t('Drag the corners onto the document edges')}</span>
      <button type="button" onClick={onDetect} disabled={detecting}>{t(detecting ? 'Detecting…' : 'Auto-detect')}</button>
      <Actions {...common} applyDisabled={problem ?? common.applyDisabled} />
    </div>
  );
}

export function RedEyeBar({ count, canRemove, onRemove, ...common }: Common & { count: number; canRemove: boolean; onRemove(): void }) {
  useKeysShown();
  return (
    <div className="edit-bar" role="toolbar" aria-label={t('Fix red eyes')}>
      <strong>{t('Fix red eyes')}</strong>
      <span className="edit-note">{count === 0 ? 'Drag a circle over each red eye' : `${count} circle${count === 1 ? '' : 's'}`}</span>
      <button type="button" onClick={onRemove} disabled={!canRemove} title={keyTip(t('Remove selected'), '⌫')}>{t('Remove selected')}</button>
      <Actions {...common} />
    </div>
  );
}

/** Make an area / a colour transparent: the only setting, shown where a tool's options go (the band above the image). */
export function ToleranceBar({ tolerance, onTolerance }: { tolerance: number; onTolerance(v: number): void }) {
  return (
    <div className="ctxbar" role="toolbar" aria-label={t('Options')}>
      <label className="ctx-group" title={t('How far a colour may be from the clicked one and still go')}>
        <span className="ctx-cap">{t('Tolerance')}</span>
        <input type="range" className="ctx-range" min={0} max={100} step={1} value={tolerance} aria-label={t('Tolerance')}
          onChange={(e) => onTolerance(e.currentTarget.valueAsNumber)} />
        <span className="ctx-cap" aria-hidden="true">{tolerance}</span>
      </label>
    </div>
  );
}

export const ANGLE_LIMIT = 45;

/** Numeric angle input; keeps the typed text while focused so partial input such as "-" survives. */
function AngleField({ angle, onAngle }: { angle: number; onAngle(v: number): void }) {
  const [draft, setDraft] = useState<string | null>(null);
  return (
    <label className="edit-field">
      <input className="edit-angle" type="text" inputMode="decimal" value={draft ?? String(angle)} aria-label={t('Angle (numeric)')}
        onChange={(e) => { const t = e.currentTarget.value; setDraft(t); const v = Number(t); if (t.trim() !== '' && Number.isFinite(v)) onAngle(v); }}
        onBlur={() => setDraft(null)} />°
    </label>
  );
}

/** Without `fill` (image layers turn as they are), no fill choice and no size. */
export function RotateAngleBar({ angle, fill, size, onAngle, onFill, onReset, ...common }: Common & {
  angle: number; fill?: AngleFill; size?: Dims; onAngle(v: number): void; onFill?(f: AngleFill): void; onReset(): void;
}) {
  return (
    <div className="edit-bar" role="toolbar" aria-label={t('Rotate by angle')}>
      <strong>{t('Rotate by angle')}</strong>
      <input type="range" min={-ANGLE_LIMIT} max={ANGLE_LIMIT} step={0.1} value={angle} aria-label={t('Angle in degrees')}
        onChange={(e) => onAngle(e.currentTarget.valueAsNumber)} onDoubleClick={() => onAngle(0)} />
      <AngleField angle={angle} onAngle={onAngle} />
      {fill && onFill && (
        <span className="edit-group" role="group" aria-label={t('Fill')}>
          <button type="button" aria-pressed={fill === 'crop'} onClick={() => onFill('crop')} title={t('Crop to the image content')}>{t('Crop')}</button>
          <button type="button" aria-pressed={fill === 'expand'} onClick={() => onFill('expand')} title={t('Grow the canvas; corners are transparent')}>{t('Expand')}</button>
        </span>
      )}
      {size && <span className="edit-note">{size.width} × {size.height} px</span>}
      <button type="button" onClick={onReset} disabled={angle === 0}>{t('Reset')}</button>
      <Actions {...common} />
    </div>
  );
}

const ADJUST_LABELS: Record<keyof Adjustments, string> = {
  exposure: 'Exposure', temperature: 'Temperature', brightness: 'Brightness', contrast: 'Contrast', saturation: 'Saturation',
};

export function AdjustBar({ values, onChange, onResetAll, ...common }: Common & {
  values: Adjustments; onChange(key: keyof Adjustments, v: number): void; onResetAll(): void;
}) {
  return (
    <div className="edit-bar" role="toolbar" aria-label={t('Adjust colours')}>
      <strong>{t('Adjust colours')}</strong>
      {ADJUSTMENT_KEYS.map((k) => (
        <label key={k} className="edit-adjust-row">
          <span>{ADJUST_LABELS[k]}<output>{values[k]}</output></span>
          <input type="range" min={-100} max={100} step={1} value={values[k]} aria-label={ADJUST_LABELS[k]}
            onChange={(e) => onChange(k, e.currentTarget.valueAsNumber)} onDoubleClick={() => onChange(k, 0)} title={t('Double-click to reset')} />
        </label>
      ))}
      <button type="button" onClick={onResetAll} disabled={common.applyDisabled !== null}>{t('Reset all')}</button>
      <Actions {...common} />
    </div>
  );
}
