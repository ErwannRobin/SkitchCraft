// State of the folder filmstrip next to an open PDF. Pure.
//
// A PDF opened from a folder entry swaps the shown listing for a virtual one of its pages. The folder listing it came from
// is kept as the PDF's "parent": a one-page PDF shows the folder strip as if it were a picture; a multi-page PDF shows
// its pages, with the folder collapsed to a chip that unfolds the folder strip. A PDF opened directly has no parent.
import type { FolderListing } from '../lib/types';

export const isPdfPath = (p: string): boolean => /\.pdf$/i.test(p);

export interface PdfParent {
  /** The folder listing (as it was on screen) and the position of the PDF in it. */
  listing: FolderListing; index: number;
  /** The PDF whose pages are the shown listing. */
  pdf: string;
  /** Its page count. */
  pages: number;
  /** What `virtualListing` / `virtualBase` were for the folder listing (explicit-file listings are re-fetched, not rescanned). */
  virtual: number | null; virtualBase: { id: number; paths: string[] } | null;
}

/** The parent, if it still belongs to what is open: the current picture must be a page of that very PDF. */
export function liveParent(parent: PdfParent | null, currentPdf: string | null): PdfParent | null {
  return parent && currentPdf === parent.pdf ? parent : null;
}

/** 'single': the folder strip stands for a one-page PDF. 'sub': pages strip + folder chip. 'none': no parent. */
export type ParentMode = 'none' | 'single' | 'sub';
export const parentMode = (p: PdfParent | null): ParentMode => (!p ? 'none' : p.pages <= 1 ? 'single' : 'sub');

/** The page-count hint of a PDF thumb ("12 pages"), or null when it is unknown or a single page. */
export function pageCountHint(pages: number | undefined): number | null {
  return pages && pages > 1 ? pages : null;
}

/**
 * Where ←/→ go. 'single': the neighbours in the folder. Otherwise the listing on screen (pages of a PDF, or the folder):
 * in the pages strip the arrows stay inside the PDF even when the folder strip is unfolded.
 */
export function arrowTarget(parent: PdfParent | null, index: number | null, dir: 1 | -1): { in: 'folder' | 'listing'; index: number } | null {
  if (parentMode(parent) === 'single') {
    const at = parent!.index + dir;
    return at >= 0 && at < parent!.listing.entries.length ? { in: 'folder', index: at } : null;
  }
  return index == null ? null : { in: 'listing', index: index + dir };
}

/** Last component of a folder path ("/a/b/" -> "b"); the whole path when there is none. */
export function folderName(folder: string): string {
  const parts = folder.split(/[\\/]+/).filter(Boolean);
  return parts.length ? parts[parts.length - 1] : folder;
}
