import { useRef } from 'react';
import type { RecoverySession } from '../lib/types';
import { useModal } from '../ui/useModal';
import './session.css';

interface Props { sessions: RecoverySession[]; busy: boolean; onRestoreAll(): void; onDiscard(): void; onLater(): void }

export function RecoverySheet({ sessions, busy, onRestoreAll, onDiscard, onLater }: Props) {
  const root = useRef<HTMLDivElement>(null);
  useModal(root, onLater);
  const items = sessions.flatMap((s) => s.items.map((i) => ({ ...i, sid: s.id })));
  return (
    <div className="overlay">
      <div ref={root} className="sheet dlg" role="dialog" aria-modal="true" aria-labelledby="rec-title">
        <header className="sheet-head"><h2 id="rec-title">Recover unsaved work</h2></header>
        <div className="dlg-body">
          <p className="dlg-info">The app closed before these images were saved.</p>
          <ul className="rec-list" aria-label="Unsaved images">
            {items.map((i) => (
              <li key={`${i.sid}:${i.key}`} className="rec-item">
                <span className="rec-name" title={i.sourcePath ?? i.fileName}>{i.fileName}</span>
                <span className="rec-meta">{i.annotationCount} annotation{i.annotationCount === 1 ? '' : 's'}</span>
                {i.edited && <span className="rec-badge">edited</span>}
                {i.sourceChanged && <span className="rec-badge warn">file changed</span>}
                {i.sourceMissing && <span className="rec-badge warn">file missing</span>}
              </li>
            ))}
          </ul>
          <div className="dlg-actions">
            <button type="button" className="dlg-btn" disabled={busy} onClick={onLater}>Later</button>
            <button type="button" className="dlg-btn danger" disabled={busy} onClick={onDiscard}>Discard</button>
            <button type="button" className="dlg-btn primary" disabled={busy} autoFocus onClick={onRestoreAll}>Restore All</button>
          </div>
        </div>
      </div>
    </div>
  );
}
