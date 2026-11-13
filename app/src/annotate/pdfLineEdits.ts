import type { Annotation, PdfLineEdit, PdfSaveNotes } from '../lib/types';
import { lineWeight } from './lineFont';

/** The edited lines of a page's annotations, as the PDF writer takes them (text still the original is not an edit). */
export function pdfLineEdits(list: Annotation[]): PdfLineEdit[] {
  const out: PdfLineEdit[] = [];
  for (const a of list) {
    if (a.kind !== 'text' || !a.line || a.content === a.line.text) continue;
    const { line } = a;
    out.push({
      text: a.content.replace(/\s*\n\s*/g, ' '), original: line.text, box: line.box, baseline: a.position.y + 0.8 * a.size, x: a.position.x, size: a.size,
      color: a.color, paper: line.paper, bold: lineWeight(line) >= 600, italic: line.italic, tracking: line.tracking ?? 0,
    });
  }
  return out;
}

/** What a PDF save could not do exactly for edited text, as sentences to show (each with its count). */
export function pdfSaveLimits(n: PdfSaveNotes): { text: string; n: number }[] {
  const out: { text: string; n: number }[] = [];
  if (n.standardFont) out.push({ text: 'Lines set in a similar standard font, as the page font lacks some of the letters: {n}', n: n.standardFont });
  if (n.covered) out.push({ text: 'Lines whose old text could not be removed from the page and is covered instead: {n}', n: n.covered });
  if (n.flattenedPages) out.push({ text: 'Pages saved as pictures (obscured or edited pictures), where text is no longer text: {n}', n: n.flattenedPages });
  if (n.lostChars) out.push({ text: 'Characters no font could write, saved as ?: {n}', n: n.lostChars });
  return out;
}
