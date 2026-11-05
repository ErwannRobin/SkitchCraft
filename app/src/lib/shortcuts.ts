import type { Annotation, Rect } from './types';

/** Everything an export/copy needs, captured together so an await cannot mix image A with image B's state. */
export interface ExportSnapshot { docId: number; annotations: Annotation[]; crop: Rect | null }

export function snapshotForExport(
  doc: { docId: number } | null, ann: { annotations: Annotation[]; crop?: Rect | null },
): ExportSnapshot | null {
  return doc ? { docId: doc.docId, annotations: ann.annotations, crop: ann.crop ?? null } : null;
}

export type KeyCategory = 'global' | 'export' | 'copy' | 'toolOrNav';
export interface KeyGate { isEditing: boolean; busy: boolean; hasTextSelection: boolean }

/** Whether a shortcut of the given category may fire. Only tool letters and arrows are blocked by editing. */
export function keyAllowed(cat: KeyCategory, g: KeyGate): boolean {
  switch (cat) {
    case 'toolOrNav': return !g.isEditing;
    case 'export': return !g.busy;
    case 'copy': return !g.busy && !g.hasTextSelection;
    default: return true;
  }
}

/** Arrow keys on a button that opens a popover belong to that button. */
export const ownsArrowKeys = (t: { closest?(s: string): unknown } | null): boolean =>
  !!t?.closest?.('button[aria-haspopup], [data-trigger]');
