import { useRef } from 'react';
import { t } from '../i18n';
import { formatAccelerator } from '../platform/accelerator';
import type { CaptureShortcuts } from '../lib/types';
import { displayShortcut } from '../lib/shortcuts';
import { CloseIcon } from './icons';
import { useModal } from './useModal';
import { useAdvanced } from './advancedMode';

const DEFAULT_MAC: CaptureShortcuts = {
  region: 'CommandOrControl+Shift+2', window: null, screen: 'CommandOrControl+Shift+1',
  recordRegion: 'CommandOrControl+Alt+Shift+2', recordWindow: null, recordScreen: 'CommandOrControl+Alt+Shift+1',
};
const DEFAULT_OTHER: CaptureShortcuts = {
  region: 'Shift+PrintScreen', window: null, screen: 'Ctrl+PrintScreen',
  recordRegion: 'Alt+Shift+PrintScreen', recordWindow: null, recordScreen: 'Ctrl+Alt+PrintScreen',
};

/** The capture shortcuts are configurable; this lists the saved ones (the platform defaults when App passes none). */
export function captureShortcutRows(saved: CaptureShortcuts | undefined, mac: boolean): [string, string][] {
  const s = saved ?? (mac ? DEFAULT_MAC : DEFAULT_OTHER);
  const rows: [string, string][] = [];
  for (const [m, label] of [['region', 'Capture region'], ['window', 'Capture window'], ['screen', 'Capture screen'],
    ['recordRegion', 'Record region…'], ['recordWindow', 'Record a window…'], ['recordScreen', 'Record screen']] as const) {
    const f = formatAccelerator(s?.[m], mac);
    if (f) rows.push([f, label]);
  }
  return rows;
}

type Group = { title: string; rows: [string, string][] };

/** The real bindings (menu accelerators in menu.rs and the key handler in App.tsx). Keys are written for macOS and converted by displayShortcut.
 *  `advanced`: with the tools only advanced mode has. */
export function shortcutGroups(mac: boolean, advanced: boolean): Group[] {
  return [
    { title: 'General', rows: [['⌘K', 'Command palette'], ['⌘O', 'Open…'], ['⇧⌘O', 'Open Folder…'], ['⌘C', 'Copy flattened image'], ['⌘V', 'New from clipboard'], ['⌘S', 'Save'], ['⇧⌘S', 'Save As…'], ['⇧⌘E', 'Export…'], ['⇧⌘P', 'Pin to screen'], ['⌘N', 'New Window'], ['⌘,', 'Settings'], [mac ? '⌃⌘F' : '⌘↩', 'Enter Full Screen'], ['⌥⌘N', 'Notifications'], ['⌘Y', 'Action History'], ['⌘/ or ?', 'Keyboard shortcuts'], ['E', 'Stickers']] },
    { title: 'Tools', rows: [['V', 'Select'], ['A', 'Arrow'], ['T', 'Text'], ['R', 'Shape'], ['P', 'Pen'], ['B', 'Redact'], ['C', 'Crop'], ...(advanced ? [['M', 'Measure'] as [string, string]] : []), ['N', 'Step marker'], ['⇧ + wheel', 'Change the size (tool or selection)'], ['Esc', 'Cancel, then Select, then deselect']] },
    { title: 'Selection', rows: [['⌘A', 'Select all'], ['⌘D', 'Duplicate'], ['⌫', 'Delete'], ['⌘] / ⌘[', 'Bring forward / send backward'], ['⇧⌘] / ⇧⌘[', 'To front / to back'], ['Arrows', 'Nudge (⇧: 10 px)'], ['⌘C / ⌘X / ⌘V', 'Copy, cut, paste the selected annotations (without the picture)'], ['⇧ + drag', 'Pixel selection: snap to 1:1, 4:3, 3:2, 16:9, 2:1'], ['⌘ + drag', 'Elliptical pixel selection (⇧⌘: snapped)'], ['⌘Z', 'Undo'], ['⇧⌘Z', 'Redo']] },
    { title: 'View and image', rows: [['⌘0', 'Fit'], ['⌘1', 'Actual Size'], ['⌘=', 'Zoom In'], ['⌘−', 'Zoom Out'], ['← / →', 'Previous / next image'], ['⌘J', 'Grid view'], ['⌘I', 'Inspector'], ['⌘L', 'Rotate Left'], ['⌘R', 'Rotate Right'], ['Space + drag', 'Pan']] },
    { title: 'Pinned picture', rows: [['Wheel or + / −', 'Resize'], ['⌥ + wheel or [ / ]', 'Opacity'], ['Arrows', 'Move (⇧: 50 px)'], ['1', 'Actual Size'], ['⌘C', 'Copy'], ['⌘S', 'Save…'], ['M', 'Menu'], ['Esc or double-click', 'Close']] },
    { title: 'PDF', rows: [['Double-click or ↩', 'Edit text'], ['⌘F', 'Find…'], ['⌘G', 'Find Next'], ['⇧⌘G', 'Find Previous'], ['⌥↓ or PageDown', 'Next Page'], ['⌥↑ or PageUp', 'Previous Page'], ['Esc', 'Close find']] },
  ];
}

/** A row's keys for this platform (" / " and " or " separate alternatives). */
const key = (x: string, mac: boolean) => x.split(' + ').map((y) => displayShortcut(y, mac).replace(/(.)\+$/, '$1')).join(' + ');
export const fmt = (s: string, mac: boolean) => s.split(' / ').map((part) => part.split(' or ').map((x) => key(x, mac)).join(' or ')).join(' / ');

/** The groups as a list: used by the sheet and by the Shortcuts pane of Settings. */
export function ShortcutList({ mac, captureShortcuts }: { mac: boolean; captureShortcuts?: CaptureShortcuts }) {
  const capture = captureShortcutRows(captureShortcuts, mac);
  const [advanced] = useAdvanced();
  const base = shortcutGroups(mac, advanced);
  const groups = capture.length ? [...base, { title: 'Capture', rows: capture }] : base;
  return (
    <div className="sc-groups">
      {groups.map((g) => (
        <section key={g.title}>
          <h3>{t(g.title)}</h3>
          <dl>{g.rows.map(([k, label]) => <div key={k + label} className="sheet-row"><dt>{t(label)}</dt><dd><kbd className="kbd-keep">{capture.some((r) => r[0] === k) ? k : fmt(k, mac)}</kbd></dd></div>)}</dl>
        </section>
      ))}
    </div>
  );
}

export function ShortcutsSheet({ mac, onClose, captureShortcuts }: { mac: boolean; onClose(): void; captureShortcuts?: CaptureShortcuts }) {
  const root = useRef<HTMLDivElement>(null);
  useModal(root, onClose);
  return (
    <div className="overlay" onPointerDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div ref={root} className="sheet" role="dialog" aria-modal="true" aria-label={t('Keyboard shortcuts')}>
        <header className="sheet-head">
          <h2>{t('Keyboard shortcuts')}</h2>
          <button type="button" className="icon-btn small" onClick={onClose} aria-label={t('Close')} autoFocus><CloseIcon /></button>
        </header>
        <div className="sheet-body"><ShortcutList mac={mac} captureShortcuts={captureShortcuts} /></div>
      </div>
    </div>
  );
}
