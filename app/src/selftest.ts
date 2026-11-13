import type { Backend } from './lib/backend';
import { errorMessage, isTauri } from './lib/backend';
import type { ImageSummary } from './lib/types';
import type { CanvasHandle } from './viewer/ImageCanvas';

const CONCURRENCY = 6;
const GRID = 4;
const IDLE_POLL_MS = 100;
const IDLE_MAX_MS = 20_000;

interface TileId { level: number; col: number; row: number }

export interface TransportResult {
  tiles: number; failures: number; bytes: number; avgMs: number; p95Ms: number; maxMs: number; mbPerSec: number;
  wallMs: number; errors: string[];
}
export interface RenderResult {
  nonBackgroundRatio: number; samples: number; waitedMs: number; idle: boolean;
  frames: number; drawP95Ms: number; tilesLoaded: number; tilesFailed: number;
}

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

function tileBytes(doc: ImageSummary, t: TileId): number {
  const lv = doc.levels[t.level];
  const w = Math.min(doc.tileSize, lv.width - t.col * doc.tileSize);
  const h = Math.min(doc.tileSize, lv.height - t.row * doc.tileSize);
  return w * h * 4;
}

/** All tiles of the coarsest level plus up to 16 level-0 tiles (4x4 window) around the centre. */
export function probeTiles(doc: ImageSummary): TileId[] {
  const out: TileId[] = [];
  const top = doc.levels.length - 1;
  const tl = doc.levels[top];
  for (let row = 0; row < tl.rows; row++) for (let col = 0; col < tl.cols; col++) out.push({ level: top, col, row });
  if (top > 0) {
    const l0 = doc.levels[0];
    const nc = Math.min(4, l0.cols), nr = Math.min(4, l0.rows);
    const c0 = Math.max(0, Math.min(l0.cols - nc, Math.floor(l0.cols / 2) - Math.floor(nc / 2)));
    const r0 = Math.max(0, Math.min(l0.rows - nr, Math.floor(l0.rows / 2) - Math.floor(nr / 2)));
    for (let r = r0; r < r0 + nr; r++) for (let c = c0; c < c0 + nc; c++) out.push({ level: 0, col: c, row: r });
  }
  return out;
}

async function transportProbe(backend: Backend, doc: ImageSummary): Promise<TransportResult> {
  const tiles = probeTiles(doc);
  const times: number[] = [];
  const errors: string[] = [];
  let failures = 0, bytes = 0, next = 0;
  const t0 = performance.now();
  const worker = async () => {
    while (next < tiles.length) {
      const t = tiles[next++];
      const s = performance.now();
      try {
        const buf = await backend.fetchTile(doc.docId, t.level, t.col, t.row);
        const want = tileBytes(doc, t);
        if (buf.byteLength !== want) throw new Error(`expected ${want} bytes, got ${buf.byteLength}`);
        bytes += buf.byteLength;
        times.push(performance.now() - s);
      } catch (e) {
        failures++;
        if (errors.length < 8) errors.push(`tile ${t.level}/${t.col}/${t.row}: ${errorMessage(e).message}`);
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(CONCURRENCY, tiles.length) }, worker));
  const wallMs = performance.now() - t0;
  const sorted = [...times].sort((a, b) => a - b);
  const avg = sorted.length ? sorted.reduce((a, b) => a + b, 0) / sorted.length : 0;
  return {
    tiles: tiles.length, failures, bytes, avgMs: avg,
    p95Ms: sorted.length ? sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * 0.95))] : 0,
    maxMs: sorted.length ? sorted[sorted.length - 1] : 0,
    mbPerSec: wallMs > 0 ? bytes / 1e6 / (wallMs / 1000) : 0, wallMs, errors,
  };
}

async function renderProbe(canvas: CanvasHandle): Promise<{ result: RenderResult; renderer: string }> {
  const t0 = performance.now();
  let st = canvas.renderStats()!;
  while (performance.now() - t0 < IDLE_MAX_MS) {
    st = canvas.renderStats()!;
    if (st.idle && st.frames > 0) break;
    // requestAnimationFrame does not fire in hidden/occluded windows: drive the draw loop ourselves
    canvas.drawNow();
    await sleep(IDLE_POLL_MS);
  }
  const waitedMs = performance.now() - t0;
  const idle = st.idle && st.frames > 0;
  const s = canvas.drawAndSample(GRID);
  st = canvas.renderStats()!;
  return {
    renderer: st.rendererString,
    result: {
      nonBackgroundRatio: s && s.samples ? s.nonBackground / s.samples : 0, samples: s?.samples ?? 0, waitedMs, idle,
      frames: st.frames, drawP95Ms: st.drawP95Ms, tilesLoaded: st.tilesLoaded, tilesFailed: st.tilesFailed,
    },
  };
}

/** Runs the probes against the freshly opened image and reports through the backend. */
export interface EditProbeResult { ms: number; width: number; height: number; derived: boolean; tileBytes: number }

/** Image-edit pipeline probe: a quarter turn through edit_image, one tile of the derived document, then close it. */
async function editProbe(backend: Backend, doc: ImageSummary): Promise<EditProbeResult> {
  const t0 = performance.now();
  const r = await backend.editImage(doc.docId, { op: 'rotate', quarterTurns: 1 });
  const ms = performance.now() - t0;
  try {
    const s = r.summary, top = s.levels.length - 1;
    const tile = await backend.fetchTile(s.docId, top, 0, 0);
    if (s.width !== doc.height || s.height !== doc.width) throw new Error(`rotated size ${s.width}x${s.height}, expected ${doc.height}x${doc.width}`);
    return { ms, width: s.width, height: s.height, derived: !!s.derived, tileBytes: tile.byteLength };
  } finally {
    await backend.closeImage(r.summary.docId).catch(() => {});
  }
}

export interface FullscreenProbeResult {
  before: { w: number; h: number }; full: { w: number; h: number }; after: { w: number; h: number };
  monitor: { w: number; h: number }; page: { w: number; h: number }; overhangInFull: boolean; overhangAfter: boolean;
  ok: boolean; problems: string[];
}

interface WinMetrics { w: number; h: number; fs: boolean; mon: { w: number; h: number } }

async function winMetrics(): Promise<WinMetrics> {
  const { getCurrentWindow, currentMonitor } = await import('@tauri-apps/api/window');
  const win = getCurrentWindow();
  const [size, fs, mon] = await Promise.all([win.innerSize(), win.isFullscreen(), currentMonitor()]);
  return { w: size.width, h: size.height, fs, mon: { w: mon?.size.width ?? 0, h: mon?.size.height ?? 0 } };
}

/** Polls until the window is (not) in full screen and its size has stopped changing; null when that never happens. */
async function settle(want: boolean, timeoutMs = 12_000): Promise<WinMetrics | null> {
  const t0 = performance.now();
  let last: WinMetrics | null = null, stable = 0;
  while (performance.now() - t0 < timeoutMs) {
    await sleep(150);
    const m = await winMetrics();
    stable = last && m.fs === want && m.w === last.w && m.h === last.h ? stable + 1 : 0;
    last = m;
    if (stable >= 4) return m;
  }
  return null;
}

/**
 * Real full screen: enters it, waits for the transition, checks the window fills the monitor (the page too) and that
 * the UI dropped its transparent overhang, then leaves it and checks the old size is back. Notched displays keep the
 * strip under the camera out of the window, so the height may be shorter than the monitor by up to 100 px.
 */
async function fullscreenProbe(backend: Backend): Promise<FullscreenProbeResult> {
  const problems: string[] = [];
  const dpr = window.devicePixelRatio || 1;
  const root = document.documentElement;
  const b = await winMetrics();
  if (b.fs) problems.push('already in full screen at start');
  await backend.toggleFullscreen();
  const f = await settle(true);
  const full = f ?? await winMetrics();
  if (!f) problems.push('full screen did not settle');
  const page = { w: Math.round(window.innerWidth * dpr), h: Math.round(window.innerHeight * dpr) };
  const overhangInFull = root.classList.contains('overhang');
  if (Math.abs(full.w - full.mon.w) > 1) problems.push(`window width ${full.w} != monitor ${full.mon.w}`);
  if (full.h > full.mon.h + 1 || full.mon.h - full.h > 100) problems.push(`window height ${full.h} != monitor ${full.mon.h}`);
  if (Math.abs(page.w - full.w) > 2 || Math.abs(page.h - full.h) > 2) problems.push(`page ${page.w}x${page.h} != window ${full.w}x${full.h}`);
  if (overhangInFull) problems.push('transparent overhang still on in full screen');
  await backend.toggleFullscreen();
  const a = await settle(false);
  const after = a ?? await winMetrics();
  if (!a) problems.push('leaving full screen did not settle');
  if (Math.abs(after.w - b.w) > 1 || Math.abs(after.h - b.h) > 1) problems.push(`size after ${after.w}x${after.h} != before ${b.w}x${b.h}`);
  await sleep(200);
  const overhangAfter = root.classList.contains('overhang');
  return {
    before: { w: b.w, h: b.h }, full: { w: full.w, h: full.h }, after: { w: after.w, h: after.h }, monitor: full.mon, page,
    overhangInFull, overhangAfter, ok: problems.length === 0, problems,
  };
}

export async function runSelftest(backend: Backend, doc: ImageSummary, openMs: number | null, canvas: CanvasHandle | null) {
  const errors: string[] = [];
  let transport: TransportResult | null = null;
  let render: RenderResult | null = null;
  let renderer: string | null = null;
  let engineStats: unknown = null;
  const webgl2 = !!canvas?.renderStats();
  try { transport = await transportProbe(backend, doc); errors.push(...transport.errors); }
  catch (e) { errors.push(`transport: ${errorMessage(e).message}`); }
  if (webgl2 && canvas) {
    try { const r = await renderProbe(canvas); render = r.result; renderer = r.renderer; }
    catch (e) { errors.push(`render: ${errorMessage(e).message}`); }
  }
  let edit: EditProbeResult | null = null;
  try { edit = await editProbe(backend, doc); } catch (e) { errors.push(`edit: ${errorMessage(e).message}`); }
  let fullscreen: FullscreenProbeResult | null = null;
  if (isTauri()) {
    try { fullscreen = await fullscreenProbe(backend); errors.push(...fullscreen.problems.map((p) => `fullscreen: ${p}`)); }
    catch (e) { errors.push(`fullscreen: ${errorMessage(e).message}`); }
  }
  try { engineStats = await backend.engineStats(); } catch (e) { errors.push(`engineStats: ${errorMessage(e).message}`); }
  const transportOk = !!transport && transport.failures === 0 && transport.tiles > 0;
  const renderOk = !webgl2 || (!!render && render.nonBackgroundRatio >= 0.9);
  const report = {
    ok: transportOk && renderOk && !!edit && edit.derived && edit.tileBytes > 0 && (!isTauri() || !!fullscreen?.ok),
    platform: navigator.userAgent, webgl2, renderer,
    image: { width: doc.width, height: doc.height, format: doc.format, fileSize: doc.fileSize },
    openMs, engineTimings: doc.timings, transport, render, edit, fullscreen, engineStats, errors,
  };
  await backend.selftestReport(report);
}
