// Screen Recording permission help (macOS), shown when capture is denied.
import { useRef, useState } from 'react';
import { CloseIcon } from '../ui/icons';
import { useModal } from '../ui/useModal';
import './platform.css';

interface Props { onOpenSettings(): void; onTryAgain(): Promise<boolean>; onCancel(): void }

export function PermissionSheet({ onOpenSettings, onTryAgain, onCancel }: Props) {
  const root = useRef<HTMLDivElement>(null);
  const [still, setStill] = useState(false);
  const [busy, setBusy] = useState(false);
  useModal(root, onCancel);
  const retry = async () => {
    setBusy(true);
    try { const ok = await onTryAgain(); setStill(!ok); } finally { setBusy(false); }
  };
  return (
    <div className="overlay" onPointerDown={(e) => { if (e.target === e.currentTarget) onCancel(); }}>
      <div ref={root} className="sheet permission" role="dialog" aria-modal="true" aria-label="Screen Recording permission">
        <header className="sheet-head">
          <h2>Allow screen capture</h2>
          <button type="button" className="icon-btn small" onClick={onCancel} aria-label="Close"><CloseIcon /></button>
        </header>
        <div className="sheet-body">
          <section>
            <p>macOS only lets an app capture other windows and the screen after you grant it Screen Recording access. Without it, captures come out blank or show only the desktop picture.</p>
            <ol className="perm-steps">
              <li>Choose <strong>Open System Settings</strong> below.</li>
              <li>Open <strong>Privacy &amp; Security ▸ Screen &amp; System Audio Recording</strong>.</li>
              <li>Switch on this app. If it is not listed, add it with the + button.</li>
              <li>Come back and choose <strong>Try Again</strong>. macOS may ask you to quit and reopen the app first.</li>
            </ol>
            {still && <p className="set-error" role="alert">Access is still not granted. If you just switched it on, quit and reopen the app, then try again.</p>}
            <div className="perm-actions">
              <button type="button" className="primary" onClick={onOpenSettings} autoFocus>Open System Settings</button>
              <button type="button" onClick={() => void retry()} disabled={busy}>Try Again</button>
              <button type="button" onClick={onCancel}>Cancel</button>
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}
