// Classifying file-system events for the open document and its folder (docs/p0-completion.md "External changes"). Pure.
import type { FsChange } from '../lib/types';

export type FsAction = 'source-modified' | 'source-removed' | 'folder' | null;

const norm = (p: string) => p.replace(/\\/g, '/').replace(/\/+$/, '');
const parentOf = (p: string) => { const n = norm(p); return n.slice(0, Math.max(0, n.lastIndexOf('/'))); };

/**
 * `source` = the current document's file, `folder` = the listing folder (either may be null). The host reports a changed folder
 * by the folder's own path; a child path inside the folder is treated the same way (re-list), except the source itself.
 */
export function classifyFsChange(c: FsChange, source: string | null, folder: string | null): FsAction {
  if (source && norm(c.path) === norm(source)) return c.kind === 'removed' ? 'source-removed' : 'source-modified';
  if (folder && (norm(c.path) === norm(folder) || parentOf(c.path) === norm(folder))) return 'folder';
  return null;
}

/** Index of `path` in a re-listed folder, or null when it is gone. */
export function indexByPath(entries: readonly { path: string }[], path: string | null): number | null {
  if (!path) return null;
  const i = entries.findIndex((e) => norm(e.path) === norm(path));
  return i < 0 ? null : i;
}
