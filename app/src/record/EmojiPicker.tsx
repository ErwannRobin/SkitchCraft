// The emoji tool's picker in the recording bar's popup: a search field, the recent emoji (shared with the stickers panel) and
// the emoji of a category (tabs). Picking one closes the popup; the emoji tool then places it at each click.
import { useMemo, useState } from 'react';
import { t } from '../i18n';
import { EMOJI_CATEGORIES, emojiInfo, emojiUrl, searchEmoji, type EmojiCategory } from '../lib/emoji';
import { emojiImage } from '../lib/nativeEmoji';
import { isStringList, loadJson, pushRecent, saveJson } from '../ui/storage';

/** The stickers panel's list of recent emoji: the two pickers share it. */
const RECENT_KEY = 'skitch.recentEmoji';
const RECENT_MAX = 16;
/** The emoji shown on each category's tab. */
const TAB_FACE: Record<EmojiCategory, string> = { smileys: '1f600', gestures: '1f44d', symbols: '2764', arrows: '27a1', objects: '1f4cc', nature: '2600' };

const Face = ({ id }: { id: string }) => {
  const src = emojiImage(id) ?? emojiUrl(id);
  return src ? <img src={src} alt="" draggable={false} /> : <span>{emojiInfo(id)?.char}</span>;
};

export function EmojiPicker({ current, onPick }: { current: string; onPick(id: string): void }) {
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState<EmojiCategory>(() => emojiInfo(current)?.category ?? EMOJI_CATEGORIES[0].id);
  const recent = useMemo(() => loadJson(RECENT_KEY, [], isStringList).filter((id) => emojiUrl(id)).slice(0, RECENT_MAX), []);
  const found = useMemo(() => searchEmoji(query), [query]);
  const searching = query.trim() !== '';
  const shown = searching ? found : found.filter((e) => e.category === category);
  const pick = (id: string) => { saveJson(RECENT_KEY, pushRecent(recent, id, RECENT_MAX)); onPick(id); };
  const cell = (id: string) => {
    const name = t(emojiInfo(id)?.name ?? 'Emoji');
    return (
      <button key={id} type="button" className="rec-emoji-cell" aria-pressed={id === current} title={name} aria-label={name} onClick={() => pick(id)}>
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
          {EMOJI_CATEGORIES.map((c) => (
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
