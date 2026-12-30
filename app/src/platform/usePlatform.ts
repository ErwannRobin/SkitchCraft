// Platform integration: capture, clipboard paste, settings, menus, windows, recents (docs/p0-completion.md "usePlatform").
// Owner: platform UI agent. App.tsx (session UI agent) consumes this interface; keep it stable (optional members only).
import { createElement, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { errorMessage, type Backend, type SizedRecord } from '../lib/backend';
import { t } from '../i18n';
import { displayShortcut, isMacPlatform } from '../lib/shortcuts';
import type { CaptureCapabilities, CaptureMode, CaptureShortcuts, ImageSummary, RecentFile } from '../lib/types';
import type { Command, WheelMode } from '../ui/commands';
import type { NotifyType } from '../ui/notifications';
import { isTextField, menuCommandId, routeMenuCommand } from './menuRouting';
import { PlatformUI } from './PlatformUI';
import { COPY_CAPTURE_PREF, SYSTEM_PICKER_PREF } from './SettingsSheet';
import { migrateLegacyRecents } from './recents';
import { loadRecordOptions } from '../record/studio';
import type { TimedChoice } from './timedCapture';

export type Notify = (type: NotifyType, title: string, detail?: string, action?: { label: string; run(): void }) => void;

/** What App provides to the platform layer. */
export interface PlatformHost {
  /** Show a document that has no file (capture, paste) in this window, without a folder listing. */
  /** Resolves true once the document is shown; false when it was not (an edit is running, the user canceled a prompt). */
  showDocument(summary: ImageSummary, origin: 'capture' | 'clipboard'): Promise<boolean>;
  /** Open files or folders in this window (file association, second launch, dock drop, multi-select). */
  openPaths(paths: string[]): void;
  notify: Notify;
  /** The current command registry (buildCommands(host)); menu commands are dispatched through it by id. */
  commands(): Command[];
  /** Annotation undo / redo, used by the Edit ▸ Undo / Redo menu items when no text field has focus. */
  undo(): void;
  redo(): void;
  /** Copy the flattened image (DOM `copy` event outside text fields, e.g. Edit ▸ Copy chosen with the mouse). */
  copyImage(): void;
  /** True while an inline editor, crop draft or transform is active, or an edit is running. */
  isBusy(): boolean;
  /** A dialog, sheet, palette, menu or edit mode is open: menu commands, copy and paste are ignored (text-field undo / redo still work). */
  isModalOpen(): boolean;
  /** Optional: the mouse wheel mode was changed in Settings (already saved to localStorage 'skitch.wheelMode'); App reloads it. */
  onWheelMode?(m: WheelMode): void;
  /** Share menu: a system sharing service by its title. */
  share(service: string): void;
  /**
   * Paste: when a picture is open for annotating (not a PDF page, animation or media view), inserts the clipboard image as an
   * image annotation on it. Resolves true when it did; 'blocked' when an edit is running or open (the host showed a notice, nothing
   * more happens); false (no picture, a PDF page, an animation, no clipboard image...) leaves it to the new-document paste, which
   * replaces the open picture (with the Undo toast).
   */
  pasteLayer?(): Promise<boolean | 'blocked'>;
  /**
   * Paste of files copied in the Finder or Explorer: their pictures become image annotations on the open picture. Resolves
   * true (done), 'blocked' (an edit is running: nothing more happens) or false (no picture open, a PDF page, a file that is
   * not a picture...): the files are then opened.
   */
  pasteFileLayers?(paths: string[]): Promise<boolean | 'blocked'>;
  /** Edit ▸ Cut (DOM `cut` event outside text fields): cuts the selected pixels. Returns false when there is nothing to cut that way. */
  cutSelection?(): boolean;
  /** A picture is open in this window (a paste that replaces it can be undone). */
  hasPicture?(): boolean;
  /** Brings back the picture the last paste replaced (the toast's Undo). */
  undoReplace?(): void;
  /** The button that shows a saved file in its folder, where there is one (not in the browser demo). */
  revealAction?(path: string): { label: string; run(): void } | undefined;
}

export interface Platform {
  capabilities: CaptureCapabilities | null;
  /** Modes offered now ([] while unknown or unavailable). Linux without a screenshot tool offers them all: `capture`
   *  then opens the install help. */
  captureModes: CaptureMode[];
  capture(mode: CaptureMode): void;
  /** "Timed capture": a countdown, then the capture (opens the sheet). */
  captureTimed(): void;
  /** Advanced mode: another app's window resized to an exact size, captured, and given its size back (opens the sheet). */
  captureSized?(): void;
  /** Advanced mode: another app's window resized to an exact size and recorded (opens the sheet). */
  recordSized?(): void;
  /** Windows can be resized and captured at an exact size here. */
  sizedWindow?: boolean;
  /** Scrolling capture (absent where unavailable): an area that scrolls, captured as one tall picture. */
  captureScrolling?(): void;
  /** Screenshot of this window as it is now (a bug report), as a new document not shown yet; null when none was taken. */
  captureWindow?(): Promise<ImageSummary | null>;
  /** Modes that can be recorded as a video ([] = screen recording unavailable). */
  videoModes: CaptureMode[];
  /** Records the screen or a region; the saved video opens when the recording stops. */
  record(mode: CaptureMode): void;
  /** Recording the screen first asks which one (several screens, or the system's picker): "Record screen…". */
  recordScreenAsks: boolean;
  /** A capture is in progress (the window may be hidden). */
  capturing: boolean;
  /** New document from the clipboard image (toast when the clipboard holds none). */
  paste(): void;
  /** ⇧⌘V: the clipboard image replaces the open picture (toast with Undo); same as `paste` when none is open. */
  pasteReplace?(): void;
  openSettings(): void;
  newWindow(paths?: string[]): void;
  recents: RecentFile[];
  /** Record an opened file (no-op for derived documents). */
  addRecent(summary: ImageSummary): void;
  clearRecents(): void;
  /** Runs a native menu id as if its menu item was chosen (the Windows title bar draws the menus itself). */
  menuCommand?(id: string): void;
  /** Sheets and transient UI to render once at the app root (settings, permission help, capture progress). */
  ui: ReactNode;
  /** A platform sheet is open: App must not handle its own shortcuts. */
  modalOpen: boolean;
  /** Optional: the configured global capture shortcuts (Tauri accelerators), for hints on buttons and commands. */
  captureShortcuts?: CaptureShortcuts;
}

const ASKED_KEY = 'skitch.capturePermissionAsked';
const NO_SHORTCUTS: CaptureShortcuts = { region: null, window: null, screen: null, recordRegion: null, recordWindow: null, recordScreen: null };

/** The capture modes offered on Linux before a screenshot tool is installed. */
const LINUX_MODES: CaptureMode[] = ['screen', 'window', 'region'];

export function usePlatform(backend: Backend, host: PlatformHost): Platform {
  const hostRef = useRef(host); hostRef.current = host;
  const [capabilities, setCapabilities] = useState<CaptureCapabilities | null>(null);
  const [shortcuts, setShortcuts] = useState<CaptureShortcuts>(NO_SHORTCUTS);
  const [recents, setRecents] = useState<RecentFile[]>([]);
  const [capturing, setCapturing] = useState<CaptureMode | null>(null);
  const capturingRef = useRef<CaptureMode | null>(null);
  /** `sized`: the permission was asked for "Capture sized window" or "Record sized window" (Try Again reopens its sheet). */
  const [permission, setPermission] = useState<{ mode: CaptureMode; video: boolean; sized?: boolean; scroll?: boolean } | null>(null);
  /** The "Capture sized window" or "Record sized window" sheet is open; `sizedRunning`: such a capture runs (it cannot
   *  be canceled). */
  const [sizedOpen, setSizedOpen] = useState<'capture' | 'record' | null>(null);
  const [sizedRunning, setSizedRunning] = useState(false);
  /** The "Timed capture" sheet is open; `system`: the system's tool picks, after the countdown. */
  const [timedOpen, setTimedOpen] = useState<{ system: boolean } | null>(null);
  /** The running capture is picked with the system's tool. */
  const [systemTool, setSystemTool] = useState(false);
  /** The delay of a timed capture held up by the permission or install help sheet: kept for its retry. */
  const retryDelay = useRef(0);
  const [recording, setRecording] = useState<CaptureMode | null>(null);
  /** The recording asked for while the recording tools are missing: the setup sheet is open. */
  const [setup, setSetup] = useState<CaptureMode | null>(null);
  /** The screenshot asked for while no screenshot tool is installed (Linux): the capture setup sheet is open. */
  const [captureSetup, setCaptureSetup] = useState<CaptureMode | null>(null);
  const capsRef = useRef<CaptureCapabilities | null>(null); capsRef.current = capabilities;
  const [settingsOpen, setSettingsOpen] = useState(false);
  const modalRef = useRef(false);
  const mac = useMemo(isMacPlatform, []);
  const modalOpen = settingsOpen || permission != null || setup != null || captureSetup != null || sizedOpen != null || timedOpen != null;
  modalRef.current = modalOpen;

  const notify = useCallback<Notify>((...a) => hostRef.current.notify(...a), []);
  const fail = useCallback((title: string, e: unknown) => notify('error', title, errorMessage(e).message), [notify]);

  // ---- initial state: capabilities, shortcuts, recents (after migrating the old localStorage list)
  const refreshRecents = useCallback(() => { void backend.recentList(20).then(setRecents).catch(() => {}); }, [backend]);
  useEffect(() => {
    let live = true;
    void backend.captureCapabilities().then((c) => { if (live) setCapabilities(c); }).catch(() => {});
    void backend.captureShortcuts().then((s) => { if (live) setShortcuts(s.shortcuts); }).catch(() => {});
    let storage: Storage | null = null;
    try { storage = window.localStorage; } catch { /* unavailable */ }
    void (storage ? migrateLegacyRecents(backend, storage) : Promise.resolve(0)).then(() => { if (live) refreshRecents(); });
    return () => { live = false; };
  }, [backend, refreshRecents]);

  // ---- number of screens (a screen can be plugged in or out while the app runs: checked again on focus)
  const [screens, setScreens] = useState(1);
  useEffect(() => {
    let live = true;
    const check = () => { void backend.screenCount().then((n) => { if (live) setScreens(n); }).catch(() => {}); };
    check();
    window.addEventListener('focus', check);
    return () => { live = false; window.removeEventListener('focus', check); };
  }, [backend]);

  // ---- capture
  const showPermission = useCallback((mode: CaptureMode, video = false, sized = false, scroll = false) => {
    setPermission({ mode, video, sized, scroll });
    let asked = false;
    try { asked = localStorage.getItem(ASKED_KEY) === '1'; localStorage.setItem(ASKED_KEY, '1'); } catch { /* storage unavailable */ }
    // the first time, let macOS list the app in Screen Recording
    if (!asked) void backend.requestCapturePermission().catch(() => {});
  }, [backend]);

  /** Puts a new screenshot on the system clipboard unless the setting is off; true when it was copied. */
  const copyCapture = useCallback(async (summary: ImageSummary): Promise<boolean> => {
    try {
      if ((await backend.prefGet<boolean>(COPY_CAPTURE_PREF)) === false) return false;
      await backend.copyFlattened(summary.docId, [], null, null);
      return true;
    } catch { return false; }
  }, [backend]);

  /** Says why a window is missing from a new screenshot: its app blocks them (macOS, Windows).
   *  `none`: the window was captured alone and there is no picture. */
  const notifyBlocked = useCallback((what: 'window' | 'area' | 'none') => {
    if (what === 'none') notify('error', 'This window blocks screenshots', 'Its app does not let other apps capture it, so there is no picture.');
    else if (what === 'window') notify('capture', 'This window blocks screenshots', 'Its app does not let other apps capture it, so it is black or missing in the picture.');
    else notify('capture', 'A window here blocks screenshots', 'Its app does not let other apps capture it, so it is black or missing in the picture.');
  }, [notify]);

  /** `hideWindow`: the window is not on screen (a capture from the menu icon); it stays hidden whatever the setting.
   *  `delay` (seconds): a timed capture. */
  const capture = useCallback((mode: CaptureMode, hideWindow = false, delay = 0) => {
    if (capturingRef.current) return;
    // Linux without a screenshot tool: how to install one
    const caps = capsRef.current;
    retryDelay.current = delay;
    if (caps?.platform === 'linux' && !caps.modes.includes(mode)) { setCaptureSetup(mode); return; }
    capturingRef.current = mode;
    void (async () => {
      try {
        if ((await backend.capturePermission()) === 'denied') { showPermission(mode); return; }
        const system = (await backend.prefGet<boolean>(SYSTEM_PICKER_PREF)) ?? false;
        setSystemTool(system || !caps?.appPicker);
        setCapturing(mode);
        const hide = hideWindow || ((await backend.prefGet<boolean>('capture.hideWindow')) ?? true);
        const shot = await backend.captureScreen(mode, hide, delay || undefined, system);
        if (!shot) return;
        const copied = await copyCapture(shot.summary);
        if (!await hostRef.current.showDocument(shot.summary, 'capture')) return;
        if (shot.blocked) notifyBlocked(shot.blocked);
        else notify('capture', 'Screenshot captured', copied ? t('Copied to the clipboard') : undefined);
      } catch (e) {
        const { code } = errorMessage(e);
        if (code === 'cancelled') return;
        if (code === 'permission_denied') showPermission(mode);
        else if (code === 'blocked') notifyBlocked('none');
        else fail('Capture failed', e);
      } finally {
        capturingRef.current = null;
        setCapturing(null);
      }
    })();
  }, [backend, copyCapture, fail, notify, notifyBlocked, showPermission]);
  const captureRef = useRef(capture); captureRef.current = capture;

  const captureWindow = useCallback(async (): Promise<ImageSummary | null> => {
    if (capturingRef.current) return null;
    capturingRef.current = 'screen';
    try {
      if ((await backend.capturePermission()) === 'denied') { showPermission('screen'); return null; }
      return await backend.captureAppWindow();
    } catch (e) {
      const { code } = errorMessage(e);
      if (code === 'permission_denied') showPermission('screen');
      else if (code !== 'cancelled') fail('Capture failed', e);
      return null;
    } finally {
      capturingRef.current = null;
    }
  }, [backend, fail, showPermission]);

  /** "Capture sized window": the sheet first (after the Screen Recording check). */
  const captureSized = useCallback(() => {
    if (capturingRef.current) return;
    void (async () => {
      try { if ((await backend.capturePermission()) === 'denied') { showPermission('window', false, true); return; } } catch { /* asked again by the capture */ }
      setSizedOpen('capture');
    })();
  }, [backend, showPermission]);

  /** "Timed capture": the sheet first. */
  const captureTimed = useCallback(() => {
    if (capturingRef.current) return;
    void backend.prefGet<boolean>(SYSTEM_PICKER_PREF).catch(() => null)
      .then((system) => setTimedOpen({ system: !capsRef.current?.appPicker || (system ?? false) }));
  }, [backend]);

  /** "Record sized window": the sheet first (after the recording tools and the Screen Recording checks). */
  const recordSized = useCallback(() => {
    if (capturingRef.current) return;
    if (capsRef.current && capsRef.current.videoModes.length === 0) { setSetup('window'); return; }
    void (async () => {
      try { if ((await backend.capturePermission()) === 'denied') { showPermission('window', true, true); return; } } catch { /* asked again by the recording */ }
      setSizedOpen('record');
    })();
  }, [backend, showPermission]);

  /** macOS refused the resize: Accessibility access is missing. */
  const askResizeAccess = useCallback(() => {
    notify('error', 'Allow window resizing', 'Allow SkitchCraft in System Settings ▸ Privacy & Security ▸ Accessibility, then try again.',
      { label: 'Open System Settings', run: () => { void backend.requestResizeAccess().catch((e) => fail('Could not open System Settings', e)); } });
  }, [backend, fail, notify]);

  const runSized = useCallback((r: SizedRecord) => {
    setSizedOpen(null);
    if (capturingRef.current) return;
    capturingRef.current = 'window';
    void (async () => {
      try {
        setCapturing('window'); setSizedRunning(true);
        const hide = (await backend.prefGet<boolean>('capture.hideWindow')) ?? true;
        const res = await backend.captureWindowAtSize(r.id, r.width, r.height, r.restore, hide);
        if (!res) return;
        const copied = await copyCapture(res.summary);
        if (!await hostRef.current.showDocument(res.summary, 'capture')) return;
        if (res.blocked) notifyBlocked('window');
        else if (res.exact) {
          notify('capture', 'Screenshot captured', copied
            ? t('{w} × {h}, copied to the clipboard', { w: r.width, h: r.height }) : `${r.width} × ${r.height}`);
        }
        else {
          notify('capture', 'The window kept another size', t('The app did not accept {w} × {h}: the picture is {aw} × {ah}.',
            { w: r.width, h: r.height, aw: res.summary.width, ah: res.summary.height }));
        }
      } catch (e) {
        const { code } = errorMessage(e);
        if (code === 'cancelled') return;
        if (code === 'permission_denied') showPermission('window', false, true);
        else if (code === 'resize_denied') askResizeAccess();
        else if (code === 'blocked') notifyBlocked('none');
        else fail('Capture failed', e);
      } finally {
        capturingRef.current = null;
        setCapturing(null); setSizedRunning(false);
      }
    })();
  }, [askResizeAccess, backend, copyCapture, fail, notify, notifyBlocked, showPermission]);

  /** Scrolling capture: the area is dragged on the app's overlays, then the app scrolls it to its end (or the user does, until Done in the panel beside it). */
  const captureScrolling = useCallback(() => {
    if (capturingRef.current) return;
    capturingRef.current = 'region';
    void (async () => {
      try {
        if ((await backend.capturePermission()) === 'denied') { showPermission('region', false, false, true); return; }
        setCapturing('region');
        const hide = (await backend.prefGet<boolean>('capture.hideWindow')) ?? true;
        const res = await backend.captureScrolling(hide);
        if (!res || !await hostRef.current.showDocument(res.summary, 'capture')) return;
        if (!res.complete) notify('capture', 'Scrolling capture stopped early', 'The picture reached its tallest size. It shows what was captured.');
        else notify('capture', 'Screenshot captured', `${res.summary.width} × ${res.summary.height}`);
      } catch (e) {
        const { code } = errorMessage(e);
        if (code === 'cancelled') return;
        if (code === 'permission_denied') showPermission('region', false, false, true);
        else fail('Capture failed', e);
      } finally {
        capturingRef.current = null;
        setCapturing(null);
      }
    })();
  }, [backend, fail, notify, showPermission]);
  const captureScrollingRef = useRef(captureScrolling); captureScrollingRef.current = captureScrolling;

  /** Screen recording: runs until stopped (the recording bar, the status below, or a capture shortcut), then opens the video.
   *  `sized`: "Record sized window", that window is made that size first. */
  const record = useCallback((mode: CaptureMode, sized?: SizedRecord) => {
    if (capturingRef.current) return;
    // tools missing (no recorder found): help install them first
    if (capsRef.current && capsRef.current.videoModes.length === 0) { setSetup(mode); return; }
    capturingRef.current = mode;
    void (async () => {
      try {
        if ((await backend.capturePermission()) === 'denied') { showPermission(mode, true, !!sized); return; }
        setRecording(mode);
        const hide = (await backend.prefGet<boolean>('capture.hideWindow')) ?? true;
        const caps = capsRef.current;
        let windowClosed = false, extrasLost = false;
        const off = await backend.onRecordState((s) => { if (s.windowClosed) windowClosed = true; if (s.extrasLost) extrasLost = true; });
        const path = await backend.recordScreen(mode, hide, loadRecordOptions(!!caps?.videoAudio, !!caps?.videoSystemAudio, !!caps?.videoHidePointer), sized).finally(off);
        if (path) {
          hostRef.current.openPaths([path]);
          // the hidden parts show in it: this matters more than why it ended
          if (extrasLost) notify('capture', 'Screen recording saved', t('The camera, the drawings and the hidden areas could not be added: the video is without them.'), hostRef.current.revealAction?.(path));
          else if (windowClosed) notify('capture', 'Screen recording saved', t('The recorded window was closed: the video was saved.'), hostRef.current.revealAction?.(path));
          else notify('capture', 'Screen recording saved', path.slice(Math.max(path.lastIndexOf('/'), path.lastIndexOf('\\')) + 1), hostRef.current.revealAction?.(path));
        }
      } catch (e) {
        const { code } = errorMessage(e);
        if (code === 'cancelled') return;
        if (code === 'permission_denied') showPermission(mode, true, !!sized);
        else if (code === 'resize_denied') askResizeAccess();
        else fail('Recording failed', e);
      } finally {
        capturingRef.current = null;
        setRecording(null);
      }
    })();
  }, [askResizeAccess, backend, fail, notify, showPermission]);
  const recordRef = useRef(record); recordRef.current = record;
  /** Reads the capabilities again (after installing the recording tools); true when recording works now. */
  const recheckRecording = useCallback(async () => {
    try {
      const c = await backend.captureCapabilities();
      capsRef.current = c; setCapabilities(c);
      return c.videoModes.length > 0;
    } catch { return false; }
  }, [backend]);

  /** Reads the capabilities again (after installing a screenshot tool); true when screenshots work now. */
  const recheckCapture = useCallback(async () => {
    try {
      const c = await backend.captureCapabilities();
      capsRef.current = c; setCapabilities(c);
      return c.modes.length > 0;
    } catch { return false; }
  }, [backend]);

  const cancelCapture = useCallback(() => { void backend.cancelCapture().catch(() => {}); }, [backend]);

  /** Clipboard image → new document. `replacing`: a picture was open and is replaced (toast with Undo). */
  const pasteDocument = useCallback((replacing: boolean) => {
    void backend.pasteImage().then(async (s) => {
      if (!s) { notify('clipboard', 'The clipboard has no image'); return; }
      const shown = await hostRef.current.showDocument(s, 'clipboard');
      if (shown && replacing) {
        notify('edit', 'Image replaced', t('{keys} to undo', { keys: displayShortcut('⌘Z', mac) }), { label: 'Undo', run: () => hostRef.current.undoReplace?.() });
      }
    }).catch((e) => fail('Paste failed', e));
  }, [backend, fail, notify, mac]);
  /** ⌘V: a layer on the open picture; else a new document (with a picture open, that replaces it, with the Undo toast). */
  // A file copied in the Finder also puts its icon on the clipboard as a picture: the files are read first, so pasting
  // one adds or opens the file itself, never its icon.
  const clipboardFiles = useCallback(() => backend.clipboardFiles().catch(() => [] as string[]), [backend]);
  const paste = useCallback(() => {
    void (async () => {
      try {
        const files = await clipboardFiles();
        if (files.length) {
          if (!(await hostRef.current.pasteFileLayers?.(files))) hostRef.current.openPaths(files);
          return;
        }
        if (await hostRef.current.pasteLayer?.()) return;
      } catch (e) { fail('Paste failed', e); return; }
      pasteDocument(hostRef.current.hasPicture?.() ?? false);
    })();
  }, [clipboardFiles, fail, pasteDocument]);
  /** ⇧⌘V: copied files are opened; else the clipboard image replaces the open picture. */
  const pasteReplace = useCallback(() => {
    void clipboardFiles().then((files) => {
      if (files.length) hostRef.current.openPaths(files);
      else pasteDocument(hostRef.current.hasPicture?.() ?? false);
    });
  }, [clipboardFiles, pasteDocument]);
  const pasteRef = useRef(paste); pasteRef.current = paste;

  /** Runs a menu id (`menu-command` of the native menu, or the Windows title bar's menus). */
  const menuCommand = useCallback((menuId: string) => {
    const h = hostRef.current;
    const id = menuCommandId(menuId);
    // Share menu: one item per system sharing service, named after it
    if (id.startsWith('share.') && id !== 'share.@desktop') { if (!h.isModalOpen()) h.share(id.slice(6)); return; }
    const textFocused = isTextField(document.activeElement as HTMLElement | null);
    // ⇧⌘V while typing (a text field or the text annotation editor): the field owns the keystroke
    if (id === 'edit.pasteReplace' && (textFocused || h.isBusy())) return;
    const a = routeMenuCommand(id, h.commands(), textFocused);
    // a dialog or sheet is open: only the text-field undo / redo of the focused field still works
    if (h.isModalOpen() && a.kind !== 'execCommand') return;
    switch (a.kind) {
      case 'execCommand': document.execCommand(a.name); break;
      case 'hostUndo': h.undo(); break;
      case 'hostRedo': h.redo(); break;
      case 'run': a.command.run(); break;
      case 'disabled': h.notify('app', a.reason); break;
      case 'open': h.openPaths([a.path]); break;
      case 'unknown': break;
    }
  }, []);
  const menuCommandRef = useRef(menuCommand); menuCommandRef.current = menuCommand;

  // ---- host events
  useEffect(() => {
    let live = true;
    const offs: (() => void)[] = [];
    const sub = (p: Promise<() => void>) => { void p.then((off) => { if (live) offs.push(off); else off(); }).catch(() => {}); };
    sub(backend.onCaptureShortcut((m, away) => { if (!modalRef.current && !hostRef.current.isModalOpen()) captureRef.current(m, away); }));
    // a record shortcut starts the recording where the user is (a full-screen app too): this window stays hidden
    sub(backend.onRecordShortcut((m) => { if (!modalRef.current && !hostRef.current.isModalOpen()) recordRef.current(m); }));
    // Listen first, then tell the host we are ready: it hands over paths that arrived (second launch, Finder) before that.
    const openFromHost = (paths: string[]) => { if (paths.length) hostRef.current.openPaths(paths); };
    sub(backend.onOpenPaths(openFromHost).then((off) => {
      if (live) void backend.uiReady().then((queued) => { if (live) openFromHost(queued); }).catch(() => {});
      return off;
    }));
    sub(backend.onRecentsChanged(refreshRecents));
    sub(backend.onMenuCommand((id) => menuCommandRef.current(id)));
    return () => { live = false; offs.forEach((f) => f()); };
  }, [backend, refreshRecents]);

  // ---- document-level clipboard events (Edit ▸ Copy / Paste with the mouse, and the browser mock)
  useEffect(() => {
    const onCopy = (e: ClipboardEvent) => {
      if (modalRef.current || hostRef.current.isModalOpen() || isTextField(document.activeElement as HTMLElement | null)) return;
      if (window.getSelection()?.toString()) return;
      e.preventDefault();
      hostRef.current.copyImage();
    };
    const onPaste = (e: ClipboardEvent) => {
      if (modalRef.current || hostRef.current.isModalOpen() || isTextField(document.activeElement as HTMLElement | null)) return;
      e.preventDefault();
      // in a browser (the online demo) the copied picture comes with the event: the mock backend pastes it
      backend.setBrowserClipboard?.([...(e.clipboardData?.files ?? [])]);
      pasteRef.current();
    };
    // Edit ▸ Cut: selected pixels are cut; anywhere else the native cut (text fields) is left alone
    const onCut = (e: ClipboardEvent) => {
      if (modalRef.current || hostRef.current.isModalOpen() || isTextField(document.activeElement as HTMLElement | null)) return;
      if (hostRef.current.cutSelection?.()) e.preventDefault();
    };
    document.addEventListener('copy', onCopy);
    document.addEventListener('paste', onPaste);
    document.addEventListener('cut', onCut);
    return () => { document.removeEventListener('copy', onCopy); document.removeEventListener('paste', onPaste); document.removeEventListener('cut', onCut); };
  }, [backend]);

  // ---- windows, recents
  const newWindow = useCallback((paths: string[] = []) => { void backend.newWindow(paths).catch((e) => fail('Could not open a new window', e)); }, [backend, fail]);
  const addRecent = useCallback((s: ImageSummary) => {
    if (s.derived) return;
    void backend.recentAdd(s.path, { fileType: s.format, width: s.width, height: s.height }).catch(() => {});
  }, [backend]);
  const clearRecents = useCallback(() => { void backend.recentClear().catch((e) => fail('Could not clear recent files', e)); }, [backend, fail]);
  const openSettings = useCallback(() => setSettingsOpen(true), []);

  const retryPermission = useCallback(async () => {
    const mode = permission?.mode;
    const p = await backend.capturePermission();
    if (p === 'denied') return false;
    setPermission(null);
    if (permission?.sized) setSizedOpen(permission.video ? 'record' : 'capture');
    else if (permission?.scroll) captureScrollingRef.current();
    else if (mode && permission?.video) recordRef.current(mode);
    else if (mode) captureRef.current(mode, false, retryDelay.current);
    return true;
  }, [backend, permission]);

  // Linux without a screenshot tool: the capture button and commands stay, and open the install help
  const captureModes = useMemo<CaptureMode[]>(() => {
    const modes = capabilities?.modes ?? [];
    return modes.length === 0 && capabilities?.platform === 'linux' ? LINUX_MODES : modes;
  }, [capabilities]);
  const ui = createElement(PlatformUI, {
    backend, capabilities, mac, capturing, systemTool, onCancelCapture: sizedRunning ? undefined : cancelCapture,
    sizedOpen, onSizedCapture: (r: SizedRecord) => {
      if (sizedOpen === 'record') { setSizedOpen(null); recordRef.current('window', r); } else runSized(r);
    }, onSizedClose: () => setSizedOpen(null),
    timedOpen: timedOpen && { modes: captureModes, picksFirst: timedOpen.system ? [] : screens > 1 ? captureModes : captureModes.filter((m) => m !== 'screen') },
    onTimedClose: () => setTimedOpen(null),
    onTimedCapture: (c: TimedChoice) => { setTimedOpen(null); captureRef.current(c.mode, false, c.delay); },
    setup: setup != null, onSetupCheckAgain: recheckRecording, onSetupClose: () => setSetup(null),
    onSetupStart: () => { const m = setup; setSetup(null); if (m) recordRef.current(m); },
    captureSetup: captureSetup != null, onCaptureSetupCheckAgain: recheckCapture, onCaptureSetupClose: () => setCaptureSetup(null),
    onCaptureSetupStart: () => {
      const m = captureSetup, modes = capsRef.current?.modes ?? [];
      setCaptureSetup(null);
      const use = m && modes.includes(m) ? m : modes[0];
      if (use) captureRef.current(use, false, retryDelay.current);
    },
    recording,
    permission, onOpenCaptureSettings: () => { void backend.openCaptureSettings().catch((e) => fail('Could not open System Settings', e)); },
    onPermissionRetry: retryPermission, onPermissionCancel: () => setPermission(null),
    settingsOpen, onCloseSettings: () => setSettingsOpen(false), onShortcuts: setShortcuts, onWheelMode: (m: WheelMode) => hostRef.current.onWheelMode?.(m),
  });

  const videoModes = useMemo<CaptureMode[]>(() => capabilities?.videoModes ?? [], [capabilities]);
  return {
    capabilities, captureModes, capture, captureTimed, captureSized, recordSized, sizedWindow: !!capabilities?.sizedWindow,
    captureScrolling: capabilities?.scrollCapture ? captureScrolling : undefined, captureWindow, videoModes, record, recordScreenAsks: screens > 1 || !!capabilities?.videoSystemPicker, capturing: capturing != null || recording != null, paste, pasteReplace, openSettings, newWindow, recents, addRecent, clearRecents, menuCommand,
    ui, modalOpen, captureShortcuts: shortcuts,
  };
}
