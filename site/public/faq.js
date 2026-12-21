// The FAQ page: the search field, the topic being read, and the question an address points to (/faq#id).
const $$ = (sel) => [...document.querySelectorAll(sel)];
const search = document.querySelector('[data-faq-search]');
const words = document.querySelector('[data-faq-words]').content;
const none = document.querySelector('[data-faq-none]');
const count = document.querySelector('[data-faq-count]');
const topics = $$('.fq').map((el) => ({ el, link: document.querySelector(`.fq-nav a[href="#${el.id}"]`), items: [...el.querySelectorAll('details')] }));
const plain = (s) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

search.closest('[role="search"]').hidden = false;
search.addEventListener('input', () => {
  const terms = plain(search.value).split(/\s+/).filter(Boolean);
  let found = 0;
  for (const { el, link, items } of topics) {
    let here = 0;
    for (const d of items) {
      const text = plain(d.textContent);
      d.hidden = !terms.every((w) => text.includes(w));
      if (!d.hidden) here++;
    }
    el.hidden = here === 0;
    link.parentElement.hidden = here === 0;
    found += here;
  }
  none.hidden = found > 0;
  count.textContent = terms.length ? words.querySelector('[data-k="found"]').textContent.replace('{n}', found) : '';
});

function paint() {
  const current = topics.filter(({ el }) => !el.hidden && el.getBoundingClientRect().top < innerHeight * 0.4).at(-1) ?? topics[0];
  for (const t of topics) { if (t === current) t.link.setAttribute('aria-current', 'true'); else t.link.removeAttribute('aria-current'); }
}
let queued = false;
addEventListener('scroll', () => { if (!queued) { queued = true; requestAnimationFrame(() => { queued = false; paint(); }); } }, { passive: true });
paint();

function openTarget() {
  const target = location.hash && document.getElementById(decodeURIComponent(location.hash.slice(1)));
  if (target instanceof HTMLDetailsElement) { target.open = true; target.scrollIntoView(); }
}
addEventListener('hashchange', openTarget);
openTarget();
