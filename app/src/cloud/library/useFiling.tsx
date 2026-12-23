// What the Cloud library does with folders and tags (issue #287 §3.5, mission 4b): move pictures and folders, tag, make,
// rename and delete, with the menus and dialogs that lead there. A change shows at once and goes to the service one
// after the other (a picture's tags are sent whole, so each change starts from the result of the one before); what the
// service refuses comes back, with a notice that says what was not done.
import { useCallback, useRef, useState, type CSSProperties, type Dispatch, type ReactNode, type SetStateAction } from 'react';
import { t } from '../../i18n';
import { cloudErrorFix, tagKey, type BatchResult, type CloudFix, type CloudFolder, type CloudLimits, type CloudTag, type FactsChange, type Publication } from '../../lib/cloud';
import {
  canMoveFolder, folderItemId, folderOutline, folderTree, itemFolder, refusal, retag, sendPatches, tagColors, tagPatch, tagState, withoutFolder,
  type Drop, type Patch,
} from './filing';
import { childFolders, sameScope, titleOf, type Scope } from './model';
import { numText } from './Items';
import { PopMenu, type MenuEntry, type MenuPoint } from './PopMenu';
import { DeleteFolderDialog, DeleteTagDialog, NewTagDialog } from './FilingDialogs';
import { RenameField } from './RenameField';
import type { Filed } from './Sidebar';
import { CopyIcon, FolderIcon, FolderPlusIcon, ImageIcon, LinkIcon, MoveIcon, OpenIcon, PencilIcon, PlusIcon, TagIcon, TrashIcon } from './icons';

/** The service's calls for folders and tags. */
export interface FilingService {
  /** One change of folder or tags for many pictures (`cloudBatch`). */
  change(ids: string[], change: FactsChange): Promise<BatchResult[]>;
  createFolder(name: string, parentId: string | null): Promise<CloudFolder>;
  renameFolder(id: string, name: string): Promise<CloudFolder>;
  moveFolder(id: string, parentId: string | null): Promise<CloudFolder>;
  deleteFolder(id: string, withPictures: boolean): Promise<void>;
  updateTag(name: string, change: { name?: string; color?: string }): Promise<CloudTag>;
  deleteTag(name: string): Promise<void>;
  limits: Pick<CloudLimits, 'batchMax' | 'tagsPerPicture' | 'tagNameLength' | 'folderNameLength'>;
}

export interface Notice { title: string; detail: string | null; fix: CloudFix | null; retry?(): void }

export interface FilingOptions {
  service?: FilingService;
  folders: readonly CloudFolder[];
  setFolders: Dispatch<SetStateAction<CloudFolder[]>>;
  tags: readonly CloudTag[];
  setTags: Dispatch<SetStateAction<CloudTag[]>>;
  /** Pictures directly in a folder. */
  folderCount(id: string): number;
  scope: Scope;
  go(s: Scope): void;
  expand(id: string): void;
  /** A picture as it is now, and every picture known here. */
  find(id: string): Publication | undefined;
  known(): Publication[];
  /** Changes the pictures shown here and in the copy kept on this device. */
  patch(m: ReadonlyMap<string, Patch>): void;
  /** Folders and tags are read again (counts, colours). */
  reload(): void;
  /** Everything is read again. */
  refresh(): void;
  /** Changes when the list shown was read anew. */
  listToken(): number;
  readOnly: boolean;
  /** Says "Needs a connection" offline. */
  canChange(): boolean;
  say(text: string): void;
  lang: string;
  rtl: boolean;
  onFix?(f: CloudFix): void;
  /** The delete that waits for its Undo. */
  queueFolderDelete(id: string): void;
  /** Pictures deleted with their folder. */
  onDeleted(ids: string[]): void;
  focusList(): void;
  /** What the menus do beside folders and tags. */
  actions: {
    open(item: string): void;
    openPage(p: Publication): void;
    copyLinks(ps: Publication[]): void;
    copyImageLink(p: Publication): void;
    rename?(p: Publication): void;
    remove?(ps: Publication[]): void;
  };
}

type Pop = { at: MenuPoint; from: HTMLElement | null; back?: Pop } & (
  | { kind: 'items' | 'move' | 'tags'; items: string[] } | { kind: 'folder'; id: string } | { kind: 'tag' | 'color'; name: string });
type Dialog = { kind: 'folder'; id: string } | { kind: 'tag'; name: string } | { kind: 'newtag'; ids: string[] };
type Naming = { what: Filed; where: 'side' | 'row'; busy: boolean; error: { message: string | null; fix: CloudFix | null } | null };

export function useFiling(options: FilingOptions) {
  const o = useRef(options); o.current = options;
  const [notice, setNotice] = useState<Notice | null>(null);
  const [pop, setPop] = useState<Pop | null>(null);
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const [naming, setNaming] = useState<Naming | null>(null);
  const chain = useRef<Promise<void>>(Promise.resolve());
  const enqueue = useCallback((job: (s: FilingService) => Promise<void>) => {
    const s = o.current.service;
    if (s) chain.current = chain.current.then(() => job(s)).catch(() => {});
  }, []);
  const failed = (title: string, e: unknown, retry?: () => void) => setNotice({ title, detail: refusal(e), fix: cloudErrorFix(e), retry });

  // ---------- pictures ----------
  /** One change on pictures: shown at once, sent in batches, undone for those the service refuses. */
  const change = useCallback((ids: readonly string[], make: (p: Publication) => Patch | null | 'full', text: { done(n: number): string; none: string }) => {
    if (!ids.length || !o.current.canChange()) return;
    enqueue(async (s) => {
      const patches = new Map<string, Patch>(), before = new Map<string, Patch>();
      const full: string[] = [];
      for (const id of ids) {
        const p = o.current.find(id);
        const x = p && make(p);
        if (x === 'full') full.push(id);
        else if (p && x) { patches.set(id, x); before.set(id, 'tags' in x ? { tags: p.tags ?? [] } : { folderId: p.folderId ?? null }); }
      }
      const limit = full.length ? t('A picture can have {n} tags at most.', { n: numText(s.limits.tagsPerPicture) }) : null;
      if (!patches.size) { if (limit) setNotice({ title: text.none, detail: limit, fix: null }); return; }
      const token = o.current.listToken();
      o.current.patch(patches);
      const out = await sendPatches((x, c) => s.change(x, c), patches, s.limits.batchMax);
      if (out.failed.length) o.current.patch(new Map(out.failed.map((id) => [id, before.get(id)!])));
      const missed = out.failed.length + full.length;
      if (!missed) { setNotice(null); o.current.say(text.done(out.done.length)); }
      else {
        const why = out.message ?? limit;
        setNotice({
          title: out.done.length ? text.done(out.done.length) : text.none,
          detail: why ? `${t('Not done: {n}.', { n: numText(missed) })} ${why}` : t('Not done: {n}. The service did not answer.', { n: numText(missed) }),
          fix: out.fix, retry: out.failed.length ? () => change(out.failed, make, text) : undefined,
        });
      }
      // Another list was read while the service worked: it may hold the pictures as they were.
      if (o.current.listToken() !== token) o.current.refresh(); else o.current.reload();
    });
  }, [enqueue]);
  const movePictures = useCallback((ids: readonly string[], to: string | null) => {
    const name = to === null ? t('No folder') : o.current.folders.find((f) => f.id === to)?.name ?? t('Folder');
    change(ids, (p) => ((p.folderId ?? null) === to ? null : { folderId: to }), {
      done: (n) => t('Moved to {folder}: {n}', { folder: name, n: numText(n) }), none: t('Nothing could be moved to {folder}.', { folder: name }),
    });
  }, [change]);
  const tagPictures = useCallback((ids: readonly string[], name: string, add: boolean) => {
    change(ids, (p) => tagPatch(p, name, add, o.current.service?.limits.tagsPerPicture ?? 0), {
      done: () => (add ? t('Tag {name} added', { name }) : t('Tag {name} removed', { name })), none: add ? t('The tag could not be added.') : t('The tag could not be removed.'),
    });
  }, [change]);

  // ---------- folders ----------
  const moveFolder = useCallback((id: string, to: string | null) => {
    if (!o.current.canChange()) return;
    enqueue(async (s) => {
      if (!canMoveFolder(o.current.folders, id, to)) return;
      try {
        await s.moveFolder(id, to);
        o.current.setFolders((fs) => fs.map((f) => (f.id === id ? { ...f, parentId: to } : f)));
        if (to) o.current.expand(to);
        setNotice(null);
        o.current.say(t('Folder moved'));
      } catch (e) { failed(t('The folder could not be moved.'), e, () => moveFolder(id, to)); }
      o.current.reload();
    });
  }, [enqueue]);
  const newFolder = useCallback((parent: string | null) => {
    if (!o.current.canChange()) return;
    enqueue(async (s) => {
      try {
        const f = await s.createFolder(t('New folder'), parent);
        o.current.setFolders((fs) => [...fs.filter((x) => x.id !== f.id), f]);
        if (parent) o.current.expand(parent);
        setNotice(null);
        setNaming({ what: { type: 'folder', id: f.id }, where: 'side', busy: false, error: null });
      } catch (e) { failed(t('The folder could not be made.'), e); }
    });
  }, [enqueue]);
  /** Deletes a folder on the service. What it held is in its parent, or gone too. */
  const deleteFolder = useCallback((id: string, withPictures: boolean) => {
    enqueue(async (s) => {
      const gone = folderTree(o.current.folders, id);
      const parent = o.current.folders.find((f) => f.id === id)?.parentId ?? null;
      try { await s.deleteFolder(id, withPictures); } catch (e) {
        failed(t('The folder could not be deleted.'), e, () => deleteFolder(id, withPictures));
        o.current.reload();
        return;
      }
      setNotice(null);
      if (withPictures) {
        o.current.setFolders((fs) => fs.filter((f) => !gone.has(f.id)));
        o.current.onDeleted(o.current.known().filter((p) => p.folderId && gone.has(p.folderId)).map((p) => p.id));
        o.current.say(t('Folder and pictures deleted'));
      } else {
        o.current.setFolders((fs) => withoutFolder(fs, id));
        o.current.patch(new Map(o.current.known().filter((p) => p.folderId === id).map((p) => [p.id, { folderId: parent }])));
      }
      const at = o.current.scope;
      if (at.type === 'folder' && (withPictures ? gone.has(at.id) : at.id === id)) o.current.go(parent ? { type: 'folder', id: parent } : { type: 'all' });
      o.current.refresh();
    });
  }, [enqueue]);
  const askDelete = (what: Filed) => {
    if (o.current.canChange()) setDialog(what.type === 'folder' ? { kind: 'folder', id: what.id } : { kind: 'tag', name: what.name });
  };

  // ---------- tags ----------
  const patchTag = (from: string, to: string | null) => {
    o.current.patch(new Map(o.current.known().filter((p) => (p.tags ?? []).some((x) => tagKey(x) === tagKey(from))).map((p) => [p.id, { tags: retag(p.tags ?? [], from, to) }])));
  };
  const deleteTag = useCallback((name: string) => {
    enqueue(async (s) => {
      try { await s.deleteTag(name); } catch (e) { failed(t('The tag could not be deleted.'), e, () => deleteTag(name)); return; }
      patchTag(name, null);
      o.current.setTags((ts) => ts.filter((x) => tagKey(x.name) !== tagKey(name)));
      if (sameScope(o.current.scope, { type: 'tag', name })) o.current.go({ type: 'all' });
      setNotice(null);
      o.current.say(t('Tag {name} deleted', { name }));
      o.current.reload();
    });
  }, [enqueue]);
  const colorTag = useCallback((name: string, color: string) => {
    if (!o.current.canChange()) return;
    enqueue(async (s) => {
      const was = o.current.tags.find((x) => tagKey(x.name) === tagKey(name))?.color ?? null;
      const paint = (c: string | null) => o.current.setTags((ts) => ts.map((x) => (tagKey(x.name) === tagKey(name) ? { ...x, color: c } : x)));
      paint(color);
      try { await s.updateTag(name, { color }); setNotice(null); } catch (e) { paint(was); failed(t('The tag could not be changed.'), e, () => colorTag(name, color)); }
    });
  }, [enqueue]);

  // ---------- naming a folder or a tag, in place ----------
  const startNaming = (what: Filed, where: 'side' | 'row') => {
    if (o.current.service && o.current.canChange()) setNaming({ what, where, busy: false, error: null });
  };
  /** The focus goes back to what was renamed (drawn again without its field). */
  const focusNamed = (what: Filed, where: 'side' | 'row') => window.setTimeout(() => {
    if (where === 'row') { o.current.focusList(); return; }
    const all = [...document.querySelectorAll<HTMLElement>(what.type === 'folder' ? '.lw-tree [data-fid]' : '.lw-tags [data-tag]')];
    all.find((x) => (what.type === 'folder' ? x.dataset.fid === what.id : x.dataset.tag === tagKey(what.name)))?.focus({ preventScroll: true });
  }, 0);
  const cancelNaming = () => { if (naming) { setNaming(null); focusNamed(naming.what, naming.where); } };
  const nameOf = (what: Filed) => (what.type === 'tag' ? what.name : o.current.folders.find((f) => f.id === what.id)?.name ?? '');
  const commitNaming = (typed: string) => {
    const n = naming;
    if (!n || n.busy) return;
    const name = typed.replace(/\s+/g, ' ').trim();
    if (!name || name === nameOf(n.what)) { cancelNaming(); return; }
    setNaming({ ...n, busy: true, error: null });
    enqueue(async (s) => {
      let to: Filed = n.what;
      try {
        if (n.what.type === 'folder') {
          const id = n.what.id;
          const f = await s.renameFolder(id, name);
          o.current.setFolders((fs) => fs.map((x) => (x.id === id ? { ...x, name: f.name || name } : x)));
        } else {
          const from = n.what.name;
          const tag = await s.updateTag(from, { name });
          to = { type: 'tag', name: tag.name };
          patchTag(from, tag.name);
          // Renamed onto a tag that exists: the two are one.
          o.current.setTags((ts) => [...ts.filter((x) => tagKey(x.name) !== tagKey(from) && tagKey(x.name) !== tagKey(tag.name)), tag]);
          if (sameScope(o.current.scope, { type: 'tag', name: from })) o.current.go(to);
        }
      } catch (e) {
        setNaming({ ...n, busy: false, error: { message: refusal(e), fix: cloudErrorFix(e) } });
        return;
      }
      setNaming(null);
      focusNamed(to, n.where);
      o.current.reload();
    });
  };
  const field = (where: 'side' | 'row', className?: string, style?: CSSProperties): ReactNode => {
    if (!naming || naming.where !== where) return undefined;
    const folder = naming.what.type === 'folder';
    const max = options.service?.limits;
    return <RenameField key={folder ? (naming.what as { id: string }).id : (naming.what as { name: string }).name} initial={nameOf(naming.what)} busy={naming.busy} error={naming.error}
      label={folder ? t('Folder name') : t('Tag name')} maxLength={folder ? max?.folderNameLength : max?.tagNameLength}
      failed={folder ? t('The folder could not be renamed.') : t('The tag could not be changed.')} className={className} style={style}
      onCommit={commitNaming} onCancel={cancelNaming} onFix={options.onFix} />;
  };

  // ---------- menus ----------
  const openPop = (p: Pop) => setPop(p);
  const focused = () => (document.activeElement instanceof HTMLElement ? document.activeElement : null);
  /** The context menu of pictures and folders of the list (one folder alone: the folder's menu). */
  const itemMenu = (items: string[], at: MenuPoint) => {
    if (!items.length) return;
    const f = items.length === 1 ? itemFolder(items[0]) : null;
    openPop(f ? { kind: 'folder', id: f, at, from: focused() } : { kind: 'items', items, at, from: focused() });
  };
  const filedMenu = (what: Filed, at: MenuPoint) => openPop({ ...(what.type === 'folder' ? { kind: 'folder', id: what.id } : { kind: 'tag', name: what.name }), at, from: focused() } as Pop);
  /** A picker under a button. */
  const picker = (kind: 'move' | 'tags', items: string[], button: HTMLElement) => {
    const r = button.getBoundingClientRect();
    openPop({ kind, items, at: { x: options.rtl ? r.right : r.left, y: r.bottom + 4 }, from: button });
  };
  const closePop = (refocus: boolean) => {
    if (refocus && pop?.from?.isConnected) pop.from.focus({ preventScroll: true });
    setPop(null);
  };
  const pictures = (items: readonly string[]) => items.flatMap((id) => { const p = itemFolder(id) === null ? options.find(id) : undefined; return p ? [p] : []; });
  const moveItems = (items: readonly string[], to: string | null) => {
    for (const x of items) { const f = itemFolder(x); if (f) moveFolder(f, to); }
    movePictures(pictures(items).map((p) => p.id), to);
  };

  const menu = (): { label: string; entries: MenuEntry[] } | null => {
    if (!pop) return null;
    const off = options.readOnly ? { disabled: true, why: t('Needs a connection') } : {};
    const svc = !!options.service;
    const sub = (p: Partial<Pop>) => () => setPop({ at: pop.at, from: pop.from, back: pop, ...p } as Pop);
    switch (pop.kind) {
      case 'items': {
        const ps = pictures(pop.items);
        const one = pop.items.length === 1 ? ps[0] : undefined;
        const out: MenuEntry[] = [];
        if (one) {
          if (one.editable) out.push({ label: t('Open to edit'), icon: <PencilIcon />, run: () => options.actions.open(one.id) });
          out.push({ label: t('Open the page'), icon: <OpenIcon size={16} />, run: () => options.actions.openPage(one) }, '-',
            { label: t('Copy link'), icon: <LinkIcon />, run: () => options.actions.copyLinks([one]) },
            { label: t('Copy image link'), icon: <ImageIcon />, run: () => options.actions.copyImageLink(one) });
          if (options.actions.rename) out.push('-', { label: t('Rename'), icon: <PencilIcon />, kbd: 'F2', ...off, run: () => options.actions.rename!(one) });
        } else {
          out.push({ head: t('Selected: {n}', { n: numText(pop.items.length) }) });
          if (ps.length) out.push({ label: t('Copy links'), icon: <CopyIcon size={16} />, run: () => options.actions.copyLinks(ps) }, '-');
        }
        if (svc) {
          out.push({ label: t('Move to…'), icon: <MoveIcon size={16} />, more: true, ...off, run: sub({ kind: 'move', items: pop.items }) });
          if (ps.length) out.push({ label: t('Tag…'), icon: <TagIcon size={16} />, more: true, ...off, run: sub({ kind: 'tags', items: pop.items }) });
        }
        if (ps.length && options.actions.remove) out.push('-', { label: one ? t('Delete') : t('Delete the selected pictures'), icon: <TrashIcon />, danger: true, ...off, run: () => options.actions.remove!(ps) });
        return { label: one ? titleOf(one) : t('Selection'), entries: out };
      }
      case 'folder': {
        const f = options.folders.find((x) => x.id === pop.id);
        if (!f) return null;
        const what: Filed = { type: 'folder', id: f.id };
        const side = !!pop.from?.closest('.lw-side');
        return {
          label: f.name, entries: [
            { label: t('Open'), icon: <FolderIcon />, run: () => options.go({ type: 'folder', id: f.id }) },
            ...(svc ? [
              { label: t('New folder inside'), icon: <FolderPlusIcon />, ...off, run: () => newFolder(f.id) }, '-',
              { label: t('Rename'), icon: <PencilIcon />, kbd: 'F2', ...off, run: () => startNaming(what, side ? 'side' : 'row') },
              { label: t('Move to…'), icon: <MoveIcon size={16} />, more: true, ...off, run: sub({ kind: 'move', items: [folderItemId(f.id)] }) }, '-',
              { label: t('Delete folder…'), icon: <TrashIcon />, danger: true, ...off, run: () => askDelete(what) },
            ] as MenuEntry[] : []),
          ],
        };
      }
      case 'tag': {
        const what: Filed = { type: 'tag', name: pop.name };
        return {
          label: pop.name, entries: [
            { label: t('Rename'), icon: <PencilIcon />, kbd: 'F2', ...off, run: () => startNaming(what, 'side') },
            { label: t('Colour'), dot: options.tags.find((x) => tagKey(x.name) === tagKey(pop.name))?.color ?? null, more: true, ...off, run: sub({ kind: 'color', name: pop.name }) }, '-',
            { label: t('Delete tag…'), icon: <TrashIcon />, danger: true, ...off, run: () => askDelete(what) },
          ],
        };
      }
      case 'color': {
        const cur = options.tags.find((x) => tagKey(x.name) === tagKey(pop.name))?.color?.toLowerCase() ?? null;
        return { label: t('Colour'), entries: tagColors().map((c) => ({ label: c.label, dot: c.color, radio: true, check: c.color === cur, run: () => colorTag(pop.name, c.color) })) };
      }
      case 'move': {
        const ps = pictures(pop.items);
        const fs = pop.items.flatMap((x) => itemFolder(x) ?? []);
        const places = new Set<string | null>([...ps.map((p) => p.folderId ?? null), ...fs.map((id) => options.folders.find((f) => f.id === id)?.parentId ?? null)]);
        const at = (id: string | null) => places.size === 1 && places.has(id);
        const barred = (id: string) => fs.length > 0 && !ps.length && fs.every((f) => folderTree(options.folders, f).has(id));
        return {
          label: t('Move to…'), entries: [
            { label: t('No folder'), icon: <ImageIcon />, radio: true, check: at(null), run: () => moveItems(pop.items, null) },
            ...folderOutline(options.folders, options.lang).map(({ folder, level }): MenuEntry => ({
              label: folder.name, icon: <FolderIcon />, indent: level, radio: true, check: at(folder.id), disabled: barred(folder.id), run: () => moveItems(pop.items, folder.id),
            })),
          ],
        };
      }
      case 'tags': {
        const ps = pictures(pop.items);
        const ids = ps.map((p) => p.id);
        return {
          label: t('Tags'), entries: [
            ...options.tags.map((x): MenuEntry => { const on = tagState(ps, x.name); return { label: x.name, dot: x.color, check: on, keep: true, run: () => tagPictures(ids, x.name, on !== true) }; }),
            ...(options.tags.length ? ['-' as const] : []),
            { label: t('New tag…'), icon: <PlusIcon size={16} />, run: () => setDialog({ kind: 'newtag', ids }) },
          ],
        };
      }
    }
  };
  const shown = menu();
  const layers = <>
    {pop && shown && <PopMenu key={pop.kind} label={shown.label} entries={shown.entries} at={pop.at} rtl={options.rtl} onBack={pop.back ? () => setPop(pop.back!) : undefined} onClose={closePop} />}
    {dialog?.kind === 'folder' && (() => {
      const f = options.folders.find((x) => x.id === dialog.id);
      if (!f) return null;
      const inside = [...folderTree(options.folders, f.id)];
      return <DeleteFolderDialog folder={f} parentName={options.folders.find((x) => x.id === f.parentId)?.name ?? t('No folder')}
        pictures={options.folderCount(f.id)} folders={childFolders(options.folders, f.id).length} allPictures={inside.reduce((n, id) => n + options.folderCount(id), 0)}
        onClose={() => setDialog(null)} onDelete={(all) => { setDialog(null); if (all) deleteFolder(f.id, true); else options.queueFolderDelete(f.id); }} />;
    })()}
    {dialog?.kind === 'tag' && <DeleteTagDialog name={dialog.name} onClose={() => setDialog(null)} onDelete={() => { setDialog(null); deleteTag(dialog.name); }} />}
    {dialog?.kind === 'newtag' && <NewTagDialog maxLength={options.service?.limits.tagNameLength ?? 40} onClose={() => setDialog(null)}
      onAdd={(name) => { setDialog(null); tagPictures(dialog.ids, name, true); }} />}
  </>;

  return {
    notice, clearNotice: () => setNotice(null), layers,
    /** A menu or a dialog of its own is open. */
    menuOpen: !!pop, closeMenu: () => closePop(true), dialogOpen: !!dialog,
    naming: naming && { what: naming.what, where: naming.where }, field, cancelNaming, startNaming,
    itemMenu, filedMenu, picker, newFolder, askDelete, deleteFolder, moveItems, tagPictures,
    drop: (items: string[], d: Drop) => {
      if (d.type === 'tag') tagPictures(pictures(items).map((p) => p.id), d.name, true);
      else moveItems(items, d.id);
    },
  };
}
