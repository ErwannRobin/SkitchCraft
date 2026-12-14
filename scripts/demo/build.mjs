// Builds the browser demo published on GitHub Pages (.github/workflows/pages.yml): the app's UI on its browser mock
// backend, fed with the showcase samples of the README screenshots (scripts/screenshots): visitors start on the welcome
// screen, with the annotated dashboard among the recent files, and can try every tool. Nothing leaves the browser: the
// visitor's files are read, edited and saved in the page (app/src/lib/web).
//
// usage:
//   (cd app && npx vite build --base ./)            # relative addresses: the demo works under any path
//   node scripts/screenshots/render-samples.mjs     # the sample pictures and PDF
//   node scripts/demo/build.mjs [outDir]            # -> scripts/demo/out (git-ignored)
import { copyFileSync, cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { DASHBOARD_TEXT, manifestFor } from '../screenshots/manifest.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const repo = join(here, '..', '..');
const dist = join(repo, 'app', 'dist');
const samples = join(repo, 'scripts', 'screenshots', 'out', 'samples');
const out = resolve(process.argv[2] ?? join(here, 'out'));

if (!existsSync(join(dist, 'index.html'))) throw new Error('app/dist is missing: run (cd app && npx vite build --base ./)');
if (!existsSync(samples)) throw new Error('the samples are missing: run node scripts/screenshots/render-samples.mjs');
const html = readFileSync(join(dist, 'index.html'), 'utf8');
if (/(src|href)="\/assets\//.test(html)) throw new Error('app/dist was built with absolute addresses: build it with --base ./');

rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });
cpSync(dist, out, { recursive: true });

// The showcase: one manifest per interface language (the dashboard's callout is translated), and its pictures.
const show = join(out, 'showcase');
mkdirSync(join(show, 'samples'), { recursive: true });
for (const name of readdirSync(samples)) copyFileSync(join(samples, name), join(show, 'samples', name));
const langs = Object.keys(DASHBOARD_TEXT);
// The welcome screen lists the annotated dashboard as a recent file (opened with one click, not at start).
const start = `${manifestFor().folder}/Dashboard.skitchcraft`;
for (const lang of langs) writeFileSync(join(show, `${lang}.json`), JSON.stringify({ ...manifestFor(lang), recent: [start] }));

// Without parameters, the page reloads itself on the showcase, in the language the app will pick (its saved choice,
// else the browser's), on the welcome screen. A link with its own parameters is left as it is.
const redirect = `<script>
      (() => {
        const q = new URLSearchParams(location.search);
        if (q.has('showcase')) return;
        const langs = ${JSON.stringify(langs)};
        let saved = null;
        try { saved = localStorage.getItem('sc.lang'); } catch {}
        const wanted = [saved, ...(navigator.languages || [navigator.language])].filter(Boolean).map((l) => l.slice(0, 2).toLowerCase());
        const lang = wanted.find((l) => langs.includes(l)) || 'en';
        q.set('showcase', 'showcase/' + lang + '.json');
        location.replace('?' + q + location.hash);
      })();
    </script>`;
// The link preview (Open Graph, X): crawlers need absolute addresses, so they name the demo's own address.
// The picture is og.jpg, made from site/og/demo.html (cd site && npm run og-image demo).
const ORIGIN = 'https://skitchcraft.app';
const TITLE = 'SkitchCraft: try it in your browser';
const DESCRIPTION = 'Try SkitchCraft, the free and open-source screenshot and PDF annotation app, in your browser. Nothing is uploaded.';
const SHORT = 'Annotate screenshots, pictures and PDFs in your browser. No install, nothing is uploaded. Free and open source.';
const ALT = 'SkitchCraft in the browser: the app annotating a screenshot, beside its key features';
const head = `<title>${TITLE}</title>
    <meta name="description" content="${DESCRIPTION}">
    <link rel="canonical" href="${ORIGIN}/">
    <meta property="og:type" content="website">
    <meta property="og:site_name" content="SkitchCraft">
    <meta property="og:url" content="${ORIGIN}/">
    <meta property="og:title" content="${TITLE}">
    <meta property="og:description" content="${SHORT}">
    <meta property="og:image" content="${ORIGIN}/og.jpg">
    <meta property="og:image:type" content="image/jpeg">
    <meta property="og:image:width" content="2400">
    <meta property="og:image:height" content="1260">
    <meta property="og:image:alt" content="${ALT}">
    <meta name="twitter:card" content="summary_large_image">
    <meta name="twitter:site" content="@skitchcraft">
    <meta name="twitter:title" content="${TITLE}">
    <meta name="twitter:description" content="${SHORT}">
    <meta name="twitter:image" content="${ORIGIN}/og.jpg">
    <meta name="twitter:image:alt" content="${ALT}">
    <meta name="theme-color" content="#1c1c1e">
    <link rel="icon" type="image/png" href="favicon.png" />
    <link rel="apple-touch-icon" href="apple-touch-icon.png" />
    <link rel="manifest" href="manifest.webmanifest" />
    <link rel="alternate" type="text/markdown" href="${ORIGIN}/index.md" title="${TITLE} (Markdown)">
    ${redirect}`;
const page = html.replace(/<title>[^<]*<\/title>\s*<link rel="icon" href="data:," \/>/, head);
if (page === html) throw new Error('app/index.html changed: update scripts/demo/build.mjs');
writeFileSync(join(out, 'index.html'), page);
copyFileSync(join(repo, 'app', 'src', 'assets', 'app-icon.png'), join(out, 'favicon.png'));
copyFileSync(join(here, 'og.jpg'), join(out, 'og.jpg'));
// Installable (Chrome, Edge: "Install app"): in its own window the page gets the keys a browser tab keeps for itself,
// such as ⌘W / Ctrl+W, which then closes the open picture instead of the tab.
// The installed app's icons: app/src/assets/app-icon-square-1024.png resized (`sips -z <size> <size>`). Full bleed, so
// the system rounds or masks them itself ('maskable').
const ICONS = ['apple-touch-icon.png', 'icon-192.png', 'icon-512.png'];
for (const name of ICONS) copyFileSync(join(here, 'icons', name), join(out, name));
writeFileSync(join(out, 'manifest.webmanifest'), JSON.stringify({
  name: 'SkitchCraft', short_name: 'SkitchCraft', description: 'Annotate screenshots, pictures and PDFs. Nothing is uploaded.',
  start_url: './', scope: './', display: 'standalone', background_color: '#1c1c1e', theme_color: '#1c1c1e',
  icons: [192, 512].flatMap((size) => ['any', 'maskable'].map((purpose) => (
    { src: `icon-${size}.png`, sizes: `${size}x${size}`, type: 'image/png', purpose }))),
}, null, 2));
// For crawlers and AI agents (Cloudflare's Agent Readiness scan, isitagentready.com). GitHub Pages serves static files
// only, with its own headers: no Link header and no Markdown answer to `Accept: text/markdown`, so the page names its
// Markdown version in a <link rel="alternate"> instead. Keep the robots rules the same as site/public/robots.txt.
const AI_BOTS = ['GPTBot', 'OAI-SearchBot', 'ChatGPT-User', 'ClaudeBot', 'Claude-SearchBot', 'Claude-User', 'PerplexityBot',
  'Perplexity-User', 'Google-Extended', 'Applebot-Extended', 'Meta-ExternalAgent', 'MistralAI-User', 'CCBot'];
const SIGNAL = 'Content-Signal: search=yes, ai-input=yes, ai-train=yes\nAllow: /';
writeFileSync(join(out, 'robots.txt'), `# Content signals (https://contentsignals.org): what the content of this site may be used for.
#   search:   building a search index and showing links and short excerpts in results
#   ai-input: using the content as input to an AI answer (grounding, retrieval)
#   ai-train: training or fine-tuning AI models
# A guide for agents is at /llms.txt; the page in Markdown is at /index.md.

User-agent: *
${SIGNAL}

# AI crawlers and assistants: welcome, with the same rules. A crawler named here reads only this group, so it repeats
# the rules above.
${AI_BOTS.map((bot) => `User-agent: ${bot}`).join('\n')}
${SIGNAL}

Sitemap: ${ORIGIN}/sitemap.xml
`);
writeFileSync(join(out, 'sitemap.xml'), `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
  <url><loc>${ORIGIN}/</loc></url>
</urlset>
`);
const ABOUT = `SkitchCraft is a free and open-source screenshot app for macOS, Windows and Linux: capture, annotate, record and
share, with no account and no upload. This site is its browser version: the app's own interface, running entirely in the
page. It opens on sample pictures and documents, and works on the visitor's own files without uploading them.`;
const CAN = `- Open or drop pictures, PDFs, videos and \`.skitchcraft\` documents
- Annotate them: arrows, shapes, text, highlights, stickers, and the redact tools (pixelate or blend)
- Edit, copy, save and export them (PNG, JPEG, WebP, BMP, TIFF, OpenRaster)
- Capture or record the screen (through the browser's screen sharing), and share
- Only the desktop app saves annotated PDFs and animations, edits videos, and recognises text in pictures`;
writeFileSync(join(out, 'index.md'), `# ${TITLE}

${ABOUT}

## What the browser version does

${CAN}

The interface is in 20 languages; it follows the browser's language. Nothing the visitor opens leaves the browser.

## Links

- [Open the browser version](${ORIGIN}/)
- [SkitchCraft's site](https://skitchcraft.com/): what the app does, and the downloads ([Markdown](https://skitchcraft.com/index.md))
- [Source code](https://github.com/ErwannRobin/SkitchCraft) (open source)
- [Send feedback](https://skitchcraft.com/feedback)
`);
writeFileSync(join(out, 'llms.txt'), `# SkitchCraft in the browser

> ${ABOUT.replace(/\n/g, '\n> ')}

The page is an interactive app, drawn by JavaScript: an agent reading the HTML sees almost no text. Read the Markdown
version instead.

## Pages

- [This site in Markdown](${ORIGIN}/index.md): what the browser version does and does not do
- [The browser version](${ORIGIN}/): the app itself (needs a browser with JavaScript)

## SkitchCraft

- [SkitchCraft's guide for agents](https://skitchcraft.com/llms.txt): the desktop app, its downloads and its API
- [Source code](https://github.com/ErwannRobin/SkitchCraft)
`);
// GitHub Pages runs Jekyll on the files unless told not to; nothing here needs it.
writeFileSync(join(out, '.nojekyll'), '');
console.log('demo written to', out);
