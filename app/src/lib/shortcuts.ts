import type { Annotation, Rect } from './types';

/** Everything an export/copy needs, captured together so an await cannot mix image A with image B's state. */
export interface ExportSnapshot { docId: number; annotations: Annotation[]; crop: Rect | null }

export function snapshotForExport(
  doc: { docId: number } | null, ann: { annotations: Annotation[]; crop?: Rect | null },
): ExportSnapshot | null {
  return doc ? { docId: doc.docId, annotations: ann.annotations, crop: ann.crop ?? null } : null;
}

/**
 * global: always; export/copy: not while busy or while an editor, crop draft or drag is active (copy also not over a text selection);
 * toolOrNav and selection: not while an editor, crop draft or transform drag is active.
 */
export type KeyCategory = 'global' | 'export' | 'copy' | 'toolOrNav' | 'selection';
export interface KeyGate { isEditing: boolean; busy: boolean; hasTextSelection: boolean }

/** Whether a shortcut of the given category may fire. */
export function keyAllowed(cat: KeyCategory, g: KeyGate): boolean {
  switch (cat) {
    case 'toolOrNav':
    case 'selection': return !g.isEditing;
    case 'export': return !g.busy && !g.isEditing;
    case 'copy': return !g.busy && !g.isEditing && !g.hasTextSelection;
    default: return true;
  }
}

/** Arrow keys on a button that opens a popover belong to that button. */
export const ownsArrowKeys = (t: { closest?(s: string): unknown } | null): boolean =>
  !!t?.closest?.('button[aria-haspopup], [data-trigger]');

/** Shortcut labels are written with ⌘; on other platforms they read Ctrl+. */
export function displayShortcut(s: string, mac: boolean): string {
  if (mac) return s;
  return s.replace(/⇧⌘/g, 'Ctrl+Shift+').replace(/⌘/g, 'Ctrl+').replace(/⇧/g, 'Shift+').replace(/⌥/g, 'Alt+').replace(/↩/g, 'Enter');
}

export const isMacPlatform = (): boolean => typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.userAgent);

/** File and window shortcuts handled by App (docs/p0-completion.md "Keyboard"). */
export type SessionKeyAction = 'open' | 'openFolder' | 'save' | 'saveAs' | 'saveDocument' | 'paste' | 'settings' | 'newWindow' | 'closeImage' | 'closeWindow';
export const SESSION_KEY_CATEGORY: Record<SessionKeyAction, KeyCategory> = {
  open: 'global', openFolder: 'global', settings: 'global', newWindow: 'global', closeImage: 'global', closeWindow: 'global',
  save: 'export', saveAs: 'export', saveDocument: 'export', paste: 'export',
};
export interface KeyLike { key: string; metaKey: boolean; ctrlKey: boolean; shiftKey: boolean; altKey: boolean }

/**
 * The action a ⌘/Ctrl chord stands for, or null. ⌘W (close image) and ⇧⌘W (close window) are left to the native menu on macOS. Callers still apply the usual gates
 * (text fields, dialogs, `keyAllowed(SESSION_KEY_CATEGORY[action], gate)`).
 */
export function sessionKeyAction(e: KeyLike, mac: boolean): SessionKeyAction | null {
  if (!(e.metaKey || e.ctrlKey)) return null;
  // ⌥⌘S: save as an editable document; no other chord uses ⌥
  if (e.altKey) return (e.key.toLowerCase() === 's' || e.key === 'ß') && !e.shiftKey ? 'saveDocument' : null;
  switch (e.key.toLowerCase()) {
    case 'o': return e.shiftKey ? 'openFolder' : 'open';
    case 's': return e.shiftKey ? 'saveAs' : 'save';
    case 'v': return e.shiftKey ? null : 'paste';
    case ',': return e.shiftKey ? null : 'settings';
    case 'n': return e.shiftKey ? null : 'newWindow';
    case 'w': return mac ? null : e.shiftKey ? 'closeWindow' : 'closeImage';
    default: return null;
  }
}
