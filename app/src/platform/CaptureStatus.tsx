// Small "Capturing…" status with Cancel, shown while a capture runs.
import type { CaptureMode } from '../lib/types';
import './platform.css';

const NOUN: Record<CaptureMode, string> = { region: 'region', window: 'window', screen: 'screen' };

export function CaptureStatus({ mode, snippingHint, onCancel }: { mode: CaptureMode; snippingHint: boolean; onCancel(): void }) {
  return (
    <div className="capture-status" role="status" aria-live="polite">
      <span className="capture-spinner" aria-hidden="true" />
      <span className="capture-text">
        <strong>Capturing {NOUN[mode]}…</strong>
        {snippingHint && <small>Use the Snipping overlay to pick a window or region</small>}
      </span>
      <button type="button" className="capture-cancel" onClick={onCancel}>Cancel</button>
    </div>
  );
}
