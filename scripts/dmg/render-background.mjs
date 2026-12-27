// Draws the background of the macOS installer window (.dmg): the app's own arrow, from the app icon to the
// Applications folder, and the two steps of the install. Writes app/src-tauri/dmg/background.tiff, a TIFF with a 1×
// (72 dpi) and a 2× (144 dpi) picture, so Finder shows it sharp on Retina screens.
//
//   node scripts/dmg/render-background.mjs
//
// Needs Node.js 22.18+ (it runs the app's TypeScript geometry), Chromium (CHROME=/path/to/chrome if it is not found)
// and ImageMagick (`magick` or `convert`). Keep the sizes and positions in step with bundle.macOS.dmg in
// app/src-tauri/tauri.conf.json.
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { registerHooks } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');

// The app imports its modules without the .ts extension (Vite resolves them): do the same here.
registerHooks({
  resolve(specifier, context, next) {
    if (specifier.startsWith('.') && !/\.[cm]?[jt]sx?$/.test(specifier) && context.parentURL?.endsWith('.ts')) {
      const ts = new URL(`${specifier}.ts`, context.parentURL);
      if (existsSync(fileURLToPath(ts))) return next(ts.href, context);
    }
    return next(specifier, context);
  },
});
const { arrowOutline, DEFAULT_COLOR, haloArrow, shadowStroked, FONT_STACK } =
  await import(pathToFileURL(join(root, 'app/src/annotate/geometry.ts')).href);

// Window and icon layout, in points (keep in step with tauri.conf.json).
// WINDOW is the area under the title bar that holds the layout. Finder sets the window's bounds, title bar included, to
// bundle.macOS.dmg.windowSize: make that TITLE_BAR taller than WINDOW, or the bottom of the picture is cut off.
export const WINDOW = { width: 660, height: 400 };
export const TITLE_BAR = 28;
// The picture is larger than WINDOW, so a slightly larger window (a taller title bar, the user's tab bar, a few points
// more width) shows more of the gradient instead of a white edge.
export const IMAGE = { width: WINDOW.width + 40, height: WINDOW.height + 60 };
export const APP = { x: 170, y: 190 };
export const APPLICATIONS = { x: 490, y: 190 };

const ICON_HALF = 64; // Finder icons are 128 pt (bundle_dmg's default icon size)
const w = 14; // arrow width, as the arrow tool's width
const start = { x: APP.x + ICON_HALF + 22, y: APP.y - 6 };
const end = { x: APPLICATIONS.x - ICON_HALF - 18, y: APP.y - 6 };
const via = { x: (start.x + end.x) / 2, y: APP.y - 34 };

const poly = arrowOutline(start, end, via, null, w);
if (!poly) throw new Error('no arrow outline');
const points = poly.map((p) => `${p.x.toFixed(2)},${p.y.toFixed(2)}`).join(' ');
const c = DEFAULT_COLOR, halo = haloArrow(w), shadow = shadowStroked(w);
const font = `Inter, ${FONT_STACK}`;

// A mid-tone background: Finder draws the icon labels black in light mode and white in dark mode, and both stay
// readable on it.
const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${IMAGE.width}" height="${IMAGE.height}" viewBox="0 0 ${IMAGE.width} ${IMAGE.height}">
  <defs>
    <linearGradient id="bg" gradientUnits="userSpaceOnUse" x1="0" y1="0" x2="0" y2="${WINDOW.height}">
      <stop offset="0" stop-color="#9ba3b4"/>
      <stop offset="1" stop-color="#7f889b"/>
    </linearGradient>
    <filter id="sh" x="-20%" y="-50%" width="140%" height="200%">
      <feDropShadow dx="0" dy="${shadow}" stdDeviation="${shadow / 2}" flood-color="#000" flood-opacity="0.35"/>
    </filter>
    <filter id="tsh" x="-5%" y="-50%" width="110%" height="200%">
      <feDropShadow dx="0" dy="1" stdDeviation="1" flood-color="#000" flood-opacity="0.25"/>
    </filter>
  </defs>
  <rect width="100%" height="100%" fill="url(#bg)"/>
  <g filter="url(#sh)">
    <polygon points="${points}" fill="none" stroke="#fff" stroke-width="${2 * halo}" stroke-linejoin="round"/>
    <polygon points="${points}" fill="rgb(${c.r},${c.g},${c.b})"/>
  </g>
  <g font-family='${font}' fill="#fff" text-anchor="middle" filter="url(#tsh)">
    <text x="${WINDOW.width / 2}" y="62" font-size="22" font-weight="700">Drag SkitchCraft to Applications</text>
    <text x="${WINDOW.width / 2}" y="${WINDOW.height - 58}" font-size="15" font-weight="500">Then eject this disk and move the installer to the Trash.</text>
  </g>
</svg>`;

function chrome() {
  if (process.env.CHROME) return process.env.CHROME;
  const mac = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
  if (existsSync(mac)) return mac;
  for (const bin of ['chromium', 'chromium-browser', 'google-chrome']) if (spawnSync('which', [bin]).status === 0) return bin;
  throw new Error('Chromium not found: set CHROME=/path/to/chrome');
}

const work = mkdtempSync(join(tmpdir(), 'dmg-bg-'));
try {
  const html = join(work, 'bg.html');
  writeFileSync(html, `<!doctype html><html><body style="margin:0">${svg}</body></html>`);
  const shots = [];
  for (const scale of [1, 2]) {
    const out = join(work, `bg@${scale}x.png`);
    execFileSync(chrome(), ['--headless', '--no-sandbox', '--disable-gpu', '--hide-scrollbars',
      `--force-device-scale-factor=${scale}`, `--window-size=${IMAGE.width},${IMAGE.height}`,
      `--screenshot=${out}`, pathToFileURL(html).href], { stdio: 'ignore' });
    shots.push(out);
    if (process.env.KEEP_PNG) writeFileSync(join(process.env.KEEP_PNG, `background@${scale}x.png`), readFileSync(out));
  }
  const magick = spawnSync('which', ['magick']).status === 0 ? 'magick' : 'convert';
  const target = join(root, 'app/src-tauri/dmg/background.tiff');
  execFileSync(magick, ['-units', 'PixelsPerInch', '(', shots[0], '-set', 'density', '72', ')', '(', shots[1], '-set', 'density', '144', ')',
    '-alpha', 'off', '-compress', 'lzw', target]);
  console.log(`wrote ${target}`);
} finally {
  rmSync(work, { recursive: true, force: true });
}
