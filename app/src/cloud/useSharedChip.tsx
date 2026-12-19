// Runs the shared chip for App.tsx (issue #287 §3.3): reads the pairing of the open document, compares what was
// shared with the picture as it is now, reads the views lazily (cached), drops a pairing whose link is gone, and
// handles the menu's actions (copy, open, delete with Undo, share a new link).
import { useCallback, useEffect, useMemo, useRef, useState, type ReactElement } from 'react';
import { t } from '../i18n';
import { cloudErrorMessage, type Publication, type Published } from '../lib/cloud';
import type { SharedLink as Link } from './sharedChipModel';
import { checkLink, chipKind, linkOf, storedViews, viewsCache, type ViewsState } from './sharedChipModel';
import { copyText, UNDO_MS, type CopyKind } from './resultPopoverModel';
import { SharedChip, SharedChipAnnouncer } from './SharedChip';
import { useOnline } from './FirstShareSheet';
import { record } from '../ui/notifications';

export interface SharedChipBackend {
  sharedLinkGet?(docKey: string): Promise<Link | null>;
  sharedLinkSet?(link: Link): Promise<void>;
  sharedLinkViews?(publicationId: string, pageViews: number, rawHits: number): Promise<void>;
  sharedLinkForget?(publicationId: string): Promise<void>;
  cloudList?(): Promise<Publication[]>;
  cloudDelete?(id: string): Promise<void>;
  writeClipboardText(text: string): Promise<void>;
  openUrl(url: string): Promise<void>;
}

/** How long the chip says "Copied". */
const COPIED_MS = 2000;

export function useSharedChip(o: {
  backend: SharedChipBackend;
  /** The cloud is offered here (desktop build). */
  enabled: boolean;
  /** The open document's key (its path), or null. */
  docKey: string | null;
  /** The fingerprint of the picture as it is now (`fingerprintOf`), or null when unknown. */
  fingerprint: string | null;
  /** "Share a new link": the normal share flow. */
  shareLink(): void;
  /** "Show in the Cloud library". */
  openLibrary?(): void;
}) {
  const { backend, enabled, docKey } = o;
  const online = useOnline();
  const [link, setLink] = useState<Link | null>(null);
  const [open, setOpen] = useState(false);
  const [keyboard, setKeyboard] = useState(false);
  const [views, setViews] = useState<ViewsState>({ kind: 'unknown' });
  const [copied, setCopied] = useState(false);
  const [deleting, setDeleting] = useState<{ id: string; timer: ReturnType<typeof setTimeout> } | null>(null);
  const [message, setMessage] = useState('');
  const linkRef = useRef(link); linkRef.current = link;
  const cache = useMemo(() => viewsCache(() => backend.cloudList?.() ?? Promise.resolve([])), [backend]);

  /** Forget a publication's pairings (here and in the database). */
  const forget = useCallback((id: string) => {
    void backend.sharedLinkForget?.(id).catch(() => {});
    setLink((l) => (l && l.publicationId === id ? null : l));
    cache.clear();
  }, [backend, cache]);

  /** Ask the service about the link: its views, or that it is gone (then the pairing is dropped quietly). */
  const check = useCallback(async (l: Link, showLoading: boolean) => {
    if (!backend.cloudList) return;
    if (showLoading) setViews((v) => (v.kind === 'known' ? v : { kind: 'loading' }));
    const r = await checkLink((id) => cache.lookup(id), l);
    if (linkRef.current?.publicationId !== l.publicationId) return;
    if (r.kind === 'drop') { setOpen(false); forget(l.publicationId); return; }
    if (r.kind === 'keep') { setViews(storedViews(linkRef.current)); return; }
    setViews(r.views);
    setLink((x) => (x && x.publicationId === l.publicationId ? { ...x, pageViews: r.link.pageViews, rawHits: r.link.rawHits, viewsAt: r.link.viewsAt } : x));
    void backend.sharedLinkViews?.(l.publicationId, r.link.pageViews ?? 0, r.link.rawHits ?? 0).catch(() => {});
  }, [backend, cache, forget]);

  // The open document's pairing; its link is checked once in the background (the list is cached).
  useEffect(() => {
    setOpen(false); setLink(null); setViews({ kind: 'unknown' });
    if (!enabled || !docKey || !backend.sharedLinkGet) return;
    let live = true;
    backend.sharedLinkGet(docKey).then((l) => {
      if (!live || !l) return;
      setLink(l); setViews(storedViews(l));
      if (typeof navigator === 'undefined' || navigator.onLine !== false) void check(l, false);
    }, () => {});
    return () => { live = false; };
  }, [enabled, docKey, backend, check]);

  /** A share succeeded: the document is paired with its link (a new link replaces the pairing). */
  const paired = useCallback((key: string, pub: Published, fingerprint: string) => {
    if (!enabled || !backend.sharedLinkSet) return;
    const l = linkOf(key, pub, fingerprint);
    cache.clear();
    void backend.sharedLinkSet(l).catch(() => {});
    if (key === docKey) { setLink(l); setViews(storedViews(l)); }
  }, [enabled, backend, cache, docKey]);

  // Delete waits 5 s for Undo, then calls the service; on success the pairing is forgotten.
  const commit = useCallback(async (id: string) => {
    setDeleting(null);
    try {
      await backend.cloudDelete!(id);
      forget(id);
      record('share', t('Deleted: the link no longer works.'));
    } catch (e) {
      const m = cloudErrorMessage(e);
      setMessage(m);
      record('error', m);
    }
  }, [backend, forget]);
  const deletingRef = useRef(deleting); deletingRef.current = deleting;
  // leaving the document (or the window) does the delete at once
  useEffect(() => () => { const d = deletingRef.current; if (d) { clearTimeout(d.timer); void commit(d.id); } }, [docKey, commit]);

  useEffect(() => {
    if (!copied) return;
    const h = setTimeout(() => setCopied(false), COPIED_MS);
    return () => clearTimeout(h);
  }, [copied]);

  const toggle = useCallback(() => {
    const l = linkRef.current;
    if (!l) return;
    if (!open && online) void check(l, true);
    setOpen(!open);
  }, [open, online, check]);

  const onCopy = useCallback((kind: CopyKind) => {
    const l = linkRef.current; if (!l) return;
    setOpen(false);
    backend.writeClipboardText(copyText({ title: l.title, url: l.url, rawUrl: l.rawUrl }, kind)).then(
      () => { setCopied(true); setMessage(''); setTimeout(() => setMessage(kind === 'link' ? t('Link copied') : t('Copied')), 50); },
      () => setMessage(t('Link ready: the clipboard could not be used')),
    );
  }, [backend]);

  const lastKey = useRef<'keyboard' | 'pointer'>('pointer');
  useEffect(() => {
    const k = () => { lastKey.current = 'keyboard'; };
    const p = () => { lastKey.current = 'pointer'; };
    window.addEventListener('keydown', k, true); window.addEventListener('pointerdown', p, true);
    return () => { window.removeEventListener('keydown', k, true); window.removeEventListener('pointerdown', p, true); };
  }, []);

  const kind = link ? chipKind(link, o.fingerprint) : 'shared';
  const element: ReactElement | null = enabled && link ? (
    <SharedChip link={link} kind={kind} online={online} views={views} open={open} keyboard={keyboard} copied={copied} deleting={!!deleting}
        onToggle={() => { setKeyboard(lastKey.current === 'keyboard'); toggle(); }}
        onClose={() => setOpen(false)}
        onCopy={onCopy}
        onOpen={() => { setOpen(false); backend.openUrl(link.url).catch(() => {}); }}
        onLibrary={o.openLibrary ? () => { setOpen(false); o.openLibrary!(); } : undefined}
        onDelete={() => {
          setOpen(false);
          const id = link.publicationId;
          setDeleting({ id, timer: setTimeout(() => { void commit(id); }, UNDO_MS) });
          setMessage(t('Link deleted.'));
        }}
        onUndo={() => { const d = deletingRef.current; if (d) clearTimeout(d.timer); setDeleting(null); setMessage(''); }}
        onShareNew={() => { setOpen(false); o.shareLink(); }} />
  ) : null;
  return { element, announcer: <SharedChipAnnouncer message={message} />, paired, forget };
}
