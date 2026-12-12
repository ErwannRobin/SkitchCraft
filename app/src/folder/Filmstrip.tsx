import { t } from '../i18n';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import type { Backend } from '../lib/backend';
import type { FolderListing } from '../lib/types';
import { GridIcon } from '../inspector/icons';
import { Thumb } from './Thumb';
import './folder.css';
import { keyTip, useKeysShown } from '../ui/shortcutHints';

const ITEM_W = 96, GAP = 6, STEP = ITEM_W + GAP, BUFFER = 4;

export function Filmstrip({ listing, current, backend, onSelect, annotated, onContextMenu, onGrid, gridShortcut, numbered, lead, trail }: { listing: FolderListing; current: number | null; backend: Backend; onSelect(i: number): void; annotated?: ReadonlySet<string>; onContextMenu?(i: number, x: number, y: number): void;
  /** Switches the stage to the grid view of this listing. */
  onGrid?(): void; gridShortcut?: string;
  /** The entries are the pages of a PDF: each shows its page number. */
  numbered?: boolean;
  /** Shown at the left of the strip (the chip of the folder a PDF was opened from). */
  lead?: ReactNode;
  /** Shown right after the thumbnails (the folder access offer of a picture shown alone). */
  trail?: ReactNode }) {
  useKeysShown(); // tooltips follow the "Show shortcuts" switch
  const box = useRef<HTMLDivElement>(null);
  const [range, setRange] = useState({ first: 0, last: 20 });
  const n = listing.entries.length;

  const update = () => {
    const el = box.current; if (!el) return;
    const first = Math.max(0, Math.floor(el.scrollLeft / STEP) - BUFFER);
    const last = Math.min(n - 1, Math.ceil((el.scrollLeft + el.clientWidth) / STEP) + BUFFER);
    setRange((r) => (r.first === first && r.last === last ? r : { first, last }));
  };
  useLayoutEffect(update, [n, listing.listingId]);
  useEffect(() => {
    const el = box.current!; const ro = new ResizeObserver(update); ro.observe(el); return () => ro.disconnect();
  });
  useEffect(() => {
    const el = box.current; if (!el || current == null) return;
    const left = current * STEP, right = left + ITEM_W;
    if (left < el.scrollLeft || right > el.scrollLeft + el.clientWidth) el.scrollTo({ left: left - el.clientWidth / 2 + ITEM_W / 2 });
  }, [current, listing.listingId]);

  const items = [];
  for (let i = range.first; i <= range.last && i < n; i++) {
    const e = listing.entries[i];
    items.push(
      <button key={i} className="thumb" style={{ left: i * STEP, width: ITEM_W }} aria-label={`${e.name}, ${i + 1} of ${n}`} aria-current={i === current ? 'true' : undefined}
        title={e.name} onClick={() => onSelect(i)}
        onContextMenu={onContextMenu ? (ev) => { ev.preventDefault(); onContextMenu(i, ev.clientX, ev.clientY); } : undefined}>
        <Thumb entry={e} url={backend.thumbUrl(listing.listingId, i)} backend={backend} />
        {numbered && <i className="thumb-num" aria-hidden="true">{i + 1}</i>}
        <span>{annotated?.has(e.path) && <b className="dot" title={t('Has annotations')} aria-label={t('Has annotations')} />}{e.name}</span>
      </button>,
    );
  }
  const strip = (
    <div className="filmstrip" ref={box} onScroll={update} role="region" aria-label={`Folder ${listing.folder}, ${n} images`}>
      <div className="strip-inner" style={{ width: Math.max(0, n * STEP) }}>{items}</div>
    </div>
  );
  if (!onGrid && !lead && !trail) return strip;
  return (
    <div className={trail ? 'filmstrip-bar has-trail' : 'filmstrip-bar'}>
      {onGrid && <button type="button" className="strip-grid" onClick={onGrid} aria-label={t('Show grid view')} title={keyTip(t('Grid view'), gridShortcut)}><GridIcon /></button>}
      {lead}
      {strip}
      {trail}
    </div>
  );
}
