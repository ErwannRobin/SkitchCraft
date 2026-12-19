// The Cloud library (issue #287 §3.5, docs/ui/cloud.md §4.11 and §5, mock-up docs/mockups/cloud/library.html): the
// whole library in the app, working like a file explorer. It replaces the six cards of the old "Shared links" sheet
// (docs/decisions.md D22). A large sheet over the editor: a sidebar (smart lists, folder tree, tags), the content in
// three views (List, Details, Preview) with a path bar, search and sort, and a preview pane that can be hidden.
// Selection and keys work as in a file manager: click, Shift and Cmd/Ctrl click, a rectangle in Preview, select all,
// arrows, Enter opens, Space shows or hides the preview pane, Cmd/Ctrl C copies the links (decision 13).
// Rename, delete with Undo, paging and the offline copy come in mission 4a.2; editing folders and tags in 4b; the
// account panel in 4c (until then the account button opens the account sheet).
import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { currentLang, t } from '../../i18n';
import {
  cloudErrorFix, cloudErrorMessage, cloudFixLabel, daysText, isLive, sizeText,
  type CloudAccount, type CloudFix, type CloudFolder, type CloudTag, type Publication,
} from '../../lib/cloud';
import { useModal } from '../../ui/useModal';
import { textDirection } from '../FirstShareSheet';
import {
  COLUMNS, EMPTY_SELECTION, NAV_KEYS, TILE_MAX, TILE_MIN, clickSelect, columnLabel, expiresSoon, folderPath, keySelect, loadPrefs, matches,
  moveColumn, moveIndex, nextSort, planChip, pruneSelection, rectSelect, savePrefs, scopePictures, selectAll, sidebarTags, sortPictures,
  toggleColumn, viewOf, withView, type LibraryPrefs, type NavKey, type Scope, type Selection, type SmartScope, type SortKey, type View,
} from './model';
import { Items, numText, type Item } from './Items';
import { PreviewPane } from './PreviewPane';
import { Sidebar } from './Sidebar';
import {
  ArrowDownIcon, ArrowUpIcon, BackIcon, ChevronIcon, ClockIcon, CloseIcon, CloudIcon, ColumnsIcon, ErrorIcon, GlobeIcon, GridIcon, ImageIcon, ListIcon,
  PaneIcon, ProIcon, RedactIcon, RetryIcon, SearchIcon, TableIcon, TrashIcon, UserIcon,
} from './icons';
import '../cloud.css';
import './library.css';

export interface CloudLibraryProps {
  /** Where it opens (a skitchcraft://cloud/library link may name a folder); "All pictures" by default. */
  scope?: Scope;
  /** Changed to read everything again (a skitchcraft://cloud/library link, back from a sign-in). */
  reload?: number;
  list(): Promise<Publication[]>;
  folders?(): Promise<CloudFolder[]>;
  tags?(): Promise<CloudTag[]>;
  account(): Promise<CloudAccount>;
  copy(text: string): Promise<void>;
  /** Opens an address in the browser (a picture's page). */
  open(url: string): void;
  /** Downloads a picture's editable copy and opens it in the editor (D22). */
  openDocument(p: Publication): Promise<void>;
  /** The account: sign in, plan, storage (the account sheet until the account panel of package 4c). */
  onAccount(): void;
  /** The plans ("Get Pro", "See plans"). */
  onPlans(): void;
  /** The empty state's main action: open a picture to share. */
  onOpenPicture?(): void;
  onHow?(): void;
  fix?(f: CloudFix): Promise<void>;
  /** Another sheet is open over the library: it gets the keys. */
  covered?: boolean;
  onClose(): void;
}

type Load = { state: 'loading' } | { state: 'ready'; items: Publication[] } | { state: 'error'; message: string; fix: CloudFix | null };
type Menu = null | 'columns' | 'path';
const SEARCH_DELAY = 200;
const SKELETON_DELAY = 150;

export function CloudLibrary(p: CloudLibraryProps) {
  const root = useRef<HTMLDivElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const reveal = useRef<{ reveal(index: number): void } | null>(null);
  const lang = currentLang();
  const dir = textDirection(lang);
  const rtl = dir === 'rtl';

  const [load, setLoad] = useState<Load>({ state: 'loading' });
  const [skeleton, setSkeleton] = useState(false);
  const [folders, setFolders] = useState<CloudFolder[]>([]);
  const [tagList, setTagList] = useState<CloudTag[]>([]);
  const [account, setAccount] = useState<CloudAccount | null>(null);
  const [scope, setScope] = useState<Scope>(() => p.scope ?? { type: 'all' });
  const [query, setQuery] = useState('');
  const [q, setQ] = useState('');
  const [prefs, setPrefsState] = useState<LibraryPrefs>(loadPrefs);
  const [sel, setSel] = useState<Selection>(EMPTY_SELECTION);
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const [menu, setMenu] = useState<Menu>(null);
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [expiryClosed, setExpiryClosed] = useState(false);
  const setPrefs = (f: (p: LibraryPrefs) => LibraryPrefs) => setPrefsState((cur) => { const next = f(cur); savePrefs(next); return next; });

  // ---------- loading ----------
  const { list, folders: getFolders, tags: getTags, account: getAccount, reload } = p;
  const refresh = useCallback(() => {
    setLoad({ state: 'loading' });
    list().then((items) => setLoad({ state: 'ready', items: items.filter(isLive) }),
      (e) => setLoad({ state: 'error', message: cloudErrorMessage(e), fix: cloudErrorFix(e) }));
    getFolders?.().then(setFolders, () => setFolders([]));
    getTags?.().then(setTagList, () => setTagList([]));
    getAccount().then(setAccount, () => setAccount(null));
  }, [list, getFolders, getTags, getAccount]);
  useEffect(refresh, [refresh, reload]);
  // The skeleton shows after 150 ms only: no flash for a fast answer.
  useEffect(() => {
    if (load.state !== 'loading') { setSkeleton(false); return; }
    const timer = window.setTimeout(() => setSkeleton(true), SKELETON_DELAY);
    return () => window.clearTimeout(timer);
  }, [load.state]);
  // Search as you type, a moment after the last key.
  useEffect(() => {
    const timer = window.setTimeout(() => setQ(query), SEARCH_DELAY);
    return () => window.clearTimeout(timer);
  }, [query]);
  // A folder opened from a link: its ancestors open in the tree once the folders are known.
  useEffect(() => {
    if (scope.type === 'folder') setExpanded((e) => new Set([...e, ...folderPath(folders, scope.id).slice(0, -1).map((f) => f.id)]));
  }, [folders]); // eslint-disable-line react-hooks/exhaustive-deps
  const say = (text: string) => { setMessage(''); window.setTimeout(() => setMessage(text), 30); };

  // ---------- what is shown ----------
  const all = useMemo(() => (load.state === 'ready' ? load.items : []), [load]);
  const view: View = viewOf(prefs, scope);
  const tags = useMemo(() => sidebarTags(tagList, all, lang), [tagList, all, lang]);
  const tagColor = useCallback((name: string) => tags.find((x) => x.name === name)?.color ?? null, [tags]);
  const folderCounts = useMemo(() => {
    const m = new Map<string, number>();
    for (const x of all) if (x.folderId) m.set(x.folderId, (m.get(x.folderId) ?? 0) + 1);
    return m;
  }, [all]);
  const expiring = account ? account.retentionDays !== null : all.some((x) => x.expiresAt);
  const free = !!account && account.planRank === 0;
  const inScope = useMemo(() => scopePictures(all, scope), [all, scope]);
  const items: Item[] = useMemo(() => {
    const pics = sortPictures(inScope.filter((x) => matches(x, q, lang)), prefs.sort, lang);
    const out: Item[] = [];
    if (scope.type === 'folder' && !q.trim()) {
      for (const f of folders.filter((x) => x.parentId === scope.id).sort((a, b) => a.name.localeCompare(b.name, lang)))
        out.push({ kind: 'folder', id: `F:${f.id}`, folder: f, count: folderCounts.get(f.id) ?? 0 });
    }
    for (const x of pics) out.push({ kind: 'pic', id: x.id, p: x });
    return out;
  }, [inScope, q, lang, prefs.sort, scope, folders, folderCounts]);
  const order = useMemo(() => items.map((x) => x.id), [items]);
  useEffect(() => { setSel((s) => pruneSelection(s, order)); }, [order]);
  const selected = useMemo(() => items.filter((x) => sel.ids.has(x.id)), [items, sel]);
  const selectedPics = selected.flatMap((x) => (x.kind === 'pic' ? [x.p] : []));
  const counts: Record<SmartScope, number | null> = {
    all: all.length, recent: null, editable: all.filter((x) => x.editable).length, expiring: all.filter((x) => expiresSoon(x)).length,
  };

  const scopeName = (s: Scope = scope): string => {
    switch (s.type) {
      case 'all': return t('All pictures');
      case 'recent': return t('Recent');
      case 'editable': return t('Editable copies');
      case 'expiring': return t('Expiring soon');
      case 'tag': return s.name;
      case 'folder': return folders.find((f) => f.id === s.id)?.name ?? t('Folder');
    }
  };

  // ---------- actions ----------
  const go = (s: Scope) => {
    setScope(s);
    setSel(EMPTY_SELECTION);
    setMenu(null);
    if (s.type === 'folder') setExpanded((e) => new Set([...e, ...folderPath(folders, s.id).slice(0, -1).map((f) => f.id)]));
  };
  const copyLinks = async (ps: readonly Publication[]) => {
    if (!ps.length) return;
    try {
      await p.copy(ps.map((x) => x.url).join('\n'));
      say(ps.length > 1 ? t('Links copied: {n}', { n: numText(ps.length) }) : t('Link copied'));
    } catch { say(t('The link could not be copied: select it and copy it by hand.')); }
  };
  const edit = async (x: Publication) => {
    setBusy(x.id);
    say(t('Opening the editable copy of “{title}”…', { title: x.title || t('Untitled') }));
    try { await p.openDocument(x); } catch (e) { say(cloudErrorMessage(e)); } finally { setBusy(null); }
  };
  const openPage = (x: Publication) => { p.open(x.url); say(t('Opening the page in your browser…')); };
  /** Enter and double click: a folder opens; a picture opens its editable copy in the editor, or its page (decision 13). */
  const openItem = (id: string | null) => {
    const it = items.find((x) => x.id === id);
    if (!it) return;
    if (it.kind === 'folder') { go({ type: 'folder', id: it.folder.id }); return; }
    if (it.p.editable) void edit(it.p); else openPage(it.p);
  };
  const togglePane = () => setPrefs((x) => ({ ...x, pane: !x.pane }));
  const setView = (v: View) => setPrefs((x) => withView(x, scope, v));
  const sortBy = (k: SortKey) => setPrefs((x) => ({ ...x, sort: nextSort(x.sort, k) }));

  const onKey = (e: KeyboardEvent<HTMLDivElement>, cols: number, page: number) => {
    const mod = e.metaKey || e.ctrlKey;
    const key = e.key;
    if (NAV_KEYS.includes(key)) {
      const cur = sel.focus === null ? -1 : order.indexOf(sel.focus);
      const i = moveIndex(cur, order.length, key as NavKey, cols, page, rtl);
      if (i < 0) return;
      e.preventDefault();
      setSel(keySelect(sel, order, order[i], { shift: e.shiftKey, toggle: mod }));
      reveal.current?.reveal(i);
    } else if (key === 'Enter') { e.preventDefault(); openItem(sel.focus); }
    else if (key === ' ') {
      e.preventDefault();
      if (mod && sel.focus) setSel(clickSelect(sel, order, sel.focus, { toggle: true }));
      else togglePane();
    } else if (mod && key.toLowerCase() === 'a') { e.preventDefault(); setSel(selectAll(order, sel)); }
    else if (mod && key.toLowerCase() === 'c') { e.preventDefault(); void copyLinks(selectedPics); }
  };

  /** Esc closes the open menu first, then empties the search being typed, then the library. */
  const escape = () => {
    if (menu) { setMenu(null); return; }
    if (document.activeElement === searchRef.current && query) { setQuery(''); setQ(''); return; }
    p.onClose();
  };
  useModal(root, escape, undefined, !p.covered);

  // ---------- regions ----------
  const chip = planChip(account);
  const loading = load.state === 'loading';
  const failed = load.state === 'error';
  const empty = load.state === 'ready' && all.length === 0;

  const pathParts: { label: string; scope: Scope }[] = scope.type === 'folder'
    ? [{ label: t('All pictures'), scope: { type: 'all' } }, ...folderPath(folders, scope.id).map((f) => ({ label: f.name, scope: { type: 'folder', id: f.id } as Scope }))]
    : [{ label: scopeName(), scope }];
  const hidden = pathParts.length > 3 ? pathParts.slice(1, -1) : [];
  const shownParts = hidden.length ? [pathParts[0], null, pathParts[pathParts.length - 1]] : pathParts;

  let content: ReactNode;
  if (loading) {
    content = (
      <div className="lw-scroll" aria-busy="true">
        <p className="sc-visually-hidden" role="status">{t('Loading…')}</p>
        {skeleton && <Skeleton view={view} />}
      </div>
    );
  } else if (failed) {
    content = (
      <div className="lw-scroll">
        <div className="lw-empty">
          <span className="lw-eic danger"><ErrorIcon size={40} /></span>
          <h3>{t('The Cloud library could not be loaded.')}</h3>
          <p className="lw-svcmsg">{load.message}</p>
          <p>{t('Your links still work. Nothing was changed.')}</p>
          <div className="lw-actions">
            {load.fix && p.fix
              ? <button type="button" className="sc-btn primary" onClick={() => void p.fix!(load.fix!).then(refresh, (e) => say(cloudErrorMessage(e)))}>{cloudFixLabel(load.fix)}</button>
              : <button type="button" className="sc-btn primary" onClick={refresh}><RetryIcon /><span>{t('Try again')}</span></button>}
            <button type="button" className="sc-btn secondary" onClick={p.onAccount}>{t('Account')}</button>
          </div>
        </div>
      </div>
    );
  } else if (empty) {
    content = (
      <div className="lw-scroll">
        <div className="lw-empty">
          <span className="lw-eic"><CloudIcon size={48} /></span>
          <h3>{t('Share your first picture')}</h3>
          <p>{t('Choose Share link in the editor. Your links show up here, on every device you sign in to.')}</p>
          <ul className="sc-facts lw-facts-box">
            <li><GlobeIcon /><span>{t('Anyone with the link can see this picture.')}</span></li>
            <li><RedactIcon /><span>{t('Hidden parts are burned in. Nobody can recover them.')}</span></li>
            <li><TrashIcon /><span>{t('You can delete the link at any time.')}</span></li>
          </ul>
          <div className="lw-actions">
            {p.onOpenPicture && <button type="button" className="sc-btn primary" onClick={p.onOpenPicture}><ImageIcon size={14} /><span>{t('Open a picture…')}</span></button>}
            {p.onHow && <button type="button" className="sc-btn quiet link" onClick={p.onHow}>{t('How it works')}</button>}
          </div>
        </div>
      </div>
    );
  } else if (items.length === 0) {
    content = (
      <div className="lw-scroll">
        <div className="lw-empty">
          <span className="lw-eic"><SearchIcon size={40} /></span>
          <h3>{q.trim() ? t('Nothing matches') : t('Nothing here yet')}</h3>
          {q.trim() && <p>{t('No title or tag contains “{q}”.', { q: q.trim() })}</p>}
          <div className="lw-actions"><button type="button" className="sc-btn secondary" onClick={() => { setQuery(''); setQ(''); go({ type: 'all' }); }}>{t('Clear filters')}</button></div>
        </div>
      </div>
    );
  } else {
    content = (
      <Items view={view} items={items} sel={sel} columns={prefs.columns} sort={prefs.sort} tile={prefs.tile} tagColor={tagColor}
        showExpiry={expiring} rtl={rtl} label={t('Pictures')} scrollRef={reveal} onSort={sortBy}
        onPick={(id, m) => setSel(clickSelect(sel, order, id, m))}
        onRect={(ids, add) => setSel((s) => rectSelect(add ? s : EMPTY_SELECTION, ids, add))}
        onOpen={openItem} onKey={onKey} />
    );
  }

  const showPane = prefs.pane && !failed && !empty;
  const bytesInScope = inScope.reduce((s, x) => s + x.bytes, 0);
  const banner = scope.type === 'expiring' && free && !expiryClosed && account?.retentionDays != null ? (
    <div className="sc-banner warning lw-banner">
      <ClockIcon />
      <div className="sc-grow">
        <p>{t('A picture not viewed for {time} is deleted.', { time: daysText(account.retentionDays) })}</p>
        <p>{t('Pro keeps links for as long as you subscribe.')}</p>
      </div>
      {account.purchases && <button type="button" className="sc-btn quiet small" onClick={p.onPlans}>{t('See plans')}</button>}
      <button type="button" className="sc-close" aria-label={t('Close')} onClick={() => setExpiryClosed(true)}><CloseIcon /></button>
    </div>
  ) : null;
  const storage = account && account.storage.limit > 0 ? account.storage : null;
  const ratio = storage ? Math.min(1, storage.used / storage.limit) : 0;

  return (
    <div className="sc-scrim lw-scrim" onPointerDown={(e) => { if (e.target === e.currentTarget) p.onClose(); }}>
      <div ref={root} tabIndex={-1} className="lw-win" dir={dir} role="dialog" aria-modal="true" aria-labelledby="lw-title">
        <header className="lw-top">
          <h2 id="lw-title">{t('Cloud library')}</h2>
          <div className="lw-chips">
            {chip?.kind === 'get' && <button type="button" className="sc-chip accent" onClick={p.onPlans}><ProIcon /><span>{chip.label}</span></button>}
            {chip?.kind === 'plan' && <span className="sc-chip accent" title={t('Your plan')}><ProIcon /><span>{chip.label}</span></span>}
            <button type="button" className="sc-btn quiet small" onClick={p.onAccount} title={account?.email ?? undefined}><UserIcon /><span>{t('Account')}</span></button>
            <button type="button" className="sc-close" onClick={p.onClose} aria-label={t('Close')}><CloseIcon /></button>
          </div>
        </header>
        <div className="lw-tools" role="toolbar" aria-label={t('Cloud library')}>
          <nav className="lw-path" aria-label={t('Path')}>
            <ol>
              {shownParts.map((x, i) => {
                const sep = i > 0 && <span className="lw-psep" aria-hidden="true"><ChevronIcon /></span>;
                if (x === null) {
                  return (
                    <li key="more">{sep}
                      <span className="lw-menuwrap">
                        <button type="button" className="lw-pbtn" aria-haspopup="menu" aria-expanded={menu === 'path'} aria-label={t('More')} onClick={() => setMenu(menu === 'path' ? null : 'path')}>…</button>
                        {menu === 'path' && <MenuList label={t('Path')} onClose={() => setMenu(null)} items={hidden.map((h) => ({ label: h.label, run: () => go(h.scope) }))} />}
                      </span>
                    </li>
                  );
                }
                const last = i === shownParts.length - 1;
                return (
                  <li key={i}>{sep}
                    {last ? <span className="lw-pcur" aria-current="page">{x.label}</span>
                      : <button type="button" className="lw-pbtn" onClick={() => go(x.scope)}>{x.label}</button>}
                  </li>
                );
              })}
            </ol>
          </nav>
          <div className="lw-tgrp">
            <ViewSwitch view={view} rtl={rtl} onView={setView} />
            <label className="lw-sort">
              <span className="sc-visually-hidden">{t('Sort by')}</span>
              <select value={prefs.sort.key} onChange={(e) => setPrefs((x) => ({ ...x, sort: { key: e.target.value as SortKey, dir: x.sort.dir } }))} title={t('Sort by')}>
                {COLUMNS.map((k) => <option key={k} value={k}>{columnLabel(k)}</option>)}
              </select>
            </label>
            <button type="button" className="sc-btn quiet small lw-icon" aria-label={prefs.sort.dir > 0 ? t('Ascending') : t('Descending')} title={prefs.sort.dir > 0 ? t('Ascending') : t('Descending')}
              onClick={() => setPrefs((x) => ({ ...x, sort: { ...x.sort, dir: x.sort.dir > 0 ? -1 : 1 } }))}>
              {prefs.sort.dir > 0 ? <ArrowUpIcon size={14} /> : <ArrowDownIcon size={14} />}
            </button>
            {view === 'details' && (
              <span className="lw-menuwrap">
                <button type="button" className="sc-btn quiet small lw-icon" aria-haspopup="dialog" aria-expanded={menu === 'columns'} aria-label={t('Columns')} title={t('Columns')}
                  onClick={() => setMenu(menu === 'columns' ? null : 'columns')}><ColumnsIcon /></button>
                {menu === 'columns' && <ColumnPicker columns={prefs.columns} rtl={rtl} onClose={() => setMenu(null)}
                  onToggle={(k) => setPrefs((x) => ({ ...x, columns: toggleColumn(x.columns, k) }))}
                  onMove={(k, by) => setPrefs((x) => ({ ...x, columns: moveColumn(x.columns, k, by) }))} />}
              </span>
            )}
            {view === 'preview' && (
              <label className="lw-slider" title={t('Thumbnail size')}>
                <span className="sc-visually-hidden">{t('Thumbnail size')}</span>
                <ImageIcon size={12} />
                <input type="range" min={TILE_MIN} max={TILE_MAX} step={8} value={prefs.tile} onChange={(e) => setPrefs((x) => ({ ...x, tile: Number(e.target.value) }))} />
                <ImageIcon size={16} />
              </label>
            )}
            <label className="lw-search">
              <SearchIcon />
              <input ref={searchRef} type="search" autoComplete="off" spellCheck={false} placeholder={t('Search titles and tags')} aria-label={t('Search')} value={query}
                onChange={(e) => setQuery(e.target.value)}
                onKeyDown={(e) => { if (e.key === 'ArrowDown') { e.preventDefault(); root.current?.querySelector<HTMLElement>('.lw-items')?.focus(); } }} />
            </label>
            <button type="button" className="lw-panebtn" aria-pressed={prefs.pane} aria-label={t('Preview pane')} title={t('Preview pane')} onClick={togglePane}><PaneIcon /></button>
          </div>
        </div>
        <div className={`lw-body${showPane ? '' : ' nopane'}`}>
          <Sidebar scope={scope} loading={loading} failed={failed} counts={counts} expiring={expiring} folders={folders} folderCounts={folderCounts}
            tags={tags} expanded={expanded} rtl={rtl} lang={lang} onScope={go}
            onToggle={(id, open) => setExpanded((e) => { const n = new Set(e); if (open ?? !n.has(id)) n.add(id); else n.delete(id); return n; })} />
          <section className="lw-main" aria-label={t('Pictures')}>
            {banner}
            {content}
          </section>
          {showPane && (loading
            ? <aside className="lw-pane" aria-label={t('Preview pane')}><div className="lw-pbody" aria-hidden="true">{skeleton && <>
              <span className="sc-skel" style={{ aspectRatio: '4 / 3' }} /><span className="sc-skel" style={{ height: 14, width: '70%' }} /><span className="sc-skel" style={{ height: 30 }} />
              {[0, 1, 2, 3, 4].map((i) => <span key={i} className="sc-skel" style={{ height: 10, width: '50%' }} />)}</>}</div></aside>
            : <PreviewPane selected={selected} scopeName={scopeName()} scopeCount={inScope.length} scopeBytes={bytesInScope} isFolderScope={scope.type === 'folder'}
              folders={folders} freePlan={free && expiring} canSeePlans={!!account?.purchases} paid={!!account && account.planRank > 0} busy={busy !== null}
              tagColor={tagColor} onCopy={(ps) => void copyLinks(ps)} onEdit={(x) => void edit(x)} onPage={openPage}
              onFolder={(id) => go({ type: 'folder', id })} onPlans={p.onPlans} />)}
        </div>
        <footer className="lw-status">
          <span>{loading ? t('Loading…') : failed ? '' : <>
            {t('Pictures: {n}', { n: numText(inScope.length) })}
            {sel.ids.size > 0 && <> · {t('Selected: {n}', { n: numText(sel.ids.size) })}</>}
          </>}</span>
          <span className="lw-msg" role="status" aria-live="polite">{message}</span>
          {storage && (
            <span className={`lw-meter${ratio >= 1 ? ' full' : ratio >= 0.8 ? ' warn' : ''}`} role="meter" aria-label={t('Storage used')}
              aria-valuemin={0} aria-valuemax={storage.limit} aria-valuenow={Math.min(storage.used, storage.limit)}
              aria-valuetext={t('{used} of {limit} used', { used: sizeText(storage.used), limit: sizeText(storage.limit) })}>
              <span className="lw-mbar"><i style={{ width: `${ratio * 100}%` }} /></span>
              <span aria-hidden="true">{t('{used} of {limit} used', { used: sizeText(storage.used), limit: sizeText(storage.limit) })}</span>
            </span>
          )}
        </footer>
      </div>
    </div>
  );
}

/** List, Details, Preview: a radio group (arrows move and choose). */
function ViewSwitch({ view, rtl, onView }: { view: View; rtl: boolean; onView(v: View): void }) {
  const views: [View, string, ReactNode][] = [['list', t('List'), <ListIcon key="l" />], ['details', t('Details'), <TableIcon key="d" />], ['preview', t('Preview'), <GridIcon key="p" />]];
  const ref = useRef<HTMLDivElement>(null);
  const key = (e: KeyboardEvent<HTMLDivElement>) => {
    const i = views.findIndex(([v]) => v === view);
    const next = rtl ? 'ArrowLeft' : 'ArrowRight', prev = rtl ? 'ArrowRight' : 'ArrowLeft';
    let j = i;
    if (e.key === next || e.key === 'ArrowDown') j = (i + 1) % views.length;
    else if (e.key === prev || e.key === 'ArrowUp') j = (i + views.length - 1) % views.length;
    else return;
    e.preventDefault();
    onView(views[j][0]);
    window.setTimeout(() => ref.current?.querySelector<HTMLElement>('[aria-checked="true"]')?.focus(), 0);
  };
  return (
    <div className="lw-view" role="radiogroup" aria-label={t('View')} ref={ref} onKeyDown={key}>
      {views.map(([v, label, icon]) => (
        <button key={v} type="button" role="radio" aria-checked={view === v} tabIndex={view === v ? 0 : -1} aria-label={label} title={label} onClick={() => onView(v)}>{icon}</button>
      ))}
    </div>
  );
}

/** A small menu under its button: arrows move, Enter chooses, Esc (the library's) closes it. */
function MenuList({ label, items, onClose }: { label: string; items: { label: string; run(): void }[]; onClose(): void }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => { ref.current?.querySelector<HTMLElement>('[role="menuitem"]')?.focus(); }, []);
  const key = (e: KeyboardEvent<HTMLDivElement>) => {
    const all = [...(ref.current?.querySelectorAll<HTMLElement>('[role="menuitem"]') ?? [])];
    const i = all.indexOf(document.activeElement as HTMLElement);
    if (e.key === 'ArrowDown') all[(i + 1) % all.length]?.focus();
    else if (e.key === 'ArrowUp') all[(i - 1 + all.length) % all.length]?.focus();
    else if (e.key === 'Tab') { onClose(); return; } else return;
    e.preventDefault();
  };
  return (
    <div className="sc-chip-menu lw-menu" role="menu" aria-label={label} ref={ref} onKeyDown={key}>
      {items.map((x, i) => <button key={i} type="button" role="menuitem" tabIndex={-1} className="sc-menu-item" onClick={() => { onClose(); x.run(); }}><span>{x.label}</span></button>)}
    </div>
  );
}

/** The columns of Details: show or hide each (the title always shows), and move them left or right. */
function ColumnPicker({ columns, rtl, onToggle, onMove, onClose }: { columns: readonly SortKey[]; rtl: boolean; onToggle(k: SortKey): void; onMove(k: SortKey, by: -1 | 1): void; onClose(): void }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => { ref.current?.querySelector<HTMLElement>('input:not(:disabled)')?.focus(); }, []);
  const ordered = [...columns, ...COLUMNS.filter((k) => !columns.includes(k))];
  // "Left" and "right" are what the person sees: in right-to-left languages the first column is on the right.
  const left: -1 | 1 = rtl ? 1 : -1;
  const can = (i: number, by: -1 | 1) => i + by >= 1 && i + by < columns.length;
  return (
    <div className="sc-chip-menu lw-menu lw-cols" role="dialog" aria-label={t('Columns')} ref={ref}
      onBlur={(e) => { if (!ref.current?.contains(e.relatedTarget as Node | null) && !(e.relatedTarget as HTMLElement | null)?.closest('.lw-menuwrap')) onClose(); }}>
      <ul>
        {ordered.map((k) => {
          const on = columns.includes(k);
          const i = columns.indexOf(k);
          return (
            <li key={k}>
              <label><input type="checkbox" checked={on} disabled={k === 'title'} onChange={() => onToggle(k)} /><span>{columnLabel(k)}</span></label>
              {on && k !== 'title' && <>
                <button type="button" className="sc-close lw-mv" disabled={!can(i, left)} aria-label={`${t('Move left')}: ${columnLabel(k)}`} title={t('Move left')} onClick={() => onMove(k, left)}>
                  <span className="lw-abs-left" aria-hidden="true"><BackIcon /></span></button>
                <button type="button" className="sc-close lw-mv" disabled={!can(i, -left as -1 | 1)} aria-label={`${t('Move right')}: ${columnLabel(k)}`} title={t('Move right')} onClick={() => onMove(k, -left as -1 | 1)}>
                  <span className="lw-abs-right" aria-hidden="true"><BackIcon /></span></button>
              </>}
            </li>
          );
        })}
      </ul>
    </div>
  );
}

/** The skeleton of the view being loaded, the size of the real rows. */
function Skeleton({ view }: { view: View }) {
  if (view === 'preview') {
    return <div className="lw-skel-tiles" aria-hidden="true">{Array.from({ length: 12 }, (_, i) => (
      <div key={i} className="lw-skel-tile"><span className="sc-skel" style={{ aspectRatio: '4 / 3' }} /><span className="sc-skel" style={{ height: 10, width: `${60 + (i * 13) % 30}%` }} /></div>
    ))}</div>;
  }
  return <div aria-hidden="true">{view === 'details' && <div className="lw-skel-head"><span className="sc-skel" style={{ height: 10, width: '30%' }} /></div>}
    {Array.from({ length: 14 }, (_, i) => (
      <div key={i} className="lw-skrow"><span className="sc-skel" style={{ width: 16, height: 16 }} /><span className="sc-skel" style={{ height: 10, width: `${30 + (i * 17) % 35}%` }} />
        <span className="sc-skel" style={{ height: 10, width: 60, marginInlineStart: 'auto' }} /></div>
    ))}</div>;
}

