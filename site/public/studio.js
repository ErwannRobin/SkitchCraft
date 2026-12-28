// The recording demo: a made-up screen, the app's recording bar, the camera bubble and live drawing. What happens while
// it "records" is kept frame by frame and plays back in the app's window, where the whole video can be annotated.
import { glyph, icon } from './icons.js';
import { band, palette, statusbar, topbar } from './window.js';
import { key, t } from './i18n.js';
import * as ink from './ink.js';

const W = 1200, H = 720, BASE = 2.4, LIMIT = 60; // the recorded area, in points; the longest take, in seconds
const SWATCHES = ['Pink', 'Red', 'Orange', 'Yellow', 'Green', 'Blue', 'White'].map((name) => ink.PALETTE.find((p) => p[0] === name));
const ITEMS = [
  ['arrow', t('Arrow'), { tool: 'arrow' }], ['roundRect', t('Rectangle'), { tool: 'shape', shape: 'roundRect' }], ['ellipse', t('Ellipse'), { tool: 'shape', shape: 'ellipse' }],
  ['line', t('Line'), { tool: 'shape', shape: 'line' }], ['pen', t('Pen'), { tool: 'pen', pen: 'pen' }], ['highlighter', t('Highlighter'), { tool: 'pen', pen: 'highlighter' }],
  ['text', t('Text'), { tool: 'text' }], ['marker', t('Step marker'), { tool: 'marker' }],
];
const fmt = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
const ease = (t) => (t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2);
const mix = (a, b, t) => a + (b - a) * t;
const seg = (t, a, b) => ink.clamp((t - a) / (b - a), 0, 1);

// The screen being recorded: someone exporting a report. Everything is a function of the time, so playback shows the
// same moments again. Colors are CSS variables: the screen follows the page's theme.
const SCENE = `
<rect class="sn-wall" width="${W}" height="${H}"/><path class="sn-hill" d="M0 560C220 440 420 620 640 520S1020 380 1200 470V720H0Z"/><path class="sn-hill2" d="M0 640C260 560 520 690 780 610S1080 560 1200 600V720H0Z"/>
<g transform="translate(150 64)"><rect class="sn-win" width="900" height="560" rx="12"/><path class="sn-bar" d="M12 0H888A12 12 0 0 1 900 12V44H0V12A12 12 0 0 1 12 0Z"/>
  <circle cx="22" cy="22" r="6" fill="#ff5f57"/><circle cx="42" cy="22" r="6" fill="#febc2e"/><circle cx="62" cy="22" r="6" fill="#28c840"/><rect class="sn-url" x="250" y="10" width="400" height="24" rx="8"/><text class="sn-t2" x="450" y="27" text-anchor="middle" font-size="13">lumen.example/reports</text>
  <rect class="sn-side" y="44" width="180" height="516"/><path class="sn-side" d="M0 548V560H12Z"/>
  <g font-size="14">${[t('Overview'), t('Customers'), t('Reports'), t('Billing'), t('Settings')].map((s, i) => `${i === 2 ? `<rect class="sn-pick" x="14" y="${108 + i * 40}" width="152" height="34" rx="8"/>` : ''}<rect class="sn-dot" x="28" y="${119 + i * 40}" width="12" height="12" rx="3"/><text class="sn-st" x="50" y="${130 + i * 40}">${s}</text>`).join('')}</g><text class="sn-st" x="28" y="86" font-size="18" font-weight="700">Lumen</text>
  <text class="sn-t1" x="212" y="94" font-size="24" font-weight="700">${t('Monthly report')}</text><text class="sn-t2" x="212" y="118" font-size="13">${t('October 2026')}</text>
  <g data-sn="export"><rect x="752" y="70" width="116" height="40" rx="9" fill="#4f6bff"/><text x="810" y="95" text-anchor="middle" font-size="15" font-weight="600" fill="#fff">${t('Export')}</text></g>
  <g font-size="13">${[[t('Revenue'), '$48,210'], [t('Orders'), '1,284'], [t('Refunds'), '23']].map(([a, b], i) => `<rect class="sn-card" x="${212 + i * 222}" y="144" width="206" height="84" rx="10"/><text class="sn-t2" x="${230 + i * 222}" y="172">${a}</text><text class="sn-t1" x="${230 + i * 222}" y="206" font-size="26" font-weight="700">${b}</text>`).join('')}</g>
  <rect class="sn-card" x="212" y="246" width="650" height="290" rx="10"/><g data-sn="bars">${[92, 118, 104, 150, 136, 176, 160, 198, 184, 214].map((h, i) => `<rect x="${244 + i * 60}" y="${506 - h}" width="34" height="${h}" rx="5" fill="#4f6bff" opacity="${0.35 + i * 0.06}"/>`).join('')}</g>
  <g data-sn="menu" font-size="15"><rect class="sn-menu" x="700" y="118" width="168" height="126" rx="10"/><rect data-sn="hover" class="sn-pick2" x="706" y="124" width="156" height="36" rx="7"/><text class="sn-t1" x="722" y="147">PDF</text><text class="sn-t1" x="722" y="186">CSV</text><text class="sn-t1" x="722" y="225">${t('Spreadsheet')}</text></g>
  <g data-sn="toast"><rect class="sn-menu" x="572" y="456" width="290" height="66" rx="12"/><text class="sn-t1" x="594" y="484" font-size="14" font-weight="600" data-sn="toast-text">${t('Preparing {file}', { file: 'report.csv' })}</text><rect class="sn-track" x="594" y="498" width="246" height="7" rx="3.5"/><rect data-sn="fill" x="594" y="498" width="10" height="7" rx="3.5" fill="#34c759"/></g></g>
<path data-sn="cursor" d="M0 0V23L5.6 17.8 9.4 26.4 13.4 24.6 9.7 16.3H17Z" fill="#111" stroke="#fff" stroke-width="1.8" stroke-linejoin="round"/>`;
const LOOP = 15;
// where the mouse is, [time, x, y]
const PATH = [[0, 620, 520], [1.2, 620, 520], [2.6, 950, 158], [4.6, 950, 158], [5.8, 958, 246], [9.2, 958, 246], [10.6, 700, 420], [13, 700, 420], [15, 620, 520]];
const SWITCH = (v) => (v ? '' : 'none');
const PICK = t('Pick this one');
const READY = t('{file} is ready', { file: 'report.csv' }), PREPARING = t('Preparing {file}', { file: 'report.csv' });
function playScene(root, time) {
  const t = time % LOOP, q = (s) => root.querySelector(`[data-sn="${s}"]`);
  let i = 0;
  while (i < PATH.length - 2 && t > PATH[i + 1][0]) i++;
  const [t0, x0, y0] = PATH[i], [t1, x1, y1] = PATH[i + 1], f = ease(seg(t, t0, t1));
  q('cursor').setAttribute('transform', `translate(${mix(x0, x1, f).toFixed(1)} ${mix(y0, y1, f).toFixed(1)})`);
  q('export').style.opacity = t > 2.9 && t < 3.1 ? 0.6 : 1;
  q('menu').style.display = SWITCH(t > 3.05 && t < 9.4);
  q('hover').setAttribute('y', t > 5.4 ? 163 : 124);
  q('toast').style.display = SWITCH(t > 9.4 && t < 14);
  q('fill').setAttribute('width', (246 * ease(seg(t, 9.4, 12))).toFixed(1));
  q('toast-text').textContent = t > 12 ? READY : PREPARING;
}

// The person in the bubble (drawn; nothing here uses your camera).
const PERSON = `<svg viewBox="0 0 100 100" preserveAspectRatio="xMidYMid slice" aria-hidden="true"><rect width="100" height="100" fill="#c9d6ea"/><rect x="60" y="8" width="30" height="38" rx="2" fill="#e9eff8"/><path d="M75 8V46M60 27H90" stroke="#b7c5dc" stroke-width="1.600"/><rect y="62" width="34" height="3" fill="#a9b8d1"/><rect x="4" y="48" width="5" height="14" fill="#d9677f"/><rect x="10" y="44" width="4" height="18" fill="#5f7fb8"/><rect x="15" y="50" width="6" height="12" fill="#e2b65a"/>
<g class="pr-body"><path d="M14 104C16 80 34 74 50 74S84 80 86 104Z" fill="#33508f"/><path d="M42 66H58V77C54 82 46 82 42 77Z" fill="#c98e6b"/></g><g class="pr-head"><path d="M28 44C26 24 38 14 51 14S76 25 72 46L68 62H32Z" fill="#3a2a24"/><ellipse cx="50" cy="48" rx="18" ry="22" fill="#dba381"/><path d="M31 44C33 30 43 28 50 28S68 31 69 44C62 40 58 36 55 32 50 38 40 42 31 44Z" fill="#3a2a24"/><g class="pr-eyes"><ellipse cx="43" cy="48" rx="2" ry="2.400" fill="#2a1d18"/><ellipse cx="57" cy="48" rx="2" ry="2.400" fill="#2a1d18"/></g><path d="M39.500 43.500Q43 41.800 46 43.200M54 43.200Q57 41.800 60.500 43.500" stroke="#3a2a24" stroke-width="1.300" fill="none" stroke-linecap="round"/><path d="M50 50Q48 55 50.500 56" stroke="#b97f5e" stroke-width="1.200" fill="none" stroke-linecap="round"/><ellipse class="pr-mouth" cx="50" cy="62" rx="4.600" ry="2" fill="#8d3f3f"/></g></svg>`.replace(/(\.\d*?[1-9])0+(?=[^\d])/g, '$1');

export function createStudio({ root, hint, toast, reducedMotion }) {
  const st = { color: '#f0326e', outline: '#ffffff', size: 'l', shape: 'roundRect', fill: false, pen: 'pen', redact: 'pixelate' };
  let view = 'record', phase = 'paused', seconds = 0, frames = [], clock = 0, last = 0;
  let mic = true, cam = { on: true, x: 24, y: H - 24 - 170, d: 170, full: false, saved: null };
  let active = null, drawOn = false, camSel = false, items = [], draft = null, gesture = null, editor = null;
  let play = null, introOn = !reducedMotion, introStep = 0, visible = false, seen = false;

  root.innerHTML = `<div class="st-desk" data-desk>
      <div class="st-screen" data-screen><svg class="st-scene" viewBox="0 0 ${W} ${H}" aria-hidden="true">${SCENE}</svg>
        <div class="cam-disc st-cam" data-cam title="${t('Drag to move it, drag its edge to resize it, double-click to fill the screen')}">${PERSON}</div>
        <svg class="st-ink" viewBox="0 0 ${W} ${H}" role="img" aria-label="${t('Drawings on the recorded screen')}"></svg>
        <div class="live-frame" data-frame aria-hidden="true"><span class="live-frame-label">${t('Paused')}</span></div></div>
      <div class="st-barwrap" data-barwrap></div></div>
    <div class="win st-win" data-win tabindex="-1" hidden></div>`;
  const $ = (s) => root.querySelector(s);
  const screen = $('[data-screen]'), svg = $('.st-ink'), camEl = $('[data-cam]');
  const w = () => BASE * ink.SIZES[st.size];
  const border = () => 3 * ink.SIZES[st.size];
  let ring = { color: st.color, width: border() };

  // ---------------------------------------------------------------- the recording bar

  function bar() {
    const paused = phase === 'paused', label = seconds > 0 ? key('Resume') : key('Record'); // shown through t()
    const toggle = (id, on, text, ic, cls = '') => `<button type="button" class="rec-toggle${cls}" aria-pressed="${on}" aria-label="${text}" data-rec="${id}">${icon(ic, 16)}<span>${text}</span></button>`;
    $('[data-barwrap]').innerHTML = `<div class="rec-bar${paused ? ' rec-paused' : ''}" role="toolbar" aria-label="${t('Recording')}">
      <div class="rec-row"><span class="record-dot" aria-hidden="true"></span><span class="rec-time" data-time>${fmt(seconds)}</span>
        <button type="button" class="rec-play${paused ? ' ready' : ''}" data-rec="play" aria-label="${t(paused ? label : 'Pause')}"><span class="${paused ? 'rec-resume-icon' : 'rec-pause-icon'}" aria-hidden="true"></span><span class="rec-swap" aria-hidden="true">${[key('Record'), key('Resume'), key('Pause')].map((l) => `<span class="${l === (paused ? label : 'Pause') ? '' : 'off'}">${t(l)}</span>`).join('')}</span></button>
        <span class="rec-sep" aria-hidden="true"></span>${toggle('mic', mic, t('Microphone'), 'mic')}${toggle('cam', cam.on, t('Camera'), 'camera', camSel ? ' rec-selected' : '')}
        <button type="button" class="rec-icon" aria-pressed="${cam.on && cam.full}" aria-label="${cam.full ? t('Exit fullscreen') : t('Fullscreen')}" title="${cam.full ? t('Exit fullscreen') : t('Fullscreen')}" data-rec="full">${icon('full', 16)}</button>
        <span class="rec-sep" aria-hidden="true"></span><button type="button" class="rec-discard" title="${t('Discard the recording')}" aria-label="${t('Discard the recording')}" data-rec="cancel"><svg width="10" height="10" viewBox="0 0 10 10" aria-hidden="true"><path d="M1.5 1.5l7 7M8.5 1.5l-7 7" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/></svg></button>
        <button type="button" class="rec-stop" data-rec="stop"><span class="rec-stop-square" aria-hidden="true"></span>${t('Stop')}</button></div>
      <div class="rec-row rec-tools" role="group" aria-label="${t('Draw')}">${ITEMS.map(([id, text]) => `<button type="button" class="rec-tool" aria-pressed="${drawOn && !camSel && active === id}" aria-label="${text}" title="${text}" data-item="${id}">${glyph(id, 18)}</button>`).join('')}
        <span class="rec-sep" aria-hidden="true"></span>${SWATCHES.map(([name, c]) => `<button type="button" class="rec-swatch" aria-pressed="${c === st.color}" aria-label="${t(name)}" title="${t(name)}" style="background:${c}" data-color="${c}"></button>`).join('')}
        <span class="rec-sep" aria-hidden="true"></span><button type="button" class="rec-tool" aria-label="${t('Size')}" title="${t('Size')}" data-rec="size">${glyph(active && active !== 'text' ? active : 'pen', { s: 11, m: 14, l: 17.5, xl: 21, xxl: 24 }[st.size])}</button>
        <span class="rec-sep" aria-hidden="true"></span><button type="button" class="rec-tool" aria-label="${t('Undo')}" title="${t('Undo')}" data-rec="undo">${icon('undo', 16)}</button><button type="button" class="rec-tool" aria-label="${t('Clear')}" title="${t('Clear')}" data-rec="clear">${icon('clearall', 16)}</button></div></div>`;
  }
  function refreshBar() {
    const f = document.activeElement, key = root.contains(f) ? ['rec', 'item', 'color'].filter((x) => f.dataset[x]).map((x) => `[data-${x}="${f.dataset[x]}"]`)[0] : null;
    if (view === 'record') bar(); else paintWindow();
    $('[data-frame]').hidden = view !== 'record' || phase === 'rec';
    svg.style.pointerEvents = drawing() ? 'auto' : 'none';
    svg.style.cursor = !drawing() ? '' : tool() === 'text' ? 'text' : ink.toolCursor(active === 'marker' ? 'marker' : active, st.color);
    if (key) root.querySelector(key)?.focus({ preventScroll: true });
  }
  const tool = () => ITEMS.find((i) => i[0] === active)?.[2].tool ?? null;
  const drawing = () => drawOn && !camSel && !!active;
  function pick(id, force) {
    closeText(true);
    if (!force && drawOn && !camSel && active === id) drawOn = false;
    else { active = id; drawOn = true; camSel = false; Object.assign(st, ITEMS.find((i) => i[0] === id)[2]); }
    refreshBar();
  }
  function restyle(patch) {
    Object.assign(st, patch);
    if (camSel) ring = { color: st.color, width: border() };
    refreshBar(); paintCam(cam);
  }

  // ---------------------------------------------------------------- painting

  function paintCam(c) {
    camEl.hidden = !c.on;
    camEl.classList.toggle('cam-full', c.full);
    const u = screen.clientWidth / W;
    const b = c.full ? { x: 0, y: 0, w: W, h: H } : { x: c.x, y: c.y, w: c.d, h: c.d };
    camEl.style.cssText = `left:${(b.x / W) * 100}%;top:${(b.y / H) * 100}%;width:${(b.w / W) * 100}%;height:${(b.h / H) * 100}%;box-shadow:${c.full ? 'none' : `0 0 0 ${(ring.width * u).toFixed(1)}px ${ring.color}, 0 6px 20px rgba(0,0,0,.35)`}`;
  }
  function paintInk(list, d) { svg.innerHTML = ink.defs(W, H) + ink.drawAll(d ? [...list, d] : list); }
  const paintLive = () => paintInk(items, draft);

  // ---------------------------------------------------------------- time

  function tick(now) {
    const dt = Math.min(0.1, (now - last) / 1000 || 0);
    last = now;
    if (!visible) return;
    if (view === 'record') {
      if (phase === 'rec') clock += dt; // the made-up screen waits while the recording is paused
      playScene(screen, clock);
      if (introOn) intro(dt);
      if (phase === 'rec') {
        seconds += dt;
        frames.push({ t: seconds, scene: clock, items, draft, cam: { ...cam }, ring });
        const el = $('[data-time]');
        if (el) el.textContent = fmt(seconds);
        if (seconds >= LIMIT) stop();
      }
      paintLiveIfDue();
    } else if (play?.on) {
      play.t += dt;
      if (play.t >= play.end) { if (play.loop) play.t = play.start; else { play.t = play.end; play.on = false; paintWindow(); } }
      showFrame();
    }
    requestAnimationFrame(tick);
  }
  let liveKey = null;
  function paintLiveIfDue() { const key = [items, draft]; if (!liveKey || key[0] !== liveKey[0] || key[1] !== liveKey[1]) { liveKey = key; paintLive(); } }
  function run() { last = performance.now(); requestAnimationFrame(tick); }

  // ---------------------------------------------------------------- the opening take: a circle, an arrow and a word, drawn live

  let introT = 0;
  const INTRO = [
    { at: 2.4, d: 0.9, make: (f) => ({ kind: 'ellipse', x: 886, y: 118, width: 144 * f, height: 72 * f, w: 5, color: '#f0326e' }) },
    { at: 4, d: 0.6, make: (f) => ({ kind: 'arrow', a: { x: 620, y: 330 }, via: null, b: { x: 620 + 222 * f, y: 330 - 84 * f }, w: 14, color: '#f0326e' }) },
    { at: 4.9, d: 0.8, make: (f) => ({ kind: 'text', x: 396, y: 316, size: 40, color: '#f0326e', text: PICK.slice(0, Math.ceil(PICK.length * f)) }) },
  ];
  function intro(dt) {
    introT += dt;
    if (introT < 0.8) return;
    if (phase === 'paused' && introStep === 0 && !frames.length) { clock = 0; introT = 0.8; phase = 'rec'; refreshBar(); }
    const t = introT - 0.8, s = INTRO[introStep];
    if (s && t >= s.at) {
      const f = ease(ink.clamp((t - s.at) / s.d, 0.02, 1));
      if (f < 1) { draft = s.make(f); active = ['ellipse', 'arrow', 'text'][introStep]; } else { items = [...items, s.make(1)]; draft = null; introStep++; }
      if (!drawOn || root.querySelector('.rec-tool[aria-pressed="true"]')?.dataset.item !== active) { drawOn = true; refreshBar(); }
    }
    if (!s && t > 7.2) { introOn = false; phase = 'paused'; drawOn = false; refreshBar(); say(); }
  }
  function takeOver() {
    if (!introOn) return;
    introOn = false;
    draft = null;
    say();
  }
  function say(text) { hint.textContent = text ?? (phase === 'rec' ? t('Recording. Pick a tool and draw; press Stop to play it back.') : t('Your turn: press Resume, pick a tool and draw while it records. Stop plays it back.')); }

  // ---------------------------------------------------------------- bar actions

  function stop() {
    closeText(true);
    draft = null; gesture = null;
    if (!frames.length) { toast(t('Nothing was recorded.')); return; }
    phase = 'paused'; view = 'play'; drawOn = false; camSel = false; active = null; introOn = false;
    play = { t: 0, on: !reducedMotion, loop: false, muted: false, start: 0, end: frames[frames.length - 1].t, full: frames[frames.length - 1].t, marks: [] };
    const now = new Date(), two = (v) => String(v).padStart(2, '0');
    play.name = `${t('Screen Recording {date} at {time}', { date: `${now.getFullYear()}-${two(now.getMonth() + 1)}-${two(now.getDate())}`, time: `${two(now.getHours())}.${two(now.getMinutes())}` })}.mov`;
    $('[data-desk]').hidden = true;
    $('[data-win]').hidden = false;
    paintWindow(true);
    $('[data-stage]').prepend(screen);
    refreshBar(); showFrame();
    say(t('The recording opens for editing: draw on it and the marks stay for the whole video. The handles at the ends of the scrubber trim it.'));
  }
  function again() {
    closeText(false);
    view = 'record'; phase = 'paused'; frames = []; seconds = 0; items = []; draft = null; play = null; clock = 0; active = null; drawOn = false;
    $('[data-desk]').prepend(screen);
    $('[data-desk]').hidden = false;
    $('[data-win]').hidden = true;
    refreshBar(); paintLive(); paintCam(cam);
    say(t('Press Record when you are ready. A recording starts paused, so you have time to set up.'));
  }
  const REC = {
    play: () => { phase = phase === 'rec' ? 'paused' : 'rec'; refreshBar(); say(); },
    mic: () => { mic = !mic; refreshBar(); },
    cam: () => { cam = { ...cam, on: !cam.on, full: cam.on ? false : cam.full }; if (cam.on) mic = true; else camSel = false; refreshBar(); paintCam(cam); },
    full: () => fullscreen(),
    cancel: again,
    stop,
    size: () => { const k = Object.keys(ink.SIZES); restyle({ size: k[(k.indexOf(st.size) + 1) % k.length] }); },
    undo: () => { items = items.slice(0, -1); refreshBar(); },
    clear: () => { items = []; refreshBar(); },
  };
  function fullscreen() {
    if (!cam.on) { mic = true; cam = { ...cam, on: true, full: true }; } else cam = { ...cam, full: !cam.full };
    refreshBar(); paintCam(cam);
  }
  root.addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    const d = b.dataset;
    if (d.rec || d.item || d.color) takeOver();
    if (d.rec) REC[d.rec]?.();
    else if (d.item) pick(d.item);
    else if (d.color) restyle({ color: d.color });
    else if (d.play) PLAY[d.play]?.();
    else if (d.tool) { const map = { arrow: 'arrow', text: 'text', shape: st.shape, pen: st.pen }[d.tool]; if (map) pick(map); else toast(t('Redaction and crop work on videos in the app too.')); }
    else if (d.well === 'color') { const i = ink.PALETTE.findIndex((p) => p[1] === st.color); restyle({ color: ink.PALETTE[(i + 1) % ink.PALETTE.length][1] }); }
    else if (d.well === 'size') REC.size();
    else if (d.do === 'undo-video') { play.marks = play.marks.slice(0, -1); showFrame(); }
  });

  // ---------------------------------------------------------------- live drawing

  const at = (e) => { const r = svg.getBoundingClientRect(); return { x: ((e.clientX - r.left) / r.width) * W, y: ((e.clientY - r.top) / r.height) * H }; };
  const put = (it) => { if (view === 'record') items = [...items, it]; else { play.marks = [...play.marks, it]; showFrame(); } };
  function closeText(save) {
    const ed = editor;
    if (!ed) return;
    editor = null;
    const text = ed.input.value.trim();
    ed.input.remove();
    if (save && text) put({ kind: 'text', x: ed.p.x, y: ed.p.y, size: ed.size, color: ed.color, text });
  }
  function openText(p) {
    closeText(true);
    const size = 8 * w(), input = document.createElement('input'), u = screen.clientWidth / W;
    input.className = 'text-input';
    input.maxLength = 50;
    input.setAttribute('aria-label', t('Text to put on the screen'));
    const pos = { x: Math.min(p.x, W * 0.72), y: p.y - size / 2 };
    input.style.cssText = `left:${(pos.x / W) * 100}%;top:${(pos.y / H) * 100}%;font:bold ${Math.max(12, size * u)}px/1.1 ${ink.FONT};color:${st.color};width:${((W - pos.x) / W) * 92}%`;
    input.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Enter') closeText(true); else if (e.key === 'Escape') closeText(false); });
    input.addEventListener('blur', () => closeText(true));
    screen.append(input);
    editor = { input, p: pos, size, color: st.color };
    requestAnimationFrame(() => input.focus());
  }
  svg.addEventListener('pointerdown', (e) => {
    if (e.button !== 0 || !drawing()) return;
    takeOver();
    e.preventDefault();
    const p = at(e), tl = tool();
    if (tl === 'text') { openText(p); return; }
    if (tl === 'marker') { put({ kind: 'marker', x: p.x, y: p.y, r: 6 * w() / 2.4 + 8, color: st.color }); return; }
    svg.setPointerCapture(e.pointerId);
    gesture = { from: p, pts: [p] };
    draft = ink.build(tl, st, p, p, [p], w());
  });
  svg.addEventListener('pointermove', (e) => {
    if (!gesture) return;
    const p = at(e), l = gesture.pts[gesture.pts.length - 1];
    if (Math.hypot(p.x - l.x, p.y - l.y) > 4) gesture.pts = [...gesture.pts, p];
    draft = ink.build(tool(), st, gesture.from, p, gesture.pts, w());
    if (view === 'play') showFrame();
  });
  const end = (keep) => { const d = draft; gesture = null; draft = null; if (keep && d && ink.worthKeeping(d, 1)) put(d); else if (view === 'play') showFrame(); };
  svg.addEventListener('pointerup', () => gesture && end(true));
  svg.addEventListener('pointercancel', () => gesture && end(false));

  // ---------------------------------------------------------------- camera bubble: move (it snaps), resize by the edge, fill the screen

  let grab = null;
  camEl.addEventListener('pointerdown', (e) => {
    if (view !== 'record' || e.button !== 0 || cam.full) return;
    takeOver();
    e.preventDefault();
    camEl.setPointerCapture(e.pointerId);
    const p = at(e), cx = cam.x + cam.d / 2, cy = cam.y + cam.d / 2, edge = Math.hypot(p.x - cx, p.y - cy) > cam.d / 2 - 12;
    grab = { edge, p, cam: { ...cam }, cx, cy, moved: false };
  });
  camEl.addEventListener('pointermove', (e) => {
    const p = at(e);
    if (!grab) { const cx = cam.x + cam.d / 2, cy = cam.y + cam.d / 2; camEl.style.cursor = Math.hypot(p.x - cx, p.y - cy) > cam.d / 2 - 12 ? 'nwse-resize' : 'grab'; return; }
    if (Math.hypot(p.x - grab.p.x, p.y - grab.p.y) > 4) grab.moved = true;
    if (!grab.moved) return;
    if (grab.edge) {
      const d = ink.clamp(2 * Math.hypot(p.x - grab.cx, p.y - grab.cy), 96, 520);
      cam = { ...cam, d, x: grab.cx - d / 2, y: grab.cy - d / 2 };
    } else {
      const snap = (v, marks) => marks.find((m) => Math.abs(v - m) < 14) ?? v;
      const x = grab.cam.x + p.x - grab.p.x, y = grab.cam.y + p.y - grab.p.y, d = cam.d;
      cam = { ...cam, x: snap(ink.clamp(x, -d / 3, W - (2 * d) / 3), [24, (W - d) / 2, W - 24 - d]), y: snap(ink.clamp(y, -d / 3, H - (2 * d) / 3), [24, (H - d) / 2, H - 24 - d]) };
    }
    paintCam(cam);
  });
  camEl.addEventListener('pointerup', () => { if (grab && !grab.moved) { camSel = !camSel; refreshBar(); if (camSel) say(t('The bubble is selected: the colors and the size now change its border.')); } grab = null; });
  camEl.addEventListener('pointercancel', () => { grab = null; });
  camEl.addEventListener('dblclick', () => { if (view === 'record') { camSel = false; fullscreen(); } });

  // ---------------------------------------------------------------- playback, in the app's window

  function frameAt(t) {
    let lo = 0, hi = frames.length - 1;
    while (lo < hi) { const m = (lo + hi) >> 1; if (frames[m].t < t) lo = m + 1; else hi = m; }
    return frames[lo];
  }
  function showFrame() {
    const f = frameAt(play.t);
    playScene(screen, f.scene);
    const keep = ring;
    ring = f.ring; paintCam(f.cam); ring = keep;
    svg.innerHTML = ink.defs(W, H) + ink.drawAll([...f.items, ...(f.draft ? [f.draft] : []), ...play.marks, ...(draft ? [draft] : [])]);
    const seek = $('[data-seek]');
    if (seek) { seek.value = play.t; $('[data-now]').textContent = fmt(play.t); }
  }
  function paintWindow(first) {
    const win = $('[data-win]');
    if (first) {
      win.innerHTML = `${topbar({ name: play.name })}<div class="workspace"><div data-vpal style="display:contents"></div><div class="stage-col">${band(false, { live: false })}<div class="stage st-stage" data-stage><div data-transport></div></div></div></div>${statusbar({ name: play.name, dims: '1920 × 1152', id: 'tab-video', format: 'MOV', pct: '50%' })}`;
    }
    $('[data-vpal]').innerHTML = palette(st, { tool: drawOn ? { arrow: 'arrow', text: 'text', shape: 'shape', pen: 'pen' }[tool()] ?? null : null, live: true, disabled: ['redact', 'crop'] });
    const pct = (v) => `${(v / play.full) * 100}%`;
    $('[data-transport]').innerHTML = `<div class="media-controls video-transport" role="toolbar" aria-label="${t('Video')}">
      <button type="button" class="mc-btn" data-play="toggle" aria-label="${play.on ? t('Pause') : t('Play')}">${icon(play.on ? 'hold' : 'play')}</button><span class="mc-time" data-now>${fmt(play.t)}</span>
      <div class="mc-track" data-track><input class="mc-seek" type="range" min="0" max="${play.full}" step="0.01" value="${play.t}" aria-label="${t('Seek')}" data-seek>
        <span class="mc-cut" style="left:0;width:${pct(play.start)}"></span><span class="mc-cut" style="left:${pct(play.end)};right:0"></span><span class="mc-trim start" data-trim="start" style="left:${pct(play.start)}" title="${t('Drag to cut the start of the video')}"></span><span class="mc-trim end" data-trim="end" style="left:${pct(play.end)}" title="${t('Drag to cut the end of the video')}"></span></div>
      <span class="mc-time" data-length>${fmt(play.end - play.start)}</span>
      <button type="button" class="mc-btn${play.loop ? ' on' : ''}" aria-pressed="${play.loop}" data-play="loop" aria-label="${t('Loop')}" title="${t('Loop')}">${icon('loop')}</button>
      <button type="button" class="mc-btn" data-play="mute" aria-label="${play.muted ? t('Unmute') : t('Mute')}">${icon(play.muted ? 'muted' : 'sound')}</button></div>`;
    const seek = $('[data-seek]');
    seek.addEventListener('input', () => { play.on = false; play.t = +seek.value; const b = root.querySelector('[data-play="toggle"]'); b.innerHTML = icon('play'); showFrame(); });
    root.querySelectorAll('[data-trim]').forEach((h) => {
      const which = h.dataset.trim;
      let on = false;
      h.addEventListener('pointerdown', (e) => { e.preventDefault(); h.setPointerCapture(e.pointerId); on = true; play.on = false; });
      h.addEventListener('pointermove', (e) => {
        if (!on) return;
        const r = $('[data-track]').getBoundingClientRect(), t = ink.clamp(((e.clientX - r.left) / r.width) * play.full, 0, play.full);
        if (which === 'start') play.start = Math.min(t, play.end - 0.2); else play.end = Math.max(t, play.start + 0.2);
        play.t = play[which];
        h.style.left = pct(play[which]);
        const cuts = root.querySelectorAll('.mc-cut');
        cuts[0].style.width = pct(play.start); cuts[1].style.left = pct(play.end);
        $('[data-length]').textContent = fmt(play.end - play.start);
        showFrame();
      });
      const up = () => { if (on) { on = false; paintWindow(); } };
      h.addEventListener('pointerup', up);
      h.addEventListener('pointercancel', up);
    });
  }
  const PLAY = {
    toggle: () => { if (!play.on && play.t >= play.end - 0.02) play.t = play.start; play.on = !play.on; if (play.on && play.t < play.start) play.t = play.start; paintWindow(); },
    loop: () => { play.loop = !play.loop; paintWindow(); },
    mute: () => { play.muted = !play.muted; paintWindow(); },
  };

  // ---------------------------------------------------------------- start

  refreshBar(); paintCam(cam); playScene(screen, 0);
  if (reducedMotion) { items = INTRO.map((s) => s.make(1)); playScene(screen, 4.4); clock = 4.4; paintLive(); say(t('Press Record, pick a tool and draw while it records. Stop plays it back.')); }
  new ResizeObserver(() => { if (view === 'record') paintCam(cam); else showFrame(); }).observe(screen);
  new IntersectionObserver((en) => {
    const on = en[en.length - 1].isIntersecting;
    if (on === visible) return;
    visible = on;
    if (on) { seen = true; run(); }
  }, { threshold: 0.15 }).observe(root);
  return { again: () => { if (view === 'play') again(); }, get started() { return seen; } };
}
