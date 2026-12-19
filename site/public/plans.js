// The plan cards of /pricing and /cloud (issue #287 §3.8 and §3.10), drawn from the service's configuration
// (GET /api/share/config, src/cloud-config.js): as many plans as the service lists, in its order, with every figure
// from it, formatted with Intl in the page's language. The page never writes a price of its own. No DOM and no import:
// cloud-site.js passes the page's t(), and src/pricing.test.js runs it in Node.

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

/** The number in a price as the service shows it ("€3.99", "3,99 €", "$39"), or null. */
export function amount(display) {
  const m = typeof display === 'string' ? display.match(/\d+(?:[.,]\d{1,2})?/) : null;
  return m ? Number(m[0].replace(',', '.')) : null;
}

/** The currency of a price as the service shows it (euros or dollars: billing.js), or null. */
export function currencyOf(display) {
  if (typeof display !== 'string') return null;
  if (display.includes('€') || /\bEUR\b/i.test(display)) return 'EUR';
  if (display.includes('$') || /\bUSD\b/i.test(display)) return 'USD';
  return null;
}

/** What a year costs less than twelve months, as a fraction (0.19), or null when the prices cannot be read. */
export function saving(prices) {
  const month = amount(prices?.month), year = amount(prices?.year);
  if (!month || !year || currencyOf(prices.month) !== currencyOf(prices.year)) return null;
  const s = 1 - year / (month * 12);
  return s > 0.005 ? s : null;
}

/**
 * The plans to show: the free ones and those on sale, in the service's order. While purchases are off (or no paid plan
 * is on sale yet), the first paid plan is shown too, marked as coming. A plan the service lists but does not sell
 * (Studio until its Stripe prices exist: decision 6) is not shown.
 */
export function shownPlans(config) {
  const plans = Array.isArray(config?.plans) ? config.plans.filter((p) => p && typeof p.id === 'string') : [];
  const paid = plans.filter((p) => p.prices);
  const onSale = config?.features?.purchases !== false ? paid.filter((p) => p.available) : [];
  const coming = onSale.length ? [] : paid.slice(0, 1);
  return plans.filter((p) => !p.prices || onSale.includes(p) || coming.includes(p))
    .map((p) => ({ ...p, coming: coming.includes(p) }));
}

/** A size in the page's language, from bytes (binary units, as the app and the library). */
export function sizeText(n, lang) {
  const gb = n >= 1024 ** 3;
  return new Intl.NumberFormat(lang, { style: 'unit', unit: gb ? 'gigabyte' : 'megabyte', maximumFractionDigits: 1 }).format(n / 1024 ** (gb ? 3 : 2));
}

/** A price from the service in the page's language: formatted with Intl when it can be read, else as it came. */
export function priceText(display, lang, value = amount(display)) {
  const currency = currencyOf(display);
  if (value === null || !currency) return String(display ?? '');
  return new Intl.NumberFormat(lang, { style: 'currency', currency, minimumFractionDigits: value % 1 ? 2 : 0, maximumFractionDigits: 2 }).format(value);
}

/**
 * The cards, as HTML. `period` is "month" or "year"; `full` adds the buttons (the pricing page); `home` is the home
 * page of the page's language ("/" or "/fr/"), for the download link.
 */
export function planCards(config, { period = 'year', t, lang = 'en', full = false, home = '/' }) {
  const plans = shownPlans(config);
  const firstPaid = plans.find((p) => p.prices);
  return plans.map((p, i) => {
    const prev = plans[i - 1];
    const months = p.retention_days ? Math.max(1, Math.round(p.retention_days / 30.4)) : null;
    const benefits = [
      Number.isFinite(p.storage) ? t('{storage} of storage', { storage: sizeText(p.storage, lang) }) : null,
      prev?.prices ? t('Everything in {plan}', { plan: prev.label })
        : p.strip ? t('The SkitchCraft strip under each new picture') : t('No strip, also on pictures already shared'),
      months ? t('A picture nobody views for {months} months expires', { months: new Intl.NumberFormat(lang).format(months) }) : t('Links kept for as long as you subscribe'),
    ].filter(Boolean);
    let price = '';
    if (!p.prices) {
      if (firstPaid) price = `<p class="cs-price">${esc(priceText(firstPaid.prices.month, lang, 0))}</p><p class="cs-cap">${esc(t('Free, with no time limit'))}</p>`;
    } else if (period === 'year') {
      const s = saving(p.prices), year = amount(p.prices.year);
      const perMonth = year ? priceText(p.prices.year, lang, Math.round((year / 12) * 100) / 100) : null;
      const cap = [perMonth && currencyOf(p.prices.year) ? esc(t('{price} a month, billed yearly', { price: perMonth })) : '',
        s ? `<span class="cs-save">${esc(t('Save {pct}', { pct: new Intl.NumberFormat(lang, { style: 'percent', maximumFractionDigits: 0 }).format(s) }))}</span>` : '']
        .filter(Boolean).join(' · ');
      price = `<p class="cs-price">${esc(priceText(p.prices.year, lang))} <small>${esc(t('a year'))}</small></p>${cap ? `<p class="cs-cap">${cap}</p>` : ''}`;
    } else {
      price = `<p class="cs-price">${esc(priceText(p.prices.month, lang))} <small>${esc(t('a month'))}</small></p><p class="cs-cap">${esc(t('Billed monthly'))}</p>`;
    }
    let action = '';
    if (full) {
      if (!p.prices) action = `<a class="btn btn-line" href="${esc(home)}#download">${esc(t('Get SkitchCraft'))}</a>`;
      else if (p.coming) action = `<p class="cs-soon">${esc(t('Coming soon'))}</p>`;
      else action = `<a class="btn ${p === firstPaid ? 'btn-pink' : 'btn-line'}" href="/library">${esc(t('Get {plan}', { plan: p.label }))}</a>`;
    }
    return `<li class="cs-plan${p === firstPaid ? ' cs-hl' : ''}" data-plan="${esc(p.id)}"><h3>${esc(p.label)}</h3>${price}<ul>${benefits.map((b) => `<li>${esc(b)}</li>`).join('')}</ul>${action}</li>`;
  }).join('');
}

/** The figures of the Cloud page's rules, from the configuration: { size, rate, expiry } sentences, or null each. */
export function ruleTexts(config, { t, lang = 'en' }) {
  const L = config?.limits ?? {};
  const num = (n) => new Intl.NumberFormat(lang).format(n);
  const free = (config?.plans ?? []).find((p) => p && !p.prices);
  const months = free?.retention_days ? Math.max(1, Math.round(free.retention_days / 30.4)) : null;
  return {
    size: Number.isFinite(L.max_bytes) && Number.isFinite(L.max_pixels)
      ? t('{size} and {mp} megapixels per picture.', { size: sizeText(L.max_bytes, lang), mp: num(Math.round(L.max_pixels / 1e6)) }) : null,
    rate: Number.isFinite(L.uploads_per_hour) && Number.isFinite(L.uploads_per_day)
      ? t('{hour} uploads per hour and {day} per day.', { hour: num(L.uploads_per_hour), day: num(L.uploads_per_day) }) : null,
    expiry: months ? t('On Free, a link expires after {months} months without a view. On Pro, it stays for as long as you subscribe.', { months: num(months) }) : null,
  };
}
