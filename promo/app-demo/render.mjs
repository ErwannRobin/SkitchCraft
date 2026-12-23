#!/usr/bin/env node
// Renders app demo videos from the command line: `node promo/app-demo/render.mjs --lang all --format 9:16`.
// For one at a time with a preview: the promo studio (make promo-studio), "App demo". See promo/app-demo/README.md.
import { relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { serve } from '../../scripts/screenshots/cdp.mjs';
import { LANGUAGES } from '../../site/public/locales/index.js';
import { ElevenLabs } from '../eleven.mjs';
import { CONTAINER_NAMES, FPS, QUALITIES, THEMES } from '../plan.js';
import { ROOTS } from '../studio.mjs';
import { APP_DEFAULTS, AppPipeline, appJobs, appOptions } from './pipeline.mjs';
import { LENGTHS, RESOLUTIONS, VIEWPORTS, fileName } from './plan.js';
import { STORYBOARDS, scenes } from './scenes.js';

const here = (p) => fileURLToPath(new URL(p, import.meta.url));
const HELP = `Renders SkitchCraft app demo videos: the real app, used by a pointer, nothing else in the frame.

  node promo/app-demo/render.mjs [options]          (or: make app-demo ARGS="...")

  Several values, comma-separated, or "all", make one video per combination:
  --lang <codes|all>        ${LANGUAGES.map((l) => l.code).join(' ')} (default en)
  --format <ratios|all>     ${Object.entries(VIEWPORTS).map(([k, v]) => `${k} (${v.use})`).join('; ')} (default 16:10)
  --length <secs|all>       ${LENGTHS.join(' ')} (default 30)
  --theme <light|dark|both> (default light)

  --scenes <ids>            a custom cut instead of the length's storyboard: ${Object.keys(scenes()).join(' ')}
  --res <r>                 short side of the frame: ${Object.keys(RESOLUTIONS).join(' ')} (default 1080p)
  --fps <n>                 ${FPS.join(' ')} (default 60; the Mac App Store takes 30)
  --quality <q>             ${QUALITIES.join(' ')} (default high)
  --container <c>           ${Object.entries(CONTAINER_NAMES).map(([k, v]) => `${k} ${v}`).join('; ')} (default mp4)
  --pointer <mac|windows>   the pointer's look and the keys (⌘ or Ctrl) (default mac)
  --keys / --no-keys        show the shortcuts pressed in a badge (default off)
  --zoom / --no-zoom        the camera goes closer to the action, and back (default on)
  --sounds / --no-sounds    UI sounds (click, keys, typing), ElevenLabs effects from the cache, made when missing
                            (default: on when ELEVENLABS_API_KEY is set or the cache has them)
  --music <synth|none|eleven|file> music bed (default synth: made here, free)
  --jobs <n>                Chromes that record at the same time (default ${appJobs()} here)
  --software                draw with Chrome's software renderer instead of the GPU (slower)
  --out <dir>               output folder (default promo/out)
  --cache <dir>             ElevenLabs results already paid for (default promo/.cache)
  --still <seconds>         write one JPEG frame per video instead of the video
  --check                   play the scenes without recording: finds in seconds what no longer matches the app
  --dry-run                 print the timelines; no Chrome

  Storyboards: ${Object.entries(STORYBOARDS).map(([k, v]) => `${k} s: ${v}`).join('; ')}
`;

const { values: a } = parseArgs({
  options: {
    lang: { type: 'string', default: 'en' }, format: { type: 'string', default: APP_DEFAULTS.format }, length: { type: 'string', default: '30' }, theme: { type: 'string', default: 'light' },
    scenes: { type: 'string' }, res: { type: 'string' }, fps: { type: 'string' }, quality: { type: 'string' }, container: { type: 'string' }, pointer: { type: 'string' },
    zoom: { type: 'boolean' }, 'no-zoom': { type: 'boolean' }, jobs: { type: 'string' }, check: { type: 'boolean' },
    keys: { type: 'boolean' }, 'no-keys': { type: 'boolean' }, sounds: { type: 'boolean' }, 'no-sounds': { type: 'boolean' }, music: { type: 'string' },
    software: { type: 'boolean' }, out: { type: 'string', default: here('../out') }, cache: { type: 'string', default: here('../.cache') },
    still: { type: 'string' }, 'dry-run': { type: 'boolean' }, help: { type: 'boolean', short: 'h' },
  },
});
if (a.help) { console.log(HELP); process.exit(0); }

const key = process.env.ELEVENLABS_API_KEY;
const list = (v, all) => (v === 'all' || v === 'both' ? all : v.split(',').map((s) => s.trim()));
const base = { scenes: a.scenes, res: a.res, fps: a.fps, quality: a.quality, container: a.container, platform: a.pointer, keys: a['no-keys'] ? false : !!a.keys, zoom: !a['no-zoom'], sfx: a['no-sounds'] ? false : a.sounds ?? true, music: a.music };
const combos = [];
try {
  for (const lang of list(a.lang, LANGUAGES.map((l) => l.code))) for (const length of list(a.length, LENGTHS.map(String)))
    for (const format of list(a.format, Object.keys(VIEWPORTS))) for (const theme of list(a.theme, THEMES)) combos.push(appOptions({ ...base, lang, length, format, theme }));
} catch (e) { console.error(e.message); process.exit(2); }

const eleven = new ElevenLabs({ key, cache: a.cache, ...(process.env.ELEVENLABS_API_URL ? { api: process.env.ELEVENLABS_API_URL } : {}) });
const { base: url, stop } = await serve(ROOTS);
const pipeline = new AppPipeline({ eleven, base: url, out: a.out, gpu: !a.software, ...(+a.jobs > 0 ? { jobs: Math.floor(+a.jobs) } : {}) });
const fmt = (s) => s.toFixed(2).padStart(6);

try {
  if (a['dry-run']) {
    const seen = new Set();
    for (const o of combos) {
      const k = `${o.lang} ${o.length} ${o.format} ${o.scenes}`;
      if (seen.has(k)) continue;
      seen.add(k);
      const { plan, warnings } = await pipeline.prepare(o);
      console.log(`\n${o.lang} ${o.format} ${o.scenes ? `"${o.scenes}"` : `${o.length} s`}: ${plan.length.toFixed(1)} s, ${plan.frames} frames at ${o.fps} fps → ${fileName(o)}`);
      for (const w of warnings) console.log(`  ! ${w}`);
      for (const s of plan.scenes) console.log(`  ${fmt(s.start)}s  ${s.id.padEnd(9)} ${fmt(s.dur)}s  ${s.enter === 'cut' ? `cut, on ${s.needs}` : ''}`);
    }
  } else if (a.check) {
    for (const [i, o] of combos.entries()) {
      const t0 = Date.now(), { skipped, errors } = await pipeline.rehearse(o);
      console.log(`[${i + 1}/${combos.length}] ${o.lang} ${o.format} ${o.theme} ${o.scenes || `${o.length} s`}: ${skipped.length || errors.length ? 'problems' : 'every scene plays'} (${((Date.now() - t0) / 1000).toFixed(0)} s)`);
      for (const p of [...skipped.map((s) => s.message), ...errors]) console.log(`  ! ${p}`);
      if (skipped.length || errors.length) process.exitCode = 1;
    }
  } else {
    for (const [i, o] of combos.entries()) {
      const label = `[${i + 1}/${combos.length}] ${fileName(o)}`;
      if (a.still !== undefined) { console.log(`${label}  → ${relative(process.cwd(), await pipeline.still(o, +a.still))}`); continue; }
      const t0 = Date.now();
      let last = '';
      const { file, problems, skipped } = await pipeline.video(o, {
        onProgress: (p) => {
          const line = p.phase === 'frames' ? `frames ${Math.floor((100 * p.done) / (p.total || 1))}%` : p.phase === 'setup' ? 'building the app' : p.phase;
          if (line !== last) { last = line; process.stdout.write(`\r${label}  ${line}   `); }
        },
      });
      console.log(`\r${label}  done in ${((Date.now() - t0) / 1000).toFixed(0)}s → ${relative(process.cwd(), file)}`);
      for (const p of problems) console.log(`  ! ${p}`);
      if (skipped.length) process.exitCode = 1; // a video, but not all of it
    }
  }
} catch (e) {
  console.error(`\n${e.message}`);
  process.exitCode = 1;
} finally {
  stop();
  pipeline.dispose();
}
