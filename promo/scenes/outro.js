// Outro: the icon springs in, the name and the three verbs follow, then the call to action, which the pointer clicks.
import { PINK } from '../lib/appwin.js';
import { grow, inkLayer } from '../lib/inkfx.js';
import { appear, css, ease, esc, h, lerp, pointer, prog, words, revealWords } from '../lib/kit.js';
import { draw } from '/site/ink.js';

export default function outro(root, ctx) {
  const { t, W, H, layout, cta, lang } = ctx;
  const land = layout.mode === 'land';
  const box = h('div', 'outro');
  box.innerHTML = `<img class="outro-icon" src="/site/img/icon.png" alt=""><div class="outro-name">SkitchCraft</div><div class="outro-tag"></div>
    <div class="outro-cta"><span class="cta">${esc(cta === 'download' ? t('Free download') : t('Join the private beta'))}</span><span class="outro-url">skitchcraft.com</span></div>`;
  root.append(box);
  box.style.fontSize = `${land ? 1 : 1.12}px`;
  const [icon, name, tag, ctaRow] = box.children;
  const verbs = [t('Capture.'), t('Annotate.'), t('Share.')];
  tag.innerHTML = verbs.map((v, i) => `<span class="verb v${i}"></span>`).join(' ');
  const spans = [...tag.children].flatMap((s, i) => words(s, verbs[i], lang));
  const btn = ctaRow.firstChild;
  const ink = inkLayer(root, W, H);
  const ptr = pointer(root, { size: 46 });

  // the arrow points at the button: measured once laid out
  const off = (el) => { let x = 0, y = 0; for (let n = el; n && n !== root; n = n.offsetParent) { x += n.offsetLeft; y += n.offsetTop; } return [x, y]; };
  const [bx, by] = off(btn), bw = btn.offsetWidth, bh = btn.offsetHeight;
  const aim = { x: bx - 18, y: by + bh / 2 };
  const arrow = { kind: 'arrow', a: { x: Math.max(50, aim.x - (land ? 240 : 190)), y: aim.y + (land ? 130 : 150) }, b: aim, w: 16, color: PINK, outline: '#fff' };
  const click = [bx + bw * 0.62, by + bh * 0.6];

  return {
    update(time, d) {
      const s = prog(time, 0.1, 0.7, ease.outBack);
      css(icon, { opacity: Math.min(1, s * 2).toFixed(3), transform: `scale(${s.toFixed(4)}) rotate(${lerp(-16, 0, s).toFixed(2)}deg)` });
      appear(name, time, 0.4, { rise: 30, blur: 10 });
      revealWords(spans, time, 0.75, { stagger: 0.16 });
      appear(ctaRow, time, 1.25, { rise: 24, scale: 0.9 });
      const press = Math.max(0, d - 1.1);
      const down = time >= press && time < press + 0.16;
      css(btn, { transform: `scale(${down ? 0.95 : 1})`, boxShadow: down ? '0 0 0 10px rgba(240,50,110,.25)' : '' });
      ink.set(draw(grow(arrow, prog(time, 1.55, 0.45, ease.out)) ?? {}));
      ptr.update(time, [[press - 0.9, W * 0.82, H * 0.92], [press - 0.05, ...click], [d, click[0] + 6, click[1] + 4]], [press], { show: [press - 0.9, Infinity] });
    },
    cues(d) {
      return [[0.1, 'chime', 1], [0.75, 'tick', 0.4], [0.91, 'tick', 0.4], [1.07, 'tick', 0.4], [1.55, 'pen', 0.5], [Math.max(0, d - 1.1), 'click', 0.8]];
    },
  };
}
