// The render pipeline, shared by the command line (render.mjs) and the studio (studio.mjs):
// lines -> voice-over -> timeline -> sound cues -> soundtrack -> frames -> video.
import { createHash } from 'node:crypto';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, renameSync, rmSync, statSync, utimesSync, writeFileSync } from 'node:fs';
import { cpus, tmpdir } from 'node:os';
import { join } from 'node:path';
import { launch, sleep } from '../scripts/screenshots/cdp.mjs';
import { LANGUAGES } from '../site/public/locales/index.js';
import { DEFAULT_VOICE, SFX, modelFor } from './eleven.mjs';
import { MUSIC_VERSION } from './lib/music.js';
import { QUALITY, encode, mix } from './media.mjs';
import { CONTAINER_NAMES, COVERS, CTAS, FORMATS, FPS, LENGTHS, QUALITIES, RESOLUTIONS, THEMES, coverFrame, coverFrames, estimateSpeech, fileName, fill, num, storyboard, subtitles, timeline, typingText } from './plan.js';

export const defaultJobs = () => Math.max(1, Math.min(6, Math.floor(cpus().length / 2)));

/** Every option of a video, with its default. */
export const DEFAULTS = {
  lang: 'en', format: '16:9', length: 30, theme: 'light', cta: 'download', fps: 30, res: '1080p', quality: 'high', container: 'mp4',
  voice: true, voiceId: process.env.ELEVENLABS_VOICE_ID || DEFAULT_VOICE, model: null, sfx: true, music: 'synth', subs: false, cover: 'end',
  // the typing demo's text, right after the intro: none when empty
  typing: '',
};

/** The options, checked and completed with the defaults; throws on a value it does not know. */
export function options(input = {}) {
  const o = { ...DEFAULTS, ...Object.fromEntries(Object.entries(input).filter(([, v]) => v !== undefined && v !== null && v !== '')) };
  o.length = +o.length; o.fps = +o.fps;
  for (const b of ['voice', 'sfx', 'subs']) o[b] = o[b] === true || o[b] === 'true' || o[b] === '1' || o[b] === 1;
  const check = (k, list) => { if (!list.map(String).includes(String(o[k]))) throw new Error(`Unknown ${k} "${o[k]}": use ${list.join(', ')}`); };
  check('lang', LANGUAGES.map((l) => l.code)); check('format', Object.keys(FORMATS)); check('length', LENGTHS); check('theme', THEMES); check('cta', CTAS);
  check('fps', FPS); check('res', Object.keys(RESOLUTIONS)); check('quality', QUALITIES); check('container', Object.keys(CONTAINER_NAMES));
  if (typeof o.typing !== 'string') throw new Error('Unknown typing text');
  o.typing = typingText(o.typing);
  if (!/^[\w-]{1,64}$/.test(o.voiceId)) throw new Error('Unknown voice id');
  if (o.model !== null && !/^[\w.-]{1,64}$/.test(o.model)) throw new Error('Unknown model');
  if (!COVERS.includes(String(o.cover))) {
    const at = typeof o.cover === 'string' && o.cover.trim() !== '' ? +o.cover : typeof o.cover === 'number' ? o.cover : NaN;
    if (!(at >= 0 && at <= Math.max(...LENGTHS))) throw new Error(`Unknown cover "${o.cover}": use ${COVERS.join(', ')} or a time in seconds`);
    o.cover = at;
  }
  return o;
}

let nextPort = 9400 + Math.floor(Math.random() * 400);
const hash = (v) => createHash('sha256').update(JSON.stringify(v)).digest('hex').slice(0, 16);

export class Pipeline {
  /** `base`: the URL that serves the page (ROOTS); `out`: where videos go; `eleven`: an ElevenLabs client. */
  constructor({ eleven, base, out, jobs = defaultJobs(), gpu = true }) {
    Object.assign(this, { eleven, base, out, jobs, gpu, dicts: new Map(), cueCache: new Map() });
    this.work = mkdtempSync(join(tmpdir(), 'sc-promo-'));
    mkdirSync(out, { recursive: true });
  }

  /** Removes the temporary files (frames…). */
  dispose() { rmSync(this.work, { recursive: true, force: true }); }

  /**
   * Where the music and the soundtracks are kept between runs: promo/.cache/sound/ (next to the ElevenLabs files),
   * else the run's work folder. The synthesised music takes a while to render (over a minute for 90 s here).
   */
  get soundDir() {
    const dir = this.eleven?.cache ? join(this.eleven.cache, 'sound') : this.work;
    mkdirSync(dir, { recursive: true });
    return dir;
  }

  /** The files the synthesised music is made by (a change of one makes it again). */
  musicSources() { return ['./lib/music.js', './main.js']; }

  /** The code that makes the music and mixes the soundtrack, as a key. */
  get soundCode() {
    return (this._soundCode ??= hash([MUSIC_VERSION, this.constructor.name, [...this.musicSources(), './media.mjs'].map((f) => hash(readFileSync(new URL(f, import.meta.url))))]));
  }

  /** A kept sound file, used now (the last to go when the folder is full). */
  keep(file) {
    const now = new Date();
    utimesSync(file, now, now);
    keepUnder(this.soundDir, SOUND_MAX);
    return file;
  }

  /** t() in Node: the promo's texts, then the site's, then English. */
  async translator(lang) {
    if (!this.dicts.has(lang)) {
      const load = async (p) => (lang === 'en' ? {} : (await import(p)).default);
      this.dicts.set(lang, { ...(await load(`../site/public/locales/${lang}.js`)), ...(await load(`./locales/${lang}.js`)) });
    }
    const d = this.dicts.get(lang);
    return (s, vars) => fill(d[s] ?? s, vars);
  }

  /** The spoken line of each scene, translated. */
  async lines({ lang, length, cta, typing }) {
    const t = await this.translator(lang);
    return storyboard(length, { cta, typing }).map((s) => (s.line ? t(s.line, { count: num(LANGUAGES.length, lang) }) : ''));
  }

  /**
   * The voice-over (spoken now, or only from the cache with `offline`) and the timeline it makes. Lines that are not
   * spoken yet get an estimated length; a scene without a line (the typing demo) has none. Returns { plan, lines,
   * voices (null where missing or silent), missing (lines) }.
   */
  async prepare(o, { offline = false, onProgress = () => {} } = {}) {
    const scenes = storyboard(o.length, { cta: o.cta, typing: o.typing });
    const lines = await this.lines(o);
    const voices = [];
    if (o.voice) {
      for (const [i, text] of lines.entries()) {
        onProgress({ phase: 'voice', done: i, total: lines.length });
        if (!text) { voices.push(null); continue; }
        voices.push(await this.eleven.speak(text, { lang: o.lang, voice: o.voiceId, model: o.model ?? modelFor(o.lang), offline }));
      }
    }
    const speech = o.voice ? lines.map((l, i) => (l ? voices[i]?.dur ?? estimateSpeech(l, o.lang) : 0)) : [];
    const plan = timeline({ length: o.length, scenes, speech, fps: o.fps });
    return { plan, lines, voices, missing: o.voice ? lines.filter((l, i) => l && !voices[i]) : [] };
  }

  /** The page in a fresh headless Chrome, with the timeline injected, ready to seek. */
  async open(o, plan, { scale = RESOLUTIONS[o.res] } = {}) {
    const { w, h } = FORMATS[o.format];
    const page = await launch({ width: w, height: h, scale, port: nextPort++, gpu: this.gpu });
    try {
      await page.send('Page.addScriptToEvaluateOnNewDocument', { source: `window.__PLAN__ = ${JSON.stringify(plan)};` });
      const q = new URLSearchParams({ lang: o.lang, format: o.format, length: o.length, theme: o.theme, cta: o.cta, fps: o.fps, ...(o.subs ? { subs: 1 } : {}), ...(o.typing ? { typing: o.typing } : {}) });
      await page.goto(`${this.base}/index.html?${q}`, 200);
      for (let i = 0; ; i++) {
        const state = await page.eval('window.__promo ? (window.__promo.error ?? "ready") : ""').catch(() => '');
        if (state === 'ready') return page;
        if (state) throw new Error(`The page failed: ${state}`);
        if (i > 300) throw new Error('The page did not get ready in 30 s');
        await sleep(100);
      }
    } catch (e) {
      await page.close();
      throw e;
    }
  }

  /** The sound cues of a timeline: [seconds, effect, gain]. */
  async cues(o, plan) {
    const key = hash([plan, o.lang, o.cta]);
    if (!this.cueCache.has(key)) {
      const page = await this.open({ ...o, format: '16:9', subs: false }, plan, { scale: 0.25 });
      try { this.cueCache.set(key, await page.eval('window.__promo.cues()')); } finally { await page.close(); }
    }
    return this.cueCache.get(key);
  }

  /**
   * The synthesised music of a timeline (lib/music.js) as a WAV, made in the page: free, and the same every time, so
   * it is kept by its timeline for the session.
   */
  async synth(o, plan) {
    const file = join(this.soundDir, `synth-${hash([this.soundCode, plan.length, plan.scenes.map((s) => [s.id, s.start, s.dur])])}.wav`);
    if (existsSync(file)) return this.keep(file);
    const page = await this.open({ ...o, format: '16:9', subs: false }, plan, { scale: 0.25 });
    try {
      const size = await page.eval('window.__promo.music()'), CHUNK = 1 << 21, parts = [];
      for (let at = 0; at < size; at += CHUNK) parts.push(Buffer.from(await page.eval(`window.__promo.musicChunk(${at}, ${CHUNK})`), 'base64'));
      writeFileSync(`${file}.part`, Buffer.concat(parts));
      renameSync(`${file}.part`, file); // whole or not at all: a run stopped halfway leaves no broken file
    } finally { await page.close(); }
    return this.keep(file);
  }

  /**
   * The soundtrack (WAV) of a timeline: the same for every format and theme, so it is made once. `offline`: use only
   * what the cache already has. Returns { file, problems (what ElevenLabs refused, in sentences), missing (with
   * `offline`: { effects: how many, music: whether it is not made yet }) }. A refused effect or music does not stop
   * the soundtrack: it is made without them, and `problems` says why.
   */
  async soundtrack(o, { plan, voices, cues, offline = false }) {
    const effects = [], problems = [], missing = { effects: 0, music: false };
    const warn = (what) => (e) => { problems.push(`No ${what}: ${e.message}`); console.warn(`no ${what}: ${e.message}`); return null; };
    if (o.sfx) {
      const files = {};
      for (const [at, name, gain] of cues) {
        if (!SFX[name]) continue;
        if (!(name in files)) {
          files[name] = await this.eleven.effect(name, { offline }).catch(warn(`"${name}" effect`));
          if (!files[name] && offline) missing.effects++;
        }
        if (files[name]) effects.push({ at, gain, file: files[name] });
      }
    }
    let music = null;
    if (o.music === 'synth') music = await this.synth(o, plan);
    else if (o.music === 'eleven') {
      music = await this.eleven.music(plan.length, { offline }).catch(warn('music'));
      if (!music && offline) missing.music = true;
    } else if (o.music !== 'none') music = o.music;
    const parts = { length: plan.length, voices: voices.flatMap((v, i) => (v ? [{ file: v.file, start: plan.scenes[i].speech.start }] : [])), tempo: plan.tempo, effects, music };
    const out = join(this.soundDir, `sound-${hash([this.soundCode, parts])}.wav`);
    if (!existsSync(out)) {
      await mix({ ...parts, out: `${out}.part.wav` });
      renameSync(`${out}.part.wav`, out);
    }
    return { file: this.keep(out), problems, missing };
  }

  /**
   * One video. `onProgress({ phase: voice|sound|frames|encoding, done, total })`; `signal` cancels it.
   * With a cover, the video opens on that frame for COVER seconds, in silence, and the rest follows. Returns { file,
   * srt (the subtitles, next to the video, in step with it), lead (seconds before the timeline starts: the cover),
   * plan, problems (see soundtrack) }.
   */
  async video(o, { onProgress = () => {}, signal } = {}) {
    const { plan, lines, voices } = await this.prepare(o, { onProgress });
    signal?.throwIfAborted();
    onProgress({ phase: 'sound' });
    const { file: audio, problems } = await this.soundtrack(o, { plan, voices, cues: await this.cues(o, plan) });
    signal?.throwIfAborted();
    const dir = mkdtempSync(join(this.work, 'frames-'));
    const name = (f) => join(dir, `f${String(f).padStart(5, '0')}.jpg`);
    // the cover's frames come first: the timeline's frames are numbered after them
    const cover = coverFrame(plan, o.cover), lead = cover === null ? 0 : coverFrames(plan.fps);
    try {
      let done = 0;
      const k = Math.max(1, Math.min(this.jobs, Math.ceil(plan.frames / 60))), chunk = Math.ceil(plan.frames / k), { jpeg } = QUALITY[o.quality];
      onProgress({ phase: 'frames', done, total: plan.frames });
      const workers = await Promise.allSettled(Array.from({ length: k }, async (_, i) => {
        const page = await this.open(o, plan);
        try {
          for (let f = i * chunk; f < Math.min(plan.frames, (i + 1) * chunk); f++) {
            signal?.throwIfAborted();
            await page.eval(`window.__promo.seek(${f / plan.fps})`);
            const r = await page.send('Page.captureScreenshot', { format: 'jpeg', quality: jpeg, optimizeForSpeed: true });
            writeFileSync(name(lead + f), Buffer.from(r.data, 'base64'));
            onProgress({ phase: 'frames', done: ++done, total: plan.frames });
          }
        } finally { await page.close(); }
      }));
      const failed = workers.find((w) => w.status === 'rejected');
      if (failed) throw failed.reason;
      for (let f = 0; f < lead; f++) copyFileSync(name(lead + cover), name(f));
      onProgress({ phase: 'encoding' });
      const file = join(this.out, fileName(o));
      await encode({ frames: join(dir, 'f%05d.jpg'), fps: plan.fps, audio, delay: lead / plan.fps, container: o.container, quality: o.quality, out: file, signal });
      const srt = file.replace(/\.\w+$/, '.srt');
      writeFileSync(srt, subtitles(plan, lines, lead / plan.fps));
      return { file, srt, lead: lead / plan.fps, plan, problems };
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }

  /** One frame as a PNG, at `t` seconds. */
  async still(o, t, { plan } = {}) {
    plan ??= (await this.prepare(o, { offline: true })).plan;
    const page = await this.open(o, plan);
    try {
      await page.eval(`window.__promo.seek(${+t})`);
      const file = join(this.out, fileName(o).replace(/\.\w+$/, `@${(+t).toFixed(2)}s.png`));
      await page.shot(file);
      return file;
    } finally { await page.close(); }
  }
}

/** The size the kept sound files stay under (1 GB): the least recently used go first. */
const SOUND_MAX = 2 ** 30;
function keepUnder(dir, max) {
  const files = readdirSync(dir).filter((n) => n.endsWith('.wav') && !n.includes('.part')).map((n) => { const s = statSync(join(dir, n)); return { n, bytes: s.size, used: s.mtimeMs }; });
  let total = files.reduce((t, f) => t + f.bytes, 0);
  for (const f of files.sort((a, b) => a.used - b.used)) {
    if (total <= max) break;
    rmSync(join(dir, f.n), { force: true });
    total -= f.bytes;
  }
}
