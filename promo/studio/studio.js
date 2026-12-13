// The promo studio's page: the options, the player (the video's page in an iframe, driven frame by frame, with its
// soundtrack), and the export queue. The server (studio.mjs) does the voice-over, the sound and the rendering.

import { CONTAINER_NOTES, COVER, coverFrame, coverFrames, estimateSize, formatSize } from '/plan.js';

const $ = (s) => document.querySelector(s);
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
async function api(path, body) {
  const r = await fetch(path, body === undefined ? {} : { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error ?? `${r.status} ${r.statusText}`);
  return j;
}

const cfg = await api('/api/config');
/** Which video the studio makes: the promo (drawn live here), or the app demo (recorded; a draft plays). */
const MODE = new URLSearchParams(location.search).get('video') === 'app' ? 'app' : 'promo';
document.body.classList.toggle('mode-app', MODE === 'app');
$(`#video input[value="${MODE}"]`).checked = true;
$('#video').addEventListener('change', (e) => { location.search = e.target.value === 'app' ? '?video=app' : ''; });
const NAMES = { intro: 'Intro', typing: 'Typing', capture: 'Capture', annotate: 'Annotate', redact: 'Redact', share: 'Share', pdf: 'PDF', record: 'Record', viewer: 'Viewer', keyboard: 'Keyboard', speed: 'Speed', free: 'Free', platforms: 'Everywhere', outro: 'Call to action' };
const PHASES = { queued: 'Waiting', setup: 'Building the app', voice: 'Voice-over', sound: 'Soundtrack', frames: 'Frames', encoding: 'Encoding' };
const SCALE = { '720p': 2 / 3, '1080p': 1, '1440p': 4 / 3, '4K': 2 };

// ---------------------------------------------------------------- options (kept in the URL, so a setup can be shared)

const o = { ...cfg.defaults };
const BOOL = ['voice', 'sfx', 'subs'];
const fromUrl = new URLSearchParams(location.search);
for (const k of Object.keys(o)) if (fromUrl.has(k)) o[k] = BOOL.includes(k) ? fromUrl.get(k) === '1' : fromUrl.get(k);
o.length = +o.length; o.fps = +o.fps;
const keepUrl = () => {
  const q = new URLSearchParams();
  for (const [k, v] of Object.entries(o)) if (String(v) !== String(cfg.defaults[k]) && v !== null) q.set(k, BOOL.includes(k) ? (v ? '1' : '0') : v);
  history.replaceState(null, '', `${location.pathname}${q.size ? `?${q}` : ''}`);
};
const dims = () => ({ w: Math.round(cfg.formats[o.format].w * SCALE[o.res]), h: Math.round(cfg.formats[o.format].h * SCALE[o.res]) });

/** What an option changes: the timeline (and all after it), the picture, the sound, or only the export. */
const IMPACT = { lang: 3, length: 3, cta: 3, typing: 3, voice: 3, voiceId: 3, fps: 3, format: 2, theme: 2, subs: 2, sfx: 1, music: 1, res: 0, quality: 0, container: 0, cover: 0 };

function seg(el, key, values, label = (v) => v) {
  el.innerHTML = values.map((v) => `<label><input type="radio" name="${key}" value="${esc(v)}"${String(v) === String(o[key]) ? ' checked' : ''}><span>${esc(label(v))}</span></label>`).join('');
  el.addEventListener('change', (e) => set(key, typeof o[key] === 'number' ? +e.target.value : e.target.value));
}
seg($('#length'), 'length', cfg.lengths, (v) => `${v} s`);
seg($('#theme'), 'theme', cfg.themes, (v) => (v === 'light' ? 'Light' : 'Dark'));
seg($('#format'), 'format', Object.keys(cfg.formats));
seg($('#fps'), 'fps', cfg.fps);
seg($('#quality'), 'quality', cfg.qualities, (v) => v[0].toUpperCase() + v.slice(1));
seg($('#container'), 'container', Object.keys(cfg.containers), (v) => v.toUpperCase());
// each format's pros and cons, shown while it is hovered or focused
for (const input of $('#container').querySelectorAll('input')) {
  const { pros, cons } = CONTAINER_NOTES[input.value], tip = document.createElement('span');
  tip.className = 'tip';
  tip.id = `tip-${input.value}`;
  tip.setAttribute('role', 'tooltip');
  tip.innerHTML = `<span class="name">${esc(cfg.containers[input.value])}</span>${pros.map((p) => `<span class="pro">${esc(p)}</span>`).join('')}${cons.map((c) => `<span class="con">${esc(c)}</span>`).join('')}`;
  input.setAttribute('aria-describedby', tip.id);
  input.closest('label').append(tip);
}
seg($('#music'), 'music', cfg.music, (v) => ({ none: 'No music', synth: 'Synth (free)', eleven: 'ElevenLabs' })[v]);
seg($('#cta'), 'cta', cfg.ctas, (v) => (v === 'beta' ? 'Join the beta' : 'Free download'));
$('#res').innerHTML = cfg.resolutions.map((r) => `<option value="${r}"${r === o.res ? ' selected' : ''}>${r}</option>`).join('');
$('#res').addEventListener('change', (e) => set('res', e.target.value));
$('#lang').innerHTML = cfg.languages.map((l) => `<option value="${l.code}"${l.code === o.lang ? ' selected' : ''}>${esc(l.name)} (${l.code})</option>`).join('');
$('#lang').addEventListener('change', (e) => set('lang', e.target.value));
for (const k of BOOL) { $(`#${k}`).checked = o[k]; $(`#${k}`).addEventListener('change', (e) => set(k, e.target.checked)); }
if (!cfg.key) {
  // without a key, ElevenLabs makes nothing: no effects, and the music is the synthesised one
  for (const el of [$('#sfx'), $('#music input[value="eleven"]')]) { el.disabled = true; el.closest('label').title = 'Needs ELEVENLABS_API_KEY'; }
  if (o.music === 'eleven') o.music = 'synth';
  o.sfx = false;
  $('#sfx').checked = false;
  $(`#music input[value="${o.music}"]`).checked = true;
}
$('#voice-id').addEventListener('change', (e) => set('voiceId', e.target.value));

// the cover: a still of one frame before the video (what X shows before it plays); 'end', 'none' or a time (s)
let coverPick = o.cover === 'none' ? 'end' : o.cover;
/** The cover's time on the timeline (s), or null without one. */
const coverTime = () => { const f = plan ? coverFrame(plan, o.cover) : null; return f === null ? null : f / plan.fps; };
$('#cover-on').addEventListener('change', (e) => set('cover', e.target.checked ? coverPick : 'none'));
$('#cover-end').addEventListener('click', () => set('cover', coverPick = 'end'));
$('#cover-here').addEventListener('click', () => set('cover', coverPick = String(+(Math.round(time * o.fps) / o.fps).toFixed(3))));
$('#cover-show').addEventListener('click', () => { const t = coverTime(); if (t !== null) { pause(); seek(t); } });

// the typing demo: on with a text, off when empty; the text is kept while it is off
const TYPING_DEFAULT = 'Hello! This was typed in SkitchCraft.';
let typingPick = o.typing || TYPING_DEFAULT;
$('#typing-text').value = typingPick;
$('#typing-on').addEventListener('change', (e) => set('typing', e.target.checked ? typingPick : ''));
$('#typing-text').addEventListener('change', (e) => {
  typingPick = e.target.value.trim() || TYPING_DEFAULT;
  if (o.typing) set('typing', typingPick);
});

function set(key, value) {
  o[key] = value;
  keepUrl();
  paintOptions();
  if (key === 'cover' && poster) show(time);
  schedule(IMPACT[key]);
}

function paintOptions() {
  const { w, h } = dims();
  $('#format-use').textContent = cfg.formats[o.format].use;
  for (const opt of $('#res').options) { const s = SCALE[opt.value]; opt.textContent = `${opt.value} — ${Math.round(cfg.formats[o.format].w * s)} × ${Math.round(cfg.formats[o.format].h * s)}`; }
  $('#voice-pick').hidden = !(o.voice && cfg.key);
  // the timeline may end before the nominal length: no scene lingers in silence (plan.js HOLD)
  const cover = o.cover !== 'none', len = plan?.length ?? o.length, frames = Math.round(len * o.fps) + (cover ? coverFrames(o.fps) : 0);
  const secs = Math.abs(len - o.length) < 0.05 ? `${o.length} s`
    : len > o.length ? `${len.toFixed(1)} s <span title="The typing demo adds its time to the ${o.length} s">(${o.length} + typing)</span>`
    : `${len.toFixed(1)} s <span title="No scene lingers in silence: this voice-over ends the video before ${o.length} s">(of ${o.length})</span>`;
  const size = estimateSize({ ...o, seconds: len + (cover ? COVER : 0) });
  $('#container-size').innerHTML = `Estimated size: <b>≈ ${formatSize(size.bytes)}</b> (${formatSize(size.low)} to ${formatSize(size.high)}${o.container === 'mov' ? '' : ': it depends on the picture'})`;
  $('#summary').innerHTML = `<b>${w} × ${h}</b> · ${o.fps} fps · ${secs}${cover ? ` + ${COVER} s cover` : ''} · ${frames} frames<br>${esc(cfg.containers[o.container])} · ${o.quality}<br>${esc(cfg.languages.find((l) => l.code === o.lang).name)} · ${o.theme}${o.subs ? ' · subtitles' : ''}${o.typing ? ' · typing demo' : ''}`;
  $('#typing-on').checked = !!o.typing;
  $('#typing-pick').hidden = !o.typing;
  $('#cover-on').checked = cover;
  $('#cover-pick').hidden = !cover;
  $('#cover-end').setAttribute('aria-pressed', String(o.cover === 'end'));
  $('#cover-here').setAttribute('aria-pressed', String(cover && o.cover !== 'end'));
  const at = coverTime();
  $('#cover-status').textContent = !cover ? 'The video starts on its first frame.' : `The video opens on ${o.cover === 'end' ? 'its last frame' : `the frame at ${at === null ? `${(+o.cover).toFixed(2)} s` : fmt(at)}`} for ${COVER} s, in silence; the subtitles follow.`;
  const stage = $('#stage');
  stage.style.setProperty('--ar', String(cfg.formats[o.format].w / cfg.formats[o.format].h));
  stage.style.setProperty('--max-h', cfg.formats[o.format].h > cfg.formats[o.format].w ? '70vh' : '64vh');
}

// ---------------------------------------------------------------- voices of the account

if (cfg.key) {
  api('/api/voices').then((list) => {
    if (list.error) { $('#voice-id').innerHTML = `<option value="${esc(o.voiceId)}">${esc(o.voiceId)}</option>`; return; }
    if (!list.some((v) => v.id === o.voiceId)) list.unshift({ id: o.voiceId, name: o.voiceId, labels: {} });
    $('#voice-id').innerHTML = list.map((v) => `<option value="${esc(v.id)}"${v.id === o.voiceId ? ' selected' : ''}>${esc(v.name)}${v.labels?.accent ? ` · ${esc(v.labels.accent)}` : ''}${v.labels?.gender ? ` · ${esc(v.labels.gender)}` : ''}</option>`).join('');
  }).catch(() => {});
}

// ---------------------------------------------------------------- the timeline, the picture and the sound

let plan = null, lines = [], missing = 0, missingChars = 0, model = '', video = null, soundUrl = null;
/** What the soundtrack lacks: effects and music not made yet (they are made on demand, as they cost credits). */
let soundMissing = { effects: 0, music: false };
const frame = $('#view'), audio = new Audio();
audio.preload = 'auto';

/** Runs the work an option change needs, once, whatever the number of changes in between. */
let pending = 0, busy = null;
function schedule(level) {
  if (!level) return;
  pending = Math.max(pending, level);
  busy ??= (async () => {
    while (pending) {
      const level = pending;
      pending = 0;
      try {
        hideError();
        if (level >= 3) await loadPlan();
        if (level >= 2) await loadFrame();
        await loadSound(false);
      } catch (e) { showError(e.message); }
    }
    busy = null;
  })();
}

async function loadPlan(generate = false) {
  const r = await api(generate ? '/api/voice' : '/api/plan', o);
  ({ plan, lines, missing, missingChars, model } = r);
  window.__promoPlan = plan;
  paintOptions();
  paintVoiceStatus();
  paintChapters();
}

function loadFrame() {
  return new Promise((resolve) => {
    $('#loading').hidden = false;
    video = null;
    const q = new URLSearchParams({ lang: o.lang, format: o.format, length: o.length, theme: o.theme, cta: o.cta, fps: o.fps, embed: 1, t: time });
    if (o.subs) q.set('subs', 1);
    if (o.typing) q.set('typing', o.typing);
    frame.onload = async () => {
      for (let i = 0; i < 300; i++) {
        const p = frame.contentWindow?.__promo;
        if (p?.ready) { video = p; break; }
        if (p?.error) { showError(`The video failed: ${p.error}`); break; }
        await new Promise((r) => setTimeout(r, 50));
      }
      $('#loading').hidden = true;
      show(time);
      resolve();
    };
    frame.src = `/index.html?${q}`;
  });
}

async function loadSound(generate) {
  if (!video) return;
  const r = await api('/api/sound', { o, cues: video.cues(), generate });
  soundUrl = r.url;
  soundMissing = r.missing;
  paintVoiceStatus();
  // what ElevenLabs refused (a free plan has no music…) stays under the sound options until the next try
  if (generate) { $('#sound-problems').textContent = r.problems.join('\n'); $('#sound-problems').hidden = !r.problems.length; }
  const was = playing;
  if (audio.src !== new URL(r.url, location.href).href) {
    audio.src = r.url;
    if (was && sound) { audio.currentTime = time; audio.play().catch(() => {}); }
  }
  $('#wav').href = `${r.url}?download`;
  $('#wav').download = `skitchcraft-${o.lang}-${o.length}s.wav`;
}

function paintVoiceStatus() {
  const st = $('#voice-status'), gen = $('#generate');
  gen.hidden = true;
  if (!cfg.key) {
    st.innerHTML = o.voice ? 'No ElevenLabs key: the timing uses estimated line lengths, and the video has no voice or effects. Put <code>ELEVENLABS_API_KEY</code> in <code>promo/.env</code> and restart the studio.' : 'No voice-over.';
    return;
  }
  const n = lines.length, says = [], todo = [];
  if (!o.voice) says.push('No voice-over.');
  else if (missing) { says.push(`${missing} of ${n} lines are not spoken yet (${missingChars} characters).`); todo.push('voice-over'); }
  else says.push(`Voice-over ready: ${n} lines, ${model}${plan.tempo > 1.001 ? `, sped up ${plan.tempo.toFixed(2)}× to fit` : ''}.`);
  if (o.music === 'eleven' && soundMissing.music) todo.push('music');
  if (o.sfx && soundMissing.effects) todo.push(`${soundMissing.effects} sound effect${soundMissing.effects > 1 ? 's' : ''}`);
  if (todo.length) {
    says.push(`Not made yet: ${todo.join(', ')}. The preview plays without ${todo.length > 1 ? 'them' : 'it'}; the export makes ${todo.length > 1 ? 'them' : 'it'}.`);
    gen.hidden = false;
    gen.textContent = `Generate the ${todo.join(', ')} with ElevenLabs`;
  }
  st.textContent = says.join(' ');
}

$('#generate').addEventListener('click', async () => {
  const gen = $('#generate');
  gen.disabled = true;
  const label = gen.textContent;
  gen.textContent = 'Generating…';
  try {
    hideError();
    await loadPlan(true);
    await loadFrame();
    await loadSound(true);
  } catch (e) { showError(e.message); } finally { gen.disabled = false; gen.textContent = label; paintVoiceStatus(); }
});

// ---------------------------------------------------------------- playback

let time = 0, playing = false, loop = true, sound = true, from = 0, t0 = 0;
// before the first play, the player shows a frame where the title is up (the very first frame is empty)
let poster = true;
const POSTER = 1.9;
const fmt = (s) => `${String(Math.floor(s / 60)).padStart(2, '0')}:${(s % 60).toFixed(2).padStart(5, '0')}`;

function show(t) {
  time = Math.max(0, Math.min(plan ? plan.length : 30, t));
  // with a cover, the poster is the cover: what X shows before the video plays
  video?.draw(poster && time === 0 ? (coverTime() ?? POSTER) : time);
  const len = plan?.length ?? o.length;
  $('#tc').textContent = fmt(time);
  $('#tc-dur').textContent = fmt(len);
  const p = (100 * time) / len;
  $('#fill').style.width = `${p}%`;
  $('#knob').style.left = `${p}%`;
  $('#scrub').setAttribute('aria-valuenow', time.toFixed(2));
  const cur = plan ? plan.scenes.findLastIndex((s) => time >= s.start) : -1;
  document.querySelectorAll('#chapters li').forEach((li, i) => li.classList.toggle('on', i === cur));
}

function play() {
  if (!plan) return;
  poster = false;
  if (time >= plan.length - 0.05) time = 0;
  playing = true;
  document.body.classList.add('playing');
  $('#overlay-play').hidden = true;
  from = time; t0 = performance.now();
  if (sound && audio.src) { audio.currentTime = time; audio.play().catch(() => {}); }
  requestAnimationFrame(tick);
}
function pause() {
  playing = false;
  document.body.classList.remove('playing');
  audio.pause();
}
function seek(t) {
  poster = false;
  show(t);
  from = time; t0 = performance.now();
  if (sound && audio.src) audio.currentTime = time;
}
function tick() {
  if (!playing) return;
  let t = sound && audio.src && !audio.paused ? audio.currentTime : from + (performance.now() - t0) / 1000;
  if (t >= plan.length) {
    if (loop) { seek(0); if (sound && audio.src) audio.play().catch(() => {}); t = 0; } else { show(plan.length); pause(); return; }
  }
  show(t);
  requestAnimationFrame(tick);
}
const toggle = () => (playing ? pause() : play());
$('#play').addEventListener('click', toggle);
$('#overlay-play').addEventListener('click', play);
$('#stage').addEventListener('click', (e) => { if (e.target === $('#stage') || e.target === frame) toggle(); });

function setSound(on) {
  sound = on;
  $('#sound').setAttribute('aria-pressed', String(on));
  $('#sound-label').textContent = on ? 'Sound on' : 'Sound off';
  if (!on) audio.pause(); else if (playing && audio.src) { audio.currentTime = time; audio.play().catch(() => {}); }
  from = time; t0 = performance.now();
}
$('#sound').addEventListener('click', () => setSound(!sound));
$('#loop').addEventListener('click', () => { loop = !loop; $('#loop').setAttribute('aria-pressed', String(loop)); });
$('#full').addEventListener('click', () => (document.fullscreenElement ? document.exitFullscreen() : $('#stage').requestFullscreen()));

// the scrubber, with a tick at each scene
const scrub = $('#scrub');
const atX = (e) => { const r = scrub.getBoundingClientRect(); return Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)) * (plan?.length ?? o.length); };
scrub.addEventListener('pointerdown', (e) => {
  scrub.setPointerCapture(e.pointerId);
  const resume = playing;
  pause();
  seek(atX(e));
  const move = (ev) => seek(atX(ev));
  const up = () => { scrub.removeEventListener('pointermove', move); scrub.removeEventListener('pointerup', up); if (resume) play(); };
  scrub.addEventListener('pointermove', move);
  scrub.addEventListener('pointerup', up);
});

function paintChapters() {
  $('#ticks').innerHTML = plan.scenes.slice(1).map((s) => `<i style="left:${(100 * s.start) / plan.length}%"></i>`).join('');
  const rtl = o.lang === 'ar';
  $('#chapters').innerHTML = plan.scenes.map((s, i) => `<li class="${rtl ? 'dir-rtl' : ''}"><button type="button" data-t="${s.start}"><time>${fmt(s.start)}</time><b>${NAMES[s.id] ?? s.id}</b><span>${esc(lines[i] ?? '')}</span></button></li>`).join('');
  $('#scrub').setAttribute('aria-valuemax', String(plan.length));
  show(Math.min(time, plan.length));
}
$('#chapters').addEventListener('click', (e) => { const b = e.target.closest('button[data-t]'); if (b) seek(+b.dataset.t + 0.001); });

document.addEventListener('keydown', (e) => {
  if (MODE === 'app') return;
  if (e.target.closest('input, select, textarea') || e.metaKey || e.ctrlKey || e.altKey) return;
  const step = e.shiftKey ? 1 : 1 / o.fps;
  if (e.key === ' ') { e.preventDefault(); toggle(); }
  else if (e.key === 'ArrowRight') { e.preventDefault(); pause(); seek(time + step); }
  else if (e.key === 'ArrowLeft') { e.preventDefault(); pause(); seek(time - step); }
  else if (e.key === 'Home') seek(0);
  else if (e.key === 'End') seek((plan?.length ?? 0) - 1 / o.fps);
  else if (e.key === 'm' || e.key === 'M') setSound(!sound);
  else if (e.key === 'l' || e.key === 'L') $('#loop').click();
  else if (e.key === 'f' || e.key === 'F') $('#full').click();
});

// ---------------------------------------------------------------- export

let polling = null;
$('#export').addEventListener('click', async () => {
  try { hideError(); await api('/api/export', o); pollJobs(); } catch (e) { showError(e.message); }
});
$('#still').addEventListener('click', async () => {
  const b = $('#still');
  b.disabled = true;
  try {
    hideError();
    const { url } = await api('/api/still', { o, t: time });
    const a = Object.assign(document.createElement('a'), { href: `${url}?download`, download: '' });
    a.click();
  } catch (e) { showError(e.message); } finally { b.disabled = false; }
});

function jobProgress(j) {
  if (j.state === 'done') return 100;
  const f = j.total ? j.done / j.total : 0;
  return { queued: 0, voice: 5 * f, sound: 7, frames: 8 + 86 * f, encoding: 96 }[j.phase] ?? 0;
}
function jobState(j) {
  if (j.state === 'done') return `Done in ${Math.round((j.finished - j.started) / 1000)} s`;
  if (j.state === 'failed') return `Failed: ${j.error}`;
  if (j.state === 'cancelled') return 'Cancelled';
  if (j.phase === 'frames' && j.total) return `Frames ${j.done} / ${j.total}`;
  if (j.phase === 'voice' && j.total) return `Voice-over ${j.done + 1} / ${j.total}`;
  return PHASES[j.phase] ?? j.phase;
}
const painted = new Map();
function paintJobs(list) {
  $('#queue').hidden = !list.length;
  const ol = $('#jobs');
  for (const id of painted.keys()) if (!list.some((j) => j.id === id)) { painted.get(id).el.remove(); painted.delete(id); }
  for (const j of list) {
    let p = painted.get(j.id);
    if (!p) {
      const el = document.createElement('li');
      el.innerHTML = `<div class="job-head"><b>${esc(j.name)}</b><span class="state"></span><button type="button" class="btn" data-act></button></div><div class="bar"><i></i></div><div class="job-result" hidden></div>`;
      el.querySelector('[data-act]').addEventListener('click', async () => {
        const live = painted.get(j.id).job;
        await api(`/api/jobs/${j.id}/${live.state === 'queued' || live.state === 'running' ? 'cancel' : 'remove'}`, {}).catch((e) => showError(e.message));
        pollJobs();
      });
      ol.prepend(el);
      painted.set(j.id, p = { el, state: '' });
    }
    p.job = j;
    p.el.className = `job ${j.state}`;
    p.el.querySelector('.state').textContent = jobState(j);
    p.el.querySelector('.bar i').style.width = `${jobProgress(j)}%`;
    p.el.querySelector('[data-act]').textContent = j.state === 'queued' || j.state === 'running' ? 'Cancel' : 'Remove';
    if (j.state === 'done' && p.state !== 'done') {
      const res = p.el.querySelector('.job-result');
      const playable = !j.name.endsWith('.mov');
      res.innerHTML = `${playable ? `<video src="/files/${encodeURIComponent(j.file)}" controls playsinline preload="metadata"></video>` : ''}${j.problems?.length ? `<p class="job-problems">${j.problems.map(esc).join('<br>')}</p>` : ''}<div class="links"><a class="btn" href="/files/${encodeURIComponent(j.file)}?download" download>Download ${esc(j.file.split('.').pop().toUpperCase())}</a>${j.srt ? `<a class="btn" href="/files/${encodeURIComponent(j.srt)}?download" download>Subtitles (SRT)</a>` : ''}</div>`;
      res.hidden = false;
    }
    p.state = j.state;
  }
}
async function pollJobs() {
  clearTimeout(polling);
  const list = await api('/api/jobs').catch(() => null);
  if (list) paintJobs(list);
  if (list?.some((j) => j.state === 'queued' || j.state === 'running')) polling = setTimeout(pollJobs, 600);
}

function showError(msg) { const el = $('#error'); el.textContent = msg; el.hidden = false; }
function hideError() { $('#error').hidden = true; }

if (MODE === 'app') (await import('./app.js')).start({ cfg, api, esc, pollJobs });
else { paintOptions(); schedule(3); }
pollJobs();
