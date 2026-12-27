// Everywhere: three windows, one per system, each with its own title bar (macOS's traffic lights, Windows 11's
// caption buttons, GNOME's header bar), slide in; the app's languages scroll past by their own names.
import { appear, css, esc, h, heading, num } from '../lib/kit.js';

const svg = (body) => `<svg viewBox="0 0 10 10" aria-hidden="true">${body}</svg>`;
const ICON = '<img class="osw-icon" src="/site/img/icon.png" alt="">';
const OS = [
  // macOS: close, minimize and zoom on the left, the title centered
  { name: 'macOS', id: 'mac', bar: '<span class="osw-lights"><i></i><i></i><i></i></span><span class="osw-title">SkitchCraft</span>' },
  // Windows 11: the app's icon and title on the left, minimize, maximize and close on the right
  { name: 'Windows', id: 'win', bar: `${ICON}<span class="osw-title">SkitchCraft</span><span class="osw-caption">`
    + `<i>${svg('<path d="M0 5h10"/>')}</i><i>${svg('<rect x=".5" y=".5" width="9" height="9" rx="1"/>')}</i><i>${svg('<path d="M.5.5l9 9M9.5.5l-9 9"/>')}</i></span>` },
  // GNOME (Ubuntu, Fedora): a header bar with the title centered and a round close button on the right
  { name: 'Linux', id: 'gnome', bar: `<span class="osw-title">SkitchCraft</span><span class="osw-close">${svg('<path d="M2 2l6 6M8 2l-6 6"/>')}</span>` },
];

export default function platforms(root, ctx) {
  const { t, layout, W, H, languages, lang } = ctx;
  const land = layout.mode === 'land';
  const region = land ? { x: 120, y: 70, w: W - 240, h: 260 } : { x: 70, y: H * 0.08, w: W - 140, h: H * 0.22 };
  const head = heading(root, ctx, { title: t('{count} languages', { count: num(languages.length, lang) }), region, align: 'center', valign: 'center', size: land ? 120 : 112 });
  const cards = OS.map((os) => h('div', `osw osw-${os.id}`, `<div class="osw-bar">${os.bar}</div><div class="osw-body"><img src="/site/img/icon.png" alt=""><b>${os.name}</b></div>`));
  const row = h('div', `osw-row ${land ? 'row' : 'col'}`);
  row.append(...cards);
  Object.assign(row.style, { top: `${land ? H * 0.33 : H * 0.32}px`, height: `${land ? H * 0.38 : H * 0.36}px` });
  root.append(row);
  // two bands of language names, moving in opposite directions
  const names = languages.map((l) => `<span>${esc(l.name)}</span>`).join('');
  const bands = [0, 1].map((i) => {
    const b = h('div', 'marquee', `<div>${names}${names}${names}</div>`);
    b.style.top = `${(land ? H * 0.76 : H * 0.74) + i * (land ? 92 : 100)}px`;
    root.append(b);
    return b;
  });
  const widths = bands.map((b) => b.firstChild.scrollWidth / 3);

  return {
    update(time) {
      head.update(time, 0.1);
      cards.forEach((c, i) => appear(c, time, 0.3 + i * 0.16, { rise: 70, scale: 0.85, dur: 0.55 }));
      bands.forEach((b, i) => {
        appear(b, time, 0.6 + i * 0.12, { rise: 20 });
        const x = ((time * 110 * (i ? -1 : 1)) % widths[i]) - (i ? 0 : widths[i]);
        css(b.firstChild, { transform: `translateX(${x.toFixed(1)}px)` });
      });
    },
    cues: () => [[0.05, 'whoosh', 0.4], [0.3, 'pop', 0.5], [0.46, 'pop', 0.5], [0.62, 'pop', 0.5]],
  };
}
