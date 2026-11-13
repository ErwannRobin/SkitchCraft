import { useRef, type RefObject } from 'react';
import { t } from '../i18n';
import type { DragFile } from '../lib/backend';
import { ChevronIcon, FilmIcon, HudIcon, KeysIcon } from './icons';
import type { ExportFormatId } from '../lib/types';
import { PopList, usePopover } from './Popover';
import { PageField } from './PageField';

const FORMAT_LABEL: Record<ExportFormatId, string> = { png: 'PNG', jpeg: 'JPG', webp: 'WEBP', tiff: 'TIFF', bmp: 'BMP', ora: 'ORA' };

export type ZoomChoice = 'fit' | 50 | 100 | 200 | 400;
const ZOOMS: { id: ZoomChoice; label: string }[] = [{ id: 'fit', label: 'Fit' }, { id: 50, label: '50%' }, { id: 100, label: '100%' }, { id: 200, label: '200%' }, { id: 400, label: '400%' }];

interface Props {
  hasDoc: boolean; pct: number; fileName: string | null; dims: string | null;
  /** Default export format (from the preferences), shown on the tab. */
  format: ExportFormatId;
  /** Overrides the format shown on the tab (a media file keeps its own format). */
  formatLabel?: string;
  onZoom(z: ZoomChoice): void; onExport(): void;
  crop?: { width: number; height: number } | null; onClearCrop?(): void;
  edited: boolean; onShortcuts(): void;
  hasFolder: boolean; filmstrip: boolean; onFilmstrip(): void; hud: boolean; onHud(): void;
  /** A PDF page is shown: its number (1-based), the page count, and where typing a number goes. */
  page?: { n: number; count: number; onGo(n: number): void; inputRef?: RefObject<HTMLInputElement | null> };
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
    <button type="button" className="drag-tab" disabled={!p.hasDoc} aria-label={`Drag the image out as ${(p.formatLabel ?? FORMAT_LABEL[p.format])}, or click to export`}
      title={p.onDragPrepare ? t('Drag into another app ({format}), or click to export', { format: (p.formatLabel ?? FORMAT_LABEL[p.format]) }) : `${t('Export…')} (⇧⌘S)`}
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
      <svg className="tab-art" viewBox="0 0 220 56" preserveAspectRatio="xMidYMax meet" aria-hidden="true">
        <defs>
          <linearGradient id="tab-fill" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="var(--tab-top)" /><stop offset="1" stopColor="var(--tab-bottom)" /></linearGradient>
          <linearGradient id="tab-page" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#ffffff" /><stop offset="1" stopColor="#ededf0" /></linearGradient>
        </defs>
        {/* body: wide at the bar, smooth flared shoulders, rounded bottom */}
        <path d="M0 0H220C203 0 196 5 191.5 15.5L185 37C181.5 49 173.5 55 161 55H59C46.5 55 38.5 49 35 37L28.5 15.5C24 5 17 0 0 0Z" fill="url(#tab-fill)" />
        {/* soft shade along the bottom edge, light along the top: no outline */}
        <path d="M35.6 39C39.5 50 47 54.6 59 54.6H161C173 54.6 180.5 50 184.4 39" fill="none" stroke="var(--tab-shade)" strokeWidth="1.2" />
        <path d="M30 14C33 20 34 24 35.5 30M190 14C187 20 186 24 184.5 30" fill="none" stroke="rgba(255,255,255,.55)" strokeWidth="1" />
        {/* grip lines, embossed */}
        <g strokeLinecap="round" strokeWidth="2">
          <path d="M50 22.5H91M61 31.5H91M129 22.5H170M129 31.5H159" stroke="#ffffff" transform="translate(0 1)" />
          <path d="M50 22.5H91M61 31.5H91M129 22.5H170M129 31.5H159" stroke="var(--tab-line)" />
        </g>
        {/* the file: a page with a folded corner and the format on a coloured band */}
        <path d="M98.5 7.5H115.5L123.5 15.5V45.5H98.5Z" fill="url(#tab-page)" stroke="#bdbdc2" strokeWidth="1" />
        <path d="M115.5 7.5V15.5H123.5" fill="#e2e2e6" stroke="#bdbdc2" strokeWidth="1" strokeLinejoin="round" />
        <rect x="95" y="21.5" width="32" height="12" rx="1.5" fill="#e8336f" />
        <text x="111" y="30.8" textAnchor="middle" fontSize="9.5" fontWeight="800" fill="#fff" fontFamily="Menlo, Consolas, monospace" letterSpacing=".3">{(p.formatLabel ?? FORMAT_LABEL[p.format])}</text>
      </svg>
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
        {p.page && <PageField page={p.page.n} count={p.page.count} onGo={p.page.onGo} inputRef={p.page.inputRef} />}
        <span className="sb-dims">{p.dims ?? ''}</span>
        <button type="button" className="sb-icon" aria-pressed={p.filmstrip} disabled={!p.hasFolder} onClick={p.onFilmstrip} aria-label={t('Toggle filmstrip')} title={t('Filmstrip')}><FilmIcon /></button>
        <button type="button" className="sb-icon" aria-pressed={p.hud} onClick={p.onHud} aria-label={t('Toggle performance HUD')} title={t('Performance HUD (⇧⌘H)')}><HudIcon /></button>
        <button type="button" className="sb-icon" onClick={p.onShortcuts} aria-label={t('Keyboard shortcuts')} title={t('Keyboard shortcuts (⌘/)')}><KeysIcon /></button>
      </div>
    </footer>
  );
}
