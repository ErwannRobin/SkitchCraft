import type { CaptureMode, CaptureShortcuts } from '../lib/types';
import { useEffect, useRef, useState, type ReactElement } from 'react';
import type { ImageCommand } from '../edit/useImageEdits';
import { displayShortcut } from '../lib/shortcuts';
import { acceleratorToCommandShortcut } from '../platform/accelerator';
import type { ImageCmdItem } from './commands';
import { ChevronIcon, CopyIcon, DocIcon, ExportIcon, ImageCommandIcon, MoreIcon, OpenIcon, StickerIcon, TrashIcon } from './icons';
import { CaptureIcon, NewWindowIcon, PasteIcon, ScreenCaptureIcon, SettingsIcon, WindowCaptureIcon } from './platformIcons';
import { PopList, usePopover } from './Popover';
import { InfoIcon } from '../inspector/icons';

interface Props {
  docName: string | null; docPath: string | null;
  mock: boolean; busy: boolean; canClear: boolean;
  /** Reserve room for the macOS traffic lights (overlay title bar, not fullscreen). */
  trafficInset: boolean; mac: boolean;
  imageCommands: ImageCmdItem[]; onImageCommand(id: ImageCommand): void;
  stickersOpen: boolean; onToggleStickers(): void;
  /** Info (inspector) tab of the right panel is showing. */
  inspectorOpen?: boolean; onToggleInspector?(): void;
  onOpenImage(): void; onOpenFolder(): void; onCopy(): void; onExport(): void; onClear(): void; onClose(): void;
  // P0 completion (docs/p0-completion.md "Workspace chrome"); optional until wired
  /** Capture modes available here ([] or absent = no capture button). */
  captureModes?: CaptureMode[]; onCapture?(mode: CaptureMode): void;
  /** Configured global shortcuts, shown in the Capture menu. */
  captureShortcuts?: CaptureShortcuts;
  /** A capture is running (the button is disabled). */
  capturing?: boolean;
  onSave?(): void; onPaste?(): void; onSettings?(): void; onNewWindow?(): void;
  /** The current document has unsaved changes (title dot). */
  dirty?: boolean;
  /** The grid or a comparison covers the document: copy, export, clear and save are disabled. */
  covered?: boolean;
}

type Density = 'labels' | 'icons' | 'compact' | 'minimal';
/** Header width (px) thresholds; below the last one only "More ▾" remains. */
function densityFor(width: number): Density {
  return width >= 1440 ? 'labels' : width >= 1040 ? 'icons' : width >= 860 ? 'compact' : 'minimal';
}
const PRIMARY: ImageCommand[] = ['removeBackground', 'upscale2', 'replace', 'crop', 'extend', 'straighten', 'redEye'];
const COMPACT_PRIMARY: ImageCommand[] = ['removeBackground', 'upscale2', 'replace', 'crop'];
const SHORT: Partial<Record<ImageCommand, string>> = { removeBackground: 'Remove BG', upscale2: 'Upscale', replace: 'Replace', redEye: 'Fix eyes' };

function CommandButton({ item, label, onRun }: { item: ImageCmdItem; label: boolean; onRun(): void }) {
  const text = SHORT[item.id] ?? item.label.replace('…', '');
  const tip = item.reason ?? `${item.label}${item.shortcut ? ` (${displayShortcut(item.shortcut, true)})` : ''}`;
  return (
    <button type="button" className="cmd-btn" disabled={!!item.reason} title={tip} aria-label={item.label} onClick={onRun}>
      <ImageCommandIcon id={item.id} />{label && <span>{text}</span>}
    </button>
  );
}

function UpscaleButton({ items, label, onRun }: { items: ImageCmdItem[]; label: boolean; onRun(id: ImageCommand): void }) {
  const pop = usePopover();
  const all = items.every((i) => i.reason);
  const tip = all ? items[0].reason! : 'Upscale';
  return (
    <div className="top-wrap" ref={pop.root}>
      <button type="button" data-trigger className="cmd-btn" disabled={all} title={tip} aria-label="Upscale" aria-haspopup="menu" aria-expanded={pop.open} onClick={() => pop.setOpen(!pop.open)}>
        <ImageCommandIcon id="upscale2" />{label && <span>Upscale</span>}<ChevronIcon />
      </button>
      {pop.open && (
        <PopList label="Upscale" align="start">
          {items.map((i) => (
            <button key={i.id} type="button" data-item role="menuitem" className="pop-item" disabled={!!i.reason} title={i.reason ?? undefined} onClick={() => { pop.close(); onRun(i.id); }}>{i.label}</button>
          ))}
        </PopList>
      )}
    </div>
  );
}

function MoreMenu({ items, mac, onRun }: { items: ImageCmdItem[]; mac: boolean; onRun(id: ImageCommand): void }) {
  const pop = usePopover();
  if (!items.length) return null;
  return (
    <div className="top-wrap" ref={pop.root}>
      <button type="button" data-trigger className="cmd-btn" title="More image commands" aria-label="More image commands" aria-haspopup="menu" aria-expanded={pop.open} onClick={() => pop.setOpen(!pop.open)}>
        <MoreIcon /><ChevronIcon />
      </button>
      {pop.open && (
        <PopList label="More image commands" align="end">
          {items.map((i) => (
            <button key={i.id} type="button" data-item role="menuitem" className="pop-item" disabled={!!i.reason} title={i.reason ?? undefined} onClick={() => { pop.close(); onRun(i.id); }}>
              <ImageCommandIcon id={i.id} />{i.label}{i.shortcut && <kbd>{displayShortcut(i.shortcut, mac)}</kbd>}
            </button>
          ))}
        </PopList>
      )}
    </div>
  );
}

const CAPTURE_ITEMS: { mode: CaptureMode; label: string; icon: () => ReactElement }[] = [
  { mode: 'region', label: 'Region…', icon: CaptureIcon }, { mode: 'window', label: 'Window…', icon: WindowCaptureIcon }, { mode: 'screen', label: 'Screen', icon: ScreenCaptureIcon },
];

function CaptureSplit({ modes, shortcuts, mac, compact, busy, onCapture }: { modes: CaptureMode[]; shortcuts?: CaptureShortcuts; mac: boolean; compact: boolean; busy: boolean; onCapture(m: CaptureMode): void }) {
  const pop = usePopover();
  const primary: CaptureMode = modes.includes('region') ? 'region' : modes[0];
  const hint = (m: CaptureMode) => { const s = acceleratorToCommandShortcut(shortcuts?.[m]); return s ? displayShortcut(s, mac) : ''; };
  const tip = `Capture ${primary}${hint(primary) ? ` (${hint(primary)})` : ''}`;
  return (
    <div className="top-wrap" ref={pop.root}>
      <div className="split capture-split">
        <button type="button" className="split-main" disabled={busy} onClick={() => onCapture(primary)} title={tip} aria-label={`Capture ${primary}`}><CaptureIcon />{!compact && <span>Capture</span>}</button>
        <button type="button" data-trigger className="split-arrow" disabled={busy} aria-label="More capture options" aria-haspopup="menu" aria-expanded={pop.open} onClick={() => pop.setOpen(!pop.open)}><ChevronIcon /></button>
      </div>
      {pop.open && (
        <PopList label="Capture" align="start">
          {CAPTURE_ITEMS.filter((i) => modes.includes(i.mode)).map((i) => (
            <button key={i.mode} type="button" data-item role="menuitem" className="pop-item" onClick={() => { pop.close(); onCapture(i.mode); }}>
              <i.icon />{i.label}{hint(i.mode) && <kbd>{hint(i.mode)}</kbd>}
            </button>
          ))}
        </PopList>
      )}
    </div>
  );
}

function AppMenu({ mac, onSettings, onNewWindow, onPaste }: { mac: boolean; onSettings?(): void; onNewWindow?(): void; onPaste?(): void }) {
  const pop = usePopover();
  if (!onSettings && !onNewWindow && !onPaste) return null;
  const item = (label: string, icon: ReactElement, kbd: string | null, run?: () => void) => run && (
    <button type="button" data-item role="menuitem" className="pop-item" onClick={() => { pop.close(); run(); }}>{icon}{label}{kbd && <kbd>{displayShortcut(kbd, mac)}</kbd>}</button>
  );
  return (
    <div className="top-wrap" ref={pop.root}>
      <button type="button" data-trigger className="icon-btn" aria-label="Menu" title="Menu" aria-haspopup="menu" aria-expanded={pop.open} onClick={() => pop.setOpen(!pop.open)}><MoreIcon /></button>
      {pop.open && (
        <PopList label="Menu" align="end">
          {item('New window', <NewWindowIcon />, '⌘N', onNewWindow)}
          {item('New from clipboard', <PasteIcon />, '⌘V', onPaste)}
          {onSettings && <hr className="menu-sep" />}
          {item('Settings…', <SettingsIcon />, '⌘,', onSettings)}
        </PopList>
      )}
    </div>
  );
}

export function TopBar(p: Props) {
  const name = usePopover();
  const open = usePopover();
  const bar = useRef<HTMLElement>(null);
  const [density, setDensity] = useState<Density>('labels');
  useEffect(() => {
    const el = bar.current; if (!el) return;
    const ro = new ResizeObserver(() => setDensity(densityFor(el.clientWidth)));
    ro.observe(el); setDensity(densityFor(el.clientWidth));
    return () => ro.disconnect();
  }, []);
  const has = p.docName != null;
  const captureModes = p.captureModes ?? [];
  const byId = new Map(p.imageCommands.map((c) => [c.id, c]));
  const primary = density === 'minimal' ? [] : density === 'compact' ? COMPACT_PRIMARY : PRIMARY;
  const shown = new Set<ImageCommand>(primary.flatMap((id) => (id === 'upscale2' ? ['upscale2', 'upscale4' as const] : [id])));
  const overflow = p.imageCommands.filter((c) => !shown.has(c.id));
  const labels = density === 'labels';
  const run = p.onImageCommand;

  return (
    <header ref={bar} className={`topbar${p.trafficInset ? ' traffic-inset' : ''}`} role="toolbar" aria-label="Main toolbar" data-tauri-drag-region>
      <div className="top-left" ref={name.root} data-tauri-drag-region>
        <button type="button" data-trigger className="doc-name" disabled={!has} aria-haspopup="menu" aria-expanded={name.open} onClick={() => name.setOpen(!name.open)} title="Document menu">
          <DocIcon /><span className="doc-title">{p.docName ?? 'No image'}</span>{p.dirty && has && <span className="dirty-dot" role="img" aria-label="Unsaved changes" title="Unsaved changes" />}<ChevronIcon />
        </button>
        {name.open && (
          <PopList label="Document">
            <button type="button" data-item role="menuitem" className="pop-item" onClick={() => { name.close(); if (p.docPath) void navigator.clipboard?.writeText(p.docPath).catch(() => {}); }}>Copy file path</button>
            {p.onSave && <button type="button" data-item role="menuitem" className="pop-item" disabled={p.covered} onClick={() => { name.close(); p.onSave?.(); }}>Save<kbd>{displayShortcut('⌘S', p.mac)}</kbd></button>}
            <button type="button" data-item role="menuitem" className="pop-item" onClick={() => { name.close(); p.onClose(); }}>Close image</button>
          </PopList>
        )}
      </div>

      <div className="top-wrap" ref={open.root}>
        <div className="split">
          <button type="button" className="split-main" onClick={p.onOpenImage} title={`Open image (${displayShortcut('⌘O', p.mac)})`}><OpenIcon />{density !== 'minimal' && <span>Open</span>}</button>
          <button type="button" data-trigger className="split-arrow" aria-label="More open options" aria-haspopup="menu" aria-expanded={open.open} onClick={() => open.setOpen(!open.open)}><ChevronIcon /></button>
        </div>
        {open.open && (
          <PopList label="Open" align="start">
            <button type="button" data-item role="menuitem" className="pop-item" onClick={() => { open.close(); p.onOpenImage(); }}>Open image…<kbd>{displayShortcut('⌘O', p.mac)}</kbd></button>
            <button type="button" data-item role="menuitem" className="pop-item" onClick={() => { open.close(); p.onOpenFolder(); }}>Open folder…<kbd>{displayShortcut('⇧⌘O', p.mac)}</kbd></button>
          </PopList>
        )}
      </div>

      {captureModes.length > 0 && p.onCapture && <CaptureSplit modes={captureModes} shortcuts={p.captureShortcuts} mac={p.mac} compact={density === 'minimal'} busy={!!p.capturing} onCapture={p.onCapture} />}

      <div className="top-sep" aria-hidden="true" />
      <div className="cmd-group" role="group" aria-label="Image commands" data-tauri-drag-region>
        {primary.map((id) => {
          if (id === 'upscale2') {
            const items = [byId.get('upscale2'), byId.get('upscale4')].filter((i): i is ImageCmdItem => !!i);
            return items.length ? <UpscaleButton key="upscale" items={items} label={labels} onRun={run} /> : null;
          }
          const item = byId.get(id);
          return item ? <CommandButton key={id} item={item} label={labels} onRun={() => run(id)} /> : null;
        })}
        <MoreMenu items={overflow} mac={p.mac} onRun={run} />
      </div>

      <div className="top-right" data-tauri-drag-region>
        {p.mock && <span className="badge" title="No Tauri backend detected: synthetic image and folder">MOCK</span>}
        <button type="button" className="icon-btn" onClick={p.onCopy} disabled={!has || p.busy || p.covered} aria-label="Copy flattened image" title={`Copy (${displayShortcut('⌘C', p.mac)})`}><CopyIcon /></button>
        <button type="button" className="icon-btn" onClick={p.onExport} disabled={!has || p.busy || p.covered} aria-label="Save As or export" title={`Save As / Export… (${displayShortcut('⇧⌘S', p.mac)})`}><ExportIcon /></button>
        <button type="button" className="icon-btn" onClick={p.onClear} disabled={!has || !p.canClear || p.covered} aria-label="Clear annotations" title="Clear annotations (undoable)"><TrashIcon /></button>
        <span className="top-sep" aria-hidden="true" />
        {p.onToggleInspector && <button type="button" className="icon-btn" aria-pressed={!!p.inspectorOpen} onClick={p.onToggleInspector} aria-label="Toggle inspector" title={`Inspector (${displayShortcut('⌘I', p.mac)})`}><InfoIcon /></button>}
        <button type="button" className="icon-btn" aria-pressed={p.stickersOpen} onClick={p.onToggleStickers} aria-label="Toggle stickers panel" title="Stickers panel (E)"><StickerIcon /></button>
        <AppMenu mac={p.mac} onSettings={p.onSettings} onNewWindow={p.onNewWindow} onPaste={p.onPaste} />
      </div>
    </header>
  );
}
