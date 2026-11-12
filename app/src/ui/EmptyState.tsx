import type { CaptureMode, RecoverySession } from '../lib/types';
import { t } from '../i18n';
import { displayShortcut } from '../lib/shortcuts';
import { baseName, unsavedDetail, unsavedLabel } from './commands';
import appIcon from '../assets/app-icon.png';
import { CaptureIcon, PasteIcon, ScreenCaptureIcon, WindowCaptureIcon } from './platformIcons';

interface Props {
  mac: boolean; recent: string[]; onOpenImage(): void; onOpenPath(path: string): void; onPalette(): void;
  // P0 completion; optional until wired
  captureModes?: CaptureMode[]; onCapture?(mode: CaptureMode): void; onPaste?(): void;
  /** Unsaved work left by a previous run (crash or forced quit): suggested here instead of a startup prompt. */
  unsaved?: RecoverySession[]; unsavedBusy?: boolean; onRestoreUnsaved?(id: string | null): void; onDiscardUnsaved?(): void;
}

const CAPTURE_BUTTONS = [
  { mode: 'region', label: 'Capture region', icon: CaptureIcon }, { mode: 'window', label: 'Capture window', icon: WindowCaptureIcon }, { mode: 'screen', label: 'Capture screen', icon: ScreenCaptureIcon },
] as const;

export function EmptyState({ mac, recent, onOpenImage, onOpenPath, onPalette, captureModes = [], onCapture, onPaste, unsaved = [], unsavedBusy = false, onRestoreUnsaved, onDiscardUnsaved }: Props) {
  const k = (s: string) => <kbd>{displayShortcut(s, mac)}</kbd>;
  return (
    <div className="empty-state">
      <div className="empty-card">
        <img className="empty-logo" src={appIcon} alt="" draggable={false} />
        <p className="empty-brand">{t('SkitchCraft')}</p>
        {/* Brand tagline: stays in English in every language, like the product name. */}
        <p className="empty-slogan">Annotate. Capture. Share.</p>
        <h1>{t('Drop an image to start')}</h1>
        <p className="hint">Drag a file or folder here, or press {k('⌘O')} to open one.</p>
        <div className="empty-actions">
          <button type="button" className="primary" onClick={onOpenImage}>{t('Open image…')}</button>
          <button type="button" onClick={onPalette}>Command palette {k('⌘K')}</button>
        </div>
        {((captureModes.length > 0 && onCapture) || onPaste) && (
          <div className="empty-capture" role="group" aria-label={t('Capture and paste')}>
            {onCapture && CAPTURE_BUTTONS.filter((b) => captureModes.includes(b.mode)).map((b) => (
              <button key={b.mode} type="button" onClick={() => onCapture(b.mode)}><b.icon />{t(b.label)}</button>
            ))}
            {onPaste && <button type="button" onClick={onPaste} title={`Paste (${displayShortcut('⌘V', mac)})`}><PasteIcon />{t('Paste from clipboard')}</button>}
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
        <p className="hint keys">{k('V')} select · {k('A')} arrow · {k('T')} text · {k('R')} shape · {k('E')} stickers · {k('/')} all shortcuts</p>
      </div>
    </div>
  );
}
