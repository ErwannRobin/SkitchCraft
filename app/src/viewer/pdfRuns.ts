// What the PDF text layer knows about each run it laid out, kept beside the DOM (a WeakMap: no cost once a page goes).
// Written by `layoutPdfText` (lib/pdf.ts), read by `pdfLine.ts`. No pdf.js code here: the viewer loads it on demand.
import type { PDFDocumentProxy } from 'pdfjs-dist';

/** One run of the text layer: the pdf.js font it is set in and its direction. */
export interface PdfRun {
  fontName: string; /** The family pdf.js fell back to (`sans-serif`...). */ fallback: string; dir: string;
  /** Where the PDF puts the run, in the layer's pixels: the origin of its first glyph (`x`) on its baseline. */
  x?: number; baseline?: number;
}
/** A laid-out page: where its runs come from and the scale of the layer's pixels (picture pixels per point). */
export interface PdfLayerInfo { doc: PDFDocumentProxy; index: number; scale: number }

export const pdfRuns = new WeakMap<Element, PdfRun>();
export const pdfLayers = new WeakMap<Element, PdfLayerInfo>();
/** A laid-out page's runs by text item index (`FindItem` index of `pdfFindText.ts`), to highlight found text. */
export const pdfItemDivs = new WeakMap<Element, HTMLElement[]>();
