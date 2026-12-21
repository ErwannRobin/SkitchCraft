// The sidebar of the Cloud library (docs/ui/cloud.md §4.11): the smart lists, the folder tree and the tags. A click
// filters; a folder or a tag has a context menu (also Shift+F10), F2 renames it in place and Delete asks to delete it;
// "+" makes a folder. Pictures are dropped on folders, on tags and on "All pictures" (no folder), folders on folders.
// The tree is a real tree (one tab stop, arrows move, Right/Left open and close, mirrored in right-to-left languages).
import { useRef, type CSSProperties, type KeyboardEvent, type MouseEvent, type ReactElement, type ReactNode } from 'react';
import { t } from '../../i18n';
import { tagKey, type CloudFolder, type CloudTag } from '../../lib/cloud';
import { dropKey, type Drop } from './filing';
import { childFolders, rootFolders, sameScope, type Scope, type SmartScope } from './model';
import { numText, TagDot } from './Items';
import { ChevronIcon, ClockIcon, FolderIcon, ImageIcon, PencilIcon, PlusIcon, RecentIcon } from './icons';

export interface SidebarProps {
  scope: Scope;
  loading: boolean;
  failed: boolean;
  counts: Record<SmartScope, number | null>;
  /** "Expiring soon" is shown on plans that expire pictures. */
  expiring: boolean;
  folders: readonly CloudFolder[];
  /** Pictures directly in each folder, counted from the list. */
  folderCounts: ReadonlyMap<string, number>;
  tags: readonly CloudTag[];
  expanded: ReadonlySet<string>;
  rtl: boolean;
  lang: string;
  onScope(s: Scope): void;
  onToggle(id: string, open?: boolean): void;
  /** Folders can be made, changed and deleted (not with an older service). */
  onNewFolder?(): void;
  /** Offline: "+" is shown, disabled, with the reason. */
  readOnly?: boolean;
  /** F2, Delete and the context menu of a folder or a tag. */
  onRename?(what: Filed): void;
  onDelete?(what: Filed): void;
  onMenu?(what: Filed, at: { x: number; y: number }): void;
  /** The press that may start dragging a folder. */
  onGrab?(e: MouseEvent, id: string): void;
  over?: Drop | null;
  /** The folder or tag being renamed, and its field. */
  renaming?: Filed | null;
  editor?: ReactNode;
  /** Folders whose delete waits for its Undo. */
  pending?: ReadonlySet<string>;
}
/** A folder or a tag of the sidebar. */
export type Filed = { type: 'folder'; id: string } | { type: 'tag'; name: string };

/** The keys of a folder or a tag; true when the key was one of them. */
function filedKey(p: SidebarProps, e: KeyboardEvent<HTMLElement>, what: Filed): boolean {
  if (e.key === 'F2' && p.onRename) p.onRename(what);
  else if ((e.key === 'Delete' || ((e.metaKey || e.ctrlKey) && e.key === 'Backspace')) && p.onDelete) p.onDelete(what);
  else if ((e.key === 'ContextMenu' || (e.key === 'F10' && e.shiftKey)) && p.onMenu) {
    const r = ((e.target as HTMLElement).querySelector('.lw-sname') ?? (e.target as HTMLElement)).getBoundingClientRect();
    p.onMenu(what, { x: p.rtl ? r.right : r.left, y: r.bottom + 2 });
  } else return false;
  e.preventDefault();
  e.stopPropagation();
  return true;
}

export function Sidebar(p: SidebarProps) {
  const tree = useRef<HTMLUListElement>(null);
  const smart: [SmartScope, string, ReactElement][] = [
    ['all', t('All pictures'), <ImageIcon key="i" />],
    ['recent', t('Recent'), <RecentIcon key="r" />],
    ['editable', t('Editable copies'), <PencilIcon key="p" />],
  ];
  if (p.expiring) smart.push(['expiring', t('Expiring soon'), <ClockIcon key="c" />]);
  const current = p.scope.type === 'folder' ? p.scope.id : null;
  const roots = rootFolders(p.folders, p.lang);
  // The tree's single tab stop: the current folder, else the first.
  const tabStop = current && p.folders.some((f) => f.id === current) ? current : roots[0]?.id ?? null;

  const treeKey = (e: KeyboardEvent<HTMLUListElement>) => {
    const items = [...(tree.current?.querySelectorAll<HTMLElement>('[role="treeitem"]') ?? [])];
    const el = (e.target as HTMLElement).closest<HTMLElement>('[role="treeitem"]');
    if (!el) return;
    const i = items.indexOf(el);
    const id = el.dataset.fid!;
    if (filedKey(p, e, { type: 'folder', id })) return;
    const open = p.rtl ? 'ArrowLeft' : 'ArrowRight';
    const close = p.rtl ? 'ArrowRight' : 'ArrowLeft';
    const expanded = el.getAttribute('aria-expanded');
    let to: HTMLElement | undefined;
    if (e.key === 'ArrowDown') to = items[i + 1];
    else if (e.key === 'ArrowUp') to = items[i - 1];
    else if (e.key === 'Home') to = items[0];
    else if (e.key === 'End') to = items[items.length - 1];
    else if (e.key === open) { if (expanded === 'false') p.onToggle(id, true); else if (expanded === 'true') to = items[i + 1]; }
    else if (e.key === close) {
      if (expanded === 'true') p.onToggle(id, false);
      else {
        const level = Number(el.getAttribute('aria-level'));
        to = items.slice(0, i).reverse().find((x) => Number(x.getAttribute('aria-level')) < level);
      }
    } else if (e.key === 'Enter' || e.key === ' ') p.onScope({ type: 'folder', id });
    else return;
    e.preventDefault();
    e.stopPropagation();
    if (to) { items.forEach((x) => { x.tabIndex = -1; }); to.tabIndex = 0; to.focus(); }
  };

  // A flat tree: every visible folder is a direct child of the tree, its place given by aria-level (so a folder's
  // name never includes the names of the folders inside it).
  const rows: ReactElement[] = [];
  const overKey = p.over ? dropKey(p.over) : null;
  const context = (what: Filed) => (e: MouseEvent) => {
    if (!p.onMenu) return;
    e.preventDefault();
    p.onMenu(what, { x: e.clientX, y: e.clientY });
  };
  const branch = (list: CloudFolder[], level: number) => list.forEach((f, i) => {
    const kids = childFolders(p.folders, f.id, p.lang);
    const open = p.expanded.has(f.id);
    const cur = current === f.id;
    const n = p.folderCounts.get(f.id) ?? 0;
    rows.push(
      <li key={f.id} role="treeitem" data-fid={f.id} aria-level={level} aria-setsize={list.length} aria-posinset={i + 1} aria-selected={cur}
        aria-expanded={kids.length ? open : undefined} tabIndex={f.id === tabStop ? 0 : -1}
        onClick={() => p.onScope({ type: 'folder', id: f.id })} onContextMenu={context({ type: 'folder', id: f.id })}
        onMouseDown={(e) => { if (!(e.target as HTMLElement).closest('.lw-disc, input')) p.onGrab?.(e, f.id); }}>
        <div data-drop-folder={p.pending?.has(f.id) ? undefined : f.id} className={`lw-srow${cur ? ' cur' : ''}${overKey === `folder:${f.id}` ? ' drop' : ''}${p.pending?.has(f.id) ? ' pending' : ''}`} style={{ '--lvl': level - 1 } as CSSProperties}>
          {kids.length
            ? <span className="lw-disc" onClick={(e) => { e.stopPropagation(); p.onToggle(f.id); }} aria-hidden="true"><ChevronIcon /></span>
            : <span className="lw-disc" aria-hidden="true" />}
          <FolderIcon />
          {p.renaming?.type === 'folder' && p.renaming.id === f.id ? p.editor : <>
            <span className="lw-sname">{f.name}</span>
            <span className="lw-scount">{n ? numText(n) : ''}</span>
          </>}
        </div>
      </li>,
    );
    if (kids.length && open) branch(kids, level + 1);
  });
  branch(roots, 1);

  const skeleton = (widths: number[]) => <div className="lw-sskel" aria-hidden="true">{widths.map((w, i) => <span key={i} className="sc-skel" style={{ width: `${w}%`, height: 10 }} />)}</div>;

  return (
    <nav className="lw-side" aria-label={t('Cloud library')}>
      <ul className="lw-smart">
        {smart.map(([k, label, icon]) => {
          const cur = sameScope(p.scope, { type: k } as Scope);
          const n = p.counts[k];
          return (
            <li key={k}>
              <button type="button" data-drop-folder={k === 'all' ? 'root' : undefined} className={`lw-srow${cur ? ' cur' : ''}${k === 'all' && overKey === 'root' ? ' drop' : ''}`} aria-current={cur ? 'page' : undefined} onClick={() => p.onScope({ type: k } as Scope)}>
                {icon}<span className="lw-sname">{label}</span>
                <span className={`lw-scount${k === 'expiring' && n ? ' warn' : ''}`}>{p.loading || p.failed || !n ? '' : numText(n)}</span>
              </button>
            </li>
          );
        })}
      </ul>
      <div className="lw-shead"><h3 id="lw-h-folders">{t('Folders')}</h3>
        {p.onNewFolder && !p.loading && !p.failed && <button type="button" className="sc-close lw-plus" aria-label={t('New folder')} title={p.readOnly ? t('Needs a connection') : t('New folder')} aria-disabled={p.readOnly || undefined}
          onClick={() => { if (!p.readOnly) p.onNewFolder!(); }}><PlusIcon /></button>}</div>
      {p.loading ? skeleton([70, 55, 62, 48]) : p.failed ? <p className="lw-sempty">–</p> : roots.length === 0
        ? <p className="lw-sempty">{t('No folders yet')}</p>
        : <ul role="tree" ref={tree} className="lw-tree" aria-labelledby="lw-h-folders" onKeyDown={treeKey}>{rows}</ul>}
      <div className="lw-shead"><h3 id="lw-h-tags">{t('Tags')}</h3></div>
      {p.loading ? skeleton([40, 52, 36]) : p.failed ? <p className="lw-sempty">–</p> : p.tags.length === 0
        ? <p className="lw-sempty">{t('No tags yet')}</p>
        : (
          <ul className="lw-tags" aria-labelledby="lw-h-tags">
            {p.tags.map((x) => {
              const cur = p.scope.type === 'tag' && sameScope(p.scope, { type: 'tag', name: x.name });
              const what: Filed = { type: 'tag', name: x.name };
              if (p.renaming?.type === 'tag' && tagKey(p.renaming.name) === tagKey(x.name)) return <li key={x.name}><div className="lw-srow"><TagDot color={x.color} />{p.editor}</div></li>;
              return (
                <li key={x.name}>
                  <button type="button" data-drop-tag={x.name} data-tag={tagKey(x.name)} className={`lw-srow${cur ? ' cur' : ''}${overKey === dropKey(what) ? ' drop' : ''}`} aria-current={cur ? 'page' : undefined}
                    onKeyDown={(e) => filedKey(p, e, what)} onContextMenu={context(what)} onClick={() => p.onScope({ type: 'tag', name: x.name })}>
                    <TagDot color={x.color} /><span className="lw-sname">{x.name}</span><span className="lw-scount">{x.count ? numText(x.count) : ''}</span>
                  </button>
                </li>
              );
            })}
          </ul>
        )}
    </nav>
  );
}
