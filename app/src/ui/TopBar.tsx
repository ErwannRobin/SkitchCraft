import type { CaptureMode, CaptureShortcuts } from '../lib/types';
import { t } from '../i18n';
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactElement, type ReactNode, type RefObject } from 'react';
import type { ImageCommand } from '../edit/useImageEdits';
import { displayShortcut } from '../lib/shortcuts';
import { acceleratorToCommandShortcut } from '../platform/accelerator';
import type { ImageCmdItem } from './commands';
import { ChevronIcon, DocIcon, ExportIcon, ImageCommandIcon, StickerIcon } from './icons';
import { CaptureIcon, ScreenCaptureIcon, ScrollCaptureIcon, TimedCaptureIcon, WindowCaptureIcon } from './platformIcons';
import { PopList, usePopover } from './Popover';
import { InfoIcon } from '../inspector/icons';
import { useAdvanced } from './advancedMode';
import { keyTip, useKeysShown, useLabelsShown } from './shortcutHints';
import { AdvancedSwitch } from './StageCorners';
import { LinkGlyph, SendBadge } from '../session/ExportSheet';
import type { SendTarget } from '../session/sendTargets';
import { quickShareFree, quickShareRoom } from '../session/shareUsage';

interface Props {
  docName: string | null; docPath: string | null;
  /** Shows the open file in Finder / Explorer. */
  onReveal?(): void;
  /** Double-click on an empty part of the bar: fill the screen, or back. */
  onFillScreen?(): void;
  onNotifications?(): void; notificationsOpen?: boolean; unread?: number;
  /** The bug button: starts a bug report, or shows the one in progress (`reporting`: blue until sent or cancelled). */
  onReportBug?(): void; reporting?: boolean;
  onHistory?(): void; historyOpen?: boolean;
  /** Saves the picture and its objects as an editable document. */
  onSaveDocument?(): void;
  mock: boolean; busy: boolean;
  /** Reserve room for the macOS traffic lights (overlay title bar, not fullscreen). */
  trafficInset: boolean; mac: boolean;
  stickersOpen: boolean; onToggleStickers(): void;
  /** Info (inspector) tab of the right panel is showing. */
  inspectorOpen?: boolean; onToggleInspector?(): void;
  /** Share: the Export sheet. */
  onExport(): void; onClose(): void;
  /**
   * The share destinations used most, most used first (absent or empty: none was used yet): one-click buttons next
   * to Share. One with a `reason` cannot take the picture shown: it stays in its place, disabled.
   */
  quickShare?: SendTarget[]; onQuickShare?(id: string): void;
  // P0 completion (docs/p0-completion.md "Workspace chrome"); optional until wired
  /** Capture modes available here ([] or absent = no capture button). */
  captureModes?: CaptureMode[]; onCapture?(mode: CaptureMode): void;
  /** Modes that can be recorded as a video, and the recorder (listed under the capture menu). */
  videoModes?: CaptureMode[]; onRecord?(mode: CaptureMode): void;
  /** Recording the screen first asks which one: "Record screen…". */
  recordScreenAsks?: boolean;
  /** "Timed capture…" in the capture menu (absent: not offered). */
  onCaptureTimed?(): void;
  /** Advanced mode: "Sized window…" in the capture menu (absent: not offered). */
  onCaptureSized?(): void;
  /** Advanced mode: "Scrolling area…" in the capture menu (absent: not available here). */
  onCaptureScrolling?(): void;
  /** Advanced mode: "Record sized window…" in the capture menu (absent: not offered). */
  onRecordSized?(): void;
  /** Configured global shortcuts, shown in the Capture menu. */
  captureShortcuts?: CaptureShortcuts;
  /** A capture is running (the button is disabled). */
  capturing?: boolean;
  onSave?(): void;
  /** SkitchCraft Cloud: publish and copy a link (⇧⌘U), and this device's links (absent: not offered). */
  onShareLink?(): void; onSharedLinks?(): void;
  /** The shared chip (#287 §3.3), next to the picture's name when the open picture has a link. */
  sharedChip?: ReactNode;
  /** The current document has unsaved changes (title dot). */
  dirty?: boolean;
  /** The grid or a comparison covers the document: export, clear and save are disabled. */
  covered?: boolean;
}

/** Commands kept out of the advanced bar (still in the command palette and context menus). */
const NOT_IN_BAR = new Set<ImageCommand>(['replace', 'crop']);
/** Shown as icons only in the advanced bar. */
const ICON_ONLY = new Set<ImageCommand>(['rotateLeft', 'rotateRight', 'flipHorizontal', 'flipVertical']);
const SHORT: Partial<Record<ImageCommand, string>> = { removeBackground: 'Remove BG', upscale2: 'Upscale', redEye: 'Fix eyes', extend: 'Extend', rotateAngle: 'Rotate…', adjust: 'Adjust…' };

function CommandButton({ item, label, onRun }: { item: ImageCmdItem; label: boolean; onRun(): void }) {
  const text = t(SHORT[item.id] ?? item.label.replace('…', ''));
  useKeysShown();
  const tip = item.reason ? t(item.reason) : keyTip(t(item.label), item.shortcut ? displayShortcut(item.shortcut, true) : '');
  return (
    <button type="button" className="cmd-btn" disabled={!!item.reason} title={tip} aria-label={t(item.label)} onClick={onRun}>
      <ImageCommandIcon id={item.id} />{label && <span>{text}</span>}
    </button>
  );
}

/** Commands shown under one button of the advanced bar (a menu), with the button's label and icon. */
const GROUPS: { label: string; icon: ImageCommand; ids: ImageCommand[] }[] = [
  { label: 'Transparency', icon: 'transparentColour', ids: ['removeBackground', 'transparentArea', 'transparentColour'] },
  { label: 'Upscale', icon: 'upscale2', ids: ['upscale2', 'upscale4'] },
];
const GROUPED = new Set(GROUPS.flatMap((g) => g.ids));

function GroupButton({ name, icon, items, label, onRun }: { name: string; icon: ImageCommand; items: ImageCmdItem[]; label: boolean; onRun(id: ImageCommand): void }) {
  const pop = usePopover();
  const all = items.every((i) => i.reason);
  const tip = all ? t(items[0].reason!) : t(name);
  // the commands row scrolls (overflow hidden), which would cut an absolute menu: place it fixed, under the button
  const [at, setAt] = useState<{ left: number; top: number } | null>(null);
  useLayoutEffect(() => {
    if (!pop.open) return;
    const place = () => {
      const r = pop.root.current?.getBoundingClientRect();
      if (r) setAt({ left: r.left, top: r.bottom + 6 });
    };
    place();
    const shut = () => pop.close(false);
    window.addEventListener('resize', shut);
    window.addEventListener('scroll', shut, true);
    return () => { window.removeEventListener('resize', shut); window.removeEventListener('scroll', shut, true); };
  }, [pop.open, pop.root, pop.close]);
  return (
    <div className="top-wrap" ref={pop.root}>
      <button type="button" data-trigger className="cmd-btn" disabled={all} title={tip} aria-label={t(name)} aria-haspopup="menu" aria-expanded={pop.open} onClick={() => pop.setOpen(!pop.open)}>
        <ImageCommandIcon id={icon} />{label && <span>{t(name)}</span>}<ChevronIcon />
      </button>
      {pop.open && (
        <PopList label={t(name)} align="start" className="fixed" style={at ?? undefined}>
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
  { mode: 'region', label: 'Record region…', icon: CaptureIcon }, { mode: 'window', label: 'Record a window…', icon: WindowCaptureIcon }, { mode: 'screen', label: 'Record screen', icon: ScreenCaptureIcon },
];

function CaptureSplit({ modes, shortcuts, mac, busy, onCapture, videoModes = [], onRecord, recordScreenAsks, onCaptureTimed, onCaptureSized, onRecordSized, onCaptureScrolling }: { modes: CaptureMode[]; shortcuts?: CaptureShortcuts; mac: boolean; busy: boolean; onCapture(m: CaptureMode): void; videoModes?: CaptureMode[]; onRecord?(m: CaptureMode): void; recordScreenAsks?: boolean; onCaptureTimed?(): void; onCaptureSized?(): void; onRecordSized?(): void; onCaptureScrolling?(): void }) {
  // with no recorder found the items stay: they open the setup help
  // window recording only where the windows can be listed (not offered by the setup help)
  const records = onRecord ? RECORD_ITEMS.filter((i) => (videoModes.length ? videoModes.includes(i.mode) : i.mode !== 'window')) : [];
  const pop = usePopover();
  const primary: CaptureMode = modes.includes('region') ? 'region' : modes[0];
  const hint = (m: CaptureMode) => { const s = acceleratorToCommandShortcut(shortcuts?.[m]); return s ? displayShortcut(s, mac) : ''; };
  const tip = keyTip(t(primary === 'region' ? 'Capture region' : primary === 'window' ? 'Capture window' : 'Capture screen'), hint(primary));
  return (
    <div className="top-wrap" ref={pop.root}>
      <div className="split capture-split">
        <button type="button" className="split-main" disabled={busy} onClick={() => onCapture(primary)} title={tip} aria-label={`Capture ${primary}`}><CaptureIcon /><span>{t('Capture')}</span></button>
        <button type="button" data-trigger className="split-arrow" disabled={busy} aria-label={t('More capture options')} aria-haspopup="menu" aria-expanded={pop.open} onClick={() => pop.setOpen(!pop.open)}><ChevronIcon /></button>
      </div>
      {pop.open && (
        <PopList label={t('Capture')} align="start">
          {CAPTURE_ITEMS.filter((i) => modes.includes(i.mode)).map((i) => (
            <button key={i.mode} type="button" data-item role="menuitem" className="pop-item" onClick={() => { pop.close(); onCapture(i.mode); }}>
              <i.icon />{t(i.label)}{hint(i.mode) && <kbd>{hint(i.mode)}</kbd>}
            </button>
          ))}
          {onCaptureTimed && (
            <button type="button" data-item role="menuitem" className="pop-item" onClick={() => { pop.close(); onCaptureTimed(); }}>
              <TimedCaptureIcon />{t('Timed capture…')}
            </button>
          )}
          {onCaptureScrolling && (
            <button type="button" data-item role="menuitem" className="pop-item" onClick={() => { pop.close(); onCaptureScrolling(); }}>
              <ScrollCaptureIcon />{t('Scrolling area…')}
            </button>
          )}
          {onCaptureSized && (
            <button type="button" data-item role="menuitem" className="pop-item" onClick={() => { pop.close(); onCaptureSized(); }}>
              <WindowCaptureIcon />{t('Sized window…')}
            </button>
          )}
          {records.length > 0 && <hr className="menu-sep" />}
          {records.map((i) => (
            <button key={`rec-${i.mode}`} type="button" data-item role="menuitem" className="pop-item" onClick={() => { pop.close(); onRecord!(i.mode); }}>
              <i.icon />{t(i.mode === 'screen' && recordScreenAsks ? 'Record screen…' : i.label)}
            </button>
          ))}
          {onRecordSized && records.some((i) => i.mode === 'window') && (
            <button type="button" data-item role="menuitem" className="pop-item" onClick={() => { pop.close(); onRecordSized(); }}>
              <WindowCaptureIcon />{t('Record sized window…')}
            </button>
          )}
        </PopList>
      )}
    </div>
  );
}

/** A bug, filled: white at rest, blue while a report is in progress (styles.css `.bug-btn`). */
function BugIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <g className="bug-legs" fill="none"><path d="M5 9.5l2.6 1.6M4.5 14h3M5 18.5l2.6-1.6M19 9.5l-2.6 1.6M19.5 14h-3M19 18.5l-2.6-1.6M9.6 5.2 8.3 3.4M14.4 5.2l1.3-1.8" /></g>
      <path className="bug-body" d="M9 7.6a3 3 0 0 1 6 0zM12 8.2c2.9 0 4.6 2.3 4.6 5.6 0 3.6-2 6.3-4.6 6.3s-4.6-2.7-4.6-6.3c0-3.3 1.7-5.6 4.6-5.6z" />
      <path className="bug-line" d="M12 9.5v10.3" fill="none" />
    </svg>
  );
}

/** Width the document's name keeps before a quick share button is dropped (px). */
const DOC_NAME_ROOM = 140;

/**
 * How many of `count` quick share buttons fit in the bar. They are the first thing to go in a narrow window, one by
 * one: the capture and share buttons, the buttons on the right and a readable document name all keep their room.
 * Nothing measured here depends on the quick buttons themselves, so showing or dropping one cannot change the answer.
 */
function useQuickRoom(bar: RefObject<HTMLElement | null>, count: number): number {
  const [room, setRoom] = useState(count);
  const measure = useCallback(() => {
    const el = bar.current;
    if (!el || !count) return;
    const px = (v: string) => parseFloat(v) || 0;
    const width = (e: Element) => e.getBoundingClientRect().width;
    /** What a zone holds: its children side by side, without the ones `skip` names. */
    const held = (zone: Element | null, skip: string, one: (e: Element) => number = width): number => {
      if (!zone) return 0;
      const kids = Array.from(zone.children).filter((k) => !k.matches(skip));
      return kids.reduce((sum, k) => sum + one(k), 0) + Math.max(0, kids.length - 1) * px(getComputedStyle(zone).columnGap);
    };
    const style = getComputedStyle(el);
    /** The name as wide as it wants to be (its text is cut with an ellipsis when short of room), up to the room it keeps. */
    const nameRoom = (e: Element): number => {
      if (!e.matches('.doc-name')) return width(e);
      const title = e.querySelector('.doc-title');
      return Math.min(DOC_NAME_ROOM, title ? width(e) - width(title) + title.scrollWidth : width(e));
    };
    const free = quickShareFree({
      bar: el.clientWidth - px(style.paddingLeft) - px(style.paddingRight), gap: px(style.columnGap),
      left: held(el.querySelector('.top-left'), '[role=menu]', nameRoom),
      center: held(el.querySelector('.top-center'), '.quick-share'),
      right: held(el.querySelector('.top-right'), '[role=menu]'),
    });
    setRoom(quickShareRoom(free, count));
  }, [bar, count]);
  // every render: the name, the language or the buttons on the right may have changed
  useLayoutEffect(measure);
  useEffect(() => {
    const el = bar.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    for (const zone of el.querySelectorAll('.top-left, .top-right')) ro.observe(zone);
    return () => ro.disconnect();
  }, [bar, measure]);
  return Math.min(room, count);
}

/** One-click buttons for the share destinations used most (issue #327), next to Share. */
function QuickShare({ targets, off, onSend }: { targets: SendTarget[]; off: boolean; onSend(id: string): void }) {
  return (
    <div className="split quick-share" role="group" aria-label={t('Most used share destinations')}>
      {targets.map((x) => {
        const name = x.id === 'copy' ? t('Copy') : t('Share to {name}', { name: x.label });
        // a social site says what the click does (it copies, then opens the site); the others name the destination
        const tip = x.reason ? `${name} (${x.reason})` : x.group === 'social' && x.hint ? x.hint : name;
        return (
          <button key={x.id} type="button" disabled={off || !!x.reason} aria-label={x.reason ? tip : name} title={tip} onClick={() => onSend(x.id)}>
            <SendBadge target={x} />
          </button>
        );
      })}
    </div>
  );
}

export function TopBar(p: Props) {
  const name = usePopover();
  const [advanced] = useAdvanced();
  useKeysShown();
  const has = p.docName != null;
  const captureModes = p.captureModes ?? [];
  const bar = useRef<HTMLElement>(null);
  const quickAll = p.onQuickShare ? p.quickShare ?? [] : [];
  const quick = quickAll.slice(0, useQuickRoom(bar, quickAll.length));

  return (
    <>
      <header ref={bar} className={`topbar${p.trafficInset ? ' traffic-inset' : ''}`} role="toolbar" aria-label={t('Main toolbar')} data-tauri-drag-region
        onDoubleClick={(e) => { if (!(e.target as Element).closest('button, input, select, a, [role=menu], .doc-name, .badge')) p.onFillScreen?.(); }}>
        <div className="top-left" ref={name.root} data-tauri-drag-region>
          {/* nothing to name when no image is open */}
          {has && <button type="button" data-trigger className="doc-name" aria-haspopup="menu" aria-expanded={name.open} onClick={() => name.setOpen(!name.open)} title={t('Document menu')}>
            <DocIcon /><span className="doc-title">{p.docName}</span>{p.dirty && has && <span className="dirty-dot" role="img" aria-label={t('Unsaved changes')} title={t('Unsaved changes')} />}{has && <ChevronIcon />}
          </button>}
          {has && p.sharedChip}
          {name.open && (
            <PopList label={t('Document')}>
              {p.onReveal && <button type="button" data-item role="menuitem" className="pop-item" disabled={!p.docPath} onClick={() => { name.close(); p.onReveal?.(); }}>{t(p.mac ? 'Show in Finder' : 'Show in folder')}</button>}
              <button type="button" data-item role="menuitem" className="pop-item" onClick={() => { name.close(); if (p.docPath) void navigator.clipboard?.writeText(p.docPath).catch(() => {}); }}>{t('Copy file path')}</button>
              {p.onSave && <button type="button" data-item role="menuitem" className="pop-item" disabled={p.covered} onClick={() => { name.close(); p.onSave?.(); }}>{t('Save')}<kbd>{displayShortcut('⌘S', p.mac)}</kbd></button>}
              {p.onShareLink && <button type="button" data-item role="menuitem" className="pop-item" disabled={p.busy || p.covered} onClick={() => { name.close(); p.onShareLink?.(); }}>{t('Share link')}<kbd>{displayShortcut('⇧⌘U', p.mac)}</kbd></button>}
              {p.onSharedLinks && <button type="button" data-item role="menuitem" className="pop-item" onClick={() => { name.close(); p.onSharedLinks?.(); }}>{t('Cloud library…')}</button>}
              {p.onSaveDocument && <button type="button" data-item role="menuitem" className="pop-item" disabled={p.covered} onClick={() => { name.close(); p.onSaveDocument?.(); }}>{t('Save editable document…')}<kbd>{displayShortcut('⌥⌘S', p.mac)}</kbd></button>}
              <button type="button" data-item role="menuitem" className="pop-item" onClick={() => { name.close(); p.onClose(); }}>{t('Close image')}</button>
            </PopList>
          )}
        </div>

        <div className="top-center" data-tauri-drag-region>
          {captureModes.length > 0 && p.onCapture && <CaptureSplit modes={captureModes} shortcuts={p.captureShortcuts} mac={p.mac} busy={!!p.capturing} onCapture={p.onCapture} videoModes={p.videoModes} onRecord={p.onRecord} recordScreenAsks={p.recordScreenAsks} onCaptureTimed={p.onCaptureTimed} onCaptureSized={advanced ? p.onCaptureSized : undefined} onRecordSized={advanced ? p.onRecordSized : undefined} onCaptureScrolling={advanced ? p.onCaptureScrolling : undefined} />}
          <div className="split share-split">
            <button type="button" className="split-main" onClick={p.onExport} disabled={!has || p.busy || p.covered} aria-label={t('Share')}
              title={keyTip(t('Share or export…'), displayShortcut('⇧⌘E', p.mac))}><ExportIcon /><span>{t('Share')}</span></button>
            {p.onShareLink && <button type="button" className="split-main" data-share-link onClick={p.onShareLink} disabled={!has || p.busy || p.covered} aria-label={t('Share link')}
              title={keyTip(t('Publish on skitchcraft.com and copy the link'), displayShortcut('⇧⌘U', p.mac))}><LinkGlyph size={16} /></button>}
          </div>
          {quick.length > 0 && <QuickShare targets={quick} off={!has || p.busy || !!p.covered} onSend={(id) => p.onQuickShare?.(id)} />}
        </div>

        <div className="top-right" data-tauri-drag-region>
          {p.mock && <span className="badge" title={t('No Tauri backend detected: synthetic image and folder')}>{t('MOCK')}</span>}
          {/* simple mode: only the stickers panel; info, history and notifications come with Advanced */}
          {advanced && p.onToggleInspector && <button type="button" className="icon-btn" aria-pressed={!!p.inspectorOpen} onClick={p.onToggleInspector} aria-label={t('Toggle inspector')} title={keyTip(t('Inspector'), displayShortcut('⌘I', p.mac))}><InfoIcon /></button>}
          {advanced && p.onHistory && <button type="button" className="icon-btn" aria-pressed={p.historyOpen} onClick={p.onHistory} aria-label={t('Action history')} title={keyTip(t('Action history'), displayShortcut('⌘Y', p.mac))}>
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M3.5 12a8.5 8.5 0 1 0 2.6-6.1" /><path d="M3 4.5v4h4" /><path d="M12 7.5V12l3 2" /></svg>
          </button>}
          {advanced && p.onNotifications && <button type="button" className="icon-btn bell-btn" aria-pressed={p.notificationsOpen} onClick={p.onNotifications} aria-label={t('Notifications')} title={keyTip(t('Notifications'), displayShortcut('⌥⌘N', p.mac))}>
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" aria-hidden="true"><path d="M6 16V11a6 6 0 0 1 12 0v5l1.5 2h-15z" /><path d="M10 20.5a2 2 0 0 0 4 0" /></svg>
            {!!p.unread && <span className="bell-badge" aria-label={t('{n} unread', { n: p.unread })}>{p.unread > 9 ? '9+' : p.unread}</span>}
          </button>}
          {/* next to the last one: the advanced buttons appear on its left, it never moves */}
          {p.onReportBug && <button type="button" className={`icon-btn bug-btn${p.reporting ? ' reporting' : ''}`} onClick={p.onReportBug}
            aria-label={t(p.reporting ? 'Bug report in progress' : 'Report a bug')} title={t(p.reporting ? 'Bug report in progress' : 'Report a bug')}><BugIcon /></button>}
          {/* always the last one: the advanced buttons appear on its left, it never moves */}
          <button type="button" className="icon-btn" aria-pressed={p.stickersOpen} onClick={p.onToggleStickers} aria-label={t('Toggle stickers panel')} title={keyTip(t('Stickers panel'), 'E')}><StickerIcon /></button>
        </div>
      </header>

    </>
  );
}


/**
 * The band at the top of the stage, above the image. It is always there, so switching advanced mode moves nothing:
 * simple mode shows the Advanced switch on the stage background, and the pointer tool's options on its left; advanced
 * mode fills it with the image commands (the tool options are then pinned under it).
 * One line only (the crop options may wrap): labels go first when they do not fit, then the commands scroll.
 */
export function StageBand({ imageCommands, onImageCommand: run, options, tall = false }: {
  imageCommands: ImageCmdItem[]; onImageCommand(id: ImageCommand): void;
  /** Simple mode: the pointer, crop or stamp tool's options, on the line of the Advanced switch. */
  options?: ReactNode;
  /** The options may wrap to more lines (crop): the band grows to fit them. */
  tall?: boolean;
}) {
  const [advanced] = useAdvanced();
  const labelsOn = useLabelsShown();
  useKeysShown();
  const cmds = useRef<HTMLDivElement>(null);
  /** Width the commands need with their labels (measured while the labels show). */
  const need = useRef(0);
  const [fits, setFits] = useState(true);
  const advItems = imageCommands.filter((c) => !NOT_IN_BAR.has(c.id));
  const groups = GROUPS.map((g) => ({ ...g, items: advItems.filter((c) => g.ids.includes(c.id)) })).filter((g) => g.items.length > 0);
  const sig = advItems.map((c) => c.id).join();
  useLayoutEffect(() => {
    const el = cmds.current; if (!el) return;
    if (fits && labelsOn) need.current = el.scrollWidth;
    if (fits && el.scrollWidth > el.clientWidth + 1) setFits(false);
  });
  useEffect(() => {
    const el = cmds.current; if (!el || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(() => setFits(!need.current || el.clientWidth + 1 >= need.current));
    ro.observe(el);
    return () => ro.disconnect();
  }, [advanced]);
  useEffect(() => { need.current = 0; setFits(true); }, [sig, labelsOn]);
  const label = labelsOn && fits;
  return (
    <div className={`stage-band${advanced ? ' on' : ''}${tall && !advanced ? ' tall' : ''}`} role={advanced ? 'toolbar' : undefined} aria-label={advanced ? t('Advanced image tools') : undefined}>
      {advanced && (
        <div className="advbar-cmds" ref={cmds}>
          {groups.map((g) => <GroupButton key={g.label} name={g.label} icon={g.icon} items={g.items} label={label} onRun={run} />)}
          {advItems.filter((c) => !GROUPED.has(c.id)).map((item, k, arr) => (
            <span key={item.id} className="adv-item">
              {ICON_ONLY.has(item.id) && k > 0 && !ICON_ONLY.has(arr[k - 1].id) && <span className="top-sep" aria-hidden="true" />}
              <CommandButton item={item} label={label && !ICON_ONLY.has(item.id)} onRun={() => run(item.id)} />
            </span>
          ))}
        </div>
      )}
      {!advanced && options}
      <span className="band-end"><AdvancedSwitch /></span>
    </div>
  );
}
