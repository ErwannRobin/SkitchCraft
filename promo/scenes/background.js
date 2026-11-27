// The backdrop under every scene: the page colour, a dot grid that drifts, and soft colour fields that wander.
import { css, h } from '../lib/kit.js';

export function background(frame, { W, H }) {
  const el = h('div', 'bg', '<div class="bg-dots"></div><i class="blob b1"></i><i class="blob b2"></i><i class="blob b3"></i>');
  frame.append(el);
  const dots = el.firstChild, blobs = [...el.querySelectorAll('.blob')];
  const R = Math.max(W, H);
  const paths = [
    (t) => [W * 0.18 + Math.sin(t * 0.21) * R * 0.08, H * 0.2 + Math.cos(t * 0.17) * R * 0.06],
    (t) => [W * 0.86 + Math.cos(t * 0.15) * R * 0.07, H * 0.78 + Math.sin(t * 0.19) * R * 0.07],
    (t) => [W * 0.55 + Math.sin(t * 0.11 + 2) * R * 0.12, H * 0.5 + Math.cos(t * 0.13 + 1) * R * 0.1],
  ];
  blobs.forEach((b) => { b.style.width = b.style.height = `${R * 0.9}px`; });
  return {
    update(t) {
      css(dots, { backgroundPosition: `${(t * 6).toFixed(1)}px ${(t * 3).toFixed(1)}px` });
      blobs.forEach((b, i) => {
        const [x, y] = paths[i](t);
        css(b, { transform: `translate(${(x - R * 0.45).toFixed(1)}px, ${(y - R * 0.45).toFixed(1)}px)` });
      });
    },
  };
}
