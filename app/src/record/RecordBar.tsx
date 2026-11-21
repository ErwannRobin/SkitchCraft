// The small always-on-top window shown while a screen recording runs (label `rec-bar`): elapsed time, Pause / Resume,
// Discard and Stop. macOS and Windows keep it out of the recording.
import { t } from '../i18n';
import type { Backend } from '../lib/backend';
import { formatElapsed } from './elapsed';
import { useRecording } from './useRecording';
import './record.css';

export function RecordBar({ backend }: { backend: Backend }) {
  const r = useRecording(backend);
  if (r.phase === 'stopping') {
    return (
      <div className="rec-bar rec-bar-stopping" role="status" aria-live="polite" data-tauri-drag-region>
        <span className="rec-spinner" aria-hidden="true" />
        <span className="rec-time" data-tauri-drag-region>{t('Stopping recording…')}</span>
      </div>
    );
  }
  const paused = r.phase === 'paused' || r.phase === 'pausing';
  const busy = r.phase === 'pausing' || r.phase === 'resuming';
  return (
    <div className={`rec-bar${paused ? ' rec-paused' : ''}`} role="toolbar" aria-label={t('Recording')} data-tauri-drag-region>
      <span className="record-dot" aria-hidden="true" data-tauri-drag-region />
      <span className="rec-time" data-tauri-drag-region>
        {formatElapsed(r.seconds)}
        {r.phase !== 'recording' && <small className="rec-phase">{t(r.phase === 'paused' ? 'Paused' : r.phase === 'pausing' ? 'Pausing…' : 'Resuming…')}</small>}
      </span>
      <button type="button" className="rec-discard" title={t('Discard')} aria-label={t('Discard')} onClick={r.discard}>✕</button>
      {r.canPause && (
        <button type="button" className="rec-pause" disabled={busy} title={t(paused ? 'Resume' : 'Pause')} aria-label={t(paused ? 'Resume' : 'Pause')} onClick={r.togglePause}>
          <span className={paused ? 'rec-resume-icon' : 'rec-pause-icon'} aria-hidden="true" />
        </button>
      )}
      <button type="button" className="rec-stop" onClick={r.stop}>
        <span className="rec-stop-square" aria-hidden="true" />{t('Stop')}
      </button>
    </div>
  );
}
