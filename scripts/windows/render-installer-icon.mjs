// Draws the icon of the Windows installer (SkitchCraft_…-setup.exe): the app's icon with a download badge, so it is not
// taken for the app itself. Writes app/src-tauri/nsis/installer.ico (bundle.windows.nsis in app/src-tauri/tauri.conf.json).
//
//   node scripts/windows/render-installer-icon.mjs
//
// Needs Chromium (CHROME=/path/to/chrome if it is not found) and ImageMagick (`magick` or `convert`).
// KEEP_PNG=<folder> also keeps the picture of each size.
import { execFileSync, spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const art = readFileSync(join(root, 'app/src/assets/app-icon-square-1024.png')).toString('base64');

// Windows picks the closest size for each place and screen scale (100 % to 250 %).
const SIZES = [16, 20, 24, 32, 40, 48, 64, 128, 256];

// Each size is drawn on its own, on a 256-unit canvas. In large sizes the badge leaves the whole logo visible; small
// sizes get a larger badge without the tray, so its arrow stays readable.
function svg(size) {
  const small = size < 40;
  const tile = small ? 232 : 224; // side of the tile, from the top left corner
  const r = small ? 78 : 51; // badge radius
  const c = 256 - r - (small ? 0 : 2); // badge centre
  const gap = small ? 14 : 8; // clear ring between the tile and the badge
  const arrow = small
    ? '<path d="M0 -44V34M-34 4L0 38L34 4" stroke-width="24"/>'
    : '<path d="M0 -28V10M-17 -5L0 12L17 -5M-22 27H22" stroke-width="10"/>';
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 256 256">
  <defs>
    <linearGradient id="badge" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#ffffff"/><stop offset="1" stop-color="#ffe3f1"/>
    </linearGradient>
    <mask id="tile">
      <rect width="${tile}" height="${tile}" rx="${tile * 0.23}" fill="#fff"/>
      <circle cx="${c}" cy="${c}" r="${r + gap}" fill="#000"/>
    </mask>
  </defs>
  <image href="data:image/png;base64,${art}" width="${tile}" height="${tile}" mask="url(#tile)"/>
  <circle cx="${c}" cy="${c}" r="${r}" fill="#c8005f"/>
  <circle cx="${c}" cy="${c}" r="${r - (small ? 10 : 5)}" fill="url(#badge)"/>
  <g transform="translate(${c} ${c})" fill="none" stroke="#c8005f" stroke-linecap="round" stroke-linejoin="round">${arrow}</g>
</svg>`;
}

function chrome() {
  if (process.env.CHROME) return process.env.CHROME;
  const mac = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
  if (existsSync(mac)) return mac;
  for (const bin of ['chromium', 'chromium-browser', 'google-chrome']) if (spawnSync('which', [bin]).status === 0) return bin;
  throw new Error('Chromium not found: set CHROME=/path/to/chrome');
}

const work = mkdtempSync(join(tmpdir(), 'installer-icon-'));
try {
  const magick = spawnSync('which', ['magick']).status === 0 ? 'magick' : 'convert';
  const pngs = SIZES.map((size) => {
    const html = join(work, `${size}.html`), shot = join(work, `shot-${size}.png`), png = join(work, `${size}.png`);
    writeFileSync(html, `<!doctype html><html><body style="margin:0">${svg(size)}</body></html>`);
    // The window is larger than the icon (Chromium has a minimum window size); the icon is cut out of its corner.
    execFileSync(chrome(), ['--headless', '--no-sandbox', '--disable-gpu', '--hide-scrollbars', '--force-device-scale-factor=1',
      '--default-background-color=00000000', '--window-size=600,600', `--screenshot=${shot}`, pathToFileURL(html).href], { stdio: 'ignore' });
    execFileSync(magick, [shot, '-crop', `${size}x${size}+0+0`, '+repage', '-strip', `PNG32:${png}`]);
    if (process.env.KEEP_PNG) copyFileSync(png, join(process.env.KEEP_PNG, `installer-${size}.png`));
    return png;
  });
  const target = join(root, 'app/src-tauri/nsis/installer.ico');
  mkdirSync(dirname(target), { recursive: true });
  execFileSync(magick, [...pngs, target]);
  console.log(`wrote ${target}`);
} finally {
  rmSync(work, { recursive: true, force: true });
}
