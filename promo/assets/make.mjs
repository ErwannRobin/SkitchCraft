// Makes the promo's own pictures: the sample dashboard in dark colours (dashboard-dark.png), from the same page as
// the site's light one (scripts/screenshots/samples/dashboard.html), so the marks land on the same spots.
// Run it after that page changes: `node promo/assets/make.mjs`. Needs Chrome.
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { launch } from '../../scripts/screenshots/cdp.mjs';

const at = (p) => fileURLToPath(new URL(p, import.meta.url));
const DARK = `<style>
  body { background: #0f1117; color: #e6e8ef; }
  nav { background: #08090d; } nav a b { background: #2a3042; } nav a.on { background: #1b2030; }
  .btn { background: #1a1e29; border-color: #2b303e; color: #e6e8ef; }
  .card { background: #161a23; border-color: #242936; }
  .sub, .kpi .l, .mail { color: #8b93a7; }
  td { border-top-color: #232734; }
  .pill { background: #3b2c0c; color: #f5c76b; }
  .chart svg > g:first-of-type { stroke: #252a38; }
  .chart svg circle { fill: #161a23; }
  .chart svg path[stroke-dasharray] { stroke: #4a5268; }
</style>`;

const html = readFileSync(at('../../scripts/screenshots/samples/dashboard.html'), 'utf8').replace('</head>', `${DARK}</head>`);
const page = await launch({ width: 1200, height: 760, scale: 1.5, port: 9351 });
try {
  await page.goto(`data:text/html;base64,${Buffer.from(html).toString('base64')}`, 800);
  await page.shot(at('./dashboard-dark.png'));
} finally {
  await page.close();
}
writeFileSync(1, `wrote ${at('./dashboard-dark.png')}\n`);
