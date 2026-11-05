/** LRU cache of GPU textures with a byte budget. Tiles marked visible this frame are never evicted. */
interface Entry<T> { value: T; bytes: number; frame: number }

export class TileCache<T> {
  private map = new Map<string, Entry<T>>();
  private bytes = 0;
  private frame = 0;
  constructor(private budget: number, private deleter: (key: string, value: T) => void) {}

  get totalBytes() { return this.bytes; }
  get size() { return this.map.size; }
  /** Start a new frame; tiles not touched/marked after this are evictable. */
  beginFrame() { this.frame++; }
  has(key: string) { return this.map.has(key); }
  /** Lookup without refreshing LRU order. */
  peek(key: string) { return this.map.get(key)?.value; }
  /** Lookup, refresh LRU order and mark visible for this frame. */
  use(key: string): T | undefined {
    const e = this.map.get(key);
    if (!e) return undefined;
    e.frame = this.frame;
    this.map.delete(key); this.map.set(key, e);
    return e.value;
  }
  set(key: string, value: T, bytes: number) {
    const old = this.map.get(key);
    if (old) { this.bytes -= old.bytes; this.deleter(key, old.value); this.map.delete(key); }
    this.map.set(key, { value, bytes, frame: this.frame });
    this.bytes += bytes;
    this.evict();
  }
  evict() {
    if (this.bytes <= this.budget) return;
    for (const [k, e] of this.map) { // Map iterates oldest first
      if (this.bytes <= this.budget) break;
      if (e.frame === this.frame) continue; // visible this frame
      this.map.delete(k); this.bytes -= e.bytes; this.deleter(k, e.value);
    }
  }
  clear() {
    for (const [k, e] of this.map) this.deleter(k, e.value);
    this.map.clear(); this.bytes = 0;
  }
  /** Drop everything not matching predicate (e.g. previous document). */
  retain(pred: (key: string) => boolean) {
    for (const [k, e] of this.map) if (!pred(k)) { this.map.delete(k); this.bytes -= e.bytes; this.deleter(k, e.value); }
  }
}
