/** A link of a PDF page: its box in the page picture's pixels, and where it goes. */
export interface PdfLink { x: number; y: number; w: number; h: number; /** A web or mail address, as the PDF writes it (not checked). */ url?: string; /** Another page of the same PDF (0-based). */ page?: number }

/** The link under a point (picture pixels): the smallest box holding it; null for none. */
export function linkAt(links: PdfLink[], x: number, y: number): PdfLink | null {
  let best: PdfLink | null = null;
  for (const l of links) if (x >= l.x && x <= l.x + l.w && y >= l.y && y <= l.y + l.h && (!best || l.w * l.h < best.w * best.h)) best = l;
  return best;
}

const MAX_URL = 2000;
/** The address as it may be opened: http, https and mailto only (parsed with `new URL`, returned as `href`); null for anything else (javascript:, file:, data:, relative, with spaces or control characters, longer than 2000 chars). A PDF is untrusted, so nothing else may reach the system. */
export function safeLinkUrl(url: string): string | null {
  if (!url || url.length > MAX_URL || /[\s\u0000-\u001f\u007f]/.test(url)) return null;
  try {
    const u = new URL(url);
    return u.protocol === 'http:' || u.protocol === 'https:' || u.protocol === 'mailto:' ? u.href : null;
  } catch { return null; }
}

/** What a link shows on hover: the address (middle-ellipsised to at most `max` chars, default 80), or null for a page link (the caller says "Page n"). */
export function linkText(link: PdfLink, max = 80): string | null {
  const u = link.url;
  if (u === undefined) return null;
  if (u.length <= max) return u;
  const keep = Math.max(2, max - 1), head = Math.ceil(keep * 0.6), tail = keep - head;
  return `${u.slice(0, head)}…${u.slice(u.length - tail)}`;
}
