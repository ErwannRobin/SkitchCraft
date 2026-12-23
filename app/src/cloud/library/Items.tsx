// The content of the Cloud library in its three views (docs/ui/cloud.md §4.11): List (a listbox of compact rows),
// Details (a grid with sortable columns) and Preview (a listbox of thumbnails with a selection rectangle). Each view is
// virtualized: only the rows in sight (and a few around them) are in the page, so 1,000 pictures scroll smoothly. The
// focus stays on the view itself; the current item is its aria-activedescendant and is always drawn.
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent, type MouseEvent as RMouseEvent, type ReactNode, type RefObject } from 'react';
import { currentLang, t } from '../../i18n';
import { sizeText, thumbnailOf, type CloudFolder, type Publication } from '../../lib/cloud';
import {
  COLUMN_WIDTH, NUMERIC_COLUMNS, columnLabel, expiresSoon, pageViews, fileViews, moveIndex, scrollToRow, tilesPerRow, titleOf,
  type NavKey, type Selection, type Sort, type SortKey, type View,
} from './model';
import { ArrowDownIcon, ArrowUpIcon, CheckIcon, ClockIcon, FolderIcon, ImageIcon, PencilIcon, StripIcon } from './icons';
import { layoutRows, moveByRow, rowOfItem, rowsHeight, visibleRows, type GroupHead } from './filing';
import { fileViewsText, pageViewsText } from '../sharedChipModel';

export type Item = { kind: 'folder'; id: string; folder: CloudFolder; count: number } | { kind: 'pic'; id: string; p: Publication };

export const LIST_ROW = 28;
export const DETAILS_ROW = 30;
export const DETAILS_HEAD = 28;
/** A group's header ("Arrange by"). */
export const GROUP_HEAD = 30;
const NO_HEADS: readonly GroupHead[] = [];
/** A tile's height: the picture (4:3), its padding, the caption and the gap. */
export const tileRow = (tile: number) => Math.round(tile * 0.75) + 46;
const PREVIEW_PAD = 8;
const TILE_GAP = 6;

/** A DOM id for an item (ids of folders carry a colon). */
export const itemDomId = (id: string) => `lib-it-${id.replace(/[^A-Za-z0-9_-]/g, '_')}`;

const dateFmt = new Map<string, Intl.DateTimeFormat>();
export function dateText(iso: string | null | undefined, style: 'short' | 'medium' = 'medium'): string {
  const n = iso ? Date.parse(iso) : NaN;
  if (Number.isNaN(n)) return '';
  const k = `${currentLang()}:${style}`;
  let f = dateFmt.get(k);
  if (!f) { f = new Intl.DateTimeFormat(currentLang(), style === 'short' ? { month: 'short', day: 'numeric' } : { year: 'numeric', month: 'short', day: 'numeric' }); dateFmt.set(k, f); }
  return f.format(n);
}
export const numText = (n: number) => new Intl.NumberFormat(currentLang()).format(n);
export const dimsText = (p: Publication) => {
  const f = new Intl.NumberFormat(currentLang(), { useGrouping: false });
  return `${f.format(p.width)} × ${f.format(p.height)}`;
};

/** The small picture of a row: the thumbnail (never the file), or a generic picture. */
export function Thumb({ p, className }: { p: Publication; className?: string }) {
  const [broken, setBroken] = useState(false);
  const src = thumbnailOf(p);
  return src && !broken
    ? <img className={className} src={src} alt="" loading="lazy" decoding="async" draggable={false} onError={() => setBroken(true)} />
    : <span className={`${className ?? ''} lw-generic`} aria-hidden="true"><ImageIcon size={14} /></span>;
}
export const TagDot = ({ color }: { color: string | null | undefined }) => <i className="lw-dot" style={{ '--c': color || 'var(--sc-text-3)' } as CSSProperties} aria-hidden="true" />;

export interface ItemsProps {
  view: View;
  items: readonly Item[];
  sel: Selection;
  columns: readonly SortKey[];
  sort: Sort;
  tile: number;
  tagColor(name: string): string | null;
  /** Free plans show expiring pictures with a badge. */
  showExpiry: boolean;
  rtl: boolean;
  label: string;
  onSort(k: SortKey): void;
  onPick(id: string, m: { shift: boolean; toggle: boolean }): void;
  /** The button went down on an item: the explorer may start a drag. `kept`: it is one of several selected, so the
   *  selection stays until the button comes up without a drag. */
  onGrab?(e: RMouseEvent, id: string, kept: boolean): void;
  /** The context menu of an item, at a point. */
  onMenu?(id: string, at: { x: number; y: number }): void;
  /** The groups of "Arrange by", in order; items before the first (folders) have no header. */
  heads?: readonly GroupHead[];
  /** The folder item a drag is over. */
  dropItem?: string | null;
  onRect(ids: string[], add: boolean): void;
  onOpen(id: string): void;
  /** `move`: the item a navigation key leads to from the item at `from` (-1: none has the focus). */
  onKey(e: KeyboardEvent<HTMLDivElement>, move: (from: number, key: NavKey) => number): void;
  /** Called with the scroll box, so the explorer can bring the focused item into view. */
  scrollRef?: RefObject<{ reveal(index: number): void } | null>;
  children?: ReactNode;
  /** Pictures whose delete waits for its Undo: struck out and disabled. */
  pending?: ReadonlySet<string>;
  /** The index after the last item drawn: the explorer loads the next page near the end. */
  onRange?(end: number): void;
  /** Under the items (the "loading more" row). */
  footer?: ReactNode;
  /** The item being renamed: its field is drawn over its title, outside the list (a list option holds no field). */
  renaming?: string | null;
  editor?(style: CSSProperties): ReactNode;
}

/** Tracks the scroll box: position and size, read on scroll and on resize. */
function useBox() {
  const ref = useRef<HTMLDivElement>(null);
  const [box, setBox] = useState({ top: 0, height: 600, width: 800 });
  const read = useCallback(() => {
    const el = ref.current;
    if (el) setBox((b) => (b.top === el.scrollTop && b.height === el.clientHeight && b.width === el.clientWidth ? b : { top: el.scrollTop, height: el.clientHeight, width: el.clientWidth }));
  }, []);
  useLayoutEffect(() => {
    read();
    const el = ref.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(read);
    ro.observe(el);
    return () => ro.disconnect();
  }, [read]);
  return { ref, box, read };
}

export function Items(p: ItemsProps) {
  const { ref, box, read } = useBox();
  const { view, items, sel, tile } = p;
  const n = items.length;
  const head = view === 'details' ? DETAILS_HEAD : 0;
  const pad = view === 'preview' ? PREVIEW_PAD : 0;
  const cols = view === 'preview' ? tilesPerRow(box.width - 2 * PREVIEW_PAD, tile, TILE_GAP) : 1;
  const rowH = view === 'list' ? LIST_ROW : view === 'details' ? DETAILS_ROW : tileRow(tile);
  const heads = p.heads ?? NO_HEADS;
  const rows = useMemo(() => layoutRows(n, cols, rowH, heads, GROUP_HEAD), [n, cols, rowH, heads]);
  const range = visibleRows(rows, box.top - pad, box.height - head);
  const page = Math.max(1, Math.floor((box.height - head) / rowH) - 1);
  const focusIndex = sel.focus === null ? -1 : items.findIndex((x) => x.id === sel.focus);
  const drawnEnd = rows[range.end - 1]?.end ?? 0;
  const { onRange } = p;
  useEffect(() => { onRange?.(drawnEnd); }, [onRange, drawnEnd]);

  // The explorer asks to show an item after a key moved the focus.
  useEffect(() => {
    if (!p.scrollRef) return;
    p.scrollRef.current = {
      reveal(index: number) {
        const el = ref.current;
        if (!el || index < 0) return;
        const row = rows[rowOfItem(rows, index)];
        if (!row) return;
        const top = scrollToRow(el.scrollTop - pad, el.clientHeight - head, row) + pad;
        if (top !== el.scrollTop) { el.scrollTop = top; read(); }
      },
    };
  });
  // A new view or scope starts at the top.
  useEffect(() => { if (ref.current) { ref.current.scrollTop = 0; read(); } }, [view, ref, read]);

  // The rename field sits over the title of its item, measured once drawn.
  const [editAt, setEditAt] = useState<CSSProperties | null>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    const ttl = p.renaming ? el?.querySelector<HTMLElement>(`#${itemDomId(p.renaming)} .lw-ttl`) : null;
    if (!el || !ttl) { setEditAt(null); return; }
    const sr = el.getBoundingClientRect(), r = ttl.getBoundingClientRect();
    const width = Math.min(Math.max(r.width + 24, 220), 420);
    const left = (p.rtl ? r.right - width + 4 : r.left - 4) - sr.left + el.scrollLeft;
    const next = { top: r.top - sr.top + el.scrollTop + r.height / 2 - 13, left: Math.max(0, left), width: Math.min(width, el.clientWidth) };
    setEditAt((cur) => (cur && cur.top === next.top && cur.left === next.left && cur.width === next.width ? cur : next));
  });

  // Which items to draw: the rows in sight, and the focused item wherever it is (it is the active descendant).
  const drawn: number[] = [];
  for (const r of rows.slice(range.start, range.end)) for (let i = r.start; i < r.end; i++) drawn.push(i);
  if (focusIndex >= 0 && !drawn.includes(focusIndex)) drawn.push(focusIndex);
  const place = (i: number) => { const r = rows[rowOfItem(rows, i)]; return { top: r?.top ?? 0, col: i - (r?.start ?? 0) }; };
  const move = (from: number, key: NavKey) => (heads.length && cols > 1 && from >= 0 && (key === 'ArrowUp' || key === 'ArrowDown' || key === 'PageUp' || key === 'PageDown')
    ? moveByRow(rows, from, key, page) : moveIndex(from, n, key, cols, page, p.rtl));

  // ---------- the selection rectangle (Preview) ----------
  const [rect, setRect] = useState<{ x0: number; y0: number; x1: number; y1: number } | null>(null);
  const width = box.width - 2 * PREVIEW_PAD;
  const colW = width / cols;
  const startRect = (e: RMouseEvent<HTMLDivElement>) => {
    if (view !== 'preview' || e.button !== 0 || (e.target as HTMLElement).closest('[data-id]')) return;
    const el = ref.current!;
    const r = el.getBoundingClientRect();
    const at = (ev: { clientX: number; clientY: number }) => ({
      x: Math.max(0, Math.min(el.clientWidth, ev.clientX - r.left)), y: Math.max(0, ev.clientY - r.top + el.scrollTop),
    });
    const a = at(e);
    const add = e.shiftKey || e.metaKey || e.ctrlKey;
    let moved = false;
    const move = (ev: MouseEvent) => {
      const b = at(ev);
      if (!moved && Math.abs(b.x - a.x) + Math.abs(b.y - a.y) < 4) return;
      moved = true;
      setRect({ x0: a.x, y0: a.y, x1: b.x, y1: b.y });
      p.onRect(tilesIn(a, b), add);
    };
    const up = () => {
      window.removeEventListener('mousemove', move);
      window.removeEventListener('mouseup', up);
      setRect(null);
      if (!moved && !add) p.onRect([], false);
    };
    window.addEventListener('mousemove', move);
    window.addEventListener('mouseup', up);
    e.preventDefault();
    el.querySelector<HTMLElement>('.lw-items')?.focus({ preventScroll: true });
  };
  /** Items whose tile meets the rectangle (content coordinates; inline positions mirrored in right-to-left). */
  const tilesIn = (a: { x: number; y: number }, b: { x: number; y: number }) => {
    const inl = (x: number) => (p.rtl ? box.width - x : x) - PREVIEW_PAD;
    const x0 = Math.min(inl(a.x), inl(b.x)), x1 = Math.max(inl(a.x), inl(b.x));
    const y0 = Math.min(a.y, b.y) - PREVIEW_PAD, y1 = Math.max(a.y, b.y) - PREVIEW_PAD;
    const out: string[] = [];
    for (const r of rows) {
      if (r.top > y1) break;
      if (r.top + r.height - TILE_GAP < y0) continue;
      for (let i = r.start; i < r.end; i++) {
        const left = (i - r.start) * colW, right = left + colW - TILE_GAP;
        if (right >= x0 && left <= x1) out.push(items[i].id);
      }
    }
    return out;
  };

  const pick = (e: RMouseEvent, id: string) => {
    if (e.button !== 0) return;
    const mods = e.shiftKey || e.metaKey || e.ctrlKey;
    // A plain press on one of several selected keeps them all, for a drag; the explorer selects this one if none follows.
    const kept = !mods && sel.ids.size > 1 && sel.ids.has(id);
    if (!kept) p.onPick(id, { shift: e.shiftKey, toggle: e.metaKey || e.ctrlKey });
    if (!mods && !p.pending?.has(id)) p.onGrab?.(e, id, kept);
    ref.current?.querySelector<HTMLElement>('.lw-items')?.focus({ preventScroll: true });
    e.preventDefault();
  };
  const common = (it: Item, i: number) => {
    const pending = !!p.pending?.has(it.id);
    return {
      id: itemDomId(it.id),
      'data-id': it.id,
      'aria-selected': sel.ids.has(it.id),
      'aria-disabled': pending || undefined,
      onMouseDown: (e: RMouseEvent) => pick(e, it.id),
      onDoubleClick: () => { if (!pending) p.onOpen(it.id); },
      onContextMenu: (e: RMouseEvent) => {
        if (!p.onMenu) return;
        e.preventDefault();
        e.stopPropagation();
        if (!pending) p.onMenu(it.id, { x: e.clientX, y: e.clientY });
      },
      'data-drop-folder': it.kind === 'folder' && !pending ? it.folder.id : undefined,
      className: `${sel.ids.has(it.id) ? 'sel' : ''}${sel.focus === it.id ? ' focus' : ''}${pending ? ' pending' : ''}${p.dropItem === it.id ? ' drop' : ''}${i % 2 ? ' odd' : ''}`,
      'data-index': i,
    };
  };

  const total = rowsHeight(rows);
  const active = focusIndex >= 0 ? itemDomId(items[focusIndex].id) : undefined;
  const role = view === 'details' ? 'grid' : 'listbox';
  const gridCols = p.columns.map((k) => COLUMN_WIDTH[k]).join(' ');
  const minWidth = p.columns.reduce((s, k) => s + Number(/(\d+)px/.exec(COLUMN_WIDTH[k])?.[1] ?? 80), 0);

  let drawItem: (i: number) => ReactNode;
  if (view === 'list') {
    drawItem = (i) => {
      const it = items[i];
      return (
        <div key={it.id} role="option" aria-setsize={n} aria-posinset={i + 1} {...common(it, i)} style={{ top: place(i).top, height: LIST_ROW }}>
          {it.kind === 'folder' ? <>
            <span className="lw-lic fold"><FolderIcon /></span>
            <span className="lw-ttl" title={it.folder.name}>{it.folder.name}</span>
            <span className="lw-ldate">{t('Pictures: {n}', { n: numText(it.count) })}</span>
          </> : <>
            <Thumb p={it.p} className="lw-lic" />
            <span className="lw-ttl" title={titleOf(it.p)}>{titleOf(it.p)}</span>
            <span className="lw-lbad">
              {it.p.editable && <span className="lw-ibad" title={t('Editable copy')}><PencilIcon size={11} /><span className="sc-visually-hidden">{t('Editable copy')}</span></span>}
              {p.showExpiry && expiresSoon(it.p) && <span className="sc-chip warning lw-xbadge" title={t('Expires {date}', { date: dateText(it.p.expiresAt) })}><ClockIcon size={12} /><span className="sc-visually-hidden">{t('Expires {date}', { date: dateText(it.p.expiresAt) })}</span></span>}
            </span>
            <span className="lw-ldate">{dateText(it.p.createdAt)}</span>
          </>}
        </div>
      );
    };
  } else if (view === 'details') {
    drawItem = (i) => {
      const it = items[i];
      return (
        <div key={it.id} role="row" aria-rowindex={i + 2} {...common(it, i)} style={{ top: DETAILS_HEAD + place(i).top, height: DETAILS_ROW, gridTemplateColumns: gridCols }}>
          {p.columns.map((k) => <div key={k} role="gridcell" className={`c-${k}${NUMERIC_COLUMNS.has(k) ? ' num' : ''}`}>{cell(k, it, p)}</div>)}
        </div>
      );
    };
  } else {
    drawItem = (i) => {
      const it = items[i];
      const at = place(i);
      const style: CSSProperties = { top: PREVIEW_PAD + at.top, insetInlineStart: PREVIEW_PAD + at.col * colW, width: colW - TILE_GAP, height: rowH - TILE_GAP };
      const check = <span className="lw-tcheck" aria-hidden="true"><CheckIcon size={12} /></span>;
      if (it.kind === 'folder') {
        return (
          <div key={it.id} role="option" aria-setsize={n} aria-posinset={i + 1} {...common(it, i)} style={style}>
            <span className="lw-tthumb fold"><FolderIcon size={48} />{check}</span>
            <span className="lw-tcap"><span className="lw-ttl" title={it.folder.name}>{it.folder.name}</span></span>
          </div>
        );
      }
      const q = it.p;
      return (
        <div key={it.id} role="option" aria-setsize={n} aria-posinset={i + 1} {...common(it, i)} style={style}>
          <span className="lw-tthumb"><Thumb p={q} className="lw-tpic" />{check}
            <span className="lw-tbad">
              {q.watermarked && <span className="lw-ibad" title={t('The SkitchCraft strip')}><StripIcon size={11} /><span className="sc-visually-hidden">{t('The SkitchCraft strip')}</span></span>}
              {q.editable && <span className="lw-ibad" title={t('Editable copy')}><PencilIcon size={11} /><span className="sc-visually-hidden">{t('Editable copy')}</span></span>}
              {p.showExpiry && expiresSoon(q) && <span className="sc-chip warning lw-xbadge" title={t('Expires {date}', { date: dateText(q.expiresAt) })}><ClockIcon size={12} />
                {tile >= 200 ? <span>{t('Expires {date}', { date: dateText(q.expiresAt, 'short') })}</span> : <span className="sc-visually-hidden">{t('Expires {date}', { date: dateText(q.expiresAt) })}</span>}</span>}
            </span>
          </span>
          <span className="lw-tcap"><span className="lw-ttl" title={titleOf(q)}>{titleOf(q)}</span></span>
        </div>
      );
    };
  }
  // In groups, the items of each are inside a group named by its header (the header itself is for the eye).
  const first = heads[0]?.start ?? n;
  const headTop = new Map(rows.filter((r) => r.head).map((r) => [r.head!.key, r.top]));
  const body = <>
    {drawn.filter((i) => i < first).map(drawItem)}
    {heads.map((h) => {
      const mine = drawn.filter((i) => i >= h.start && i < h.start + h.count);
      if (!mine.length) return null;
      return (
        <div key={`G:${h.key}`} role={view === 'details' ? 'rowgroup' : 'group'} aria-label={`${h.label}, ${t('Pictures: {n}', { n: numText(h.count) })}`}>
          <div className="lw-ghead" aria-hidden="true" style={{ top: head + pad + (headTop.get(h.key) ?? 0), height: GROUP_HEAD }}>
            {h.color && <TagDot color={h.color} />}<span className="lw-gname">{h.label}</span><span className="lw-scount">{numText(h.count)}</span>
          </div>
          {mine.map(drawItem)}
        </div>
      );
    })}
  </>;

  return (
    <div className="lw-scroll" ref={ref} onScroll={read} onMouseDown={startRect}>
      {p.children}
      {n > 0 && (
        <div className={`lw-items v-${view}`} role={role} tabIndex={0} aria-label={p.label} aria-multiselectable="true"
          aria-activedescendant={active} aria-rowcount={view === 'details' ? n + 1 : undefined} aria-colcount={view === 'details' ? p.columns.length : undefined}
          onKeyDown={(e) => { if (e.target === e.currentTarget) p.onKey(e, move); }}
          style={{ height: total + 2 * pad + head, minWidth: view === 'details' ? minWidth : undefined, '--tile': `${tile}px` } as CSSProperties}>
          {view === 'details' && (
            <div className="lw-dt-head" role="row" aria-rowindex={1} style={{ gridTemplateColumns: gridCols }}>
              {p.columns.map((k) => {
                const on = p.sort.key === k;
                return (
                  <div key={k} role="columnheader" className={NUMERIC_COLUMNS.has(k) ? 'num' : ''} aria-sort={on ? (p.sort.dir > 0 ? 'ascending' : 'descending') : undefined}>
                    <button type="button" tabIndex={-1} onClick={() => p.onSort(k)} onMouseDown={(e) => e.stopPropagation()}>
                      <span>{columnLabel(k)}</span>{on && (p.sort.dir > 0 ? <ArrowUpIcon /> : <ArrowDownIcon />)}
                    </button>
                  </div>
                );
              })}
            </div>
          )}
          {body}
        </div>
      )}
      {p.footer}
      {p.renaming && editAt && p.editor?.(editAt)}
      {rect && <div className="lw-marquee" style={{ insetInlineStart: Math.min(p.rtl ? box.width - rect.x0 : rect.x0, p.rtl ? box.width - rect.x1 : rect.x1), top: Math.min(rect.y0, rect.y1), width: Math.abs(rect.x1 - rect.x0), height: Math.abs(rect.y1 - rect.y0) }} />}
    </div>
  );
}

function cell(k: SortKey, it: Item, p: ItemsProps): ReactNode {
  if (it.kind === 'folder') {
    if (k === 'title') return <><span className="lw-lic fold"><FolderIcon /></span><span className="lw-ttl" title={it.folder.name}>{it.folder.name}</span></>;
    if (k === 'shared') return t('Folder');
    return null;
  }
  const q = it.p;
  const no = <span className="lw-muted"><span aria-hidden="true">–</span><span className="sc-visually-hidden">{t('No')}</span></span>;
  switch (k) {
    case 'title': return <><Thumb p={q} className="lw-lic" /><span className="lw-ttl" title={titleOf(q)}>{titleOf(q)}</span></>;
    case 'shared': return dateText(q.createdAt);
    case 'viewed': return q.lastViewedAt ? dateText(q.lastViewedAt) : <span className="lw-muted">{t('Not viewed yet')}</span>;
    case 'views': return <span title={`${pageViewsText(pageViews(q))} · ${fileViewsText(fileViews(q))}`}>{numText(pageViews(q))}</span>;
    case 'size': return sizeText(q.bytes);
    case 'dims': return <bdi dir="ltr">{dimsText(q)}</bdi>;
    case 'expires':
      if (!q.expiresAt) return <span className="lw-muted">{t('No expiry')}</span>;
      return p.showExpiry && expiresSoon(q) ? <span className="lw-xsoon"><ClockIcon size={12} />{dateText(q.expiresAt)}</span> : dateText(q.expiresAt);
    case 'strip': return q.watermarked ? <span title={t('The SkitchCraft strip')}><StripIcon /><span className="sc-visually-hidden">{t('Yes')}</span></span> : no;
    case 'editable': return q.editable ? <span className="lw-okc"><CheckIcon /><span className="sc-visually-hidden">{t('Yes')}</span></span> : no;
    case 'tags': return <><span className="lw-tdots">{(q.tags ?? []).map((x) => <TagDot key={x} color={p.tagColor(x)} />)}</span><span className="lw-tnames">{(q.tags ?? []).join(', ')}</span></>;
  }
}
