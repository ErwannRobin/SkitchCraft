// Records a timeline: the app opened in the first scene's state, then each scene played by the director, frame by
// frame; a scene that needs another state reloads the app on it off camera and fades in from the last frame.
//
// With a cache (cache.mjs), the scenes it already has at the start of the timeline are not recorded again: their
// frames come from the cache, and the app plays them off camera (no screenshots: several times faster) to be in the
// state the next scene starts from. A timeline whose scenes are all in the cache opens no Chrome at all.
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { sceneKeys, span } from './cache.mjs';
import { Director } from './director.mjs';
import { STATES } from './scenes.js';
import { goto, openApp } from './stage.mjs';

const frameName = (k) => `f${String(k).padStart(5, '0')}.jpg`;

/**
 * `o`: the video's options; `plan`: its timeline; `base`: the site's URL (or a function that gives it: called only when
 * something is recorded); `onFrame(index, base64 JPEG)`; `cache`: { dir, picture (cache.pictureKey) } to keep and
 * reuse the scenes' frames. Returns { frames (how many), errors (the page's), cached (scenes taken from the cache) }.
 */
export async function record({ o, plan, base, gpu = true, quality = 90, scale, onFrame, onProgress = () => {}, signal, cache = null }) {
  const keys = cache ? sceneKeys(plan, cache.picture) : [];
  const dirOf = (i) => join(cache.dir, keys[i]);
  const has = (i) => {
    if (!cache) return false;
    try { const [a, b] = span(plan, plan.scenes[i]); return JSON.parse(readFileSync(join(dirOf(i), 'meta.json'), 'utf8')).frames === b - a; } catch { return false; }
  };
  let hits = 0;
  while (hits < plan.scenes.length && has(hits)) hits++;

  let last = null; // the last frame given (base64), for the fade into a cut
  /** A cached scene's frames, given as if recorded. */
  const replay = async (i) => {
    const [a, b] = span(plan, plan.scenes[i]), dir = dirOf(i);
    for (let f = a; f < b; f++) {
      signal?.throwIfAborted();
      last = readFileSync(join(dir, frameName(f - a))).toString('base64');
      await onFrame(f, last);
      onProgress(f + 1, plan.frames);
    }
    const now = new Date();
    utimesSync(join(dir, 'meta.json'), now, now); // used now: the last to go when the cache is full
  };
  if (hits === plan.scenes.length) {
    for (let i = 0; i < hits; i++) await replay(i);
    return { frames: plan.frames, errors: [], cached: hits };
  }

  const url = typeof base === 'function' ? await base() : base;
  const first = plan.scenes[0];
  const page = await openApp(o, url, { open: STATES[first.needs].open, gpu, scale });
  await keys_(page, o, STATES[first.needs]);
  const errors = [];
  page.on('Runtime.exceptionThrown', (p) => errors.push(p.exceptionDetails.exception?.description ?? p.exceptionDetails.text));
  let tmp = null, kept = 0; // the folder a scene's frames go to in the cache while it records, and their bytes
  // VERBOSE: the recording's speed, every 120 frames recorded (frames from the cache come much faster)
  let pace = { n: 0, t: performance.now() };
  const sceneOf = (f) => plan.scenes.findLast((s) => span(plan, s)[0] <= f)?.id;
  try {
    const director = new Director(page, {
      fps: plan.fps, platform: o.platform, keys: !!o.keys, quality, signal,
      onFrame: async (f, data) => {
        if (process.env.VERBOSE && ++pace.n === 120) {
          console.warn(`frames ${f - 119}-${f} (${sceneOf(f)}): ${((performance.now() - pace.t) / 120).toFixed(0)} ms a frame`);
          pace = { n: 0, t: performance.now() };
        }
        await onFrame(f, data);
        onProgress(f + 1, plan.frames);
        if (tmp) { const buf = Buffer.from(data, 'base64'); writeFileSync(join(tmp.dir, frameName(f - tmp.from)), buf); kept += buf.length; }
      },
    });
    await director.setup();
    for (const [i, scene] of plan.scenes.entries()) {
      const camera = i >= hits;
      let fadeFrom = null;
      if (scene.enter === 'cut') {
        await director.flush(); // the last moves of the scene before go to that page, not the next one
        fadeFrom = camera ? director.last : null;
        const log = (m) => process.env.VERBOSE && console.warn(`cut to ${scene.id}: ${m}`);
        log('clock on');
        await page.send('Emulation.setVirtualTimePolicy', { policy: 'advance' });
        log('reload');
        await goto(page, url, o.lang, STATES[scene.needs].open);
        log('keys');
        await keys_(page, o, STATES[scene.needs]);
        await director.setup();
        log('ready');
      }
      // the frames before this scene's first one (rounding) are taken by the previous scene
      const [a, b] = span(plan, scene);
      director.frame = a;
      if (!camera) {
        // in the cache: played off camera, its frames from the cache
        await director.scene(scene, { camera: false });
        await replay(i);
        director.last = last;
        continue;
      }
      if (i === hits) pace = { n: 0, t: performance.now() };
      if (cache) {
        tmp = { dir: `${dirOf(i)}.part-${process.pid}-${Date.now()}`, from: a };
        kept = 0;
        mkdirSync(tmp.dir, { recursive: true });
      }
      await director.scene(scene, { fadeFrom });
      if (tmp) {
        writeFileSync(join(tmp.dir, 'meta.json'), JSON.stringify({ scene: scene.id, frames: b - a, bytes: kept }));
        if (existsSync(dirOf(i))) rmSync(tmp.dir, { recursive: true, force: true }); // another render kept it first
        else renameSync(tmp.dir, dirOf(i));
        tmp = null;
      }
    }
    return { frames: director.frame, errors, cached: hits };
  } finally {
    if (tmp) rmSync(tmp.dir, { recursive: true, force: true });
    await page.close();
  }
}

/** The keys a state needs once its file is open (the grid view…), pressed in real time before the clock stops. */
async function keys_(page, o, state) {
  if (!state.keys?.length) return;
  const d = new Director(page, { platform: o.platform });
  for (const k of state.keys) { await d.key(k); await new Promise((r) => setTimeout(r, 700)); }
}
