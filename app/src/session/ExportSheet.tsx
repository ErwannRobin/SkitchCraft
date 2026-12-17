import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { t } from '../i18n';
import { CloseIcon, Svg } from '../ui/icons';
import { useModal } from '../ui/useModal';
import type { ExportFormatId, ExportOptions } from '../lib/types';
import { FORMATS, ORA_MERGE_NOTE, buildExportOptions, dropsAlpha, usesQuality } from './save';
import { formatBytes } from './fileSize';
import type { SendGroup, SendTarget } from './sendTargets';
import { MARK_VIEWBOX } from './socialMarks';
import { shareModePref } from '../lib/cloud';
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
  /** "Send to" tiles (copy, system services, social, cloud). May still be loading: the section fills in when the promise settles; absent/empty: no section. */
  send?: SendTarget[] | Promise<SendTarget[]>;
  /**
   * Simple mode: only the pre-selected (recommended) destination is shown, with its size, plus the share tiles; a
   * "More formats…" button expands the full sheet in place. Default: the full sheet.
   */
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
 * defaults); `send` is the id of a "Send to" tile; `fullSync`, for the Share link tile, whether the editable file is
 * synced too.
 */
export type ExportChoice = ExportOptions & { extra?: string; send?: string; fullSync?: boolean };

const ESTIMATE_DELAY_MS = 200;
const pictureKey = (o: ExportOptions) => `p:${JSON.stringify(o)}`;
const extraKey = (id: string) => `x:${id}`;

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

function Card(p: { label: string; caption: string; size?: number | null; checked: boolean; onSelect(): void }) {
  return (
    <button type="button" role="radio" aria-checked={p.checked} tabIndex={p.checked ? 0 : -1} className="fmt-card" autoFocus={p.checked} onClick={p.onSelect}>
      <span className="fmt-top">
        <span className="fmt-name">{p.label}</span>
        {p.size != null && <span className="fmt-size">≈ {formatBytes(p.size)}</span>}
      </span>
      <span className="fmt-cap">{p.caption}</span>
    </button>
  );
}

const groupCaption = (k: 'system' | 'social' | 'cloud'): string => (k === 'system' ? t('Copy & system') : k === 'social' ? t('Social networks') : t('Cloud'));
const sectionOf = (g: SendGroup): 'system' | 'social' | 'cloud' => (g === 'copy' ? 'system' : g);

/** A chain link (the Share link tile, the top bar button). */
export function LinkGlyph({ size = 18 }: { size?: number }) {
  return <Svg size={size}><path d="M10 14a4 4 0 005.66 0l3-3a4 4 0 00-5.66-5.66l-1 1" /><path d="M14 10a4 4 0 00-5.66 0l-3 3a4 4 0 005.66 5.66l1-1" /></Svg>;
}

function Tile({ target, off, onSend }: { target: SendTarget; off?: string; onSend(): void }) {
  const reason = target.reason ?? off;
  const badge = target.icon
    ? <img className="send-icon" src={target.icon} alt="" draggable={false} />
    : target.id === 'copy'
      ? <span className="send-icon send-mono copy" aria-hidden="true"><Svg size={18}><rect x="9" y="9" width="11" height="11" rx="2" /><path d="M5 15V6a2 2 0 012-2h9" /></Svg></span>
      : target.id === 'link'
        ? <span className="send-icon send-mono copy" aria-hidden="true"><LinkGlyph /></span>
      : target.mark
        ? <span className="send-icon send-mono" style={{ background: target.tint }} aria-hidden="true"><svg width="18" height="18" viewBox={MARK_VIEWBOX} fill="#fff"><path d={target.mark} /></svg></span>
        : <span className="send-icon send-mono" style={{ background: target.tint }} aria-hidden="true">{target.monogram}</span>;
  return (
    <button type="button" className="send-tile" disabled={!!reason} title={reason ?? target.hint ?? target.label} aria-label={reason ? `${target.label} (${reason})` : target.label} onClick={onSend}>
      {badge}
      <span className="send-label">{target.label}</span>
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
  const [compress, setCompress] = useState(p.defaults.compress);
  const [expanded, setExpanded] = useState(false);
  /** Simple mode, not expanded: one recommended destination, no options. */
  const compact = !!p.simple && !expanded;
  useModal(root, p.onCancel);
  const chosenExtra = extras.find((x) => x.id === extra) ?? null;
  const q = usesQuality({ format, lossless });

  // Estimated sizes, one request at a time (each renders a reduced image): the selected card first, the others after,
  // debounced, cached by options key (stale answers are simply cached under their own key), nothing shown on failure.
  const estimate = p.estimate;
  const pictureOptions = useMemo(() => buildExportOptions({ format, quality, lossless, compress }), [format, quality, lossless, compress]);
  const estimateRef = useRef(estimate); estimateRef.current = estimate;
  const jobs = useMemo(() => {
    const list: { key: string; selected: boolean; run(): Promise<number> }[] = [];
    if (estimate && pictures) {
      for (const f of FORMATS) {
        const o = buildExportOptions({ format: f.id, quality, lossless, compress });
        list.push({ key: pictureKey(o), selected: !extra && f.id === format, run: () => estimateRef.current!(o) });
      }
    }
    for (const x of extras) if (x.bytes == null && x.estimate) list.push({ key: extraKey(x.id), selected: extra === x.id, run: () => x.estimate!() });
    list.sort((a, b) => Number(b.selected) - Number(a.selected));
    return compact ? list.filter((j) => j.selected) : list;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [estimate, pictures, extras, quality, lossless, compress, format, extra, compact]);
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

  // "Send to" tiles: may arrive after the sheet opened.
  const [targets, setTargets] = useState<SendTarget[]>(Array.isArray(p.send) ? p.send : []);
  useEffect(() => {
    let live = true;
    if (Array.isArray(p.send)) setTargets(p.send);
    else if (p.send) p.send.then((v) => { if (live) setTargets(Array.isArray(v) ? v : []); }, () => {});
    return () => { live = false; };
  }, [p.send]);
  const currentChoice = (): ExportChoice => (extra
    ? { ...buildExportOptions(p.defaults), extra }
    : buildExportOptions({ format, quality, lossless, compress }));
  const sections = useMemo(() => {
    const by: Record<'system' | 'social' | 'cloud', SendTarget[]> = { system: [], social: [], cloud: [] };
    for (const x of targets) by[sectionOf(x.group)].push(x);
    return (Object.keys(by) as (keyof typeof by)[]).filter((k) => by[k].length > 0).map((k) => ({ key: k, items: by[k] }));
  }, [targets]);
  /** Only a picture can be copied, posted or put in a cloud folder: with a document destination chosen those tiles wait. */
  const offFor = (g: SendGroup): string | undefined => (extra && g !== 'system' ? t('Choose a picture format to use this') : undefined);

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

  // Share link: the picture only, or also its editable document (full sync); starts from the default of Settings.
  const linkTile = targets.find((x) => x.id === 'link');
  const [fullSync, setFullSync] = useState(() => shareModePref() === 'full');
  const shareBlock = sections.length > 0 && (
    <div className={`export-send${compact ? ' share' : ''}`}>
      <span className="dlg-label">{compact ? t('Share') : t('Send to')}</span>
      {sections.map((sec) => (
        <div key={sec.key} className="send-group" role="group" aria-label={sections.length > 1 ? groupCaption(sec.key) : t('Send to')}>
          {sections.length > 1 && <span className="send-cap">{groupCaption(sec.key)}</span>}
          <div className="send-grid">
            {sec.items.map((x) => <Tile key={x.id} target={x} off={offFor(x.group)} onSend={() => p.onSubmit({ ...currentChoice(), send: x.id, ...(x.id === 'link' ? { fullSync } : {}) })} />)}
          </div>
        </div>
      ))}
      {linkTile && (
        <label className="send-option" title={t('Only you can download the editable file; redactions are burned into it first')}>
          <input type="checkbox" checked={fullSync} disabled={!!linkTile.reason} onChange={(e) => setFullSync(e.target.checked)} />
          {t('Share link: also sync the editable file (full sync)')}
        </label>
      )}
    </div>
  );

  const recName = chosenExtra ? extraName(chosenExtra) : formatName(format, FORMATS.find((f) => f.id === format)?.label ?? format);
  const recCaption = chosenExtra ? extraCaption(chosenExtra) : formatCaption(format);

  const sizeText = `${p.width} × ${p.height} px`;
  const both = pictures && extras.length > 0;
  const selKey = chosenExtra ? extraKey(chosenExtra.id) : pictureKey(pictureOptions);
  const selBytes = chosenExtra ? chosenExtra.bytes ?? sizeOf(selKey) : estimate ? sizeOf(selKey) : null;
  const selPending = !chosenExtra && !!estimate && !sizes.current.has(selKey);
  const sizeStat = !compact && (selBytes != null || selPending)
    ? <span className={`sum-size${selPending ? ' pending' : ''}`} aria-live="polite">{selBytes != null ? `≈ ${formatBytes(selBytes)}` : t('Estimating…')}</span>
    : null;

  return (
    <div className="overlay" onPointerDown={(e) => { if (e.target === e.currentTarget) p.onCancel(); }}>
      <div ref={root} className="sheet dlg dlg-export" role="dialog" aria-modal="true" aria-labelledby="export-title">
        <header className="sheet-head">
          <h2 id="export-title">{t('Save As / Export')}</h2>
          <button type="button" className="icon-btn small" onClick={p.onCancel} aria-label={t('Close')}><CloseIcon /></button>
        </header>
        <form className="dlg-body" onSubmit={(e) => { e.preventDefault(); p.onSubmit(currentChoice()); }}>
          {compact ? (<>
          <div className="dlg-field">
            <span className="dlg-label">{t('Format')}</span>
            <div className="rec-card">
              <span className="fmt-top">
                <span className="fmt-name">{recName}</span>
                {selBytes != null ? <span className="fmt-size">≈ {formatBytes(selBytes)}</span> : selPending ? <span className="fmt-size pending">{t('Estimating…')}</span> : null}
              </span>
              <span className="fmt-cap">{recCaption}</span>
            </div>
            <button type="button" className="link-btn" onClick={() => setExpanded(true)}>{t('More formats…')}</button>
          </div>
          {!chosenExtra && p.hasAlpha && dropsAlpha(format) && <Note tone="warn">{t('{format} has no transparency: transparent areas become white.', { format: format.toUpperCase() })}</Note>}
          {!chosenExtra && p.pictureNote && <Note tone="warn">{p.pictureNote}</Note>}
          </>) : (<>
          <div className="export-formats" role="radiogroup" aria-label={t('Format')} onKeyDown={onKeys}>
            {pictures && (
              <div className="dlg-field">
                <span className="dlg-label">{both ? t('Picture') : t('Format')}</span>
                <div className="fmt-grid">
                  {FORMATS.map((f) => (
                    <Card key={f.id} label={formatName(f.id, f.label)} caption={formatCaption(f.id)} size={pictureSize(f.id)} checked={!extra && format === f.id} onSelect={() => { setExtra(null); setFormat(f.id); }} />
                  ))}
                </div>
              </div>
            )}
            {extras.length > 0 && (
              <div className="dlg-field">
                <span className="dlg-label">{both ? t('Document') : t('Format')}</span>
                <div className="fmt-grid">
                  {extras.map((x) => (
                    <Card key={x.id} label={extraName(x)} caption={extraCaption(x)} size={x.bytes ?? sizeOf(extraKey(x.id))} checked={extra === x.id} onSelect={() => setExtra(x.id)} />
                  ))}
                </div>
              </div>
            )}
          </div>
          {chosenExtra ? (chosenExtra.note && <Note>{chosenExtra.note}</Note>) : (<>
          {format === 'webp' && (
            <label className="dlg-check"><input type="checkbox" checked={lossless} onChange={(e) => setLossless(e.target.checked)} /> {t('Lossless WebP')}</label>
          )}
          {format === 'png' && (<>
            <label className="dlg-check"><input type="checkbox" checked={compress} onChange={(e) => setCompress(e.target.checked)} /> {t('Compress (much smaller file)')}</label>
            {compress && <Note>{t('Keeps at most 256 colours, like TinyPNG: ideal for screenshots, photos may lose fine shades.')}</Note>}
          </>)}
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
          </>)}
          {shareBlock}
          <footer className="dlg-actions">
            {/* in the footer: always visible, never under it when the body scrolls */}
            <div className="export-summary">
              <span className="sum-dims">{sizeText}{p.cropped ? ` (${t('crop applied')})` : ''}</span>
              {sizeStat && <span className="sum-sep" aria-hidden="true">·</span>}
              {sizeStat}
            </div>
            <button type="button" className="dlg-btn" onClick={p.onCancel}>{t('Cancel')}</button>
            <button type="submit" className="dlg-btn primary" autoFocus={compact}>{t('Save…')}</button>
          </footer>
        </form>
      </div>
    </div>
  );
}
