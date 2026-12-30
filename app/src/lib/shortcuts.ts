import { measureText } from '../annotate/measure';
import { canvasExtent, padFor, shiftForExport } from '../annotate/extent';
import type { Measure } from '../annotate/geometry';
import { backdropGeometry, snapPicture } from '../backdrop/backdrop';
import { withoutLanguages } from '../languages/languages';
import type { Annotation, Backdrop, Padding, Rect } from './types';

/**
 * Everything an export/copy needs, captured together so an await cannot mix image A with image B's state.
 * When the canvas has grown past the picture (no crop), `annotations` are moved by `(+pad.left, +pad.top)` and `pad` says
 * how much transparent margin the base image gets, ready for exportFlattened / copyFlattened / prepareDrag. Everything
 * that keeps picture coordinates (PDF pages, animations, `.skitchcraft`) reads `pictureAnnotations` instead.
 * The document's backdrop travels in `pad` too (`pad.backdrop`): the export puts it around the result, after the crop
 * and the grown canvas; `backdrop` is the same value for what keeps it as a property (`.skitchcraft`).
 */
export interface ExportSnapshot {
  docId: number; annotations: Annotation[]; crop: Rect | null; pad?: Padding | null;
  /** The annotations as they are in the picture (never moved). */
  pictureAnnotations: Annotation[];
  /** Size of the exported picture before any format rules (the crop, the grown canvas, or the picture; with the backdrop around it). */
  size?: { width: number; height: number };
  /** The document's backdrop (absent: none). */
  backdrop?: Backdrop;
  /** With a backdrop: how far it moves the picture right and down in the export, px. */
  backdropPad?: number;
}

const NO_MARGIN = { left: 0, top: 0, right: 0, bottom: 0 };

/** `opts.grow: false` (PDF pages, animations): annotations past the picture never pad the export, and there is no backdrop. */
export function snapshotForExport(
  doc: { docId: number; width?: number; height?: number } | null, ann: { annotations: Annotation[]; crop?: Rect | null; backdrop?: Backdrop | null }, measure: Measure = measureText,
  opts: { grow?: boolean } = {},
): ExportSnapshot | null {
  if (!doc) return null;
  const crop = ann.crop ?? null, picture = ann.annotations;
  const base = { docId: doc.docId, pictureAnnotations: picture };
  const drawn = withoutLanguages(picture);
  let snap: ExportSnapshot = { ...base, annotations: drawn, crop, pad: null };
  if (!crop && opts.grow !== false && doc.width && doc.height) {
    const ext = canvasExtent(doc.width, doc.height, drawn, null, measure), pad = padFor(ext, doc.width, doc.height);
    if (pad) snap = { ...base, ...shiftForExport(drawn, null, pad), pad, size: { width: ext.width, height: ext.height } };
  }
  const backdrop = opts.grow !== false ? ann.backdrop ?? null : null;
  if (!backdrop) return snap;
  const pad: Padding = { ...(snap.pad ?? NO_MARGIN), backdrop };
  // the picture the backdrop belongs to: the crop (snapped as the export cuts it), or the picture itself; a canvas
  // grown by annotations keeps the picture's corners, shadow and lengths, and gets the padding around it
  const inner = crop ? snapPicture(crop) : doc.width && doc.height ? { width: doc.width, height: doc.height } : null;
  if (!inner) return { ...snap, pad, backdrop };
  const g = backdropGeometry(backdrop, inner.width, inner.height), around = snap.size ?? inner;
  return { ...snap, pad, backdrop, backdropPad: g.pad, size: { width: around.width + 2 * g.pad, height: around.height + 2 * g.pad } };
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
export const isWindowsPlatform = (): boolean => typeof navigator !== 'undefined' && /Windows/.test(navigator.userAgent);
export const isLinuxPlatform = (): boolean => typeof navigator !== 'undefined' && /Linux/.test(navigator.userAgent) && !/Android/.test(navigator.userAgent);

/** File and window shortcuts handled by App (docs/p0-completion.md "Keyboard"). */
export type SessionKeyAction = 'open' | 'openFolder' | 'save' | 'saveAs' | 'export' | 'saveDocument' | 'shareLink' | 'pin' | 'paste' | 'pasteReplace' | 'settings' | 'newWindow' | 'closeImage' | 'closeWindow';
export const SESSION_KEY_CATEGORY: Record<SessionKeyAction, KeyCategory> = {
  open: 'global', openFolder: 'global', settings: 'global', newWindow: 'global', closeImage: 'global', closeWindow: 'global',
  save: 'export', saveAs: 'export', export: 'export', saveDocument: 'export', shareLink: 'export', pin: 'export', paste: 'export', pasteReplace: 'export',
};
export interface KeyLike { key: string; metaKey: boolean; ctrlKey: boolean; shiftKey: boolean; altKey: boolean; /** Physical key ("KeyU"): ⌥ changes `key` on a Mac (⌥U is a dead key). */ code?: string }

/**
 * A chord the macOS native menu answers (Close Image, Close Window, Quit, Hide, Minimize). The page must not
 * preventDefault it: the web view then keeps the key and the menu never sees it. `nativeMenu`: the macOS app (in a
 * browser there is no such menu).
 */
export function isNativeMenuChord(e: KeyLike, nativeMenu: boolean): boolean {
  if (!nativeMenu || !e.metaKey || e.ctrlKey || e.altKey) return false;
  const k = e.key.toLowerCase();
  return k === 'w' || (!e.shiftKey && (k === 'q' || k === 'h' || k === 'm'));
}

/**
 * The action a ⌘/Ctrl chord stands for, or null. ⌘W (close image) and ⇧⌘W (close window) are left to the native menu
 * when there is one (`nativeMenu`: the macOS app; a browser on a Mac has none, so the page takes them). Callers still
 * apply the usual gates (text fields, dialogs, `keyAllowed(SESSION_KEY_CATEGORY[action], gate)`).
 */
export function sessionKeyAction(e: KeyLike, nativeMenu: boolean): SessionKeyAction | null {
  if (!(e.metaKey || e.ctrlKey)) return null;
  // ⌥⌘S: save as an editable document
  if (e.altKey) return (e.key.toLowerCase() === 's' || e.key === 'ß') && !e.shiftKey ? 'saveDocument' : null;
  switch (e.key.toLowerCase()) {
    case 'o': return e.shiftKey ? 'openFolder' : 'open';
    case 's': return e.shiftKey ? 'saveAs' : 'save';
    // ⇧⌘E: the Export sheet (the Share button)
    case 'e': return e.shiftKey ? 'export' : null;
    case 'v': return e.shiftKey ? 'pasteReplace' : 'paste';
    // ⇧⌘U: publish the picture and copy its skitchcraft.com link
    case 'u': return e.shiftKey ? 'shareLink' : null;
    // ⇧⌘P: pin the picture above the other windows
    case 'p': return e.shiftKey ? 'pin' : null;
    case ',': return e.shiftKey ? null : 'settings';
    case 'n': return e.shiftKey ? null : 'newWindow';
    case 'w': return nativeMenu ? null : e.shiftKey ? 'closeWindow' : 'closeImage';
    default: return null;
  }
}
