// Recovery snapshots: building the items to save and the histories to restore (docs/p0-completion.md "Recovery"). Pure.
import { EMPTY_HISTORY, type History } from '../annotate/history';
import type { ImageSummary, RecoveredItem, RecoveryItem } from '../lib/types';
import { isDirty, type Baseline } from './dirty';
import { normalizeBackdrop } from '../backdrop/backdrop';

/** A document without a file of its own (capture, paste, or pixels recovered without their source). */
export interface OriginInfo { key: string; docId: number; fileName: string }

export interface RecoveryEntry {
  /** Navigation key: the summary path of the item's document. */
  navKey: string;
  history: History;
  origin: OriginInfo | null;
  /** Source file stat cached when the item was opened. */
  stat: { modifiedMs: number | null; size: number | null } | null;
}

const baseName = (p: string) => p.slice(Math.max(p.lastIndexOf('/'), p.lastIndexOf('\\')) + 1);

/** One RecoveryItem per dirty entry. An empty result tells the backend to delete the session. */
export function buildRecoveryItems(entries: RecoveryEntry[], baselines: ReadonlyMap<string, Baseline>): RecoveryItem[] {
  const items: RecoveryItem[] = [];
  for (const e of entries) {
    if (!isDirty(e.history, baselines.get(e.navKey))) continue;
    const o = e.origin;
    items.push({
      key: o ? o.key : e.navKey,
      sourcePath: o ? null : e.navKey,
      fileName: o ? o.fileName : baseName(e.navKey),
      annotations: e.history.list,
      crop: e.history.crop,
      backdrop: e.history.backdrop,
      // an edited image, or a document that only exists in memory, must keep its pixels
      imageDocId: e.history.image?.docId ?? (o ? o.docId : null),
      sourceModifiedMs: o ? null : e.stat?.modifiedMs ?? null,
      sourceSize: o ? null : e.stat?.size ?? null,
    });
  }
  return items;
}

/** The undo state a restored item starts with: its annotations, crop, backdrop and edited image; no undo steps. */
export function restoredHistory(item: Pick<RecoveredItem, 'annotations' | 'crop' | 'image' | 'backdrop'>): History {
  return { ...EMPTY_HISTORY, list: item.annotations, crop: item.crop, image: item.image, backdrop: normalizeBackdrop(item.backdrop) };
}

/** Prefix of an origin key (`capture`, `clipboard`); anything else (e.g. a file item whose source vanished) is `recovered`. */
export function originPrefix(key: string): string {
  const m = /^(capture|clipboard):/.exec(key);
  return m ? m[1] : 'recovered';
}

export type RestoreStep =
  | { kind: 'file'; sourcePath: string; history: History; sourceChanged: boolean; fileName: string }
  | { kind: 'origin'; image: ImageSummary; history: History; prefix: string; fileName: string }
  | { kind: 'skip'; fileName: string; reason: string };

/**
 * How to bring each recovered item back. File items reopen their source (annotations and edits on top). Items without a file,
 * or whose source file is gone but whose pixels were preserved, become origin documents showing the recovered image.
 */
export function planRestore(items: RecoveredItem[], sourceExists: (path: string) => boolean): RestoreStep[] {
  return items.map((i): RestoreStep => {
    const history = restoredHistory(i);
    if (i.sourcePath && sourceExists(i.sourcePath)) return { kind: 'file', sourcePath: i.sourcePath, history, sourceChanged: i.sourceChanged, fileName: i.fileName };
    if (i.image) return { kind: 'origin', image: i.image, history: { ...history, image: i.image }, prefix: originPrefix(i.key), fileName: i.fileName };
    return { kind: 'skip', fileName: i.fileName, reason: i.sourcePath ? 'The file is missing' : 'Nothing to restore' };
  });
}
