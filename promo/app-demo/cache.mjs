// The app demo's cache (promo/.cache/): the frames of each scene and the studio's drafts, kept between runs.
//
// A scene's frames depend on its options (language, format, size, fps, theme, pointer, key badges, JPEG quality), on
// the code that draws them (the app, the scenes, the director) and on every scene before it (what they left on the
// picture). So each scene is kept under a key made of all of that: two videos that start with the same scenes (the 15 s
// and the 30 s both open with "open annotate") share those scenes' frames.
import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync, rmSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const at = (p) => fileURLToPath(new URL(p, import.meta.url));
export const hash = (v) => createHash('sha256').update(typeof v === 'string' || Buffer.isBuffer(v) ? v : JSON.stringify(v)).digest('hex').slice(0, 16);

/** Every file under `dir`: [path, size, change time], for a fingerprint that needs no reading. */
function stats(dir, root = dir, out = []) {
  if (!existsSync(dir)) return out;
  for (const name of readdirSync(dir).sort()) {
    const p = join(dir, name), s = statSync(p);
    if (s.isDirectory()) stats(p, root, out);
    else out.push([relative(root, p), s.size, Math.round(s.mtimeMs)]);
  }
  return out;
}

/**
 * What the frames are drawn by: the app's sources (by size and change time) and the code of the app demo and of the
 * sample pictures (by content). A change of any of them gives other keys, so no frame of older code is used.
 */
export function fingerprint() {
  const code = ['director.mjs', 'pointer.js', 'scenes.js', 'plan.js', 'stage.mjs', 'record.mjs', '../../scripts/screenshots/cdp.mjs', '../../scripts/screenshots/manifest.mjs', '../../scripts/screenshots/render-samples.mjs'];
  return hash([stats(at('../../app/src')), stats(at('../../app/public')), existsSync(at('../../app/index.html')) ? readFileSync(at('../../app/index.html'), 'utf8') : '', code.map((f) => hash(readFileSync(at(f))))]);
}

/** The key of a video's pictures: what changes every frame, but not which scenes it has. */
export const pictureKey = (o, quality, print = fingerprint()) =>
  hash([print, o.lang, o.format, o.res, o.fps, o.theme, o.platform, !!o.keys, !!o.zoom, quality]);

/** A key per scene of a timeline: the scene itself (its steps and times) and every scene before it. */
export function sceneKeys(plan, picture) {
  let prev = picture;
  return plan.scenes.map((s) => (prev = hash([prev, s])));
}

/** A scene's frames: from its first frame to the next scene's first. */
export const span = (plan, s) => [Math.round(s.start * plan.fps), Math.round((s.start + s.dur) * plan.fps)];

/**
 * Keeps the cache folder `dir` under `max` bytes: the entries used longest ago go first. An entry is a folder with a
 * meta.json ({ bytes }, its time is when it was last used) or a file. Unfinished folders (no meta.json) older than an
 * hour go too (a render stopped halfway).
 */
export function prune(dir, max) {
  if (!existsSync(dir)) return;
  const entries = [];
  for (const name of readdirSync(dir)) {
    const p = join(dir, name), s = statSync(p);
    if (!s.isDirectory()) { entries.push({ p, bytes: s.size, used: s.mtimeMs }); continue; }
    const meta = join(p, 'meta.json');
    if (!existsSync(meta)) { if (Date.now() - s.mtimeMs > 3600e3) rmSync(p, { recursive: true, force: true }); continue; }
    try { entries.push({ p, bytes: JSON.parse(readFileSync(meta, 'utf8')).bytes ?? 0, used: statSync(meta).mtimeMs }); } catch { rmSync(p, { recursive: true, force: true }); }
  }
  let total = entries.reduce((n, e) => n + e.bytes, 0);
  for (const e of entries.sort((a, b) => a.used - b.used)) {
    if (total <= max) break;
    rmSync(e.p, { recursive: true, force: true });
    total -= e.bytes;
  }
}

/** The cache's size limit for frames (APP_DEMO_CACHE_GB, 4 GB by default). */
export const FRAMES_MAX = (+process.env.APP_DEMO_CACHE_GB > 0 ? +process.env.APP_DEMO_CACHE_GB : 4) * 2 ** 30;
