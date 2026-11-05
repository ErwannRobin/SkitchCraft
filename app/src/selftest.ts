import type { Backend } from './lib/backend';
import { errorMessage } from './lib/backend';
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
  try { engineStats = await backend.engineStats(); } catch (e) { errors.push(`engineStats: ${errorMessage(e).message}`); }
  const transportOk = !!transport && transport.failures === 0 && transport.tiles > 0;
  const renderOk = !webgl2 || (!!render && render.nonBackgroundRatio >= 0.9);
  const report = {
    ok: transportOk && renderOk && !!edit && edit.derived && edit.tileBytes > 0,
    platform: navigator.userAgent, webgl2, renderer,
    image: { width: doc.width, height: doc.height, format: doc.format, fileSize: doc.fileSize },
    openMs, engineTimings: doc.timings, transport, render, edit, engineStats, errors,
  };
  await backend.selftestReport(report);
}
