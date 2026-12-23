// The studio's "App demo" video: the real app, used by a pointer, recorded frame by frame on the server
// (app-demo/pipeline.mjs). It cannot be drawn live like the promo, so the player plays a quick draft of the current
// setup (DRAFT in app-demo/pipeline.mjs), recorded again when a setting that changes the picture or the sound changes.

import { CONTAINER_NOTES, estimateSize, formatSize } from '/plan.js';

const $ = (s) => document.querySelector(s);
const NAMES = { open: 'Open', annotate: 'Annotate', steps: 'Steps', restyle: 'Restyle', stamps: 'Stamps', redact: 'Redact', history: 'History', keyboard: 'Keyboard', share: 'Share', edit: 'Edit', folder: 'Folder', pdf: 'PDF', theme: 'Theme' };
const DRAFT_PHASES = { setup: 'Building the app', sound: 'Making the sound', frames: 'Recording', encoding: 'Encoding' };
/** What only the export changes: a change of these does not record a new draft. */
const EXPORT_ONLY = ['res', 'fps', 'quality', 'container'];

export function start({ cfg, api, esc, pollJobs }) {
  const A = cfg.app;
  const o = { ...A.defaults };
  const BOOL = ['sfx', 'keys', 'zoom'];
  const q = new URLSearchParams(location.search);
  for (const k of Object.keys(o)) if (q.has(k)) o[k] = BOOL.includes(k) ? q.get(k) === '1' : q.get(k);
  o.length = +o.length; o.fps = +o.fps;
  const keepUrl = () => {
    const p = new URLSearchParams({ video: 'app' });
    for (const [k, v] of Object.entries(o)) if (String(v) !== String(A.defaults[k])) p.set(k, BOOL.includes(k) ? (v ? '1' : '0') : v);
    history.replaceState(null, '', `${location.pathname}?${p}`);
  };

  /** A row of radio buttons; replaces `el` (the promo's own listeners go with the old one). */
  function seg(el, key, values, label = (v) => v) {
    const fresh = el.cloneNode(false);
    el.replaceWith(fresh);
    fresh.innerHTML = values.map((v) => `<label><input type="radio" name="app-${key}" value="${esc(v)}"${String(v) === String(o[key]) ? ' checked' : ''}><span>${esc(label(v))}</span></label>`).join('');
    fresh.addEventListener('change', (e) => set(key, typeof o[key] === 'number' ? +e.target.value : e.target.value));
    return fresh;
  }
  seg($('#length'), 'length', A.lengths, (v) => `${v} s`);
  seg($('#theme'), 'theme', cfg.themes, (v) => (v === 'light' ? 'Light' : 'Dark'));
  seg($('#app-format'), 'format', Object.keys(A.formats));
  seg($('#app-fps'), 'fps', cfg.fps);
  seg($('#app-quality'), 'quality', cfg.qualities, (v) => v[0].toUpperCase() + v.slice(1));
  const containers = seg($('#app-container'), 'container', Object.keys(cfg.containers), (v) => v.toUpperCase());
  for (const input of containers.querySelectorAll('input')) input.closest('label').title = [cfg.containers[input.value], ...CONTAINER_NOTES[input.value].pros, ...CONTAINER_NOTES[input.value].cons].join('\n');
  seg($('#app-platform'), 'platform', A.platforms, (v) => (v === 'mac' ? 'Mac (⌘)' : 'Windows (Ctrl)'));
  seg($('#app-music'), 'music', cfg.music, (v) => ({ none: 'No music', synth: 'Synth (free)', eleven: 'ElevenLabs' })[v]);
  if (!cfg.key) { const m = $('#app-music input[value="eleven"]'); m.disabled = true; m.closest('label').title = 'Needs ELEVENLABS_API_KEY'; if (o.music === 'eleven') o.music = 'synth'; }
  $('#app-lang').innerHTML = cfg.languages.map((l) => `<option value="${l.code}"${l.code === o.lang ? ' selected' : ''}>${esc(l.name)} (${l.code})</option>`).join('');
  $('#app-lang').addEventListener('change', (e) => set('lang', e.target.value));
  $('#app-res').addEventListener('change', (e) => set('res', e.target.value));
  for (const k of BOOL) { $(`#app-${k}`).checked = o[k]; $(`#app-${k}`).addEventListener('change', (e) => set(k, e.target.checked)); }

  // a custom cut: the scenes ticked, in the storyboard's order
  $('#app-scenes').innerHTML = A.scenes.map((id) => `<label><input type="checkbox" value="${id}"><span>${esc(NAMES[id] ?? id)}</span></label>`).join('');
  $('#app-custom').checked = !!o.scenes;
  $('#app-custom').addEventListener('change', (e) => set('scenes', e.target.checked ? A.storyboards[o.length].split(' ').join(',') : ''));
  $('#app-scenes').addEventListener('change', () => {
    const ids = [...$('#app-scenes').querySelectorAll('input:checked')].map((i) => i.value);
    set('scenes', ids.length ? ids.join(',') : A.scenes[0]);
  });

  let plan = null, poll = null, wanted = '';
  const video = $('#app-video');

  function set(key, value) {
    o[key] = value;
    keepUrl();
    paint();
    if (!EXPORT_ONLY.includes(key)) load();
  }

  function paint() {
    const f = A.formats[o.format], px = f.sizes[o.res];
    $('#app-format-use').textContent = f.use;
    $('#app-res').innerHTML = A.resolutions.map((r) => `<option value="${r}"${r === o.res ? ' selected' : ''}>${r} — ${f.sizes[r].w} × ${f.sizes[r].h}</option>`).join('');
    const custom = !!o.scenes, shown = custom ? o.scenes.split(',') : A.storyboards[o.length].split(' ');
    for (const box of $('#app-scenes').querySelectorAll('input')) { box.checked = shown.includes(box.value); box.disabled = !custom; }
    $('#app-custom').checked = custom;
    const len = plan?.length ?? o.length, size = estimateSize({ format: '16:9', res: '1080p', fps: o.fps, quality: o.quality, container: o.container, seconds: len });
    // estimateSize knows the promo's frames: scale its estimate by the number of pixels
    const k = (px.w * px.h) / (1920 * 1080);
    $('#app-container-size').innerHTML = `Estimated size: <b>≈ ${formatSize(size.bytes * k)}</b> (${formatSize(size.low * k)} to ${formatSize(size.high * k)}: it depends on the picture)`;
    $('#app-summary').innerHTML = `<b>${px.w} × ${px.h}</b> · ${o.fps} fps · ${len.toFixed(1)} s · ${Math.round(len * o.fps)} frames<br>${esc(cfg.containers[o.container])} · ${o.quality}<br>${esc(cfg.languages.find((l) => l.code === o.lang).name)} · ${o.theme} · ${o.platform === 'mac' ? 'Mac' : 'Windows'} pointer${o.keys ? ' · key badge' : ''}`;
    $('#app-sound-note').textContent = o.sfx && !cfg.key ? 'No ElevenLabs key: only the effects already in promo/.cache play.' : '';
    const stage = $('#app-stage'), v = A.formats[o.format];
    stage.style.setProperty('--ar', String(v.w / v.h));
    stage.style.setProperty('--max-h', v.h > v.w ? '70vh' : '64vh');
  }

  function paintChapters() {
    const fmt = (s) => `${String(Math.floor(s / 60)).padStart(2, '0')}:${(s % 60).toFixed(2).padStart(5, '0')}`;
    $('#app-chapters').innerHTML = plan.scenes.map((s) => `<li><button type="button" data-t="${s.start}"><time>${fmt(s.start)}</time><b>${esc(NAMES[s.id] ?? s.id)}</b><span>${s.enter === 'cut' ? 'Cut: the app reopens on another file' : ''}</span></button></li>`).join('');
  }
  $('#app-chapters').addEventListener('click', (e) => { const b = e.target.closest('button[data-t]'); if (b) { video.currentTime = +b.dataset.t + 0.01; video.play().catch(() => {}); } });
  video.addEventListener('timeupdate', () => {
    if (!plan) return;
    const cur = plan.scenes.findLastIndex((s) => video.currentTime >= s.start);
    document.querySelectorAll('#app-chapters li').forEach((li, i) => li.classList.toggle('on', i === cur));
  });

  /** The timeline now, then the draft: asked for until it is recorded (or a newer setup replaces it). */
  async function load(retry = false) {
    const setup = JSON.stringify(o);
    wanted = setup;
    clearTimeout(poll);
    hideError();
    try {
      ({ plan } = await api('/api/app/plan', o));
      paint();
      paintChapters();
    } catch (e) { showError(e.message); return; }
    $('#app-loading').hidden = false;
    $('#app-loading-text').textContent = 'Recording a draft';
    let first = retry;
    const ask = async () => {
      if (wanted !== setup) return;
      try {
        const d = await api('/api/app/draft', { ...o, retry: first });
        first = false;
        if (wanted !== setup) return;
        if (d.state === 'done') {
          $('#app-loading').hidden = true;
          // the scenes really recorded: one the app no longer matches is left out
          if (d.plan) { plan = d.plan; paint(); paintChapters(); }
          if (!video.src.endsWith(d.url)) { video.src = d.url; video.load(); }
          $('#app-draft-note').textContent = `Draft: ${cfg.app.draft.res}, ${cfg.app.draft.fps} fps. The export records it again at the settings on the right.`;
          if (d.problems?.length) showError(d.problems.join('\n'), d.skipped?.length > 0);
          return;
        }
        if (d.state === 'failed') {
          $('#app-loading').hidden = true;
          showError(`The draft failed: ${d.error}`, true);
          return;
        }
        $('#app-loading-text').textContent = d.phase === 'frames' && d.total ? `Recording a draft: ${d.done} / ${d.total} frames` : `${DRAFT_PHASES[d.phase] ?? 'Recording a draft'}…`;
      } catch (e) { showError(e.message); }
      poll = setTimeout(ask, 700);
    };
    ask();
  }

  $('#app-export').addEventListener('click', async () => {
    try { hideError(); await api('/api/export', { ...o, video: 'app' }); pollJobs(); } catch (e) { showError(e.message); }
  });
  $('#app-still').addEventListener('click', async () => {
    const b = $('#app-still');
    b.disabled = true;
    const label = b.textContent;
    b.textContent = 'Recording up to this frame…';
    try {
      hideError();
      const { url } = await api('/api/still', { o: { ...o, video: 'app' }, t: video.currentTime || 0 });
      Object.assign(document.createElement('a'), { href: `${url}?download`, download: '' }).click();
    } catch (e) { showError(e.message); } finally { b.disabled = false; b.textContent = label; }
  });

  function showError(msg, retry = false) {
    const el = $('#app-error');
    el.textContent = msg;
    if (retry) {
      const b = Object.assign(document.createElement('button'), { type: 'button', className: 'btn', textContent: 'Try again' });
      b.addEventListener('click', () => load(true));
      el.append(' ', b);
    }
    el.hidden = false;
  }
  function hideError() { $('#app-error').hidden = true; }

  paint();
  load();
}
