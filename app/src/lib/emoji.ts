// Emoji shared by the canvas layer (rendering), the pickers and export parity.
// The list is every standard emoji (assets/emoji/unicode.json, from Unicode's emoji-test.txt); the pickers show the ones
// the system's emoji font draws (see nativeEmoji.ts). A curated subset also has bundled artwork (assets/emoji, Microsoft
// Fluent Emoji Flat, MIT), used where the platform has no colour emoji font; the Rust renderer embeds the same SVGs.
import manifest from '../../../assets/emoji/manifest.json';
import unicode from '../../../assets/emoji/unicode.json';
import shortcodeData from '../../../assets/emoji/shortcodes.json';
import { useEffect, useState } from 'react';
import { currentLang, useLang } from '../i18n';

export type EmojiCategory = 'smileys' | 'people' | 'nature' | 'food' | 'travel' | 'activities' | 'objects' | 'symbols' | 'flags';
export interface EmojiInfo { id: string; char: string; name: string; keywords: string[]; category: EmojiCategory }

/** Emoji id: the hex code points joined by '-', without the variation selector U+FE0F (`1f600`, `2764`, `1f3f3-200d-1f308`). */
export function emojiId(char: string): string {
  return Array.from(char, (c) => c.codePointAt(0)!).filter((cp) => cp !== 0xfe0f).map((cp) => cp.toString(16)).join('-');
}

const keywords = new Map((manifest as { id: string; keywords: string[] }[]).map((e) => [e.id, e.keywords]));
const groups = unicode.groups as EmojiCategory[];

export const EMOJI: readonly EmojiInfo[] = (unicode.emoji as [string, string, number][]).map(([char, name, group]) => {
  const id = emojiId(char);
  return { id, char, name, keywords: keywords.get(id) ?? [], category: groups[group] };
});
export const EMOJI_CATEGORIES: { id: EmojiCategory; label: string }[] = [
  { id: 'smileys', label: 'Smileys' }, { id: 'people', label: 'People' }, { id: 'nature', label: 'Nature' },
  { id: 'food', label: 'Food' }, { id: 'travel', label: 'Travel' }, { id: 'activities', label: 'Activities' },
  { id: 'objects', label: 'Objects' }, { id: 'symbols', label: 'Symbols' }, { id: 'flags', label: 'Flags' },
];

const urls = import.meta.glob('../../../assets/emoji/*.svg', { eager: true, query: '?url', import: 'default' }) as Record<string, string>;
const byId = new Map<string, string>();
for (const [path, url] of Object.entries(urls)) byId.set(path.slice(path.lastIndexOf('/') + 1, -4), url);
const infoById = new Map(EMOJI.map((e) => [e.id, e]));

/** URL of the emoji's bundled SVG (usable as <image href> / <img src>), or null when it has none. */
export function emojiUrl(id: string): string | null { return byId.get(id) ?? null; }
export function emojiInfo(id: string): EmojiInfo | null { return infoById.get(id) ?? null; }

// --- Search -------------------------------------------------------------------------------------------------------------
// The search matches the English name and keywords, the Slack / GitHub shortcodes (assets/emoji/shortcodes.json) and the
// CLDR names and keywords of the interface language (assets/emoji/i18n/<lang>.json, loaded on demand, see useEmojiLang).

const shortcodes = shortcodeData as Record<string, string[]>;
const langLoaders = import.meta.glob<{ default: Record<string, string[]> }>('../../../assets/emoji/i18n/*.json');
/** Raw CLDR words per language: [name, keyword, …] by emoji id. */
const langWords = new Map<string, Record<string, string[]>>();
const langPending = new Map<string, Promise<boolean>>();

/** The emoji's Slack / GitHub shortcodes, without colons (`+1`, `thumbsup`). */
export function emojiShortcodes(id: string): string[] { return shortcodes[id] ?? []; }

/** True once the search words of `lang` are loaded (or `lang` has none). */
export function emojiLangLoaded(lang: string): boolean { return langWords.has(lang) || !langLoaders[`../../../assets/emoji/i18n/${lang}.json`]; }

/** Loads the CLDR names and keywords of `lang`; false when there are none for it. */
export function loadEmojiLang(lang: string): Promise<boolean> {
  if (langWords.has(lang)) return Promise.resolve(true);
  const load = langLoaders[`../../../assets/emoji/i18n/${lang}.json`];
  if (!load) return Promise.resolve(false);
  let p = langPending.get(lang);
  if (!p) {
    p = load().then((m) => { langWords.set(lang, m.default); index.delete(lang); return true; }, () => false).finally(() => langPending.delete(lang));
    langPending.set(lang, p);
  }
  return p;
}

/** The emoji's name in `lang` (CLDR) when it is loaded, else its English name. */
export function emojiName(id: string, lang = currentLang()): string {
  return langWords.get(lang)?.[id]?.[0] ?? infoById.get(id)?.name ?? id;
}

/** Label of an emoji cell: its name in the interface language and, for the tooltip, its first shortcode (`:+1:`). */
export function emojiTitle(id: string, withShortcode = true): string {
  const name = emojiName(id), code = withShortcode ? emojiShortcodes(id)[0] : undefined;
  return code ? `${name}  :${code}:` : name;
}

/** Folds text for matching: lower case, no Latin accents (é → e, œ → oe), hiragana for katakana, full/half width unified,
 *  `_` and runs of spaces as one space. */
export function foldSearch(s: string): string {
  return s.normalize('NFKD').toLowerCase()
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[\u30a1-\u30f6]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0x60))
    .replace(/œ/g, 'oe').replace(/æ/g, 'ae').replace(/ß/g, 'ss').replace(/[‘’ʼ]/g, "'")
    .replace(/[_\s]+/g, ' ').trim().normalize('NFC');
}

/** Folded search words of one emoji: shortcodes, names (English + the language's) and keywords. */
interface Words { codes: string[]; names: string[]; keywords: string[] }
/** Words by language, in EMOJI order ('' = without CLDR words). */
const index = new Map<string, Words[]>();
const uniq = (a: string[]) => [...new Set(a.map(foldSearch).filter(Boolean))];

function wordsFor(lang: string): Words[] {
  const key = langWords.has(lang) ? lang : '';
  let w = index.get(key);
  if (!w) {
    const en = langWords.get('en'), loc = key && key !== 'en' ? langWords.get(key) : undefined;
    w = EMOJI.map((e) => {
      const enw = en?.[e.id] ?? [], lw = loc?.[e.id] ?? [];
      return {
        codes: uniq(emojiShortcodes(e.id)),
        names: uniq([e.name, ...lw.slice(0, 1)]),
        keywords: uniq([...e.keywords, ...enw.slice(1), ...lw.slice(1)]),
      };
    });
    index.set(key, w);
  }
  return w;
}
// English words are searched in every language: they join the index once loaded.
const withEnglish = (lang: string) => (langWords.has(lang) || !langWords.has('en') ? lang : 'en');

/** Rank of a match in `list` (lower is better), or Infinity: exact, prefix, start of a word, anywhere. */
function rank(list: string[], q: string, exact: number): number {
  let best = Infinity;
  for (const w of list) {
    const r = w === q ? exact : w.startsWith(q) ? exact + 2 : w.includes(' ' + q) ? exact + 3 : w.includes(q) ? exact + 4 : Infinity;
    if (r < best) best = r;
  }
  return best;
}

/**
 * Searches the emoji: Slack / GitHub shortcodes (`:+1:`, `:tada`, `thumbsup`), English names and keywords, and the
 * names and keywords of `lang` once loaded (`loadEmojiLang`). Accents and case are ignored. Best matches first:
 * shortcode, then name, then keyword; exact, then prefix, then start of a word, then anywhere. Empty query: everything.
 */
export function searchEmoji(q: string, lang = currentLang()): EmojiInfo[] {
  const raw = q.trim();
  const t = foldSearch(raw.replace(/^:+|:+$/g, ''));
  if (!t) return [...EMOJI];
  const words = wordsFor(withEnglish(lang));
  const hits: { e: EmojiInfo; r: number; i: number }[] = [];
  EMOJI.forEach((e, i) => {
    const w = words[i];
    const r = e.char === raw || e.char.replace(/\uFE0F/g, '') === raw.replace(/\uFE0F/g, '') ? 0
      : Math.min(rank(w.codes, t, 0), rank(w.names, t, 1), rank(w.keywords, t, 2));
    if (r !== Infinity) hits.push({ e, r, i });
  });
  return hits.sort((a, b) => a.r - b.r || a.i - b.i).map((h) => h.e);
}

/** Loads the emoji words of the interface language (and English) and re-renders when they arrive. Returns a key that
 *  changes then: use it as a memo dependency of a search. */
export function useEmojiLang(): string {
  const lang = useLang();
  const [, setTick] = useState(0);
  useEffect(() => {
    let live = true;
    for (const l of new Set(['en', lang])) if (!langWords.has(l)) void loadEmojiLang(l).then((ok) => { if (ok && live) setTick((n) => n + 1); });
    return () => { live = false; };
  }, [lang]);
  return `${lang}:${langWords.has('en')}:${langWords.has(lang)}`;
}
