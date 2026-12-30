// Autosave of recovery snapshots and the startup list of orphaned sessions (docs/p0-completion.md "Recovery").
import { useCallback, useEffect, useRef, useState } from 'react';
import type { Backend } from '../lib/backend';
import { isTauri } from '../lib/backend';
import type { RecoveryItem, RecoverySession } from '../lib/types';

export const AUTOSAVE_MS = 1500;

interface Options {
  backend: Backend;
  /** Number of dirty items; the session begins on the first change that makes it non-zero. */
  dirtyCount: number;
  /** Changes whenever the history, the store or the baselines change. */
  changeKey: unknown;
  /** Items to snapshot, read when the timer fires. */
  build(): RecoveryItem[];
}

export interface RecoveryAutosave {
  /** Stops autosaving and deletes this window's session (after the user chose to discard changes, or after quit). */
  discardOwn(): Promise<void>;
  /**
   * Writes the unsaved items now and lets go of the session: it stays on disk, listed next to the recent files, until it is
   * restored or discarded. Resolves to what to list; null when nothing is unsaved.
   */
  release(): Promise<RecoverySession | null>;
  /** Takes a released session back (its image is open again): the next autosave writes to it. */
  adopt(sessionId: string): void;
}

export function useRecoveryAutosave(o: Options): RecoveryAutosave {
  const { backend } = o;
  const build = useRef(o.build); build.current = o.build;
  const id = useRef<string | null>(null);
  const beginning = useRef<Promise<string | null> | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  /** Saves, releases and discards run one after the other: a slow save must not bring back a session that was let go. */
  const queue = useRef<Promise<unknown>>(Promise.resolve());
  const serial = useCallback(<T,>(run: () => Promise<T>): Promise<T> => {
    const r = queue.current.then(run);
    queue.current = r.catch(() => {});
    return r;
  }, []);

  const ensureId = useCallback((): Promise<string | null> => {
    if (id.current) return Promise.resolve(id.current);
    beginning.current ??= backend.recoveryBegin().then((s) => { id.current = s; return s; }, () => null).finally(() => { beginning.current = null; });
    return beginning.current;
  }, [backend]);

  const write = useCallback(async () => {
    clearTimeout(timer.current); timer.current = undefined;
    const items = build.current();
    if (!id.current && !items.length) return;
    const sid = await ensureId();
    if (!sid) return;
    await backend.recoverySave(sid, items).catch(() => {});
    if (!items.length && id.current === sid) id.current = null; // an empty snapshot deletes the session; the next change begins a new one
  }, [backend, ensureId]);
  const save = useCallback(() => serial(write), [serial, write]);

  useEffect(() => {
    if (o.dirtyCount === 0 && !id.current) return;
    if (o.dirtyCount > 0) void ensureId();
    clearTimeout(timer.current);
    timer.current = setTimeout(() => { void save(); }, AUTOSAVE_MS);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [o.changeKey, o.dirtyCount]);

  useEffect(() => {
    const onBlur = () => { if (id.current || beginning.current) void save(); };
    window.addEventListener('blur', onBlur);
    return () => { window.removeEventListener('blur', onBlur); clearTimeout(timer.current); };
  }, [save]);

  const discardOwn = useCallback(() => serial(async () => {
    clearTimeout(timer.current); timer.current = undefined;
    const sid = id.current ?? (beginning.current ? await beginning.current : null);
    id.current = null;
    if (sid) await backend.recoveryDiscard(sid).catch(() => {});
  }), [backend, serial]);

  const release = useCallback(() => serial(async () => {
    await write(); // with nothing unsaved this deletes the session
    const sid = id.current;
    id.current = null;
    return sid ? await backend.recoveryRelease(sid).catch(() => null) : null;
  }), [backend, serial, write]);

  const adopt = useCallback((sid: string) => {
    const old = id.current;
    id.current = sid;
    if (old && old !== sid) void serial(() => backend.recoveryDiscard(old).catch(() => {}));
  }, [backend, serial]);

  return { discardOwn, release, adopt };
}

/** Whether this window may offer to restore: only the first window of the app run (the host's `main`; a mock tab without an opener). */
async function mayOfferRestore(): Promise<boolean> {
  if (!isTauri()) return !window.opener;
  try { const { getCurrentWebviewWindow } = await import('@tauri-apps/api/webviewWindow'); return getCurrentWebviewWindow().label === 'main'; } catch { return false; }
}

/** Unsaved work suggested (never forced) next to the recent files: orphaned sessions found at startup, and images closed without saving. `check()` is called by the window that received no initial paths. */
export function useRecoveryList(backend: Backend) {
  const [sessions, setSessions] = useState<RecoverySession[] | null>(null);
  const checked = useRef(false);
  const check = useCallback(() => {
    if (checked.current) return;
    checked.current = true;
    void mayOfferRestore().then((ok) => ok ? backend.recoveryList() : [])
      .then((l) => { if (l.length) setSessions((cur) => (cur ? [...cur, ...l.filter((s) => !cur.some((x) => x.id === s.id))] : l)); }).catch(() => {});
  }, [backend]);
  /** Lists a session this window let go of, first. */
  const add = useCallback((s: RecoverySession) => setSessions((l) => [s, ...(l ?? []).filter((x) => x.id !== s.id)]), []);
  /** Forgets the given sessions (restored or discarded); the others stay suggested. */
  const remove = useCallback((ids: string[]) => setSessions((l) => {
    const rest = l?.filter((x) => !ids.includes(x.id)) ?? [];
    return rest.length ? rest : null;
  }), []);
  return { sessions, check, add, remove };
}
