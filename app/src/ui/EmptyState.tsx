import { useState } from 'react';
import type { CaptureMode, CaptureShortcuts, RecoverySession } from '../lib/types';
import { t } from '../i18n';
import { displayShortcut } from '../lib/shortcuts';
import { formatAccelerator } from '../platform/accelerator';
import { baseName, unsavedDetail, unsavedLabel } from './commands';
import { OpenIcon } from './icons';
import { loadJson, saveJson } from './storage';
import appIcon from '../assets/app-icon.png';
import { CaptureIcon, NewDocIcon, PasteIcon, ScreenCaptureIcon, WindowCaptureIcon } from './platformIcons';

interface Props {
  mac: boolean; recent: string[]; onOpenImage(): void; onOpenPath(path: string): void;
  captureModes?: CaptureMode[]; onCapture?(mode: CaptureMode): void; onPaste?(): void;
  /** A blank white page to draw on (no shortcut: ⌘N opens a new window). */
  onNew?(): void;
  /** Configured global capture shortcuts (Tauri accelerators), shown on the capture buttons. */
  captureShortcuts?: CaptureShortcuts;
  /** Unsaved work left by a previous run (crash or forced quit): offered at the top of the recent files, never as a prompt. */
  unsaved?: RecoverySession[]; unsavedBusy?: boolean; onRestoreUnsaved?(id: string | null): void; onDiscardUnsaved?(id: string): void;
  /** The image left open when the app last quit: offered first among the recent files (the app starts blank). */
  lastOpen?: LastOpen | null; onReopenLast?(): void;
}

/** What the start screen shows of the image left open at the last quit. */
export interface LastOpen { path: string; annotations: number; page?: number }

const CAPTURE_BUTTONS = [
  { mode: 'region', label: 'Region', icon: CaptureIcon }, { mode: 'window', label: 'Window', icon: WindowCaptureIcon }, { mode: 'screen', label: 'Screen', icon: ScreenCaptureIcon },
] as const;

/** Whether the start screen buttons show their keyboard shortcut (per-viewer preference). */
export const SHOW_KEYS_KEY = 'skitch.emptyShowShortcuts';
const isBool = (v: unknown): v is boolean => typeof v === 'boolean';

export function EmptyState({ mac, recent, onOpenImage, onOpenPath, captureModes = [], onCapture, onPaste, onNew, captureShortcuts, unsaved = [], unsavedBusy = false, onRestoreUnsaved, onDiscardUnsaved, lastOpen, onReopenLast }: Props) {
  const [showKeys, setShowKeys] = useState(() => loadJson(SHOW_KEYS_KEY, true, isBool));
  const toggleKeys = (v: boolean) => { setShowKeys(v); saveJson(SHOW_KEYS_KEY, v); };
  /** Shortcut badge on a button; also in its tooltip so it stays discoverable when badges are hidden. */
  const key = (s: string) => (showKeys && s ? <kbd>{s}</kbd> : null);
  const tip = (label: string, s: string) => (s ? `${label} (${s})` : label);
  const openKeys = displayShortcut('⌘O', mac), pasteKeys = displayShortcut('⌘V', mac);
  const captures = onCapture ? CAPTURE_BUTTONS.filter((b) => captureModes.includes(b.mode)) : [];
  // Picking up where the last run stopped is a choice in the recent files, never automatic or a prompt:
  // unsaved work first, then the image that was open (unless that unsaved work already brings it back), then the rest.
  const resume = onRestoreUnsaved ? unsaved : [];
  const last = lastOpen && onReopenLast && !resume.some((s) => s.items.some((i) => i.sourcePath === lastOpen.path)) ? lastOpen : null;
  const plain = recent.filter((p) => p !== last?.path).slice(0, Math.max(2, 5 - (last ? 1 : 0) - resume.length));
  const lastDetail = last ? [
    t('Open when you quit'),
    ...(last.page != null ? [t('Page {n}', { n: last.page + 1 })] : []),
    ...(last.annotations ? [t(last.annotations === 1 ? '{n} annotation' : '{n} annotations', { n: last.annotations })] : []),
  ].join(' · ') : '';
  return (
    <div className="empty-state">
      <div className="empty-card">
        <img className="empty-logo" src={appIcon} alt="" draggable={false} />
        <p className="empty-brand">{t('SkitchCraft')}</p>
        {/* Brand tagline: stays in English in every language, like the product name. */}
        <p className="empty-slogan">Capture. Annotate. Share.</p>
        <h1>{t('Drop an image to start')}</h1>
        <div className="empty-actions">
          <button type="button" className="primary" title={tip(t('Open'), openKeys)} onClick={onOpenImage}><OpenIcon />{t('Open')}{key(openKeys)}</button>
          {onNew && <button type="button" title={t('New')} onClick={onNew}><NewDocIcon />{t('New')}</button>}
          {onPaste && <button type="button" title={tip(t('Paste'), pasteKeys)} onClick={onPaste}><PasteIcon />{t('Paste')}{key(pasteKeys)}</button>}
        </div>
        {captures.length > 0 && (
          <div className="empty-actions empty-capture" role="group" aria-label={t('Capture')}>
            <span className="empty-row-label">{t('Capture')}</span>
            {captures.map((b) => {
              const keys = formatAccelerator(captureShortcuts?.[b.mode], mac);
              return <button key={b.mode} type="button" title={tip(t(b.label), keys)} onClick={() => onCapture!(b.mode)}><b.icon />{t(b.label)}{key(keys)}</button>;
            })}
          </div>
        )}
        {(resume.length > 0 || last || plain.length > 0) && (
          <section aria-label={t('Recent files')} className="empty-recent">
            <h2>{t('Recent')}</h2>
            <ul>
              {resume.map((s) => (
                <li key={s.id} className="empty-resume">
                  <button type="button" disabled={unsavedBusy} title={s.items.map((i) => i.sourcePath ?? i.fileName).join('\n')} onClick={() => onRestoreUnsaved!(s.id)}>
                    <span className="name">{unsavedLabel(s)}</span><span className="meta">{t('Unsaved changes')} · {unsavedDetail(s)}</span>
                  </button>
                  {onDiscardUnsaved && (
                    <button type="button" className="empty-forget" disabled={unsavedBusy} aria-label={t('Discard unsaved changes')} title={t('Discard unsaved changes')}
                      onClick={() => onDiscardUnsaved(s.id)}>×</button>
                  )}
                </li>
              ))}
              {last && (
                <li className="empty-resume">
                  <button type="button" title={last.path} onClick={onReopenLast}>
                    <span className="name">{baseName(last.path)}</span><span className="meta">{lastDetail}</span>
                  </button>
                </li>
              )}
              {plain.map((p) => <li key={p}><button type="button" title={p} onClick={() => onOpenPath(p)}>{baseName(p)}</button></li>)}
            </ul>
          </section>
        )}
      </div>
      <label className="empty-keys-toggle">
        <input type="checkbox" checked={showKeys} onChange={(e) => toggleKeys(e.target.checked)} />
        {t('Show shortcuts on buttons')}
      </label>
    </div>
  );
}
