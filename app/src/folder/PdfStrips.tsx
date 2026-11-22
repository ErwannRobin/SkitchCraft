import type { ReactNode } from 'react';
import type { Backend } from '../lib/backend';
import type { FolderListing } from '../lib/types';
import { t } from '../i18n';
import { Filmstrip } from './Filmstrip';
import { Thumb } from './Thumb';
import { folderName, parentMode } from './stripState';
import type { PdfParent } from './stripState';

/**
 * The strips of a PDF that was opened from a folder (see stripState.ts). One page: the folder strip, as for a picture.
 * Several pages: the folder strip too (←/→ reach the neighbouring files), led by a chip with the page count; ↑ or the chip
 * opens the pages (numbered) as a sub-menu above the folder strip, whose chip goes back to the folder (↓).
 */
export function PdfStrips({ parent, pages, pageIndex, pageBackend, folderBackend, pagesOpen, onPagesOpen, onFolderSelect, onPageSelect, annotated, onPageMenu, onGrid, gridShortcut }: {
  parent: PdfParent; pages: FolderListing; pageIndex: number | null;
  pageBackend: Backend; folderBackend: Backend;
  pagesOpen: boolean; onPagesOpen(open: boolean): void;
  onFolderSelect(i: number): void; onPageSelect(i: number): void;
  annotated?: ReadonlySet<string>; onPageMenu?(i: number, x: number, y: number): void;
  onGrid?(): void; gridShortcut?: string;
}) {
  const folder = (grid: boolean, lead?: ReactNode) => (
    <Filmstrip listing={parent.listing} current={parent.index} backend={folderBackend} onSelect={onFolderSelect} annotated={annotated}
      onGrid={grid ? onGrid : undefined} gridShortcut={gridShortcut} lead={lead} />
  );
  if (parentMode(parent) === 'single') return folder(true);
  if (!pagesOpen) {
    const label = t('Show the PDF pages (↑)');
    const chip = (
      <button type="button" className="strip-chip strip-chip-pages" aria-expanded={false} onClick={() => onPagesOpen(true)} aria-label={label} title={label}>
        <span>{t('{n} pages', { n: parent.pages })}</span><span aria-hidden="true">▴</span>
      </button>
    );
    return folder(true, chip);
  }
  const entry = parent.listing.entries[parent.index];
  const name = folderName(parent.listing.folder) || t('Folder');
  const label = t('Back to the folder (↓)');
  const chip = (
    <button type="button" className="strip-chip" aria-expanded onClick={() => onPagesOpen(false)} aria-label={label} title={`${name} — ${label}`}>
      <span className="strip-chip-pic">{entry && <Thumb entry={entry} url={folderBackend.thumbUrl(parent.listing.listingId, parent.index)} backend={folderBackend} />}</span>
      <span className="strip-chip-name">▾ {name}</span>
    </button>
  );
  return (
    <div className="strip-stack">
      <Filmstrip numbered listing={pages} current={pageIndex} backend={pageBackend} onSelect={onPageSelect} annotated={annotated}
        onContextMenu={onPageMenu} onGrid={onGrid} gridShortcut={gridShortcut} lead={chip} />
      <div className="strip-folder-sub">{folder(false)}</div>
    </div>
  );
}
