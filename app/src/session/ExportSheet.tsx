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
  /** Destinations other than a picture format (a PDF, an editable document, the animation itself), listed first. */
  extras?: ExportExtra[];
  /** Picture formats are offered (default true); false: only `extras`. */
  pictures?: boolean;
  /** Extra selected when the sheet opens (default: the picture format of `defaults`). */
  initial?: string;
  /** Shown under the picture formats (a PDF page exports alone). */
  pictureNote?: string;
  onSubmit(o: ExportChoice): void;
  onCancel(): void;
}

export interface ExportExtra { id: string; label: string; note?: string }
/** The chosen picture options; `extra` is set when an extra destination was chosen instead (options are then the defaults). */
export type ExportChoice = ExportOptions & { extra?: string };

export function ExportSheet(p: ExportSheetProps) {
  const root = useRef<HTMLDivElement>(null);
  const extras = p.extras ?? [];
  const pictures = p.pictures !== false;
  const [extra, setExtra] = useState<string | null>(p.initial && extras.some((x) => x.id === p.initial) ? p.initial : null);
  const [format, setFormat] = useState<ExportFormatId>(p.defaults.format);
  const [quality, setQuality] = useState(p.defaults.quality);
  const [lossless, setLossless] = useState(p.defaults.lossless);
  useModal(root, p.onCancel);
  const chosenExtra = extras.find((x) => x.id === extra) ?? null;
  const q = usesQuality({ format, lossless });
  return (
    <div className="overlay" onPointerDown={(e) => { if (e.target === e.currentTarget) p.onCancel(); }}>
      <div ref={root} className="sheet dlg" role="dialog" aria-modal="true" aria-labelledby="export-title">
        <header className="sheet-head">
          <h2 id="export-title">Save As / Export</h2>
          <button type="button" className="icon-btn small" onClick={p.onCancel} aria-label="Close"><CloseIcon /></button>
        </header>
        <form className="dlg-body" onSubmit={(e) => { e.preventDefault(); p.onSubmit(extra ? { ...buildExportOptions({ format: p.defaults.format, quality: p.defaults.quality, lossless: p.defaults.lossless }), extra } : buildExportOptions({ format, quality, lossless })); }}>
          <div className="dlg-field">
            <span className="dlg-label" id="export-format">Format</span>
            <div role="radiogroup" aria-labelledby="export-format" className="export-formats">
              {pictures && (
                <div className="seg">
                  {FORMATS.map((f) => (
                    <button key={f.id} type="button" role="radio" aria-checked={!extra && format === f.id} className="seg-btn" autoFocus={!extra && format === f.id} onClick={() => { setExtra(null); setFormat(f.id); }}>{f.label}</button>
                  ))}
                </div>
              )}
              {extras.length > 0 && (
                <div className="seg">
                  {extras.map((x) => (
                    <button key={x.id} type="button" role="radio" aria-checked={extra === x.id} className="seg-btn" autoFocus={extra === x.id} onClick={() => setExtra(x.id)}>{x.label}</button>
                  ))}
                </div>
              )}
            </div>
          </div>
          {chosenExtra ? (chosenExtra.note && <p className="dlg-note">{chosenExtra.note}</p>) : (<>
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
          {p.pictureNote && <p className="dlg-note">{p.pictureNote}</p>}
          </>)}
          <footer className="dlg-actions">
            <button type="button" className="dlg-btn" onClick={p.onCancel}>Cancel</button>
            <button type="submit" className="dlg-btn primary">Save…</button>
          </footer>
        </form>
      </div>
    </div>
  );
}
