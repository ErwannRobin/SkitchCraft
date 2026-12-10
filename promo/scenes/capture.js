// Capture: a crosshair drags a region over a screen, the shutter flashes, and the shot lifts off the screen.
import { DESK, desktop } from '../lib/desktop.js';
import { appear, camera, css, ease, h, heading, keys, lerp, mount, pointer, prog } from '../lib/kit.js';

export default function capture(root, ctx) {
  const { t, layout } = ctx;
  const head = heading(root, ctx, { title: t('Capture.'), sub: t('Any region, window or screen.'), ink: true });
  const desk = desktop({ typed: ctx.typed });
  const { wrap, cam, base } = mount(root, layout, desk, DESK.w, DESK.h);
  const dim = h('div', 'desk-dim');
  const sel = h('div', 'sel', '<span class="sel-size"></span>');
  const flash = h('div', 'flash');
  desk.append(dim, sel);
  const ptr = pointer(desk, { size: 40 });
  // the shot: a copy of the screen, cropped to the region, that lifts off
  const shot = h('div', 'shot');
  const copy = desk.cloneNode(true);
  copy.querySelectorAll('.desk-dim, .sel, .pointer, .pointer-ring').forEach((n) => n.remove());
  shot.append(copy);
  desk.append(shot, flash);

  const A = { x: 330, y: 168 }, B = { x: 1262, y: 640 };
  const T = { in: 0, ptr: 0.4, press: 0.9, release: 1.7, lift: 1.85 };
  const size = sel.firstChild;
  Object.assign(shot.style, { left: `${A.x}px`, top: `${A.y}px`, width: `${B.x - A.x}px`, height: `${B.y - A.y}px` });
  copy.style.transform = `translate(${-A.x}px, ${-A.y}px)`;
  const zoomIn = layout.mode === 'port' ? 1.3 : 1.08;

  return {
    update(time, d) {
      head.update(time, 0.1);
      appear(wrap, time, T.in, { rise: 40, scale: 0.96 });
      const z = keys(time, [[0, 1], [T.press, 1], [T.release, zoomIn], [T.lift + 0.6, zoomIn * 0.98], [d, zoomIn * 0.96]]);
      const fx = keys(time, [[0, DESK.w / 2], [T.release, (A.x + B.x) / 2]]), fy = keys(time, [[0, DESK.h / 2], [T.release, (A.y + B.y) / 2]]);
      camera(cam, base, { x: fx, y: fy, z });

      const p = prog(time, T.press, T.release - T.press, ease.inOut);
      const x2 = lerp(A.x, B.x, p), y2 = lerp(A.y, B.y, p), dragging = time >= T.press && time < T.release + 0.05;
      css(sel, { display: dragging ? '' : 'none', left: `${A.x}px`, top: `${A.y}px`, width: `${(x2 - A.x).toFixed(1)}px`, height: `${(y2 - A.y).toFixed(1)}px` });
      css(dim, { opacity: dragging ? '0' : String(keys(time, [[T.lift, 0], [T.lift + 0.3, 0.55]])) });
      size.textContent = `${Math.round((x2 - A.x) * 2)} × ${Math.round((y2 - A.y) * 2)}`;
      ptr.update(time, [[T.ptr, 760, 520, 'cross'], [T.press, A.x, A.y], [T.release, B.x, B.y]], [T.press], { show: [T.ptr, T.release + 0.05] });

      css(flash, { opacity: String(time >= T.release ? Math.max(0, 1 - (time - T.release) / 0.3) * 0.9 : 0) });
      const l = prog(time, T.lift, 0.55, ease.outBack), float = Math.sin(Math.max(0, time - T.lift) * 2.2) * 5;
      css(shot, {
        display: time >= T.release ? '' : 'none',
        transform: `translateY(${(-l * 26 + float * l).toFixed(1)}px) scale(${lerp(1, 1.07, l).toFixed(4)}) rotate(${(-1.6 * l).toFixed(2)}deg)`,
        boxShadow: `0 ${(30 * l).toFixed(0)}px ${(70 * l).toFixed(0)}px rgba(0,0,0,${(0.45 * l).toFixed(2)}), 0 0 0 ${(3 * l).toFixed(1)}px #fff`,
      });
    },
    cues: () => [[T.ptr, 'whoosh', 0.3], [T.press, 'click', 0.7], [T.release, 'shutter', 1], [T.lift, 'whoosh', 0.4]],
  };
}
