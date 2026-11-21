// The small always-on-top window shown while a screen recording runs (label `rec-bar`): elapsed time, Stop, Discard.
// macOS and Windows keep it out of the recording.
import { t } from '../i18n';
import type { Backend } from '../lib/backend';
import { formatElapsed, useElapsed } from './elapsed';
import './record.css';

export function RecordBar({ backend }: { backend: Backend }) {
  const secs = useElapsed();
  return (
    <div className="rec-bar" role="toolbar" aria-label={t('Recording')} data-tauri-drag-region>
      <span className="record-dot" aria-hidden="true" data-tauri-drag-region />
      <span className="rec-time" data-tauri-drag-region>{formatElapsed(secs)}</span>
      <button type="button" className="rec-discard" title={t('Discard')} aria-label={t('Discard')} onClick={() => { void backend.cancelRecording(); }}>✕</button>
      <button type="button" className="rec-stop" onClick={() => { void backend.stopRecording(); }}>
        <span className="rec-stop-square" aria-hidden="true" />{t('Stop')}
      </button>
    </div>
  );
}
