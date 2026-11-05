import type { EditProgress } from '../lib/types';
import './edit.css';

export function ProgressView({ label, progress, onCancel }: { label: string; progress: EditProgress | null; onCancel: (() => void) | null }) {
  const pct = progress ? Math.round(progress.fraction * 100) : null;
  return (
    <div className="edit-progress" role="status" aria-live="polite" aria-busy="true">
      <div className="edit-progress-box">
        <div className="edit-progress-label">{progress?.stage || label}</div>
        <div className={pct === null ? 'edit-bar-track indeterminate' : 'edit-bar-track'} role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct ?? undefined}>
          <div className="edit-bar-fill" style={pct === null ? undefined : { width: `${pct}%` }} />
        </div>
        {onCancel && <button type="button" onClick={onCancel} title="Cancel (Esc)">Cancel</button>}
      </div>
    </div>
  );
}
