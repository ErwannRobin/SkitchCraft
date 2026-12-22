// The app demo's render pipeline, shared by its command line (render.mjs) and the promo studio: options -> scenes ->
// timeline -> sound cues -> soundtrack -> frames recorded from the real app -> video. It is the promo's pipeline
// (../pipeline.mjs) with another picture: the sound (effects, music, mix) and the encode are the same.
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, utimesSync, writeFileSync } from 'node:fs';
import { cpus, totalmem } from 'node:os';
import { basename, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { launch, sleep } from '../../scripts/screenshots/cdp.mjs';
import { LANGUAGES } from '../../site/public/locales/index.js';
import { encode } from '../media.mjs';
import { Pipeline } from '../pipeline.mjs';
import { CONTAINER_NAMES, FPS, QUALITIES, QUALITY, THEMES } from '../plan.js';
import { FRAMES_MAX, fingerprint, hash, pictureKey, prune } from './cache.mjs';
import { SceneError } from './director.mjs';
import { LENGTHS, PLATFORMS, RESOLUTIONS, VIEWPORTS, cues, fileName, timeline } from './plan.js';
import { record } from './record.mjs';
import { STORYBOARDS, scenes as allScenes, storyboard } from './scenes.js';
import { buildSite, serveSite } from './stage.mjs';

const at = (p) => fileURLToPath(new URL(p, import.meta.url));

/** Every option of an app demo, with its default. `scenes`: scene ids, comma-separated (a custom cut), or empty. */
export const APP_DEFAULTS = {
  lang: 'en', format: '16:10', length: 30, theme: 'light', fps: 60, res: '1080p', quality: 'high', container: 'mp4',
  sfx: true, music: 'synth', platform: 'mac', keys: false, zoom: true, scenes: '',
};
/** The draft the studio plays: small and quick, the same timeline. */
export const DRAFT = { res: '720p', fps: 30, quality: 'draft', container: 'mp4' };
/** How many Chromes record at once: one per processor core, at most 6, and 2 GB of memory for each. */
export const appJobs = () => Math.max(1, Math.min(6, cpus().length, Math.floor(totalmem() / 2 ** 31)));
/** How many drafts the cache keeps (the newest). */
const DRAFTS_KEPT = 40;

/** The options, checked and completed with the defaults; throws on a value it does not know. */
export function appOptions(input = {}) {
  const o = { ...APP_DEFAULTS, ...Object.fromEntries(Object.entries(input).filter(([k, v]) => k in APP_DEFAULTS && v !== undefined && v !== null)) };
  o.length = +o.length; o.fps = +o.fps;
  for (const b of ['sfx', 'keys', 'zoom']) o[b] = o[b] === true || o[b] === 'true' || o[b] === '1' || o[b] === 1;
  const check = (k, list) => { if (!list.map(String).includes(String(o[k]))) throw new Error(`Unknown ${k} "${o[k]}": use ${list.join(', ')}`); };
  check('lang', LANGUAGES.map((l) => l.code)); check('format', Object.keys(VIEWPORTS)); check('length', LENGTHS); check('theme', THEMES);
  check('fps', FPS); check('res', Object.keys(RESOLUTIONS)); check('quality', QUALITIES); check('container', Object.keys(CONTAINER_NAMES));
  check('platform', PLATFORMS);
  if (typeof o.scenes !== 'string') throw new Error('Unknown scenes');
  o.scenes = o.scenes.split(',').map((s) => s.trim()).filter(Boolean).join(',');
  const known = Object.keys(allScenes());
  for (const id of o.scenes ? o.scenes.split(',') : []) if (!known.includes(id)) throw new Error(`Unknown scene "${id}": use ${known.join(', ')}`);
  if (typeof o.music !== 'string' || !o.music) throw new Error('Unknown music');
  return o;
}

/** The app's own translations (app/src/i18n/locales/<lang>.ts), read as data: the labels the scenes look for. */
const dicts = new Map();
export function appStrings(lang) {
  if (!dicts.has(lang)) {
    let d = {};
    if (lang !== 'en') {
      const src = readFileSync(at(`../../app/src/i18n/locales/${lang}.ts`), 'utf8');
      const m = /=\s*(\{[\s\S]*\});\s*export default/.exec(src);
      if (!m) throw new Error(`Cannot read the app's ${lang} strings`);
      d = JSON.parse(m[1].replace(/,\s*\}$/, '}'));
    }
    dicts.set(lang, d);
  }
  return dicts.get(lang);
}
export function appTranslator(lang) {
  const d = appStrings(lang);
  return (s) => d[s] ?? s;
}

export class AppPipeline extends Pipeline {
  /** As the promo's Pipeline; `base` serves the promo folder (for the music page). */
  constructor(args) {
    super({ jobs: appJobs(), ...args });
    this.site = null;
    this.drafts = new Map();
  }

  dispose() {
    this.site?.then((s) => s.stop()).catch(() => {});
    super.dispose();
  }

  /** The app's page, built once (the app's web build, the samples) and served on 127.0.0.1. Returns its URL. */
  async siteBase({ log = () => {} } = {}) {
    this.site ??= (async () => serveSite(buildSite(join(this.work, 'site'), { log })))();
    return (await this.site).base;
  }

  /** Where the frames and drafts are kept between runs (next to the ElevenLabs cache: promo/.cache/). */
  get cacheDir() { return this.eleven?.cache ? join(this.eleven.cache, 'app-demo') : null; }

  /** What draws the frames (cache.fingerprint), worked out once: the site is built once per run too. */
  get print() { return (this._print ??= fingerprint()); }

  /**
   * What a draft's sound is made of, as a key: its cues, the effect and music files it would use (the cache's, by
   * name: a name is a hash of the request), and the code that makes the music and mixes it. The same key, the same sound.
   */
  async soundKey(o, plan) {
    const cueList = await this.cues(o, plan), names = [...new Set(cueList.map((c) => c[1]))];
    const name = (p) => p.then((f) => (f ? basename(f) : null)).catch(() => null);
    const effects = await Promise.all(names.map((n) => name(this.eleven.effect(n, { offline: true }))));
    const music = o.music === 'eleven' ? await name(this.eleven.music(plan.length, { offline: true })) : o.music;
    return hash([cueList, effects, music, this.soundCode, hash(readFileSync(at('../pipeline.mjs')))]);
  }

  /** The app demo's music is lib/music.js in its own page. */
  musicSources() { return ['./lib/music.js', './app-demo/music.html']; }

  /** The scenes of a video and its timeline (nothing to speak: the timeline is known at once). `without`: scenes left out. */
  async prepare(o, { without = [] } = {}) {
    const only = (o.scenes ? o.scenes.split(',') : STORYBOARDS[o.length].split(' ')).filter((id) => !without.includes(id));
    const list = storyboard(o.length, { lang: o.lang, theme: o.theme, ui: appTranslator(o.lang) }, { only });
    const plan = timeline({ scenes: list, fps: o.fps, length: o.length });
    return { plan, lines: plan.scenes.map(() => ''), voices: [], missing: [], warnings: [] };
  }

  /** The music page (music.html) with the timeline injected (Pipeline.synth renders the music in it). */
  async open(o, plan) {
    const page = await launch({ width: 320, height: 240, scale: 1, port: 0, gpu: false });
    try {
      // the music lifts into its close for the last seconds, as the promo's does into its call to action
      const end = Math.max(plan.scenes.at(-1).start + 1, plan.length - 2.4);
      const score = { ...plan, scenes: [...plan.scenes.map((s) => ({ id: s.id, start: s.start, dur: s.dur })), { id: 'end', start: end, dur: plan.length - end }] };
      await page.send('Page.addScriptToEvaluateOnNewDocument', { source: `window.__PLAN__ = ${JSON.stringify(score)};` });
      await page.goto(`${this.base}/app-demo/music.html`, 100);
      for (let i = 0; !(await page.eval('!!window.__promo?.ready').catch(() => false)); i++) {
        if (i > 200) throw new Error('The music page did not get ready in 20 s');
        await sleep(100);
      }
      return page;
    } catch (e) {
      await page.close();
      throw e;
    }
  }

  /** The sound cues of a timeline: [seconds, effect, gain]. */
  async cues(o, plan) { return o.sfx ? cues(plan) : []; }

  /**
   * One video. `onProgress({ phase: setup|sound|frames|encoding, done, total })`; `signal` cancels it. `draft`: the
   * studio's quick preview (DRAFT), kept in the work folder by its options. A scene that cannot play on the app (its
   * UI changed) is left out, and `problems` says so. Returns { file, plan, problems, errors (the page's script errors
   * while recording), skipped (the scenes left out) }.
   */
  async video(o, { onProgress = () => {}, signal, draft = false } = {}) {
    if (draft) o = { ...o, ...DRAFT };
    const key = draft ? hash(o) : null;
    if (draft && this.drafts.has(key) && existsSync(this.drafts.get(key).file)) return this.drafts.get(key);
    onProgress({ phase: 'setup' });
    const cache = this.cacheDir;
    const first = await this.prepare(o);
    signal?.throwIfAborted();
    // a draft made before (by an earlier run of the studio) for the same setup, code and sound
    const kept = draft && cache ? join(cache, 'drafts', `draft-${hash([o, this.print, await this.soundKey(o, first.plan)])}.mp4`) : null;
    if (kept && existsSync(kept)) {
      let note = {};
      try { note = JSON.parse(readFileSync(`${kept}.json`, 'utf8')); } catch { /* no note: no problems */ }
      const now = new Date();
      utimesSync(kept, now, now);
      const r = { file: kept, plan: first.plan, problems: note.problems ?? [], errors: note.errors ?? [], skipped: [] };
      this.drafts.set(key, r);
      return r;
    }
    const { plan, skipped, value } = await this.withoutBroken(o, (plan) => this.take(o, plan, { onProgress, signal, draft }), signal);
    const { dir, audio, errors } = value;
    try {
      onProgress({ phase: 'encoding' });
      const out = draft ? join(this.work, 'drafts') : this.out;
      mkdirSync(out, { recursive: true });
      const file = join(out, draft ? `draft-${key}.mp4` : fileName(o));
      await encode({ frames: join(dir, 'f%05d.jpg'), fps: plan.fps, audio: audio.file, container: o.container, quality: o.quality, out: file, signal });
      const problems = [
        ...skipped.map((s) => `Scene "${s.scene}" was left out, the app no longer matches it: ${s.message}`),
        ...audio.problems, ...errors.slice(0, 3).map((e) => `The app reported: ${String(e).split('\n')[0]}`),
      ];
      const r = { file, plan, problems, errors, skipped: skipped.map((s) => s.scene) };
      if (skipped.length) return r; // not kept: the next time tries every scene again
      if (kept) {
        mkdirSync(join(cache, 'drafts'), { recursive: true });
        copyFileSync(file, kept);
        writeFileSync(`${kept}.json`, JSON.stringify({ problems, errors }));
        pruneDrafts(join(cache, 'drafts'));
        r.file = kept;
      }
      if (draft) this.drafts.set(key, r);
      return r;
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }

  /**
   * Does `fn(plan)` for a video's timeline; when a scene cannot play, again without it, until the rest plays. Returns
   * { plan, value (fn's), skipped: [{ scene, message }] }.
   */
  async withoutBroken(o, fn, signal) {
    const skipped = [];
    for (;;) {
      const { plan } = await this.prepare(o, { without: skipped.map((s) => s.scene) });
      try { return { plan, value: await fn(plan), skipped }; } catch (e) {
        if (!(e instanceof SceneError) || signal?.aborted) throw e;
        if (plan.scenes.length === 1) throw skipped.length ? new Error([...skipped, e].map((s) => s.message).join('; ')) : e;
        console.warn(`${e.message}: going on without this scene`);
        skipped.push({ scene: e.scene, message: e.message });
      }
    }
  }

  /** The frames (a folder of JPEGs) and the soundtrack of a timeline, made at the same time. */
  async take(o, plan, { onProgress, signal, draft }) {
    const jpeg = QUALITY[o.quality].jpeg, cache = this.cacheDir;
    const dir = mkdtempSync(join(this.work, 'app-frames-'));
    let ok = false;
    try {
      const sound = this.cues(o, plan).then((cues) => this.soundtrack(o, { plan, voices: [], cues, offline: draft || !this.eleven.key }));
      sound.catch(() => {}); // awaited below; when the frames fail first, that is the error
      const { frames, errors } = await record({
        o, plan, base: () => this.siteBase(), gpu: this.gpu, quality: jpeg, jobs: this.jobs, signal,
        cache: cache ? { dir: join(cache, 'frames'), picture: pictureKey(o, jpeg, this.print) } : null,
        onFrame: (f, data) => writeFileSync(join(dir, `f${String(f).padStart(5, '0')}.jpg`), Buffer.from(data, 'base64')),
        onProgress: (done, total) => onProgress({ phase: 'frames', done, total }),
      });
      if (cache) prune(join(cache, 'frames'), FRAMES_MAX);
      if (frames < plan.frames) throw new Error(`Only ${frames} of ${plan.frames} frames were recorded`);
      onProgress({ phase: 'sound' });
      const audio = await sound;
      signal?.throwIfAborted();
      ok = true;
      return { dir, audio, errors };
    } finally { if (!ok) rmSync(dir, { recursive: true, force: true }); }
  }

  /** Plays a video's scenes without recording anything (some seconds): the scenes that cannot play, and the page's errors. */
  async rehearse(o, { signal } = {}) {
    o = { ...o, fps: Math.min(o.fps, 24) };
    const { value, skipped } = await this.withoutBroken(o, (plan) => record({ o, plan, base: () => this.siteBase(), gpu: this.gpu, only: [], signal }), signal);
    return { skipped, errors: value.errors };
  }

  /** One frame as a JPEG, at `t` seconds: the timeline is played off camera up to there. */
  async still(o, t) {
    const { value: last } = await this.withoutBroken(o, async (plan) => {
      let data = null;
      await record({ o, plan, base: () => this.siteBase(), gpu: this.gpu, quality: 100, only: [Math.max(0, Math.min(plan.frames - 1, Math.round(+t * o.fps)))], onFrame: (_, d) => { data = d; } });
      return data;
    });
    const file = join(this.out, fileName(o).replace(/\.\w+$/, `@${(+t).toFixed(2)}s.jpg`));
    writeFileSync(file, Buffer.from(last, 'base64'));
    return file;
  }
}

/** Keeps the newest drafts (and their notes) in the cache, by when they were last used. */
function pruneDrafts(dir) {
  const files = readdirSync(dir).filter((n) => n.endsWith('.mp4')).map((n) => ({ n, t: statSync(join(dir, n)).mtimeMs })).sort((a, b) => b.t - a.t);
  for (const { n } of files.slice(DRAFTS_KEPT)) { rmSync(join(dir, n), { force: true }); rmSync(join(dir, `${n}.json`), { force: true }); }
}
