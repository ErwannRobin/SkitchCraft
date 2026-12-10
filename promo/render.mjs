#!/usr/bin/env node
// Renders promo videos from the command line, for batches: `node promo/render.mjs --lang all --format 9:16`.
// For one video at a time, with a preview, the studio is easier: `make promo-studio`. See promo/README.md or --help.
import { relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { serve } from '../scripts/screenshots/cdp.mjs';
import { LANGUAGES } from '../site/public/locales/index.js';
import { DEFAULT_VOICE, ElevenLabs } from './eleven.mjs';
import { Pipeline, defaultJobs, options } from './pipeline.mjs';
import { CONTAINER_NAMES, COVER, FORMATS, FPS, LENGTHS, QUALITIES, RESOLUTIONS, THEMES, coverFrame, fileName } from './plan.js';
import { ROOTS } from './studio.mjs';

const here = (p) => fileURLToPath(new URL(p, import.meta.url));
const HELP = `Renders SkitchCraft promo videos (for one at a time with a preview: make promo-studio).

  node promo/render.mjs [options]          (or: make promo ARGS="...")

  Several values, comma-separated, or "all", make one video per combination:
  --lang <codes|all>        ${LANGUAGES.map((l) => l.code).join(' ')} (default en)
  --format <ratios|all>     ${Object.entries(FORMATS).map(([k, f]) => `${k} (${f.w}x${f.h}, ${f.use})`).join('; ')} (default 16:9)
  --length <secs|all>       ${LENGTHS.join(' ')} (default 30)
  --theme <light|dark|both> (default light)

  --res <r>                 ${Object.keys(RESOLUTIONS).join(' ')} (default 1080p)
  --fps <n>                 ${FPS.join(' ')} (default 30)
  --quality <q>             ${QUALITIES.join(' ')} (default high)
  --container <c>           ${Object.entries(CONTAINER_NAMES).map(([k, v]) => `${k} ${v}`).join('; ')} (default mp4)
  --cta <beta|download>     closing call to action (default download)
  --subs                    burn the voice-over's subtitles into the picture
  --cover <end|none|secs>   open on a 1 s still of this frame, the preview X shows: the last frame (default), none,
                            or the frame at this time (s)
  --typing <text>           open, right after the intro, on the app's window typing this text letter by letter (at
                            most 140 letters); its time is added to the length
  --voice / --no-voice      ElevenLabs voice-over (default: on when ELEVENLABS_API_KEY is set)
  --voice-id <id>           ElevenLabs voice (default ELEVENLABS_VOICE_ID, else ${DEFAULT_VOICE})
  --model <id>              ElevenLabs model (default eleven_multilingual_v2; eleven_v3 for bn th vi)
  --sfx / --no-sfx          ElevenLabs sound effects (default: on when the key is set)
  --music <synth|none|eleven|file> music bed: synthesised in the page (default, free), none, made by ElevenLabs (paid plans), or an audio file
  --jobs <n>                Chrome instances drawing frames in parallel (default ${defaultJobs()})
  --software                draw with Chrome's software renderer instead of the GPU (slower)
  --out <dir>               output folder (default promo/out)
  --cache <dir>             ElevenLabs results already paid for (default promo/.cache)
  --still <seconds>         write one PNG frame per video instead of the video
  --dry-run                 print the timelines and lines; no Chrome, no API call
`;

const { values: a } = parseArgs({
  options: {
    lang: { type: 'string', default: 'en' }, format: { type: 'string', default: '16:9' }, length: { type: 'string', default: '30' }, theme: { type: 'string', default: 'light' },
    res: { type: 'string' }, fps: { type: 'string' }, quality: { type: 'string' }, container: { type: 'string' }, cta: { type: 'string' }, subs: { type: 'boolean' }, cover: { type: 'string' }, typing: { type: 'string' },
    voice: { type: 'boolean' }, 'no-voice': { type: 'boolean' }, 'voice-id': { type: 'string' }, model: { type: 'string' },
    sfx: { type: 'boolean' }, 'no-sfx': { type: 'boolean' }, music: { type: 'string' },
    jobs: { type: 'string' }, software: { type: 'boolean' }, out: { type: 'string', default: here('./out') }, cache: { type: 'string', default: here('./.cache') },
    still: { type: 'string' }, 'dry-run': { type: 'boolean' }, help: { type: 'boolean', short: 'h' },
  },
});
if (a.help) { console.log(HELP); process.exit(0); }

const key = process.env.ELEVENLABS_API_KEY;
const list = (v, all) => (v === 'all' || v === 'both' ? all : v.split(',').map((s) => s.trim()));
const voice = a['no-voice'] ? false : a.voice ?? (!!key || !!a['dry-run']);
if (!key && !a['no-voice'] && !a['dry-run']) console.warn(voice ? 'ELEVENLABS_API_KEY is not set: only lines already in the cache can be spoken.' : 'ELEVENLABS_API_KEY is not set: rendering without voice-over (see promo/README.md).');
const base = { res: a.res, fps: a.fps, quality: a.quality, container: a.container, cta: a.cta, subs: !!a.subs, cover: a.cover, typing: a.typing, voice, voiceId: a['voice-id'], model: a.model, sfx: a['no-sfx'] ? false : a.sfx ?? !!key, music: a.music };
const combos = [];
for (const lang of list(a.lang, LANGUAGES.map((l) => l.code))) for (const length of list(a.length, LENGTHS.map(String)))
  for (const format of list(a.format, Object.keys(FORMATS))) for (const theme of list(a.theme, THEMES)) combos.push(options({ ...base, lang, length, format, theme }));

const eleven = new ElevenLabs({ key, cache: a.cache, ...(process.env.ELEVENLABS_API_URL ? { api: process.env.ELEVENLABS_API_URL } : {}) });
const { base: url, stop } = await serve(ROOTS);
const pipeline = new Pipeline({ eleven, base: url, out: a.out, jobs: +(a.jobs ?? defaultJobs()), gpu: !a.software });

try {
  if (a['dry-run']) {
    const seen = new Set();
    for (const o of combos) {
      if (seen.has(`${o.lang}${o.length}`)) continue;
      seen.add(`${o.lang}${o.length}`);
      const { plan, lines } = await pipeline.prepare(o, { offline: true });
      console.log(`\n${o.lang} ${o.length}s${plan.tempo > 1 ? ` (lines at ${plan.tempo.toFixed(2)}x)` : ''}`);
      const cover = coverFrame(plan, o.cover);
      if (cover !== null) console.log(`  cover    ${COVER} s still of the frame at ${(cover / plan.fps).toFixed(2)}s, then:`);
      plan.scenes.forEach((s, i) => console.log(`  ${s.start.toFixed(2).padStart(6)}s  ${s.id.padEnd(9)} ${s.dur.toFixed(2).padStart(5)}s  ${s.text ? `types "${s.text}"` : `"${lines[i]}"`}`));
    }
  } else {
    for (const [i, o] of combos.entries()) {
      const label = `[${i + 1}/${combos.length}] ${fileName(o)}`;
      if (a.still !== undefined) { console.log(`${label}  → ${relative(process.cwd(), await pipeline.still(o, +a.still))}`); continue; }
      const t0 = Date.now();
      let last = '';
      const { file, srt } = await pipeline.video(o, {
        onProgress: (p) => {
          const line = p.phase === 'frames' ? `frames ${Math.floor((100 * p.done) / p.total)}%` : p.phase === 'voice' ? `voice ${p.done + 1}/${p.total}` : p.phase;
          if (line !== last) { last = line; process.stdout.write(`\r${label}  ${line}   `); }
        },
      });
      console.log(`\r${label}  done in ${((Date.now() - t0) / 1000).toFixed(0)}s → ${relative(process.cwd(), file)} (+ ${relative(process.cwd(), srt)})`);
    }
  }
} catch (e) {
  console.error(`\n${e.message}`);
  process.exitCode = 1;
} finally {
  stop();
  pipeline.dispose();
}
