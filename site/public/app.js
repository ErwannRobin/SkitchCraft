// SkitchCraft landing page: the theme, the demos, the redaction test, the PDF line editor, the drag-out test, the screen
// tabs, the comparison table, the command palette and the sign-up forms. No dependencies, no build step.
import { LANG, t } from './i18n.js';
import { mountSprite, tabArt } from './icons.js';
import { statusbar, topbar } from './window.js';
import { createDemo } from './demo.js';
import { createStudio } from './studio.js';
import { clamp, esc } from './ink.js';

const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
const isMac = /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent);

mountSprite();
if (!isMac) $$('[data-mod]').forEach((k) => { k.textContent = 'Ctrl'; });

let toastTimer;
function toast(message) {
  const el = $('[data-toast]');
  el.textContent = message;
  el.setAttribute('data-show', '');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.removeAttribute('data-show'), 3200);
}

function goTo(id) {
  $(id)?.scrollIntoView({ behavior: reducedMotion ? 'auto' : 'smooth', block: 'start' });
}

/** Opens the header's language list; where a select cannot be opened from script, focuses it instead. */
function openLangPicker() {
  const select = $('[data-lang-pick]');
  if (!select) return;
  select.focus({ preventScroll: true });
  try { select.showPicker(); } catch { /* older browsers, or no user gesture: the focused select opens with a key */ }
}

// The header stays at the top; once the page has scrolled it gets a hairline to set it apart from what passes under.
(() => {
  const top = $('header.top');
  if (!top) return;
  const paint = () => top.toggleAttribute('data-stuck', scrollY > 4);
  addEventListener('scroll', paint, { passive: true });
  paint();
})();

// ---------------------------------------------------------------- light and dark

const themeButtons = $$('[data-theme-toggle]');
function paintTheme() {
  const dark = document.documentElement.dataset.theme === 'dark';
  themeButtons.forEach((b) => { b.setAttribute('aria-checked', String(dark)); b.title = dark ? t('Switch to light mode') : t('Switch to dark mode'); });
  $('meta[name="theme-color"]').content = dark ? '#2b2b2b' : '#939396';
  // the screenshots follow the theme
  $$('img[data-shot]').forEach((img) => { const src = `/img/shot-${img.dataset.shot}-${dark ? 'dark' : 'light'}.jpg`; if (img.getAttribute('src') !== src) img.src = src; });
}
function setTheme(theme, keep) {
  document.documentElement.dataset.theme = theme;
  if (keep) try { localStorage.setItem('sc-theme', theme); } catch { /* the choice lasts for this visit */ }
  paintTheme();
}
const toggleTheme = () => setTheme(document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark', true);
themeButtons.forEach((b) => b.addEventListener('click', toggleTheme));
matchMedia('(prefers-color-scheme: dark)').addEventListener('change', (e) => {
  let kept = null;
  try { kept = localStorage.getItem('sc-theme'); } catch { /* follow the system */ }
  if (!kept) setTheme(e.matches ? 'dark' : 'light');
});
paintTheme();

// ---------------------------------------------------------------- the app's window, simple and advanced

const modeButtons = $$('[data-mode]'), modeLists = $$('[data-mode-list]');
function showMode(advanced) {
  modeButtons.forEach((b) => b.setAttribute('aria-pressed', String((b.dataset.mode === 'advanced') === advanced)));
  modeLists.forEach((l) => l.classList.toggle('on', (l.dataset.modeList === 'advanced') === advanced));
}
const demo = createDemo({
  root: $('#demo'), hint: $('[data-hint]'), toast, goTo, reducedMotion, isMac,
  openPalette: () => $('[data-open-palette]').click(), onMode: showMode,
});
modeButtons.forEach((b) => b.addEventListener('click', () => demo.setAdvanced(b.dataset.mode === 'advanced')));
$('[data-demo-undo]').addEventListener('click', demo.undo);
$('[data-demo-copy]').addEventListener('click', demo.copy);

const studio = createStudio({ root: $('#studio'), hint: $('[data-studio-hint]'), toast, reducedMotion });
$('[data-studio-again]').addEventListener('click', studio.again);

// ---------------------------------------------------------------- redaction test

// A small mosaic that looks like pixelated dark text on a white field. There is no text under it.
function mosaic(cols, rows) {
  const c = document.createElement('canvas');
  c.width = cols; c.height = rows;
  const g = c.getContext('2d');
  let seed = 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  for (let y = 0; y < rows; y++) for (let x = 0; x < cols; x++) {
    const v = Math.round(120 + rnd() * 110);
    g.fillStyle = `rgb(${v},${v + 3},${v + 10})`;
    g.fillRect(x, y, 1, 1);
  }
  return c.toDataURL();
}

$$('[data-peel]').forEach((card) => {
  const shot = $('.peel-shot', card), secret = $('.peel-secret', card), box = $('.peel-box', card), say = $('[data-say]', card);
  const burned = card.dataset.peel === 'burned';
  if (burned) secret.style.backgroundImage = `url(${mosaic(22, 3)})`;
  const off = { x: 0, y: 0 };
  let grab = null;

  const place = () => {
    const pad = burned ? 0 : 4;
    box.style.left = `${secret.offsetLeft - pad}px`;
    box.style.top = `${secret.offsetTop - pad}px`;
    box.style.width = `${secret.offsetWidth + pad * 2}px`;
    box.style.height = `${secret.offsetHeight + pad * 2}px`;
  };
  place();
  new ResizeObserver(place).observe(shot);

  function tell(state, message) { say.dataset.state = state; say.textContent = message; }
  function moveLayer(x, y) {
    off.x = clamp(x, -box.offsetLeft, shot.clientWidth - box.offsetLeft - box.offsetWidth);
    off.y = clamp(y, -box.offsetTop, shot.clientHeight - box.offsetTop - box.offsetHeight);
    box.style.transform = `translate(${off.x}px, ${off.y}px)`;
    if (Math.hypot(off.x, off.y) > 22) tell('leak', t('There is the key. The box was only lying on top of it.'));
    else tell('', t('Looks safe.'));
  }
  function tug(x, y) {
    const t = `translate(${clamp(x * 0.1, -9, 9)}px, ${clamp(y * 0.1, -6, 6)}px)`;
    secret.style.transition = 'none';
    secret.style.transform = t;
    tell('safe', t('Nothing to move aside. Those pixels are the picture now.'));
  }
  function release() {
    secret.style.transition = reducedMotion ? 'none' : 'transform .35s cubic-bezier(.3, 1.6, .5, 1)';
    secret.style.transform = '';
  }

  box.addEventListener('pointerdown', (e) => {
    box.setPointerCapture(e.pointerId);
    grab = { x: e.clientX - off.x, y: e.clientY - off.y };
    e.preventDefault();
  });
  box.addEventListener('pointermove', (e) => {
    if (!grab) return;
    if (burned) tug(e.clientX - grab.x, e.clientY - grab.y); else moveLayer(e.clientX - grab.x, e.clientY - grab.y);
  });
  const drop = () => { grab = null; if (burned) release(); };
  box.addEventListener('pointerup', drop);
  box.addEventListener('pointercancel', drop);
  box.addEventListener('keydown', (e) => {
    const d = { ArrowLeft: [-14, 0], ArrowRight: [14, 0], ArrowUp: [0, -14], ArrowDown: [0, 14] }[e.key];
    if (!d) return;
    e.preventDefault();
    if (burned) { tug(d[0] * 6, d[1] * 6); setTimeout(release, 140); } else moveLayer(off.x + d[0], off.y + d[1]);
  });
});

// ---------------------------------------------------------------- PDF: find and edit a line

(() => {
  const root = $('#pdfdemo');
  if (!root) return;
  $('[data-pdf-top]', root).outerHTML = topbar({ name: t('{file} — page {page} of {pages}', { file: 'Proposal.pdf', page: 1, pages: 2 }) });
  $('[data-pdf-foot]', root).outerHTML = statusbar({ name: 'Proposal.pdf', dims: '1854 × 2400', pct: '62%', format: 'PDF', id: 'tab-pdf', page: `<span class="sb-page"><span>${t('Page')}</span><span class="sb-page-input">1</span><span>${t('of {pages}', { pages: 2 })}</span></span>` });
  const lines = $$('.pdf-line', root), find = $('[data-find]', root), count = $('[data-find-count]', root), status = $('[data-pdf-status]', root);
  // The typo of the sample contract, in the page's language: it is in one of its lines.
  const TYPO = t('invocie');
  let editing = null;

  lines.forEach((l) => { l.dataset.text = l.textContent; l.tabIndex = 0; l.title = t('Double-click to edit this line'); });

  function paint() {
    const q = find.value.trim().toLowerCase();
    let hits = 0;
    for (const l of lines) {
      if (l === editing) continue;
      const text = l.dataset.text;
      if (!q) { l.textContent = text; continue; }
      let html = '', from = 0, at;
      const low = text.toLowerCase();
      while ((at = low.indexOf(q, from)) !== -1) {
        html += `${esc(text.slice(from, at))}<mark>${esc(text.slice(at, at + q.length))}</mark>`;
        from = at + q.length;
        hits++;
      }
      l.innerHTML = html + esc(text.slice(from));
    }
    count.textContent = q ? (hits ? t('{count} found', { count: hits }) : t('No match')) : '';
  }

  function edit(line) {
    if (editing === line) return;
    if (editing) editing.blur();
    editing = line;
    line.textContent = line.dataset.text;
    line.setAttribute('contenteditable', 'plaintext-only');
    if (line.contentEditable !== 'plaintext-only') line.setAttribute('contenteditable', 'true');
    line.spellcheck = false;
    line.focus();
    const node = line.firstChild, at = line.dataset.text.indexOf(TYPO);
    if (node) {
      const range = document.createRange();
      if (at >= 0) { range.setStart(node, at); range.setEnd(node, at + TYPO.length); } else { range.selectNodeContents(line); range.collapse(false); }
      const sel = getSelection();
      sel.removeAllRanges();
      sel.addRange(range);
    }
    status.textContent = t('Editing one line. Press Enter to save it.');
  }

  function commit(line, keep) {
    if (editing !== line) return;
    const before = line.dataset.text;
    const after = keep ? line.textContent.replace(/\s+/g, ' ').trim() || before : before;
    editing = null;
    line.removeAttribute('contenteditable');
    line.dataset.text = after;
    if (after !== before) {
      status.textContent = before.includes(TYPO) && !after.includes(TYPO)
        ? t('Typo fixed. The line is saved as real text, in the page’s own font.')
        : t('Line saved as real text, in the page’s own font.');
    } else status.textContent = '';
    paint();
  }

  for (const l of lines) {
    l.addEventListener('dblclick', () => edit(l));
    l.addEventListener('pointerup', (e) => { if (e.pointerType === 'touch') edit(l); });
    l.addEventListener('keydown', (e) => {
      if (editing !== l) { if (e.key === 'Enter') { e.preventDefault(); edit(l); } return; }
      if (e.key === 'Enter') { e.preventDefault(); l.blur(); }
      else if (e.key === 'Escape') { e.preventDefault(); commit(l, false); l.blur(); }
    });
    l.addEventListener('blur', () => commit(l, true));
  }
  find.addEventListener('input', paint);
})();

// ---------------------------------------------------------------- drag-out: the tab goes into the chat

(() => {
  const root = $('#dragdemo');
  const tab = $('[data-drag-tab]', root), chat = $('[data-chat]', root), log = $('[data-chat-log]', root);
  tab.innerHTML = tabArt('PNG', 'tab-drag');
  let ghost = null, start = null;
  async function send() {
    try {
      const url = URL.createObjectURL(await demo.flatten());
      const li = document.createElement('li');
      li.className = 'msg mine';
      li.innerHTML = `<img alt="${t('The annotated dashboard, dropped into the chat')}" draggable="false">`;
      $$('.msg.mine', log).forEach((m) => m.remove());
      log.append(li);
      $('img', li).src = url;
      chat.classList.add('sent');
    } catch { toast(t('This browser would not hand over the picture.')); }
  }
  const over = (e) => { const r = chat.getBoundingClientRect(); return e.clientX > r.left && e.clientX < r.right && e.clientY > r.top && e.clientY < r.bottom; };
  const done = () => { ghost?.remove(); ghost = null; start = null; chat.classList.remove('over'); };
  tab.addEventListener('pointerdown', (e) => { if (e.button === 0) { e.preventDefault(); tab.setPointerCapture(e.pointerId); start = { x: e.clientX, y: e.clientY }; } });
  tab.addEventListener('pointermove', (e) => {
    if (!start) return;
    if (!ghost) {
      if (Math.hypot(e.clientX - start.x, e.clientY - start.y) < 5) return;
      ghost = document.createElement('div');
      ghost.className = 'drag-file';
      ghost.innerHTML = '<img src="/img/dashboard.png" alt=""><span>Dashboard.png</span>';
      document.body.append(ghost);
    }
    ghost.style.transform = `translate(${e.clientX}px, ${e.clientY}px) translate(-50%, -50%) rotate(-3deg)`;
    chat.classList.toggle('over', over(e));
  });
  tab.addEventListener('pointerup', (e) => { const drop = ghost && over(e), click = start && !ghost; done(); if (drop || click) send(); });
  tab.addEventListener('pointercancel', done);
  tab.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); send(); } });
})();

// ---------------------------------------------------------------- interface tour

(() => {
  const tabs = $$('.tabs [role="tab"]');
  const picture = $('[data-tour-img]'), caption = $('[data-tour-cap]'), panel = $('#tour-panel');
  if (!tabs.length) return;
  function show(tab, focus) {
    tabs.forEach((t) => { const on = t === tab; t.setAttribute('aria-selected', String(on)); t.tabIndex = on ? 0 : -1; });
    picture.dataset.shot = tab.dataset.shot;
    picture.alt = tab.dataset.alt;
    caption.textContent = tab.dataset.cap;
    panel.setAttribute('aria-labelledby', tab.id);
    paintTheme();
    if (focus) tab.focus();
  }
  tabs.forEach((tab, i) => {
    tab.addEventListener('click', () => show(tab));
    tab.addEventListener('pointerenter', () => { new Image().src = `/img/shot-${tab.dataset.shot}-${document.documentElement.dataset.theme}.jpg`; }, { once: true });
    tab.addEventListener('keydown', (e) => {
      const step = { ArrowRight: 1, ArrowLeft: -1 }[e.key];
      if (step) { e.preventDefault(); show(tabs[(i + step + tabs.length) % tabs.length], true); }
    });
  });
})();

// ---------------------------------------------------------------- comparison table

(() => {
  const table = $('[data-cmp]');
  if (!table) return;
  const APPS = ['SkitchCraft', 'Skitch', 'CleanShot X', 'Shottr', 'Flameshot', 'ShareX'];
  // y yes, p partly, n no; one letter per app, in the order above.
  const ROWS = [
    ['macOS', 'yyyyyn'], ['Windows', 'ynnnyy'], ['Linux', 'ynnnyn'],
    [t('Free'), 'yynpyy'], [t('Open source'), 'ynnnyy'], [t('Still being updated'), 'ynyyyy'],
    [t('Screen recording'), 'ynynny'], [t('Microphone and camera bubble'), 'ynynnp'],
    [t('Open and annotate animated GIFs'), 'ynnnnn'],
    [t('Edit the text of a PDF'), 'ynnnnn'],
    [t('Folder viewer with filmstrip and grid'), 'ynnnnn'],
    [t('Copy text from a picture'), 'pnyyny'],
    [t('Scrolling capture'), 'nnyyny'],
  ];
  const WORD = { y: t('yes'), p: t('partly'), n: t('no') }, MARK = { y: 'mk-yes', p: 'mk-part', n: 'mk-no' };
  const col = (i) => (i === 0 ? ' class="us"' : ` data-c="${i}"`);
  table.insertAdjacentHTML('beforeend',
    `<thead><tr><td></td>${APPS.map((a, i) => `<th scope="col"${col(i)}>${a}</th>`).join('')}</tr></thead><tbody>`
    + ROWS.map(([label, marks]) => `<tr><th scope="row">${label}</th>${[...marks].map((m, i) =>
      `<td${col(i)}><span class="mk ${MARK[m]}" aria-hidden="true"></span><span class="sr">${WORD[m]}</span></td>`).join('')}</tr>`).join('')
    + '</tbody>');
  const buttons = $$('.vs [data-vs]');
  function pick(vs) {
    table.dataset.vs = vs;
    buttons.forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.vs === vs)));
  }
  buttons.forEach((b) => b.addEventListener('click', () => pick(b.dataset.vs)));
  pick(matchMedia('(max-width: 720px)').matches ? '1' : 'all');
})();

// ---------------------------------------------------------------- command palette

(() => {
  const dialog = $('#cmdk');
  if (!dialog?.showModal) { $$('[data-open-palette]').forEach((b) => { b.hidden = true; }); return; }
  const input = $('[data-palette-input]', dialog), list = $('[data-palette-list]', dialog);
  const COMMANDS = [
    [t('Get the download link'), t('Sign up'), () => { goTo('#top'); setTimeout(() => $('#email-hero').focus({ preventScroll: true }), 450); }],
    [t('Switch between light and dark'), t('Theme'), toggleTheme],
    [t('Switch to advanced mode'), t('Modes'), () => { demo.setAdvanced(true); goTo('#modes'); }],
    [t('Switch to simple mode'), t('Modes'), () => { demo.setAdvanced(false); goTo('#modes'); }],
    [t('Record the screen'), t('Capture'), () => { studio.again(); goTo('#capture'); }],
    [t('Draw an arrow'), 'A', () => demo.use('arrow')],
    [t('Write on the picture'), 'T', () => demo.use('text')],
    [t('Outline something'), 'R', () => demo.use('shape')],
    [t('Draw with the pen'), 'P', () => demo.use('pen')],
    [t('Hide something private'), 'B', () => demo.use('redact')],
    [t('Number the steps'), 'N', () => demo.step()],
    [t('Undo the last mark'), isMac ? '⌘Z' : 'Ctrl+Z', () => demo.undo()],
    [t('Share the annotated picture'), isMac ? '⇧⌘S' : 'Ctrl+Shift+S', () => demo.share()],
    [t('Copy the annotated picture'), '', () => demo.copy()],
    [t('Try to peel off a redaction'), t('Annotate'), () => goTo('#annotate')],
    [t('Fix a typo in a PDF'), t('Annotate'), () => goTo('#pdf')],
    [t('Drag a picture into a chat'), t('Share'), () => goTo('#share')],
    [t('See what changed since Skitch'), t('Changes'), () => goTo('#changes')],
    [t('Look at the interface'), t('Interface'), () => goTo('#tour')],
    [t('Compare with other apps'), t('Compare'), () => goTo('#compare')],
    [t('Change the language'), t('Language'), openLangPicker],
  ];
  let shown = COMMANDS, active = 0;

  function paint() {
    const q = input.value.trim().toLowerCase();
    shown = COMMANDS.filter(([name]) => q.split(/\s+/).every((word) => name.toLowerCase().includes(word)));
    active = clamp(active, 0, Math.max(0, shown.length - 1));
    list.innerHTML = shown.length
      ? shown.map(([name, hintText], i) => `<li role="option" id="cmd-${i}" aria-selected="${i === active}" data-i="${i}"><span>${name}</span>${hintText ? `<small>${hintText}</small>` : ''}</li>`).join('')
      : `<li class="empty">${t('No command with that name.')}</li>`;
    input.setAttribute('aria-activedescendant', shown.length ? `cmd-${active}` : '');
    $(`#cmd-${active}`, list)?.scrollIntoView({ block: 'nearest' });
  }
  function open() { if (dialog.open) return; input.value = ''; active = 0; paint(); dialog.showModal(); input.focus(); }
  function run(i) {
    const cmd = shown[i];
    if (!cmd) return;
    dialog.close();
    cmd[2]();
  }

  input.addEventListener('input', () => { active = 0; paint(); });
  input.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowDown') { e.preventDefault(); active = (active + 1) % Math.max(1, shown.length); paint(); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); active = (active - 1 + shown.length) % Math.max(1, shown.length); paint(); }
    else if (e.key === 'Enter') { e.preventDefault(); run(active); }
  });
  list.addEventListener('click', (e) => { const li = e.target.closest('[data-i]'); if (li) run(+li.dataset.i); });
  list.addEventListener('pointermove', (e) => {
    const li = e.target.closest('[data-i]');
    if (li && +li.dataset.i !== active) { active = +li.dataset.i; paint(); }
  });
  dialog.addEventListener('click', (e) => { if (e.target === dialog) dialog.close(); });
  document.addEventListener('keydown', (e) => {
    if ((isMac ? e.metaKey : e.ctrlKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === 'k') { e.preventDefault(); dialog.open ? dialog.close() : open(); }
  });
  $$('[data-open-palette]').forEach((b) => b.addEventListener('click', open));
})();

// ---------------------------------------------------------------- languages: a pick in the header is kept (see lang.js)

const keepLang = (code) => {
  try { localStorage.setItem('sc-lang', code); } catch { /* the page at / then follows the browser */ }
};
$$('[data-lang-pick]').forEach((select) => {
  select.addEventListener('change', () => {
    keepLang(select.value);
    location.href = `${select.value === 'en' ? '/' : `/${select.value}/`}${location.hash}`;
  });
  // Back to this page from the cache: show its own language again, not the one picked before leaving.
  addEventListener('pageshow', () => { select.value = LANG; });
});

// ---------------------------------------------------------------- sign-up forms

(() => {
  const forms = $$('[data-join]');
  const guess = /Windows/i.test(navigator.userAgent) ? 'windows' : /Mac|iPhone|iPad/i.test(navigator.userAgent) ? 'macos' : /Linux|X11/i.test(navigator.userAgent) ? 'linux' : '';
  const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

  function done(address) {
    for (const f of forms) {
      f.setAttribute('data-done', '');
      const note = $('[data-join-note]', f);
      note.removeAttribute('data-state');
      note.textContent = address
        ? t('You are on the list. The download link will go to {address} when your seat opens.', { address })
        : t('You are on the list. The download link will arrive by e-mail when your seat opens.');
    }
  }
  try { if (localStorage.getItem('sc-joined')) done(''); } catch { /* storage can be blocked; the form just shows again */ }

  for (const form of forms) {
    const email = $('input[name="email"]', form), button = $('button[type="submit"]', form), note = $('[data-join-note]', form);
    const idle = note.textContent;
    const choice = guess && $(`input[name="platform"][value="${guess}"]`, form);
    if (choice) choice.checked = true;
    const fail = (message, field) => {
      note.dataset.state = 'error';
      note.textContent = message;
      if (field) { email.setAttribute('aria-invalid', 'true'); email.focus(); }
    };
    email.addEventListener('input', () => {
      if (!email.hasAttribute('aria-invalid')) return;
      email.removeAttribute('aria-invalid');
      note.removeAttribute('data-state');
      note.textContent = idle;
    });
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const address = email.value.trim();
      if (!EMAIL.test(address) || address.length > 254) { fail(t('That does not look like an e-mail address. Check it and send again.'), true); return; }
      const data = new FormData(form);
      button.disabled = true;
      const label = button.textContent;
      button.textContent = t('Sending…');
      try {
        const res = await fetch(form.dataset.endpoint, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            email: address,
            platform: data.get('platform') || 'unknown',
            source: form.dataset.source || '',
            locale: navigator.language || '',
            website: data.get('website') || '',
          }),
        });
        // A host that answers every unknown path with a page would otherwise look like a success.
        const reply = res.ok ? await res.json().catch(() => null) : null;
        if (reply?.ok === true) {
          try { localStorage.setItem('sc-joined', '1'); } catch { /* fine without it */ }
          done(address);
        } else if (res.status === 400) fail(t('That does not look like an e-mail address. Check it and send again.'), true);
        else fail(t('The list did not take your address just now. Send it again in a minute.'));
      } catch {
        fail(t('The list could not be reached. Check your connection and send again.'));
      } finally {
        button.disabled = false;
        button.textContent = label;
      }
    });
  }
})();
