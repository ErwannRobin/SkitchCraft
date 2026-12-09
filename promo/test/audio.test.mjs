// The ElevenLabs client against a local stand-in of the API, and the sound mix. Needs ffmpeg.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { ElevenLabs, SFX, modelFor } from '../eleven.mjs';
import { duration, encode, ffmpeg, mix } from '../media.mjs';

let dir, server, api, tone;
const calls = [];

before(async () => {
  dir = mkdtempSync(join(tmpdir(), 'sc-promo-test-'));
  tone = join(dir, 'tone.mp3');
  // 0.3 s of silence, 1 s of tone, 0.3 s of silence: what a spoken line looks like, padded
  await ffmpeg(['-f', 'lavfi', '-i', 'anullsrc=r=44100:cl=mono:d=0.3', '-f', 'lavfi', '-i', 'sine=f=440:d=1', '-f', 'lavfi', '-i', 'anullsrc=r=44100:cl=mono:d=0.3',
    '-filter_complex', '[0][1][2]concat=n=3:v=0:a=1', '-c:a', 'libmp3lame', tone]);
  server = createServer((req, res) => {
    let body = '';
    req.on('data', (d) => { body += d; });
    req.on('end', () => {
      calls.push({ url: req.url, key: req.headers['xi-api-key'], body: JSON.parse(body) });
      if (req.url.startsWith('/v1/sound-generation') && JSON.parse(body).model_id) { res.writeHead(422); res.end('{"detail":"model not available"}'); return; }
      res.writeHead(200, { 'content-type': 'audio/mpeg' });
      res.end(readFileSync(tone));
    });
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  api = `http://127.0.0.1:${server.address().port}/v1`;
});
after(() => { server.close(); rmSync(dir, { recursive: true, force: true }); });

test('a line is spoken once, trimmed of its silence, then read from the cache', async () => {
  const el = new ElevenLabs({ key: 'k', cache: join(dir, 'cache'), api });
  const a = await el.speak('Bonjour', { lang: 'fr', voice: 'v1' });
  assert.ok(a.dur > 0.9 && a.dur < 1.2, `trimmed to about 1 s (${a.dur})`);
  const b = await el.speak('Bonjour', { lang: 'fr', voice: 'v1' });
  assert.equal(b.file, a.file);
  assert.equal(calls.length, 1, 'the second time comes from the cache');
  const c = calls[0];
  assert.equal(c.url, '/v1/text-to-speech/v1?output_format=mp3_44100_128');
  assert.equal(c.key, 'k');
  assert.equal(c.body.model_id, 'eleven_multilingual_v2');
  assert.equal(c.body.language_code, undefined, 'multilingual v2 takes no language code');
});

test('languages that multilingual v2 lacks use eleven v3 with a language code', async () => {
  assert.equal(modelFor('th'), 'eleven_v3');
  assert.equal(modelFor('ja'), 'eleven_multilingual_v2');
  const el = new ElevenLabs({ key: 'k', cache: join(dir, 'cache'), api });
  await el.speak('สวัสดี', { lang: 'th', voice: 'v1' });
  const c = calls.at(-1);
  assert.equal(c.body.model_id, 'eleven_v3');
  assert.equal(c.body.language_code, 'th');
  assert.equal(c.body.voice_settings.style, undefined);
});

test('effects fall back to the default model; without a key, only the cache answers', async () => {
  const el = new ElevenLabs({ key: 'k', cache: join(dir, 'cache'), api });
  const n = calls.length;
  await el.effect('pop');
  assert.equal(calls.length, n + 2);
  assert.equal(calls.at(-1).body.text, SFX.pop[0]);
  assert.equal(calls.at(-1).body.model_id, undefined);
  const offline = new ElevenLabs({ key: '', cache: join(dir, 'cache'), api });
  await offline.effect('pop');
  await assert.rejects(offline.effect('chime'), /ELEVENLABS_API_KEY is not set/);
});

test('the mix lasts exactly the video, with voices, effects and ducked music', async () => {
  const el = new ElevenLabs({ key: 'k', cache: join(dir, 'cache'), api });
  const v = await el.speak('Hello', { lang: 'en', voice: 'v1' });
  const music = await el.music(5);
  assert.equal(calls.at(-1).body.force_instrumental, true);
  const out = join(dir, 'mix.wav');
  await mix({ length: 5, voices: [{ file: v.file, start: 0.4 }, { file: v.file, start: 2.5 }], tempo: 1.1, effects: [{ at: 1, gain: 0.5, file: await el.effect('pop') }], music, out });
  assert.ok(Math.abs((await duration(out)) - 5) < 0.05);
  const silent = join(dir, 'silent.wav');
  await mix({ length: 3, out: silent });
  assert.ok(Math.abs((await duration(silent)) - 3) < 0.05);
});

test('the encode can open on a silent cover', async () => {
  const frames = join(dir, 'frames');
  mkdirSync(frames);
  // 2 s of frames at 10 fps: 1 s of cover, then 1 s of video with its 1 s soundtrack
  await ffmpeg(['-f', 'lavfi', '-i', 'testsrc=s=64x64:r=10:d=2', join(frames, 'f%05d.jpg')]);
  const sound = join(dir, 'beep.wav');
  await ffmpeg(['-f', 'lavfi', '-i', 'sine=f=440:d=1', '-ar', '48000', '-ac', '2', sound]);
  const out = join(dir, 'cover.mp4');
  await encode({ frames: join(frames, 'f%05d.jpg'), fps: 10, audio: sound, delay: 1, container: 'mp4', quality: 'draft', out });
  assert.ok(Math.abs((await duration(out)) - 2) < 0.1);
  const { stderr } = spawnSync('ffmpeg', ['-hide_banner', '-i', out, '-t', '0.9', '-af', 'volumedetect', '-f', 'null', '-'], { encoding: 'utf8' });
  assert.ok(+/max_volume: (-?[\d.]+) dB/.exec(stderr)[1] < -60, 'the cover is silent');
});
