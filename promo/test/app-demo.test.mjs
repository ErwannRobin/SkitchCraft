// The app demo (app-demo/): its storyboards and timeline, its options, the app's labels its scenes look for, and,
// with APP_DEMO_SMOKE=1 (builds the app, needs Chrome and ffmpeg), a short render.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { LANGUAGES } from '../../site/public/locales/index.js';
import { Director, SceneError, keyLabel } from '../app-demo/director.mjs';
import { APP_DEFAULTS, AppPipeline, appOptions, appStrings, appTranslator } from '../app-demo/pipeline.mjs';
import { LENGTHS, VIEWPORTS, cues, ease, fileName, pixels, stepParts, timeline, travel } from '../app-demo/plan.js';
import { split } from '../app-demo/record.mjs';
import { STATES, STORYBOARDS, scenes, storyboard } from '../app-demo/scenes.js';

const KINDS = ['move', 'click', 'drag', 'key', 'type', 'wait', 'run'];

test('every storyboard fits its length, in every language', () => {
  assert.deepEqual(Object.keys(STORYBOARDS).map(Number), LENGTHS);
  for (const { code } of LANGUAGES) for (const length of LENGTHS) {
    const plan = timeline({ scenes: storyboard(length, { lang: code, ui: appTranslator(code) }), fps: 30, length });
    assert.ok(Math.abs(plan.length - length) <= 0.1 * length, `${code} ${length}s lasts ${plan.length.toFixed(1)}s`);
    assert.equal(plan.frames, Math.round(plan.length * 30));
    plan.scenes.forEach((s, i) => assert.ok(i === 0 || Math.abs(s.start - (plan.scenes[i - 1].start + plan.scenes[i - 1].dur)) < 1e-9, 'scenes follow each other'));
  }
});

test('longer videos show more, and the longest shows every scene', () => {
  const ids = (l) => STORYBOARDS[l].split(' ');
  for (let i = 1; i < LENGTHS.length; i++) for (const id of ids(LENGTHS[i - 1])) assert.ok(ids(LENGTHS[i]).includes(id), `${id} is in ${LENGTHS[i]}s`);
  assert.deepEqual(new Set(ids(90)), new Set(Object.keys(scenes())));
});

test('every scene is made of known steps, and starts from a known state', () => {
  for (const [id, s] of Object.entries(scenes())) {
    for (const st of [s.needs ?? 'welcome', s.leaves ?? []].flat()) assert.ok(STATES[st], `${id}: state ${st}`);
    assert.ok(s.steps.length, id);
    for (const st of s.steps) {
      assert.equal(KINDS.filter((k) => k in st).length, 1, `${id}: ${JSON.stringify(st)} is one kind of step`);
      assert.ok(stepParts(st).len >= 0, `${id}: ${JSON.stringify(st)} has a length`);
    }
  }
});

test('a scene that needs another state comes in with a cut', () => {
  const list = storyboard(90, {});
  assert.equal(list[0].enter, 'none');
  for (const [i, s] of list.entries()) if (i) {
    const before = list[i - 1].leaves ?? list[i - 1].needs;
    assert.equal(s.enter, s.needs === before ? 'none' : 'cut', s.id);
  }
  assert.deepEqual(storyboard(30, {}, { only: ['open', 'pdf'] }).map((s) => [s.id, s.enter]), [['open', 'none'], ['pdf', 'cut']]);
  assert.throws(() => storyboard(30, {}, { only: ['nope'] }), /No scene "nope"/);
});

test('the labels the scenes look for are the app\'s own, translated in every language', () => {
  const used = new Set();
  for (const theme of ['light', 'dark']) scenes({ theme, ui: (s) => { used.add(s); return s; } });
  assert.ok(used.size > 10);
  for (const { code } of LANGUAGES.filter((l) => l.code !== 'en')) {
    const d = appStrings(code);
    for (const s of used) assert.ok(s in d, `${code}: "${s}" is a string of the app`);
  }
});

test('sound cues fall in the video, in order', () => {
  const plan = timeline({ scenes: storyboard(60, {}), fps: 30, length: 60 });
  const c = cues(plan);
  assert.ok(c.length > 20);
  for (let i = 0; i < c.length; i++) {
    assert.ok(c[i][0] >= 0 && c[i][0] < plan.length);
    if (i) assert.ok(c[i][0] >= c[i - 1][0]);
    assert.ok(['click', 'tick', 'type', 'whoosh', 'pop', 'swipe', 'shutter', 'stamp', 'chime', 'drop', 'pen'].includes(c[i][1]), c[i][1]);
  }
  assert.ok(c.some((x) => x[1] === 'whoosh'), 'a cut has its whoosh');
});

test('options: defaults, checks, file names, frame sizes', () => {
  assert.deepEqual(appOptions(), APP_DEFAULTS);
  assert.equal(appOptions({ scenes: ' open, pdf ' }).scenes, 'open,pdf');
  assert.equal(appOptions({ keys: '1' }).keys, true);
  assert.throws(() => appOptions({ format: '4:3' }), /Unknown format/);
  assert.throws(() => appOptions({ platform: 'linux' }), /Unknown platform/);
  assert.throws(() => appOptions({ scenes: 'open,nope' }), /Unknown scene "nope"/);
  assert.equal(fileName(appOptions({ lang: 'fr', theme: 'dark' })), 'skitchcraft-app-fr-16x10-30s-dark-60fps.mp4');
  assert.equal(fileName(appOptions({ scenes: 'open,pdf' })), 'skitchcraft-app-en-16x10-open+pdf-light-60fps.mp4', 'a custom cut is named by its scenes');
  assert.equal(fileName(appOptions({ format: '9:16', res: '4K', fps: 60, platform: 'windows', container: 'webm' })), 'skitchcraft-app-en-9x16-30s-light-windows-4k-60fps.webm');
  assert.equal(fileName(appOptions({ fps: 30, zoom: false })), 'skitchcraft-app-en-16x10-30s-light-nozoom.mp4');
  for (const f of Object.keys(VIEWPORTS)) {
    const { w, h } = pixels(f, '1080p');
    assert.equal(Math.min(w, h), 1080, f);
    assert.ok(w % 2 === 0 && h % 2 === 0, `${f}: even sizes`);
  }
  assert.deepEqual(pixels('16:10', '1800p'), { scale: 2.25, w: 2880, h: 1800 }, 'the Mac App Store preview size');
});

test('the key badge reads as on each platform', () => {
  assert.equal(keyLabel('Mod+k'), '⌘K');
  assert.equal(keyLabel('Shift+Mod+g'), '⇧⌘G');
  assert.equal(keyLabel('Alt+ArrowDown'), '⌥↓');
  assert.equal(keyLabel('Mod+,', 'windows'), 'Ctrl+,');
  assert.equal(keyLabel('n'), 'N');
  assert.equal(keyLabel('Escape'), null, 'Escape and Enter are not shortcuts worth a badge');
});

test('the frames are shared between Chromes: each one once, in order, later parts shorter', () => {
  const all = Array.from({ length: 1800 }, (_, i) => i);
  for (const jobs of [1, 2, 4, 6]) {
    const parts = split(all, jobs);
    assert.equal(parts.length, jobs);
    assert.deepEqual(parts.flat(), all);
    if (jobs > 1) assert.ok(parts[0].length > parts[1].length);
  }
  assert.equal(split(all.slice(0, 10), 6).length, 1, 'a few frames are not worth a second Chrome');
  assert.deepEqual(split([], 4), []);
  assert.deepEqual(split([1700], 4), [[1700]]);
});

test('the pointer and the camera move smoothly', () => {
  assert.equal(ease(0), 0);
  assert.equal(ease(1), 1);
  assert.ok(travel(50, 0.6) < travel(300, 0.6) && travel(5000, 0.6) === 0.6, 'short ways are quicker, none takes longer than its step');
  const d = new Director({ send: async () => ({}) }, { fps: 60, zoom: true });
  d.win = { w: 1280, h: 800 };
  d.wide();
  assert.equal(d.closeness, 1);
  d.lookAt(1.5, { x: 1270, y: 10 });
  assert.equal(d.sees({ x: 1000, y: 300 }), true);
  assert.equal(d.sees({ x: 20, y: 300 }), false);
  let before = 1, jump = 0;
  for (let i = 0; i < 120; i++) {
    d.follow();
    const { x, y, w } = d.view;
    assert.ok(x >= 0 && y >= 0 && x + w <= 1280.001 && y + (w * 800) / 1280 <= 800.001, 'never past the window');
    jump = Math.max(jump, d.closeness - before);
    before = d.closeness;
  }
  assert.ok(Math.abs(d.closeness - 1.5) < 0.01, 'there after 2 s');
  assert.ok(jump < 0.03, `no jolt (${jump})`);
});

test('a scene the app no longer matches is left out, not the whole video', async () => {
  const p = new AppPipeline({ eleven: null, base: '', out: tmpdir() });
  try {
    const { plan, value, skipped } = await p.withoutBroken(appOptions({ length: 30 }), async (plan) => {
      if (plan.scenes.some((s) => s.id === 'share')) throw new SceneError('share', 'not on screen: .gone');
      return 'made';
    });
    assert.equal(value, 'made');
    assert.deepEqual(plan.scenes.map((s) => s.id), ['open', 'annotate', 'steps', 'redact']);
    assert.deepEqual(skipped, [{ scene: 'share', message: 'not on screen: .gone' }]);
    await assert.rejects(p.withoutBroken(appOptions({ length: 30 }), async () => { throw new Error('no ffmpeg'); }), /no ffmpeg/);
    await assert.rejects(p.withoutBroken(appOptions({ scenes: 'open' }), async () => { throw new SceneError('open', 'gone'); }), /gone/);
  } finally { p.dispose(); }
});

test('every scene still plays on the real app', { skip: !process.env.APP_DEMO_SMOKE && 'set APP_DEMO_SMOKE=1 (builds the app; needs Chrome)', timeout: 300000 }, async () => {
  const p = new AppPipeline({ eleven: null, base: '', out: tmpdir(), gpu: false });
  try { assert.deepEqual(await p.rehearse(appOptions({ length: 90 })), { skipped: [], errors: [] }); } finally { p.dispose(); }
});

test('a short render of the real app', { skip: !process.env.APP_DEMO_SMOKE && 'set APP_DEMO_SMOKE=1 (builds the app; needs Chrome and ffmpeg)', timeout: 600000 }, async () => {
  const { serve } = await import('../../scripts/screenshots/cdp.mjs');
  const { ElevenLabs } = await import('../eleven.mjs');
  const { ROOTS } = await import('../studio.mjs');
  const dir = mkdtempSync(join(tmpdir(), 'sc-app-demo-test-'));
  const { base, stop } = await serve(ROOTS);
  const p = new AppPipeline({ eleven: new ElevenLabs({ key: '', cache: join(dir, 'cache') }), base, out: dir, gpu: false });
  try {
    const o = appOptions({ scenes: 'open,annotate', res: '720p', fps: 24, quality: 'draft', sfx: false });
    const { file, plan, errors } = await p.video(o);
    assert.deepEqual(errors, [], 'no script error in the app');
    const probe = spawnSync('ffprobe', ['-v', 'error', '-count_frames', '-select_streams', 'v', '-show_entries', 'stream=nb_read_frames,width,height', '-of', 'csv=p=0', file], { encoding: 'utf8' }).stdout.trim().split(',').map(Number);
    assert.deepEqual(probe.slice(0, 2), [1152, 720]);
    assert.ok(Math.abs(probe[2] - plan.frames) <= 1, `${probe[2]} frames of ${plan.frames}`);
  } finally { stop(); p.dispose(); rmSync(dir, { recursive: true, force: true }); }
});
