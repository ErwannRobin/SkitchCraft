// The app demo's render pipeline, shared by its command line (render.mjs) and the promo studio: options -> scenes ->
// timeline -> sound cues -> soundtrack -> frames recorded from the real app -> video. It is the promo's pipeline
// (../pipeline.mjs) with another picture: the sound (effects, music, mix) and the encode are the same.
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { launch, sleep } from '../../scripts/screenshots/cdp.mjs';
import { LANGUAGES } from '../../site/public/locales/index.js';
import { encode } from '../media.mjs';
import { Pipeline } from '../pipeline.mjs';
import { CONTAINER_NAMES, FPS, QUALITIES, QUALITY, THEMES } from '../plan.js';
import { LENGTHS, PLATFORMS, RESOLUTIONS, VIEWPORTS, cues, fileName, timeline } from './plan.js';
import { record } from './record.mjs';
import { scenes as allScenes, storyboard } from './scenes.js';
import { buildSite, serveSite } from './stage.mjs';

const at = (p) => fileURLToPath(new URL(p, import.meta.url));
const hash = (v) => createHash('sha256').update(JSON.stringify(v)).digest('hex').slice(0, 16);
let nextPort = 9800 + Math.floor(Math.random() * 150);

/** Every option of an app demo, with its default. `scenes`: scene ids, comma-separated (a custom cut), or empty. */
export const APP_DEFAULTS = {
  lang: 'en', format: '16:10', length: 30, theme: 'light', fps: 30, res: '1080p', quality: 'high', container: 'mp4',
  sfx: true, music: 'synth', platform: 'mac', keys: false, scenes: '',
};
/** The draft the studio plays: small and quick, the same timeline. */
export const DRAFT = { res: '720p', fps: 24, quality: 'draft', container: 'mp4' };

/** The options, checked and completed with the defaults; throws on a value it does not know. */
export function appOptions(input = {}) {
  const o = { ...APP_DEFAULTS, ...Object.fromEntries(Object.entries(input).filter(([k, v]) => k in APP_DEFAULTS && v !== undefined && v !== null)) };
  o.length = +o.length; o.fps = +o.fps;
  for (const b of ['sfx', 'keys']) o[b] = o[b] === true || o[b] === 'true' || o[b] === '1' || o[b] === 1;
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
    super(args);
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

  /** The scenes of a video and its timeline (nothing to speak: the timeline is known at once). */
  async prepare(o) {
    const list = storyboard(o.length, { lang: o.lang, theme: o.theme, ui: appTranslator(o.lang) }, { only: o.scenes ? o.scenes.split(',') : null });
    const plan = timeline({ scenes: list, fps: o.fps, length: o.length });
    return { plan, lines: plan.scenes.map(() => ''), voices: [], missing: [], warnings: [] };
  }

  /** The music page (music.html) with the timeline injected (Pipeline.synth renders the music in it). */
  async open(o, plan) {
    const page = await launch({ width: 320, height: 240, scale: 1, port: nextPort++, gpu: false });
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
   * studio's quick preview (DRAFT), kept in the work folder by its options. Returns { file, plan, problems, errors
   * (the page's script errors while recording) }.
   */
  async video(o, { onProgress = () => {}, signal, draft = false } = {}) {
    if (draft) o = { ...o, ...DRAFT };
    const key = draft ? hash(o) : null;
    if (draft && this.drafts.has(key) && existsSync(this.drafts.get(key).file)) return this.drafts.get(key);
    onProgress({ phase: 'setup' });
    const base = await this.siteBase();
    const { plan, warnings } = await this.prepare(o);
    signal?.throwIfAborted();
    onProgress({ phase: 'sound' });
    const { file: audio, problems } = await this.soundtrack(o, { plan, voices: [], cues: await this.cues(o, plan), offline: draft || !this.eleven.key });
    signal?.throwIfAborted();
    const dir = mkdtempSync(join(this.work, 'app-frames-'));
    try {
      onProgress({ phase: 'frames', done: 0, total: plan.frames });
      const { frames, errors } = await record({
        o, plan, base, gpu: this.gpu, quality: QUALITY[o.quality].jpeg, signal,
        onFrame: (f, data) => writeFileSync(join(dir, `f${String(f).padStart(5, '0')}.jpg`), Buffer.from(data, 'base64')),
        onProgress: (done, total) => onProgress({ phase: 'frames', done, total }),
      });
      if (frames < plan.frames) throw new Error(`Only ${frames} of ${plan.frames} frames were recorded`);
      onProgress({ phase: 'encoding' });
      const out = draft ? join(this.work, 'drafts') : this.out;
      mkdirSync(out, { recursive: true });
      const file = join(out, draft ? `draft-${key}.mp4` : fileName(o));
      await encode({ frames: join(dir, 'f%05d.jpg'), fps: plan.fps, audio, container: o.container, quality: o.quality, out: file, signal });
      const r = { file, plan, problems: [...warnings, ...problems, ...errors.slice(0, 3).map((e) => `The app reported: ${String(e).split('\n')[0]}`)], errors };
      if (draft) this.drafts.set(key, r);
      return r;
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }

  /** One frame as a PNG, at `t` seconds: the timeline recorded up to there (it cannot be drawn on its own). */
  async still(o, t) {
    const { plan } = await this.prepare(o);
    const stop = Math.max(1, Math.min(plan.frames, Math.round(+t * o.fps) + 1)), ctrl = new AbortController();
    const short = { ...plan, frames: stop, scenes: plan.scenes.filter((s) => s.start * o.fps < stop) };
    let last = null;
    try {
      await record({ o, plan: short, base: await this.siteBase(), gpu: this.gpu, quality: 100, signal: ctrl.signal, onFrame: (f, data) => { last = data; if (f + 1 >= stop) ctrl.abort(); } });
    } catch (e) { if (!ctrl.signal.aborted) throw e; }
    const file = join(this.out, fileName(o).replace(/\.\w+$/, `@${(+t).toFixed(2)}s.jpg`));
    writeFileSync(file, Buffer.from(last, 'base64'));
    return file;
  }
}
