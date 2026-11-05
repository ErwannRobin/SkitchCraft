// External changes to the open file and its folder (docs/p0-completion.md "External changes").
import { useEffect, useRef } from 'react';
import type { Backend } from '../lib/backend';
import { classifyFsChange } from './fsChange';

export const FOLDER_DEBOUNCE_MS = 500;

interface Options {
  backend: Backend;
  /** The current document's file (null for captures, pastes and when nothing is open). */
  sourcePath: string | null;
  /** The listing folder (null for virtual listings or no listing). */
  folder: string | null;
  onSourceModified(path: string): void;
  onSourceRemoved(path: string): void;
  onFolderChanged(): void;
  /** True for changes we caused ourselves (a save). */
  ignore(path: string): boolean;
}

export function useFileWatch(o: Options) {
  const { backend, sourcePath, folder } = o;
  const latest = useRef(o); latest.current = o;

  useEffect(() => {
    void backend.watchPaths([sourcePath, folder].filter((p): p is string => !!p)).catch(() => {});
  }, [backend, sourcePath, folder]);

  useEffect(() => {
    let off: (() => void) | undefined; let dead = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    backend.onFsChange((c) => {
      const cur = latest.current;
      const action = classifyFsChange(c, cur.sourcePath, cur.folder);
      if (!action || cur.ignore(c.path)) return;
      if (action === 'source-modified') cur.onSourceModified(c.path);
      else if (action === 'source-removed') cur.onSourceRemoved(c.path);
      else { clearTimeout(timer); timer = setTimeout(() => latest.current.onFolderChanged(), FOLDER_DEBOUNCE_MS); }
    }).then((u) => { if (dead) u(); else off = u; }).catch(() => {});
    return () => { dead = true; off?.(); clearTimeout(timer); };
  }, [backend]);
}
