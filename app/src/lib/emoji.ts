// Emoji artwork shared by the canvas layer (rendering), the right panel (picker) and export parity.
// Source of truth: assets/emoji (Microsoft Fluent Emoji Flat, MIT). The Rust renderer embeds the same SVGs.
import manifest from '../../../assets/emoji/manifest.json';

export type EmojiCategory = 'smileys' | 'gestures' | 'symbols' | 'arrows' | 'objects' | 'nature';
export interface EmojiInfo { id: string; char: string; name: string; keywords: string[]; category: EmojiCategory }

export const EMOJI: readonly EmojiInfo[] = manifest as EmojiInfo[];
export const EMOJI_CATEGORIES: { id: EmojiCategory; label: string }[] = [
  { id: 'smileys', label: 'Smileys' }, { id: 'gestures', label: 'Gestures' }, { id: 'symbols', label: 'Symbols' },
  { id: 'arrows', label: 'Arrows' }, { id: 'objects', label: 'Objects' }, { id: 'nature', label: 'Nature' },
];

const urls = import.meta.glob('../../../assets/emoji/*.svg', { eager: true, query: '?url', import: 'default' }) as Record<string, string>;
const byId = new Map<string, string>();
for (const [path, url] of Object.entries(urls)) byId.set(path.slice(path.lastIndexOf('/') + 1, -4), url);
const infoById = new Map(EMOJI.map((e) => [e.id, e]));

/** URL of the emoji's SVG (usable as <image href> / <img src>), or null for an unknown id. */
export function emojiUrl(id: string): string | null { return byId.get(id) ?? null; }
export function emojiInfo(id: string): EmojiInfo | null { return infoById.get(id) ?? null; }

/** Case-insensitive search over name and keywords; empty query returns everything. */
export function searchEmoji(q: string): EmojiInfo[] {
  const t = q.trim().toLowerCase();
  if (!t) return [...EMOJI];
  return EMOJI.filter((e) => e.name.includes(t) || e.keywords.some((k) => k.includes(t)) || e.char === t);
}
