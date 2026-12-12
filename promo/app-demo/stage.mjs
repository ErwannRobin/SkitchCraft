// The stage: the real app's UI (app/, built with Vite) on its browser mock backend, fed with the showcase samples of
// the README screenshots (scripts/screenshots), served on 127.0.0.1 and opened in headless Chrome at the video's size,
// language, theme and platform.
import { execFileSync } from 'node:child_process';
import { copyFileSync, cpSync, existsSync, mkdirSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { launch, serve, sleep } from '../../scripts/screenshots/cdp.mjs';
import { manifestFor } from '../../scripts/screenshots/manifest.mjs';
import { VIEWPORTS, pixels } from './plan.js';

const at = (p) => fileURLToPath(new URL(p, import.meta.url));
export const APP = at('../../app');
const DIST = join(APP, 'dist'), SAMPLES = at('../../scripts/screenshots/out/samples');
export const FOLDER = manifestFor().folder;

/** The newest change time under `dir` (ms), to know when the built UI is older than its sources. */
function newest(dir) {
  let t = 0;
  for (const name of readdirSync(dir)) {
    const p = join(dir, name), s = statSync(p);
    t = Math.max(t, s.isDirectory() ? newest(p) : s.mtimeMs);
  }
  return t;
}

/**
 * The page's files in `dir`: the built UI (built first when missing or older than app/src), the sample pictures and
 * PDF (rendered first when missing), and one showcase manifest per language, with the plain dashboard as a recent file.
 */
export function buildSite(dir, { log = () => {} } = {}) {
  const built = existsSync(join(DIST, 'index.html')) ? statSync(join(DIST, 'index.html')).mtimeMs : 0;
  if (!built || newest(join(APP, 'src')) > built) {
    if (!existsSync(join(APP, 'node_modules'))) throw new Error('The app is not installed: run (cd app && npm ci)');
    log('building the app (vite build)…');
    execFileSync(process.platform === 'win32' ? 'npx.cmd' : 'npx', ['vite', 'build', '--base', './', '--logLevel', 'error'], { cwd: APP, stdio: 'inherit' });
  }
  if (!existsSync(join(SAMPLES, 'Dashboard.png'))) {
    log('rendering the sample pictures…');
    execFileSync(process.execPath, [at('../../scripts/screenshots/render-samples.mjs')], { stdio: 'inherit' });
  }
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(join(dir, 'showcase', 'samples'), { recursive: true });
  cpSync(DIST, dir, { recursive: true });
  for (const name of readdirSync(SAMPLES)) copyFileSync(join(SAMPLES, name), join(dir, 'showcase', 'samples', name));
  return dir;
}

/** The manifest of a language: the sample folder and documents, the plain dashboard first among the recent files. */
const manifest = (lang) => ({ ...manifestFor(lang), recent: [`${FOLDER}/Dashboard.png`, `${FOLDER}/Alpine dawn.skitchcraft`] });

const UA = {
  mac: ['Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36', 'MacIntel'],
  windows: ['Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36', 'Win32'],
};

/** Serves a site made by buildSite(); the manifests are made on request, per language. */
export async function serveSite(dir) {
  for (const lang of Object.keys((await import('../../scripts/screenshots/manifest.mjs')).DASHBOARD_TEXT)) writeFileSync(join(dir, 'showcase', `video-${lang}.json`), JSON.stringify(manifest(lang)));
  return serve({ '': dir });
}

let nextPort = 9800 + Math.floor(Math.random() * 150);

/**
 * The app in a fresh headless Chrome: `o` the video's options (format, res, lang, theme, platform), `base` the
 * site's URL, `open` a file of the sample folder to open (else the welcome screen). The page is ready and its clock
 * paused by the director afterwards.
 */
export async function openApp(o, base, { open = null, gpu = true, scale } = {}) {
  const v = VIEWPORTS[o.format];
  const page = await launch({ width: v.w, height: v.h, scale: scale ?? pixels(o.format, o.res).scale, port: nextPort++, gpu });
  try {
    const [ua, platform] = UA[o.platform] ?? UA.mac;
    await page.send('Emulation.setUserAgentOverride', { userAgent: ua, platform, acceptLanguage: o.lang });
    await page.send('Emulation.setLocaleOverride', { locale: o.lang === 'en' ? 'en-US' : o.lang }).catch(() => {});
    await page.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: o.theme }, { name: 'prefers-reduced-motion', value: 'no-preference' }] });
    // a fresh profile, set once (a reload in the video keeps what the video changed since)
    const seed = { 'sc.lang': o.lang, 'sc.theme': o.theme, 'skitch.stickersOpen': 'false', 'skitch.recentFiles': JSON.stringify(manifest(o.lang).recent), 'skitch.emptyShowShortcuts': 'false',
      // No survey offer in the video: the mock keeps prefs as `sc.mock.pref.<key>`.
      'sc.mock.pref.surveys': JSON.stringify({ firstUse: Date.now(), never: true }) };
    await page.send('Page.addScriptToEvaluateOnNewDocument', { source: `try { if (!sessionStorage.getItem('demo.seeded')) { localStorage.clear(); for (const [k, v] of Object.entries(${JSON.stringify(seed)})) localStorage.setItem(k, v); sessionStorage.setItem('demo.seeded', '1'); } } catch {}` });
    // a reload after edits asks "leave this page?" (unsaved changes): always yes, the next scene starts afresh
    page.on('Page.javascriptDialogOpening', () => page.send('Page.handleJavaScriptDialog', { accept: true }).catch(() => {}));
    await goto(page, base, o.lang, open);
    return page;
  } catch (e) {
    await page.close();
    throw e;
  }
}

/** Loads the app on a file (or the welcome screen) and waits until it shows. */
export async function goto(page, base, lang, open = null) {
  const q = new URLSearchParams({ showcase: `showcase/video-${lang}.json` });
  if (open) q.set('open', `${FOLDER}/${open}`);
  await page.send('Page.navigate', { url: `${base}/index.html?${q}` });
  for (let i = 0; ; i++) {
    await sleep(100);
    const ready = await page.eval(`!!document.querySelector(${JSON.stringify(open ? 'svg.annot-layer' : '.tool')}) && document.readyState === 'complete'`).catch(() => false);
    if (ready) break;
    if (i > 200) throw new Error(`The app did not show ${open ?? 'its welcome screen'} in 20 s`);
  }
  // every font now, all their character ranges (an emoji drawn later would otherwise wait for its font while the
  // clock is stopped, and Chrome would never draw the frame), then the picture and the first paints
  await page.eval('Promise.all([...document.fonts].map((f) => f.load().catch(() => {}))).then(() => document.fonts.ready).then(() => new Promise((r) => setTimeout(r, 600)))');
}
