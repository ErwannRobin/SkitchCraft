// The redact demo of the Annotate section: the app's two ways to hide a part of a picture (pixelate, or a blend of the
// colours around), each as a rectangle or a circle, on a small sample picture drawn here.
import { glyph } from './icons.js';
import { t } from './i18n.js';
import { clamp, FONT, redactCanvas } from './ink.js';

const W = 600, H = 360; // the picture, in its own units
const MONO = "ui-monospace, 'SF Mono', Menlo, Consolas, monospace";
const KEY = 'sk_live_9fK2mQ7xTr4bZ1';

export function createHide({ root }) {
  const canvas = root.querySelector('[data-hide-pic]'), say = root.querySelector('[data-hide-say]'), live = root.querySelector('[data-hide-live]');
  const modes = [...root.querySelectorAll('[data-hide-mode]')], shapes = [...root.querySelectorAll('[data-hide-shape]')];
  const g = canvas.getContext('2d');
  const base = document.createElement('canvas');
  let k = 1, mode = 'pixelate', shape = 'rect', items = [], draft = null, targets = [];

  modes.forEach((b) => b.insertAdjacentHTML('afterbegin', glyph(b.dataset.hideMode, 20)));
  shapes.forEach((b) => b.insertAdjacentHTML('afterbegin', glyph(b.dataset.hideShape === 'round' ? 'ellipse' : 'rect', 20)));

  function pick(list, attr, value) { list.forEach((b) => b.setAttribute('aria-pressed', String(b.dataset[attr] === value))); }
  modes.forEach((b) => b.addEventListener('click', () => { mode = b.dataset.hideMode; pick(modes, 'hideMode', mode); }));
  shapes.forEach((b) => b.addEventListener('click', () => { shape = b.dataset.hideShape; pick(shapes, 'hideShape', shape); }));

  // The sample picture: a project card on a photo-like background. Its texts are sample data in the page's language.
  function scene() {
    k = Math.min(3, Math.max(1, Math.round(devicePixelRatio || 1)));
    base.width = canvas.width = W * k; base.height = canvas.height = H * k;
    const c = base.getContext('2d');
    c.setTransform(k, 0, 0, k, 0, 0);
    const sky = c.createLinearGradient(0, 0, W, H);
    sky.addColorStop(0, '#ff8a65'); sky.addColorStop(0.5, '#ffc46b'); sky.addColorStop(1, '#5fb3c9');
    c.fillStyle = sky; c.fillRect(0, 0, W, H);
    for (const [x, y, r, a] of [[70, 50, 60, 0.25], [530, 70, 80, 0.2], [500, 320, 70, 0.22], [120, 330, 50, 0.18], [320, 20, 40, 0.2]]) {
      c.fillStyle = `rgba(255,255,255,${a})`; c.beginPath(); c.arc(x, y, r, 0, Math.PI * 2); c.fill();
    }
    c.save();
    c.shadowColor = 'rgba(0,0,0,.22)'; c.shadowBlur = 24; c.shadowOffsetY = 8;
    c.fillStyle = '#fff'; c.beginPath(); c.roundRect(56, 62, 488, 236, 18); c.fill();
    c.restore();
    // avatar
    const ax = 120, ay = 126, ar = 34;
    c.fillStyle = '#6c5ce7'; c.beginPath(); c.arc(ax, ay, ar, 0, Math.PI * 2); c.fill();
    c.direction = 'ltr';
    c.fillStyle = '#fff'; c.font = `bold 26px ${FONT}`; c.textAlign = 'center'; c.textBaseline = 'middle';
    c.fillText('LP', ax, ay + 1);
    // The picture stays left to right in every language; its translated texts keep their own direction.
    const dir = document.documentElement.dir === 'rtl' ? 'rtl' : 'ltr';
    c.textAlign = 'left'; c.direction = 'ltr';
    c.fillStyle = '#1c1c1e'; c.font = `bold 22px ${FONT}`; c.fillText('lumen-production', 172, 116);
    c.direction = dir;
    c.fillStyle = '#7a8194'; c.font = `600 14px ${FONT}`; c.fillText(t('Project'), 172, 142);
    // rows
    const labels = [t('Secret key'), t('Created')];
    const col = 88 + Math.max(...labels.map((l) => c.measureText(l).width)) + 22;
    c.fillText(labels[0], 88, 210); c.fillText(labels[1], 88, 254);
    c.strokeStyle = '#eceef2'; c.lineWidth = 1; c.beginPath(); c.moveTo(88, 232); c.lineTo(512, 232); c.stroke();
    c.fillStyle = '#1c1c1e'; c.font = `17px ${MONO}`; c.direction = 'ltr';
    const keyW = Math.min(c.measureText(KEY).width, 520 - col);
    c.fillText(KEY, col, 210, 520 - col);
    c.font = `15px ${FONT}`; c.direction = dir; c.fillText(t('12 March 2026'), col, 254);
    targets = [
      { x: col - 6, y: 196, width: keyW + 12, height: 28, round: false },
      { x: ax - ar - 4, y: ay - ar - 4, width: 2 * ar + 8, height: 2 * ar + 8, round: true },
    ];
  }

  function render() {
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.drawImage(base, 0, 0);
    for (const it of items) {
      // Each area is made from the picture as it is at that point, as in the app.
      let small;
      try { small = redactCanvas(canvas, k, it, it.mode); } catch { continue; }
      g.save();
      g.setTransform(k, 0, 0, k, 0, 0);
      if (it.round) { g.beginPath(); g.ellipse(it.x + it.width / 2, it.y + it.height / 2, it.width / 2, it.height / 2, 0, 0, Math.PI * 2); g.clip(); }
      g.imageSmoothingEnabled = it.mode === 'erase';
      g.drawImage(small, it.x, it.y, it.width, it.height);
      g.restore();
    }
    if (draft) {
      g.save();
      g.setTransform(k, 0, 0, k, 0, 0);
      g.setLineDash([6, 4]); g.lineWidth = 2; g.strokeStyle = '#f0326e';
      g.beginPath();
      if (shape === 'round') g.ellipse(draft.x + draft.width / 2, draft.y + draft.height / 2, draft.width / 2, draft.height / 2, 0, 0, Math.PI * 2);
      else g.rect(draft.x, draft.y, draft.width, draft.height);
      g.stroke();
      g.restore();
    }
  }

  function add(box) {
    items.push({ ...box, mode, round: shape === 'round' });
    render();
    // Both messages are always laid out in the same place, so showing one never moves the page.
    say.dataset.show = mode;
    live.textContent = say.querySelector(`[data-say="${mode}"]`).textContent;
  }

  const point = (e) => {
    const r = canvas.getBoundingClientRect();
    return { x: clamp((e.clientX - r.left) * W / r.width, 0, W), y: clamp((e.clientY - r.top) * H / r.height, 0, H) };
  };
  let from = null;
  canvas.addEventListener('pointerdown', (e) => {
    canvas.setPointerCapture(e.pointerId);
    from = point(e);
    e.preventDefault();
  });
  canvas.addEventListener('pointermove', (e) => {
    if (!from) return;
    const p = point(e);
    draft = { x: Math.min(from.x, p.x), y: Math.min(from.y, p.y), width: Math.abs(p.x - from.x), height: Math.abs(p.y - from.y) };
    render();
  });
  const drop = () => {
    const box = draft;
    from = null; draft = null;
    if (box && box.width > 6 && box.height > 6) add(box); else render();
  };
  canvas.addEventListener('pointerup', drop);
  canvas.addEventListener('pointercancel', drop);
  // From the keyboard: Enter hides the key, then the avatar.
  canvas.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter' && e.key !== ' ') return;
    e.preventDefault();
    const next = targets[items.length % targets.length];
    add({ x: next.x, y: next.y, width: next.width, height: next.height });
  });
  root.querySelector('[data-hide-undo]').addEventListener('click', () => {
    items.pop();
    render();
    delete say.dataset.show;
    live.textContent = '';
  });

  const redraw = () => { scene(); render(); };
  redraw();
  document.fonts?.ready.then(redraw);
  matchMedia('(resolution: 2dppx)').addEventListener?.('change', redraw);
  return { redraw };
}
