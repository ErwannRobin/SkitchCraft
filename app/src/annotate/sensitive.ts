// What to hide in a picture: the faces found in it, and the private text in its text (recognized text, or a PDF page's own): e-mail addresses, phone numbers,
// payment cards, IBANs, keys and passwords, each with the boxes to hide. Pure: no React. It only proposes: nothing is
// hidden before the user accepts (ui/SensitivePanel.tsx).
import type { Annotation, FaceBox, Rect, TextLine } from '../lib/types';
import { clipRectToDoc, type DocSize } from './keepInside';

export type SensitiveKind = 'secret' | 'email' | 'iban' | 'card' | 'phone' | 'face';
/** The order the finds are listed in. */
export const SENSITIVE_KINDS: SensitiveKind[] = ['email', 'phone', 'card', 'iban', 'secret', 'face'];

export interface SensitiveFind {
  kind: SensitiveKind;
  /** The text found, as written (a value on several lines is joined with spaces); empty for a face. */
  text: string;
  /** What to hide (document px): one box per line the value is on, always over whole words; a face has one. */
  boxes: Rect[];
  /** A face an oval in its box covers (one cut by the edge of the picture can need the whole box). */
  oval?: boolean;
}

export type SensitiveMethod = 'pixelate' | 'blur' | 'erase' | 'solid';
/** How finds are hidden, for each group: text, cards and keys, and faces (pixelated in an oval or a rectangle, or a solid block). */
export interface SensitiveStyle { text: SensitiveMethod; secret: SensitiveMethod; face: 'ellipse' | 'rect' | 'solid' }
/** What gives access or money gets solid blocks: pixelated text can sometimes be recovered. */
export const SENSITIVE_STYLE: SensitiveStyle = { text: 'pixelate', secret: 'solid', face: 'ellipse' };
/** The group of `SensitiveStyle` a kind belongs to. */
export const styleGroup = (kind: SensitiveKind): keyof SensitiveStyle => (kind === 'face' ? 'face' : kind === 'card' || kind === 'secret' ? 'secret' : 'text');

// ---------------------------------------------------------------- layout: words, pieces of rows, blocks

interface Word { text: string; x: number; y: number; w: number; h: number }
/** Words side by side with no large gap between them; `glued[i]`: word `i` touches the one before it (no space). */
interface Piece { words: Word[]; glued: boolean[]; x: number; y: number; w: number; h: number }

/** A gap wider than this (in text heights) separates two columns. */
const COLUMN_GAP = 2.5;
/** Boxes closer than this (in text heights) are one word cut in two. */
const GLUE_GAP = 0.12;

const bounds = (b: { x: number; y: number; w: number; h: number }[]) => {
  const x = Math.min(...b.map((r) => r.x)), y = Math.min(...b.map((r) => r.y));
  return { x, y, w: Math.max(...b.map((r) => r.x + r.w)) - x, h: Math.max(...b.map((r) => r.y + r.h)) - y };
};

/** The lines cut into pieces: lines side by side are joined (a recognizer often cuts a row at its spaces). */
function piecesOf(lines: TextLine[]): Piece[] {
  const rows: TextLine[][] = [];
  for (const l of [...lines].sort((a, b) => a.y + a.h / 2 - (b.y + b.h / 2))) {
    const row = rows[rows.length - 1], last = row?.[row.length - 1];
    if (last && Math.abs(l.y + l.h / 2 - (last.y + last.h / 2)) < Math.min(l.h, last.h) * 0.5) row.push(l);
    else rows.push([l]);
  }
  const out: Piece[] = [];
  for (const row of rows) {
    let words: Word[] = [], glued: boolean[] = [], right = -Infinity, height = 0;
    const flush = () => { if (words.length) out.push({ words, glued, ...bounds(words) }); words = []; glued = []; right = -Infinity; };
    for (const l of row.sort((a, b) => a.x - b.x)) {
      const own = l.words.length ? l.words : [l];
      const gap = l.x - right, h = Math.min(height || l.h, l.h);
      if (words.length && gap > h * COLUMN_GAP) flush();
      own.forEach((w, i) => {
        glued.push(words.length > 0 && i === 0 && gap < h * GLUE_GAP);
        // where a word is on its line is only a guess (`approx`): the whole line is hidden with it
        words.push({ text: w.text, ...(l.approx ? { x: l.x, y: l.y, w: l.w, h: l.h } : { x: w.x, y: w.y, w: w.w, h: w.h }) });
      });
      right = Math.max(right, l.x + l.w); height = l.h;
    }
    flush();
  }
  return out;
}

/** Whether `b` can be the next line of the text `a` is a line of: just under it, as tall, starting where a word of it starts. */
function follows(a: Piece, b: Piece): boolean {
  const h = Math.min(a.h, b.h), gap = b.y - (a.y + a.h);
  return gap > -h * 0.5 && gap < h && Math.max(a.h, b.h) < h * 1.7 && a.words.some((w) => Math.abs(w.x - b.x) < h);
}

/** The pieces put into blocks of lines that follow each other. */
function blocksOf(pieces: Piece[]): Piece[][] {
  const used = new Set<Piece>(), out: Piece[][] = [];
  for (const first of pieces) { // top to bottom
    if (used.has(first)) continue;
    const block = [first];
    used.add(first);
    for (;;) {
      const last = block[block.length - 1];
      const next = pieces.filter((p) => !used.has(p) && p.y > last.y && follows(last, p)).sort((a, b) => a.y - b.y || a.x - b.x)[0];
      if (!next) break;
      used.add(next); block.push(next);
    }
    out.push(block);
  }
  return out;
}

/** Digits of other scripts, wide forms, odd spaces and dashes as their plain character: one for one, so places are kept. */
const plain = (s: string): string => s
  .replace(/[\u0660-\u0669\u06f0-\u06f9\u0966-\u096f\u09e6-\u09ef\uff10-\uff19]/g, (c) => {
    const n = c.charCodeAt(0), zero = [0x660, 0x6f0, 0x966, 0x9e6, 0xff10].find((z) => n >= z && n < z + 10)!;
    return String(n - zero);
  })
  .replace(/\s/g, ' ').replace(/[\u2010-\u2015\u2212\uff0d]/g, '-').replace(/\uff20/g, '@').replace(/\uff1a/g, ':').replace(/\uff0b/g, '+');

// ---------------------------------------------------------------- matchers: ranges of a text

interface Range { kind: SensitiveKind; from: number; to: number }

const each = (re: RegExp, s: string, f: (m: RegExpExecArray) => void) => {
  re.lastIndex = 0;
  for (let m = re.exec(s); m; m = re.exec(s)) { f(m); if (m.index === re.lastIndex) re.lastIndex++; }
};
const digitsOf = (s: string) => s.replace(/\D/g, '');

const EMAIL = /[\p{L}\p{N}._%+'-]+@(?:[\p{L}\p{N}](?:[\p{L}\p{N}-]*[\p{L}\p{N}])?\.)+\p{L}{2,24}/gu;
/** An address read with a space around its @ or before its ending: the usual endings only. */
const LOOSE_EMAIL = /[\w.%+-]+ ?@ ?(?:[a-z0-9-]+\.)+ ?(?:com|net|org|edu|gov|io|dev|app|co|ai|me|info|eu|uk|us|ca|au|fr|de|es|it|nl|be|ch|pt|pl|ru|ua|jp|cn|kr|in|br|mx)(?![\w-])/gi;

function emails(s: string, loose: boolean): Range[] {
  const out: Range[] = [];
  const add = (m: RegExpExecArray) => {
    const domain = m[0].slice(m[0].indexOf('@') + 1).trim();
    // not addresses: icon@2x.png, package@1.2.3-beta.rc, git@github.com:owner/name
    if (/^\d+(\.\d+)*x\./i.test(domain) || /^\d+\.\d/.test(domain) || /^git@/i.test(m[0])) return;
    out.push({ kind: 'email', from: m.index, to: m.index + m[0].length });
  };
  each(EMAIL, s, add);
  if (loose) each(LOOSE_EMAIL, s, add);
  return out;
}

/** The Luhn check of payment card numbers. */
export function luhn(digits: string): boolean {
  let sum = 0;
  for (let i = 0; i < digits.length; i++) {
    let d = Number(digits[digits.length - 1 - i]);
    if (i % 2) { d *= 2; if (d > 9) d -= 9; }
    sum += d;
  }
  return digits.length > 0 && sum % 10 === 0;
}

/** Whether a card network gives out numbers that start and are as long as this one. */
function cardNetwork(d: string): boolean {
  const n = d.length, two = Number(d.slice(0, 2)), four = Number(d.slice(0, 4));
  if (d[0] === '4') return n === 13 || n === 16 || n === 19;
  if ((two >= 51 && two <= 55) || (four >= 2221 && four <= 2720)) return n === 16;
  if (two === 34 || two === 37) return n === 15;
  if (two === 36 || two === 38 || two === 39 || (four >= 3000 && four <= 3059)) return n >= 14 && n <= 19;
  // Discover, JCB, UnionPay, RuPay, Maestro
  return (two === 35 || two === 50 || two === 60 || two === 62 || two === 64 || two === 65 || two === 81 || two === 82 || (two >= 56 && two <= 69)) && n >= 16 && n <= 19;
}

interface Group { from: number; to: number }
/** Runs of digit groups; `f` gets each stretch of groups that stands on its own, the longest first, until it returns true. */
function stretches(s: string, run: RegExp, maxGroups: number, f: (from: number, to: number) => boolean) {
  each(run, s, (m) => {
    const groups: Group[] = [];
    each(/[+(]*\d+/g, m[0], (g) => { groups.push({ from: m.index + g.index, to: m.index + g.index + g[0].length }); });
    const end = m.index + m[0].length;
    const before = s.slice(Math.max(0, m.index - 2), m.index), after = s.slice(end, end + 2);
    // part of a longer code, an amount or a decimal number
    const joined = /[\p{L}\p{N}_$€£¥@,/-]$/u.test(before) || /(?:^|\d)[.:]$/.test(before);
    const cut = /^(?:[\p{L}_%]|[,:]\d|-[\p{L}])/u.test(after);
    for (let a = 0; a < groups.length; a++) {
      if (a === 0 ? joined : !s.slice(groups[a - 1].to, groups[a].from).includes(' ')) continue;
      for (let b = Math.min(groups.length, a + maxGroups) - 1; b >= a; b--) {
        if (b === groups.length - 1 ? cut : !s.slice(groups[b].to, groups[b + 1].from).includes(' ')) continue;
        if (f(groups[a].from, groups[b].to)) { a = b; break; }
      }
    }
  });
}

function cards(s: string): Range[] {
  const out: Range[] = [];
  stretches(s, /\d+(?:[ -]\d+)*/g, 6, (from, to) => {
    const text = s.slice(from, to), d = digitsOf(text);
    if (d.length < 13 || d.length > 19 || /^(\d)\1+$/.test(d)) return false;
    const sizes = text.split(/[ -]/).map((g) => g.length).join('-');
    if (!/^(?:\d+|(?:4-){3}[1-4]|(?:4-){4}[1-3]|4-6-[45])$/.test(sizes)) return false;
    if (!cardNetwork(d) || !luhn(d)) return false;
    out.push({ kind: 'card', from, to });
    return true;
  });
  return out;
}

/** The length of an IBAN by country (the SWIFT registry). */
const IBAN_LENGTH: Record<string, number> = Object.fromEntries((
  'NO15 BE16 DK18 FI18 FO18 FK18 GL18 NL18 SD18 MK19 SI19 AT20 BA20 EE20 KZ20 LT20 LU20 XK20 MN20 CH21 HR21 LI21 LV21 BG22 BH22 CR22 DE22 '
  + 'GB22 GE22 IE22 ME22 RS22 VA22 AE23 GI23 IL23 IQ23 OM23 SO23 TL23 AD24 CZ24 ES24 MD24 PK24 RO24 SA24 SE24 SK24 TN24 VG24 LY25 PT25 ST25 '
  + 'IS26 TR26 BI27 DJ27 FR27 GR27 IT27 MC27 MR27 SM27 AL28 AZ28 BY28 CY28 DO28 GT28 HU28 LB28 NI28 PL28 SV28 BR29 EG29 PS29 QA29 UA29 JO30 '
  + 'KW30 MU30 YE30 MT31 SC31 LC32 RU33'
).split(' ').map((e) => [e.slice(0, 2), Number(e.slice(2))]));

/** The check digits of an IBAN (ISO 7064, mod 97), written without spaces. */
export function ibanValid(iban: string): boolean {
  let rest = 0;
  for (const c of (iban.slice(4) + iban.slice(0, 4)).toUpperCase()) {
    const v = c >= 'A' ? String(c.charCodeAt(0) - 55) : c;
    for (const d of v) rest = (rest * 10 + Number(d)) % 97;
  }
  return rest === 1;
}

function ibans(s: string): Range[] {
  const out: Range[] = [];
  each(/[a-z]{2} ?\d{2}/gi, s, (m) => {
    const size = IBAN_LENGTH[m[0].slice(0, 2).toUpperCase()];
    if (!size || (m.index > 0 && /[\p{L}\p{N}]/u.test(s[m.index - 1]))) return;
    let code = '', i = m.index;
    for (; i < s.length && code.length < size; i++) {
      if (/[a-z0-9]/i.test(s[i])) code += s[i];
      else if (!/[ -]/.test(s[i]) || /[ -]/.test(s[i + 1] ?? '')) break;
    }
    if (code.length < size || /[\p{L}\p{N}]/u.test(s[i] ?? '')) return;
    // written in fours, it is one even when a character was misread
    const fours = s.slice(m.index, i).split(' ');
    const shaped = fours.length === Math.ceil(size / 4) && fours.every((g, k) => (k < fours.length - 1 ? g.length === 4 : g.length > 0)) && digitsOf(code).length >= size / 2;
    if (!ibanValid(code) && !shaped) return;
    out.push({ kind: 'iban', from: m.index, to: i });
  });
  return out;
}

/** What is written just before a phone number, and before a number that is not one. */
const PHONE_LABEL = /(?:(?:^|[^\p{L}])(?:tel|tél|ph|phone|telephone|mobile|mob|cell|fax|call|sms|whatsapp|téléphone|telefon|telefono|teléfono|telefone|telefoon|móvil|celular|cellulare|portable|handy|телефон|тел)|电话|電話|手机|携帯|전화|फ़ोन|هاتف|โทร)\.?(?: ?(?:number|no|nr|n°|#))?\.? ?:? ?$/iu;
const OTHER_LABEL = /(?:order|invoice|ref|reference|tracking|ticket|case|serial|version|ver|build|sku|isbn|id|no|nr|n°|commande|facture|#)\.? ?[:#=]? ?$/iu;

/** The whole length (country code included) of the numbers of countries where it never changes. */
const COUNTRY_DIGITS: [string, number][] = [['1', 11], ['33', 11], ['34', 11], ['86', 13], ['91', 12]];

/** Whether `text` (digit groups with their separators) is written like a phone number; `labeled`: "Tel." is just before it. */
function phoneShape(text: string, labeled: boolean): boolean {
  const n = digitsOf(text).length;
  // dates (31.12.2025, 2025-12-31 10), a US ZIP+4
  if (/^\d{1,2}([./-])\d{1,2}\1(?:\d{2}|\d{4})(?: |$)/.test(text) && !/^0\d([.-])\d{2}\1\d{2}\1/.test(text)) return false;
  if (/^(?:19|20)\d{2}([./-])\d{1,2}\1\d{1,2}(?: |$)/.test(text) || /^\d{5}-\d{4}$/.test(text)) return false;
  if (/^\(?\+/.test(text)) return n >= 8 && n <= 15;
  if (labeled) return n >= 7 && n <= 15 && !/^\d{1,3}(?:\.\d{1,3}){3}$/.test(text);
  const groups = text.split(/\D+/).filter(Boolean);
  if (/^00[1-9]/.test(text)) return n >= 10 && n <= 17 && groups.length >= 3;
  // North America, India, China, Brazil
  if (/^(?:1[ .-])?(?:\([2-9]\d{2}\) ?|[2-9]\d{2}[ .-])[2-9]\d{2}[ .-]\d{4}$/.test(text)) return true;
  if (/^[6-9]\d{4}[ -]\d{5}$/.test(text) || /^1[3-9]\d[ -]\d{4}[ -]\d{4}$/.test(text) || /^\(\d{2}\) ?9?\d{4}[ -]\d{4}$/.test(text)) return true;
  // the many countries where a national number starts with 0
  if (!/^\(?0[1-9]/.test(text)) return false;
  return groups.length === 1 ? n === 10 || n === 11 : n >= 9 && n <= 12 && groups.length <= 5 && groups.every((g) => g.length >= 2 && g.length <= 8);
}

function phones(s: string): Range[] {
  const out: Range[] = [];
  stretches(s, /[+(]{0,2}\d+(?:[ ./()-]{1,3}\d+)*/g, 9, (from, to) => {
    const text = s.slice(from, to), before = s.slice(Math.max(0, from - 24), from).replace(/\n/g, ' '), labeled = PHONE_LABEL.test(before);
    const plus = /^\(?\+/.test(text);
    if (!plus && !labeled && OTHER_LABEL.test(before)) return false;
    if (!phoneShape(text, labeled)) return false;
    // "+33 6 12 34 56 78 12": a shorter stretch has the right length
    const d = digitsOf(text), known = plus ? COUNTRY_DIGITS.find(([c]) => d.startsWith(c)) : undefined;
    if (known && d.length > known[1] && !text.includes('(0)')) {
      let seen = 0, i = from;
      for (; i < to && seen < known[1]; i++) if (/\d/.test(s[i])) seen++;
      if (s[i] === ' ') { out.push({ kind: 'phone', from, to: i }); return true; }
    }
    out.push({ kind: 'phone', from, to });
    return true;
  });
  return out;
}

/** Keys and tokens known by their prefix. Lengths are a little under the real ones: a recognizer can drop a character. */
const KEYS: RegExp[] = [
  /(?:AKIA|ASIA|ABIA|ACCA)[A-Z0-9]{14,18}/, // AWS
  /gh[pousr]_[A-Za-z0-9]{30,}|github_pat_\w{22,}/, /glpat-[\w-]{18,}/, // GitHub, GitLab
  /xox[abeoprs]-[\w-]{10,}|xapp-[\w-]{10,}|hooks\.slack\.com\/services\/[\w/]{20,}/, // Slack
  /(?:sk|rk)_(?:live|test)_[A-Za-z0-9]{16,}|whsec_[A-Za-z0-9+/=]{16,}/, // Stripe
  /sk-[\w-]{20,}/, // OpenAI, Anthropic
  /AIza[\w-]{30,}|ya29\.[\w-]{20,}|GOCSPX-[\w-]{20,}/, // Google
  /SG\.[\w-]{16,}\.[\w-]{16,}/, /npm_[A-Za-z0-9]{30,}/, /pypi-[\w-]{40,}/, /hf_[A-Za-z0-9]{28,}/, /do[opr]_v1_[a-f0-9]{50,}/, /shp(?:at|ca|pa|ss)_[a-fA-F0-9]{28,}/,
  /SK[a-f0-9]{32}/, /\d{8,10}:AA[\w-]{30,}/, // Twilio, Telegram
  /eyJ[\w-]{8,}\.eyJ[\w-]{8,}(?:\.[\w-]*)?/, // JSON web tokens
];
const KEY = new RegExp(`(?:${KEYS.map((r) => r.source).join('|')})`, 'g');
const KEY_START = new RegExp(`^(?:${KEYS.map((r) => r.source).join('|')})`);
/** A name that says a secret follows, `:` or `=`, and the value. */
const LABELED = /(password|passwd|passphrase|pwd|mot de passe|contraseña|passwort|senha|wachtwoord|secret|api[ _-]?key|access[ _-]?key|private[ _-]?key|token)["']? ?[:=] ?["']?([^\s"']{6,})/giu;
const BEARER = /bearer ([\w.~+/=-]{16,})/gi;
const URL_LOGIN = /[a-z][a-z0-9+.-]*:\/\/[^\s:/@]+:[^\s@/]{3,}@/gi;

/** Letters with digits, or capitals inside: not a word of a sentence. */
const random = (s: string) => /^[\w./+=-]+$/.test(s) && ((/\d/.test(s) && /[a-z]/i.test(s)) || /[a-z][A-Z]|[A-Z]{2}[a-z]/.test(s));

/** The end of a key that goes on after a space or on the next lines (long keys wrap, and a recognizer can cut one in two). */
function keyEnd(s: string, to: number): number {
  for (;;) {
    const m = /^([ \n])([^ \n]+)([ \n]|$)/.exec(s.slice(to, to + 400));
    if (!m || !random(m[2]) || KEY_START.test(m[2])) return to;
    const alone = m[1] === '\n' && m[3] !== ' ';
    if (m[2].length < (alone ? 2 : m[1] === '\n' ? 6 : 12) || (m[2].includes('.') && m[2].length < 16)) return to;
    to += 1 + m[2].length;
  }
}

function secrets(s: string, names: boolean): Range[] {
  const out: Range[] = [];
  const add = (from: number, to: number) => out.push({ kind: 'secret', from, to });
  each(KEY, s, (m) => {
    if (m.index > 0 && /[A-Za-z0-9]/.test(s[m.index - 1])) return;
    // words with dashes ("sk-learn-contrib-something-else") are no key
    if (/^sk-/.test(m[0]) && !/\d/.test(m[0])) return;
    const end = m.index + m[0].length;
    add(m.index, /[ \n]/.test(s[end] ?? '') ? keyEnd(s, end) : end);
  });
  if (!names) return out;
  each(/-{3,} ?BEGIN [A-Z ]*PRIVATE KEY/g, s, (m) => {
    // to its END line, else over the lines of code that follow
    const close = /-{3,} ?END [A-Z ]*PRIVATE KEY ?-*/.exec(s.slice(m.index));
    if (close) { add(m.index, m.index + close.index + close[0].length); return; }
    const rest = /^[^\n]*(?:\n[\w+/=]{16,}(?=\n|$))*(?:\n[\w+/=]+(?=\n|$))?/.exec(s.slice(m.index));
    add(m.index, m.index + (rest?.[0].length ?? m[0].length));
  });
  each(URL_LOGIN, s, (m) => { add(m.index, m.index + m[0].length); });
  each(BEARER, s, (m) => { if (/\d/.test(m[1])) add(m.index + m[0].length - m[1].length, m.index + m[0].length); });
  each(LABELED, s, (m) => {
    const value = m[2].replace(/[.,;:!?)\]}]+$/, ''), from = m.index + m[0].length - m[2].length;
    // not values: ${VAR}, process.env.X, <your key>, ••••, 1.2.3
    if (value.length < 6 || /^(?:[$<{[*•(]|process\.|os\.|env\.|v?\d+\.\d)/i.test(value) || !/[\p{L}\p{N}]/u.test(value)) return;
    const password = /^(?:pass|pwd|mot|contra|senha|wacht)/i.test(m[1]);
    if (password ? /[\d\p{P}\p{S}]/u.test(value) : value.length >= 8 && /\d/.test(value) && /[a-z]/i.test(value)) add(from, from + value.length);
  });
  return out;
}

// ---------------------------------------------------------------- all together

const overlaps = (a: Range, b: Range) => a.from < b.to && b.from < a.to;
/** Adds `found` to `kept`: what overlaps a range already there makes it longer (nothing of either is left out). */
function merge(kept: Range[], found: Range[]) {
  for (const r of found) {
    const over = kept.find((k) => overlaps(k, r));
    if (over) { over.from = Math.min(over.from, r.from); over.to = Math.max(over.to, r.to); } else kept.push({ ...r });
  }
}

/** The private values of a text; `\n` between its lines. A value can run over the end of a line. */
export function matchSensitive(raw: string): Range[] {
  const s = raw.split('\n').map(plain).join('\n'), kept: Range[] = [];
  merge(kept, secrets(s, true));
  merge(kept, emails(s, true));
  merge(kept, ibans(s));
  merge(kept, cards(s));
  // digits of a card or an IBAN can look like a phone number: only what stands apart from the values above
  const apart = (r: Range) => !kept.some((k) => overlaps(k, r));
  merge(kept, phones(s).filter(apart));
  if (!s.includes('\n')) return kept;
  // values cut by the end of a line: numbers go on after a space, addresses and keys at once. Only where no line has a
  // whole value of its own.
  const crossing = (r: Range) => s.slice(r.from, r.to).includes('\n') && apart(r);
  const spaced = s.replace(/\n/g, ' ');
  merge(kept, [...ibans(spaced), ...cards(spaced)].filter(crossing));
  merge(kept, phones(spaced).filter((r) => /^\(?\+/.test(spaced.slice(r.from)) && crossing(r)));
  const at: number[] = [];
  let joined = '';
  for (let i = 0; i < s.length; i++) if (s[i] !== '\n') { joined += s[i]; at.push(i); }
  merge(kept, [...secrets(joined, false), ...emails(joined, false)].map((r) => ({ ...r, from: at[r.from], to: at[r.to - 1] + 1 })).filter(crossing));
  return kept;
}

/** Room left around the words (in text heights): recognized boxes can cut the ends of letters. */
const MARGIN = 0.12;

/** The private values in the text of a picture, top to bottom. */
export function findSensitive(lines: TextLine[], doc: DocSize): SensitiveFind[] {
  const out: SensitiveFind[] = [];
  for (const block of blocksOf(piecesOf(lines.filter((l) => l.w > 0 && l.h > 0 && l.text.trim())))) {
    let text = '';
    /** The words of the text with their place in it. */
    const words: { word: Word; line: number; from: number; to: number }[] = [];
    block.forEach((piece, line) => {
      if (line) text += '\n';
      piece.words.forEach((word, i) => {
        if (i && !piece.glued[i]) text += ' ';
        const own = word.text.replace(/\n/g, ' ');
        words.push({ word, line, from: text.length, to: text.length + own.length });
        text += own;
      });
    });
    for (const r of matchSensitive(text)) {
      const hit = words.filter((w) => w.from < r.to && r.from < w.to), boxes: Rect[] = [];
      for (const line of new Set(hit.map((w) => w.line))) {
        const b = bounds(hit.filter((w) => w.line === line).map((w) => w.word)), m = Math.max(1, b.h * MARGIN);
        const box = clipRectToDoc({ x: b.x - m, y: b.y - m, width: b.w + 2 * m, height: b.h + 2 * m }, doc);
        if (box.width > 0 && box.height > 0) boxes.push(box);
      }
      if (boxes.length) out.push({ kind: r.kind, text: text.slice(r.from, r.to).replace(/\s+/g, ' ').trim(), boxes });
    }
  }
  return out.sort((a, b) => a.boxes[0].y - b.boxes[0].y || a.boxes[0].x - b.boxes[0].x);
}

/** Room around a face (parts of its size): a detector's box goes from the eyebrows to the chin, the block hides the whole head. */
const HEAD = { side: 0.25, top: 0.45, bottom: 0.2 };

/** Points around the oval inscribed in `r`. */
const ovalPoints = (r: Rect) => Array.from({ length: 24 }, (_, i) => {
  const a = (i * Math.PI) / 12;
  return { x: r.x + (r.width / 2) * (1 + Math.cos(a)), y: r.y + (r.height / 2) * (1 + Math.sin(a)) };
});
const corners = (r: Rect) => [r.x, r.x + r.width].flatMap((x) => [r.y, r.y + r.height].map((y) => ({ x, y })));

/** `r`, or the oval inscribed in it, holds every point (half a pixel of play). */
function holds(r: Rect, oval: boolean, points: { x: number; y: number }[]): boolean {
  const cx = r.x + r.width / 2, cy = r.y + r.height / 2, rx = r.width / 2 + 0.5, ry = r.height / 2 + 0.5;
  return points.every((p) => { const u = (p.x - cx) / rx, v = (p.y - cy) / ry; return oval ? u * u + v * v <= 1 : Math.abs(u) <= 1 && Math.abs(v) <= 1; });
}

/** The faces of a picture as finds, top to bottom. */
export function faceFinds(faces: FaceBox[], doc: DocSize): SensitiveFind[] {
  return faces.filter((f) => f.w > 0 && f.h > 0).map((f): SensitiveFind => {
    const box = clipRectToDoc({ x: f.x - f.w * HEAD.side, y: f.y - f.h * HEAD.top, width: f.w * (1 + 2 * HEAD.side), height: f.h * (1 + HEAD.top + HEAD.bottom) }, doc);
    // the part of the face in the picture
    const seen = ovalPoints({ x: f.x, y: f.y, width: f.w, height: f.h })
      .map((p) => ({ x: Math.min(Math.max(p.x, 0), doc.width), y: Math.min(Math.max(p.y, 0), doc.height) }));
    return { kind: 'face', text: '', boxes: [box], oval: holds(box, true, seen) };
  }).filter(({ boxes: [b] }) => b.width > 0 && b.height > 0).sort((a, b) => a.boxes[0].y - b.boxes[0].y || a.boxes[0].x - b.boxes[0].x);
}

export function methodOf(kind: SensitiveKind, style: SensitiveStyle): SensitiveMethod {
  const group = styleGroup(kind);
  return group === 'face' ? (style.face === 'solid' ? 'solid' : 'pixelate') : style[group];
}
/** What it hides can sometimes be recovered. */
export const isWeak = (m: SensitiveMethod): boolean => m === 'pixelate' || m === 'blur';
/** `f` is hidden in an oval with this style. */
export const inOval = (f: SensitiveFind, style: SensitiveStyle): boolean => f.kind === 'face' && style.face === 'ellipse' && !!f.oval;

/**
 * The finds not hidden yet: a redaction over all of a find hides it. A pixelated or blurred one counts only for what `style` pixelates
 * or blurs: what is to get something stronger is still proposed.
 */
export function notHidden(finds: SensitiveFind[], annotations: readonly Annotation[], style: SensitiveStyle): SensitiveFind[] {
  const covers = annotations.flatMap((a) => (a.kind === 'redaction' ? [a] : []));
  return finds.filter((f) => !f.boxes.every((b) => {
    const points = inOval(f, style) ? ovalPoints(b) : corners(b), weak = isWeak(methodOf(f.kind, style));
    return covers.some((c) => (weak || !isWeak(c.method)) && holds(c.bounds, c.method !== 'solid' && c.shape === 'ellipse', points));
  }));
}

/** The redactions that hide `finds`. Only solid blocks count as secure (docs/decisions.md D6). */
export const redactionsFor = (finds: SensitiveFind[], style: SensitiveStyle, newId: () => string): Annotation[] =>
  finds.flatMap((f) => f.boxes.map((bounds): Annotation => ({
    kind: 'redaction', id: newId(), bounds, method: methodOf(f.kind, style), ...(inOval(f, style) ? { shape: 'ellipse' as const } : {}),
  })));
