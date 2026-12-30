// Renders og/video.html (the animated link preview, 1200 x 630, which Messages plays in place of the picture), frame by
// frame in headless Chrome, in every language: public/img/og.mp4 (English) and public/img/og-<code>.mp4. H.264, no sound.
// Usage: npm run og-video [code…]   (only those; needs ffmpeg; set CHROME=/path/to/chrome if Chrome is not found)
import { mkdtemp, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ffmpeg } from '../../promo/media.mjs';
import { launch, serve, sleep } from '../../scripts/screenshots/cdp.mjs';
import { LANGUAGES } from '../public/locales/index.js';

const at = (p) => fileURLToPath(new URL(p, import.meta.url));
const only = process.argv.slice(2);
const codes = LANGUAGES.map((l) => l.code).filter((c) => !only.length || only.includes(c));

// The page is at /og/. It uses the site's files, from / as the site does, and the promo video's motion kit, which finds
// the site's scripts at /site/.
const { base, stop } = await serve({ 'og/': at('../og/'), 'site/': at('../public/'), 'promo/': at('../../promo/'), 'scripts/': at('../../scripts/'), '': at('../public/') });
const page = await launch({ width: 1200, height: 630, scale: 1, port: 0 });
const tmp = await mkdtemp(join(tmpdir(), 'og-video-'));
try {
  for (const code of codes) {
    await page.goto(`${base}/og/video.html?lang=${code}`, 300);
    let ready = false;
    for (let i = 0; i < 100 && !(ready = await page.eval('document.body?.dataset.ready === "1"')); i++) await sleep(100);
    if (!ready) throw new Error(`${code}: the video did not get ready (a text without translation?)`);
    const { fps, frames } = await page.eval('({ fps: video.fps, frames: video.frames })');
    for (let i = 0; i < frames; i++) {
      await page.eval(`video.frame(${i})`);
      const { data } = await page.send('Page.captureScreenshot', { format: 'png' });
      await writeFile(join(tmp, `${String(i).padStart(4, '0')}.png`), Buffer.from(data, 'base64'));
    }
    const out = at(`../public/img/${code === 'en' ? 'og' : `og-${code}`}.mp4`);
    await ffmpeg(['-framerate', String(fps), '-i', join(tmp, '%04d.png'), '-frames:v', String(frames),
      '-vf', 'scale=out_color_matrix=bt709:out_range=tv,format=yuv420p', '-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709',
      '-c:v', 'libx264', '-profile:v', 'high', '-preset', 'veryslow', '-tune', 'animation', '-crf', '23', '-movflags', '+faststart', '-an', out]);
    console.log(`wrote ${out} (${Math.round((await stat(out)).size / 1024)} KB)`);
  }
} finally {
  await page.close();
  stop();
  await rm(tmp, { recursive: true, force: true });
}
