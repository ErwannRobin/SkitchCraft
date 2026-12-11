// Links in a picture: its QR codes and barcodes, and the web and mail addresses in its recognised text. With no tool
// picked the pointer turns into a hand over them, and a click offers to open or copy them.
import type { CodeHit, TextLine } from '../lib/types';
import { safeLinkUrl } from './pdfLinks';

type Box = { x: number; y: number; w: number; h: number };

export interface PictureLink {
  /** A code ("QR code", "EAN-13"…) or an address written in the picture. */
  kind: 'code' | 'text';
  /** What Copy copies: the code's text, or the address as written. */
  text: string;
  /** The address it opens (http, https, mailto), or null when it is not one (a code holding plain text). */
  url: string | null;
  /** Where it is (document px). */
  boxes: Box[];
}

/** Bare domains count as addresses only with these endings (not `.png`, `.ts`, `.md`…, which are also file names). */
const TLDS = new Set(('com net org io dev app co ai me info biz edu gov int mil us uk eu fr de es nl ch se dk fi pl pt '
  + 'cz ru ua jp cn kr in id vn th tr br mx ar ca au nz za ie gr ro hu sk si hr lt lv ee lu tv fm gg ly cc xyz site online '
  + 'tech store shop blog news page link live cloud art studio design').split(' '));

const EDGE = /^[("'“‘«<[{]+|[)"'”’»>\]},.;:!?]+$/g;

/** The address a word of recognised text stands for, or null: `https://…`, `www.…`, `example.com/…` (known endings
 * only), `name@example.com` (as mailto). */
export function wordUrl(word: string): string | null {
  const w = word.replace(EDGE, '');
  if (w.length < 4) return null;
  if (/^(https?:\/\/|mailto:)/i.test(w)) return safeLinkUrl(w);
  if (/^[\w.+-]+@[a-z0-9-]+(\.[a-z0-9-]+)*\.[a-z]{2,}$/i.test(w)) return safeLinkUrl(`mailto:${w}`);
  const m = /^((?:[a-z0-9-]+\.)+([a-z]{2,24}))(:\d{1,5})?([/?#]\S*)?$/i.exec(w);
  if (!m) return null;
  if (!/^www\./i.test(w) && !TLDS.has(m[2].toLowerCase())) return null;
  return safeLinkUrl(`https://${w}`);
}

/** The links of a picture: its codes (any code: one that is not an address can still be copied), then the addresses
 * in its text. */
export function pictureLinks(codes: CodeHit[] | null, lines: TextLine[] | null): PictureLink[] {
  const out: PictureLink[] = [];
  for (const c of codes ?? []) {
    if (c.w <= 0 || c.h <= 0) continue;
    out.push({ kind: 'code', text: c.text, url: safeLinkUrl(c.text.trim()), boxes: [{ x: c.x, y: c.y, w: c.w, h: c.h }] });
  }
  for (const l of lines ?? []) {
    for (const w of l.words) {
      const url = wordUrl(w.text);
      if (url) out.push({ kind: 'text', text: w.text.replace(EDGE, ''), url, boxes: [{ x: w.x, y: w.y, w: w.w, h: w.h }] });
    }
  }
  return out;
}

/** The link at `p` (document px), `pad` px around each box counting as in; a code wins over text under it. */
export function linkAt(links: PictureLink[], p: { x: number; y: number }, pad = 0): PictureLink | null {
  return links.find((l) => l.boxes.some((b) => p.x >= b.x - pad && p.x <= b.x + b.w + pad && p.y >= b.y - pad && p.y <= b.y + b.h + pad)) ?? null;
}

/** A long address shortened in the middle, for a menu. */
export function shortLink(s: string, max = 60): string {
  if (s.length <= max) return s;
  const head = Math.ceil((max - 1) * 0.6), tail = max - 1 - head;
  return `${s.slice(0, head)}…${s.slice(s.length - tail)}`;
}
