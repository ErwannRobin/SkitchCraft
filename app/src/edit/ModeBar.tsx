import type { Margins, Dims, ExtendPreset } from './geometry';
import { extendedSize } from './geometry';
import './edit.css';

type Side = keyof Margins;
const SIDES: { key: Side; label: string }[] = [
  { key: 'left', label: 'Left' }, { key: 'top', label: 'Top' }, { key: 'right', label: 'Right' }, { key: 'bottom', label: 'Bottom' },
];
const PRESETS: { id: ExtendPreset; label: string }[] = [
  { id: 'pct10', label: '+10%' }, { id: 'pct25', label: '+25%' }, { id: 'square', label: 'Square' }, { id: 'wide', label: '16:9' },
];

interface Common { onApply(): void; onCancel(): void; applyDisabled: string | null }

function Actions({ onApply, onCancel, applyDisabled }: Common) {
  return (
    <>
      <button type="button" className="edit-apply" onClick={onApply} disabled={applyDisabled !== null} title={applyDisabled ?? 'Apply (Enter)'}>Apply</button>
      <button type="button" onClick={onCancel} title="Cancel (Esc)">Cancel</button>
    </>
  );
}

export function ExtendBar({ image, margins, problem, onPreset, onChange, ...common }: Common & {
  image: Dims; margins: Margins; problem: string | null; onPreset(p: ExtendPreset): void; onChange(side: Side, value: number): void;
}) {
  const size = extendedSize(margins, image);
  return (
    <div className="edit-bar" role="toolbar" aria-label="Extend canvas">
      <strong>Extend canvas</strong>
      <span className="edit-group">
        {PRESETS.map((p) => <button key={p.id} type="button" onClick={() => onPreset(p.id)}>{p.label}</button>)}
      </span>
      <span className="edit-group">
        {SIDES.map((s) => (
          <label key={s.key} className="edit-field">{s.label}
            <input type="number" min={0} inputMode="numeric" placeholder="0" value={margins[s.key] || ''}
              onChange={(e) => onChange(s.key, e.currentTarget.valueAsNumber)} aria-label={`${s.label} margin in pixels`} />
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
    <div className="edit-bar" role="toolbar" aria-label="Straighten">
      <strong>Straighten</strong>
      <span className="edit-note">Drag the corners onto the document edges</span>
      <button type="button" onClick={onDetect} disabled={detecting}>{detecting ? 'Detecting…' : 'Auto-detect'}</button>
      <Actions {...common} applyDisabled={problem ?? common.applyDisabled} />
    </div>
  );
}

export function RedEyeBar({ count, canRemove, onRemove, ...common }: Common & { count: number; canRemove: boolean; onRemove(): void }) {
  return (
    <div className="edit-bar" role="toolbar" aria-label="Fix red eyes">
      <strong>Fix red eyes</strong>
      <span className="edit-note">{count === 0 ? 'Drag a circle over each red eye' : `${count} circle${count === 1 ? '' : 's'}`}</span>
      <button type="button" onClick={onRemove} disabled={!canRemove} title="Remove selected (Delete)">Remove selected</button>
      <Actions {...common} />
    </div>
  );
}
