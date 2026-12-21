// The comparison page: shows one app beside SkitchCraft, or all five. Narrow screens start with one.
const table = document.querySelector('[data-cmp]');
const buttons = [...document.querySelectorAll('.vs [data-vs]')];
function pick(vs) {
  table.dataset.vs = vs;
  for (const b of buttons) b.setAttribute('aria-pressed', String(b.dataset.vs === vs));
}
for (const b of buttons) b.addEventListener('click', () => pick(b.dataset.vs));
document.querySelector('.vs').hidden = false;
if (matchMedia('(max-width: 720px)').matches) pick('1');
