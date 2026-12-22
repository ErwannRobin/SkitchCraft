// The Cloud library (issue #287 §3.5, docs/ui/cloud.md §4.11 and §5, mock-up docs/mockups/cloud/library.html): the
// whole library in the app, working like a file explorer. It replaces the six cards of the old "Shared links" sheet
// (docs/decisions.md D22). A large sheet over the editor: a sidebar (smart lists, folder tree, tags), the content in
// three views (List, Details, Preview) with a path bar, search and sort, and a preview pane that can be hidden.
// Selection and keys work as in a file manager: click, Shift and Cmd/Ctrl click, a rectangle in Preview, select all,
// arrows, Enter opens, Space shows or hides the preview pane, Cmd/Ctrl C copies the links (decision 13).
// Rename in place (F2, the pane's title or its Rename button), delete with 5 s for Undo (the Delete key or button; Leaving
// or closing sends it at once), loading by page as the list scrolls (paging.ts) and the copy kept on this device, drawn
// first and shown read-only offline (mission 4a.2). Folders and tags (mission 4b, useFiling.tsx): context menus, drag and
// drop, "Arrange by", and the bar of a selection. The account panel comes in 4c (until then the account button opens the
// account panel).
import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent, type MouseEvent as RMouseEvent, type ReactNode } from 'react';
import { currentLang, t } from '../../i18n';
import {
  cloudErrorFix, cloudErrorMessage, cloudFixLabel, daysText, isLive, sizeText,
  type BatchResult, type CloudAccount, type CloudFix, type CloudFolder, type CloudTag, type ListPage, type ListPageQuery, type Publication,
} from '../../lib/cloud';
import { useModal } from '../../ui/useModal';
import { textDirection } from '../FirstShareSheet';
import {
  ARRANGES, COLUMNS, EMPTY_SELECTION, NAV_KEYS, TILE_MAX, TILE_MIN, clickSelect, columnLabel, expiresSoon, folderPath, keySelect, loadPrefs,
  moveColumn, nextSort, planChip, pruneSelection, rectSelect, savePrefs, selectAll, sidebarTags, titleOf,
  toggleColumn, viewOf, withView, type Arrange, type LibraryPrefs, type NavKey, type Scope, type Selection, type SmartScope, type Sort, type SortKey, type View,
} from './model';
import { Items, numText, type Item } from './Items';
import { NeedsService, PreviewPane, type PreviewPaneProps } from './PreviewPane';
import { Sidebar, type SidebarProps } from './Sidebar';
import {
  PAGE_SIZE, clearCopy, isOffline, patchCopy, planList, readCopy, shownPictures, startList, wantsMore, withPage, withPatches, writeCopy,
  type LibraryCopy, type ListState,
} from './paging';
import { DeleteQueue, UNDO_MS, checkTitle, runDelete, runRename, type PendingDelete } from './actions';
import { rememberStorageMoment, storageMoment } from '../plans/planModel';
import { RenameField } from './RenameField';
import { arrangeLabel, canDrop, folderItemId, groupPictures, itemFolder, type GroupHead, type Patch } from './filing';
import { useDrag } from './useDrag';
import { useFiling, type FilingService } from './useFiling';
import {
  ArrowDownIcon, ArrowUpIcon, BackIcon, ChevronIcon, ClockIcon, CloseIcon, CloudIcon, ColumnsIcon, CopyIcon, ErrorIcon, GlobeIcon, GridIcon, ImageIcon, ListIcon, MoveIcon,
  OfflineIcon, PaneIcon, ProIcon, RedactIcon, RetryIcon, SearchIcon, TableIcon, TagIcon, TrashIcon, UserIcon,
} from './icons';
import '../cloud.css';
import './library.css';

export interface CloudLibraryProps {
  /** Where it opens (a skitchcraft://cloud/library link may name a folder); "All pictures" by default. */
  scope?: Scope;
  /** Changed to read everything again (a skitchcraft://cloud/library link, back from a sign-in). */
  reload?: number;
  /** One page of the service's list (`cloudListPage`). */
  page(q: ListPageQuery): Promise<ListPage>;
  /** A new title (the address follows it on the service). Without it, nothing can be renamed. */
  rename?(id: string, title: string): Promise<Publication>;
  /** Deletes one picture. Without it, nothing can be deleted. */
  remove?(id: string): Promise<void>;
  /** Deletes many pictures at once (`cloudBatch` with delete), `batchMax` ids per call. */
  removeMany?(ids: string[]): Promise<BatchResult[]>;
  batchMax?: number;
  /** Pictures deleted on the service: the documents paired with them forget their link (the shared chip). */
  onDeleted?(ids: string[]): void;
  folders?(): Promise<CloudFolder[]>;
  tags?(): Promise<CloudTag[]>;
  /** Changes folders and tags. Without it, they are read-only. */
  filing?: FilingService;
  account(): Promise<CloudAccount>;
  copy(text: string): Promise<void>;
  /** Opens an address in the browser (a picture's page). */
  open(url: string): void;
  /** Downloads a picture's editable copy and opens it in the editor (D22). */
  openDocument(p: Publication): Promise<void>;
  /** The account: sign in, plan, storage (cloud/account). */
  onAccount(): void;
  /** The plans ("Get Pro", "See plans", the storage chip). */
  onPlans(): void;
  /** The order it opens in, not saved ("Free up space": largest first). */
  sort?: Sort;
  /** The empty state's main action: open a picture to share. */
  onOpenPicture?(): void;
  onHow?(): void;
  fix?(f: CloudFix): Promise<void>;
  /** Another sheet is open over the library: it gets the keys. */
  covered?: boolean;
  onClose(): void;
}

type ListError = { message: string; fix: CloudFix | null; offline: boolean };
type Renaming = { id: string; where: 'row' | 'pane'; busy: boolean; error: { message: string; fix: CloudFix | null } | null };
type Menu = null | 'columns' | 'path';
const SEARCH_DELAY = 200;
const SKELETON_DELAY = 150;

/** The same function for the whole life of the explorer, calling the latest one given: drawing the app again never reads
 *  the list again. */
function useSteady<A extends unknown[], R>(fn: (...a: A) => R): (...a: A) => R {
  const ref = useRef(fn); ref.current = fn;
  return useCallback((...a: A) => ref.current(...a), []);
}
const noFolders = () => Promise.resolve<CloudFolder[]>([]);
const noTags = () => Promise.resolve<CloudTag[]>([]);

export function CloudLibrary(p: CloudLibraryProps) {
  const root = useRef<HTMLDivElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const reveal = useRef<{ reveal(index: number): void } | null>(null);
  const lang = currentLang();
  const dir = textDirection(lang);
  const rtl = dir === 'rtl';

  // The copy kept on this device is read first, so the library draws at once (and offline).
  const [copy, setCopy] = useState<LibraryCopy | null>(() => readCopy());
  const [list, setList] = useState<ListState | null>(null);
  const [fetching, setFetching] = useState(false);
  const [listError, setListError] = useState<ListError | null>(null);
  const [drawnEnd, setDrawnEnd] = useState(0);
  const [skeleton, setSkeleton] = useState(false);
  const [folders, setFolders] = useState<CloudFolder[]>(() => copy?.folders ?? []);
  const [tagList, setTagList] = useState<CloudTag[]>(() => copy?.tags ?? []);
  const [account, setAccount] = useState<CloudAccount | null>(null);
  const [scope, setScope] = useState<Scope>(() => p.scope ?? { type: 'all' });
  // A link to a folder while the library is open: it goes there.
  useEffect(() => { if (p.scope) { setScope(p.scope); setSel(EMPTY_SELECTION); setQuery(''); } }, [p.scope]);
  const [query, setQuery] = useState('');
  const [q, setQ] = useState('');
  const [prefs, setPrefsState] = useState<LibraryPrefs>(() => (p.sort ? { ...loadPrefs(), sort: p.sort } : loadPrefs()));
  useEffect(() => { if (p.sort) { const sort = p.sort; setPrefsState((x) => ({ ...x, sort })); } }, [p.sort]);
  const [storageClosed, setStorageClosed] = useState(false);
  const [sel, setSel] = useState<Selection>(EMPTY_SELECTION);
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const [menu, setMenu] = useState<Menu>(null);
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [expiryClosed, setExpiryClosed] = useState(false);
  const [renaming, setRenaming] = useState<Renaming | null>(null);
  const [pending, setPending] = useState<PendingDelete | null>(null);
  const [deleteError, setDeleteError] = useState<{ ids: string[]; message: string } | null>(null);
  const setPrefs = (f: (p: LibraryPrefs) => LibraryPrefs) => setPrefsState((cur) => { const next = f(cur); savePrefs(next); return next; });

  // ---------- loading ----------
  const { reload } = p;
  const getPage = useSteady(p.page), getFolders = useSteady(p.folders ?? noFolders), getTags = useSteady(p.tags ?? noTags), getAccount = useSteady(p.account);
  const grouped = prefs.arrange !== 'none';
  const plan = useMemo(() => planList(scope, prefs.sort, q, grouped), [scope, prefs.sort, q, grouped]);
  const listRef = useRef(list); listRef.current = list;
  const copyRef = useRef(copy); copyRef.current = copy;
  const planRef = useRef(plan); planRef.current = plan;
  const fetchingRef = useRef(false);
  const generation = useRef(0);
  /** Asks the service for the next page of the list being shown. */
  const fetchNext = useCallback(() => {
    const s = listRef.current;
    if (!s || s.done || fetchingRef.current) return;
    const gen = generation.current;
    fetchingRef.current = true;
    setFetching(true);
    getPage({ limit: PAGE_SIZE, cursor: s.cursor, ...planRef.current.query }).then((pg) => {
      if (gen !== generation.current) return;
      fetchingRef.current = false;
      setFetching(false);
      setListError(null);
      setList((cur) => (cur && cur.key === s.key ? withPage(cur, { ...pg, items: pg.items.filter(isLive) }) : cur));
    }, (e) => {
      if (gen !== generation.current) return;
      fetchingRef.current = false;
      setFetching(false);
      setListError({ message: cloudErrorMessage(e), fix: cloudErrorFix(e), offline: isOffline(e) });
    });
  }, [getPage]);
  /** A new list: another scope, search or order, or everything read again. */
  const restart = useCallback(() => {
    generation.current++;
    fetchingRef.current = false;
    setFetching(false);
    setListError(null);
    const fresh = startList(plan.key);
    listRef.current = fresh;
    setList(fresh);
    fetchNext();
  }, [plan.key, fetchNext]);
  useEffect(restart, [restart, reload]);
  const readMeta = useCallback(() => {
    getFolders().then(setFolders, () => {});
    getTags().then(setTagList, () => {});
  }, [getFolders, getTags]);
  const refresh = useCallback(() => {
    restart();
    readMeta();
    getAccount().then(setAccount, () => setAccount(null));
  }, [restart, readMeta, getAccount]);
  useEffect(() => {
    readMeta();
    getAccount().then(setAccount, () => setAccount(null));
  }, [readMeta, getAccount, reload]);
  // More pages: all of them when the list needs them, else when the view nears the end of what is loaded.
  const liveList = list && list.key === plan.key && list.pages > 0 ? list : null;
  useEffect(() => {
    if (!list || list.key !== plan.key || fetching || listError || list.pages === 0) return;
    if (wantsMore(list, plan, drawnEnd, list.items.length)) fetchNext();
  }, [list, plan, fetching, listError, drawnEnd, fetchNext]);
  // Back online: read again.
  useEffect(() => {
    const on = () => { if (listRef.current && !listRef.current.done) refresh(); };
    window.addEventListener('online', on);
    return () => window.removeEventListener('online', on);
  }, [refresh]);
  // Another account's copy is never shown (nor the account's, once signed out).
  useEffect(() => {
    if (account && copy?.owner && copy.owner !== account.email) { clearCopy(); setCopy(null); }
  }, [account, copy]);
  // The whole library, as the service sent it, is kept on this device (with the folders and tags).
  useEffect(() => {
    if (!liveList || !plan.whole) return;
    const next: LibraryCopy = { savedAt: Date.now(), owner: account ? account.email : copy?.owner ?? null, items: liveList.items, total: liveList.total, folders, tags: tagList };
    writeCopy(next);
    setCopy(next);
  }, [liveList, plan.whole, folders, tagList, account]); // eslint-disable-line react-hooks/exhaustive-deps
  const fromCopy = !liveList && !!copy;
  const offline = !liveList && !!listError?.offline;
  const readOnly = !!listError?.offline;
  const loading = !liveList && !copy && !listError;
  // The skeleton shows after 150 ms only: no flash for a fast answer.
  useEffect(() => {
    if (!loading) { setSkeleton(false); return; }
    const timer = window.setTimeout(() => setSkeleton(true), SKELETON_DELAY);
    return () => window.clearTimeout(timer);
  }, [loading]);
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
  const source = useMemo(() => liveList?.items ?? copy?.items ?? [], [liveList, copy]);
  /** The whole library when every picture of it is known (its counts are then exact). */
  const whole = useMemo(() => {
    if (liveList && plan.whole && liveList.done) return liveList.items;
    if (copy && (copy.total === null || copy.items.length >= copy.total)) return copy.items;
    return null;
  }, [liveList, plan.whole, copy]);
  const view: View = viewOf(prefs, scope);
  const tags = useMemo(() => sidebarTags(tagList, whole ?? [], lang).map((x) => (whole ? x : { ...x, count: tagList.find((y) => y.name === x.name)?.count ?? 0 })), [tagList, whole, lang]);
  const tagColor = useCallback((name: string) => tags.find((x) => x.name === name)?.color ?? null, [tags]);
  const folderCounts = useMemo(() => {
    const m = new Map<string, number>();
    if (whole) { for (const x of whole) if (x.folderId) m.set(x.folderId, (m.get(x.folderId) ?? 0) + 1); } else for (const f of folders) m.set(f.id, f.count);
    return m;
  }, [whole, folders]);
  const expiring = account ? account.retentionDays !== null : source.some((x) => x.expiresAt);
  const free = !!account && account.planRank === 0;
  const pics = useMemo(() => shownPictures(source, plan, scope, prefs.sort, q, fromCopy, lang), [source, plan, scope, prefs.sort, q, fromCopy, lang]);
  const groups = useMemo(() => (prefs.arrange === 'none' ? null : groupPictures(pics, prefs.arrange, folders, tagList, lang)), [pics, prefs.arrange, folders, tagList, lang]);
  const { items, heads } = useMemo(() => {
    const out: Item[] = [];
    const heads: GroupHead[] = [];
    if (scope.type === 'folder' && !q.trim()) {
      for (const f of folders.filter((x) => x.parentId === scope.id).sort((a, b) => a.name.localeCompare(b.name, lang)))
        out.push({ kind: 'folder', id: folderItemId(f.id), folder: f, count: folderCounts.get(f.id) ?? 0 });
    }
    const add = (ps: readonly Publication[]) => { for (const x of ps) out.push({ kind: 'pic', id: x.id, p: x }); };
    if (groups) for (const g of groups) { heads.push({ key: g.key, label: g.label, color: g.color, start: out.length, count: g.pictures.length }); add(g.pictures); }
    else add(pics);
    return { items: out, heads };
  }, [pics, groups, q, lang, scope, folders, folderCounts]);
  const order = useMemo(() => items.map((x) => x.id), [items]);
  useEffect(() => { setSel((s) => pruneSelection(s, order)); }, [order]);
  const selected = useMemo(() => items.filter((x) => sel.ids.has(x.id)), [items, sel]);
  const selectedPics = selected.flatMap((x) => (x.kind === 'pic' ? [x.p] : []));
  const wholeTotal = (liveList && plan.whole ? liveList.total : null) ?? copy?.total ?? whole?.length ?? null;
  const counts: Record<SmartScope, number | null> = {
    all: wholeTotal, recent: null, editable: whole ? whole.filter((x) => x.editable).length : null, expiring: whole ? whole.filter((x) => expiresSoon(x)).length : null,
  };
  /** How many pictures the list holds: the service's count when it filtered alone, else what is shown once all is read. */
  const shownTotal = liveList && !plan.clientScope && liveList.total !== null ? Math.max(0, liveList.total - (liveList.items.length - pics.length)) : pics.length;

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
  // ---------- rename ----------
  /** A picture changed on the service (renamed): the list and the copy kept on this device follow. */
  const replacePicture = (x: Publication) => {
    setList((cur) => (cur ? { ...cur, items: cur.items.map((y) => (y.id === x.id ? x : y)) } : cur));
    setCopy((c) => { if (!c) return c; const n = patchCopy(c, { replace: x }); writeCopy(n); return n; });
  };
  /** New folders or tags of some pictures: the list and the copy kept on this device follow at once. */
  const patchPictures = (m: ReadonlyMap<string, Patch>) => {
    if (!m.size) return;
    const next = (cur: ListState | null) => (cur ? { ...cur, items: withPatches(cur.items, m) } : cur);
    listRef.current = next(listRef.current);
    setList(next);
    if (copyRef.current) {
      const kept = { ...copyRef.current, items: withPatches(copyRef.current.items, m) };
      copyRef.current = kept;
      writeCopy(kept);
      setCopy(kept);
    }
  };
  const findPicture = (id: string) => listRef.current?.items.find((x) => x.id === id) ?? copyRef.current?.items.find((x) => x.id === id);
  const canChange = (): boolean => {
    if (readOnly) { say(t('Needs a connection')); return false; }
    return true;
  };
  const startRename = (x: Publication, where: 'row' | 'pane') => {
    if (!p.rename || pending?.ids.includes(x.id) || !canChange()) return;
    if (where === 'pane' && !prefs.pane) setPrefs((y) => ({ ...y, pane: true }));
    setRenaming({ id: x.id, where, busy: false, error: null });
  };
  const focusBack = (where: 'row' | 'pane') => window.setTimeout(() => {
    const el = where === 'pane' ? root.current?.querySelector<HTMLElement>('.lw-ptbtn') : null;
    (el ?? root.current?.querySelector<HTMLElement>('.lw-items'))?.focus({ preventScroll: true });
  }, 0);
  const cancelRename = () => { if (renaming) { setRenaming(null); focusBack(renaming.where); } };
  const commitRename = async (typed: string) => {
    const r = renaming;
    const x = r && source.find((y) => y.id === r.id);
    if (!r || !x || !p.rename || r.busy) return;
    const c = checkTitle(typed, x.title);
    if (c.kind !== 'ok') { setRenaming(null); focusBack(r.where); return; }
    setRenaming({ ...r, busy: true, error: null });
    const res = await runRename(p.rename, x.id, c.title);
    if (!res.ok) { setRenaming((cur) => (cur && cur.id === r.id ? { ...cur, busy: false, error: { message: res.message, fix: res.fix } } : cur)); return; }
    replacePicture(res.picture);
    setRenaming(null);
    say(t('Title saved.'));
    focusBack(r.where);
  };
  const renameField = (where: 'row' | 'pane', style?: CSSProperties) => {
    const x = renaming && renaming.where === where ? source.find((y) => y.id === renaming.id) : null;
    if (!renaming || !x) return undefined;
    return <RenameField key={x.id} initial={x.title} busy={renaming.busy} error={renaming.error} style={style} className={where === 'row' ? 'over' : undefined}
      onCommit={(text) => void commitRename(text)} onCancel={cancelRename}
      onFix={p.fix ? (f) => void p.fix!(f).catch((e) => say(cloudErrorMessage(e))) : undefined} />;
  };

  // ---------- delete, with Undo ----------
  const { batchMax } = p;
  const remove = useSteady(async (id: string) => { await p.remove?.(id); });
  const removeMany = useSteady((ids: string[]) => p.removeMany!(ids));
  const onDeleted = useSteady((ids: string[]) => p.onDeleted?.(ids));
  const hasMany = !!p.removeMany;
  /** Pictures gone from the service leave the list and the copy. */
  const dropPictures = useCallback((ids: string[]) => {
    onDeleted(ids);
    const gone = new Set(ids);
    setList((cur) => (cur ? { ...cur, items: cur.items.filter((x) => !gone.has(x.id)), total: cur.total === null ? null : Math.max(0, cur.total - ids.length) } : cur));
    // Written at once, not through the state: the explorer may already be closed.
    const kept = readCopy();
    if (kept) writeCopy(patchCopy(kept, { remove: ids }));
    setCopy((c) => (c ? patchCopy(c, { remove: ids }) : c));
  }, [onDeleted]);
  const deleteFolderRef = useRef<(id: string) => void>(() => {});
  /** Sends the delete to the service; what went is dropped from the list and the copy, what failed comes back. */
  const sendDelete = useCallback((all: string[]) => {
    for (const x of all) { const f = itemFolder(x); if (f) deleteFolderRef.current(f); }
    const ids = all.filter((x) => itemFolder(x) === null);
    if (!ids.length) return;
    void runDelete({ remove, batch: hasMany ? removeMany : undefined }, ids, batchMax ?? 500).then((out) => {
      if (out.done.length) { dropPictures(out.done); readMeta(); }
      setDeleteError(out.failed.length ? { ids: out.failed, message: out.message ?? t('Not done: {n}. The service did not answer.', { n: numText(out.failed.length) }) } : null);
    });
  }, [remove, removeMany, hasMany, batchMax, dropPictures, readMeta]);
  const sendRef = useRef(sendDelete); sendRef.current = sendDelete;
  const queue = useMemo(() => new DeleteQueue((ids) => sendRef.current(ids), setPending, UNDO_MS), []);
  // Leaving or closing the explorer (or the window) sends the waiting delete at once.
  useEffect(() => {
    const leave = () => queue.flush();
    window.addEventListener('pagehide', leave);
    return () => { window.removeEventListener('pagehide', leave); queue.flush(); };
  }, [queue]);
  const pendingIds = useMemo(() => new Set(pending?.ids ?? []), [pending]);
  const deletePictures = (ps: readonly Publication[]) => {
    const ids = ps.map((x) => x.id).filter((id) => !pendingIds.has(id));
    if (!p.remove || !ids.length || !canChange()) return;
    // The focus moves to the next picture that stays (or the one before).
    const gone = new Set([...ids, ...pendingIds]);
    const last = order.indexOf(ids[ids.length - 1]);
    const next = order.slice(last + 1).find((id) => !gone.has(id)) ?? order.slice(0, Math.max(0, last)).reverse().find((id) => !gone.has(id)) ?? null;
    setSel(next ? { ids: new Set([next]), anchor: next, focus: next } : EMPTY_SELECTION);
    setDeleteError(null);
    if (renaming && ids.includes(renaming.id)) setRenaming(null);
    // The Undo bar is a live region: it says what was deleted.
    queue.start(ids);
  };
  const undoDelete = () => {
    const ids = queue.undo();
    if (!ids.length) return;
    setSel({ ids: new Set(ids), anchor: ids[0], focus: ids[0] });
    say(t('Restored'));
    root.current?.querySelector<HTMLElement>('.lw-items')?.focus({ preventScroll: true });
  };
  const pendingText = (() => {
    if (!pending) return '';
    const folder = itemFolder(pending.ids[0]);
    if (folder) return t('Folder “{name}” deleted. What it held moved up.', { name: folders.find((f) => f.id === folder)?.name ?? '' });
    if (pending.ids.length > 1) return t('Deleted: {n}', { n: numText(pending.ids.length) });
    const x = source.find((y) => y.id === pending.ids[0]);
    return x ? t('“{title}” deleted.', { title: titleOf(x) }) : t('Deleted: {n}', { n: numText(1) });
  })();

  // ---------- folders and tags ----------
  const pendingFolders = useMemo(() => new Set([...pendingIds].flatMap((x) => itemFolder(x) ?? [])), [pendingIds]);
  const focusList = () => root.current?.querySelector<HTMLElement>('.lw-items')?.focus({ preventScroll: true });
  const expand = (id: string) => setExpanded((e) => new Set([...e, ...folderPath(folders, id).map((f) => f.id), id]));
  const filing = useFiling({
    service: p.filing, folders, setFolders, tags, setTags: setTagList, folderCount: (id) => folderCounts.get(id) ?? 0, scope, go, expand,
    find: findPicture, known: () => [...new Map([...(copyRef.current?.items ?? []), ...(listRef.current?.items ?? [])].map((x) => [x.id, x])).values()],
    patch: patchPictures, reload: readMeta, refresh, listToken: () => generation.current, readOnly, canChange, say, lang, rtl,
    onFix: p.fix ? (f) => void p.fix!(f).catch((e) => say(cloudErrorMessage(e))) : undefined,
    queueFolderDelete: (id) => {
      const f = folders.find((x) => x.id === id);
      if (scope.type === 'folder' && scope.id === id) go(f?.parentId ? { type: 'folder', id: f.parentId } : { type: 'all' });
      queue.start([folderItemId(id)]);
    },
    onDeleted: dropPictures, focusList,
    actions: {
      open: (id) => openItem(id), openPage, copyLinks: (ps) => void copyLinks(ps),
      copyImageLink: (x) => { void p.copy(x.rawUrl).then(() => say(t('Link copied')), () => say(t('The link could not be copied: select it and copy it by hand.'))); },
      rename: p.rename ? (x) => startRename(x, 'row') : undefined, remove: p.remove ? deletePictures : undefined,
    },
  });
  deleteFolderRef.current = (id) => filing.deleteFolder(id, false);
  const { drag, start: startDrag, cancel: cancelDrag } = useDrag({
    allowed: (ids, d) => canDrop(ids, d, findPicture, folders), onDrop: filing.drop, onRest: (id) => setExpanded((e) => new Set([...e, id])),
  });
  const canDrag = !!p.filing && !readOnly;
  const itemName = (id: string) => { const f = itemFolder(id); if (f) return folders.find((x) => x.id === f)?.name ?? ''; const x = findPicture(id); return x ? titleOf(x) : ''; };
  const grab = (e: RMouseEvent, id: string, kept: boolean) => {
    const ids = kept ? [...sel.ids].filter((x) => !pendingIds.has(x)) : [id];
    const onClick = kept ? () => setSel(clickSelect(sel, order, id)) : undefined;
    if (canDrag) startDrag(e, { items: ids, label: ids.length > 1 ? t('Selected: {n}', { n: numText(ids.length) }) : itemName(id), onClick });
    else onClick?.();
  };
  const menuAt = (id: string, at: { x: number; y: number }) => {
    const ids = sel.ids.has(id) ? selected.map((x) => x.id) : [id];
    if (!sel.ids.has(id)) setSel(clickSelect(sel, order, id));
    focusList();
    filing.itemMenu(ids, at);
  };
  /** The context menu from the keyboard, under the current item. */
  const menuFromKey = () => {
    const el = root.current?.querySelector<HTMLElement>('.lw-items [data-id].focus .lw-ttl');
    if (!el || !sel.focus) return;
    const box = el.getBoundingClientRect();
    menuAt(sel.focus, { x: rtl ? box.right : box.left, y: box.bottom + 2 });
  };
  const selectedIds = selected.map((x) => x.id);

  const togglePane = () => setPrefs((x) => ({ ...x, pane: !x.pane }));
  const setView = (v: View) => setPrefs((x) => withView(x, scope, v));
  const sortBy = (k: SortKey) => setPrefs((x) => ({ ...x, sort: nextSort(x.sort, k) }));

  const onKey = (e: KeyboardEvent<HTMLDivElement>, move: (from: number, key: NavKey) => number) => {
    const mod = e.metaKey || e.ctrlKey;
    const key = e.key;
    if (NAV_KEYS.includes(key)) {
      const cur = sel.focus === null ? -1 : order.indexOf(sel.focus);
      const i = move(cur, key as NavKey);
      if (i < 0) return;
      e.preventDefault();
      setSel(keySelect(sel, order, order[i], { shift: e.shiftKey, toggle: mod }));
      reveal.current?.reveal(i);
    } else if (key === 'Enter') { e.preventDefault(); if (sel.focus && !pendingIds.has(sel.focus)) openItem(sel.focus); }
    else if (key === 'F2') {
      e.preventDefault();
      const it = items.find((x) => x.id === sel.focus);
      if (it?.kind === 'pic') startRename(it.p, 'row');
      else if (it && !pendingIds.has(it.id)) filing.startNaming({ type: 'folder', id: it.folder.id }, 'row');
    } else if (key === 'Delete' || (mod && key === 'Backspace')) {
      e.preventDefault();
      const folder = selected.find((x) => x.kind === 'folder' && !pendingIds.has(x.id));
      if (selectedPics.length) deletePictures(selectedPics);
      else if (folder?.kind === 'folder' && p.filing) filing.askDelete({ type: 'folder', id: folder.folder.id });
    } else if (key === 'ContextMenu' || (key === 'F10' && e.shiftKey)) { e.preventDefault(); menuFromKey(); }
    else if (key === ' ') {
      e.preventDefault();
      if (mod && sel.focus) setSel(clickSelect(sel, order, sel.focus, { toggle: true }));
      else togglePane();
    } else if (mod && key.toLowerCase() === 'a') { e.preventDefault(); setSel(selectAll(order, sel)); }
    else if (mod && key.toLowerCase() === 'c') { e.preventDefault(); void copyLinks(selectedPics); }
  };

  /** Undo works from anywhere in the library (a folder is deleted from the sidebar), except in a text field, which has its own. */
  const onWinKey = (e: KeyboardEvent<HTMLDivElement>) => {
    if (!(e.metaKey || e.ctrlKey) || e.shiftKey || e.key.toLowerCase() !== 'z' || !pending || (e.target as HTMLElement).matches('input[type="text"], input[type="search"]')) return;
    e.preventDefault();
    undoDelete();
  };
  // The same while nothing has the focus (for a moment after a dialog closes, or after a click beside a control): the key
  // then goes to the page, not to the library, and must not reach the picture behind it.
  const undoRef = useRef(undoDelete); undoRef.current = undoDelete;
  const waiting = !!pending;
  useEffect(() => {
    if (!waiting) return;
    const key = (e: globalThis.KeyboardEvent) => {
      if (e.target !== document.body || !(e.metaKey || e.ctrlKey) || e.shiftKey || e.key.toLowerCase() !== 'z') return;
      e.preventDefault(); e.stopPropagation();
      undoRef.current();
    };
    window.addEventListener('keydown', key, true);
    return () => window.removeEventListener('keydown', key, true);
  }, [waiting]);

  /** Esc closes the open menu first, then empties the search being typed, then the library. */
  const escape = () => {
    if (drag) { cancelDrag(); return; }
    if (renaming) { cancelRename(); return; }
    if (filing.naming) { filing.cancelNaming(); return; }
    if (filing.menuOpen) { filing.closeMenu(); return; }
    if (menu) { setMenu(null); return; }
    if (document.activeElement === searchRef.current && query) { setQuery(''); setQ(''); return; }
    p.onClose();
  };
  useModal(root, escape, undefined, !p.covered && !filing.dialogOpen);

  // ---------- regions ----------
  const chip = planChip(account);
  const storagePct = storageClosed ? null : storageMoment(account);
  const closeStorage = () => { rememberStorageMoment(); setStorageClosed(true); };
  const failed = !liveList && !copy && !!listError;
  const empty = !loading && !failed && source.length === 0 && (fromCopy || (plan.whole && !!liveList?.done));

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
  } else if (failed && listError) {
    content = (
      <div className="lw-scroll">
        <div className="lw-empty">
          <span className="lw-eic danger"><ErrorIcon size={40} /></span>
          <h3>{t('The Cloud library could not be loaded.')}</h3>
          <p className="lw-svcmsg">{listError.message}</p>
          <p>{t('Your links still work. Nothing was changed.')}</p>
          <div className="lw-actions">
            {listError.fix && p.fix
              ? <button type="button" className="sc-btn primary" onClick={() => void p.fix!(listError.fix!).then(refresh, (e) => say(cloudErrorMessage(e)))}>{cloudFixLabel(listError.fix)}</button>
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
        onOpen={openItem} onKey={onKey} pending={pendingIds} onRange={setDrawnEnd}
        heads={heads} onGrab={grab} onMenu={menuAt} dropItem={drag?.over?.type === 'folder' && drag.over.id ? folderItemId(drag.over.id) : null}
        renaming={renaming?.where === 'row' ? renaming.id : filing.naming?.where === 'row' && filing.naming.what.type === 'folder' ? folderItemId(filing.naming.what.id) : null}
        editor={(style) => (renaming ? renameField('row', style) : filing.field('row', 'over', style))}
        footer={liveList && !liveList.done && !plan.all ? <MoreRow loading={fetching} error={listError && !listError.offline ? listError.message : null} onRetry={fetchNext} /> : null} />
    );
  }

  const showPane = prefs.pane && !failed && !empty;
  const bytesInScope = pics.reduce((s, x) => s + x.bytes, 0);
  const savedAt = copy ? new Intl.DateTimeFormat(lang, { dateStyle: 'medium', timeStyle: 'short' }).format(copy.savedAt) : '';
  const banner = fromCopy && listError ? (
    <div className={`sc-banner${offline ? '' : ' warning'} lw-banner`} role="status">
      {offline ? <OfflineIcon /> : <ErrorIcon />}
      <div className="sc-grow">
        <p>{offline ? t('You are offline. This is what we knew last time.') : listError.message}</p>
        <p>{offline ? <>{t('Changes need a connection.')} {t('Updated {time}.', { time: savedAt })}</> : t('Updated {time}.', { time: savedAt })}</p>
      </div>
      <button type="button" className="sc-btn quiet small" onClick={refresh}><RetryIcon /><span>{t('Try again')}</span></button>
    </div>
  ) : deleteError ? (
    <div className="sc-banner warning lw-banner" role="alert">
      <ErrorIcon />
      <div className="sc-grow"><p>{deleteError.message}</p><p>{t('Not done: {n}. The service did not answer.', { n: numText(deleteError.ids.length) })}</p></div>
      <button type="button" className="sc-btn quiet small" onClick={() => { const ids = deleteError.ids; setDeleteError(null); sendDelete(ids); }}><RetryIcon /><span>{t('Try again')}</span></button>
      <button type="button" className="sc-close" aria-label={t('Close')} onClick={() => setDeleteError(null)}><CloseIcon /></button>
    </div>
  ) : filing.notice ? (
    <div className="sc-banner warning lw-banner" role="alert">
      <ErrorIcon />
      <div className="sc-grow"><p>{filing.notice.title}</p>{filing.notice.detail && <p>{filing.notice.detail}</p>}</div>
      {filing.notice.fix && p.fix ? <button type="button" className="sc-btn quiet small" onClick={() => void p.fix!(filing.notice!.fix!).then(filing.clearNotice, (e) => say(cloudErrorMessage(e)))}>{cloudFixLabel(filing.notice.fix)}</button>
        : filing.notice.retry && <button type="button" className="sc-btn quiet small" onClick={() => { const again = filing.notice!.retry!; filing.clearNotice(); again(); }}><RetryIcon /><span>{t('Try again')}</span></button>}
      <button type="button" className="sc-close" aria-label={t('Close')} onClick={filing.clearNotice}><CloseIcon /></button>
    </div>
  ) : scope.type === 'expiring' && free && !expiryClosed && account?.retentionDays != null ? (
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
      <div ref={root} tabIndex={-1} onKeyDown={onWinKey} className={`lw-win${drag ? ' dragging' : ''}`} dir={dir} role="dialog" aria-modal="true" aria-labelledby="lw-title">
        <header className="lw-top">
          <h2 id="lw-title">{t('Cloud library')}</h2>
          <div className="lw-chips">
            {chip?.kind === 'get' && <button type="button" className="sc-chip accent" onClick={p.onPlans}><ProIcon /><span>{chip.label}</span></button>}
            {chip?.kind === 'plan' && <span className="sc-chip accent" title={t('Your plan')}><ProIcon /><span>{chip.label}</span></span>}
            {storagePct !== null && (
              <span className="sc-chip warning lw-storage-chip">
                <button type="button" className="lw-chip-go" onClick={() => { closeStorage(); p.onPlans(); }}>{t('Storage {pct} full', { pct: new Intl.NumberFormat(lang, { style: 'percent' }).format(storagePct / 100) })} · {t('See plans')}</button>
                <button type="button" className="x" aria-label={t('Close')} onClick={closeStorage}><CloseIcon size={10} /></button>
              </span>
            )}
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
                      : <button type="button" className={`lw-pbtn${drag?.over?.type === 'folder' && drag.over.id === (x.scope.type === 'folder' ? x.scope.id : null) ? ' drop' : ''}`}
                          data-drop-folder={x.scope.type === 'folder' ? x.scope.id : 'root'} onClick={() => go(x.scope)}>{x.label}</button>}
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
            <label className="lw-sort">
              <span>{t('Arrange by')}</span>
              <select value={prefs.arrange} onChange={(e) => setPrefs((x) => ({ ...x, arrange: e.target.value as Arrange }))}>
                {ARRANGES.map((k) => <option key={k} value={k}>{arrangeLabel(k)}</option>)}
              </select>
            </label>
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
            onToggle={(id, open) => setExpanded((e) => { const n = new Set(e); if (open ?? !n.has(id)) n.add(id); else n.delete(id); return n; })}
            readOnly={readOnly} over={drag?.over} pending={pendingFolders} renaming={filing.naming?.where === 'side' ? filing.naming.what : null} editor={filing.field('side')}
            {...(p.filing ? {
              onNewFolder: () => filing.newFolder(scope.type === 'folder' ? scope.id : null), onMenu: filing.filedMenu, onDelete: filing.askDelete,
              onRename: (what) => filing.startNaming(what, 'side'),
              onGrab: (e, id) => { if (canDrag && !pendingFolders.has(id)) startDrag(e, { items: [folderItemId(id)], label: itemName(folderItemId(id)) }); },
            } satisfies Partial<SidebarProps> : {})} />
          <section className="lw-main" aria-label={t('Pictures')}>
            {banner}
            {selected.length > 1 && (
              <div className="lw-bulk" role="toolbar" aria-label={t('Selection')}>
                <span className="lw-bcount">{t('Selected: {n}', { n: numText(selected.length) })}</span>
                {p.filing && <NeedsService readOnly={readOnly} menu className="sc-btn quiet small" onClick={(b) => filing.picker('move', selectedIds, b)}><MoveIcon /><span>{t('Move to…')}</span></NeedsService>}
                {p.filing && selectedPics.length > 0 && <NeedsService readOnly={readOnly} menu className="sc-btn quiet small" onClick={(b) => filing.picker('tags', selectedIds, b)}><TagIcon /><span>{t('Tag…')}</span></NeedsService>}
                {selectedPics.length > 0 && <button type="button" className="sc-btn quiet small" onClick={() => void copyLinks(selectedPics)}><CopyIcon /><span>{t('Copy links')}</span></button>}
                {selectedPics.length > 0 && p.remove && <NeedsService readOnly={readOnly} className="sc-btn quiet small danger" onClick={() => deletePictures(selectedPics)}><TrashIcon size={14} /><span>{t('Delete')}</span></NeedsService>}
                <button type="button" className="sc-close" aria-label={t('Clear selection')} title={t('Clear selection')} onClick={() => { setSel(EMPTY_SELECTION); focusList(); }}><CloseIcon /></button>
              </div>
            )}
            {content}
            <div className={`lw-undo${pending ? ' on' : ''}`} role="status">
              {pending && <div className="lw-undobar">
                <span>{pendingText}</span>
                <button type="button" className="sc-btn quiet small" onClick={undoDelete}>{t('Undo')}</button>
                <i className="lw-utime" style={{ animationDuration: `${Math.max(0, pending.until - Date.now())}ms` }} aria-hidden="true" />
              </div>}
            </div>
          </section>
          {showPane && (loading
            ? <aside className="lw-pane" aria-label={t('Preview pane')}><div className="lw-pbody" aria-hidden="true">{skeleton && <>
              <span className="sc-skel" style={{ aspectRatio: '4 / 3' }} /><span className="sc-skel" style={{ height: 14, width: '70%' }} /><span className="sc-skel" style={{ height: 30 }} />
              {[0, 1, 2, 3, 4].map((i) => <span key={i} className="sc-skel" style={{ height: 10, width: '50%' }} />)}</>}</div></aside>
            : <PreviewPane selected={selected} scopeName={scopeName()} scopeCount={shownTotal} scopeBytes={liveList && !liveList.done ? null : bytesInScope} isFolderScope={scope.type === 'folder'}
              folders={folders} freePlan={free && expiring} canSeePlans={!!account?.purchases} paid={!!account && account.planRank > 0} busy={busy !== null}
              tagColor={tagColor} onCopy={(ps) => void copyLinks(ps)} onEdit={(x) => void edit(x)} onPage={openPage}
              onFolder={(id) => go({ type: 'folder', id })} onPlans={p.onPlans} readOnly={readOnly}
              renameField={renameField('pane')} onRename={p.rename ? (x) => startRename(x, 'pane') : undefined}
              onDelete={p.remove ? deletePictures : undefined}
              {...(p.filing ? {
                onMove: (b) => filing.picker('move', selectedIds, b), onTag: (b) => filing.picker('tags', selectedIds, b),
                onUntag: (x, name) => filing.tagPictures([x.id], name, false),
                onRenameFolder: (id) => filing.startNaming({ type: 'folder', id }, 'row'), onDeleteFolder: (id) => filing.askDelete({ type: 'folder', id }),
              } satisfies Partial<PreviewPaneProps> : {})} />)}
        </div>
        <footer className="lw-status">
          <span>{loading ? t('Loading…') : failed ? '' : <>
            {t('Pictures: {n}', { n: numText(shownTotal) })}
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
        {filing.layers}
        {drag && <div className="lw-ghost" aria-hidden="true" style={{ left: drag.x + 12, top: drag.y + 10 }}>{drag.label}</div>}
      </div>
    </div>
  );
}

/** Under the loaded pictures: the next page is on its way, or could not be loaded (with Try again). */
function MoreRow({ loading, error, onRetry }: { loading: boolean; error: string | null; onRetry(): void }) {
  return (
    <div className="lw-more" role="status">
      {error ? <>
        <ErrorIcon size={14} /><span>{t('More pictures could not be loaded.')} {error}</span>
        <button type="button" className="sc-btn quiet small" onClick={onRetry}><RetryIcon /><span>{t('Try again')}</span></button>
      </> : <><span className={loading ? 'lw-spin' : 'lw-spin idle'} aria-hidden="true" /><span>{t('Loading more pictures…')}</span></>}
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

