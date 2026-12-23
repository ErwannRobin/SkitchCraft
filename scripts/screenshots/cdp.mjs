// Minimal Chrome DevTools Protocol driver (no dependencies): headless Chrome, one page, a few helpers.
import { spawn } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const CANDIDATES = [
  process.env.CHROME,
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/Applications/Chromium.app/Contents/MacOS/Chromium',
  '/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser',
].filter(Boolean);

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/**
 * `gpu`: draw with the GPU instead of SwiftShader (faster; the screenshots keep the software renderer).
 * `port` 0: Chrome takes a free port itself, so several can run at once without ever meeting on the same one.
 */
export async function launch({ width = 1280, height = 800, scale = 2, port = 9340, gpu = false } = {}) {
  const bin = CANDIDATES.find((c) => existsSync(c));
  if (!bin) throw new Error('Chrome not found: set CHROME=/path/to/chrome');
  const profile = mkdtempSync(join(tmpdir(), 'sc-shots-'));
  const chrome = spawn(bin, ['--headless=new', `--remote-debugging-port=${port}`, ...(gpu ? [] : ['--use-angle=swiftshader', '--enable-unsafe-swiftshader']),
    '--hide-scrollbars', '--lang=en-US', '--font-render-hinting=none', `--window-size=${width},${height}`, `--user-data-dir=${profile}`, 'about:blank'], { stdio: 'ignore' });
  let target;
  for (let i = 0; i < 200 && !target && chrome.exitCode === null; i++) {
    try {
      const at = port || +readFileSync(join(profile, 'DevToolsActivePort'), 'utf8').split('\n')[0];
      target = (await (await fetch(`http://127.0.0.1:${at}/json`)).json()).find((t) => t.type === 'page');
    } catch { /* not listening yet */ }
    if (!target) await sleep(100);
  }
  if (!target) {
    chrome.kill('SIGKILL');
    rmSync(profile, { recursive: true, force: true });
    throw new Error(`Chrome did not start (${bin})`);
  }
  const ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((r) => ws.addEventListener('open', r));
  let id = 0; const pending = new Map(), listeners = new Map();
  ws.addEventListener('message', (m) => {
    const d = JSON.parse(m.data);
    if (d.method) for (const cb of listeners.get(d.method) ?? []) cb(d.params);
    if (d.id && pending.has(d.id)) { const { res, rej } = pending.get(d.id); pending.delete(d.id); d.error ? rej(new Error(d.error.message)) : res(d.result); }
    if (d.method === 'Runtime.exceptionThrown' && process.env.VERBOSE) console.log('page exception:', d.params.exceptionDetails.exception?.description);
  });
  const send = (method, params = {}) => new Promise((res, rej) => { const i = ++id; pending.set(i, { res, rej }); ws.send(JSON.stringify({ id: i, method, params })); });
  await send('Runtime.enable'); await send('Page.enable');
  const page = {
    send,
    /** Calls `cb(params)` on each `method` event of the page; returns a function that stops it. */
    on(method, cb) { if (!listeners.has(method)) listeners.set(method, new Set()); listeners.get(method).add(cb); return () => listeners.get(method).delete(cb); },
    async size(w, h, s = scale) { await send('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: s, mobile: false }); },
    async locale(l) { await send('Emulation.setLocaleOverride', { locale: l }).catch(() => {}); },
    async goto(url, wait = 1500) { await send('Page.navigate', { url }); await sleep(wait); },
    async eval(expression) {
      const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
      if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text);
      return r.result?.value;
    },
    async key(key, { code = key.length === 1 ? `Key${key.toUpperCase()}` : key, meta = false, shift = false, alt = false, text } = {}) {
      const modifiers = (alt ? 1 : 0) | (meta ? 4 : 0) | (shift ? 8 : 0);
      const base = { key, code, modifiers, windowsVirtualKeyCode: key.length === 1 ? key.toUpperCase().charCodeAt(0) : ({ Escape: 27, Enter: 13 }[key] ?? 0) };
      await send('Input.dispatchKeyEvent', { type: text ? 'keyDown' : 'rawKeyDown', ...base, ...(text ? { text } : {}) });
      await send('Input.dispatchKeyEvent', { type: 'keyUp', ...base });
    },
    async type(text) { for (const ch of text) await send('Input.dispatchKeyEvent', { type: 'char', text: ch }); },
    async click(x, y) {
      for (const type of ['mouseMoved', 'mousePressed', 'mouseReleased']) await send('Input.dispatchMouseEvent', { type, x, y, button: 'left', clickCount: 1 });
    },
    async shot(file, clip) {
      const r = await send('Page.captureScreenshot', { format: 'png', ...(clip ? { clip: { ...clip, scale: 1 } } : {}) });
      const { writeFileSync } = await import('node:fs');
      writeFileSync(file, Buffer.from(r.data, 'base64'));
    },
    async pdf(file, opts = {}) {
      const r = await send('Page.printToPDF', { printBackground: true, preferCSSPageSize: true, ...opts });
      const { writeFileSync } = await import('node:fs');
      writeFileSync(file, Buffer.from(r.data, 'base64'));
    },
    async close() { ws.close(); chrome.kill('SIGKILL'); await sleep(200); rmSync(profile, { recursive: true, force: true }); },
  };
  await page.size(width, height);
  return page;
}

/** A static file server for `root` on a free port; returns its base URL and a stop function. */
export async function serve(root) {
  const { createServer } = await import('node:http');
  const { readFile } = await import('node:fs/promises');
  const { extname, normalize, join: j } = await import('node:path');
  const types = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json',
    '.png': 'image/png', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml', '.pdf': 'application/pdf', '.wasm': 'application/wasm', '.woff2': 'font/woff2' };
  const server = createServer(async (req, res) => {
    const url = new URL(req.url, 'http://x');
    let p = normalize(decodeURIComponent(url.pathname)).replace(/^([/\\])+/, '');
    for (const [prefix, dir] of Object.entries(root)) {
      if (p.startsWith(prefix)) {
        let file = j(dir, p.slice(prefix.length));
        if (file.endsWith('/') || !extname(file)) file = j(dir, 'index.html');
        try { const body = await readFile(file); res.writeHead(200, { 'content-type': types[extname(file)] ?? 'application/octet-stream' }); res.end(body); return; } catch { /* next */ }
      }
    }
    res.writeHead(404); res.end();
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  return { base: `http://127.0.0.1:${server.address().port}`, stop: () => server.close() };
}
