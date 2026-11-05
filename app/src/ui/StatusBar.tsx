import { ChevronIcon, DocIcon, FilmIcon, HudIcon, KeysIcon } from './icons';
import { PopList, usePopover } from './Popover';

export type ExportFormat = 'png' | 'jpg';
const KEY = 'skitch.exportFormat';
export function loadFormat(): ExportFormat {
  try { return localStorage.getItem(KEY) === 'jpg' ? 'jpg' : 'png'; } catch { return 'png'; }
}
export function saveFormat(f: ExportFormat) { try { localStorage.setItem(KEY, f); } catch { /* storage unavailable */ } }

export type ZoomChoice = 'fit' | 50 | 100 | 200 | 400;
const ZOOMS: { id: ZoomChoice; label: string }[] = [{ id: 'fit', label: 'Fit' }, { id: 50, label: '50%' }, { id: 100, label: '100%' }, { id: 200, label: '200%' }, { id: 400, label: '400%' }];

interface Props {
  hasDoc: boolean; pct: number; fileName: string | null; dims: string | null;
  format: ExportFormat; onFormat(f: ExportFormat): void;
  onZoom(z: ZoomChoice): void; onExport(): void;
  crop?: { width: number; height: number } | null; onClearCrop?(): void;
  edited: boolean; onShortcuts(): void;
  hasFolder: boolean; filmstrip: boolean; onFilmstrip(): void; hud: boolean; onHud(): void;
}

export function StatusBar(p: Props) {
  const zoom = usePopover();
  const fmt = usePopover();
  return (
    <footer className="statusbar">
      <div className="sb-left">
        <div className="sb-wrap" ref={zoom.root}>
          <button type="button" data-trigger className="sb-btn" disabled={!p.hasDoc} aria-label="Zoom" aria-haspopup="menu" aria-expanded={zoom.open} onClick={() => zoom.setOpen(!zoom.open)}>
            {p.hasDoc ? `${p.pct}%` : '—'} <ChevronIcon />
          </button>
          {zoom.open && (
            <PopList label="Zoom" up>
              {ZOOMS.map((z) => <button key={String(z.id)} type="button" data-item role="menuitem" className="pop-item" onClick={() => { zoom.close(); p.onZoom(z.id); }}>{z.label}</button>)}
            </PopList>
          )}
        </div>
        <span className="sb-name" title={p.fileName ?? ''}>{p.fileName ?? ''}</span>
        {p.edited && <span className="edited-dot" title="Image edited (undoable)" role="img" aria-label="Image edited" />}
        <div className="sb-wrap" ref={fmt.root}>
          <button type="button" data-trigger className="sb-btn" aria-label="Export format" aria-haspopup="menu" aria-expanded={fmt.open} onClick={() => fmt.setOpen(!fmt.open)}>
            .{p.format} <ChevronIcon />
          </button>
          {fmt.open && (
            <PopList label="Export format" up>
              {(['png', 'jpg'] as const).map((f) => <button key={f} type="button" data-item role="menuitemradio" aria-checked={p.format === f} className="pop-item" onClick={() => { fmt.close(); p.onFormat(f); }}>.{f}</button>)}
            </PopList>
          )}
        </div>
      </div>

      <button type="button" className="drag-tab" onClick={p.onExport} disabled={!p.hasDoc} aria-label={`Export as ${p.format}`} title="Export (⌘S). Dragging out to other apps comes later.">
        <DocIcon /><span>{p.format.toUpperCase()}</span>
      </button>

      <div className="sb-right">
        {p.crop && (
          <span className="sb-crop" title="Exports are cropped to this area">
            Crop {Math.round(p.crop.width)}×{Math.round(p.crop.height)}
            <button type="button" className="sb-crop-x" onClick={p.onClearCrop} aria-label="Clear crop" title="Clear crop">✕</button>
          </span>
        )}
        <span className="sb-dims">{p.dims ?? ''}</span>
        <button type="button" className="sb-icon" aria-pressed={p.filmstrip} disabled={!p.hasFolder} onClick={p.onFilmstrip} aria-label="Toggle filmstrip" title="Filmstrip"><FilmIcon /></button>
        <button type="button" className="sb-icon" aria-pressed={p.hud} onClick={p.onHud} aria-label="Toggle performance HUD" title="Performance HUD (⇧⌘H)"><HudIcon /></button>
        <button type="button" className="sb-icon" onClick={p.onShortcuts} aria-label="Keyboard shortcuts" title="Keyboard shortcuts (⌘/)"><KeysIcon /></button>
      </div>
    </footer>
  );
}
