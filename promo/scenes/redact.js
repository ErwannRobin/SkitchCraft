// Redact: the camera moves onto the customers' e-mail addresses and one drag down the column pixelates them, row by
// row, from fine blocks to coarse ones, as the app does.
import { draw, drawAll } from '/site/ink.js';
import { PIC, WIN, appWindow } from '../lib/appwin.js';
import { EMAILS, allMarks, dashboardMarks } from '../lib/dashboard.js';
import { appear, camera, ease, heading, keys, mount, pointer, prog } from '../lib/kit.js';

/** The area's pixels as blocks of `block` picture units, as a data URL. */
function pixelated(img, box, block) {
  const k = img.naturalWidth / PIC.w, c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(box.width / block)); c.height = Math.max(1, Math.round(box.height / block));
  const g = c.getContext('2d');
  g.imageSmoothingQuality = 'high';
  g.drawImage(img, box.x * k, box.y * k, box.width * k, box.height * k, 0, 0, c.width, c.height);
  return c.toDataURL();
}

export default function redact(root, ctx) {
  const { t, layout, lang } = ctx;
  const head = heading(root, ctx, { title: t('Hide what’s private.'), sub: t('Pixelate it, or blend it away.'), ink: true });
  const win = appWindow();
  const { wrap, cam, base } = mount(root, layout, win.el, WIN.w, WIN.h);
  win.measure();
  const ptr = pointer(win.el, { size: 30 });
  const m = dashboardMarks(lang, ctx.typed);
  const marks = drawAll(allMarks(m));
  const LEVELS = [3, 5, 8, 11, 14];
  let blocks = null; // [row][level] -> data URL, made once the picture is decoded

  const lean = { land: 1.9, square: 2, tall: 2.1, port: 2.4 }[layout.mode];
  const col = { x: EMAILS[0].x - 14, y0: EMAILS[0].y - 18, x1: EMAILS[0].x + EMAILS[0].width + 14, y1: EMAILS[4].y + EMAILS[4].height + 18 };
  const plan = (d) => {
    const u = (f) => 0.5 + f * Math.max(2.4, d - 1.1);
    return { tool: u(0.05), down: u(0.22), up: u(0.7), back: u(0.78) };
  };

  return {
    async ready() {
      await win.img.decode().catch(() => {});
      blocks = EMAILS.map((box) => LEVELS.map((b) => pixelated(win.img, box, b)));
    },
    update(time, d) {
      const T = plan(d);
      head.update(time, 0.1);
      appear(wrap, time, 0, { rise: 50, scale: 0.94 });
      const [cx, cy] = win.pic((col.x + col.x1) / 2, (col.y0 + col.y1) / 2);
      const z = keys(time, [[0, 1.02], [T.tool, 1.02], [T.down, lean], [T.up + 0.2, lean], [d, lean * 0.94]]);
      camera(cam, base, { x: keys(time, [[T.tool, WIN.w / 2], [T.down, cx]]), y: keys(time, [[T.tool, WIN.h / 2], [T.down, cy]]), z });
      win.tool(time >= T.tool && time < T.back ? 'redact' : null);

      // the drag goes down the column; each row turns to blocks as the drag passes it
      const p = prog(time, T.down, T.up - T.down, ease.inOut), yNow = col.y0 + (col.y1 - col.y0) * p;
      const dragging = time >= T.down && time < T.up;
      let ink = marks;
      if (dragging) ink += `<rect x="${col.x}" y="${col.y0}" width="${col.x1 - col.x}" height="${(yNow - col.y0).toFixed(1)}" fill="rgba(240,50,110,.12)" stroke="#f0326e" stroke-width="3" stroke-dasharray="10 7"/>`;
      EMAILS.forEach((box, i) => {
        const at = T.down + ((box.y + box.height / 2 - col.y0) / (col.y1 - col.y0)) * (T.up - T.down) * 0.9;
        if (time < at || !blocks) return;
        const lv = Math.min(LEVELS.length - 1, Math.floor(((time - at) / 0.32) * LEVELS.length));
        ink += draw({ kind: 'redact', ...box, href: blocks[i][lv] });
      });
      win.ink(ink);
      const top = win.pic(col.x, col.y0), bottom = win.pic(col.x1, col.y1);
      ptr.update(time, [[0.25, WIN.w * 0.55, WIN.h * 0.75], [T.tool, ...win.centre('[data-tool="redact"]')], [T.down - 0.05, ...top], [T.up, ...bottom], [d, bottom[0] + 30, bottom[1] + 60]],
        [T.tool, T.down], { show: [0.25, d - 0.3] });
    },
    cues(d) {
      const T = plan(d);
      return [[0.05, 'whoosh', 0.4], [T.tool, 'click', 0.6], [T.down, 'click', 0.5], ...EMAILS.map((_, i) => [T.down + ((i + 0.5) / 5) * (T.up - T.down) * 0.9, 'tick', 0.5])];
    },
  };
}
