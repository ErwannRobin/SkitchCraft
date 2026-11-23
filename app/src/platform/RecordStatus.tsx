// "Recording…" status with Pause / Resume, Discard and Stop, shown in the window while a screen recording runs
// (the window is usually hidden then: the recording bar window does the same job).
import type { Backend } from '../lib/backend';
import type { CaptureMode } from '../lib/types';
import { t } from '../i18n';
import { formatElapsed } from '../record/elapsed';
import { useRecording } from '../record/useRecording';
import './platform.css';
import '../record/record.css';

export function RecordStatus({ backend, mode }: { backend: Backend; mode: CaptureMode }) {
  const r = useRecording(backend);
  const paused = r.phase === 'paused' || r.phase === 'pausing';
  const title = r.phase === 'stopping' ? 'Stopping recording…'
    : paused ? 'Paused'
    : mode === 'region' ? 'Recording region…' : mode === 'window' ? 'Recording window…' : 'Recording screen…';
  return (
    <div className={`capture-status record-status${paused ? ' rec-paused' : ''}`} role="status" aria-live="polite">
      {r.phase === 'stopping' ? <span className="rec-spinner" aria-hidden="true" /> : <span className="record-dot" aria-hidden="true" />}
      <span className="capture-text">
        <strong>{t(title)}</strong>
        <small className="record-time">{formatElapsed(r.seconds)}</small>
      </span>
      {r.phase !== 'stopping' && (
        <>
          <button type="button" className="capture-cancel" onClick={r.discard}>{t('Discard')}</button>
          {r.canPause && (
            <button type="button" className="capture-cancel" disabled={r.phase === 'pausing' || r.phase === 'resuming'} onClick={r.togglePause}>
              {t(paused ? 'Resume' : 'Pause')}
            </button>
          )}
          <button type="button" className="capture-cancel record-stop" onClick={r.stop}>{t('Stop')}</button>
        </>
      )}
    </div>
  );
}
