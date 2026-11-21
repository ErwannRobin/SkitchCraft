import type { CaptureMode, CaptureShortcuts } from '../lib/types';
import { t } from '../i18n';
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
  /** Shows the open file in Finder / Explorer. */
  onReveal?(): void;
  /** Double-click on an empty part of the bar: fill the screen, or back. */
  onFillScreen?(): void;
  onNotifications?(): void; notificationsOpen?: boolean; unread?: number;
  onHistory?(): void; historyOpen?: boolean;
  /** Saves the picture and its objects as an editable document. */
  onSaveDocument?(): void;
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
  /** Modes that can be recorded as a video, and the recorder (listed under the capture menu). */
  videoModes?: CaptureMode[]; onRecord?(mode: CaptureMode): void;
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

type Density = 'labels' | 'minimal';
function densityFor(width: number): Density { return width >= 760 ? 'labels' : 'minimal'; }
/** Commands kept out of the advanced bar (still in the command palette and context menus). */
const NOT_IN_BAR = new Set<ImageCommand>(['replace', 'crop']);
/** Shown as icons only in the advanced bar. */
const ICON_ONLY = new Set<ImageCommand>(['rotateLeft', 'rotateRight', 'flipHorizontal', 'flipVertical']);
const SHORT: Partial<Record<ImageCommand, string>> = { removeBackground: 'Remove BG', upscale2: 'Upscale', redEye: 'Fix eyes', extend: 'Extend', rotateAngle: 'Rotate…', adjust: 'Adjust…' };
const ADV_KEY = 'sc.advancedBar';
function loadAdvanced(): boolean { try { return localStorage.getItem(ADV_KEY) === '1'; } catch { return false; } }

function CommandButton({ item, label, onRun }: { item: ImageCmdItem; label: boolean; onRun(): void }) {
  const text = t(SHORT[item.id] ?? item.label.replace('…', ''));
  const tip = item.reason ? t(item.reason) : `${t(item.label)}${item.shortcut ? ` (${displayShortcut(item.shortcut, true)})` : ''}`;
  return (
    <button type="button" className="cmd-btn" disabled={!!item.reason} title={tip} aria-label={t(item.label)} onClick={onRun}>
      <ImageCommandIcon id={item.id} />{label && <span>{text}</span>}
    </button>
  );
}

function UpscaleButton({ items, label, onRun }: { items: ImageCmdItem[]; label: boolean; onRun(id: ImageCommand): void }) {
  const pop = usePopover();
  const all = items.every((i) => i.reason);
  const tip = all ? t(items[0].reason!) : t('Upscale');
  return (
    <div className="top-wrap" ref={pop.root}>
      <button type="button" data-trigger className="cmd-btn" disabled={all} title={tip} aria-label={t('Upscale')} aria-haspopup="menu" aria-expanded={pop.open} onClick={() => pop.setOpen(!pop.open)}>
        <ImageCommandIcon id="upscale2" />{label && <span>{t('Upscale')}</span>}<ChevronIcon />
      </button>
      {pop.open && (
        <PopList label={t('Upscale')} align="start">
          {items.map((i) => (
            <button key={i.id} type="button" data-item role="menuitem" className="pop-item" disabled={!!i.reason} title={i.reason ?? undefined} onClick={() => { pop.close(); onRun(i.id); }}>{t(i.label)}</button>
          ))}
        </PopList>
      )}
    </div>
  );
}

const CAPTURE_ITEMS: { mode: CaptureMode; label: string; icon: () => ReactElement }[] = [
  { mode: 'region', label: 'Region…', icon: CaptureIcon }, { mode: 'window', label: 'Window…', icon: WindowCaptureIcon }, { mode: 'screen', label: 'Screen', icon: ScreenCaptureIcon },
];

const RECORD_ITEMS: { mode: CaptureMode; label: string; icon: () => ReactElement }[] = [
  { mode: 'region', label: 'Record region…', icon: CaptureIcon }, { mode: 'screen', label: 'Record screen', icon: ScreenCaptureIcon },
];

function CaptureSplit({ modes, shortcuts, mac, compact, busy, onCapture, videoModes = [], onRecord }: { modes: CaptureMode[]; shortcuts?: CaptureShortcuts; mac: boolean; compact: boolean; busy: boolean; onCapture(m: CaptureMode): void; videoModes?: CaptureMode[]; onRecord?(m: CaptureMode): void }) {
  // with no recorder found the items stay: they open the setup help
  const records = onRecord ? RECORD_ITEMS.filter((i) => !videoModes.length || videoModes.includes(i.mode)) : [];
  const pop = usePopover();
  const primary: CaptureMode = modes.includes('region') ? 'region' : modes[0];
  const hint = (m: CaptureMode) => { const s = acceleratorToCommandShortcut(shortcuts?.[m]); return s ? displayShortcut(s, mac) : ''; };
  const tip = `${t(primary === 'region' ? 'Capture region' : primary === 'window' ? 'Capture window' : 'Capture screen')}${hint(primary) ? ` (${hint(primary)})` : ''}`;
  return (
    <div className="top-wrap" ref={pop.root}>
      <div className="split capture-split">
        <button type="button" className="split-main" disabled={busy} onClick={() => onCapture(primary)} title={tip} aria-label={`Capture ${primary}`}><CaptureIcon />{!compact && <span>{t('Capture')}</span>}</button>
        <button type="button" data-trigger className="split-arrow" disabled={busy} aria-label={t('More capture options')} aria-haspopup="menu" aria-expanded={pop.open} onClick={() => pop.setOpen(!pop.open)}><ChevronIcon /></button>
      </div>
      {pop.open && (
        <PopList label={t('Capture')} align="start">
          {CAPTURE_ITEMS.filter((i) => modes.includes(i.mode)).map((i) => (
            <button key={i.mode} type="button" data-item role="menuitem" className="pop-item" onClick={() => { pop.close(); onCapture(i.mode); }}>
              <i.icon />{t(i.label)}{hint(i.mode) && <kbd>{hint(i.mode)}</kbd>}
            </button>
          ))}
          {records.length > 0 && <hr className="menu-sep" />}
          {records.map((i) => (
            <button key={`rec-${i.mode}`} type="button" data-item role="menuitem" className="pop-item" onClick={() => { pop.close(); onRecord!(i.mode); }}>
              <i.icon />{t(i.label)}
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
      <button type="button" data-trigger className="icon-btn" aria-label={t('Menu')} title={t('Menu')} aria-haspopup="menu" aria-expanded={pop.open} onClick={() => pop.setOpen(!pop.open)}><MoreIcon /></button>
      {pop.open && (
        <PopList label={t('Menu')} align="end">
          {item(t('New window'), <NewWindowIcon />, '⌘N', onNewWindow)}
          {item(t('New from clipboard'), <PasteIcon />, '⌘V', onPaste)}
          {onSettings && <hr className="menu-sep" />}
          {item(t('Settings…'), <SettingsIcon />, '⌘,', onSettings)}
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
  const [advanced, setAdvanced] = useState(loadAdvanced);
  useEffect(() => {
    const el = bar.current; if (!el) return;
    const ro = new ResizeObserver(() => setDensity(densityFor(el.clientWidth)));
    ro.observe(el); setDensity(densityFor(el.clientWidth));
    return () => ro.disconnect();
  }, []);
  const toggleAdvanced = () => setAdvanced((v) => { const n = !v; try { localStorage.setItem(ADV_KEY, n ? '1' : '0'); } catch { /* storage off */ } return n; });
  const has = p.docName != null;
  const captureModes = p.captureModes ?? [];
  const labels = density === 'labels';
  const run = p.onImageCommand;
  const advItems = p.imageCommands.filter((c) => !NOT_IN_BAR.has(c.id));
  const upscale = advItems.filter((c) => c.id === 'upscale2' || c.id === 'upscale4');

  return (
    <>
      <header ref={bar} className={`topbar${p.trafficInset ? ' traffic-inset' : ''}`} role="toolbar" aria-label={t('Main toolbar')} data-tauri-drag-region
        onDoubleClick={(e) => { if (!(e.target as Element).closest('button, input, select, a, [role=menu], .doc-name, .badge')) p.onFillScreen?.(); }}>
        <div className="top-left" ref={name.root} data-tauri-drag-region>
          {/* nothing to name when no image is open */}
          {has && <button type="button" data-trigger className="doc-name" aria-haspopup="menu" aria-expanded={name.open} onClick={() => name.setOpen(!name.open)} title={t('Document menu')}>
            <DocIcon /><span className="doc-title">{p.docName}</span>{p.dirty && has && <span className="dirty-dot" role="img" aria-label={t('Unsaved changes')} title={t('Unsaved changes')} />}{has && <ChevronIcon />}
          </button>}
          {name.open && (
            <PopList label={t('Document')}>
              {p.onReveal && <button type="button" data-item role="menuitem" className="pop-item" disabled={!p.docPath} onClick={() => { name.close(); p.onReveal?.(); }}>{t(p.mac ? 'Show in Finder' : 'Show in folder')}</button>}
              <button type="button" data-item role="menuitem" className="pop-item" onClick={() => { name.close(); if (p.docPath) void navigator.clipboard?.writeText(p.docPath).catch(() => {}); }}>{t('Copy file path')}</button>
              {p.onSave && <button type="button" data-item role="menuitem" className="pop-item" disabled={p.covered} onClick={() => { name.close(); p.onSave?.(); }}>{t('Save')}<kbd>{displayShortcut('⌘S', p.mac)}</kbd></button>}
              {p.onSaveDocument && <button type="button" data-item role="menuitem" className="pop-item" disabled={p.covered} onClick={() => { name.close(); p.onSaveDocument?.(); }}>{t('Save editable document…')}<kbd>{displayShortcut('⌥⌘S', p.mac)}</kbd></button>}
              <button type="button" data-item role="menuitem" className="pop-item" onClick={() => { name.close(); p.onClose(); }}>{t('Close image')}</button>
            </PopList>
          )}
        </div>

        <div className="top-center" data-tauri-drag-region>
          {captureModes.length > 0 && p.onCapture && <CaptureSplit modes={captureModes} shortcuts={p.captureShortcuts} mac={p.mac} compact={!labels} busy={!!p.capturing} onCapture={p.onCapture} videoModes={p.videoModes} onRecord={p.onRecord} />}
          <div className="top-wrap" ref={open.root}>
            <div className="split">
              <button type="button" className="split-main" onClick={p.onOpenImage} title={`Open image (${displayShortcut('⌘O', p.mac)})`}><OpenIcon />{labels && <span>{t('Open')}</span>}</button>
              <button type="button" data-trigger className="split-arrow" aria-label={t('More open options')} aria-haspopup="menu" aria-expanded={open.open} onClick={() => open.setOpen(!open.open)}><ChevronIcon /></button>
            </div>
            {open.open && (
              <PopList label={t('Open')} align="start">
                <button type="button" data-item role="menuitem" className="pop-item" onClick={() => { open.close(); p.onOpenImage(); }}>{t('Open image…')}<kbd>{displayShortcut('⌘O', p.mac)}</kbd></button>
                <button type="button" data-item role="menuitem" className="pop-item" onClick={() => { open.close(); p.onOpenFolder(); }}>{t('Open folder…')}<kbd>{displayShortcut('⇧⌘O', p.mac)}</kbd></button>
              </PopList>
            )}
          </div>
        </div>

        <div className="top-right" data-tauri-drag-region>
          {p.mock && <span className="badge" title={t('No Tauri backend detected: synthetic image and folder')}>{t('MOCK')}</span>}
          <button type="button" className={`adv-toggle${advanced ? ' on' : ''}`} role="switch" aria-checked={advanced} onClick={toggleAdvanced}
            title={advanced ? 'Hide advanced image tools' : 'Show advanced image tools'} aria-label={t('Advanced image tools')}>
            <SparkleIcon />{labels && <span>{t('Advanced')}</span>}<span className="adv-knob" aria-hidden="true" />
          </button>
          <span className="top-sep" aria-hidden="true" />
          <button type="button" className="icon-btn" onClick={p.onCopy} disabled={!has || p.busy || p.covered} aria-label={t('Copy flattened image')} title={`Copy (${displayShortcut('⌘C', p.mac)})`}><CopyIcon /></button>
          <button type="button" className="icon-btn" onClick={p.onExport} disabled={!has || p.busy || p.covered} aria-label={t('Save As or export')} title={`Save As / Export… (${displayShortcut('⇧⌘S', p.mac)})`}><ExportIcon /></button>
          <button type="button" className="icon-btn" onClick={p.onClear} disabled={!has || !p.canClear || p.covered} aria-label={t('Clear annotations')} title={t('Clear annotations (undoable)')}><TrashIcon /></button>
          <span className="top-sep" aria-hidden="true" />
          {p.onToggleInspector && <button type="button" className="icon-btn" aria-pressed={!!p.inspectorOpen} onClick={p.onToggleInspector} aria-label={t('Toggle inspector')} title={`Inspector (${displayShortcut('⌘I', p.mac)})`}><InfoIcon /></button>}
          <button type="button" className="icon-btn" aria-pressed={p.stickersOpen} onClick={p.onToggleStickers} aria-label={t('Toggle stickers panel')} title={t('Stickers panel (E)')}><StickerIcon /></button>
          {p.onHistory && <button type="button" className="icon-btn" aria-pressed={p.historyOpen} onClick={p.onHistory} aria-label={t('Action history')} title={`${t('Action history')} (${displayShortcut('⌘Y', p.mac)})`}>
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M3.5 12a8.5 8.5 0 1 0 2.6-6.1" /><path d="M3 4.5v4h4" /><path d="M12 7.5V12l3 2" /></svg>
          </button>}
          {p.onNotifications && <button type="button" className="icon-btn bell-btn" aria-pressed={p.notificationsOpen} onClick={p.onNotifications} aria-label={t('Notifications')} title={`${t('Notifications')} (${displayShortcut('⌥⌘N', p.mac)})`}>
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" aria-hidden="true"><path d="M6 16V11a6 6 0 0 1 12 0v5l1.5 2h-15z" /><path d="M10 20.5a2 2 0 0 0 4 0" /></svg>
            {!!p.unread && <span className="bell-badge" aria-label={t('{n} unread', { n: p.unread })}>{p.unread > 9 ? '9+' : p.unread}</span>}
          </button>}
          <AppMenu mac={p.mac} onSettings={p.onSettings} onNewWindow={p.onNewWindow} onPaste={p.onPaste} />
        </div>
      </header>

      {advanced && (
        <div className="advbar" role="toolbar" aria-label={t('Advanced image tools')}>
          {upscale.length > 0 && <UpscaleButton items={upscale} label onRun={run} />}
          {advItems.filter((c) => c.id !== 'upscale2' && c.id !== 'upscale4').map((item, k, arr) => (
            <span key={item.id} className="adv-item">
              {ICON_ONLY.has(item.id) && k > 0 && !ICON_ONLY.has(arr[k - 1].id) && <span className="top-sep" aria-hidden="true" />}
              <CommandButton item={item} label={!ICON_ONLY.has(item.id)} onRun={() => run(item.id)} />
            </span>
          ))}
        </div>
      )}
    </>
  );
}

function SparkleIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" focusable="false">
      <path d="M10 2.5l1.9 5.6 5.6 1.9-5.6 1.9L10 17.5l-1.9-5.6L2.5 10l5.6-1.9z" />
      <path d="M18 13l.95 2.55L21.5 16.5l-2.55.95L18 20l-.95-2.55L14.5 16.5l2.55-.95z" opacity=".75" />
    </svg>
  );
}
