import { useState } from 'react';
import type { CaptureMode, CaptureShortcuts, RecoverySession } from '../lib/types';
import { t } from '../i18n';
import { displayShortcut } from '../lib/shortcuts';
import { formatAccelerator } from '../platform/accelerator';
import { baseName, unsavedDetail, unsavedLabel } from './commands';
import { OpenIcon } from './icons';
import { loadJson, saveJson } from './storage';
import appIcon from '../assets/app-icon.png';
import { CaptureIcon, PasteIcon, ScreenCaptureIcon, WindowCaptureIcon } from './platformIcons';

interface Props {
  mac: boolean; recent: string[]; onOpenImage(): void; onOpenPath(path: string): void;
  captureModes?: CaptureMode[]; onCapture?(mode: CaptureMode): void; onPaste?(): void;
  /** Configured global capture shortcuts (Tauri accelerators), shown on the capture buttons. */
  captureShortcuts?: CaptureShortcuts;
  /** Unsaved work left by a previous run (crash or forced quit): suggested here instead of a startup prompt. */
  unsaved?: RecoverySession[]; unsavedBusy?: boolean; onRestoreUnsaved?(id: string | null): void; onDiscardUnsaved?(): void;
}

const CAPTURE_BUTTONS = [
  { mode: 'region', label: 'Region', icon: CaptureIcon }, { mode: 'window', label: 'Window', icon: WindowCaptureIcon }, { mode: 'screen', label: 'Screen', icon: ScreenCaptureIcon },
] as const;

/** Whether the start screen buttons show their keyboard shortcut (per-viewer preference). */
export const SHOW_KEYS_KEY = 'skitch.emptyShowShortcuts';
const isBool = (v: unknown): v is boolean => typeof v === 'boolean';

export function EmptyState({ mac, recent, onOpenImage, onOpenPath, captureModes = [], onCapture, onPaste, captureShortcuts, unsaved = [], unsavedBusy = false, onRestoreUnsaved, onDiscardUnsaved }: Props) {
  const [showKeys, setShowKeys] = useState(() => loadJson(SHOW_KEYS_KEY, true, isBool));
  const toggleKeys = (v: boolean) => { setShowKeys(v); saveJson(SHOW_KEYS_KEY, v); };
  /** Shortcut badge on a button; also in its tooltip so it stays discoverable when badges are hidden. */
  const key = (s: string) => (showKeys && s ? <kbd>{s}</kbd> : null);
  const tip = (label: string, s: string) => (s ? `${label} (${s})` : label);
  const openKeys = displayShortcut('⌘O', mac), pasteKeys = displayShortcut('⌘V', mac);
  const captures = onCapture ? CAPTURE_BUTTONS.filter((b) => captureModes.includes(b.mode)) : [];
  return (
    <div className="empty-state">
      <div className="empty-card">
        <img className="empty-logo" src={appIcon} alt="" draggable={false} />
        <p className="empty-brand">{t('SkitchCraft')}</p>
        {/* Brand tagline: stays in English in every language, like the product name. */}
        <p className="empty-slogan">Annotate. Capture. Share.</p>
        <h1>{t('Drop an image to start')}</h1>
        <div className="empty-actions">
          <button type="button" className="primary" title={tip(t('Open'), openKeys)} onClick={onOpenImage}><OpenIcon />{t('Open')}{key(openKeys)}</button>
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
        {unsaved.length > 0 && onRestoreUnsaved && (
          <section aria-label={t('Unsaved work')} className="empty-recent empty-unsaved">
            <div className="empty-unsaved-head">
              <h2>{t('Unsaved work')}</h2>
              {unsaved.length > 1 && <button type="button" className="link" disabled={unsavedBusy} onClick={() => onRestoreUnsaved(null)}>{t('Restore all')}</button>}
              {onDiscardUnsaved && <button type="button" className="link danger" disabled={unsavedBusy} title={t('Discard unsaved work from last session')} onClick={onDiscardUnsaved}>{t('Discard')}</button>}
            </div>
            <ul>{unsaved.map((s) => (
              <li key={s.id}>
                <button type="button" disabled={unsavedBusy} title={s.items.map((i) => i.sourcePath ?? i.fileName).join('\n')} onClick={() => onRestoreUnsaved(s.id)}>
                  <span className="name">{unsavedLabel(s)}</span><span className="meta">{unsavedDetail(s)}</span>
                </button>
              </li>
            ))}</ul>
          </section>
        )}
        {recent.length > 0 && (
          <section aria-label={t('Recent files')} className="empty-recent">
            <h2>{t('Recent')}</h2>
            <ul>{recent.slice(0, 5).map((p) => <li key={p}><button type="button" title={p} onClick={() => onOpenPath(p)}>{baseName(p)}</button></li>)}</ul>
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
