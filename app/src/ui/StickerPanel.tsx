import { useEffect, useMemo, useRef, useState, type CSSProperties, type PointerEvent as ReactPointerEvent, type RefObject } from 'react';
import { keysShown, useKeysShown } from './shortcutHints';
import { t } from '../i18n';
import { DROP_EMOJI_SIZE, STAMPS, type AnnotatorApi, type PlaceItem, type SizeId, type StampId } from '../annotate/toolState';
import type { Color } from '../lib/types';
import { armedOfKind, armedShowsKind } from '../annotate/restyle';
import { useAdvanced } from './advancedMode';
import { GlyphIcon } from './icons';
import { STAMP_GLYPH } from './toolGlyphs';
import { EMOJI, EMOJI_CATEGORIES, emojiInfo, emojiTitle, searchEmoji, useEmojiLang, type EmojiCategory } from '../lib/emoji';
import { emojiAvailable, emojiImage, hasColorEmoji } from '../lib/nativeEmoji';
import type { CanvasHandle } from '../viewer/ImageCanvas';
import { SearchIcon } from './icons';
import { isStringList, loadJson, pushRecent, saveJson } from './storage';

const RECENT_KEY = 'skitch.recentEmoji';
const RECENT_MAX = 16;
const DRAG_THRESHOLD = 5;

type Item = PlaceItem | { type: 'marker' };
interface Drag { item: Item; label: string; src: string | null; x: number; y: number; started: boolean; sx: number; sy: number;
  /** On-screen side (CSS px) the emoji will have once dropped, or null (stamps / no document). */
  px: number | null }

const STAMP_IDS = Object.keys(STAMPS) as StampId[];
const css = (c: Color) => `rgb(${c.r}, ${c.g}, ${c.b})`;

interface Props {
  annotator: AnnotatorApi; canvas: RefObject<CanvasHandle | null>; hasDoc: boolean;
  /** Kept for callers; the panel's tab strip owns the close button. */
  onClose?(): void;
}

export function StickerPanel({ annotator, canvas, hasDoc }: Props) {
  useKeysShown(); // the tooltips follow the "Show shortcuts" switch
  const [query, setQuery] = useState('');
  /** The categories with at least one emoji this system can show. */
  const categories = useMemo(() => EMOJI_CATEGORIES.filter((c) => EMOJI.some((e) => e.category === c.id && emojiAvailable(e.id))), []);
  const [category, setCategory] = useState<EmojiCategory>(() => categories[0]?.id ?? EMOJI_CATEGORIES[0].id);
  const [recent, setRecent] = useState<string[]>(() => loadJson(RECENT_KEY, [], isStringList).filter(emojiAvailable).slice(0, RECENT_MAX));
  const [drag, setDrag] = useState<Drag | null>(null);
  const dragRef = useRef<Drag | null>(null);
  const [advanced] = useAdvanced();
  const live = useRef({ annotator, canvas, hasDoc, advanced }); live.current = { annotator, canvas, hasDoc, advanced };

  // the item the stamp tool places (highlighted in the panel)
  const armed = annotator.tool === 'stamp' ? annotator.stampItem : null;
  const emojiLang = useEmojiLang(); // the search also matches the interface language's emoji names
  const shown = useMemo(() => {
    const found = searchEmoji(query);
    return (query.trim() ? found : found.filter((e) => e.category === category)).filter((e) => emojiAvailable(e.id));
  }, [query, category, emojiLang]);

  /** Dropped at `at` (document px): placed there. Clicked (no `at`): becomes the stamp the next clicks on the image place. */
  const place = (item: Item, at?: { x: number; y: number }, size?: SizeId) => {
    const { annotator: a, hasDoc: has } = live.current;
    if (!has) return;
    if (item.type === 'marker') { a.setTool('marker'); return; }
    if (at) a.place(item, at, size);
    // a kind clicked while the stamp tool places an icon: advanced mode keeps the icon, as the options bar does
    else a.armStamp(item.type === 'stamp' ? armedOfKind(a.tool === 'stamp' ? a.stampItem : null, item.stamp, live.current.advanced) : item);
    if (item.type === 'emoji') {
      setRecent((r) => { const next = pushRecent(r, item.glyph, RECENT_MAX); saveJson(RECENT_KEY, next); return next; });
    }
  };

  /** Screen size of an emoji dropped with DROP_EMOJI_SIZE at the current zoom: document size x view scale. */
  const dropPx = (item: Item): number | null => {
    if (item.type !== 'emoji') return null;
    const { annotator: a, canvas: c } = live.current;
    const side = a.emojiPlacedSize(DROP_EMOJI_SIZE);
    const p0 = c.current?.docToClient({ x: 0, y: 0 }), p1 = c.current?.docToClient({ x: side ?? 0, y: 0 });
    if (!side || !p0 || !p1) return null;
    return Math.abs(p1.x - p0.x);
  };

  const setDragState = (d: Drag | null) => { dragRef.current = d; setDrag(d); };
  const onDown = (e: ReactPointerEvent<HTMLButtonElement>, item: Item, label: string) => {
    if (e.button !== 0) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    // an emoji's picture is made here, when it may be dragged: making those of a whole category takes a good part of a second
    setDragState({ item, label, src: item.type === 'emoji' ? emojiImage(item.glyph) : null, x: e.clientX, y: e.clientY, sx: e.clientX, sy: e.clientY, started: false, px: dropPx(item) });
  };
  const onMove = (e: ReactPointerEvent) => {
    const d = dragRef.current; if (!d) return;
    const started = d.started || Math.hypot(e.clientX - d.sx, e.clientY - d.sy) > DRAG_THRESHOLD;
    setDragState({ ...d, x: e.clientX, y: e.clientY, started, px: started ? dropPx(d.item) : d.px });
  };
  const onUp = (e: ReactPointerEvent) => {
    const d = dragRef.current; setDragState(null);
    if (!d) return;
    if (!d.started) { place(d.item); return; }
    const over = document.elementFromPoint(e.clientX, e.clientY);
    if (!over?.closest('.stage')) return;
    const p = live.current.canvas.current?.clientToDoc(e.clientX, e.clientY);
    if (p) place(d.item, p, d.item.type === 'emoji' ? DROP_EMOJI_SIZE : undefined);
  };
  useEffect(() => {
    if (!drag) return;
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); setDragState(null); } };
    window.addEventListener('keydown', esc, true);
    return () => window.removeEventListener('keydown', esc, true);
  }, [drag]);

  const handlers = (item: Item, label: string) => ({
    onPointerDown: (e: ReactPointerEvent<HTMLButtonElement>) => onDown(e, item, label),
    onPointerMove: onMove, onPointerUp: onUp, onPointerCancel: () => setDragState(null),
    onKeyDown: (e: React.KeyboardEvent) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); place(item); } },
  });
  /** The platform draws color emoji: show them as text (crisp at any size). */
  const native = useMemo(hasColorEmoji, []);
  const emojiItem = (id: string) => {
    const info = emojiInfo(id);
    if (!info || !emojiAvailable(id)) return null;
    return (
      <button key={id} type="button" className="sticker" aria-label={emojiTitle(id, false)} title={emojiTitle(id)} disabled={!hasDoc}
        aria-pressed={armed?.type === 'emoji' && armed.glyph === id}
        {...handlers({ type: 'emoji', glyph: id }, info.name)}>
        {native ? <span className="emoji-char" aria-hidden="true">{info.char}</span> : <img src={emojiImage(id) ?? undefined} alt="" draggable={false} />}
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
          {categories.map((c) => (
            <button key={c.id} type="button" role="tab" aria-selected={category === c.id} className="cat-tab" onClick={() => setCategory(c.id)}>{t(c.label)}</button>
          ))}
        </div>
      )}
      {/* Without a picture the emoji are disabled, so the list itself takes the focus: the keyboard can still scroll it. */}
      <div className="sticker-scroll" role="group" aria-label={t('Emoji')} tabIndex={hasDoc ? undefined : 0}>
        {shown.length ? <div className="sticker-grid">{shown.map((e) => emojiItem(e.id))}</div> : <p className="muted-note">{t('No emoji match “{query}”.', { query })}</p>}
      </div>
      <section className="stamps" aria-label={t('Stamps')}>
        <h3>{t('Stamps')}</h3>
        <div className="stamp-row">
          {STAMP_IDS.map((id) => {
            const st = STAMPS[id];
            return (
              <button key={id} type="button" className="stamp-btn" disabled={!hasDoc} aria-pressed={armedShowsKind(armed, id)} title={t('{name} stamp (double-click it on the image to change its text)', { name: t(st.label) })}
                style={{ '--stamp': css(st.color) } as CSSProperties} {...handlers({ type: 'stamp', stamp: id }, t(st.label))}>
                <span className="stamp-disc" aria-hidden="true"><GlyphIcon g={STAMP_GLYPH[st.symbol]} size={12} /></span>{t(st.label)}
              </button>
            );
          })}
        </div>
        <button type="button" className="step-tool" disabled={!hasDoc} aria-pressed={annotator.tool === 'marker'} title={keysShown() ? t('Step numbers: click the image to place 1, 2, 3… (Esc stops)') : t('Step numbers: click the image to place 1, 2, 3…')}
          {...handlers({ type: 'marker' }, 'Step numbers')}>
          <span className="step-num" aria-hidden="true">1</span><span className="step-num" aria-hidden="true">2</span><span className="step-num" aria-hidden="true">3</span>
          <span>{t('Step numbers')}</span>
        </button>
      </section>
      {drag?.started && (
        <div className="drag-ghost" style={{ left: drag.x, top: drag.y }} aria-hidden="true">
          {drag.src ? <img src={drag.src} alt="" style={drag.px ? { width: drag.px, height: drag.px } : undefined} /> : <span>{t(drag.label)}</span>}
        </div>
      )}
    </aside>
  );
}
