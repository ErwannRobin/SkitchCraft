import type { CaptureMode } from '../lib/types';
import { displayShortcut } from '../lib/shortcuts';
import { baseName } from './commands';
import { OpenIcon } from './icons';

interface Props {
  mac: boolean; recent: string[]; onOpenImage(): void; onOpenPath(path: string): void; onPalette(): void;
  // P0 completion; optional until wired
  captureModes?: CaptureMode[]; onCapture?(mode: CaptureMode): void; onPaste?(): void;
}

export function EmptyState({ mac, recent, onOpenImage, onOpenPath, onPalette }: Props) {
  const k = (s: string) => <kbd>{displayShortcut(s, mac)}</kbd>;
  return (
    <div className="empty-state">
      <div className="empty-card">
        <div className="empty-mark" aria-hidden="true"><OpenIcon /></div>
        <h1>Drop an image to start</h1>
        <p className="hint">Drag a file or folder here, or press {k('⌘O')} to open one.</p>
        <div className="empty-actions">
          <button type="button" className="primary" onClick={onOpenImage}>Open image…</button>
          <button type="button" onClick={onPalette}>Command palette {k('⌘K')}</button>
        </div>
        {recent.length > 0 && (
          <section aria-label="Recent files" className="empty-recent">
            <h2>Recent</h2>
            <ul>{recent.slice(0, 5).map((p) => <li key={p}><button type="button" title={p} onClick={() => onOpenPath(p)}>{baseName(p)}</button></li>)}</ul>
          </section>
        )}
        <p className="hint keys">{k('V')} select · {k('A')} arrow · {k('T')} text · {k('R')} shape · {k('E')} stickers · {k('/')} all shortcuts</p>
      </div>
    </div>
  );
}
