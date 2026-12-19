// Rename and delete in the Cloud library (issue #287 §3.5, mission 4a.2). Rename sends the new title at once (the service
// gives the picture a new address and keeps the former one as a redirect). Delete waits UNDO_MS with "Undo" before it
// calls the service; leaving or closing the explorer does it at once. Several pictures go in batches. No React here.
import { cloudErrorFix, cloudErrorMessage, type BatchResult, type CloudFix, type Publication } from '../../lib/cloud';

export const UNDO_MS = 5000;
/** The longest title the service keeps (characters). */
export const TITLE_MAX = 120;

// ---------- Rename ----------

export type TitleCheck = { kind: 'same' } | { kind: 'empty' } | { kind: 'ok'; title: string };
/** What a typed title does: nothing (unchanged), refused (empty), or this title (trimmed, at most TITLE_MAX). */
export function checkTitle(typed: string, current: string): TitleCheck {
  const title = [...typed.replace(/\s+/g, ' ').trim()].slice(0, TITLE_MAX).join('');
  if (!title) return { kind: 'empty' };
  if (title === current.trim()) return { kind: 'same' };
  return { kind: 'ok', title };
}

export type RenameResult = { ok: true; picture: Publication } | { ok: false; message: string; fix: CloudFix | null };
/** Calls the service; a failure becomes the sentence to show and its next step, if any. */
export async function runRename(rename: (id: string, title: string) => Promise<Publication>, id: string, title: string): Promise<RenameResult> {
  try { return { ok: true, picture: await rename(id, title) }; } catch (e) { return { ok: false, message: cloudErrorMessage(e), fix: cloudErrorFix(e) }; }
}

// ---------- Delete ----------

export interface DeleteService {
  /** One picture (a link already gone counts as deleted). */
  remove(id: string): Promise<void>;
  /** Many pictures at once: each id's result. */
  batch?(ids: string[]): Promise<BatchResult[]>;
}
export interface DeleteOutcome { done: string[]; failed: string[]; message: string | null }

/** Deletes the pictures: one call for one, batches of `batchMax` for several (one at a time without the batch call). */
export async function runDelete(svc: DeleteService, ids: readonly string[], batchMax: number): Promise<DeleteOutcome> {
  const done: string[] = [], failed: string[] = [];
  let message: string | null = null;
  const one = async (id: string) => {
    try { await svc.remove(id); done.push(id); } catch (e) { failed.push(id); message ??= cloudErrorMessage(e); }
  };
  if (ids.length === 1 || !svc.batch) {
    for (const id of ids) await one(id);
    return { done, failed, message };
  }
  const size = Math.max(1, batchMax);
  for (let i = 0; i < ids.length; i += size) {
    const chunk = ids.slice(i, i + size);
    try {
      const results = await svc.batch(chunk);
      const by = new Map(results.map((r) => [r.id, r]));
      for (const id of chunk) {
        const r = by.get(id);
        // "not_found": already gone, as a single delete counts it.
        if (r && (r.ok || r.error === 'not_found')) done.push(id); else failed.push(id);
      }
    } catch (e) { failed.push(...chunk); message ??= cloudErrorMessage(e); }
  }
  return { done, failed, message };
}

export interface PendingDelete { ids: string[]; until: number }

/**
 * One delete waiting for its Undo at a time: a second delete sends the first at once. `run` is called when the time is
 * over, on `flush` (the explorer is left or closed) or on a new delete; `undo` cancels it.
 */
export class DeleteQueue {
  private pending: (PendingDelete & { timer: ReturnType<typeof setTimeout> }) | null = null;
  constructor(
    private readonly run: (ids: string[]) => void,
    private readonly changed: (p: PendingDelete | null) => void,
    private readonly delay = UNDO_MS,
    private readonly now: () => number = Date.now,
  ) {}
  get current(): PendingDelete | null { return this.pending ? { ids: this.pending.ids, until: this.pending.until } : null; }
  start(ids: readonly string[]): void {
    if (!ids.length) return;
    this.flush();
    const timer = setTimeout(() => this.flush(), this.delay);
    this.pending = { ids: [...ids], until: this.now() + this.delay, timer };
    this.changed(this.current);
  }
  /** Cancels the waiting delete: its ids, or [] when none waits. */
  undo(): string[] {
    const p = this.pending;
    if (!p) return [];
    clearTimeout(p.timer);
    this.pending = null;
    this.changed(null);
    return p.ids;
  }
  /** Sends the waiting delete now. */
  flush(): void {
    const p = this.pending;
    if (!p) return;
    clearTimeout(p.timer);
    this.pending = null;
    this.changed(null);
    this.run(p.ids);
  }
}
