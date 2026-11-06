import { useRef } from 'react';
import { t } from '../i18n';
import { formatAccelerator } from '../platform/accelerator';
import type { CaptureShortcuts } from '../lib/types';
import { displayShortcut } from '../lib/shortcuts';
import { CloseIcon } from './icons';
import { useModal } from './useModal';

const DEFAULT_MAC: CaptureShortcuts = { region: 'CommandOrControl+Shift+2', window: null, screen: 'CommandOrControl+Shift+1' };
const DEFAULT_OTHER: CaptureShortcuts = { region: 'Shift+PrintScreen', window: null, screen: 'Ctrl+PrintScreen' };

/** The capture shortcuts are configurable; this lists the saved ones (the platform defaults when App passes none). */
export function captureShortcutRows(saved: CaptureShortcuts | undefined, mac: boolean): [string, string][] {
  const s = saved ?? (mac ? DEFAULT_MAC : DEFAULT_OTHER);
  const rows: [string, string][] = [];
  for (const [m, label] of [['region', 'Capture region'], ['window', 'Capture window'], ['screen', 'Capture screen']] as const) {
    const f = formatAccelerator(s?.[m], mac);
    if (f) rows.push([f, label]);
  }
  return rows;
}

export const SHORTCUT_GROUPS: { title: string; rows: [string, string][] }[] = [
  { title: 'General', rows: [['⌘K', 'Command palette'], ['⌘O', 'Open image'], ['⇧⌘O', 'Open folder'], ['⌘C', 'Copy flattened image'], ['⌘V', 'New image from clipboard'], ['⌘S', 'Save'], ['⇧⌘S', 'Save As / Export…'], ['⌘N', 'New window'], ['⌘,', 'Settings'], ['⌘↩', 'Toggle fullscreen'], ['⌘/ or ?', 'This sheet'], ['E', 'Stickers panel'], ['⇧⌘H', 'Performance HUD']] },
  { title: 'Tools', rows: [['V', 'Select'], ['A', 'Arrow'], ['T', 'Text'], ['R', 'Shape'], ['P', 'Pen'], ['B', 'Redact'], ['C', 'Crop'], ['N', 'Step marker'], ['Esc', 'Cancel, then Select, then deselect']] },
  { title: 'Selection', rows: [['⌘A', 'Select all'], ['⌘D', 'Duplicate'], ['⌫', 'Delete'], ['⌘] / ⌘[', 'Bring forward / send backward'], ['⇧⌘] / ⇧⌘[', 'To front / to back'], ['Arrows', 'Nudge (⇧: 10 px)'], ['⌘Z / ⇧⌘Z', 'Undo / redo']] },
  { title: 'View and image', rows: [['⌘0', 'Fit'], ['⌘1', 'Actual size'], ['⌘= / ⌘−', 'Zoom in / out'], ['← / →', 'Previous / next image'], ['⌘G', 'Grid view of the folder'], ['⌘I', 'Inspector (file info, metadata)'], ['⌘L / ⌘R', 'Rotate image left / right'], ['Space + drag', 'Pan']] },
];

export function ShortcutsSheet({ mac, onClose, captureShortcuts }: { mac: boolean; onClose(): void; captureShortcuts?: CaptureShortcuts }) {
  const root = useRef<HTMLDivElement>(null);
  useModal(root, onClose);
  const capture = captureShortcutRows(captureShortcuts, mac);
  const groups = capture.length ? [...SHORTCUT_GROUPS, { title: 'Capture (global)', rows: capture }] : SHORTCUT_GROUPS;
  const fmt = (s: string) => s.split(' / ').map((part) => part.split(' or ').map((x) => displayShortcut(x, mac)).join(' or ')).join(' / ');
  return (
    <div className="overlay" onPointerDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div ref={root} className="sheet" role="dialog" aria-modal="true" aria-label={t('Keyboard shortcuts')}>
        <header className="sheet-head">
          <h2>{t('Keyboard shortcuts')}</h2>
          <button type="button" className="icon-btn small" onClick={onClose} aria-label={t('Close')} autoFocus><CloseIcon /></button>
        </header>
        <div className="sheet-body">
          {groups.map((g) => (
            <section key={g.title}>
              <h3>{g.title}</h3>
              <dl>{g.rows.map(([k, label]) => <div key={k + label} className="sheet-row"><dt>{label}</dt><dd><kbd>{capture.some((r) => r[0] === k) ? k : fmt(k)}</kbd></dd></div>)}</dl>
            </section>
          ))}
        </div>
      </div>
    </div>
  );
}
