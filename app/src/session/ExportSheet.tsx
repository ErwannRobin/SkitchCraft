import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { t } from '../i18n';
import { CloseIcon, Svg } from '../ui/icons';
import { useModal } from '../ui/useModal';
import type { ExportFormatId, ExportOptions } from '../lib/types';
import { FORMATS, ORA_MERGE_NOTE, buildExportOptions, dropsAlpha, usesQuality } from './save';
import { formatBytes } from './fileSize';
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
  /** Estimated size in bytes of the picture written with these options (rejects: no estimate is shown). */
  estimate?: (o: ExportOptions) => Promise<number>;
  onSubmit(o: ExportChoice): void;
  onCancel(): void;
}

export interface ExportExtra {
  id: string; label: string; note?: string;
  /** One muted line under the label (default by id). */
  caption?: string;
  /** Known size of what this destination writes. */
  bytes?: number;
}
/** The chosen picture options; `extra` is set when an extra destination was chosen instead (options are then the defaults). */
export type ExportChoice = ExportOptions & { extra?: string };

const ESTIMATE_DELAY_MS = 200;

/** Short card captions (English keys, translated). */
function formatCaption(id: ExportFormatId): string {
  switch (id) {
    case 'png': return t('Lossless · transparency');
    case 'jpeg': return t('Small · photos');
    case 'webp': return t('Small · modern');
    case 'tiff': return t('Lossless · archival');
    case 'bmp': return t('Uncompressed');
    case 'ora': return t('Layers');
  }
}
const formatName = (id: ExportFormatId, label: string) => (id === 'ora' ? 'OpenRaster' : label);
function extraCaption(x: ExportExtra): string {
  if (x.caption) return x.caption;
  if (x.id === 'pdf') return t('Portable document');
  if (x.id === 'skitchcraft') return t('Editable annotations');
  if (x.id === 'animation') return t('Keeps the animation');
  return '';
}
const extraName = (x: ExportExtra) => (x.id === 'skitchcraft' ? t('SkitchCraft') : x.label);

function Card(p: { label: string; caption: string; checked: boolean; onSelect(): void }) {
  return (
    <button type="button" role="radio" aria-checked={p.checked} tabIndex={p.checked ? 0 : -1} className="fmt-card" autoFocus={p.checked} onClick={p.onSelect}>
      <span className="fmt-name">{p.label}</span>
      <span className="fmt-cap">{p.caption}</span>
    </button>
  );
}

function Note({ tone = 'info', children }: { tone?: 'info' | 'warn'; children: ReactNode }) {
  return (
    <p className={`dlg-note ${tone}`}>
      <Svg size={14}>{tone === 'warn'
        ? <path d="M12 4l9 16H3L12 4zM12 10v4M12 17v.5" />
        : <path d="M12 3a9 9 0 100 18 9 9 0 000-18zM12 11v5M12 8v.5" />}</Svg>
      <span>{children}</span>
    </p>
  );
}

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

  // Estimated size of the picture: debounced, stale answers ignored, nothing shown when it fails.
  const pictureOptions = useMemo(() => buildExportOptions({ format, quality, lossless }), [format, quality, lossless]);
  const optionsKey = JSON.stringify(pictureOptions);
  const estimate = p.estimate;
  const [est, setEst] = useState<{ bytes: number | null; pending: boolean }>({ bytes: null, pending: !!estimate });
  useEffect(() => {
    if (!estimate || chosenExtra) return;
    let live = true;
    setEst((s) => ({ ...s, pending: true }));
    const timer = setTimeout(() => {
      estimate(JSON.parse(optionsKey) as ExportOptions).then(
        (bytes) => { if (live) setEst({ bytes: Number.isFinite(bytes) && bytes >= 0 ? bytes : null, pending: false }); },
        () => { if (live) setEst({ bytes: null, pending: false }); },
      );
    }, ESTIMATE_DELAY_MS);
    return () => { live = false; clearTimeout(timer); };
  }, [estimate, optionsKey, chosenExtra]);

  // Arrow keys move the choice across every card (pictures, then documents).
  const onKeys = (e: KeyboardEvent) => {
    const cards = Array.from(root.current?.querySelectorAll<HTMLElement>('.fmt-card') ?? []);
    const i = cards.indexOf(document.activeElement as HTMLElement);
    const step = e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? -1 : 0;
    if (i < 0 || !step) return;
    e.preventDefault();
    const next = cards[(i + step + cards.length) % cards.length];
    next.click(); next.focus();
  };

  const sizeText = `${p.width} × ${p.height} px`;
  const both = pictures && extras.length > 0;
  const sizeStat = chosenExtra
    ? (chosenExtra.bytes != null ? <span className="sum-size">≈ {formatBytes(chosenExtra.bytes)}</span> : null)
    : est.bytes != null || est.pending
      ? <span className={`sum-size${est.pending ? ' pending' : ''}`} aria-live="polite">{est.bytes != null ? `≈ ${formatBytes(est.bytes)}` : t('Estimating…')}</span>
      : null;

  return (
    <div className="overlay" onPointerDown={(e) => { if (e.target === e.currentTarget) p.onCancel(); }}>
      <div ref={root} className="sheet dlg dlg-export" role="dialog" aria-modal="true" aria-labelledby="export-title">
        <header className="sheet-head">
          <h2 id="export-title">{t('Save As / Export')}</h2>
          <button type="button" className="icon-btn small" onClick={p.onCancel} aria-label={t('Close')}><CloseIcon /></button>
        </header>
        <form className="dlg-body" onSubmit={(e) => { e.preventDefault(); p.onSubmit(extra ? { ...buildExportOptions({ format: p.defaults.format, quality: p.defaults.quality, lossless: p.defaults.lossless }), extra } : buildExportOptions({ format, quality, lossless })); }}>
          <div className="export-formats" role="radiogroup" aria-label={t('Format')} onKeyDown={onKeys}>
            {pictures && (
              <div className="dlg-field">
                <span className="dlg-label">{both ? t('Picture') : t('Format')}</span>
                <div className="fmt-grid">
                  {FORMATS.map((f) => (
                    <Card key={f.id} label={formatName(f.id, f.label)} caption={formatCaption(f.id)} checked={!extra && format === f.id} onSelect={() => { setExtra(null); setFormat(f.id); }} />
                  ))}
                </div>
              </div>
            )}
            {extras.length > 0 && (
              <div className="dlg-field">
                <span className="dlg-label">{both ? t('Document') : t('Format')}</span>
                <div className="fmt-grid">
                  {extras.map((x) => (
                    <Card key={x.id} label={extraName(x)} caption={extraCaption(x)} checked={extra === x.id} onSelect={() => setExtra(x.id)} />
                  ))}
                </div>
              </div>
            )}
          </div>
          {chosenExtra ? (chosenExtra.note && <Note>{chosenExtra.note}</Note>) : (<>
          {format === 'webp' && (
            <label className="dlg-check"><input type="checkbox" checked={lossless} onChange={(e) => setLossless(e.target.checked)} /> {t('Lossless WebP')}</label>
          )}
          {q && (
            <div className="dlg-field">
              <label className="dlg-label" htmlFor="export-quality">{t('Quality')}</label>
              <div className="dlg-range">
                <input id="export-quality" type="range" min={1} max={100} value={quality} onChange={(e) => setQuality(Number(e.target.value))} aria-valuetext={`${quality} percent`} />
                <output htmlFor="export-quality">{quality}</output>
              </div>
            </div>
          )}
          {format === 'ora' && <Note>{t('Keeps annotations on their own layer; they become pixels when reopened.')}</Note>}
          {format === 'ora' && p.sourceOra && <Note>{t(ORA_MERGE_NOTE)}</Note>}
          {p.annotated && format !== 'ora' && <Note>{t('Annotations are flattened into the exported image.')}</Note>}
          {p.hasAlpha && dropsAlpha(format) && <Note tone="warn">{t('{format} has no transparency: transparent areas become white.', { format: format.toUpperCase() })}</Note>}
          {p.pictureNote && <Note>{p.pictureNote}</Note>}
          </>)}
          <div className="export-summary">
            <span className="sum-dims">{sizeText}{p.cropped ? ` (${t('crop applied')})` : ''}</span>
            {sizeStat && <span className="sum-sep" aria-hidden="true">·</span>}
            {sizeStat}
          </div>
          <footer className="dlg-actions">
            <button type="button" className="dlg-btn" onClick={p.onCancel}>{t('Cancel')}</button>
            <button type="submit" className="dlg-btn primary">{t('Save…')}</button>
          </footer>
        </form>
      </div>
    </div>
  );
}
