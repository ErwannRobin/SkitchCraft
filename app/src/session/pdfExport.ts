// What a PDF save cannot keep exactly, and what Save As offers a document (pure: no React, no backend).
// Mirrors `export_pdf_impl` (app/src-tauri/src/commands.rs) and `sc_pdf::PageChange`: a page whose picture was edited or
// that holds an obscured area is REPLACED by a JPEG of what is shown; any other page keeps its own content, with the
// annotations drawn over it and a crop that only sets the page's crop box.
import type { Annotation, PdfPageSpec } from '../lib/types';

export type PdfLossKind =
  /** Picture edits (rotation, free rotation, flip, adjustments, resize…): the page becomes a picture. */
  | 'edited'
  /** Obscured areas (redaction): the page becomes a picture so the hidden content is really gone. */
  | 'obscured'
  /** A crop on a page that stays a PDF page: the part cut off is hidden, not removed. */
  | 'crop';

export interface PdfLoss { kind: PdfLossKind; /** 1-based page numbers, ascending. */ pages: number[] }

type PageLike = Pick<PdfPageSpec, 'index' | 'docId' | 'crop'> & { annotations: Pick<Annotation, 'kind'>[] };

/** The things on screen that saving the PDF will not keep as they are; empty when it keeps everything. */
export function pdfExportLosses(pages: PageLike[]): PdfLoss[] {
  const by: Record<PdfLossKind, number[]> = { edited: [], obscured: [], crop: [] };
  for (const p of [...pages].sort((a, b) => a.index - b.index)) {
    const redacted = p.annotations.some((a) => a.kind === 'redaction');
    if (p.docId != null) by.edited.push(p.index + 1);
    else if (redacted) by.obscured.push(p.index + 1);
    else if (p.crop) by.crop.push(p.index + 1);
  }
  return (['edited', 'obscured', 'crop'] as const).filter((k) => by[k].length).map((kind) => ({ kind, pages: by[kind] }));
}

/** One line per loss, English source text for `t()` (no interpolation: the page list is appended by the caller). */
export const PDF_LOSS_TEXT: Record<PdfLossKind, string> = {
  edited: 'Saved as a picture (text can no longer be selected or searched): image edits such as rotation or adjustments',
  obscured: 'Saved as a picture (text can no longer be selected or searched): obscured areas, so the hidden content is removed',
  crop: 'Cropped areas are only hidden: the cut-off part of the page stays inside the PDF',
};

/** "Page 3" / "Pages 3, 4"; `translate` is `t` (the keys are the English source strings). */
export const pagesLabel = (pages: number[], translate: (s: string, v?: Record<string, string | number>) => string): string =>
  translate(pages.length === 1 ? 'Page {pages}' : 'Pages {pages}', { pages: pages.join(', ') });

/** Exporting a PDF page as one picture (or document) writes that page only. */
export const exportsOnePageOnly = (count: number): boolean => count > 1;
