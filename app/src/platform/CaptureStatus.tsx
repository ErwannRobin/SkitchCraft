// Small "Capturing…" status with Cancel, shown while a capture runs.
import type { CaptureMode } from '../lib/types';
import './platform.css';
import { t } from '../i18n';

const TITLE: Record<CaptureMode, string> = { region: 'Capturing region…', window: 'Capturing window…', screen: 'Capturing screen…' };

/** `onCancel` absent: no Cancel button (the capture cannot be stopped). */
export function CaptureStatus({ mode, snippingHint, onCancel }: { mode: CaptureMode; snippingHint: boolean; onCancel?(): void }) {
  return (
    <div className="capture-status" role="status" aria-live="polite">
      <span className="capture-spinner" aria-hidden="true" />
      <span className="capture-text">
        <strong>{t(TITLE[mode])}</strong>
        {snippingHint && <small>{t('Use the Snipping overlay to pick a window or region')}</small>}
      </span>
      {onCancel && <button type="button" className="capture-cancel" onClick={onCancel}>{t('Cancel')}</button>}
    </div>
  );
}
