import type { EngineStats, ExportReport, CopyReport, FolderListing, ImageSummary, Annotation, LevelInfo, Rect } from './types';

export interface Backend {
  readonly isMock: boolean;
  openImage(path: string): Promise<ImageSummary>;
  closeImage(docId: number): Promise<void>;
  listFolder(path: string, sort?: 'name' | 'modified' | 'size'): Promise<FolderListing>;
  preloadImages(paths: string[]): Promise<void>;
  exportFlattened(docId: number, annotations: Annotation[], outPath: string, crop?: Rect | null): Promise<ExportReport>;
  /** Renders the flattened image (optionally cropped) to the system clipboard. */
  copyFlattened(docId: number, annotations: Annotation[], crop?: Rect | null): Promise<CopyReport>;
  engineStats(): Promise<EngineStats>;
  fetchTile(docId: number, level: number, col: number, row: number, signal?: AbortSignal): Promise<ArrayBuffer>;
  thumbUrl(listingId: number, index: number): string;
  pickFile(): Promise<string | null>;
  pickFolder(): Promise<string | null>;
  pickSavePath(defaultName: string): Promise<string | null>;
  /** Existing files/folders passed on the command line at launch. Returned once; later calls get []. */
  takeInitialPaths(): Promise<string[]>;
  /** Self-test mode (env VW_SELFTEST in the app, ?selftest=1 in the mock). */
  selftestEnabled(): Promise<boolean>;
  /** Writes the report and exits the app (0 when report.ok is true, else 1). */
  selftestReport(report: unknown): Promise<void>;
}

export function isTauri(): boolean {
  return typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;
}

export function errorMessage(e: unknown): { code: string; message: string } {
  if (e && typeof e === 'object' && 'message' in e) {
    const o = e as { code?: string; message: unknown };
    return { code: o.code ?? 'error', message: String(o.message) };
  }
  return { code: 'error', message: String(e) };
}

class TauriBackend implements Backend {
  readonly isMock = false;
  private base = '';
  private inv?: typeof import('@tauri-apps/api/core').invoke;
  private dialog?: typeof import('@tauri-apps/plugin-dialog');

  async init() {
    const core = await import('@tauri-apps/api/core');
    this.inv = core.invoke;
    this.base = core.convertFileSrc('', 'vw').replace(/\/$/, '');
    this.dialog = await import('@tauri-apps/plugin-dialog');
  }
  openImage(path: string) { return this.inv!<ImageSummary>('open_image', { path }); }
  async closeImage(docId: number) { await this.inv!('close_image', { docId }); }
  listFolder(path: string, sort: 'name' | 'modified' | 'size' = 'name') {
    return this.inv!<FolderListing>('list_folder', { path, sort });
  }
  async preloadImages(paths: string[]) { await this.inv!('preload_images', { paths }); }
  exportFlattened(docId: number, annotations: Annotation[], outPath: string, crop?: Rect | null) {
    return this.inv!<ExportReport>('export_flattened', { docId, annotations, outPath, crop: crop ?? null });
  }
  copyFlattened(docId: number, annotations: Annotation[], crop?: Rect | null) {
    return this.inv!<CopyReport>('copy_flattened', { docId, annotations, crop: crop ?? null });
  }
  engineStats() { return this.inv!<EngineStats>('engine_stats', {}); }
  async fetchTile(docId: number, level: number, col: number, row: number, signal?: AbortSignal) {
    const r = await fetch(`${this.base}/tile/${docId}/${level}/${col}/${row}`, { signal });
    if (!r.ok) throw { code: 'io', message: `tile ${level}/${col}/${row}: HTTP ${r.status}` };
    return r.arrayBuffer();
  }
  thumbUrl(listingId: number, index: number) { return `${this.base}/thumb/${listingId}/${index}`; }
  async pickFile() {
    const r = await this.dialog!.open({
      multiple: false, directory: false,
      filters: [{ name: 'Images', extensions: ['jpg', 'jpeg', 'png', 'webp', 'gif', 'bmp', 'tif', 'tiff'] }],
    });
    return typeof r === 'string' ? r : null;
  }
  async pickFolder() {
    const r = await this.dialog!.open({ multiple: false, directory: true });
    return typeof r === 'string' ? r : null;
  }
  takeInitialPaths() { return this.inv!<string[]>('take_initial_paths', {}); }
  selftestEnabled() { return this.inv!<boolean>('selftest_enabled', {}); }
  async selftestReport(report: unknown) { await this.inv!('selftest_report', { report }); }
  async pickSavePath(defaultName: string) {
    return this.dialog!.save({
      defaultPath: defaultName,
      filters: [{ name: 'PNG', extensions: ['png'] }, { name: 'JPEG', extensions: ['jpg', 'jpeg'] }],
    });
  }
}

// ---------------------------------------------------------------- mock

const MOCK_W = 20000, MOCK_H = 15000, T = 512;
const TINTS = ['#3b82f6', '#22c55e', '#eab308', '#f97316', '#ef4444', '#a855f7', '#14b8a6', '#ec4899'];

function mockLevels(): LevelInfo[] {
  const out: LevelInfo[] = [];
  let w = MOCK_W, h = MOCK_H;
  for (;;) {
    out.push({ width: w, height: h, cols: Math.ceil(w / T), rows: Math.ceil(h / T) });
    if (w <= T && h <= T) break;
    w = Math.ceil(w / 2); h = Math.ceil(h / 2);
  }
  return out;
}

const sleep = (ms: number, signal?: AbortSignal) =>
  new Promise<void>((res, rej) => {
    const t = setTimeout(res, ms);
    signal?.addEventListener('abort', () => { clearTimeout(t); rej(new DOMException('aborted', 'AbortError')); });
  });

class MockBackend implements Backend {
  readonly isMock = true;
  private levels = mockLevels();
  private served = 0;
  private thumbs = new Map<number, string>();
  private canvas = document.createElement('canvas');

  async openImage(path: string): Promise<ImageSummary> {
    await sleep(30);
    const name = path.split(/[\\/]/).pop() || 'mock.jpg';
    return {
      docId: 1, path, fileName: name, format: 'jpeg', fileSize: 48_000_000, width: MOCK_W, height: MOCK_H,
      tileSize: T, levels: this.levels, exifOrientation: 1, iccProfile: 'Display P3', colorConverted: true,
      sourceBitDepth: 8, hasAlpha: false,
      timings: { decodeMs: 412.3, orientMs: 0, colorMs: 88.1, pyramidMs: 231.7, totalMs: 740.2 },
      memoryBytes: 1_600_000_000, fromCache: false,
    };
  }
  async closeImage() {}
  async listFolder(path: string): Promise<FolderListing> {
    const entries = Array.from({ length: 300 }, (_, i) => ({
      path: `/mock/photos/IMG_${String(i + 1).padStart(4, '0')}.jpg`,
      name: `IMG_${String(i + 1).padStart(4, '0')}.jpg`, size: 3_000_000 + i * 1000, modifiedMs: 1_700_000_000_000 - i * 60_000,
    }));
    const idx = entries.findIndex((e) => e.path === path);
    return { listingId: 1, folder: '/mock/photos', entries, selectedIndex: idx >= 0 ? idx : 0 };
  }
  async preloadImages() {}
  async copyFlattened(_d: number, _a: Annotation[], crop?: Rect | null): Promise<CopyReport> {
    await sleep(80);
    return { width: crop ? Math.round(crop.width) : MOCK_W, height: crop ? Math.round(crop.height) : MOCK_H, renderMs: 40, redactionsVerified: true, warnings: ['mock copy: clipboard untouched'] };
  }
  async exportFlattened(_d: number, a: Annotation[], outPath: string, crop?: Rect | null): Promise<ExportReport> {
    await sleep(120);
    return { outPath, width: crop ? Math.round(crop.width) : MOCK_W, height: crop ? Math.round(crop.height) : MOCK_H, renderMs: 84.2, encodeMs: 910.5, bytes: 31_000_000,
      redactionsVerified: a.every((x) => x.kind !== 'redaction') || true, warnings: ['mock export: nothing written'] };
  }
  async engineStats(): Promise<EngineStats> {
    return { openImages: 1, residentBytes: 1_600_000_000, budgetBytes: 1_610_612_736,
      tilesServed: this.served, avgTileMs: 10, thumbsServed: this.thumbs.size, avgThumbMs: 1 };
  }
  async fetchTile(_d: number, level: number, col: number, row: number, signal?: AbortSignal) {
    await sleep(10, signal);
    const lv = this.levels[level];
    const w = Math.min(T, lv.width - col * T), h = Math.min(T, lv.height - row * T);
    const c = this.canvas; c.width = w; c.height = h;
    const g = c.getContext('2d', { willReadFrequently: true })!;
    const s = 2 ** level; // level px -> image px
    const grad = g.createLinearGradient(-col * T, -row * T, (MOCK_W / s) - col * T, (MOCK_H / s) - row * T);
    grad.addColorStop(0, '#1e293b'); grad.addColorStop(1, '#e2e8f0');
    g.fillStyle = grad; g.fillRect(0, 0, w, h);
    g.globalAlpha = 0.28; g.fillStyle = TINTS[level % TINTS.length]; g.fillRect(0, 0, w, h); g.globalAlpha = 1;
    // 1000 image px grid
    const step = 1000 / s;
    g.lineWidth = Math.max(1, 3 / s * 2); g.strokeStyle = 'rgba(255,255,255,0.8)';
    g.beginPath();
    for (let x = Math.ceil((col * T) / step) * step; x < col * T + w; x += step) { g.moveTo(x - col * T, 0); g.lineTo(x - col * T, h); }
    for (let y = Math.ceil((row * T) / step) * step; y < row * T + h; y += step) { g.moveTo(0, y - row * T); g.lineTo(w, y - row * T); }
    g.stroke();
    // tile border + label
    g.strokeStyle = 'rgba(0,0,0,0.35)'; g.lineWidth = 1; g.strokeRect(0.5, 0.5, w - 1, h - 1);
    g.fillStyle = 'rgba(0,0,0,0.7)'; g.font = '12px sans-serif';
    g.fillText(`L${level} ${col},${row}`, 6, 16);
    this.served++;
    return g.getImageData(0, 0, w, h).data.buffer.slice(0) as ArrayBuffer;
  }
  thumbUrl(_l: number, index: number) {
    let u = this.thumbs.get(index);
    if (!u) {
      const c = document.createElement('canvas'); c.width = 256; c.height = 192;
      const g = c.getContext('2d')!;
      const hue = (index * 47) % 360;
      const gr = g.createLinearGradient(0, 0, 256, 192);
      gr.addColorStop(0, `hsl(${hue} 60% 35%)`); gr.addColorStop(1, `hsl(${(hue + 60) % 360} 70% 70%)`);
      g.fillStyle = gr; g.fillRect(0, 0, 256, 192);
      g.fillStyle = 'rgba(255,255,255,.9)'; g.font = 'bold 48px sans-serif'; g.textAlign = 'center';
      g.fillText(String(index + 1), 128, 112);
      u = c.toDataURL('image/jpeg', 0.6);
      this.thumbs.set(index, u);
    }
    return u;
  }
  async pickFile() { return '/mock/photos/IMG_0001.jpg'; }
  async pickFolder() { return '/mock/photos'; }
  async pickSavePath(n: string) { return `/mock/${n}`; }
  private selftest = new URLSearchParams(window.location.search).get('selftest') === '1';
  async takeInitialPaths(): Promise<string[]> { return this.selftest ? ['/mock/photos/IMG_0001.jpg'] : []; }
  async selftestEnabled() { return this.selftest; }
  async selftestReport(report: unknown) {
    let pre = document.getElementById('selftest');
    if (!pre) { pre = document.createElement('pre'); pre.id = 'selftest'; document.body.appendChild(pre); }
    pre.textContent = JSON.stringify(report, null, 2);
  }
}

export async function createBackend(): Promise<Backend> {
  if (isTauri()) { const b = new TauriBackend(); await b.init(); return b; }
  return new MockBackend();
}
