// The icon picker of a stamp ("More icons…", advanced mode): a search field, the recent icons and every bundled icon
// (lib/stampIcons.ts: Fluent UI System Icons, Filled) as a grid of buttons. Picking one closes the popover. Only the
// rows in view are in the page: thousands of icons, about a hundred buttons. Names and keywords are upstream's, in
// English: the search matches English words whatever the interface language.
import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { t } from '../i18n';
import { loadStampIcons, searchStampIcons, stampIconsState, useStampIcons, type StampIcon } from '../lib/stampIcons';
import { isStringList, loadJson, pushRecent, saveJson } from './storage';

const RECENT_KEY = 'skitch.recentStampIcons';
const RECENT_MAX = 16;
/** The grid: cells of CELL px, COLS a row, ROWS rows in view; OVERSCAN more rows are drawn above and below. */
const COLS = 8, CELL = 34, ROWS = 7, OVERSCAN = 2;

/** The recent icons' ids, newest first. */
export function recentStampIcons(): string[] { return loadJson(RECENT_KEY, [], isStringList).slice(0, RECENT_MAX); }
/** Puts `id` first in the recent icons. */
export function rememberStampIcon(id: string): void { saveJson(RECENT_KEY, pushRecent(recentStampIcons(), id, RECENT_MAX)); }

/** A cell of the picker: in the recent icons (`list` 0) or in the results (`list` 1). */
export interface Cell { list: 0 | 1; i: number }

/**
 * Where an arrow, Home, End or Page key moves from `at`, in a picker with `recent` recent icons above `all` results,
 * `cols` a row. `'search'` leaves the grid upwards (to the search field); null when the key is not one of them.
 */
export function moveCell(key: string, at: Cell, recent: number, all: number, cols: number, page: number): Cell | 'search' | null {
  const n = at.list === 0 ? recent : all, col = at.i % cols;
  const other = (list: 0 | 1, i: number): Cell => ({ list, i });
  switch (key) {
    case 'ArrowRight': return at.i + 1 < n ? other(at.list, at.i + 1) : at.list === 0 && all ? other(1, 0) : at;
    case 'ArrowLeft': return at.i > 0 ? other(at.list, at.i - 1) : at.list === 1 && recent ? other(0, recent - 1) : at;
    case 'ArrowDown':
      if (at.i + cols < n) return other(at.list, at.i + cols);
      if (at.list === 0) return all ? other(1, Math.min(col, all - 1)) : at;
      // the last row may be shorter: from the row above it, go to its last cell
      return Math.floor(at.i / cols) < Math.floor((n - 1) / cols) ? other(1, n - 1) : at;
    case 'ArrowUp':
      if (at.i - cols >= 0) return other(at.list, at.i - cols);
      if (at.list === 1 && recent) return other(0, Math.min(Math.floor((recent - 1) / cols) * cols + col, recent - 1));
      return 'search';
    case 'Home': return other(at.list, 0);
    case 'End': return other(at.list, n - 1);
    case 'PageDown': return other(at.list, Math.min(n - 1, at.i + page * cols));
    case 'PageUp': return other(at.list, Math.max(0, at.i - page * cols));
    default: return null;
  }
}

/** The rows of the results to draw for a scroll position (`top`, px from the grid's first row) and a view of `height` px. */
export function visibleRows(top: number, height: number, rows: number, cell: number, overscan: number): [first: number, last: number] {
  const first = Math.max(0, Math.floor(top / cell) - overscan);
  const last = Math.min(rows - 1, Math.ceil((top + height) / cell) - 1 + overscan);
  return [first, last];
}

function IconShape({ icon }: { icon: StampIcon }) {
  return <svg width={20} height={20} viewBox="0 0 24 24" aria-hidden="true" focusable="false">{icon.parts.map((d, i) => <path key={i} d={d} fill="currentColor" />)}</svg>;
}

export function IconPicker({ current, onPick }: { current: string | null; onPick(id: string): void }) {
  const { state, icons } = useStampIcons(true);
  const recentId = useId(), allId = useId(); // the headings that name the two lists
  // opening the picker again after a failed load tries once more
  useEffect(() => { if (stampIconsState() === 'failed') void loadStampIcons(); }, []);
  const [query, setQuery] = useState('');
  const searching = query.trim() !== '';
  const recent = useMemo(() => (icons ? recentStampIcons().map((id) => icons.byId.get(id)).filter((i): i is StampIcon => !!i) : []), [icons]);
  const shown = searching ? [] : recent;
  const found = useMemo(() => (icons ? searchStampIcons(icons, query) : []), [icons, query]);
  const rows = Math.ceil(found.length / COLS);

  const scroller = useRef<HTMLDivElement>(null);
  const grid = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const [top, setTop] = useState(0);
  /** Where the results' first row sits in the scrolled content (below the recent icons and the headings). */
  const [gridTop, setGridTop] = useState(0);
  useLayoutEffect(() => { setGridTop(grid.current?.offsetTop ?? 0); }, [shown.length, searching, icons]);
  /** The cell the arrow keys start from (the only one in the Tab order). */
  const [cursor, setCursor] = useState<Cell>({ list: 1, i: 0 });
  const focusCursor = useRef(false);
  // a new search starts at its first result
  useEffect(() => {
    setCursor({ list: shown.length ? 0 : 1, i: 0 });
    if (scroller.current) scroller.current.scrollTop = 0;
    setTop(0);
  }, [query, shown.length]);
  useLayoutEffect(() => {
    if (!focusCursor.current) return;
    focusCursor.current = false;
    scroller.current?.querySelector<HTMLElement>(`[data-cell="${cursor.list}-${cursor.i}"]`)?.focus({ preventScroll: true });
  }, [cursor, top]);

  const [first, last] = visibleRows(top - gridTop, ROWS * CELL, rows, CELL, OVERSCAN);
  const cells: number[] = [];
  for (let i = first * COLS; i < Math.min(found.length, (last + 1) * COLS); i++) cells.push(i);
  // the cell holding the focus stays in the page when it is scrolled out of view (else the focus would be lost)
  if (cursor.list === 1 && cursor.i < found.length && (cursor.i < first * COLS || cursor.i >= (last + 1) * COLS)) cells.push(cursor.i);

  const pick = (icon: StampIcon) => { rememberStampIcon(icon.id); onPick(icon.id); };
  const moveTo = (to: Cell) => {
    const el = scroller.current;
    if (el) {
      // bring the cell's row into view
      const y = to.list === 1 ? gridTop + Math.floor(to.i / COLS) * CELL : 0;
      const next = to.list === 0 ? 0 : y < el.scrollTop ? y : y + CELL > el.scrollTop + el.clientHeight ? y + CELL - el.clientHeight : el.scrollTop;
      if (next !== el.scrollTop) { el.scrollTop = next; setTop(next); }
    }
    focusCursor.current = true;
    setCursor(to);
  };
  const onKey = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    const to = moveCell(e.key, cursor, shown.length, found.length, COLS, ROWS);
    if (!to) return;
    e.preventDefault();
    if (to === 'search') input.current?.focus(); else moveTo(to);
  };
  const cell = (icon: StampIcon, list: 0 | 1, i: number, placed: boolean) => (
    <button key={`${list}-${icon.id}`} type="button" className="icon-cell" data-cell={`${list}-${i}`} tabIndex={cursor.list === list && cursor.i === i ? 0 : -1}
      aria-pressed={icon.id === current} title={icon.name} aria-label={icon.name}
      style={placed ? { left: (i % COLS) * CELL, top: Math.floor(i / COLS) * CELL } : undefined}
      onFocus={() => setCursor({ list, i })} onClick={() => pick(icon)}>
      <IconShape icon={icon} />
    </button>
  );
  return (
    <div className="pop center icon-pop" role="dialog" aria-label={t('Icons')}>
      <input ref={input} type="search" className="icon-search" value={query} placeholder={t('Search icons')} aria-label={t('Search icons')} spellCheck={false} autoFocus
        onChange={(e) => setQuery(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown' && (shown.length || found.length)) { e.preventDefault(); moveTo({ list: shown.length ? 0 : 1, i: 0 }); }
          else if (e.key === 'Enter' && searching && found.length) { e.preventDefault(); pick(found[0]); }
        }} />
      {!icons ? (
        <p className="icon-note" role="status">{state === 'failed' ? t('The icons could not be loaded.') : t('Loading icons…')}</p>
      ) : (
        <div ref={scroller} className="icon-scroll" style={{ height: ROWS * CELL }} onScroll={(e) => setTop(e.currentTarget.scrollTop)} onKeyDown={onKey}>
          {shown.length > 0 && (
            <>
              <div className="icon-head" id={recentId}>{t('Recent')}</div>
              <div className="icon-recent" role="group" aria-labelledby={recentId}>{shown.map((icon, i) => cell(icon, 0, i, false))}</div>
            </>
          )}
          <div className="icon-head" id={allId} role="status">{searching ? t('Results: {n}', { n: found.length }) : t('All icons: {n}', { n: found.length })}</div>
          {found.length === 0 && <p className="icon-note">{t('No icon matches “{query}”. Icon names are in English.', { query: query.trim() })}</p>}
          <div ref={grid} className="icon-grid" role="group" aria-labelledby={allId} style={{ height: rows * CELL }}>
            {cells.map((i) => cell(found[i], 1, i, true))}
          </div>
        </div>
      )}
      <p className="icon-credit">{t('Fluent UI System Icons by Microsoft (MIT licence)')}</p>
    </div>
  );
}
