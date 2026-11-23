/**
 * Folder as a virtualized thumbnail grid.
 *
 * Usage (the parent owns sort and size state, and orders `listing.entries` by `sort`;
 * `onOpen`, `current` and `onCompare` use indices into that listing):
 *
 *   <GridView listing={listing} backend={backend} current={index} annotated={annotated}
 *     sort={sort} onSort={setSort} thumbSize={size} onThumbSize={setSize}
 *     onOpen={(i) => { openIndex(i); setGrid(false); }} onClose={() => setGrid(false)}
 *     onCompare={(a, b) => compare(a, b)} />
 *
 * Keys: arrows, Home/End, PageUp/PageDown move; Enter or Space open; Esc closes.
 * Double-click opens; Cmd/Ctrl-click compares the focused item with the clicked one.
 */
import { memo, useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { t } from '../i18n';
import type { KeyboardEvent, MouseEvent } from 'react';
import type { Backend } from '../lib/backend';
import type { FolderEntry, FolderListing } from '../lib/types';
import { SORT_KEYS, formatBytes, formatDate } from './gridMeta';
import type { SortChoice, SortKey } from './gridMeta';
import {
  THUMB_MAX, THUMB_MIN, anchorScrollTop, centerScrollTop, clampThumbSize, computeLayout, pageRows, revealScrollTop, rowTop, visibleRange,
} from './gridLayout';
import type { GridLayout, VisibleRange } from './gridLayout';
import { isNavKey, navigate } from './gridNav';
import { Thumb } from './Thumb';
import './folder.css';
import { keyTip, useKeysShown } from '../ui/shortcutHints';

export type { SortChoice, SortKey };

export interface GridViewProps {
  listing: FolderListing;
  backend: Backend;
  /** Index shown in the viewer (highlighted, scrolled into view on mount). */
  current: number | null;
  /** Paths with annotations (badge). */
  annotated?: ReadonlySet<string>;
  sort: SortChoice;
  onSort(s: SortChoice): void;
  /** Thumbnail width in px, 96..256. */
  thumbSize: number;
  onThumbSize(px: number): void;
  /** Enter, Space, double-click. */
  onOpen(index: number): void;
  /** Esc, Back button. */
  onClose(): void;
  /** Two picked items for side-by-side comparison (Cmd/Ctrl-click the second). */
  onCompare?(a: number, b: number): void;
}

const EMPTY: VisibleRange = { firstRow: 0, lastRow: -1, first: 0, last: -1 };

interface CellProps {
  backend: Backend;
  id: string; index: number; col: number; entry: FolderEntry; url: string;
  selected: boolean; current: boolean; annotated: boolean;
}

const Cell = memo(function Cell({ backend, id, index, col, entry, url, selected, current, annotated }: CellProps) {
  const meta = [formatBytes(entry.size), formatDate(entry.modifiedMs)].filter(Boolean).join(' · ');
  return (
    <div role="gridcell" id={id} data-i={index} aria-colindex={col + 1} aria-selected={selected}
      aria-current={current ? 'true' : undefined} aria-label={`${entry.name}${annotated ? ', has annotations' : ''}`}
      className={`g-cell${selected ? ' is-selected' : ''}${current ? ' is-current' : ''}`} title={meta ? `${entry.name}\n${meta}` : entry.name}>
      <div className="g-thumb">
        <Thumb entry={entry} url={url} backend={backend} />
        {annotated && <b className="g-badge" aria-hidden="true" />}
        {meta && <span className="g-meta">{meta}</span>}
      </div>
      <span className="g-name">{t(entry.name)}</span>
    </div>
  );
});

function SortMenu({ sort, onSort }: { sort: SortChoice; onSort(s: SortChoice): void }) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const label = t(SORT_KEYS.find((k) => k.key === sort.key)?.label ?? 'Name');
  useEffect(() => {
    if (!open) return;
    const away = (e: PointerEvent) => { if (!box.current?.contains(e.target as Node)) setOpen(false); };
    document.addEventListener('pointerdown', away);
    box.current?.querySelector<HTMLElement>('[aria-checked="true"]')?.focus();
    return () => document.removeEventListener('pointerdown', away);
  }, [open]);
  const keys = (e: KeyboardEvent) => {
    if (e.key === 'Escape') { e.stopPropagation(); setOpen(false); box.current?.querySelector<HTMLElement>('.g-sort-btn')?.focus(); return; }
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
    const items = [...(box.current?.querySelectorAll<HTMLElement>('[role="menuitemradio"]') ?? [])];
    const at = items.indexOf(document.activeElement as HTMLElement);
    items[(at + (e.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length]?.focus();
    e.preventDefault();
  };
  const item = (checked: boolean, text: string, pick: () => void) => (
    <button role="menuitemradio" aria-checked={checked} onClick={() => { pick(); setOpen(false); }}>
      <span className="g-check" aria-hidden="true">{checked ? '✓' : ''}</span>{text}
    </button>
  );
  return (
    <div className="g-sort" ref={box} onKeyDown={keys}>
      <button className="g-sort-btn" aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
        {t('Sort: {by}', { by: label })} <span aria-hidden="true">{sort.descending ? '↓' : '↑'}</span>
        <span className="sr-only">{sort.descending ? 'descending' : 'ascending'}</span>
      </button>
      {open && (
        <div className="g-menu" role="menu" aria-label={t('Sort by')}>
          {SORT_KEYS.map((k) => <div key={k.key} role="none">{item(sort.key === k.key, t(k.label), () => onSort({ ...sort, key: k.key }))}</div>)}
          <hr role="separator" />
          <div role="none">{item(!sort.descending, 'Ascending', () => onSort({ ...sort, descending: false }))}</div>
          <div role="none">{item(sort.descending, 'Descending', () => onSort({ ...sort, descending: true }))}</div>
        </div>
      )}
    </div>
  );
}

export function GridView({ listing, backend, current, annotated, sort, onSort, thumbSize, onThumbSize, onOpen, onClose, onCompare }: GridViewProps) {
  useKeysShown(); // tooltips follow the "Show shortcuts" switch
  const n = listing.entries.length;
  const uid = useId();
  const scroller = useRef<HTMLDivElement>(null);
  const [view, setView] = useState({ w: 0, h: 0 });
  const [range, setRange] = useState<VisibleRange>(EMPTY);
  const [focus, setFocus] = useState<number | null>(() => (n ? Math.min(n - 1, Math.max(0, current ?? 0)) : null));
  const fi = focus == null || n === 0 ? null : Math.min(focus, n - 1);

  const layout = useMemo(() => computeLayout(view.w, thumbSize, n), [view.w, thumbSize, n]);
  const layoutRef = useRef<GridLayout>(layout);
  const prevLayout = useRef<GridLayout | null>(null);
  const ready = view.w > 0 && view.h > 0;

  const update = useCallback(() => {
    const el = scroller.current; if (!el) return;
    const r = visibleRange(el.scrollTop, el.clientHeight, layoutRef.current, n);
    setRange((p) => (p.firstRow === r.firstRow && p.lastRow === r.lastRow && p.last === r.last ? p : r));
  }, [n]);

  // Measure; scroll updates are coalesced to one per frame.
  useLayoutEffect(() => {
    const el = scroller.current!;
    const measure = () => setView((v) => (v.w === el.clientWidth && v.h === el.clientHeight ? v : { w: el.clientWidth, h: el.clientHeight }));
    measure();
    const ro = new ResizeObserver(measure); ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const raf = useRef(0);
  const onScroll = useCallback(() => {
    if (raf.current) return;
    raf.current = requestAnimationFrame(() => { raf.current = 0; update(); });
  }, [update]);
  useEffect(() => () => { if (raf.current) cancelAnimationFrame(raf.current); }, []);

  // Layout change: keep the top item in place, then refresh the range.
  useLayoutEffect(() => {
    const el = scroller.current!;
    const prev = prevLayout.current;
    layoutRef.current = layout; prevLayout.current = layout;
    if (prev && ready && (prev.cols !== layout.cols || prev.rowH !== layout.rowH)) {
      const t = anchorScrollTop(el.scrollTop, prev, layout, view.h);
      if (t !== el.scrollTop) el.scrollTop = t;
    }
    update();
  }, [layout, view.h, ready, update]);

  // Keep the focused item visible.
  useLayoutEffect(() => {
    const el = scroller.current!;
    if (fi == null || !ready) return;
    const t = revealScrollTop(fi, layoutRef.current, el.scrollTop, el.clientHeight);
    if (t !== el.scrollTop) el.scrollTop = t;
    update();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fi]);

  // On mount (and for a new listing): focus the grid and centre the current item.
  const shownFor = useRef<number | null>(null);
  useLayoutEffect(() => {
    if (!ready || shownFor.current === listing.listingId) return;
    const first = shownFor.current === null;
    shownFor.current = listing.listingId;
    const start = n ? Math.min(n - 1, Math.max(0, current ?? 0)) : null;
    if (!first) setFocus(start);
    const el = scroller.current!;
    if (start != null && current != null) el.scrollTop = centerScrollTop(start, layoutRef.current, el.clientHeight);
    update();
    el.focus({ preventScroll: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, listing.listingId]);

  const idOf = (i: number) => `${uid}-c${i}`;
  const indexAt = (e: MouseEvent): number => {
    const cell = (e.target as HTMLElement).closest<HTMLElement>('[data-i]');
    return cell ? Number(cell.dataset.i) : -1;
  };
  const onClick = (e: MouseEvent) => {
    const i = indexAt(e); if (i < 0) return;
    if ((e.metaKey || e.ctrlKey) && onCompare) {
      const a = fi ?? current;
      if (a != null && a !== i) onCompare(a, i);
    }
    setFocus(i);
  };
  const onDoubleClick = (e: MouseEvent) => { const i = indexAt(e); if (i >= 0) onOpen(i); };

  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key === 'Escape') { e.preventDefault(); onClose(); return; }
    if (e.target !== scroller.current || e.metaKey || e.ctrlKey || e.altKey) return;
    if (isNavKey(e.key)) {
      e.preventDefault();
      const next = navigate({ index: fi, count: n, cols: layout.cols, pageRows: pageRows(view.h, layout) }, e.key);
      if (next != null) setFocus(next);
    } else if ((e.key === 'Enter' || e.key === ' ') && fi != null) {
      e.preventDefault(); onOpen(fi);
    }
  };

  const rowEls = [];
  for (let r = range.firstRow; r <= range.lastRow; r++) {
    const cells = [];
    for (let i = r * layout.cols; i < (r + 1) * layout.cols && i < n; i++) {
      const entry = listing.entries[i];
      cells.push(<Cell key={i} backend={backend} id={idOf(i)} index={i} col={i - r * layout.cols} entry={entry} url={backend.thumbUrl(listing.listingId, i)}
        selected={i === fi} current={i === current} annotated={!!annotated?.has(entry.path)} />);
    }
    rowEls.push(
      <div key={r} role="row" aria-rowindex={r + 1} className="g-row"
        style={{ top: rowTop(layout, r), height: layout.cellH, left: layout.pad, gridTemplateColumns: `repeat(${layout.cols}, ${layout.cellW}px)`, columnGap: layout.gap }}>
        {cells}
      </div>,
    );
  }

  return (
    <div className="grid-view" onKeyDown={onKeyDown}>
      <div className="g-toolbar">
        <button className="g-back" onClick={onClose} aria-label={t('Back to image')} title={keyTip(t('Back to image'), 'Esc')}>
          <svg width="14" height="14" viewBox="0 0 14 14" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M8.5 2.5 4 7l4.5 4.5" /></svg>
          Back
        </button>
        <h2 className="g-title" title={listing.folder}>{listing.folder.split(/[\\/]/).filter(Boolean).pop() ?? listing.folder}</h2>
        <span className="g-count" aria-live="polite">{n.toLocaleString()} {n === 1 ? 'item' : 'items'}</span>
        <span className="g-spacer" />
        <SortMenu sort={sort} onSort={onSort} />
        <label className="g-size">
          <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true"><rect x="1.5" y="1.5" width="9" height="9" rx="1.5" fill="none" stroke="currentColor" strokeWidth="1.3" /></svg>
          <input type="range" min={THUMB_MIN} max={THUMB_MAX} step={8} value={clampThumbSize(thumbSize)} aria-label={t('Thumbnail size')}
            onChange={(e) => onThumbSize(clampThumbSize(Number(e.target.value)))} />
          <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true"><rect x="1.5" y="1.5" width="13" height="13" rx="2" fill="none" stroke="currentColor" strokeWidth="1.3" /></svg>
        </label>
      </div>
      <div className="g-scroll" ref={scroller} role="grid" tabIndex={0} aria-label={`Folder ${listing.folder}`} aria-rowcount={layout.rows} aria-colcount={layout.cols}
        aria-activedescendant={fi != null && fi >= range.first && fi <= range.last ? idOf(fi) : undefined}
        onScroll={onScroll} onClick={onClick} onDoubleClick={onDoubleClick}>
        <div role="presentation" className="g-inner" style={{ height: layout.totalHeight }}>{rowEls}</div>
        {n === 0 && <p className="g-empty">{t('This folder has no images.')}</p>}
      </div>
    </div>
  );
}
