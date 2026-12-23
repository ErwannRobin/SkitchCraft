// The preview pane of the Cloud library (docs/ui/cloud.md §4.11): at the inline end, it can be hidden. One picture:
// a large preview (the thumbnail, never the file), the link with Copy link, "Open to edit" when an editable copy is
// kept, "Open the page", and the facts (views split into page and file, dates, expiry with a countdown, the strip,
// size, folder, tags; both can be changed here). Several: how many, their size and views, move, tag, copy the links,
// delete. A folder: open, rename, delete. None: the scope and how many it holds.
import { type CSSProperties, type ReactNode } from 'react';
import { currentLang, t } from '../../i18n';
import { sizeText, type CloudFolder, type Publication } from '../../lib/cloud';
import { daysUntil, expiresSoon, fileViews, folderPath, pageViews, shortLink, titleOf } from './model';
import { dateText, dimsText, numText, TagDot, Thumb, type Item } from './Items';
import { ClockIcon, CloseIcon, CopyIcon, FolderIcon, ImageIcon, MoveIcon, OpenIcon, PencilIcon, PlusIcon, TagIcon, TrashIcon } from './icons';
import { fileViewsText, pageViewsText } from '../sharedChipModel';

export interface PreviewPaneProps {
  selected: readonly Item[];
  scopeName: string;
  scopeCount: number;
  /** Null while not every picture is loaded. */
  scopeBytes: number | null;
  isFolderScope: boolean;
  folders: readonly CloudFolder[];
  /** Free plans: the expiry note and its "See plans" (decision 14). */
  freePlan: boolean;
  /** The plans can be shown (not the Mac App Store build). */
  canSeePlans: boolean;
  /** Whether new pictures get the strip: a picture without it says "Removed with Pro" on a paid plan. */
  paid: boolean;
  busy: boolean;
  tagColor(name: string): string | null;
  onCopy(ps: Publication[]): void;
  onEdit(p: Publication): void;
  onPage(p: Publication): void;
  onFolder(id: string): void;
  onPlans(): void;
  /** Offline: rename and delete need a connection (shown, disabled, with the reason). */
  readOnly: boolean;
  /** The rename field, when the picture is being renamed here. */
  renameField?: ReactNode;
  onRename?(p: Publication): void;
  onDelete?(ps: Publication[]): void;
  /** Opens the folder picker or the tag picker for what is selected, under the button. */
  onMove?(button: HTMLElement): void;
  onTag?(button: HTMLElement): void;
  onUntag?(p: Publication, name: string): void;
  onRenameFolder?(id: string): void;
  onDeleteFolder?(id: string): void;
}

/** A button that needs the service: offline it stays focusable, says why, and does nothing. */
export function NeedsService({ readOnly, className, menu, label, onClick, children }: { readOnly: boolean; className: string; menu?: boolean; label?: string; onClick(button: HTMLElement): void; children: ReactNode }) {
  return (
    <button type="button" className={className} aria-haspopup={menu ? 'menu' : undefined} aria-label={label} aria-disabled={readOnly || undefined} title={readOnly ? t('Needs a connection') : undefined}
      onClick={(e) => { if (!readOnly) onClick(e.currentTarget); }}>{children}</button>
  );
}

const relDays = (d: number) => new Intl.RelativeTimeFormat(currentLang(), { numeric: 'auto' }).format(d, 'day');

export function PreviewPane(p: PreviewPaneProps) {
  const pics = p.selected.flatMap((x) => (x.kind === 'pic' ? [x.p] : []));
  const folders = p.selected.flatMap((x) => (x.kind === 'folder' ? [x] : []));
  let body;
  if (p.selected.length === 0) {
    body = (
      <div className="lw-pbody lw-pnone">
        <span className="lw-eic">{p.isFolderScope ? <FolderIcon size={40} /> : <ImageIcon size={40} />}</span>
        <h3>{p.scopeName}</h3>
        <p className="lw-muted">{t('Pictures: {n}', { n: numText(p.scopeCount) })}{p.scopeBytes !== null && <> · {sizeText(p.scopeBytes)}</>}</p>
        <p className="lw-muted">{t('Select a picture to see its details.')}</p>
      </div>
    );
  } else if (folders.length === 1 && pics.length === 0) {
    const f = folders[0];
    body = (
      <div className="lw-pbody lw-pnone">
        <span className="lw-eic"><FolderIcon size={40} /></span>
        <h3>{f.folder.name}</h3>
        <p className="lw-muted">{t('Pictures: {n}', { n: numText(f.count) })}</p>
        <div className="lw-actions"><button type="button" className="sc-btn secondary" onClick={() => p.onFolder(f.folder.id)}>{t('Open')}</button>
          {p.onRenameFolder && <NeedsService readOnly={p.readOnly} className="sc-btn quiet small" onClick={() => p.onRenameFolder!(f.folder.id)}><PencilIcon size={14} /><span>{t('Rename')}</span></NeedsService>}
          {p.onDeleteFolder && <NeedsService readOnly={p.readOnly} className="sc-btn quiet small danger" onClick={() => p.onDeleteFolder!(f.folder.id)}><TrashIcon size={14} /><span>{t('Delete folder…')}</span></NeedsService>}</div>
      </div>
    );
  } else if (p.selected.length > 1) {
    body = (
      <div className="lw-pbody lw-pnone">
        <div className="lw-stack" aria-hidden="true">{pics.slice(0, 3).map((x, i) => <span key={x.id} className="lw-stk" style={{ '--i': i } as CSSProperties}><Thumb p={x} /></span>)}</div>
        <h3>{t('Selected: {n}', { n: numText(p.selected.length) })}</h3>
        <p className="lw-muted">{sizeText(pics.reduce((s, x) => s + x.bytes, 0))} · {pageViewsText(pics.reduce((s, x) => s + pageViews(x), 0))}</p>
        <div className="lw-actions">
          {p.onMove && <NeedsService readOnly={p.readOnly} menu className="sc-btn secondary" onClick={p.onMove}><MoveIcon /><span>{t('Move to…')}</span></NeedsService>}
          {pics.length > 0 && p.onTag && <NeedsService readOnly={p.readOnly} menu className="sc-btn secondary" onClick={p.onTag}><TagIcon /><span>{t('Tag…')}</span></NeedsService>}
          {pics.length > 0 && <><button type="button" className="sc-btn secondary" onClick={() => p.onCopy(pics)}><CopyIcon /><span>{t('Copy links')}</span></button>
          {p.onDelete && <NeedsService readOnly={p.readOnly} className="sc-btn secondary danger" onClick={() => p.onDelete!(pics)}><TrashIcon size={14} /><span>{t('Delete')}</span></NeedsService>}</>}</div>
      </div>
    );
  } else {
    const x = pics[0];
    const left = daysUntil(x.expiresAt);
    const soon = expiresSoon(x);
    const path = x.folderId ? folderPath(p.folders, x.folderId) : [];
    body = (
      <div className="lw-pbody">
        <div className="lw-bigpic"><Thumb p={x} className="lw-bigimg" /></div>
        {p.renameField ?? (p.onRename && !p.readOnly
          ? <h3 className="lw-ptitle"><button type="button" className="lw-ptbtn" title={t('Rename')} onClick={() => p.onRename!(x)}>{titleOf(x)}</button></h3>
          : <h3 className="lw-ptitle" title={titleOf(x)}>{titleOf(x)}</h3>)}
        {p.freePlan && soon && x.expiresAt && (
          <div className="lw-xnote">
            <span className="sc-chip warning"><ClockIcon size={12} /><span>{t('Expires {date}', { date: dateText(x.expiresAt, 'short') })}</span></span>
            <p>{t('Pro keeps links for as long as you subscribe.')}
              {p.canSeePlans && <> <button type="button" className="sc-btn link lw-inline" onClick={p.onPlans}>{t('See plans')}</button></>}</p>
          </div>
        )}
        <div className="sc-linkbox"><span dir="ltr">{shortLink(x.url)}</span>
          <button type="button" className="sc-btn quiet small" onClick={() => p.onCopy([x])}><CopyIcon /><span>{t('Copy link')}</span></button>
        </div>
        <div className="lw-actions">
          {x.editable && <button type="button" className="sc-btn primary" disabled={p.busy} aria-busy={p.busy || undefined} onClick={() => p.onEdit(x)}><PencilIcon size={14} /><span>{t('Open to edit')}</span></button>}
          <button type="button" className="sc-btn secondary" onClick={() => p.onPage(x)}><OpenIcon /><span>{t('Open the page')}</span></button>
        </div>
        {(p.onRename || p.onDelete) && (
          <div className="lw-actions">
            {p.onRename && <NeedsService readOnly={p.readOnly} className="sc-btn quiet small" onClick={() => p.onRename!(x)}><PencilIcon size={14} /><span>{t('Rename')}</span></NeedsService>}
            {p.onDelete && <NeedsService readOnly={p.readOnly} className="sc-btn quiet small danger" onClick={() => p.onDelete!([x])}><TrashIcon size={14} /><span>{t('Delete')}</span></NeedsService>}
          </div>
        )}
        <dl className="lw-facts">
          <dt>{t('Views')}</dt><dd>{pageViewsText(pageViews(x))}<br /><span className="lw-muted">{fileViewsText(fileViews(x))}</span></dd>
          <dt>{t('Shared on')}</dt><dd>{dateText(x.createdAt)}</dd>
          <dt>{t('Last viewed')}</dt><dd>{x.lastViewedAt ? dateText(x.lastViewedAt) : t('Not viewed yet')}</dd>
          <dt>{t('Expiry')}</dt><dd>{x.expiresAt && left !== null
            ? <><span className={soon ? 'lw-xsoon' : undefined}>{dateText(x.expiresAt)}</span><br /><span className="lw-muted">{relDays(left)}</span></>
            : t('No expiry')}</dd>
          <dt>{t('The SkitchCraft strip')}</dt><dd>{x.watermarked ? t('Under the picture') : p.paid ? t('Removed with Pro') : t('No strip')}</dd>
          <dt>{t('Size')}</dt><dd>{sizeText(x.bytes)} · <bdi dir="ltr">{dimsText(x)}</bdi>{x.format ? ` · ${x.format.toUpperCase()}` : ''}</dd>
          <dt>{t('Editable copy')}</dt><dd>{x.editable ? t('Kept, private to you') : t('Not kept')}</dd>
          <dt>{t('Folder')}</dt><dd className="lw-folderdd">{path.length
            ? <button type="button" className="sc-btn quiet small lw-fbtn" onClick={() => p.onFolder(path[path.length - 1].id)}><FolderIcon size={14} /><span>{path.map((f) => f.name).join(' › ')}</span></button>
            : <span>{t('No folder')}</span>}
            {p.onMove && <NeedsService readOnly={p.readOnly} menu className="sc-btn quiet small lw-factbtn" onClick={p.onMove}><MoveIcon /><span>{t('Move to…')}</span></NeedsService>}</dd>
          <dt>{t('Tags')}</dt><dd className="lw-tagsdd">{(x.tags ?? []).length
            ? (x.tags ?? []).map((n) => <span key={n} className="sc-chip tag"><TagDot color={p.tagColor(n)} /><span dir="auto">{n}</span>
              {p.onUntag && !p.readOnly && <button type="button" className="x" aria-label={t('Remove the tag {name}', { name: n })} onClick={() => p.onUntag!(x, n)}><CloseIcon size={10} /></button>}</span>)
            : <span>{t('No tags')}</span>}
            {p.onTag && <NeedsService readOnly={p.readOnly} menu className="sc-btn quiet small lw-factbtn" onClick={p.onTag}><PlusIcon /><span>{t('Add tag')}</span></NeedsService>}</dd>
        </dl>
      </div>
    );
  }
  return <aside className="lw-pane" aria-label={t('Preview pane')}>{body}</aside>;
}
