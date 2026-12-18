// The emoji tool's picker in the recording bar's popup: a search field, the recent emoji (shared with the stickers panel) and
// the emoji of a category (tabs). Picking one closes the popup; the emoji tool then places it at each click.
import { useMemo, useState } from 'react';
import { t } from '../i18n';
import { EMOJI, EMOJI_CATEGORIES, emojiInfo, emojiTitle, searchEmoji, useEmojiLang, type EmojiCategory } from '../lib/emoji';
import { emojiAvailable, emojiImage, hasColourEmoji, systemDrawsEmoji } from '../lib/nativeEmoji';
import { isStringList, loadJson, pushRecent, saveJson } from '../ui/storage';

/** The stickers panel's list of recent emoji: the two pickers share it. */
const RECENT_KEY = 'skitch.recentEmoji';
const RECENT_MAX = 16;
/** The emoji shown on each category's tab (all have bundled artwork). */
const TAB_FACE: Record<EmojiCategory, string> = {
  smileys: '1f600', people: '1f44d', nature: '1f340', food: '1f355', travel: '1f680', activities: '1f389', objects: '1f4cc', symbols: '2705', flags: '1f3c1',
};

/** An emoji as text when the system font draws it (no bitmap per cell), else its bundled artwork. */
const Face = ({ id }: { id: string }) => {
  const info = emojiInfo(id);
  if (info && hasColourEmoji() && systemDrawsEmoji(info.char)) return <span className="rec-emoji-char" aria-hidden="true">{info.char}</span>;
  const src = emojiImage(id);
  return src ? <img src={src} alt="" draggable={false} /> : <span>{info?.char}</span>;
};

export function EmojiPicker({ current, onPick }: { current: string; onPick(id: string): void }) {
  const [query, setQuery] = useState('');
  /** The categories with at least one emoji this system can show. */
  const categories = useMemo(() => EMOJI_CATEGORIES.filter((c) => EMOJI.some((e) => e.category === c.id && emojiAvailable(e.id))), []);
  const [category, setCategory] = useState<EmojiCategory>(() => emojiInfo(current)?.category ?? categories[0]?.id ?? EMOJI_CATEGORIES[0].id);
  const recent = useMemo(() => loadJson(RECENT_KEY, [], isStringList).filter(emojiAvailable).slice(0, RECENT_MAX), []);
  const searching = query.trim() !== '';
  const emojiLang = useEmojiLang(); // the search also matches the interface language's emoji names
  const shown = useMemo(() => {
    const found = searchEmoji(query);
    return (searching ? found : found.filter((e) => e.category === category)).filter((e) => emojiAvailable(e.id));
  }, [query, searching, category, emojiLang]);
  const pick = (id: string) => { saveJson(RECENT_KEY, pushRecent(recent, id, RECENT_MAX)); onPick(id); };
  const cell = (id: string) => {
    return (
      <button key={id} type="button" className="rec-emoji-cell" aria-pressed={id === current} title={emojiTitle(id)} aria-label={emojiTitle(id, false)} onClick={() => pick(id)}>
        <Face id={id} />
      </button>
    );
  };
  return (
    <div className="rec-emoji-picker">
      {/* typing in it would otherwise reach the bar's tool keys: the bar leaves keys typed in a field alone */}
      <input type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder={t('Search emoji')} aria-label={t('Search emoji')}
        spellCheck={false} autoFocus />
      {!searching && (
        <div className="rec-emoji-tabs" role="tablist">
          {categories.map((c) => (
            <button key={c.id} type="button" role="tab" aria-selected={c.id === category} title={t(c.label)} aria-label={t(c.label)} onClick={() => setCategory(c.id)}>
              <Face id={TAB_FACE[c.id]} />
            </button>
          ))}
        </div>
      )}
      <div className="rec-emoji-scroll">
        {!searching && recent.length > 0 && (
          <>
            <div className="rec-emoji-head">{t('Recent')}</div>
            <div className="rec-emoji-grid">{recent.map(cell)}</div>
            <div className="rec-emoji-head">{t(EMOJI_CATEGORIES.find((c) => c.id === category)!.label)}</div>
          </>
        )}
        <div className="rec-emoji-grid">{shown.map((e) => cell(e.id))}</div>
      </div>
    </div>
  );
}
