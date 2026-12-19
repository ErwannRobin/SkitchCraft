// The sidebar of the Cloud library (docs/ui/cloud.md §4.11): the smart lists, the folder tree and the tags. Read-only in
// this version: a click filters, the tree opens and closes (editing comes with folders and tags, package 4b). The tree
// is a real tree (one tab stop, arrows move, Right/Left open and close, mirrored in right-to-left languages).
import { useRef, type CSSProperties, type KeyboardEvent, type ReactElement } from 'react';
import { t } from '../../i18n';
import type { CloudFolder, CloudTag } from '../../lib/cloud';
import { childFolders, rootFolders, sameScope, type Scope, type SmartScope } from './model';
import { numText, TagDot } from './Items';
import { ChevronIcon, ClockIcon, FolderIcon, ImageIcon, PencilIcon, RecentIcon } from './icons';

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
  const branch = (list: CloudFolder[], level: number) => list.forEach((f, i) => {
    const kids = childFolders(p.folders, f.id, p.lang);
    const open = p.expanded.has(f.id);
    const cur = current === f.id;
    const n = p.folderCounts.get(f.id) ?? 0;
    rows.push(
      <li key={f.id} role="treeitem" data-fid={f.id} aria-level={level} aria-setsize={list.length} aria-posinset={i + 1} aria-selected={cur}
        aria-expanded={kids.length ? open : undefined} tabIndex={f.id === tabStop ? 0 : -1}
        onClick={() => p.onScope({ type: 'folder', id: f.id })}>
        <div className={`lw-srow${cur ? ' cur' : ''}`} style={{ '--lvl': level - 1 } as CSSProperties}>
          {kids.length
            ? <span className="lw-disc" onClick={(e) => { e.stopPropagation(); p.onToggle(f.id); }} aria-hidden="true"><ChevronIcon /></span>
            : <span className="lw-disc" aria-hidden="true" />}
          <FolderIcon />
          <span className="lw-sname">{f.name}</span>
          <span className="lw-scount">{n ? numText(n) : ''}</span>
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
              <button type="button" className={`lw-srow${cur ? ' cur' : ''}`} aria-current={cur ? 'page' : undefined} onClick={() => p.onScope({ type: k } as Scope)}>
                {icon}<span className="lw-sname">{label}</span>
                <span className={`lw-scount${k === 'expiring' && n ? ' warn' : ''}`}>{p.loading || p.failed || !n ? '' : numText(n)}</span>
              </button>
            </li>
          );
        })}
      </ul>
      <div className="lw-shead"><h3 id="lw-h-folders">{t('Folders')}</h3></div>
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
              return (
                <li key={x.name}>
                  <button type="button" className={`lw-srow${cur ? ' cur' : ''}`} aria-current={cur ? 'page' : undefined} onClick={() => p.onScope({ type: 'tag', name: x.name })}>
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
