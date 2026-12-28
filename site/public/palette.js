// The command palette (⌘K, or Ctrl+K). The home page gives it its own commands (app.js); every other page has the same
// ones (site-palette.js). The dialog and its styles (palette.css) are added to the page here.
import { t } from './i18n.js';

const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
const isMac = /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent);
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

/** Opens the header's language list; where a select cannot be opened from script, focuses it instead. */
export function openLangPicker() {
  const select = $('[data-lang-pick]');
  if (!select) return;
  select.focus({ preventScroll: true });
  try { select.showPicker(); } catch { /* older browsers, or no user gesture: the focused select opens with a key */ }
}

/** The empty dialog, and a promise of its styles. */
function build() {
  const styles = Object.assign(document.createElement('link'), { rel: 'stylesheet', href: '/palette.css' });
  const styled = new Promise((done) => { styles.onload = styles.onerror = done; });
  document.head.append(styles);
  const dialog = Object.assign(document.createElement('dialog'), { className: 'cmdk', id: 'cmdk' });
  dialog.setAttribute('aria-label', t('Command palette'));
  dialog.innerHTML = `<input type="text" placeholder="${t('Type a command')}" aria-label="${t('Type a command')}" data-palette-input autocomplete="off" spellcheck="false" role="combobox" aria-expanded="true" aria-controls="palette-list" aria-autocomplete="list">
  <ul id="palette-list" role="listbox" aria-label="${t('Command palette')}" data-palette-list></ul>
  <p class="palette-foot"><span>${t('<kbd>↑</kbd><kbd>↓</kbd> to move')}</span><span>${t('<kbd>↵</kbd> to run')}</span><span>${t('<kbd>esc</kbd> to close')}</span></p>`;
  document.body.append(dialog);
  return { dialog, styled };
}

/**
 * Opens on ⌘K and on every [data-open-palette] button. A command: [its name, the hint at its right, what it does].
 * Returns the function that opens it.
 */
export function mountPalette(COMMANDS) {
  if (!isMac) $$('[data-mod]').forEach((k) => { k.textContent = 'Ctrl'; });
  $$('.kbd-btn').forEach((b) => b.setAttribute('aria-label', `${b.getAttribute('aria-label')}, ${b.textContent}`)); // the keys shown are part of its name
  const { dialog, styled } = build();
  const input = $('[data-palette-input]', dialog), list = $('[data-palette-list]', dialog);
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
  async function open() { await styled; if (dialog.open) return; input.value = ''; active = 0; paint(); dialog.showModal(); input.focus(); }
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
  return open;
}
