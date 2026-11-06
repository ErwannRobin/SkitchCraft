import { useRef } from 'react';
import { t } from '../i18n';
import type { DragFile } from '../lib/backend';
import { ChevronIcon, FilmIcon, HudIcon, KeysIcon } from './icons';
import type { ExportFormatId } from '../lib/types';
import { PopList, usePopover } from './Popover';

const FORMAT_LABEL: Record<ExportFormatId, string> = { png: 'PNG', jpeg: 'JPG', webp: 'WEBP', tiff: 'TIFF', bmp: 'BMP', ora: 'ORA' };

export type ZoomChoice = 'fit' | 50 | 100 | 200 | 400;
const ZOOMS: { id: ZoomChoice; label: string }[] = [{ id: 'fit', label: 'Fit' }, { id: 50, label: '50%' }, { id: 100, label: '100%' }, { id: 200, label: '200%' }, { id: 400, label: '400%' }];

interface Props {
  hasDoc: boolean; pct: number; fileName: string | null; dims: string | null;
  /** Default export format (from the preferences), shown on the tab. */
  format: ExportFormatId;
  onZoom(z: ZoomChoice): void; onExport(): void;
  crop?: { width: number; height: number } | null; onClearCrop?(): void;
  edited: boolean; onShortcuts(): void;
  hasFolder: boolean; filmstrip: boolean; onFilmstrip(): void; hud: boolean; onHud(): void;
  /** Desktop: renders the flattened image to a temporary file when the tab is pressed (null = can't). */
  onDragPrepare?(): Promise<DragFile | null> | null;
  /** Starts the native drag of that file once the pointer moves. */
  onDragStart?(pending: Promise<DragFile | null>): void;
}

const DRAG_SLOP = 4;

/** The tab under the status bar: press and drag to carry the annotated image into another app, click to export. */
function DragTab({ p }: { p: Props }) {
  const st = useRef<{ x: number; y: number; pending: Promise<DragFile | null> | null; started: boolean } | null>(null);
  const suppressClick = useRef(false);
  return (
    <button type="button" className="drag-tab" disabled={!p.hasDoc} aria-label={`Drag the image out as ${FORMAT_LABEL[p.format]}, or click to export`}
      title={p.onDragPrepare ? t('Drag into another app ({format}), or click to export', { format: FORMAT_LABEL[p.format] }) : `${t('Export…')} (⇧⌘S)`}
      onPointerDown={(e) => {
        if (e.button !== 0 || !p.onDragPrepare) return;
        st.current = { x: e.clientX, y: e.clientY, pending: null, started: false };
      }}
      onPointerMove={(e) => {
        const s = st.current;
        if (!s || s.started || Math.hypot(e.clientX - s.x, e.clientY - s.y) < DRAG_SLOP) return;
        s.started = true; suppressClick.current = true;
        // rendered only once a drag really starts: a plain click exports without this extra work
        s.pending = p.onDragPrepare?.() ?? null;
        if (s.pending) p.onDragStart?.(s.pending);
      }}
      onPointerUp={() => { st.current = null; }}
      onPointerCancel={() => { st.current = null; }}
      onClick={() => { if (suppressClick.current) { suppressClick.current = false; return; } p.onExport(); }}>
      <svg className="tab-shape" viewBox="0 0 200 54" preserveAspectRatio="none" aria-hidden="true">
        <defs>
          <linearGradient id="tab-fill" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="var(--tab-top)" /><stop offset="1" stopColor="var(--tab-bottom)" /></linearGradient>
        </defs>
        <path d="M0 0.5H200C186 0.5 181 4 177.5 12L167 41C164 49 159 53.5 150 53.5H50C41 53.5 36 49 33 41L22.5 12C19 4 14 0.5 0 0.5Z" fill="url(#tab-fill)" stroke="var(--tab-edge)" />
      </svg>
      <span className="tab-grip" aria-hidden="true" />
      <span className="tab-doc" aria-hidden="true"><span>{FORMAT_LABEL[p.format]}</span></span>
      <span className="tab-grip" aria-hidden="true" />
    </button>
  );
}

export function StatusBar(p: Props) {
  const zoom = usePopover();
  return (
    <footer className="statusbar">
      <div className="sb-left">
        <div className="sb-wrap" ref={zoom.root}>
          <button type="button" data-trigger className="sb-btn" disabled={!p.hasDoc} aria-label={t('Zoom')} aria-haspopup="menu" aria-expanded={zoom.open} onClick={() => zoom.setOpen(!zoom.open)}>
            {p.hasDoc ? `${p.pct}%` : '—'} <ChevronIcon />
          </button>
          {zoom.open && (
            <PopList label={t('Zoom')} up>
              {ZOOMS.map((z) => <button key={String(z.id)} type="button" data-item role="menuitem" className="pop-item" onClick={() => { zoom.close(); p.onZoom(z.id); }}>{t(z.label)}</button>)}
            </PopList>
          )}
        </div>
        <span className="sb-name" title={p.fileName ?? ''}>{p.fileName ?? ''}</span>
        {p.edited && <span className="edited-dot" title={t('Image edited (undoable)')} role="img" aria-label={t('Image edited')} />}
        <button type="button" className="sb-btn" disabled={!p.hasDoc} onClick={p.onExport} title={t('Save As / Export… (⇧⌘S)')}>{t('Export…')}</button>
      </div>

      <DragTab p={p} />

      <div className="sb-right">
        {p.crop && (
          <span className="sb-crop" title={t('Exports are cropped to this area')}>
            Crop {Math.round(p.crop.width)}×{Math.round(p.crop.height)}
            <button type="button" className="sb-crop-x" onClick={p.onClearCrop} aria-label={t('Clear crop')} title={t('Clear crop')}>✕</button>
          </span>
        )}
        <span className="sb-dims">{p.dims ?? ''}</span>
        <button type="button" className="sb-icon" aria-pressed={p.filmstrip} disabled={!p.hasFolder} onClick={p.onFilmstrip} aria-label={t('Toggle filmstrip')} title={t('Filmstrip')}><FilmIcon /></button>
        <button type="button" className="sb-icon" aria-pressed={p.hud} onClick={p.onHud} aria-label={t('Toggle performance HUD')} title={t('Performance HUD (⇧⌘H)')}><HudIcon /></button>
        <button type="button" className="sb-icon" onClick={p.onShortcuts} aria-label={t('Keyboard shortcuts')} title={t('Keyboard shortcuts (⌘/)')}><KeysIcon /></button>
      </div>
    </footer>
  );
}
