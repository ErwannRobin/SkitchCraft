// PDFs: a contract opens in the app; the highlighter sweeps a clause, then a double-click on the line with the typo
// turns it into editable text and the word is retyped, in the page's own font.
import { WIN, appWindow } from '../lib/appwin.js';
import { appear, camera, clamp, css, ease, esc, h, heading, key, keys, mount, pointer, prog } from '../lib/kit.js';

export default function pdf(root, ctx) {
  const { t, layout, lang } = ctx;
  const head = heading(root, ctx, { title: t('PDFs, for real.'), sub: t('Mark them up. Fix their text.'), ink: true });
  const LINES = [
    [key('1. Scope. Northwind Studio will design and build the reporting'), key('dashboard described in Schedule A, in three milestones.')],
    [key('2. Fees. Each milestone is billed on delivery. Payment is due'), key('within 30 days of the invocie date, by bank transfer.')],
    [key('3. Changes. Work outside Schedule A is quoted separately and'), key('starts only after written approval of the quote.')],
    [key('4. Term. Either party may end this agreement with 30 days of'), key('written notice. Payment for delivered work remains due.')],
  ];
  const page = h('article', 'pdf-page promo-pdf');
  page.innerHTML = `<h3 class="sheet-title">${esc(t('Services agreement'))}</h3><p class="sheet-meta">${esc(t('Lumen Analytics and Northwind Studio, 3 November 2026'))}</p>
    ${LINES.map(([a, b]) => `<p class="pdf-p"><span class="pdf-line">${esc(t(a))}</span> <span class="pdf-line">${esc(t(b))}</span></p>`).join('')}<span class="sheet-page">${esc(t('Page 1 of 2'))}</span>`;
  const body = h('div', 'pdf-stage', '<i class="pdf-hl"></i>');
  body.append(page);
  const win = appWindow({ name: t('{file} — page {page} of {pages}', { file: 'Proposal.pdf', page: 1, pages: 2 }), body, format: 'PDF', dims: '1854 × 2400' });
  const { wrap, cam, base } = mount(root, layout, win.el, WIN.w, WIN.h);
  const ptr = pointer(win.el, { size: 30 });
  if (ctx.rtl) page.dir = 'rtl';

  // the typo, in the page's language: split its line around it
  const lines = page.querySelectorAll('.pdf-line'), line = lines[3], typo = t('invocie'), fix = t('invoice');
  const full = line.textContent, at = full.indexOf(typo);
  const before = at < 0 ? full : full.slice(0, at), after = at < 0 ? '' : full.slice(at + typo.length);
  line.innerHTML = `${esc(before)}<span class="typo"></span><i class="caret"></i>${esc(after)}`;
  const word = line.querySelector('.typo'), caret = line.querySelector('.caret');
  const graphemes = (s) => [...new Intl.Segmenter(lang, { granularity: 'grapheme' }).segment(s)].map((g) => g.segment);
  const typoG = graphemes(typo), fixG = graphemes(fix);

  const off = (el) => { let x = 0, y = 0; for (let n = el; n && n !== win.el; n = n.offsetParent) { x += n.offsetLeft; y += n.offsetTop; } return [x, y]; };
  word.textContent = typo;
  const [lx, ly] = off(line), [wx, wy] = off(word);
  const lineBox = { x: lx, y: ly, w: line.offsetWidth, h: line.offsetHeight }, wordAt = [wx + word.offsetWidth / 2, wy + word.offsetHeight / 2];
  const hlLine = lines[0], [hx, hy] = off(hlLine), [hbx, hby] = off(body);
  const hl = body.firstChild;
  Object.assign(hl.style, { left: `${hx - hbx}px`, top: `${hy - hby + 4}px`, height: `${hlLine.offsetHeight - 6}px` });
  const hlW = hlLine.offsetWidth;
  const lean = { land: 1.6, square: 1.7, tall: 1.8, port: 2.1 }[layout.mode];

  const plan = (d) => {
    const u = (f) => 0.5 + f * Math.max(2.6, d - 1.1);
    return { pen: u(0.05), sweep: [u(0.12), u(0.3)], dbl: u(0.42), erase: [u(0.5), u(0.58)], type: [u(0.6), u(0.78)], done: u(0.84) };
  };

  return {
    update(time, d) {
      const T = plan(d);
      head.update(time, 0.1);
      appear(wrap, time, 0, { rise: 50, scale: 0.94 });
      const [fx, fy] = [lineBox.x + lineBox.w / 2, lineBox.y];
      const z = keys(time, [[0, 1], [T.sweep[1], 1.12], [T.dbl, lean], [T.done + 0.3, lean], [d, lean * 0.96]]);
      camera(cam, base, { x: keys(time, [[0, WIN.w / 2], [T.dbl, fx]]), y: keys(time, [[0, WIN.h / 2], [T.dbl, fy]]), z });
      win.tool(time >= T.pen && time < T.dbl ? 'pen' : null);

      css(hl, { width: `${(hlW * prog(time, T.sweep[0], T.sweep[1] - T.sweep[0], ease.inOut)).toFixed(1)}px` });
      const editing = time >= T.dbl;
      line.classList.toggle('editing', editing);
      // the typo is selected, deleted, then the right word is typed
      const sel = time >= T.dbl + 0.12 && time < T.erase[0];
      const left = time < T.erase[0] ? typoG.length : Math.round(typoG.length * (1 - prog(time, T.erase[0], T.erase[1] - T.erase[0], ease.linear)));
      const typed = Math.round(fixG.length * prog(time, T.type[0], T.type[1] - T.type[0], ease.linear));
      word.textContent = time < T.type[0] ? typoG.slice(0, left).join('') : fixG.slice(0, typed).join('');
      word.classList.toggle('sel', sel);
      word.classList.toggle('bad', time < T.erase[0]);
      word.classList.toggle('good', time >= T.done);
      css(caret, { opacity: editing && time < T.done && Math.floor(time * 3) % 2 === 0 ? '1' : '0' });
      const doneP = prog(time, T.done, 0.4, ease.outBack);
      line.style.setProperty('--done', clamp(doneP, 0, 1.2).toFixed(3));

      const hs = [hx + 4, hy + hlLine.offsetHeight / 2], he = [hx + hlW, hy + hlLine.offsetHeight / 2];
      ptr.update(time, [[0.3, WIN.w * 0.7, WIN.h * 0.8], [T.pen, ...win.centre('[data-tool="pen"]')], [T.sweep[0], ...hs, 'text'], [T.sweep[1], ...he], [T.dbl, ...wordAt], [T.type[1], wordAt[0] + 30, wordAt[1] + 40, 'arrow'], [d, wordAt[0] + 60, wordAt[1] + 80]],
        [T.pen, T.sweep[0], T.dbl, T.dbl + 0.12], { show: [0.3, d - 0.3] });
    },
    cues(d) {
      const T = plan(d);
      return [[0.05, 'whoosh', 0.4], [T.pen, 'click', 0.6], [T.sweep[0], 'pen', 0.5], [T.dbl, 'click', 0.6], [T.dbl + 0.12, 'click', 0.6], [T.erase[0], 'type', 0.4], [T.type[0], 'type', 0.6], [T.done, 'pop', 0.7]];
    },
  };
}
