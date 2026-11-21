// "Recording…" status with Stop and Discard, shown in the window while a screen recording runs
// (the window is usually hidden then: the recording bar window does the same job).
import type { CaptureMode } from '../lib/types';
import { t } from '../i18n';
import { formatElapsed, useElapsed } from '../record/elapsed';
import './platform.css';
import '../record/record.css';

export function RecordStatus({ mode, onStop, onDiscard }: { mode: CaptureMode; onStop(): void; onDiscard(): void }) {
  const secs = useElapsed();
  return (
    <div className="capture-status record-status" role="status" aria-live="polite">
      <span className="record-dot" aria-hidden="true" />
      <span className="capture-text">
        <strong>{t(mode === 'region' ? 'Recording region…' : 'Recording screen…')}</strong>
        <small className="record-time">{formatElapsed(secs)}</small>
      </span>
      <button type="button" className="capture-cancel" onClick={onDiscard}>{t('Discard')}</button>
      <button type="button" className="capture-cancel record-stop" onClick={onStop}>{t('Stop')}</button>
    </div>
  );
}
