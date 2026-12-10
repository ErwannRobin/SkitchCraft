// Emoji shared by the canvas layer (rendering), the pickers and export parity.
// The list is every standard emoji (assets/emoji/unicode.json, from Unicode's emoji-test.txt); the pickers show the ones
// the system's emoji font draws (see nativeEmoji.ts). A curated subset also has bundled artwork (assets/emoji, Microsoft
// Fluent Emoji Flat, MIT), used where the platform has no colour emoji font; the Rust renderer embeds the same SVGs.
import manifest from '../../../assets/emoji/manifest.json';
import unicode from '../../../assets/emoji/unicode.json';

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

/** Case-insensitive search over name and keywords; empty query returns everything. */
export function searchEmoji(q: string): EmojiInfo[] {
  const t = q.trim().toLowerCase();
  if (!t) return [...EMOJI];
  return EMOJI.filter((e) => e.name.includes(t) || e.keywords.some((k) => k.includes(t)) || e.char === t || e.char === q.trim());
}
