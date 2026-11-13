// The pictures the app draws of a PDF's pages are temporary files (see `write_pdf_page`): one stands for its PDF only
// while that PDF is open. Reopened later it would be a plain picture (no text layer, no page of a document), so it is
// never what the app remembers or lists as a recent file: the PDF is.

/** True for the path of a PDF page's picture (`…/SkitchCraft-pdf/<run>/<name> p0003.png`). */
export const isPdfPagePicture = (path: string): boolean => /[\\/]SkitchCraft-pdf[\\/][^\\/]+[\\/][^\\/]+ p\d{4,}\.png$/i.test(path);
