import { useRef } from 'react';
import { displayShortcut } from '../lib/shortcuts';
import { CloseIcon } from './icons';
import { useModal } from './useModal';

export const SHORTCUT_GROUPS: { title: string; rows: [string, string][] }[] = [
  { title: 'General', rows: [['⌘K', 'Command palette'], ['⌘O', 'Open image'], ['⇧⌘O', 'Open folder'], ['⌘C', 'Copy flattened image'], ['⌘S', 'Export'], ['⌘↩', 'Toggle fullscreen'], ['⌘/ or ?', 'This sheet'], ['E', 'Stickers panel'], ['⇧⌘H', 'Performance HUD']] },
  { title: 'Tools', rows: [['V', 'Select'], ['A', 'Arrow'], ['T', 'Text'], ['R', 'Shape'], ['P', 'Pen'], ['B', 'Redact'], ['C', 'Crop'], ['N', 'Step marker'], ['Esc', 'Cancel, then Select, then deselect']] },
  { title: 'Selection', rows: [['⌘A', 'Select all'], ['⌘D', 'Duplicate'], ['⌫', 'Delete'], ['⌘] / ⌘[', 'Bring forward / send backward'], ['⇧⌘] / ⇧⌘[', 'To front / to back'], ['Arrows', 'Nudge (⇧: 10 px)'], ['⌘Z / ⇧⌘Z', 'Undo / redo']] },
  { title: 'View and image', rows: [['⌘0', 'Fit'], ['⌘1', 'Actual size'], ['⌘= / ⌘−', 'Zoom in / out'], ['← / →', 'Previous / next image'], ['⌘L / ⌘R', 'Rotate image left / right'], ['Space + drag', 'Pan']] },
];

export function ShortcutsSheet({ mac, onClose }: { mac: boolean; onClose(): void }) {
  const root = useRef<HTMLDivElement>(null);
  useModal(root, onClose);
  const fmt = (s: string) => s.split(' / ').map((part) => part.split(' or ').map((x) => displayShortcut(x, mac)).join(' or ')).join(' / ');
  return (
    <div className="overlay" onPointerDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div ref={root} className="sheet" role="dialog" aria-modal="true" aria-label="Keyboard shortcuts">
        <header className="sheet-head">
          <h2>Keyboard shortcuts</h2>
          <button type="button" className="icon-btn small" onClick={onClose} aria-label="Close" autoFocus><CloseIcon /></button>
        </header>
        <div className="sheet-body">
          {SHORTCUT_GROUPS.map((g) => (
            <section key={g.title}>
              <h3>{g.title}</h3>
              <dl>{g.rows.map(([k, label]) => <div key={k + label} className="sheet-row"><dt>{label}</dt><dd><kbd>{fmt(k)}</kbd></dd></div>)}</dl>
            </section>
          ))}
        </div>
      </div>
    </div>
  );
}
