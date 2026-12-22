// SkitchCraft landing page: the theme, the demos, the redact tools, the PDF line editor, the drag-out test, the screen
// tabs, the "On this page" menu, the command palette and the sign-up forms. No dependencies, no build step.
import { LANG, t } from './i18n.js';
import './nav.js';
import { withOrigin } from './origin.js';
import { mountSprite, tabArt } from './icons.js';
import { statusbar, topbar } from './window.js';
import { createDemo } from './demo.js';
import { createStudio } from './studio.js';
import { createHide } from './hide.js';
import { clamp, esc } from './ink.js';

const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
const isMac = /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent);

mountSprite();
if (!isMac) $$('[data-mod]').forEach((k) => { k.textContent = 'Ctrl'; });
$$('.kbd-btn').forEach((b) => b.setAttribute('aria-label', `${b.getAttribute('aria-label')}, ${b.textContent}`)); // the keys shown are part of its name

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
$('[data-demo-replay]').addEventListener('click', demo.replay);
$('[data-demo-shot]').addEventListener('click', demo.screenshot);

const studio = createStudio({ root: $('#studio'), hint: $('[data-studio-hint]'), toast, reducedMotion });
$('[data-studio-again]').addEventListener('click', studio.again);

// ---------------------------------------------------------------- redact tools

createHide({ root: $('#hidedemo') });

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
  tab.setAttribute('aria-label', `${tab.getAttribute('aria-label')}, PNG`); // what the tab shows is part of its name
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

// ---------------------------------------------------------------- "On this page": the sections, and the one being read

(() => {
  const toc = $('[data-toc]');
  if (!toc) return;
  const button = $('button', toc), now = $('[data-toc-now]', toc), last = $('#tour');
  const links = $$('a', toc).map((a) => [a, $(a.getAttribute('href'))]);
  const set = (open) => { toc.toggleAttribute('data-open', open); button.setAttribute('aria-expanded', String(open)); };
  let queued = false;
  function paint() {
    queued = false;
    // The Cloud section is hidden for most visitors: it has no box then.
    const seen = links.filter(([, section]) => section.offsetParent);
    const current = seen.filter(([, section]) => section.getBoundingClientRect().top < innerHeight * 0.4).at(-1);
    const shown = !!current && last.getBoundingClientRect().bottom > innerHeight * 0.4;
    toc.toggleAttribute('data-show', shown);
    if (!shown) set(false);
    for (const [a] of links) { if (a === current?.[0]) a.setAttribute('aria-current', 'true'); else a.removeAttribute('aria-current'); }
    now.textContent = current?.[0].textContent ?? '';
  }
  const queue = () => { if (!queued) { queued = true; requestAnimationFrame(paint); } };
  addEventListener('scroll', queue, { passive: true });
  addEventListener('resize', queue);
  button.addEventListener('click', () => set(!toc.hasAttribute('data-open')));
  toc.addEventListener('click', (e) => { if (e.target.closest('a')) set(false); });
  document.addEventListener('click', (e) => { if (!toc.contains(e.target)) set(false); });
  toc.addEventListener('keydown', (e) => { if (e.key === 'Escape' && toc.hasAttribute('data-open')) { set(false); button.focus(); } });
  paint();
})();

// ---------------------------------------------------------------- command palette

(() => {
  const dialog = $('#cmdk');
  if (!dialog?.showModal) { $$('[data-open-palette]').forEach((b) => { b.hidden = true; }); return; }
  const input = $('[data-palette-input]', dialog), list = $('[data-palette-list]', dialog);
  const COMMANDS = [
    [t('Download SkitchCraft'), t('Download'), () => { goTo('#top'); setTimeout(() => $('#download .btn-pink')?.focus({ preventScroll: true }), 450); }],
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
    [t('Save the whole window as a picture'), '', () => { goTo('#modes'); demo.screenshot(); }],
    [t('Replay the animation'), '', () => { goTo('#modes'); demo.replay(); }],
    [t('Try the redact tools'), t('Annotate'), () => goTo('#annotate')],
    [t('Fix a typo in a PDF'), t('Annotate'), () => goTo('#pdf')],
    [t('Drag a picture into a chat'), t('Share'), () => goTo('#share')],
    [t('See what changed since Skitch'), t('Changes'), () => { location.href = withOrigin(`${LANG === 'en' ? '' : `/${LANG}`}/compare`); }],
    [t('Look at the interface'), t('Interface'), () => goTo('#tour')],
    [t('Compare with other apps'), t('Compare'), () => { location.href = withOrigin(`${LANG === 'en' ? '' : `/${LANG}`}/compare`); }],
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
    location.href = withOrigin(`${select.value === 'en' ? '/' : `/${select.value}/`}${location.hash}`);
  });
  // Back to this page from the cache: show its own language again, not the one picked before leaving.
  addEventListener('pageshow', () => { select.value = LANG; });
});

// ---------------------------------------------------------------- downloads and the e-mail form

/** The visitor's desktop system, or '' on a phone, a tablet or an unknown system. */
const guessSystem = (ua = navigator.userAgent) =>
  /Android|iPhone|iPad|iPod|Mobile/i.test(ua) ? '' : /Windows/i.test(ua) ? 'windows' : /Mac/i.test(ua) ? 'macos' : /Linux|X11|CrOS/i.test(ua) ? 'linux' : '';

// The visitor's system comes first, in pink; the others stay outlined. Unknown system: the page's order (macOS first).
(() => {
  const system = guessSystem();
  if (!system) return;
  for (const row of $$('[data-get] .get-row')) {
    const mine = $(`[data-os="${system}"]`, row);
    if (!mine) continue;
    for (const b of $$('[data-os]', row)) { b.classList.toggle('btn-pink', b === mine); b.classList.toggle('btn-line', b !== mine); }
    row.prepend(mine);
  }
})();

(() => {
  const forms = $$('[data-join]');
  const guess = guessSystem();
  const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

  function done(address) {
    for (const f of forms) {
      f.setAttribute('data-done', '');
      const note = $('[data-join-note]', f);
      note.removeAttribute('data-state');
      note.textContent = address
        ? t('Thank you. We will write to {address} when version 1.0 is out.', { address })
        : t('You are on the list. We will write to you when version 1.0 is out.');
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
      // {account} becomes the link to the X account.
      const [before, after] = message.split('{account}');
      note.textContent = before;
      if (after !== undefined) {
        const link = document.createElement('a');
        link.href = 'https://x.com/skitchcraft';
        link.rel = 'me';
        link.textContent = '@skitchcraft';
        note.append(link, after);
      }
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
        const reply = res.ok || res.status === 400 ? await res.json().catch(() => null) : null;
        if (reply?.ok === true) {
          try { localStorage.setItem('sc-joined', '1'); } catch { /* fine without it */ }
          done(address);
        } else if (res.status === 400 && reply?.error === 'disposable_email') fail(t('This is a throwaway address. Use one you will keep, or follow {account} for the news.'), true);
        else if (res.status === 400) fail(t('That does not look like an e-mail address. Check it and send again.'), true);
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
