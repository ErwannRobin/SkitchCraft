import { useRef, useState } from 'react';
import { CloseIcon } from '../ui/icons';
import { useModal } from '../ui/useModal';
import type { ExportFormatId, ExportOptions } from '../lib/types';
import { FORMATS, ORA_MERGE_NOTE, buildExportOptions, dropsAlpha, usesQuality } from './save';
import './session.css';

export interface ExportSheetProps {
  /** Output size with the crop applied. */
  width: number; height: number; cropped: boolean;
  /** Annotations will be flattened into the pixels (PRD §9.4). */
  annotated: boolean;
  hasAlpha: boolean;
  /** The document comes from an OpenRaster file: exporting to .ora merges its layers. */
  sourceOra?: boolean;
  defaults: Required<ExportOptions>;
  onSubmit(o: ExportOptions): void;
  onCancel(): void;
}

export function ExportSheet(p: ExportSheetProps) {
  const root = useRef<HTMLDivElement>(null);
  const [format, setFormat] = useState<ExportFormatId>(p.defaults.format);
  const [quality, setQuality] = useState(p.defaults.quality);
  const [lossless, setLossless] = useState(p.defaults.lossless);
  useModal(root, p.onCancel);
  const q = usesQuality({ format, lossless });
  return (
    <div className="overlay" onPointerDown={(e) => { if (e.target === e.currentTarget) p.onCancel(); }}>
      <div ref={root} className="sheet dlg" role="dialog" aria-modal="true" aria-labelledby="export-title">
        <header className="sheet-head">
          <h2 id="export-title">Save As / Export</h2>
          <button type="button" className="icon-btn small" onClick={p.onCancel} aria-label="Close"><CloseIcon /></button>
        </header>
        <form className="dlg-body" onSubmit={(e) => { e.preventDefault(); p.onSubmit(buildExportOptions({ format, quality, lossless })); }}>
          <div className="dlg-field">
            <span className="dlg-label" id="export-format">Format</span>
            <div className="seg" role="radiogroup" aria-labelledby="export-format">
              {FORMATS.map((f) => (
                <button key={f.id} type="button" role="radio" aria-checked={format === f.id} className="seg-btn" autoFocus={format === f.id} onClick={() => setFormat(f.id)}>{f.label}</button>
              ))}
            </div>
          </div>
          {format === 'webp' && (
            <label className="dlg-check"><input type="checkbox" checked={lossless} onChange={(e) => setLossless(e.target.checked)} /> Lossless WebP</label>
          )}
          {q && (
            <div className="dlg-field">
              <label className="dlg-label" htmlFor="export-quality">Quality</label>
              <div className="dlg-range">
                <input id="export-quality" type="range" min={1} max={100} value={quality} onChange={(e) => setQuality(Number(e.target.value))} aria-valuetext={`${quality} percent`} />
                <output htmlFor="export-quality">{quality}</output>
              </div>
            </div>
          )}
          <p className="dlg-info">Output size: <strong>{p.width} × {p.height} px</strong>{p.cropped ? ' (crop applied)' : ''}</p>
          {format === 'ora' && <p className="dlg-note">Keeps annotations on their own layer; they become pixels when reopened.</p>}
          {format === 'ora' && p.sourceOra && <p className="dlg-note">{ORA_MERGE_NOTE}</p>}
          {p.annotated && format !== 'ora' && <p className="dlg-note">Annotations are flattened into the exported image.</p>}
          {p.hasAlpha && dropsAlpha(format) && <p className="dlg-note">{format.toUpperCase()} has no transparency: transparent areas become white.</p>}
          <footer className="dlg-actions">
            <button type="button" className="dlg-btn" onClick={p.onCancel}>Cancel</button>
            <button type="submit" className="dlg-btn primary">Save…</button>
          </footer>
        </form>
      </div>
    </div>
  );
}
