// The menu bar of the Windows and Linux title bar (TitleBar.tsx). macOS has the native menu (app/src-tauri/src/menu.rs);
// Windows and Linux draw the same menus in the window, so they take the window's colors. Labels are the macOS menu's English labels
// (already translated); ids are the native menu's ids, run through the same routing (`menu-command`).
import type { Command } from '../ui/commands';
import { displayShortcut } from '../lib/shortcuts';

/** Edit items that act on the focused text field when there is one (else on the picture, by `fallback`). */
export type EditVerb = 'cut' | 'copy' | 'paste' | 'selectAll';

export type MenuSpec =
  | { separator: true }
  /** A command of the registry, by id, with the menu's own label and shortcut (else the command's). */
  | { id: string; label: string; shortcut?: string }
  /** Cut / Copy / Paste / Select All: the text field's own action, else the command `fallback` (none: the DOM event). */
  | { verb: EditVerb; label: string; shortcut: string; fallback?: string }
  /** File ▸ Open Recent. */
  | { recents: true; label: string };

export interface MenuDef { title: string; items: MenuSpec[] }

const sep = { separator: true } as const;
const item = (id: string, label: string, shortcut?: string): MenuSpec => ({ id, label, shortcut });

/** Image commands, in menu order. Keep in sync with `IMAGE_ITEMS` in `app/src-tauri/src/menu.rs`. */
const IMAGE_ITEMS: [string, string, string?][] = [
  ['removeBackground', 'Remove Background'], ['transparentArea', 'Make an Area Transparent'], ['transparentColor', 'Make a Color Transparent'], ['upscale2', 'Upscale 2×'], ['upscale4', 'Upscale 4×'], ['replace', 'Replace Image…'],
  ['crop', 'Crop'], ['extend', 'Extend Canvas…'], ['backdrop', 'Backdrop…'], ['languages', 'Languages…'], ['straighten', 'Straighten'], ['redEye', 'Fix Red Eyes'],
  ['rotateLeft', 'Rotate Left', '⌘L'], ['rotateRight', 'Rotate Right', '⌘R'], ['flipHorizontal', 'Flip Horizontal'],
  ['flipVertical', 'Flip Vertical'], ['rotateAngle', 'Rotate by Angle…'], ['resize', 'Resize…'], ['adjust', 'Adjust Colors…'],
];

/** The menus, in order. `recordScreenAsks`: recording the screen first asks which one ("Record screen…"). */
export function windowsMenus(recordScreenAsks: boolean): MenuDef[] {
  return [
    { title: 'File', items: [
      item('file.newWindow', 'New Window', '⌘N'), item('file.open', 'Open…', '⌘O'), item('file.openFolder', 'Open Folder…', '⇧⌘O'),
      { recents: true, label: 'Open Recent' }, item('file.newFromClipboard', 'New from Clipboard'), sep,
      item('file.close', 'Close Image', '⌘W'), item('file.closeWindow', 'Close Window', '⇧⌘W'), item('file.save', 'Save', '⌘S'),
      item('file.saveAs', 'Save As…', '⇧⌘S'), item('file.export', 'Export…', '⇧⌘E'), item('file.saveDocument', 'Save Editable Document…', '⌥⌘S'), item('file.pin', 'Pin to Screen', '⇧⌘P'), sep,
      item('file.shareLink', 'Share Link', '⇧⌘U'), item('file.shareLinkPicture', 'Share Link (Picture Only)'),
      item('file.shareLinkFull', 'Share Link with Editable Copy'), item('file.sharedLinks', 'Cloud Library…'), sep,
      item('view.compare', 'Compare With…'), sep,
      item('app.settings', 'Settings…', '⌘,'),
    ] },
    { title: 'Edit', items: [
      item('edit.undo', 'Undo', '⌘Z'), item('edit.redo', 'Redo', '⇧⌘Z'), sep,
      { verb: 'cut', label: 'Cut', shortcut: '⌘X' }, { verb: 'copy', label: 'Copy', shortcut: '⌘C', fallback: 'file.copy' },
      { verb: 'paste', label: 'Paste', shortcut: '⌘V', fallback: 'edit.paste' }, item('edit.pasteReplace', 'Paste and Replace Image', '⇧⌘V'),
      { verb: 'selectAll', label: 'Select All', shortcut: '⌘A', fallback: 'arrange.selectAll' }, sep,
      item('arrange.duplicate', 'Duplicate', '⌘D'), item('edit.clear', 'Clear Annotations'), sep,
      item('edit.find', 'Find…', '⌘F'), item('edit.findNext', 'Find Next', '⌘G'), item('edit.findPrevious', 'Find Previous', '⇧⌘G'), sep,
      item('window.history', 'Action History', '⌘Y'),
    ] },
    { title: 'View', items: [
      item('view.zoomIn', 'Zoom In', '⌘='), item('view.zoomOut', 'Zoom Out', '⌘-'), item('view.actual', 'Actual Size', '⌘1'),
      item('view.fit', 'Zoom to Fit', '⌘0'), sep,
      item('view.nextPage', 'Next Page'), item('view.prevPage', 'Previous Page'), item('view.goToPage', 'Go to Page…'), sep,
      item('view.grid', 'Grid', '⌘J'), item('view.inspector', 'Inspector', '⌘I'), sep,
      item('panel.filmstrip', 'Filmstrip'), item('panel.stickers', 'Stickers'),
    ] },
    { title: 'Image', items: IMAGE_ITEMS.map(([id, label, key]) => item(`image.${id}`, label, key)) },
    { title: 'Capture', items: [
      item('capture.region', 'Region…'), item('capture.window', 'Window…'), item('capture.screen', 'Screen'), item('capture.timed', 'Timed capture…'), sep,
      item('record.region', 'Record region…'), item('record.window', 'Record a window…'),
      item('record.screen', recordScreenAsks ? 'Record screen…' : 'Record screen'),
    ] },
    { title: 'Window', items: [
      item('window.center', 'Center'), sep, item('window.fullscreen', 'Enter Full Screen'), sep,
      item('window.notifications', 'Notifications', '⌥⌘N'), item('window.history', 'Action History'),
    ] },
    { title: 'Help', items: [
      item('help.shortcuts', 'Keyboard Shortcuts', '⌘/'), item('help.releaseNotes', 'Release Notes'), sep,
      item('help.feedback', 'Send Feedback…'), item('help.survey', 'Take the Beta Survey…'), item('help.rate', 'Star on GitHub…'), item('app.checkUpdates', 'Check for Updates…'), sep,
      item('app.about', 'About SkitchCraft'), item('app.aboutCloud', 'About SkitchCraft Cloud'),
    ] },
  ];
}

/** A line of an open menu, ready to draw. `label` is an English key, except a recent file's name (`raw`). */
export type MenuLine =
  | { separator: true }
  | { key: string; label: string; raw?: boolean; shortcut?: string; disabled: string | null; act: MenuAct; submenu?: MenuLine[] };

/** What choosing a line does. */
export type MenuAct = { kind: 'command'; id: string } | { kind: 'verb'; verb: EditVerb; fallback?: string } | { kind: 'none' };

const fileName = (p: string) => p.split(/[\\/]/).pop() || p;

/**
 * The lines of `menu`: a command missing from the registry (not offered here, e.g. no updater) is left out, a disabled one
 * keeps its reason. Separators never lead, trail or double up. Shortcuts read Ctrl+ (Windows).
 */
export function menuLines(menu: MenuDef, commands: readonly Command[], recents: readonly string[]): MenuLine[] {
  const byId = new Map(commands.map((c) => [c.id, c]));
  const out: MenuLine[] = [];
  const keys = (s?: string) => (s ? displayShortcut(s, false) : undefined);
  for (const spec of menu.items) {
    if ('separator' in spec) {
      if (out.length && !('separator' in out[out.length - 1])) out.push(spec);
    } else if ('recents' in spec) {
      const files: MenuLine[] = recents.slice(0, 10).map((p) => ({ key: `recent.${p}`, label: fileName(p), raw: true, disabled: null, act: { kind: 'command', id: `recent.${p}` } }));
      const clear = byId.get('file.clearRecents');
      const sub: MenuLine[] = [...files, ...(files.length ? [{ separator: true } as const] : []),
        { key: 'file.clearRecents', label: 'Clear Menu', disabled: clear && files.length ? clear.disabled ?? null : 'No recent files', act: { kind: 'command', id: 'file.clearRecents' } }];
      out.push({ key: 'file.openRecent', label: spec.label, disabled: null, act: { kind: 'none' }, submenu: sub });
    } else if ('verb' in spec) {
      out.push({ key: `verb.${spec.verb}`, label: spec.label, shortcut: keys(spec.shortcut), disabled: null, act: { kind: 'verb', verb: spec.verb, fallback: spec.fallback } });
    } else {
      const c = byId.get(spec.id);
      if (!c) continue;
      out.push({ key: spec.id, label: spec.label, shortcut: keys(spec.shortcut ?? c.shortcut), disabled: c.disabled ?? null, act: { kind: 'command', id: spec.id } });
    }
  }
  while (out.length && 'separator' in out[out.length - 1]) out.pop();
  return out;
}
