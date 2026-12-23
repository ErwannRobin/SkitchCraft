#!/usr/bin/env node
// The promo studio: `make promo-studio`, then open the printed URL. A page to preview the video with its real
// voice-over, pick every option, and export: the videos are rendered here, on this computer (pipeline.mjs), queued,
// and downloaded from the page. Listens on 127.0.0.1 only; the ElevenLabs key stays in this process.
import { createReadStream, existsSync, readFileSync, statSync } from 'node:fs';
import { createServer } from 'node:http';
import { basename, extname, join, normalize, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { LANGUAGES } from '../site/public/locales/index.js';
import { ElevenLabs, modelFor } from './eleven.mjs';
import { DEFAULTS, Pipeline, defaultJobs, options } from './pipeline.mjs';
import { CONTAINER_NAMES, CTAS, FORMATS, FPS, LENGTHS, QUALITIES, RESOLUTIONS, SCENES, THEMES, fileName } from './plan.js';
import { APP_DEFAULTS, AppPipeline, DRAFT, appOptions } from './app-demo/pipeline.mjs';
import { LENGTHS as APP_LENGTHS, PLATFORMS, RESOLUTIONS as APP_RESOLUTIONS, VIEWPORTS, fileName as appFileName, pixels } from './app-demo/plan.js';
import { STORYBOARDS, scenes as appScenes } from './app-demo/scenes.js';

const at = (p) => fileURLToPath(new URL(p, import.meta.url));
/** The music the studio offers: none, synthesised in the page (free), or made by ElevenLabs (paid plans). */
const MUSIC = ['none', 'synth', 'eleven'];
/** What the page needs, by URL prefix: the site's modules and pictures, the sample marks, the promo itself. */
export const ROOTS = { 'site/': at('../site/public'), 'scripts/': at('../scripts'), '': at('.') };

const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.jpg': 'image/jpeg',
  '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.mp4': 'video/mp4', '.webm': 'video/webm', '.mov': 'video/quicktime', '.wav': 'audio/wav', '.srt': 'text/plain; charset=utf-8' };

/** A file, with byte ranges (the video player seeks with them). */
function sendFile(req, res, file, { download = false } = {}) {
  const size = statSync(file).size, type = TYPES[extname(file)] ?? 'application/octet-stream';
  const headers = { 'content-type': type, 'accept-ranges': 'bytes', 'cache-control': 'no-store', ...(download ? { 'content-disposition': `attachment; filename="${basename(file)}"` } : {}) };
  const m = /bytes=(\d*)-(\d*)/.exec(req.headers.range ?? '');
  if (m) {
    const start = m[1] ? +m[1] : size - +m[2], end = m[1] && m[2] ? Math.min(+m[2], size - 1) : size - 1;
    res.writeHead(206, { ...headers, 'content-range': `bytes ${start}-${end}/${size}`, 'content-length': end - start + 1 });
    createReadStream(file, { start, end }).pipe(res);
  } else {
    res.writeHead(200, { ...headers, 'content-length': size });
    createReadStream(file).pipe(res);
  }
}

/** A path under `dir`, or null when it would leave it. */
function inside(dir, rel) {
  const p = normalize(join(dir, rel));
  return p === dir || p.startsWith(dir.endsWith(sep) ? dir : dir + sep) ? p : null;
}

const json = (res, code, body) => { res.writeHead(code, { 'content-type': 'application/json', 'cache-control': 'no-store' }); res.end(JSON.stringify(body)); };
const readBody = (req) => new Promise((resolve, reject) => {
  let body = '';
  req.on('data', (d) => { body += d; if (body.length > 2e6) { reject(new Error('Too large')); req.destroy(); } });
  req.on('end', () => { try { resolve(body ? JSON.parse(body) : {}); } catch { reject(new Error('Not JSON')); } });
});

export async function startStudio({ port = 0, out = at('./out'), cache = at('./.cache'), key = process.env.ELEVENLABS_API_KEY, api = process.env.ELEVENLABS_API_URL, jobs = defaultJobs(), gpu = true } = {}) {
  const eleven = new ElevenLabs({ key, cache, ...(api ? { api } : {}) });
  let pipeline = null, app = null, voices = null;
  /** The app demo's draft (the studio's preview of it): one at a time, the latest setup wins. */
  let draft = null;
  const jobsList = [];
  let running = false;

  /** The studio's options, with music limited to what the page offers (no files of this computer). */
  /** The app demo's options from the page: its music limited in the same way. */
  const appStudioOptions = (o = {}) => ({ ...o, music: o.music === undefined ? APP_DEFAULTS.music : MUSIC.includes(o.music) ? o.music : 'none' });
  const studioOptions = (o) => options({ ...o, music: o?.music === undefined ? DEFAULTS.music : MUSIC.includes(o.music) ? o.music : 'none' });

  async function pump() {
    if (running) return;
    const job = jobsList.find((j) => j.state === 'queued');
    if (!job) return;
    running = true;
    Object.assign(job, { state: 'running', started: Date.now() });
    try {
      const r = await (job.kind === 'app' ? app : pipeline).video(job.o, { signal: job.ctrl.signal, onProgress: (p) => Object.assign(job, { phase: p.phase, done: p.done ?? 0, total: p.total ?? 0 }) });
      Object.assign(job, { state: 'done', file: basename(r.file), srt: r.srt ? basename(r.srt) : null, problems: r.problems });
    } catch (e) {
      Object.assign(job, job.ctrl.signal.aborted ? { state: 'cancelled' } : { state: 'failed', error: e.message });
    } finally {
      job.finished = Date.now();
      running = false;
      pump();
    }
  }
  const publicJob = ({ ctrl, ...j }) => j;

  const routes = {
    'GET /api/config': () => ({
      key: !!key, voiceId: DEFAULTS.voiceId, languages: LANGUAGES, formats: FORMATS, lengths: LENGTHS, resolutions: Object.keys(RESOLUTIONS), fps: FPS, qualities: QUALITIES,
      containers: CONTAINER_NAMES, themes: THEMES, ctas: CTAS, scenes: Object.keys(SCENES), music: MUSIC, defaults: DEFAULTS, jobs,
      app: {
        defaults: APP_DEFAULTS, draft: DRAFT, lengths: APP_LENGTHS, platforms: PLATFORMS, scenes: Object.keys(appScenes()), storyboards: STORYBOARDS,
        formats: Object.fromEntries(Object.entries(VIEWPORTS).map(([k, v]) => [k, { ...v, sizes: Object.fromEntries(Object.keys(APP_RESOLUTIONS).map((r) => [r, pixels(k, r)])) }])),
        resolutions: Object.keys(APP_RESOLUTIONS),
      },
    }),
    'GET /api/voices': async () => {
      if (!voices) {
        try { voices = await eleven.voices(); } catch (e) { return { error: e.message }; }
      }
      return voices;
    },
    /** The timeline from the cache only (free), and what is missing. */
    'POST /api/plan': async (body) => plan(studioOptions(body), true),
    /** The same, speaking the missing lines first (spends ElevenLabs credits). */
    'POST /api/voice': async (body) => plan(studioOptions(body), false),
    /** The soundtrack of the timeline, for the player; `generate` also makes missing effects and music. */
    'POST /api/sound': async (body) => {
      const o = studioOptions(body.o), offline = !body.generate;
      const cues = Array.isArray(body.cues) ? body.cues.slice(0, 1000).filter((c) => Array.isArray(c) && Number.isFinite(c[0]) && typeof c[1] === 'string' && Number.isFinite(c[2])) : [];
      const { plan: p, voices: v } = await pipeline.prepare(o, { offline: true });
      const { file, problems, missing } = await pipeline.soundtrack(o, { plan: p, voices: v, cues, offline });
      return { url: `/api/sound/${basename(file)}`, problems, missing };
    },
    /** The app demo's timeline (no Chrome: known from its scenes). */
    'POST /api/app/plan': async (body) => ({ plan: (await app.prepare(appOptions(appStudioOptions(body)))).plan }),
    /**
     * The app demo's draft for a setup: started if needed (a draft of another setup still recording is stopped), then
     * where it is: { state: running|done|failed, done, total, url, error }. The page asks again until it is done.
     */
    'POST /api/app/draft': async (body) => {
      const o = appOptions(appStudioOptions(body)), key = JSON.stringify({ ...o, ...DRAFT }); // the export's settings do not change the draft
      if (draft?.key !== key || (body.retry && (draft.state === 'failed' || draft.skipped?.length))) {
        draft?.ctrl.abort();
        const d = draft = { key, state: 'running', phase: 'setup', done: 0, total: 0, ctrl: new AbortController() };
        app.video(o, { draft: true, signal: d.ctrl.signal, onProgress: (p) => Object.assign(d, { phase: p.phase, done: p.done ?? d.done, total: p.total ?? d.total }) })
          .then((r) => Object.assign(d, { state: 'done', url: `/api/app/drafts/${basename(r.file)}`, problems: r.problems, skipped: r.skipped, plan: r.plan }))
          .catch((e) => Object.assign(d, { state: d.ctrl.signal.aborted ? 'cancelled' : 'failed', error: e.message }));
      }
      const { ctrl, key: _, ...st } = draft;
      return st;
    },
    'POST /api/export': async (body) => {
      const kind = body?.video === 'app' ? 'app' : 'promo';
      const o = kind === 'app' ? appOptions(appStudioOptions(body)) : studioOptions(body);
      const job = { id: Math.random().toString(36).slice(2, 10), kind, o, name: kind === 'app' ? appFileName(o) : fileName(o), state: 'queued', phase: 'queued', done: 0, total: 0, created: Date.now(), ctrl: new AbortController() };
      jobsList.push(job);
      pump();
      return publicJob(job);
    },
    'GET /api/jobs': () => jobsList.map(publicJob),
    'POST /api/still': async (body) => {
      if (body.o?.video === 'app') {
        const o = appOptions(appStudioOptions(body.o));
        return { url: `/files/${basename(await app.still(o, Math.max(0, Math.min(o.length * 1.2, +body.t || 0))))}` };
      }
      const o = studioOptions(body.o), t = Math.max(0, Math.min(o.length + 20, +body.t || 0)); // the typing demo adds to the length
      return { url: `/files/${basename(await pipeline.still(o, t))}` };
    },
  };

  async function plan(o, offline) {
    if (!offline && !key) throw Object.assign(new Error('ELEVENLABS_API_KEY is not set: start the studio with it to make the voice-over.'), { code: 400 });
    const r = await pipeline.prepare(o, { offline });
    return { plan: r.plan, lines: r.lines, missing: r.missing.length, missingChars: r.missing.reduce((n, l) => n + [...l].length, 0), model: o.model ?? modelFor(o.lang) };
  }

  const server = createServer(async (req, res) => {
    const url = new URL(req.url, 'http://x');
    try {
      const route = routes[`${req.method} ${url.pathname}`];
      if (route) { json(res, 200, await route(req.method === 'POST' ? await readBody(req) : {})); return; }
      let m;
      if (req.method === 'POST' && (m = /^\/api\/jobs\/(\w+)\/(cancel|remove)$/.exec(url.pathname))) {
        const i = jobsList.findIndex((j) => j.id === m[1]);
        if (i < 0) { json(res, 404, { error: 'No such job' }); return; }
        const job = jobsList[i];
        if (m[2] === 'cancel') { if (job.state === 'queued') job.state = 'cancelled'; job.ctrl.abort(); } else if (job.state !== 'running') jobsList.splice(i, 1);
        json(res, 200, publicJob(job));
        return;
      }
      if ((m = /^\/api\/sound\/(sound-\w+\.wav)$/.exec(url.pathname))) {
        const file = inside(pipeline.soundDir, m[1]);
        if (file && existsSync(file)) { sendFile(req, res, file, { download: url.searchParams.has('download') }); return; }
      }
      if ((m = /^\/api\/app\/drafts\/(draft-\w+\.mp4)$/.exec(url.pathname))) {
        // kept in the cache between runs, else (no cache) in the run's work folder
        const file = [app.cacheDir && join(app.cacheDir, 'drafts'), join(app.work, 'drafts')].filter(Boolean).map((d) => inside(d, m[1])).find((f) => f && existsSync(f));
        if (file) { sendFile(req, res, file); return; }
      }
      if (url.pathname.startsWith('/files/')) {
        const file = inside(out, decodeURIComponent(url.pathname.slice(7)));
        if (file && existsSync(file) && statSync(file).isFile()) { sendFile(req, res, file, { download: url.searchParams.has('download') }); return; }
      }
      if (url.pathname === '/') { res.writeHead(302, { location: '/studio/' }); res.end(); return; }
      const path = decodeURIComponent(url.pathname).replace(/^\/+/, '');
      for (const [prefix, dir] of Object.entries(ROOTS)) {
        if (!path.startsWith(prefix)) continue;
        let file = inside(dir, path.slice(prefix.length));
        if (file && existsSync(file) && statSync(file).isDirectory()) file = join(file, 'index.html');
        if (file && existsSync(file)) { res.writeHead(200, { 'content-type': TYPES[extname(file)] ?? 'application/octet-stream', 'cache-control': 'no-store' }); res.end(readFileSync(file)); return; }
      }
      res.writeHead(404); res.end('Not found');
    } catch (e) {
      json(res, e.code === 400 || /^Unknown/.test(e.message) ? 400 : 500, { error: e.message });
    }
  });
  await new Promise((r) => server.listen(port, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  pipeline = new Pipeline({ eleven, base, out, jobs, gpu });
  app = new AppPipeline({ eleven, base, out, jobs, gpu });
  return {
    base, pipeline, app,
    async stop() {
      for (const j of jobsList) j.ctrl.abort();
      draft?.ctrl.abort();
      server.closeAllConnections?.();
      await new Promise((r) => server.close(r));
      pipeline.dispose();
      app.dispose();
    },
  };
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const { values: a } = parseArgs({ options: { port: { type: 'string', default: process.env.PORT ?? '4747' }, out: { type: 'string' }, cache: { type: 'string' }, software: { type: 'boolean' } } });
  const studio = await startStudio({ port: +a.port, gpu: !a.software, ...(a.out ? { out: a.out } : {}), ...(a.cache ? { cache: a.cache } : {}) });
  console.log(`SkitchCraft promo studio: ${studio.base}/studio/`);
  console.log(process.env.ELEVENLABS_API_KEY ? 'ElevenLabs key found: the voice-over, effects and music can be made.' : 'No ELEVENLABS_API_KEY: the preview and the exports have no voice-over (see promo/README.md).');
  console.log('Videos go to promo/out/. Ctrl+C to stop.');
  const stop = async () => { await studio.stop(); process.exit(0); };
  process.on('SIGINT', stop);
  process.on('SIGTERM', stop);
}
