// Settings sheet (⌘,): a left list of panes (General, Capture, Shortcuts, Notifications) and the pane beside it.
import { useCallback, useEffect, useRef, useState } from 'react';
import { LANGUAGES, langPref, setLangPref, t } from '../i18n';
import { PolicyControl } from '../ui/Toasts';
import { NotifyTypeIcon } from '../ui/NotifyTypeIcon';
import { NOTIFY_TYPES, policyOf, resetPolicies, useNotifications } from '../ui/notifications';
import type { Backend } from '../lib/backend';
import { errorMessage } from '../lib/backend';
import { ICON_PLACES, iconPlace, type IconPlace } from './iconPlace';
import type { CaptureCapabilities, CaptureMode, CaptureShortcuts, ExportFormatId, ShortcutKey, ShortcutState, TraySettings } from '../lib/types';
import { CloseIcon } from '../ui/icons';
import { loadJson, saveJson } from '../ui/storage';
import { setShareModePref, shareModePref, type ShareMode } from '../lib/cloud';
import { setShareUsageOn, shareUsageOn } from '../session/shareUsage';
import { CLOUD_ENABLED } from '../lib/cloudSwitch';
import { setThemePref, themePref, type ThemePref } from '../ui/theme';
import { ShortcutList } from '../ui/ShortcutsSheet';
import { useModal } from '../ui/useModal';
import { AUTO_UPDATE_PREF } from '../support/useSupport';
import type { WheelMode } from '../ui/commands';
import { formatAccelerator, recordKey } from './accelerator';
import { SAVE_FOLDER_PREF } from '../session/saveFolder';
import { windowFollowNote } from './windowFollow';
import './platform.css';

/** Pref: copy each new screenshot to the system clipboard (absent: on). */
export const COPY_CAPTURE_PREF = 'capture.copyToClipboard';
/** Play a shutter sound when a screenshot is taken (default on). Read by the desktop app (`shutter.rs`). */
export const CAPTURE_SOUND_PREF = 'capture.sound';

/** Pref: pick what to capture with the system's tool, not on the app's overlays (absent: off). */
export const SYSTEM_PICKER_PREF = 'capture.systemPicker';

export const WHEEL_KEY = 'skitch.wheelMode';
const isWheelMode = (v: unknown): v is WheelMode => v === 'auto' || v === 'zoom' || v === 'pan';
const FORMATS: { id: ExportFormatId; label: string }[] = [
  { id: 'png', label: 'PNG' }, { id: 'jpeg', label: 'JPEG' }, { id: 'webp', label: 'WebP' }, { id: 'tiff', label: 'TIFF' }, { id: 'bmp', label: 'BMP' },
];
const KEY_LABEL: Record<ShortcutKey, string> = {
  region: 'Capture region', window: 'Capture window', screen: 'Capture screen',
  recordRegion: 'Record region…', recordWindow: 'Record a window…', recordScreen: 'Record screen',
};
const KEY_ORDER: ShortcutKey[] = ['region', 'window', 'screen', 'recordRegion', 'recordWindow', 'recordScreen'];
/** The mode of a shortcut, and whether it records a video. */
const KEY_MODE: Record<ShortcutKey, [CaptureMode, boolean]> = {
  region: ['region', false], window: ['window', false], screen: ['screen', false],
  recordRegion: ['region', true], recordWindow: ['window', true], recordScreen: ['screen', true],
};
type PaneId = 'general' | 'capture' | 'shortcuts' | 'notifications';
const PANES: { id: PaneId; label: string }[] = [
  { id: 'general', label: 'General' }, { id: 'capture', label: 'Capture' }, { id: 'shortcuts', label: 'Shortcuts' }, { id: 'notifications', label: 'Notifications' },
];
const EMPTY: CaptureShortcuts = { region: null, window: null, screen: null, recordRegion: null, recordWindow: null, recordScreen: null };

interface Props {
  backend: Backend; capabilities: CaptureCapabilities | null; mac: boolean;
  onClose(): void;
  /** The saved capture shortcuts changed (hints elsewhere update). */
  onShortcuts(s: CaptureShortcuts): void;
  /** The mouse wheel mode was saved to localStorage; App reloads it. */
  onWheelMode?(m: WheelMode): void;
}

export function SettingsSheet({ backend, capabilities, mac, onClose, onShortcuts, onWheelMode }: Props) {
  const followNote = capabilities && windowFollowNote(capabilities);
  const root = useRef<HTMLDivElement>(null);
  const [shortcuts, setShortcuts] = useState<CaptureShortcuts>(EMPTY);
  const [errors, setErrors] = useState<Partial<Record<ShortcutKey, string>>>({});
  const [recording, setRecording] = useState<ShortcutKey | null>(null);
  const recRef = useRef<ShortcutKey | null>(null); recRef.current = recording;
  const shortRef = useRef(shortcuts); shortRef.current = shortcuts;
  const [hide, setHide] = useState(true);
  const [systemPicker, setSystemPicker] = useState(false);
  const [copyCapture, setCopyCapture] = useState(true);
  const [sound, setSound] = useState(true);
  const [format, setFormat] = useState<ExportFormatId>('png');
  const [quality, setQuality] = useState(90);
  const [lossless, setLossless] = useState(false);
  const [compress, setCompress] = useState(false);
  /** The folder Save writes new pictures to (null: none, Save asks). The section is hidden where the backend has none (the browser). */
  const [saveFolder, setSaveFolder] = useState<string | null>(null);
  const [saveFolderError, setSaveFolderError] = useState<string | null>(null);
  const [wheel, setWheel] = useState<WheelMode>(() => loadJson(WHEEL_KEY, 'auto', isWheelMode));
  /** SkitchCraft Cloud: what Share link publishes by default (desktop only: the section is hidden in the browser). */
  const [shareMode, setShareMode] = useState<ShareMode>(shareModePref);
  /** The share destinations used most become buttons next to Share and come first in the export sheet. */
  const [usedFirst, setUsedFirst] = useState(shareUsageOn);
  /** null: no menu icon here (the browser demo): the section is hidden. */
  const [tray, setTray] = useState<TraySettings | null>(null);
  const [trayError, setTrayError] = useState<string | null>(null);
  /** null: this build cannot update itself (development build, or no updater key): the section is hidden. */
  const [autoUpdate, setAutoUpdate] = useState<boolean | null>(null);
  const qTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pendingQ = useRef<number | null>(null);
  const modes = capabilities?.modes ?? [];
  // the record shortcuts follow the recorder's modes (none found yet: region and screen, which open the setup help)
  const videoModes = capabilities?.videoModes ?? [];
  const shown = (k: ShortcutKey) => {
    const [m, rec] = KEY_MODE[k];
    if (!rec) return modes.includes(m);
    return capabilities != null && (videoModes.length ? videoModes.includes(m) : m !== 'window' && capabilities.platform !== 'other');
  };

  useEffect(() => {
    let live = true;
    void backend.captureShortcuts().then((s) => { if (live) setShortcuts(s.shortcuts); }).catch(() => {});
    void backend.prefGet<boolean>('capture.hideWindow').then((v) => { if (live && typeof v === 'boolean') setHide(v); }).catch(() => {});
    void backend.prefGet<boolean>(SYSTEM_PICKER_PREF).then((v) => { if (live && typeof v === 'boolean') setSystemPicker(v); }).catch(() => {});
    void backend.prefGet<boolean>(COPY_CAPTURE_PREF).then((v) => { if (live && typeof v === 'boolean') setCopyCapture(v); }).catch(() => {});
    void backend.prefGet<boolean>(CAPTURE_SOUND_PREF).then((v) => { if (live && typeof v === 'boolean') setSound(v); }).catch(() => {});
    void backend.prefGet<ExportFormatId>('export.format').then((v) => { if (live && FORMATS.some((f) => f.id === v)) setFormat(v!); }).catch(() => {});
    void backend.prefGet<number>('export.quality').then((v) => { if (live && typeof v === 'number') setQuality(Math.min(100, Math.max(1, Math.round(v)))); }).catch(() => {});
    void backend.prefGet<boolean>('export.webpLossless').then((v) => { if (live && typeof v === 'boolean') setLossless(v); }).catch(() => {});
    void backend.prefGet<boolean>('export.pngCompress').then((v) => { if (live && typeof v === 'boolean') setCompress(v); }).catch(() => {});
    void backend.prefGet<string>(SAVE_FOLDER_PREF).then((v) => { if (live && typeof v === 'string' && v.trim()) setSaveFolder(v); }).catch(() => {});
    void backend.traySettings().then((s) => { if (live) setTray(s); }).catch(() => {});
    void backend.updateSupported().then(async (ok) => {
      if (!ok) return;
      const v = await backend.prefGet<boolean>(AUTO_UPDATE_PREF).catch(() => null);
      if (live) setAutoUpdate(v !== false);
    }).catch(() => {});
    return () => {
      live = false;
      // flush a pending quality change instead of dropping it
      if (qTimer.current) { clearTimeout(qTimer.current); qTimer.current = null; if (pendingQ.current != null) void backend.prefSet('export.quality', pendingQ.current).catch(() => {}); }
    };
  }, [backend]);

  const apply = useCallback(async (next: CaptureShortcuts, changed: ShortcutKey) => {
    setShortcuts(next);
    setErrors((e) => ({ ...e, [changed]: undefined }));
    // the same accelerator twice would fail in the OS; say so here
    const acc = next[changed];
    const clash = acc ? KEY_ORDER.find((m) => m !== changed && next[m]?.toLowerCase() === acc.toLowerCase()) : undefined;
    if (clash) { setErrors((e) => ({ ...e, [changed]: `Already used by “${KEY_LABEL[clash]}”` })); return; }
    try {
      const st: ShortcutState = await backend.setCaptureShortcuts(next);
      const errs: Partial<Record<ShortcutKey, string>> = {};
      for (const er of st.errors) errs[er.key] = er.message;
      setErrors(errs);
      onShortcuts(st.shortcuts);
    } catch (e) {
      setErrors((x) => ({ ...x, [changed]: errorMessage(e).message }));
    }
  }, [backend, onShortcuts]);

  const onKey = (e: KeyboardEvent): boolean => {
    const mode = recRef.current; if (!mode) return false;
    const r = recordKey(e, mac);
    if (r.kind === 'wait') return true;
    if (r.kind === 'invalid') { setErrors((x) => ({ ...x, [mode]: r.message })); return true; }
    setRecording(null);
    if (r.kind === 'set') void apply({ ...shortRef.current, [mode]: r.accelerator }, mode);
    else if (r.kind === 'clear') void apply({ ...shortRef.current, [mode]: null }, mode);
    return true;
  };
  // Esc stops a running recording first; only then does it close the sheet
  useModal(root, () => { if (recRef.current) setRecording(null); else onClose(); }, onKey);

  const setSystemPickerPref = (v: boolean) => { setSystemPicker(v); void backend.prefSet(SYSTEM_PICKER_PREF, v).catch(() => {}); };
  const setHidePref = (v: boolean) => { setHide(v); void backend.prefSet('capture.hideWindow', v).catch(() => {}); };
  const setCopyCapturePref = (v: boolean) => { setCopyCapture(v); void backend.prefSet(COPY_CAPTURE_PREF, v).catch(() => {}); };
  const setSoundPref = (v: boolean) => { setSound(v); void backend.prefSet(CAPTURE_SOUND_PREF, v).catch(() => {}); };
  const setFormatPref = (f: ExportFormatId) => { setFormat(f); void backend.prefSet('export.format', f).catch(() => {}); };
  const setQualityPref = (q: number) => {
    setQuality(q);
    if (qTimer.current) clearTimeout(qTimer.current);
    pendingQ.current = q;
    qTimer.current = setTimeout(() => { qTimer.current = null; void backend.prefSet('export.quality', q).catch(() => {}); }, 250);
  };
  const setLosslessPref = (v: boolean) => { setLossless(v); void backend.prefSet('export.webpLossless', v).catch(() => {}); };
  const setCompressPref = (v: boolean) => { setCompress(v); void backend.prefSet('export.pngCompress', v).catch(() => {}); };
  const storeSaveFolder = async (path: string | null) => {
    setSaveFolderError(null);
    try { await backend.setSaveFolder?.(path); setSaveFolder(path); }
    catch (e) { setSaveFolderError(t('Could not change the save folder: {reason}', { reason: errorMessage(e).message })); }
  };
  const chooseSaveFolder = async () => {
    setSaveFolderError(null);
    try { const picked = await backend.pickFolder(); if (picked) await storeSaveFolder(picked); }
    catch (e) { setSaveFolderError(t('Could not change the save folder: {reason}', { reason: errorMessage(e).message })); }
  };
  const setAutoUpdatePref = (v: boolean) => { setAutoUpdate(v); void backend.prefSet(AUTO_UPDATE_PREF, v).catch(() => {}); };
  const setTrayPref = (change: Partial<TraySettings>) => {
    if (!tray) return;
    const next = { ...tray, ...change };
    setTray(next); setTrayError(null);
    backend.setTraySettings(next).then(setTray).catch((e) => {
      setTrayError(t('Could not change the launch at login: {reason}', { reason: errorMessage(e).message }));
      void backend.traySettings().then((s) => { if (s) setTray(s); }).catch(() => {});
    });
  };
  const platform = capabilities?.platform;
  const setWheelPref = (m: WheelMode) => { setWheel(m); saveJson(WHEEL_KEY, m); onWheelMode?.(m); };
  const lossy = format === 'jpeg' || (format === 'webp' && !lossless);
  const [theme, setTheme] = useState<ThemePref>(themePref);
  const [lang, setLang] = useState(langPref);
  const [pane, setPane] = useState<PaneId>('general');
  /** Arrow keys move between the panes (roving tabindex): the tab list is one Tab stop. */
  const onNavKey = (e: React.KeyboardEvent) => {
    const step = e.key === 'ArrowDown' || e.key === 'ArrowRight' ? 1 : e.key === 'ArrowUp' || e.key === 'ArrowLeft' ? -1 : 0;
    const edge = e.key === 'Home' ? 0 : e.key === 'End' ? PANES.length - 1 : -1;
    if (!step && edge < 0) return;
    e.preventDefault();
    const at = PANES.findIndex((p) => p.id === pane);
    const next = PANES[edge >= 0 ? edge : (at + step + PANES.length) % PANES.length].id;
    setPane(next);
    requestAnimationFrame(() => document.getElementById(`set-tab-${next}`)?.focus());
  };

  return (
    <div className="overlay" onPointerDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div ref={root} className="sheet settings" role="dialog" aria-modal="true" aria-label={t('Settings')}>
        <header className="sheet-head">
          <h2>{t('Settings')}</h2>
          <button type="button" className="icon-btn small" onClick={onClose} aria-label={t('Close')} autoFocus><CloseIcon /></button>
        </header>
        <div className="sheet-body">
          <div className="set-nav" role="tablist" aria-orientation="vertical" aria-label={t('Settings')} onKeyDown={onNavKey}>
            {PANES.map((p) => (
              <button key={p.id} type="button" role="tab" id={`set-tab-${p.id}`} aria-selected={pane === p.id} aria-controls="set-pane" tabIndex={pane === p.id ? 0 : -1}
                className="set-tab" onClick={() => setPane(p.id)}>{t(p.label)}</button>
            ))}
          </div>
          <div className="set-pane" id="set-pane" role="tabpanel" aria-labelledby={`set-tab-${pane}`} tabIndex={0}>
            {pane === 'general' && (<>
          <section aria-labelledby="set-theme">
            <h3 id="set-theme">{t('Appearance')}</h3>
            <div className="set-seg" role="radiogroup" aria-label={t('Appearance')}>
              {(['system', 'light', 'dark'] as const).map((m) => (
                <button key={m} type="button" role="radio" aria-checked={theme === m} className="seg-btn" onClick={() => { setTheme(m); setThemePref(m); }}>{t(m === 'system' ? 'Match system' : m === 'light' ? 'Light' : 'Dark')}</button>
              ))}
            </div>
          </section>

          <section aria-labelledby="set-lang">
            <h3 id="set-lang">{t('Language')}</h3>
            <select className="set-select lang" value={lang} aria-label={t('Language')} onChange={(e) => { setLang(e.target.value); setLangPref(e.target.value); }}>
              <option value="system">{t('Match system')}</option>
              {LANGUAGES.map((l) => <option key={l.code} value={l.code}>{l.name}</option>)}
            </select>
          </section>

          <section aria-labelledby="set-wheel">
            <h3 id="set-wheel">{t('Mouse wheel')}</h3>
            <div className="set-seg" role="radiogroup" aria-label={t('Mouse wheel mode')}>
              {(['auto', 'zoom', 'pan'] as const).map((m) => (
                <button key={m} type="button" role="radio" aria-checked={wheel === m} className="seg-btn" onClick={() => setWheelPref(m)}>{t(m === 'auto' ? 'Auto' : m === 'zoom' ? 'Zoom' : 'Pan')}</button>
              ))}
            </div>
            <p className="set-note">{t('Auto tells a mouse wheel (zoom) from a trackpad (pan).')}</p>
          </section>
          <section aria-labelledby="set-export">
            <h3 id="set-export">{t('Export defaults')}</h3>
            <div className="set-row inline">
              <label className="set-label" htmlFor="set-format">{t('Format')}</label>
              <select id="set-format" className="set-select" value={format} onChange={(e) => setFormatPref(e.target.value as ExportFormatId)}>
                {FORMATS.map((f) => <option key={f.id} value={f.id}>{t(f.label)}</option>)}
              </select>
            </div>
            <div className="set-row inline">
              <label className="set-label" htmlFor="set-quality">{t('Quality')}</label>
              <div className="set-control quality">
                <input id="set-quality" type="range" min={1} max={100} value={quality} disabled={!lossy} onChange={(e) => setQualityPref(+e.target.value)} />
                <output htmlFor="set-quality">{quality}</output>
              </div>
            </div>
            <label className="set-check"><input type="checkbox" checked={lossless} onChange={(e) => setLosslessPref(e.target.checked)} />{t('WebP lossless')}</label>
            <label className="set-check"><input type="checkbox" checked={compress} onChange={(e) => setCompressPref(e.target.checked)} />{t('Compress PNG (at most 256 colors)')}</label>
            <p className="set-note">{t('Quality applies to JPEG and lossy WebP. The export sheet starts from these values.')}</p>
            <label className="set-check"><input type="checkbox" checked={usedFirst} onChange={(e) => { setUsedFirst(e.target.checked); setShareUsageOn(e.target.checked); }} />{t('Put my most used share destinations first')}</label>
            <p className="set-note">{t('They become buttons next to Share and come first in the export sheet. The counts stay on this device.')}</p>
          </section>
          {backend.setSaveFolder && (
          <section aria-labelledby="set-save-folder">
            <h3 id="set-save-folder">{t('Save folder')}</h3>
            <div className="set-folder">
              <span id="set-save-folder-path" className={saveFolder ? 'set-folder-path' : 'set-folder-path none'} title={saveFolder ?? undefined}>
                {saveFolder ? <bdi>{saveFolder}</bdi> : t('No folder: Save asks where to save')}
              </span>
              <button type="button" className="set-reset" aria-describedby="set-save-folder-path" onClick={() => void chooseSaveFolder()}>{t('Choose a folder…')}</button>
              {saveFolder && <button type="button" className="set-reset" aria-describedby="set-save-folder-path" onClick={() => void storeSaveFolder(null)}>{t('Clear')}</button>}
            </div>
            {saveFolderError && <p className="set-error" role="alert">{saveFolderError}</p>}
            <p className="set-note">{t('{keys} saves a new picture, such as a screenshot, in this folder without asking, under a name that is not taken. Save As opens in this folder. A picture opened from a file is saved to its own file.', { keys: mac ? '⌘S' : 'Ctrl+S' })}</p>
          </section>
          )}
          {CLOUD_ENABLED && backend.cloudPublish && (
          <section aria-labelledby="set-share">
            <h3 id="set-share">{t('Share link')}</h3>
            <div className="set-seg" role="radiogroup" aria-label={t('Default share mode')}>
              {(['picture', 'full'] as const).map((m) => (
                <button key={m} type="button" role="radio" aria-checked={shareMode === m} className="seg-btn" onClick={() => { setShareMode(m); setShareModePref(m); }}>{t(m === 'picture' ? 'Picture only' : 'Editable copy')}</button>
              ))}
            </div>
            <p className="set-note">{t('The editable copy is private to you: open the drawing again with its annotations, on any device. Redactions are burned into it first. The export sheet can pick the other mode for one share.')}</p>
          </section>
          )}
          {tray && (
          <section aria-labelledby="set-background">
            <h3 id="set-background">{t('Icon and startup')}</h3>
            {mac ? (<>
              <div className="set-row inline">
                <label className="set-label" htmlFor="set-icons">{t('Show the icon in')}</label>
                <select id="set-icons" className="set-select" value={iconPlace(tray)}
                  onChange={(e) => setTrayPref(ICON_PLACES[e.target.value as IconPlace])}>
                  <option value="both">{t('The menu bar and the Dock')}</option>
                  <option value="menuBar">{t('The menu bar only')}</option>
                  <option value="dock">{t('The Dock only')}</option>
                  <option value="none">{t('Neither')}</option>
                </select>
              </div>
              {!tray.dock && <p className="set-note">{t('The Dock icon still shows while a window is open, for the app menu.')}</p>}
              {!tray.tray && !tray.dock && <p className="set-note">{t('Use the global shortcuts, or open SkitchCraft again from the Finder, to show a window.')}</p>}
            </>) : (
            <label className="set-check"><input type="checkbox" checked={tray.tray} onChange={(e) => setTrayPref({ tray: e.target.checked })} />
              {t(platform === 'windows' ? 'Show the icon in the notification area' : 'Show the icon in the system tray')}</label>
            )}
            <p className="set-note">{t('Its menu starts a capture or a recording from any app.')}{platform === 'linux' && <> {t('On GNOME, the icon needs the AppIndicator extension.')}</>}</p>
            <label className="set-check"><input type="checkbox" checked={tray.background} onChange={(e) => setTrayPref({ background: e.target.checked })} />
              {t(mac && tray.tray ? 'Keep running in the menu bar when all windows are closed'
                : mac && tray.dock ? 'Keep running in the Dock when all windows are closed'
                : 'Keep running in the background when all windows are closed')}</label>
            {mac && tray.dock && tray.tray && <p className="set-note">{t('The Dock icon is hidden until a window opens.')}</p>}
            {tray.loginSupported && (<>
              <label className="set-check"><input type="checkbox" checked={tray.launchAtLogin} onChange={(e) => setTrayPref({ launchAtLogin: e.target.checked })} />{t('Open at login')}</label>
              <p className="set-note">{t('When it keeps running in the background, it starts without a window.')}</p>
            </>)}
            {trayError && <p className="set-error" role="alert">{trayError}</p>}
          </section>
          )}
          {autoUpdate !== null && (
          <section aria-labelledby="set-updates">
            <h3 id="set-updates">{t('Updates')}</h3>
            <label className="set-check"><input type="checkbox" checked={autoUpdate} onChange={(e) => setAutoUpdatePref(e.target.checked)} />{t('Check for updates automatically')}</label>
            <p className="set-note">{t('Once a day, SkitchCraft asks skitchcraft.com for a newer version. Nothing about you or your files is sent.')}</p>
          </section>
          )}
            </>)}
            {pane === 'capture' && (<>
          <section aria-labelledby="set-capture">
            <h3 id="set-capture">{t('Capture')}</h3>
            {modes.length === 0 && <p className="set-note">{t('Screen capture is not available on this system.')}</p>}
            {KEY_ORDER.filter(shown).map((m) => (
              <div key={m} className="set-row">
                <span className="set-label" id={`rec-${m}`}>{t(KEY_LABEL[m])}</span>
                <div className="set-control rec-wrap">
                  <button type="button" id={`rec-${m}-key`} className={`recorder${recording === m ? ' recording' : ''}`} aria-labelledby={`rec-${m} rec-${m}-key`}
                    aria-pressed={recording === m} data-testid={`recorder-${m}`}
                    onClick={() => setRecording(recording === m ? null : m)} onBlur={() => { if (recRef.current === m) setRecording(null); }}>
                    {recording === m ? t('Press a shortcut…') : shortcuts[m] ? formatAccelerator(shortcuts[m], mac) : t('Not set')}
                  </button>
                  {shortcuts[m] && recording !== m && (
                    <button type="button" className="rec-clear" aria-label={t('Clear {name} shortcut', { name: t(KEY_LABEL[m]) })} title={t('Clear')} onClick={() => void apply({ ...shortcuts, [m]: null }, m)}><CloseIcon /></button>
                  )}
                </div>
                {errors[m] && <p className="set-error" role="alert">{errors[m]}</p>}
              </div>
            ))}
            {modes.length > 0 && <p className="set-note">{t('Click a field, then press a combination. Esc cancels, ⌫ clears. These shortcuts work from any app.')}</p>}
            <label className="set-check"><input type="checkbox" checked={hide} onChange={(e) => setHidePref(e.target.checked)} />{t('Hide this window while capturing')}</label>
            <label className="set-check"><input type="checkbox" checked={copyCapture} onChange={(e) => setCopyCapturePref(e.target.checked)} />{t('Copy each screenshot to the clipboard')}</label>
            {/* 'other': the browser, which plays none */}
            {modes.length > 0 && capabilities?.platform !== 'other' && (
              <label className="set-check"><input type="checkbox" checked={sound} onChange={(e) => setSoundPref(e.target.checked)} />{t('Play a sound when a screenshot is taken')}</label>
            )}
            {capabilities?.appPicker && (
              <label className="set-check"><input type="checkbox" checked={systemPicker} onChange={(e) => setSystemPickerPref(e.target.checked)} />{t('Choose what to capture with the system’s own tool')}</label>
            )}
            {(capabilities?.notes ?? []).map((n) => <p key={n} className="set-note">{n}</p>)}
            {followNote && <p className="set-note">{t(followNote)}</p>}
          </section>
            </>)}
            {pane === 'shortcuts' && <ShortcutList mac={mac} captureShortcuts={shortcuts} />}
            {pane === 'notifications' && <NotificationSettings />}
          </div>
        </div>
      </div>
    </div>
  );
}

/** Every type of notification, always listed, each with its own Show / Mute / Hide. */
function NotificationSettings() {
  useNotifications();
  const changed = NOTIFY_TYPES.some((i) => policyOf(i.id) !== i.defaultPolicy);
  return (
    <section aria-labelledby="set-notifications">
      <h3 id="set-notifications">{t('Notifications')}</h3>
      {NOTIFY_TYPES.map((i) => (
        <div key={i.id} className="set-notify">
          <span className="notif-ico"><NotifyTypeIcon type={i.id} /></span>
          <span className="set-notify-text"><span className="set-label">{t(i.label)}</span><small>{t(i.description)}</small></span>
          <PolicyControl type={i.id} />
        </div>
      ))}
      <p className="set-note">{t('Show: a notification appears. Mute: it only goes to the notification center. Hide: it is dropped.')}</p>
      <button type="button" className="set-reset" disabled={!changed} onClick={resetPolicies}>{t('Reset to defaults')}</button>
    </section>
  );
}
