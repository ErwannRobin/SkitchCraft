import { useRef, useState, type FormEvent } from 'react';
import { useModal } from '../ui/useModal';
import {
  RESIZE_PRESETS, editField, fieldsFromSize, initialFields, megapixels, parseSize, resizeProblem, type Base, type ResizeField, type ResizeFields,
} from './resize';
import './edit.css';

/** Modal sheet: new size in px or percent, linked by a lock-aspect toggle. */
export function ResizeSheet({ base, maxPixels, onApply, onCancel }: {
  base: Base; maxPixels: number | null; onApply(width: number, height: number): void; onCancel(): void;
}) {
  const root = useRef<HTMLDivElement>(null);
  const [lock, setLock] = useState(true);
  const [fields, setFields] = useState<ResizeFields>(() => initialFields(base));
  useModal(root, onCancel);
  const size = parseSize(fields);
  const problem = resizeProblem(size, base, maxPixels);
  const mp = size.width !== null && size.height !== null ? megapixels(size.width, size.height) : null;
  // read the value now: React clears currentTarget before the updater runs
  const set = (f: ResizeField) => (e: { currentTarget: HTMLInputElement }) => { const v = e.currentTarget.value; setFields((cur) => editField(cur, f, v, base, lock)); };
  const preset = (pct: number) => setFields(fieldsFromSize(Math.max(1, Math.round((base.width * pct) / 100)), Math.max(1, Math.round((base.height * pct) / 100)), base));
  const submit = (e: FormEvent) => { e.preventDefault(); if (!problem && size.width !== null && size.height !== null) onApply(size.width, size.height); };
  const bad = (v: number | null) => v === null || !Number.isInteger(v) || v < 1 || v > 65_536;
  return (
    <div className="edit-sheet-backdrop" onMouseDown={(e) => { if (e.target === e.currentTarget) onCancel(); }}>
      <div ref={root} className="edit-sheet" role="dialog" aria-modal="true" aria-label="Resize image">
        <form onSubmit={submit} style={{ display: 'contents' }}>
          <h2>Resize image</h2>
          <div className="edit-sheet-grid">
            <span />
            <span>Pixels</span>
            <span>Percent</span>
            <span>Width</span>
            <input type="text" inputMode="numeric" autoFocus value={fields.width} onChange={set('width')} aria-label="Width in pixels" aria-invalid={bad(size.width)} />
            <input type="text" inputMode="decimal" value={fields.widthPct} onChange={set('widthPct')} aria-label="Width in percent" />
            <span>Height</span>
            <input type="text" inputMode="numeric" value={fields.height} onChange={set('height')} aria-label="Height in pixels" aria-invalid={bad(size.height)} />
            <input type="text" inputMode="decimal" value={fields.heightPct} onChange={set('heightPct')} aria-label="Height in percent" />
          </div>
          <div className="edit-sheet-row">
            <button type="button" aria-pressed={lock} onClick={() => setLock((v) => !v)} title="Keep the aspect ratio">{lock ? 'Aspect locked' : 'Aspect unlocked'}</button>
            {RESIZE_PRESETS.map((p) => <button key={p} type="button" onClick={() => preset(p)}>{p}%</button>)}
          </div>
          <div className="edit-sheet-mp" aria-live="polite">{mp === null ? '' : `${mp.toFixed(2)} MP`} (original {base.width} × {base.height}, {megapixels(base.width, base.height).toFixed(2)} MP)</div>
          <div className="edit-sheet-error" role="alert">{problem && problem !== 'The size is unchanged' ? problem : ''}</div>
          <div className="edit-sheet-row end">
            <button type="button" onClick={onCancel}>Cancel</button>
            <button type="submit" className="edit-apply" disabled={problem !== null}>Resize</button>
          </div>
        </form>
      </div>
    </div>
  );
}
