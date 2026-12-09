// The studio's server: its API against a local stand-in of ElevenLabs. Needs ffmpeg; the synthesised music also needs
// Chrome (skipped without it).
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { ffmpeg } from '../media.mjs';
import { options } from '../pipeline.mjs';
import { startStudio } from '../studio.mjs';

const chrome = [process.env.CHROME, '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/usr/bin/google-chrome', '/usr/bin/chromium'].some((p) => p && existsSync(p));

let dir, fake, studio, tone;
const calls = [];
const post = async (path, body) => { const r = await fetch(`${studio.base}${path}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }); return { status: r.status, body: await r.json() }; };

before(async () => {
  dir = mkdtempSync(join(tmpdir(), 'sc-studio-test-'));
  tone = join(dir, 'tone.mp3');
  await ffmpeg(['-f', 'lavfi', '-i', 'sine=f=440:d=0.8', '-c:a', 'libmp3lame', tone]);
  fake = createServer((req, res) => {
    let body = '';
    req.on('data', (d) => { body += d; });
    req.on('end', () => {
      calls.push(req.url);
      if (req.method === 'GET') { res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify({ voices: [{ voice_id: 'v1', name: 'Voice one', labels: { accent: 'French' } }] })); return; }
      if (req.url.startsWith('/v1/music')) { res.writeHead(401, { 'content-type': 'application/json' }); res.end(JSON.stringify({ detail: { status: 'missing_permissions', message: 'The API key you used is missing the permission music_generation to execute this operation.' } })); return; }
      res.writeHead(200, { 'content-type': 'audio/mpeg' });
      res.end(readFileSync(tone));
    });
  });
  await new Promise((r) => fake.listen(0, '127.0.0.1', r));
  writeFileSync(join(dir, 'secret.txt'), 'no');
  studio = await startStudio({ out: join(dir, 'out'), cache: join(dir, 'cache'), key: 'k', api: `http://127.0.0.1:${fake.address().port}/v1` });
});
after(async () => { await studio.stop(); fake.close(); rmSync(dir, { recursive: true, force: true }); });

test('the config lists every option', async () => {
  const cfg = await (await fetch(`${studio.base}/api/config`)).json();
  assert.equal(cfg.key, true);
  assert.equal(cfg.languages.length, 20);
  assert.deepEqual(Object.keys(cfg.formats), ['16:9', '9:16', '1:1', '4:5']);
  assert.deepEqual(cfg.lengths, [15, 20, 30, 45, 60, 90]);
  assert.ok(cfg.resolutions.includes('4K'));
  assert.deepEqual(cfg.music, ['none', 'synth', 'eleven']);
  assert.equal(cfg.defaults.music, 'synth', 'the free music is on by default');
});

test('the plan is free; the voice-over is made on request, then cached', async () => {
  const before = calls.length;
  const free = await post('/api/plan', { lang: 'fr', length: 15 });
  assert.equal(free.status, 200);
  assert.equal(free.body.plan.length, 15);
  assert.equal(free.body.missing, free.body.lines.length);
  assert.ok(free.body.missingChars > 20);
  assert.equal(calls.length, before, 'no call to ElevenLabs for a plan');
  const made = await post('/api/voice', { lang: 'fr', length: 15 });
  assert.equal(made.body.missing, 0);
  assert.equal(calls.length, before + made.body.lines.length);
  assert.equal((await post('/api/plan', { lang: 'fr', length: 15 })).body.missing, 0);
});

test('the soundtrack of the preview lasts the video', async () => {
  const r = await post('/api/sound', { o: { lang: 'fr', length: 15, sfx: true, music: 'none' }, cues: [[1, 'pop', 1], [2, 'unknown', 1], ['x', 'pop', 1]], generate: true });
  assert.equal(r.status, 200);
  const wav = await fetch(`${studio.base}${r.body.url}`);
  assert.equal(wav.headers.get('content-type'), 'audio/wav');
  const file = join(dir, 'preview.wav');
  writeFileSync(file, Buffer.from(await wav.arrayBuffer()));
  const { duration } = await import('../media.mjs');
  assert.ok(Math.abs((await duration(file)) - 15) < 0.05);
  assert.deepEqual(r.body.problems, []);
});

test('the soundtrack says what is not made yet, and why ElevenLabs refused it', async () => {
  const o = { lang: 'fr', length: 15, sfx: true, music: 'eleven' }, cues = [[1, 'pop', 1], [2, 'shutter', 1]];
  const before = calls.length;
  const free = await post('/api/sound', { o, cues, generate: false });
  assert.equal(calls.length, before, 'no call to ElevenLabs without generate');
  assert.deepEqual(free.body.missing, { effects: 1, music: true }, 'the pop is made, the shutter and the music are not');
  assert.deepEqual(free.body.problems, []);
  const made = await post('/api/sound', { o, cues, generate: true });
  assert.equal(made.status, 200, 'the soundtrack is made without the refused music');
  assert.equal(made.body.problems.length, 1);
  assert.match(made.body.problems[0], /^No music: ElevenLabs \/music: The API key you used is missing the permission music_generation .* \(HTTP 401\)$/);
});

test('the synthesised music follows the timeline, for free', { skip: !chrome && 'no Chrome' }, async () => {
  const o = options({ lang: 'fr', length: 15 });
  const { plan } = await studio.pipeline.prepare(o, { offline: true });
  const before = calls.length;
  const file = await studio.pipeline.synth(o, plan);
  assert.equal(calls.length, before, 'no call to ElevenLabs');
  const { duration } = await import('../media.mjs');
  assert.ok(Math.abs((await duration(file)) - (plan.length + 0.5)) < 0.05, 'the timeline and a half-second ring-out');
  const { stderr } = spawnSync('ffmpeg', ['-hide_banner', '-i', file, '-af', 'volumedetect', '-f', 'null', '-'], { encoding: 'utf8' });
  const mean = +/mean_volume: (-?[\d.]+) dB/.exec(stderr)[1];
  assert.ok(mean > -35, `it is not silent (${mean} dB)`);
  assert.equal(await studio.pipeline.synth(o, plan), file, 'made once per timeline');
});

test('the account\'s voices', async () => {
  const r = await (await fetch(`${studio.base}/api/voices`)).json();
  assert.deepEqual(r.map((v) => v.name), ['Voice one']);
});

test('unknown options and paths are refused', async () => {
  assert.equal((await post('/api/plan', { lang: 'xx' })).status, 400);
  assert.equal((await post('/api/plan', { format: '2:1' })).status, 400);
  assert.equal((await post('/api/export', { voiceId: '../../x' })).status, 400);
  assert.equal((await post('/api/plan', { cover: 'first' })).status, 400);
  assert.equal((await post('/api/plan', { cover: -1 })).status, 400);
  assert.equal((await post('/api/plan', { cover: '2.5' })).status, 200);
  for (const p of ['/files/%2e%2e%2fsecret.txt', '/files/..%2F..%2Fsecret.txt', '/api/sound/..%2Fsecret.txt']) assert.equal((await fetch(`${studio.base}${p}`)).status, 404, p);
  assert.equal((await fetch(`${studio.base}/`, { redirect: 'manual' })).status, 302);
  assert.match(await (await fetch(`${studio.base}/studio/`)).text(), /Promo studio/);
});
