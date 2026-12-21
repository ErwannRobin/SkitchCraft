// What Save As and Export have in common: the choice of a destination, its size, and the picture options.
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { t } from '../i18n';
import { Svg } from '../ui/icons';
import type { ExportFormatId, ExportOptions } from '../lib/types';
import { FORMATS, buildExportOptions, dropsAlpha, usesQuality } from './save';
import { formatBytes } from './fileSize';
import type { SendTarget } from './sendTargets';

export interface ExportSheetProps {
  /** `save`: Save As (a format, then the file). `export`: share tiles first, the format is a menu in the title bar. */
  mode: 'save' | 'export';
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
  /** Share tiles (copy, system services, social, cloud). May still be loading: the section fills in when the promise settles; absent/empty: no section. */
  send?: SendTarget[] | Promise<SendTarget[]>;
  /** Simple mode: the recommended destination is pre-selected and the picture options are hidden. Default: everything. */
  simple?: boolean;
  onSubmit(o: ExportChoice): void;
  onCancel(): void;
}

export interface ExportExtra {
  id: string; label: string; note?: string;
  /** One muted line under the label (default by id). */
  caption?: string;
  /** Known size of what this destination writes. */
  bytes?: number;
  /** Estimates the size of what this destination writes (when `bytes` is unknown; rejects: nothing is shown). */
  estimate?: () => Promise<number>;
}
/**
 * The chosen picture options; `extra` is set when an extra destination was chosen instead (options are then the
 * defaults); `send` is the id of a share tile; `fullSync`, for the Share link tile, whether the editable file is
 * synced too.
 */
export type ExportChoice = ExportOptions & { extra?: string; send?: string; fullSync?: boolean };

const ESTIMATE_DELAY_MS = 200;
const pictureKey = (o: ExportOptions) => `p:${JSON.stringify(o)}`;
const extraKey = (id: string) => `x:${id}`;

/** Short card captions (English keys, translated). */
export function formatCaption(id: ExportFormatId): string {
  switch (id) {
    case 'png': return t('Lossless · transparency');
    case 'jpeg': return t('Small · photos');
    case 'webp': return t('Small · modern');
    case 'tiff': return t('Lossless · archival');
    case 'bmp': return t('Uncompressed');
    case 'ora': return t('Layers');
  }
}
export const formatName = (id: ExportFormatId, label: string) => (id === 'ora' ? 'OpenRaster' : label);
export function extraCaption(x: ExportExtra): string {
  if (x.caption) return x.caption;
  if (x.id === 'pdf') return t('Portable document');
  if (x.id === 'skitchcraft') return t('Editable annotations');
  if (x.id === 'animation') return t('Keeps the animation');
  return '';
}
export const extraName = (x: ExportExtra) => (x.id === 'skitchcraft' ? t('SkitchCraft') : x.label);

export function Note({ tone = 'info', children }: { tone?: 'info' | 'warn'; children: ReactNode }) {
  return (
    <p className={`dlg-note ${tone}`}>
      <Svg size={14}>{tone === 'warn'
        ? <path d="M12 4l9 16H3L12 4zM12 10v4M12 17v.5" />
        : <path d="M12 3a9 9 0 100 18 9 9 0 000-18zM12 11v5M12 8v.5" />}</Svg>
      <span>{children}</span>
    </p>
  );
}

/**
 * The destination being chosen and the estimated sizes. Sizes are computed for the selected destination, the picture
 * formats in `listed` and, with `listExtras`, every other destination.
 */
export function useExportChoice(p: ExportSheetProps, listed: readonly ExportFormatId[], listExtras: boolean) {
  const extras = p.extras ?? [];
  const pictures = p.pictures !== false;
  const [extra, setExtra] = useState<string | null>(p.initial && extras.some((x) => x.id === p.initial) ? p.initial : null);
  const [format, setFormat] = useState<ExportFormatId>(p.defaults.format);
  const [quality, setQuality] = useState(p.defaults.quality);
  const [lossless, setLossless] = useState(p.defaults.lossless);
  const [compress, setCompress] = useState(p.defaults.compress);
  const chosenExtra = extras.find((x) => x.id === extra) ?? null;

  // Estimated sizes, one request at a time (each renders a reduced image): the selected card first, the others after,
  // debounced, cached by options key (stale answers are simply cached under their own key), nothing shown on failure.
  const estimate = p.estimate;
  const pictureOptions = useMemo(() => buildExportOptions({ format, quality, lossless, compress }), [format, quality, lossless, compress]);
  const estimateRef = useRef(estimate); estimateRef.current = estimate;
  const listedKey = listed.join();
  const jobs = useMemo(() => {
    const list: { key: string; selected: boolean; run(): Promise<number> }[] = [];
    if (estimate && pictures) {
      for (const f of FORMATS) {
        if ((extra || f.id !== format) && !listed.includes(f.id)) continue;
        const o = buildExportOptions({ format: f.id, quality, lossless, compress });
        list.push({ key: pictureKey(o), selected: !extra && f.id === format, run: () => estimateRef.current!(o) });
      }
    }
    for (const x of extras) if (x.bytes == null && x.estimate && (listExtras || extra === x.id)) list.push({ key: extraKey(x.id), selected: extra === x.id, run: () => x.estimate!() });
    list.sort((a, b) => Number(b.selected) - Number(a.selected));
    return list;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [estimate, pictures, extras, quality, lossless, compress, format, extra, listedKey, listExtras]);
  const sizes = useRef(new Map<string, number | null>());
  const chain = useRef<Promise<void>>(Promise.resolve());
  const [, bump] = useState(0);
  const jobKeys = jobs.map((j) => j.key).join('|');
  useEffect(() => {
    let live = true;
    const timer = setTimeout(() => {
      chain.current = chain.current.then(async () => {
        for (const j of jobs) {
          if (!live) return;
          if (sizes.current.has(j.key)) continue;
          try { const n = await j.run(); sizes.current.set(j.key, Number.isFinite(n) && n >= 0 ? n : null); } catch { sizes.current.set(j.key, null); }
          if (live) bump((v) => v + 1);
        }
      });
    }, ESTIMATE_DELAY_MS);
    return () => { live = false; clearTimeout(timer); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [jobKeys]);
  const sizeOf = (key: string): number | null => sizes.current.get(key) ?? null;
  const pictureSize = (f: ExportFormatId) => (estimate ? sizeOf(pictureKey(buildExportOptions({ format: f, quality, lossless, compress }))) : null);

  const selKey = chosenExtra ? extraKey(chosenExtra.id) : pictureKey(pictureOptions);
  return {
    extras, pictures, extra, chosenExtra, format, quality, lossless, compress, setQuality, setLossless, setCompress,
    selectPicture: (f: ExportFormatId) => { setExtra(null); setFormat(f); },
    selectExtra: (id: string) => setExtra(id),
    pictureSize,
    extraSize: (x: ExportExtra) => x.bytes ?? sizeOf(extraKey(x.id)),
    /** Size of the selected destination: known, still being estimated, or neither (nothing to show). */
    size: chosenExtra ? chosenExtra.bytes ?? sizeOf(selKey) : estimate ? sizeOf(selKey) : null,
    sizePending: !chosenExtra && !!estimate && !sizes.current.has(selKey),
    choice: (): ExportChoice => (extra ? { ...buildExportOptions(p.defaults), extra } : pictureOptions),
  };
}
export type ExportChoiceState = ReturnType<typeof useExportChoice>;

/** The options of the chosen picture format (nothing for the formats without any). */
export function PictureOptions({ c, notes }: { c: ExportChoiceState; notes?: boolean }) {
  if (c.extra) return null;
  const { format, quality, lossless, compress } = c;
  const compressNote = t('Keeps at most 256 colours, like TinyPNG: ideal for screenshots, photos may lose fine shades.');
  return (<>
    {format === 'webp' && (
      <label className="dlg-check"><input type="checkbox" checked={lossless} onChange={(e) => c.setLossless(e.target.checked)} /> {t('Lossless WebP')}</label>
    )}
    {format === 'png' && (<>
      <label className="dlg-check" title={notes ? undefined : compressNote}><input type="checkbox" checked={compress} onChange={(e) => c.setCompress(e.target.checked)} /> {t('Compress (much smaller file)')}</label>
      {notes && compress && <Note>{compressNote}</Note>}
    </>)}
    {usesQuality({ format, lossless }) && (
      <div className="dlg-field">
        <label className="dlg-label" htmlFor="export-quality">{t('Quality')}</label>
        <div className="dlg-range">
          <input id="export-quality" type="range" min={1} max={100} value={quality} onChange={(e) => c.setQuality(Number(e.target.value))} aria-valuetext={`${quality} percent`} />
          <output htmlFor="export-quality">{quality}</output>
        </div>
      </div>
    )}
  </>);
}

/** What the chosen destination loses: transparency, the other pages of a PDF. Shown in every mode. */
export function LossNotes({ p, c }: { p: ExportSheetProps; c: ExportChoiceState }) {
  if (c.extra) return null;
  return (<>
    {p.hasAlpha && dropsAlpha(c.format) && <Note tone="warn">{t('{format} has no transparency: transparent areas become white.', { format: c.format.toUpperCase() })}</Note>}
    {p.pictureNote && <Note tone="warn">{p.pictureNote}</Note>}
  </>);
}

/** Size line, Cancel and Save…: in the footer, so always visible when the body scrolls. */
export function SheetActions({ p, c, focusSave }: { p: ExportSheetProps; c: ExportChoiceState; focusSave?: boolean }) {
  return (
    <footer className="dlg-actions">
      <div className="export-summary">
        <span className="sum-dims">{`${p.width} × ${p.height} px`}{p.cropped ? ` (${t('crop applied')})` : ''}</span>
        {(c.size != null || c.sizePending) && (<>
          <span className="sum-sep" aria-hidden="true">·</span>
          <span className={`sum-size${c.sizePending ? ' pending' : ''}`} aria-live="polite">{c.size != null ? `≈ ${formatBytes(c.size)}` : t('Estimating…')}</span>
        </>)}
      </div>
      <button type="button" className="dlg-btn" onClick={p.onCancel}>{t('Cancel')}</button>
      <button type="submit" className="dlg-btn primary" autoFocus={focusSave}>{t('Save…')}</button>
    </footer>
  );
}
