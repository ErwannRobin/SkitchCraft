// The pictures the app draws of a PDF's pages are temporary files (see `write_pdf_page`): one stands for its PDF only
// while that PDF is open. Reopened later it would be a plain picture (no text layer, no page of a document), so it is
// never what the app remembers or lists as a recent file: the PDF is.

/** True for the path of a PDF page's picture (`…/SkitchCraft-pdf/<run>/<name> p0003.png`). */
export const isPdfPagePicture = (path: string): boolean => /[\\/]SkitchCraft-pdf[\\/][^\\/]+[\\/][^\\/]+ p\d{4,}\.png$/i.test(path);

/**
 * True for a plain picture: not a page of an open PDF, not the picture of a PDF page opened without its PDF, and not an
 * animation or a video. Only a plain picture grows its canvas, takes image layers and has a backdrop; the others export
 * their page or frames as they are. One test for the panel, the preview and every export, so they cannot disagree.
 */
export const isPlainPicture = (path: string, pdfPages: { has(path: string): boolean }, animated: { has(path: string): boolean }): boolean =>
  !(pdfPages.has(path) || isPdfPagePicture(path) || animated.has(path));
