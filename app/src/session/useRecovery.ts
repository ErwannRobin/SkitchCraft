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
}

export function useRecoveryAutosave(o: Options): RecoveryAutosave {
  const { backend } = o;
  const build = useRef(o.build); build.current = o.build;
  const id = useRef<string | null>(null);
  const beginning = useRef<Promise<string | null> | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  const ensureId = useCallback((): Promise<string | null> => {
    if (id.current) return Promise.resolve(id.current);
    beginning.current ??= backend.recoveryBegin().then((s) => { id.current = s; return s; }, () => null).finally(() => { beginning.current = null; });
    return beginning.current;
  }, [backend]);

  const save = useCallback(async () => {
    clearTimeout(timer.current); timer.current = undefined;
    const items = build.current();
    if (!id.current && !items.length) return;
    const sid = await ensureId();
    if (!sid) return;
    await backend.recoverySave(sid, items).catch(() => {});
    if (!items.length && id.current === sid) id.current = null; // an empty snapshot deletes the session; the next change begins a new one
  }, [backend, ensureId]);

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

  const discardOwn = useCallback(async () => {
    clearTimeout(timer.current); timer.current = undefined;
    const sid = id.current ?? (beginning.current ? await beginning.current : null);
    id.current = null;
    if (sid) await backend.recoveryDiscard(sid).catch(() => {});
  }, [backend]);

  return { discardOwn };
}

/** Whether this window may offer to restore: only the first window of the app run (the host's `main`; a mock tab without an opener). */
async function mayOfferRestore(): Promise<boolean> {
  if (!isTauri()) return !window.opener;
  try { const { getCurrentWebviewWindow } = await import('@tauri-apps/api/webviewWindow'); return getCurrentWebviewWindow().label === 'main'; } catch { return false; }
}

/** Orphaned sessions found at startup, suggested (never forced) next to the recent files. `check()` is called by the window that received no initial paths. */
export function useRecoveryList(backend: Backend) {
  const [sessions, setSessions] = useState<RecoverySession[] | null>(null);
  const checked = useRef(false);
  const check = useCallback(() => {
    if (checked.current) return;
    checked.current = true;
    void mayOfferRestore().then((ok) => ok ? backend.recoveryList() : [])
      .then((l) => { if (l.length) setSessions(l); }).catch(() => {});
  }, [backend]);
  /** Forgets the given sessions (restored or discarded); the others stay suggested. */
  const remove = useCallback((ids: string[]) => setSessions((l) => {
    const rest = l?.filter((x) => !ids.includes(x.id)) ?? [];
    return rest.length ? rest : null;
  }), []);
  return { sessions, check, remove };
}
