import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { CONTAINER_NAMES, CONTAINER_NOTES, COVER, CTAS, FORMATS, FPS, QUALITIES, HOLD, LEAD, LENGTHS, MAX_TEMPO, OUTRO_TAIL, PACE, RESOLUTIONS, SCENES, STORYBOARDS, TAIL, TRANSITION, coverFrame, coverFrames, estimateSpeech, estimateSize, fileName, formatSize, num, pixels, storyboard, subtitles, timeline, TYPING, typingLength, typingText } from '../plan.js';

const sum = (a) => a.reduce((x, y) => x + y, 0);

test('every length has a storyboard that opens with the intro and closes with the call to action', () => {
  assert.deepEqual(Object.keys(STORYBOARDS).map(Number), LENGTHS);
  for (const length of LENGTHS) for (const cta of CTAS) {
    const scenes = storyboard(length, { cta });
    assert.equal(scenes[0].id, 'intro');
    assert.equal(scenes.at(-1).id, 'outro');
    assert.equal(scenes.at(-1).line, SCENES.outro.vo[cta]);
    for (const s of scenes) assert.ok(s.line, `${length}s ${s.id} has a line`);
  }
});

test('every scene has its module, and longer videos show more', () => {
  for (const id of Object.keys(SCENES)) assert.ok(existsSync(fileURLToPath(new URL(`../scenes/${id}.js`, import.meta.url))), `scenes/${id}.js`);
  const counts = LENGTHS.map((l) => storyboard(l).length);
  assert.deepEqual([...counts].sort((a, b) => a - b), counts);
});

test('the timeline fills at most the length, in order, with each line inside its scene', () => {
  for (const length of LENGTHS) {
    const scenes = storyboard(length);
    const speech = scenes.map((s) => estimateSpeech(s.line));
    const plan = timeline({ length, scenes, speech, fps: 30 });
    assert.ok(plan.length <= length + 1e-9 && plan.length > length * (PACE[length] ? 0.6 : 0.7), `${length}s lasts ${plan.length.toFixed(1)}s`);
    assert.equal(plan.frames, Math.round(plan.length * 30));
    assert.ok(Math.abs(sum(plan.scenes.map((s) => s.dur)) - plan.length) < 1e-9);
    plan.scenes.forEach((s, i) => {
      assert.ok(s.dur >= SCENES[s.id].min * (PACE[length]?.min ?? 1) - 1e-9, `${length}s ${s.id} lasts at least its minimum`);
      if (i) assert.ok(Math.abs(s.start - (plan.scenes[i - 1].start + plan.scenes[i - 1].dur)) < 1e-9);
      assert.ok(s.speech.start >= s.start && s.speech.start + s.speech.dur <= s.start + s.dur, `${length}s ${s.id}: the line fits`);
      if (i) assert.ok(s.speech.start - TRANSITION >= plan.scenes[i - 1].speech.start + plan.scenes[i - 1].speech.dur - 1e-9, 'lines never overlap');
    });
    assert.equal(plan.scenes[0].enter, 'none');
    assert.equal(plan.scenes.at(-1).enter, 'swipe');
  }
});

test('without a voice-over the scenes share the time by weight', () => {
  const plan = timeline({ length: 45, scenes: storyboard(45) });
  assert.equal(plan.tempo, 1);
  for (const s of plan.scenes) assert.equal(s.speech, null);
  assert.ok(Math.abs(sum(plan.scenes.map((s) => s.dur)) - plan.length) < 1e-9);
});

test('no scene lingers in silence: a long video with short lines ends early', () => {
  const scenes = storyboard(90), speech = scenes.map(() => 2.5);
  const plan = timeline({ length: 90, scenes, speech });
  assert.ok(plan.length < 90, `ends at ${plan.length.toFixed(1)}s`);
  // the 90 s video is brisk: all 13 scenes in about a minute
  assert.equal(plan.scenes.length, 13);
  assert.ok(plan.length < 65, `ends at ${plan.length.toFixed(1)}s`);
  for (const s of plan.scenes) {
    const needed = Math.max(SCENES[s.id].min * PACE[90].min, LEAD + s.speech.dur + (s.id === 'outro' ? OUTRO_TAIL : TAIL));
    assert.ok(s.dur - needed <= PACE[90].hold * SCENES[s.id].weight + 1e-9, `${s.id} lingers ${(s.dur - needed).toFixed(2)}s`);
  }
  // a short video is still filled
  const short = storyboard(30);
  assert.equal(timeline({ length: 30, scenes: short, speech: short.map(() => 2.5) }).length, 30);
});

test('lines that are too long are sped up, up to a limit', () => {
  const scenes = storyboard(15);
  const fits = timeline({ length: 15, scenes, speech: scenes.map(() => 2) });
  assert.equal(fits.tempo, 1);
  const tight = timeline({ length: 15, scenes, speech: scenes.map(() => 3) });
  assert.ok(tight.tempo > 1 && tight.tempo <= MAX_TEMPO);
  assert.ok(Math.abs(sum(tight.scenes.map((s) => s.dur)) - 15) < 1e-6);
  // beyond the tempo, the pauses around the lines shrink, and the lines still fit their scenes
  const pauses = timeline({ length: 15, scenes, speech: scenes.map((s) => (s.id === 'annotate' ? 4.4 : 3.6)) });
  assert.equal(pauses.tempo, MAX_TEMPO);
  assert.ok(Math.abs(sum(pauses.scenes.map((s) => s.dur)) - 15) < 1e-6);
  for (const s of pauses.scenes) assert.ok(s.speech.start >= s.start && s.speech.start + s.speech.dur <= s.start + s.dur + 1e-9, s.id);
  assert.throws(() => timeline({ length: 15, scenes, speech: scenes.map(() => 6) }), /does not fit in 15s/);
});

test('names, numbers and estimates', () => {
  assert.equal(fileName({ lang: 'fr', format: '9:16', length: 30, theme: 'dark' }), 'skitchcraft-fr-9x16-30s-dark.mp4');
  assert.equal(fileName({ lang: 'ja', format: '16:9', length: 15, theme: 'light', res: '4K', fps: 60, subs: true, container: 'webm' }), 'skitchcraft-ja-16x9-15s-light-4k-60fps-subs.webm');
  // every size is even, as H.264 needs
  for (const f of Object.keys(FORMATS)) for (const r of Object.keys(RESOLUTIONS)) { const { w, h } = pixels(f, r); assert.ok(w % 2 === 0 && h % 2 === 0, `${f} ${r}: ${w}x${h}`); }
  assert.deepEqual(pixels('16:9', '4K'), { w: 3840, h: 2160 });
  assert.equal(num(20, 'en'), '20');
  assert.equal(num(20, 'bn'), '২০');
  assert.ok(estimateSpeech('なぜコンバージョンが下がった？', 'ja') > estimateSpeech('Why did conversion drop?', 'en'));
});

test('the cover shows the last frame by default, a chosen one, or none', () => {
  const plan = timeline({ length: 15, scenes: storyboard(15), fps: 30 });
  assert.equal(coverFrame(plan), plan.frames - 1);
  assert.equal(coverFrame(plan, 'end'), plan.frames - 1);
  assert.equal(coverFrame(plan, 'none'), null);
  assert.equal(coverFrame(plan, 2.5), 75);
  assert.equal(coverFrame(plan, 999), plan.frames - 1, 'past the end: the last frame');
  assert.equal(COVER, 1);
  assert.equal(coverFrames(30), 30);
  assert.equal(coverFrames(25), 25);
});

test('the subtitles follow the voice, shifted by the cover', () => {
  const scenes = storyboard(15), lines = scenes.map((s) => s.line);
  const plan = timeline({ length: 15, scenes, speech: lines.map((l) => estimateSpeech(l)), fps: 30 });
  const blocks = subtitles(plan, lines).trim().split('\n\n');
  assert.equal(blocks.length, scenes.length);
  const first = plan.scenes[0].speech;
  const stamp = (t) => new Date(Math.round(t * 1000)).toISOString().slice(11, 23).replace('.', ',');
  assert.equal(blocks[0], `1\n${stamp(first.start)} --> ${stamp(first.start + first.dur)}\n${lines[0]}`);
  assert.match(subtitles(plan, lines, 1), new RegExp(`^1\n${stamp(first.start + 1)} --> ${stamp(first.start + first.dur + 1)}\n`));
  // without voice-over, each line spans its scene
  const silent = timeline({ length: 15, scenes, fps: 30 });
  const last = silent.scenes.at(-1);
  assert.ok(subtitles(silent, lines).includes(`${stamp(last.start + LEAD)} --> ${stamp(last.start + last.dur - OUTRO_TAIL)}\n${lines.at(-1)}`));
});

test('the size estimate brackets real exports', () => {
  // 1080p, high quality, 31 s (with the cover): sizes of exports of the dark 30 s video
  const at = (container) => estimateSize({ format: '16:9', res: '1080p', fps: 60, quality: 'high', container, seconds: 31 });
  for (const [container, bytes] of [['mp4', 32584986], ['webm', 17002655], ['mov', 1359912196]]) {
    const e = at(container);
    assert.ok(e.low <= bytes && bytes <= e.high, `${container}: ${bytes} within ${Math.round(e.low)}–${Math.round(e.high)}`);
  }
  // the light 30 s video weighs less
  const light = estimateSize({ format: '16:9', fps: 60, seconds: 30 });
  assert.ok(light.low <= 17391490 && 17391490 <= light.high);
});

test('the size estimate grows with every setting', () => {
  const base = { format: '16:9', res: '1080p', fps: 30, quality: 'standard', container: 'mp4', seconds: 30 };
  const size = (o) => estimateSize({ ...base, ...o }).bytes;
  assert.ok(Math.abs(size({ seconds: 60 }) / size({}) - 2) < 1e-9, 'twice as long, twice as big');
  assert.ok(size({ res: '4K' }) > size({}) && size({}) > size({ res: '720p' }));
  assert.ok(size({ fps: 60 }) > size({}));
  assert.ok(size({ format: '9:16' }) === size({}) && size({ format: '1:1' }) < size({}));
  for (const container of Object.keys(CONTAINER_NAMES)) {
    const sizes = QUALITIES.map((quality) => size({ container, quality }));
    for (let i = 1; i < sizes.length; i++) assert.ok(sizes[i] >= sizes[i - 1], `${container}: ${QUALITIES[i]} is not smaller`);
    for (const fps of FPS) assert.ok(size({ container, fps }) > 0);
  }
  assert.ok(size({ container: 'mov' }) > 10 * size({ container: 'mp4' }) && size({ container: 'mp4' }) > size({ container: 'webm' }));
});

test('every container has pros and cons', () => {
  assert.deepEqual(Object.keys(CONTAINER_NOTES), Object.keys(CONTAINER_NAMES));
  for (const { pros, cons } of Object.values(CONTAINER_NOTES)) assert.ok(pros.length && cons.length);
});

test('sizes read like people write them', () => {
  assert.equal(formatSize(850e3), '850 KB');
  assert.equal(formatSize(3.46e6), '3.5 MB');
  assert.equal(formatSize(32.6e6), '33 MB');
  assert.equal(formatSize(1.36e9), '1.4 GB');
});

test('the typing demo comes right after the intro, has no line, and adds its time to the length', () => {
  const text = 'Hello! This was typed in SkitchCraft.';
  for (const length of LENGTHS) {
    const scenes = storyboard(length, { typing: text });
    assert.equal(scenes[0].id, 'intro');
    assert.deepEqual({ id: scenes[1].id, line: scenes[1].line, text: scenes[1].text }, { id: 'typing', line: '', text });
    assert.equal(scenes.length, storyboard(length).length + 1);
    const speech = scenes.map((s) => (s.line ? estimateSpeech(s.line) : 0));
    const without = timeline({ length, scenes: storyboard(length), speech: speech.filter((_, i) => i !== 1) });
    const plan = timeline({ length, scenes, speech });
    assert.ok(Math.abs(plan.scenes[1].dur - typingLength(text)) < 1e-9, 'the demo lasts its own time');
    assert.ok(Math.abs(plan.length - without.length - typingLength(text)) < 1e-6, `${length}s: the other scenes keep their time`);
    assert.equal(plan.scenes[1].speech, null);
    assert.equal(plan.scenes[1].enter, 'swipe');
  }
  assert.equal(storyboard(30, { typing: '  \n ' }).length, storyboard(30).length, 'no demo without a text');
  assert.equal(typingText(`  a\tb\n${'x'.repeat(300)}`).length, TYPING.max);
  assert.ok(fileName({ lang: 'en', format: '16:9', length: 30, theme: 'light', typing: 'hi' }).includes('-typing'));
});

test('a scene without a line has no subtitle', () => {
  const scenes = storyboard(15, { typing: 'Hi' });
  const plan = timeline({ length: 15, scenes });
  const srt = subtitles(plan, scenes.map((s) => s.line));
  assert.equal(srt.split('\n\n').length, scenes.length - 1);
  assert.ok(srt.startsWith('1\n'));
});
