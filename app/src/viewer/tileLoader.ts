export interface WantedTile { key: string; level: number; col: number; row: number; dist: number }

/** Fetch queue: coarse levels first, then distance to centre. Max N in flight, dedupe, abort unwanted. */
export class TileLoader {
  private inflight = new Map<string, AbortController>();
  private pending: WantedTile[] = [];
  private failed = new Set<string>();
  constructor(
    private fetcher: (t: WantedTile, signal: AbortSignal) => Promise<ArrayBuffer>,
    private onLoaded: (t: WantedTile, data: ArrayBuffer) => void,
    private onError: (t: WantedTile, err: unknown) => void,
    private maxInflight = 6,
  ) {}

  get inflightCount() { return this.inflight.size; }
  get pendingCount() { return this.pending.length; }

  /** Replace the wanted set. `have(key)` tells whether the tile is already resident. */
  setWanted(wanted: WantedTile[], have: (key: string) => boolean) {
    const want = new Map<string, WantedTile>();
    for (const t of wanted) if (!have(t.key) && !this.failed.has(t.key)) want.set(t.key, t);
    for (const [k, ac] of this.inflight) if (!want.has(k)) { ac.abort(); this.inflight.delete(k); }
    this.pending = [...want.values()].filter((t) => !this.inflight.has(t.key))
      .sort((a, b) => b.level - a.level || a.dist - b.dist);
    this.pump();
  }
  cancelAll() {
    for (const ac of this.inflight.values()) ac.abort();
    this.inflight.clear(); this.pending = []; this.failed.clear();
  }
  private pump() {
    while (this.inflight.size < this.maxInflight && this.pending.length) {
      const t = this.pending.shift()!;
      const ac = new AbortController();
      this.inflight.set(t.key, ac);
      this.fetcher(t, ac.signal).then(
        (data) => {
          if (this.inflight.get(t.key) !== ac) return;
          this.inflight.delete(t.key);
          if (!ac.signal.aborted) this.onLoaded(t, data);
          this.pump();
        },
        (err) => {
          if (this.inflight.get(t.key) !== ac) return;
          this.inflight.delete(t.key);
          if (!ac.signal.aborted) { this.failed.add(t.key); this.onError(t, err); }
          this.pump();
        },
      );
    }
  }
}
