// The Cloud page (/cloud) and the pricing page (/pricing): their plans and figures come from the service's
// configuration (GET /api/share/config), so that no price, size or duration is written in the page (issue #287 §3.8,
// docs/cloud-launch-decisions.md, guess 9). Without a script, or when the configuration cannot be read, the page keeps
// its plain cards, which name no figure, and says where the prices are.
import { LANG, t } from './i18n.js';
import { planCards, ruleTexts, shownPlans } from './plans.js';

const list = document.querySelector('[data-plans]');
const pick = document.querySelector('[data-period-pick]');
const home = LANG === 'en' ? '/' : `/${LANG}/`;
let config = null;
let period = 'year';

function paint() {
  if (!config || !list) return;
  list.innerHTML = planCards(config, { period, t, lang: LANG, full: list.hasAttribute('data-full'), home });
}

function setPeriod(value, focus = false) {
  period = value;
  for (const b of pick.querySelectorAll('[role="radio"]')) {
    const on = b.dataset.period === value;
    b.setAttribute('aria-checked', String(on));
    b.tabIndex = on ? 0 : -1;
    if (on && focus) b.focus();
  }
  paint();
}

if (pick) {
  pick.addEventListener('click', (e) => {
    const b = e.target.closest('[role="radio"]');
    if (b) setPeriod(b.dataset.period);
  });
  pick.addEventListener('keydown', (e) => {
    if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(e.key)) return;
    e.preventDefault();
    setPeriod(period === 'year' ? 'month' : 'year', true);
  });
}

async function load() {
  list?.setAttribute('aria-busy', 'true');
  try {
    const response = await fetch('/api/share/config', { headers: { Accept: 'application/json', 'Accept-Language': LANG } });
    if (!response.ok) throw new Error(String(response.status));
    config = await response.json();
  } catch {
    // The plain cards stay, with the sentence that says where the prices are.
    list?.removeAttribute('aria-busy');
    return;
  }
  list?.removeAttribute('aria-busy');
  if (list && shownPlans(config).length) {
    paint();
    for (const note of document.querySelectorAll('[data-plans-static]')) note.hidden = true;
    if (pick && shownPlans(config).some((p) => p.prices)) pick.hidden = false;
  }
  const rules = ruleTexts(config, { t, lang: LANG });
  for (const el of document.querySelectorAll('[data-limit]')) {
    const text = rules[el.dataset.limit];
    if (text) el.textContent = text;
  }
}

load();
