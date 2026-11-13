import type { Backend } from '../lib/backend';
import type { FolderListing } from '../lib/types';
import { t } from '../i18n';
import { Filmstrip } from './Filmstrip';
import { Thumb } from './Thumb';
import { folderName, parentMode } from './stripState';
import type { PdfParent } from './stripState';

/**
 * The strips of a PDF that was opened from a folder (see stripState.ts). One page: the folder strip, as for a picture.
 * Several pages: the pages strip (numbered), led by a chip of the folder; the chip unfolds the folder strip above it.
 */
export function PdfStrips({ parent, pages, pageIndex, pageBackend, folderBackend, unfolded, onUnfold, onFolderSelect, onPageSelect, annotated, onPageMenu, onGrid, gridShortcut }: {
  parent: PdfParent; pages: FolderListing; pageIndex: number | null;
  pageBackend: Backend; folderBackend: Backend;
  unfolded: boolean; onUnfold(): void;
  onFolderSelect(i: number): void; onPageSelect(i: number): void;
  annotated?: ReadonlySet<string>; onPageMenu?(i: number, x: number, y: number): void;
  onGrid?(): void; gridShortcut?: string;
}) {
  const folder = (grid: boolean) => (
    <Filmstrip listing={parent.listing} current={parent.index} backend={folderBackend} onSelect={onFolderSelect} annotated={annotated}
      onGrid={grid ? onGrid : undefined} gridShortcut={gridShortcut} />
  );
  if (parentMode(parent) === 'single') return folder(true);
  const entry = parent.listing.entries[parent.index];
  const name = folderName(parent.listing.folder) || t('Folder');
  const chip = (
    <button type="button" className="strip-chip" aria-expanded={unfolded} onClick={onUnfold}
      aria-label={unfolded ? t('Hide the folder pictures') : t('Show the folder pictures')} title={`${name} — ${unfolded ? t('Hide the folder pictures') : t('Show the folder pictures')}`}>
      <span className="strip-chip-pic">{entry && <Thumb entry={entry} url={folderBackend.thumbUrl(parent.listing.listingId, parent.index)} backend={folderBackend} />}</span>
      <span className="strip-chip-name">{unfolded ? '▾' : '▸'} {name}</span>
    </button>
  );
  return (
    <div className="strip-stack">
      {unfolded && folder(false)}
      <Filmstrip numbered listing={pages} current={pageIndex} backend={pageBackend} onSelect={onPageSelect} annotated={annotated}
        onContextMenu={onPageMenu} onGrid={onGrid} gridShortcut={gridShortcut} lead={chip} />
    </div>
  );
}
