// The promo video's page: builds the scenes of a timeline and draws any instant of it with seek(t). The pipeline
// (pipeline.mjs) drives it frame by frame in headless Chrome; the studio (studio/) shows it in a frame (?embed) and
// plays it. ?subs burns the voice-over's subtitles into the picture.
import { LANGUAGES, RTL } from '/site/locales/index.js';
import { mountSprite } from '/site/icons.js';
import { defs } from '/site/ink.js';
import { CTAS, FORMATS, LENGTHS, TRANSITION, estimateSpeech, num, storyboard, timeline } from './plan.js';
import { LANG, t } from './i18n.js';
import { clamp, css, ease, h, layout, lerp, prog } from './lib/kit.js';
import { base64, renderMusic } from './lib/music.js';
import { background } from './scenes/background.js';
import { typedText } from './lib/dashboard.js';
import intro from './scenes/intro.js';
import capture from './scenes/capture.js';
import annotate from './scenes/annotate.js';
import redact from './scenes/redact.js';
import share from './scenes/share.js';
import pdf from './scenes/pdf.js';
import record from './scenes/record.js';
import viewer from './scenes/viewer.js';
import keyboard from './scenes/keyboard.js';
import speed from './scenes/speed.js';
import free from './scenes/free.js';
import platforms from './scenes/platforms.js';
import outro from './scenes/outro.js';
import typing from './scenes/typing.js';

const BUILDERS = { intro, typing, capture, annotate, redact, share, pdf, record, viewer, keyboard, speed, free, platforms, outro };

const q = new URLSearchParams(location.search);
const format = FORMATS[q.get('format')] ? q.get('format') : '16:9';
const { w: W, h: H } = FORMATS[format];
const length = LENGTHS.includes(+q.get('length')) ? +q.get('length') : 30;
const theme = document.documentElement.dataset.theme;
const cta = CTAS.includes(q.get('cta')) ? q.get('cta') : 'download';
const embed = q.has('embed');
const subs = q.has('subs');
const rtl = RTL.has(LANG);
const lineOf = (s) => (s.line ? t(s.line, { count: num(LANGUAGES.length, LANG) }) : '');

async function build() {
  // the pipeline and the studio pass the timeline (made with the voice-over's lengths); otherwise it is estimated
  const parentPlan = (() => { try { return window.parent !== window ? window.parent.__promoPlan : undefined; } catch { return undefined; } })();
  const plan = window.__PLAN__ ?? parentPlan ?? (() => {
    const scenes = storyboard(length, { cta, typing: q.get('typing') ?? '' });
    const speech = q.get('voice') === '0' ? [] : scenes.map((s) => (s.line ? estimateSpeech(lineOf(s), LANG) : 0));
    return timeline({ length, scenes, speech, fps: +q.get('fps') || 30 });
  })();

  mountSprite();
  // the ink's shadow and halo filters, once for every annotation layer (their region covers any of them)
  document.body.insertAdjacentHTML('afterbegin', `<svg class="ink-defs" width="0" height="0" aria-hidden="true">${defs(4800, 4800)}</svg>`);
  await Promise.all([document.fonts.load('800 100px Gabarito'), document.fonts.load('700 40px Gabarito'), document.fonts.ready]);

  const frame = h('div', 'frame');
  Object.assign(frame.style, { width: `${W}px`, height: `${H}px` });
  document.body.append(frame);

  const ctx = { W, H, lang: LANG, rtl, theme, cta, format, t, languages: LANGUAGES, layout: layout(W, H, rtl) };
  // the typing demo's text: laid out once, it stays on the dashboard in every scene after the demo
  const demo = plan.scenes.findIndex((s) => s.id === 'typing');
  const typedAt = demo < 0 ? null : typedText(plan.scenes[demo].text, LANG, ctx.layout.mode);
  frame.classList.add(`mode-${ctx.layout.mode}`);
  if (rtl) frame.dir = 'rtl';

  const bg = background(frame, ctx);
  const layers = [];
  for (const s of plan.scenes) {
    const layer = h('div', `scene scene-${s.id}`);
    frame.append(layer);
    const api = await BUILDERS[s.id](layer, { ...ctx, scene: s, plan, typed: demo >= 0 && plan.scenes.indexOf(s) >= demo ? typedAt : null });
    layers.push({ s, layer, api });
  }
  // the voice-over's subtitles, burned in (?subs)
  const caption = h('div', `caption caption-${ctx.layout.mode}`, '<span></span>');
  if (subs) frame.append(caption);
  const said = plan.scenes.map((s) => (s.speech ? { from: s.speech.start, to: s.speech.start + s.speech.dur + 0.25, text: lineOf(s) } : null)).filter(Boolean);

  const swipe = h('div', 'swipe', '<i></i><i></i>');
  for (const band of swipe.children) band.style.width = `${W + H * 0.6}px`;
  frame.append(swipe);
  await Promise.all([...document.images].map((i) => i.decode().catch(() => {})));
  for (const l of layers) await l.api.ready?.();

  const boundaries = plan.scenes.slice(1).map((s) => ({ at: s.start, kind: s.enter }));

  function draw(time) {
    bg.update(time);
    layers.forEach(({ s, layer, api }, i) => {
      const next = plan.scenes[i + 1], local = time - s.start;
      let on = local >= -(s.enter === 'push' ? TRANSITION : 0) && local < s.dur + (next?.enter === 'push' ? TRANSITION : 0);
      if (i === 0 && local < 0) on = false;
      css(layer, { display: on ? '' : 'none' });
      if (!on) return;
      api.update(local, s.dur);
      let o = 1, y = 0, k = 1;
      if (s.enter === 'push') { const p = prog(local, -TRANSITION, 2 * TRANSITION, ease.out); o *= p; y += (1 - p) * 70; k *= lerp(0.97, 1, p); }
      if (next?.enter === 'push') { const p = prog(local, s.dur - TRANSITION, 2 * TRANSITION, ease.in); o *= 1 - p; y -= p * 50; k *= lerp(1, 1.03, p); }
      css(layer, { opacity: o.toFixed(3), transform: o < 1 ? `translateY(${y.toFixed(1)}px) scale(${k.toFixed(4)})` : '' });
    });
    if (subs) {
      const line = said.find((l) => time >= l.from - 0.1 && time < l.to + 0.1);
      if (line && caption.firstChild.textContent !== line.text) caption.firstChild.textContent = line.text;
      const a = line ? Math.min(prog(time, line.from - 0.1, 0.15, ease.linear), 1 - prog(time, line.to - 0.05, 0.15, ease.linear)) : 0;
      css(caption, { opacity: a.toFixed(3) });
    }
    // the pink swipe: two bands cross the frame and hide the cut
    let sp = -1;
    for (const b of boundaries) if (b.kind === 'swipe' && Math.abs(time - b.at) < TRANSITION) sp = (time - b.at + TRANSITION) / (2 * TRANSITION);
    css(swipe, { display: sp < 0 ? 'none' : '' });
    if (sp >= 0) {
      const [a, c] = swipe.children, span = W + H * 0.6;
      css(a, { transform: `translateX(${(lerp(-1.25, 1.05, ease.inOut(sp)) * span).toFixed(1)}px) skewX(-14deg)` });
      css(c, { transform: `translateX(${(lerp(-1.25, 1.05, ease.inOut(clamp(sp * 1.12 - 0.08))) * span).toFixed(1)}px) skewX(-14deg)` });
    }
  }

  /** Every sound cue on the whole timeline: [seconds, name, gain]. */
  function cues() {
    const out = [];
    for (const { s, api } of layers) for (const [at, name, gain = 1] of api.cues?.(s.dur) ?? []) out.push([s.start + at, name, gain]);
    for (const b of boundaries) out.push(b.kind === 'swipe' ? [b.at - TRANSITION * 0.7, 'swipe', 0.9] : [b.at - 0.25, 'whoosh', 0.35]);
    return out.filter((c) => c[0] >= 0 && c[0] < plan.length).sort((a, b) => a[0] - b[0]);
  }

  const settle = () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
  // the synthesised music (lib/music.js): rendered here, fetched by the pipeline in base64 pieces
  let music = null;
  window.__promo = {
    ready: true, plan, W, H, cues, draw, lines: plan.scenes.map(lineOf), async seek(time) { draw(time); await settle(); },
    async music() { music = await renderMusic(plan); return music.length; },
    musicChunk: (at, size) => base64(music, at, size),
  };
  if (embed) {
    // the studio's player: the frame fills the iframe, whose shape is the video's
    document.body.classList.add('embedded');
    const fitFrame = () => { frame.style.transform = `scale(${Math.min(innerWidth / W, innerHeight / H)})`; };
    fitFrame();
    addEventListener('resize', fitFrame);
  }
  draw(+(q.get('t') ?? 0));
}

build().catch((e) => { console.error(e); window.__promo = { error: String(e?.stack ?? e) }; });
