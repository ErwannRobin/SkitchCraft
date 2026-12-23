// The website and SkitchCraft Cloud on this computer, for the checks of e2e/site-a11y.mjs: the real Worker
// (site/src/worker.js) on the test doubles of its own tests (D1 on node:sqlite, storage in memory), the real files of
// site/public, and made-up people and pictures. Nothing leaves the computer: no mail, no payment.
import http from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { existsSync, readFileSync } from 'node:fs';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';
import worker from '../../site/src/worker.js';
import { setPlan } from '../../site/src/share-plans.js';
import { unsubscribeToken } from '../../site/src/messages.js';
import { DEVICE_KEY, OTHER_KEY, fakeEmail, makePng, makeShareEnv, publishRequest } from '../../site/src/share.fakes.js';

const PUBLIC = fileURLToPath(new URL('../../site/public/', import.meta.url));
const TYPES = { '.html': 'text/html; charset=utf-8', '.css': 'text/css', '.js': 'text/javascript', '.json': 'application/json', '.png': 'image/png', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.txt': 'text/plain', '.md': 'text/markdown', '.xml': 'application/xml' };

/** site/public as Cloudflare serves it: `/x` is x.html, `/x/` its index, else the nearest 404 page. */
async function asset(request) {
  const path = normalize(decodeURIComponent(new URL(request.url).pathname));
  const file = async (p) => ((await stat(join(PUBLIC, p)).catch(() => null))?.isFile() ? join(PUBLIC, p) : null);
  const found = (await file(path)) ?? (await file(`${path.replace(/\/$/, '')}.html`)) ?? (await file(join(path, 'index.html')));
  const lang = /^\/([a-z]{2})(?:\/|$)/.exec(path)?.[1];
  const name = found ?? ((lang && (await file(`${lang}/404.html`))) || null) ?? join(PUBLIC, '404.html'); // the nearest one
  return new Response(await readFile(name), { status: found ? 200 : 404, headers: { 'Content-Type': TYPES[extname(name)] ?? 'application/octet-stream' } });
}

/**
 * Starts the server. `origin`, and what the scenes need: addresses of pictures and pages, and sessions. A page asks as
 * a signed-in person with the header `X-Test-Session: <name>` (the real cookie needs https).
 */
export async function startSite() {
  globalThis.fetch = async () => new Response('[]'); // the changelog page would ask GitHub
  const env = makeShareEnv({
    RELEASES: { list: async () => ({ objects: [], truncated: false }), get: async () => null }, EMAIL: fakeEmail(), ASSETS: { fetch: asset }, NOW: () => Date.now(),
    STRIPE_SECRET_KEY: 'sk_test', STRIPE_WEBHOOK_SECRET: 'whsec', STRIPE_PRICE_MONTH: 'price_m', STRIPE_PRICE_YEAR: 'price_y',
    STRIPE_FETCH: async () => new Response('{}', { status: 503 }), SHARE_LIMITS: { deviceHour: 500, deviceDay: 500, ipHour: 500, signInsIpHour: 100, signInsDeviceHour: 100, signInsEmailHour: 100 },
  });
  const sessions = {};
  const jobs = new Set();
  const ctx = { waitUntil: (p) => { const job = Promise.resolve(p).catch(() => {}).finally(() => jobs.delete(job)); jobs.add(job); } };
  const run = (request) => worker.fetch(request, env, ctx);

  const server = http.createServer(async (req, res) => {
    try {
      const chunks = [];
      for await (const c of req) chunks.push(c);
      const headers = new Headers(Object.entries(req.headers).filter(([k]) => k !== 'x-test-session').map(([k, v]) => [k, String(v)]));
      const session = sessions[req.headers['x-test-session']];
      if (session) headers.set('Cookie', session);
      headers.set('CF-Connecting-IP', '192.0.2.1');
      const request = new Request(`${origin}${req.url}`, { method: req.method, headers, body: chunks.length ? Buffer.concat(chunks) : undefined, redirect: 'manual' });
      const { pathname } = new URL(request.url);
      if (pathname === '/test/down') { // a share page while the database does not answer
        const down = { ...env, SHARE_DB: { prepare: () => { throw new Error('down'); } } };
        const error = console.error;
        console.error = () => {};
        const answer = await worker.fetch(new Request(`${origin}/s/Ab3dEf7hJk`, { headers }), down, ctx).finally(() => { console.error = error; });
        return void send(res, answer);
      }
      // Cloudflare answers a file before the Worker, except where wrangler.jsonc sends the Worker first.
      const extension = extname(pathname);
      const direct = extension && !/^\/(s\/|@|library|account|api)/.test(pathname) && existsSync(join(PUBLIC, pathname));
      return void send(res, direct ? await asset(request) : await run(request));
    } catch (error) {
      res.writeHead(500).end(String(error?.stack));
    }
  });
  async function send(res, answer) {
    res.writeHead(answer.status, Object.fromEntries(answer.headers));
    res.end(Buffer.from(await answer.arrayBuffer()));
  }
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const origin = `http://127.0.0.1:${server.address().port}`;

  const api = async (path, { key = DEVICE_KEY, method = 'GET', body } = {}) =>
    run(new Request(`${origin}${path}`, { method, headers: { Authorization: `Bearer ${key}`, 'CF-Connecting-IP': '192.0.2.1' }, body: body ? JSON.stringify(body) : undefined }));
  const publish = async (title, bytes, key = DEVICE_KEY, sidecar) => {
    const asked = publishRequest(bytes, { key, meta: { title, app_version: '1.0.0', sidecar } });
    const answer = await run(new Request(`${origin}/api/share/exports`, asked));
    if (!answer.ok) throw new Error(`publish: ${answer.status} ${await answer.text()}`);
    return answer.json();
  };
  const ask = async (email, key) => {
    await api('/api/account/sign-in', { key, method: 'POST', body: { email, device: 'macOS', locale: 'en' } }).then((r) => r.json());
    return /\?t=([\w-]{43})/.exec(env.EMAIL.sent.at(-1).text)[1];
  };
  const signIn = async (name, email, key) => {
    const { request } = await api('/api/account/sign-in', { key, method: 'POST', body: { email, device: 'macOS', locale: 'en' } }).then((r) => r.json());
    const t = /\?t=([\w-]{43})/.exec(env.EMAIL.sent.at(-1).text)[1];
    const page = await run(new Request(`${origin}/account/confirm`, { method: 'POST', headers: { Origin: origin, 'Content-Type': 'application/x-www-form-urlencoded' }, body: `t=${t}` }));
    sessions[name] = page.headers.get('Set-Cookie').split(';')[0];
    await api(`/api/account/sign-in/${request}`, { key });
  };

  const photo = new Uint8Array(readFileSync(join(PUBLIC, 'img/dashboard.png')));
  const sidecar = { schema_version: 1, image: { width: 1600, height: 1000 }, annotations: [{ order: 1, kind: 'arrow', x: 20, y: 20, width: 90, height: 60 }, { order: 2, kind: 'text', x: 40, y: 90, width: 200, height: 40, text: 'Make this button larger' }] };
  const picture = await publish('Checkout, second version', photo, DEVICE_KEY, sidecar);
  const second = await publish('Invoice', makePng(420, 300));
  const deleted = await publish('Old draft', makePng(30, 30));
  const removed = await publish('Refused', makePng(31, 31));
  const expired = await publish('Last year', makePng(32, 32));
  await publish('', makePng(300, 200));
  for (let i = 0; i < 12; i++) await publish(`Screen ${i + 1}`, makePng(200 + i * 10, 160));
  await api(`/api/share/exports/${deleted.id}`, { method: 'DELETE' });
  const db = env.SHARE_DB.sqlite;
  db.prepare("UPDATE publications SET status = 'removed' WHERE public_id = ?").run(removed.id);
  db.prepare("UPDATE publications SET status = 'expired' WHERE public_id = ?").run(expired.id);
  db.prepare('UPDATE publications SET expires_at = ? WHERE public_id = ?').run(Date.now() + 9 * 86_400_000, second.id);
  const folder = await api('/api/share/folders', { method: 'POST', body: { name: 'Client work' } }).then((r) => r.json());
  await api(`/api/share/exports/${picture.id}`, { method: 'PATCH', body: { folder_id: folder.id ?? folder.folder?.id, tags: ['review', 'urgent'] } });
  await signIn('free', 'ada@example.com', DEVICE_KEY);
  await publish('A paid picture', makePng(220, 180), OTHER_KEY);
  await signIn('pro', 'bob@example.com', OTHER_KEY);
  const owner = (email) => db.prepare('SELECT owner_id FROM accounts WHERE email = ?').get(email).owner_id;
  await setPlan(env, ctx, origin, owner('bob@example.com'), 'pro', 'test');
  await signIn('empty', 'eve@example.com', 'E'.repeat(43));
  const mail = await unsubscribeToken(env, owner('ada@example.com'), 'expiry');
  return {
    origin, picture, second, deleted, removed, expired, mail, folder,
    confirm: await ask('new@example.com', 'N'.repeat(43)),
    /** The mailed link of the web library's own sign-in. */
    libraryLink: async () => {
      await run(new Request(`${origin}/library/sign-in`, { method: 'POST', headers: { Origin: origin, 'CF-Connecting-IP': '192.0.2.1', 'Content-Type': 'application/x-www-form-urlencoded' }, body: 'email=ada%40example.com' }));
      return /\?t=([\w-]{43})/.exec(env.EMAIL.sent.at(-1).text)[1];
    },
    close: () => new Promise((resolve) => { server.closeAllConnections(); server.close(resolve); }),
  };
}
