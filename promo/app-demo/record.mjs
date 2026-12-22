// Records a timeline: the app opened in the first scene's state, then each scene played by the director, frame by
// frame; a scene that needs another state reloads the app on it off camera and fades in from the last frame.
//
// Taking a frame is nearly all of the time, and most of that is Chrome waiting for its next refresh. So the frames are
// shared between several Chromes: each plays the whole timeline off camera up to its part (some 15 times faster than
// recording it), then records that part. The page's clock is virtual, so they all go through the same states.
//
// With a cache (cache.mjs), the scenes it already has are not recorded again: their frames come from it. A timeline
// whose scenes are all in the cache opens no Chrome at all.
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { sceneKeys, span } from './cache.mjs';
import { Director, SceneError } from './director.mjs';
import { STATES } from './scenes.js';
import { goto, openApp } from './stage.mjs';

const frameName = (k) => `f${String(k).padStart(5, '0')}.jpg`;
/** Frames a Chrome takes and throws away before its part starts, so the page has painted as if recorded all along. */
const WARM = 3;
/** What sharing costs, in recorded frames: opening the app, and playing a frame off camera. */
const COST = { start: 22, skip: 0.07 };

/**
 * Shares frames (sorted numbers) between at most `jobs` Chromes so that all end at about the same time: the later a
 * part starts, the shorter it is. Returns the parts, in order.
 */
export function split(frames, jobs) {
  const parts = (limit) => {
    const out = [];
    let cost = Infinity, last = 0;
    for (const f of frames) {
      cost += 1 + COST.skip * Math.max(0, f - last - 1);
      if (cost > limit) { out.push([]); cost = COST.start + COST.skip * f + 1; }
      out.at(-1).push(f);
      last = f;
    }
    return out;
  };
  if (!frames.length) return [];
  jobs = Math.min(jobs, Math.ceil(frames.length / 24)); // a few frames are not worth another Chrome
  let lo = 0, hi = COST.start + frames.length + COST.skip * (frames.at(-1) + 1) + 1;
  while (hi - lo > 0.5) { const mid = (lo + hi) / 2; if (parts(mid).length <= jobs) hi = mid; else lo = mid; }
  return parts(hi);
}

/**
 * `o`: the video's options; `plan`: its timeline; `base`: the site's URL (or a function that gives it: called only when
 * something is recorded); `onFrame(index, base64 JPEG)`: called once per frame, in no order; `jobs`: how many Chromes
 * at most; `only`: a list of frames to record instead of all (an empty one plays everything and records nothing: a
 * rehearsal); `cache`: { dir, picture (cache.pictureKey) } to keep and reuse the scenes' frames. Returns { frames (how
 * many), errors (the page's), cached (scenes taken from the cache) }. Throws a SceneError when a scene cannot play.
 */
export async function record({ o, plan, base, gpu = true, quality = 90, scale, jobs = 1, only = null, onFrame = () => {}, onProgress = () => {}, signal, cache = null }) {
  const keys = cache ? sceneKeys(plan, cache.picture) : [];
  const dirOf = (i) => join(cache.dir, keys[i]);
  const spans = plan.scenes.map((s) => span(plan, s));
  const sceneAt = (f) => spans.findLastIndex(([a]) => a <= f);
  const has = (i) => {
    if (!cache) return false;
    try { return JSON.parse(readFileSync(join(dirOf(i), 'meta.json'), 'utf8')).frames === spans[i][1] - spans[i][0]; } catch { return false; }
  };
  const total = only ? only.length : plan.frames;
  let done = 0;
  const give = async (f, data) => { await onFrame(f, data); onProgress(++done, total); };

  const todo = [], cached = new Set();
  for (const [i, [a, b]] of spans.entries()) {
    const wanted = only ? only.filter((f) => f >= a && f < b) : Array.from({ length: b - a }, (_, k) => a + k);
    if (!wanted.length || !has(i)) { todo.push(...wanted); continue; }
    cached.add(i);
    for (const f of wanted) {
      signal?.throwIfAborted();
      await give(f, readFileSync(join(dirOf(i), frameName(f - a))).toString('base64'));
    }
    const now = new Date();
    utimesSync(join(dirOf(i), 'meta.json'), now, now); // used now: the last to go when the cache is full
  }
  const errors = new Set();
  const result = () => ({ frames: done, errors: [...errors], cached: cached.size });
  const rehearsal = only?.length === 0;
  if (!todo.length && !rehearsal) return result();

  // the folder each scene's frames go to in the cache while they are recorded, whole or not at all
  const kept = new Map();
  const keep = (f, data) => {
    if (!cache || only) return;
    const i = sceneAt(f), [a, b] = spans[i], buf = Buffer.from(data, 'base64');
    if (!kept.has(i)) {
      const dir = `${dirOf(i)}.part-${process.pid}-${Date.now()}`;
      mkdirSync(dir, { recursive: true });
      kept.set(i, { dir, left: b - a, bytes: 0 });
    }
    const k = kept.get(i);
    writeFileSync(join(k.dir, frameName(f - a)), buf);
    k.bytes += buf.length;
    if (--k.left) return;
    writeFileSync(join(k.dir, 'meta.json'), JSON.stringify({ scene: plan.scenes[i].id, frames: b - a, bytes: k.bytes }));
    if (existsSync(dirOf(i))) rmSync(k.dir, { recursive: true, force: true }); // another render kept it first
    else renameSync(k.dir, dirOf(i));
    kept.delete(i);
  };

  // one that fails stops the others
  const ctrl = new AbortController(), stop = signal ? AbortSignal.any([signal, ctrl.signal]) : ctrl.signal;
  const url = typeof base === 'function' ? await base() : base;
  const taken = new Set();
  /** One Chrome, for one part. */
  const play = async (part) => {
    const want = new Set(part.filter((f) => !taken.has(f))), from = Math.min(...want), end = rehearsal ? plan.frames - 1 : part.at(-1);
    if (!want.size && !rehearsal) return;
    const first = STATES[plan.scenes[0].needs], t0 = performance.now();
    const page = await openApp(o, url, { open: first.open, gpu, scale });
    page.on('Runtime.exceptionThrown', (p) => errors.add(p.exceptionDetails.exception?.description ?? p.exceptionDetails.text));
    try {
      await pressKeys(page, o, first);
      const director = new Director(page, {
        fps: plan.fps, platform: o.platform, keys: !!o.keys, zoom: !!o.zoom, quality, signal: stop,
        onFrame: async (f, data) => { taken.add(f); keep(f, data); await give(f, data); },
      });
      await director.setup();
      for (const [i, scene] of plan.scenes.entries()) {
        const [a] = spans[i], cut = scene.enter === 'cut';
        if (a > end) break;
        if (cut) {
          await director.flush(); // the last moves of the scene before go to that page, not the next one
          await page.send('Emulation.setVirtualTimePolicy', { policy: 'advance' });
          await goto(page, url, o.lang, STATES[scene.needs].open);
          await pressKeys(page, o, STATES[scene.needs]);
          await director.setup();
        }
        // the frames before this scene's first one (rounding) are taken by the previous scene
        director.frame = a;
        // the last frame before a cut is needed by the frames that fade from it
        const next = plan.scenes[i + 1], fades = next?.enter === 'cut' && part.some((f) => f >= spans[i + 1][0] && f <= spans[i + 1][0] + next.lead * plan.fps);
        const shoot = (f) => (want.has(f) ? true : (f >= from - WARM && f < from) || (fades && f === spans[i][1] - 1) ? 'peek' : false);
        // a scene only passed through (nothing taken in it nor just after) needs no more than some 30 steps a second
        const stride = !rehearsal && (spans[i][1] >= from - WARM || fades) ? 1 : Math.max(1, Math.round(plan.fps / 30));
        await director.scene(scene, { stop: end, stride, fadeFrom: cut ? director.last : null, shoot });
      }
      if (process.env.VERBOSE) console.warn(`frames ${from}-${end}: ${((performance.now() - t0) / 1000).toFixed(1)} s for ${want.size}`);
    } finally { await page.close(); }
  };
  const worker = async (part) => {
    try {
      await play(part).catch((e) => {
        // Chrome stopped answering or did not start: once more, for the frames still missing
        if (e instanceof SceneError || stop.aborted) throw e;
        console.warn(`${e.message}: trying again`);
        return play(part);
      });
    } catch (e) { ctrl.abort(e); throw e; }
  };
  try {
    const results = await Promise.allSettled((rehearsal ? [[]] : split(todo, jobs)).map(worker));
    signal?.throwIfAborted();
    if (ctrl.signal.aborted) throw ctrl.signal.reason;
    const failed = results.find((r) => r.status === 'rejected');
    if (failed) throw failed.reason;
    return result();
  } finally {
    for (const k of kept.values()) rmSync(k.dir, { recursive: true, force: true });
  }
}

/** The keys a state needs once its file is open (the grid view…), pressed in real time before the clock stops. */
async function pressKeys(page, o, state) {
  if (!state.keys?.length) return;
  const d = new Director(page, { platform: o.platform });
  for (const k of state.keys) { await d.key(k); await new Promise((r) => setTimeout(r, 700)); }
}
