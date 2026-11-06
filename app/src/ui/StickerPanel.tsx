import { useEffect, useMemo, useRef, useState, type CSSProperties, type PointerEvent as ReactPointerEvent, type RefObject } from 'react';
import { t } from '../i18n';
import { STAMPS, type AnnotatorApi, type PlaceItem, type StampId } from '../annotate/toolState';
import type { Color } from '../lib/types';
import { GlyphIcon } from './icons';
import { STAMP_GLYPH } from './toolGlyphs';
import { EMOJI, EMOJI_CATEGORIES, emojiInfo, emojiUrl, searchEmoji, type EmojiCategory } from '../lib/emoji';
import { emojiImage, nativeEmoji } from '../lib/nativeEmoji';
import type { CanvasHandle } from '../viewer/ImageCanvas';
import { SearchIcon } from './icons';
import { isStringList, loadJson, pushRecent, saveJson } from './storage';

const RECENT_KEY = 'skitch.recentEmoji';
const RECENT_MAX = 16;
const DRAG_THRESHOLD = 5;

type Item = PlaceItem | { type: 'marker' };
interface Drag { item: Item; label: string; src: string | null; x: number; y: number; started: boolean; sx: number; sy: number }

const STAMP_IDS = Object.keys(STAMPS) as StampId[];
const css = (c: Color) => `rgb(${c.r}, ${c.g}, ${c.b})`;

interface Props {
  annotator: AnnotatorApi; canvas: RefObject<CanvasHandle | null>; hasDoc: boolean;
  /** Kept for callers; the panel's tab strip owns the close button. */
  onClose?(): void;
}

export function StickerPanel({ annotator, canvas, hasDoc }: Props) {
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState<EmojiCategory>(EMOJI_CATEGORIES[0].id);
  const [recent, setRecent] = useState<string[]>(() => loadJson(RECENT_KEY, [], isStringList).filter((id) => emojiUrl(id)).slice(0, RECENT_MAX));
  const [drag, setDrag] = useState<Drag | null>(null);
  const dragRef = useRef<Drag | null>(null);
  const live = useRef({ annotator, canvas, hasDoc }); live.current = { annotator, canvas, hasDoc };

  const results = useMemo(() => searchEmoji(query), [query]);
  const shown = query.trim() ? results : results.filter((e) => e.category === category);

  const place = (item: Item, at?: { x: number; y: number }) => {
    const { annotator: a, canvas: c, hasDoc: has } = live.current;
    if (!has) return;
    if (item.type === 'marker') { a.setTool('marker'); return; }
    const p = at ?? c.current?.viewCenter();
    if (!p) return;
    a.place(item, p);
    if (item.type === 'emoji') {
      setRecent((r) => { const next = pushRecent(r, item.glyph, RECENT_MAX); saveJson(RECENT_KEY, next); return next; });
    }
  };

  const setDragState = (d: Drag | null) => { dragRef.current = d; setDrag(d); };
  const onDown = (e: ReactPointerEvent<HTMLButtonElement>, item: Item, label: string, src: string | null) => {
    if (e.button !== 0) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    setDragState({ item, label, src, x: e.clientX, y: e.clientY, sx: e.clientX, sy: e.clientY, started: false });
  };
  const onMove = (e: ReactPointerEvent) => {
    const d = dragRef.current; if (!d) return;
    const started = d.started || Math.hypot(e.clientX - d.sx, e.clientY - d.sy) > DRAG_THRESHOLD;
    setDragState({ ...d, x: e.clientX, y: e.clientY, started });
  };
  const onUp = (e: ReactPointerEvent) => {
    const d = dragRef.current; setDragState(null);
    if (!d) return;
    if (!d.started) { place(d.item); return; }
    const over = document.elementFromPoint(e.clientX, e.clientY);
    if (!over?.closest('.stage')) return;
    const p = live.current.canvas.current?.clientToDoc(e.clientX, e.clientY);
    if (p) place(d.item, p);
  };
  useEffect(() => {
    if (!drag) return;
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); setDragState(null); } };
    window.addEventListener('keydown', esc, true);
    return () => window.removeEventListener('keydown', esc, true);
  }, [drag]);

  const handlers = (item: Item, label: string, src: string | null) => ({
    onPointerDown: (e: ReactPointerEvent<HTMLButtonElement>) => onDown(e, item, label, src),
    onPointerMove: onMove, onPointerUp: onUp, onPointerCancel: () => setDragState(null),
    onKeyDown: (e: React.KeyboardEvent) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); place(item); } },
  });
  /** The platform draws colour emoji: show them as text (crisp at any size). */
  const native = useMemo(() => EMOJI.length > 0 && nativeEmoji(EMOJI[0].id) != null, []);
  const emojiItem = (id: string) => {
    const info = emojiInfo(id); const src = emojiImage(id);
    if (!info || !src) return null;
    return (
      <button key={id} type="button" className="sticker" aria-label={t(info.name)} title={t(info.name)} disabled={!hasDoc}
        {...handlers({ type: 'emoji', glyph: id }, info.name, src)}>
        {native ? <span className="emoji-char" aria-hidden="true">{info.char}</span> : <img src={src} alt="" draggable={false} />}
      </button>
    );
  };

  return (
    <aside className="panel stickers" aria-label={t('Stickers')}>
      <label className="search">
        <SearchIcon />
        <input type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder={t('Search emoji')} aria-label={t('Search emoji')} spellCheck={false}
          onKeyDown={(e) => { if (e.key === 'Escape' && query) { e.stopPropagation(); setQuery(''); } }} />
      </label>
      {!query.trim() && recent.length > 0 && (
        <section aria-label={t('Recent')}>
          <h3>{t('Recent')}</h3>
          <div className="sticker-grid recent">{recent.map(emojiItem)}</div>
        </section>
      )}
      {!query.trim() && (
        <div className="cat-tabs" role="tablist" aria-label={t('Categories')}>
          {EMOJI_CATEGORIES.map((c) => (
            <button key={c.id} type="button" role="tab" aria-selected={category === c.id} className="cat-tab" onClick={() => setCategory(c.id)}>{t(c.label)}</button>
          ))}
        </div>
      )}
      <div className="sticker-scroll">
        {shown.length ? <div className="sticker-grid">{shown.map((e) => emojiItem(e.id))}</div> : <p className="muted-note">No emoji match “{query}”.</p>}
      </div>
      <section className="stamps" aria-label={t('Stamps')}>
        <h3>{t('Stamps')}</h3>
        <div className="stamp-row">
          {STAMP_IDS.map((id) => {
            const st = STAMPS[id];
            return (
              <button key={id} type="button" className="stamp-btn" disabled={!hasDoc} title={t('{name} stamp (double-click it on the image to change its text)', { name: t(st.label) })}
                style={{ '--stamp': css(st.color) } as CSSProperties} {...handlers({ type: 'stamp', stamp: id }, t(st.label), null)}>
                <span className="stamp-disc" aria-hidden="true"><GlyphIcon g={STAMP_GLYPH[st.symbol]} size={12} /></span>{t(st.label)}
              </button>
            );
          })}
        </div>
        <button type="button" className="step-tool" disabled={!hasDoc} title={t('Step numbers: click the image to place 1, 2, 3… (Esc stops)')}
          {...handlers({ type: 'marker' }, 'Step numbers', null)}>
          <span className="step-num" aria-hidden="true">1</span><span className="step-num" aria-hidden="true">2</span><span className="step-num" aria-hidden="true">3</span>
          <span>{t('Step numbers')}</span>
        </button>
      </section>
      {drag?.started && (
        <div className="drag-ghost" style={{ left: drag.x, top: drag.y }} aria-hidden="true">
          {drag.src ? <img src={drag.src} alt="" /> : <span>{t(drag.label)}</span>}
        </div>
      )}
    </aside>
  );
}
