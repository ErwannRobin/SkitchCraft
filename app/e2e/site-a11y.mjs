// Accessibility check of the website and of SkitchCraft Cloud's pages (share page, error pages, web library, account
// pages), as e2e/a11y.mjs does for the app: axe-core (WCAG 2.2 A and AA, target sizes too) in Chromium, in light and
// dark, in Arabic and on a phone; and no sideways scrolling at 320 px (WCAG 1.4.10). The pages come from
// e2e/site-server.mjs: the real Worker, on this computer.
//
//   cd app && npm run test:a11y:site             (all of them; write the site's languages first: cd site && npm run i18n)
//   cd app && npm run test:a11y:site -- library  (the ones whose name matches)
import { chromium } from 'playwright';
import AxeBuilder from '@axe-core/playwright';
import { startSite } from './site-server.mjs';

const TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];
const only = new RegExp(process.argv[2] ?? '.', 'i');
const PARALLEL = 4;

/** Known problems: an axe rule and a pattern of the failing element's selector. Fix them, then delete the entry. */
const KNOWN = [];

const site = await startSite();
const id = (p) => `/s/${p.id}`;
const post = (label) => async (page) => { await Promise.all([page.waitForLoadState('load'), page.click(label)]); await page.waitForTimeout(200); };

/** Pages: `path` (without its language), `session` (site-server.mjs), `act` (to reach the state). */
const PAGES = [
  { name: 'share page', path: id(site.picture), ready: 'main' },
  { name: 'share page, viewer open', path: id(site.picture), act: async (p) => { await p.click('.sp-stage > a'); await p.waitForSelector('.sp-viewer:not([hidden])'); } },
  { name: 'share page, its owner', path: id(site.picture), session: 'free', act: async (p) => { await p.waitForSelector('.sp-owner:not([hidden]), #sp-owner:not([hidden])'); } },
  { name: 'share page, no title', path: id(site.second) },
  { name: 'report form', path: `${id(site.picture)}/report` },
  { name: 'deleted picture', path: id(site.deleted) },
  { name: 'removed picture', path: id(site.removed) },
  { name: 'expired picture', path: id(site.expired) },
  { name: 'unknown picture', path: '/s/Ab3dEf7hJk' },
  { name: 'service down', path: '/test/down' },
  { name: 'sign-in confirmation', path: `/account/confirm?t=${site.confirm}` },
  { name: 'sign-in link too old', path: '/account/confirm?t=old' },
  { name: 'after a payment', path: '/account/done' },
  { name: 'after a payment, signed in', path: '/account/done', session: 'pro' },
  { name: 'payment left', path: '/account/cancelled' },
  { name: 'mail preferences', path: `/account/mail?u=${site.mail}` },
  { name: 'library, sign-in', path: '/library' },
  { name: 'library, wrong address', path: '/library', act: async (p) => { await p.fill('input[type=email]', 'a@b'); await post('button[type=submit]')(p); } },
  { name: 'library, mail sent', path: '/library', act: async (p) => { await p.fill('input[type=email]', 'ada@example.com'); await post('button[type=submit]')(p); } },
  { name: 'library, mailed link', path: `/library/confirm?t=${await site.libraryLink()}` },
  { name: 'library, explorer', path: '/library', session: 'free', ready: '#lw-items [data-id]' },
  { name: 'library, details', path: '/library', session: 'free', ready: '#lw-items [data-id]', act: async (p) => { await p.keyboard.press('Control+2'); await p.click('#lw-items [data-id]').catch(() => {}); await p.waitForTimeout(200); } },
  { name: 'library, a folder', path: `/library?folder=${site.folder.id ?? site.folder.folder?.id}`, session: 'free', ready: '#lw-items [data-id]' },
  { name: 'library, empty', path: '/library', session: 'empty', ready: '#libwin:not([hidden])' },
  { name: 'library, without script', path: '/library', session: 'free', script: false },
  { name: 'account, Free', path: '/library/account', session: 'free' },
  { name: 'account, Pro', path: '/library/account', session: 'pro' },
  { name: 'delete account', path: '/library/delete-account', session: 'free' },
  { name: 'delete account, address', path: '/library/delete-account', session: 'free', act: post('form button[type=submit]') },
  ...['', 'cloud', 'cloud/pricing', 'terms', 'privacy', 'feedback', 'linux', 'assets', 'compare', 'changelog', 'faq', 'nothing-here'].map((path) => ({ name: `website /${path}`, path: `/${path}`, localized: true })),
];
const LOOKS = [
  { name: 'light', context: {} },
  { name: 'dark', context: { colorScheme: 'dark' } },
  { name: 'Arabic', context: { locale: 'ar' }, lang: 'ar' },
  { name: 'phone, 320 px', context: { viewport: { width: 320, height: 640 }, hasTouch: true }, reflow: true },
];

const jobs = PAGES.flatMap((page) => LOOKS.map((look) => ({ page, look, name: `${page.name}, ${look.name}` }))).filter((job) => only.test(job.name));
const seen = new Set();
let failures = 0;

async function check(browser, { page: scene, look, name }) {
  const context = await browser.newContext({
    viewport: { width: 1280, height: 800 }, reducedMotion: 'reduce', locale: 'en-US', ...look.context,
    extraHTTPHeaders: scene.session ? { 'X-Test-Session': scene.session } : {},
  });
  const problems = [];
  try {
    if (scene.script === false) await context.route(/\.js$/, (route) => route.abort()); // axe itself needs a page that can run scripts
    const page = await context.newPage();
    page.on('pageerror', (e) => problems.push(`  page error: ${e.message}`));
    const path = look.lang && scene.localized ? `/${look.lang}${scene.path}` : scene.path;
    await page.goto(site.origin + path);
    if (scene.ready) await page.waitForSelector(scene.ready, { timeout: 10_000 });
    if (scene.act) await scene.act(page);
    await page.waitForTimeout(150);
    const facts = await page.evaluate(() => {
      const wide = document.documentElement.scrollWidth - window.innerWidth;
      const past = wide > 0 ? [...document.querySelectorAll('body *')].filter((e) => { const r = e.getBoundingClientRect(); return r.width && (r.right > window.innerWidth + 1 || r.left < -1); }).slice(0, 4).map((e) => `${e.tagName}.${e.className}`) : [];
      const logo = document.querySelector('header.top .brand img')?.getBoundingClientRect().width;
      return { logo, dir: getComputedStyle(document.documentElement).direction, wide, past };
    });
    if (look.lang === 'ar' && facts.dir !== 'rtl') problems.push('  the page is not right to left');
    if (facts.logo !== undefined && facts.logo < 24) problems.push(`  the logo of the header is ${Math.round(facts.logo)} px wide`);
    if (look.reflow && facts.wide > 0) problems.push(`  the page scrolls sideways by ${facts.wide} px at 320 px (${facts.past.join(', ')})`);
    const { violations } = await new AxeBuilder({ page }).options({ runOnly: { type: 'tag', values: TAGS }, rules: { 'target-size': { enabled: true } } }).analyze();
    for (const v of violations) for (const n of v.nodes) {
      const sel = n.target.join(' ');
      const known = KNOWN.find((k) => k.rule === v.id && k.match.test(sel));
      if (known) seen.add(known);
      else problems.push(`  [${v.impact}] ${v.id} ${sel}\n      ${v.help}\n      ${n.failureSummary.split('\n').slice(1).join(' ').trim()}`);
    }
  } catch (error) {
    problems.push(`  ${String(error?.message).split('\n')[0]}`);
  }
  await context.close();
  console.log(`${problems.length ? '✗' : '✓'} ${name}${problems.length ? `\n${problems.join('\n')}` : ''}`);
  failures += problems.length;
}

const browser = await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {});
try {
  const queue = [...jobs];
  await Promise.all(Array.from({ length: PARALLEL }, async () => { for (let job = queue.shift(); job; job = queue.shift()) await check(browser, job); }));
} finally {
  await browser.close();
  await site.close();
}
const gone = KNOWN.filter((k) => !seen.has(k));
if (gone.length && !process.argv[2]) console.log(`\nFixed? Remove from KNOWN: ${gone.map((k) => `${k.rule} ${k.match}`).join('; ')}`);
console.log(failures ? `\n${failures} accessibility problem(s) on ${jobs.length} pages.` : `\nNo accessibility problem on ${jobs.length} pages.`);
process.exit(failures ? 1 : 0);
