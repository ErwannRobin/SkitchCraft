// Test harness for the Cloud library explorer (e2e/a11y.mjs and screenshots): the explorer over an empty page, with a
// fake service, without the desktop backend. Served by the Vite dev server only; not part of the app's build.
//   /e2e/library.html?state=free|pro|loading|empty|error|many|offline|more|renamefail|partial&view=list|details|preview
//     &scope=all|expiring|folder&folder=<id>&theme=light|dark&lang=en|ar|de|ja…&page=<pictures per page>&arrange=none|folder|tag|month|kind
//     (?closed: only the button that opens it)
// offline: the copy kept on this device, and a service that cannot be reached; more: 300 pictures, the second page never
// comes; renamefail: the service refuses every new title; partial: it does not move or tag the picture p3.
import { useState } from 'react';
import { createRoot } from 'react-dom/client';
import '../src/styles.css';
import { applyLang, loadLang, setLangPref } from '../src/i18n';
import { accountFromWire, type CloudFolder, type CloudTag, type ListPage, type ListPageQuery, type Publication } from '../src/lib/cloud';
import { CloudLibrary } from '../src/cloud/library/CloudLibrary';
import { fakeFiling, fakeFolders, fakePage, fakePictures, fakeTags } from '../src/cloud/library/fake';
import { clearCopy, writeCopy } from '../src/cloud/library/paging';

const q = new URLSearchParams(location.search);
const state = q.get('state') ?? 'free';
document.documentElement.dataset.theme = q.get('theme') === 'dark' ? 'dark' : 'light';
const pro = state === 'pro';
const now = Date.UTC(2026, 11, 19, 12);
const view = q.get('view');
// The view is remembered on this device: the harness sets it for "All pictures" before the explorer reads it.
localStorage.removeItem('sc-library-prefs');
const arrange = q.get('arrange') ?? 'none';
if (view || q.has('arrange')) localStorage.setItem('sc-library-prefs', JSON.stringify({ arrange, views: view ? { all: view, expiring: view, 'folder:f2': view, 'folder:f1': view } : {} }));

const initial: Publication[] = state === 'empty' ? [] : fakePictures(state === 'many' ? 1000 : state === 'more' ? 300 : 40, { free: !pro, now });
// The fake service's own data: every change goes through it, and the lists are read from it.
const db: { pictures: Publication[]; folders: CloudFolder[]; tags: CloudTag[] } = { pictures: initial, folders: state === 'empty' ? [] : fakeFolders(initial), tags: state === 'empty' ? [] : fakeTags() };
const filing = fakeFiling(db, { refuse: state === 'partial' ? ['p3'] : [], limits: { batchMax: 100, tagsPerPicture: 20, tagNameLength: 40, folderNameLength: 120 } });
const account = accountFromWire({
  signed_in: true, email: 'ana@example.com', plan: pro ? 'pro' : 'free', plan_label: pro ? 'Pro' : 'Free', plan_rank: pro ? 1 : 0,
  storage: { used: pro ? 1.2e9 : 120 * 1024 * 1024, limit: pro ? 50 * 1024 ** 3 : 250 * 1024 * 1024, count: initial.length },
  watermark: !pro, retention_days: pro ? null : 365, purchases: true, prices: { month: '€4.99', year: '€49' },
});

// The copy kept on this device: only the offline state starts with one.
clearCopy();
if (state === 'offline') writeCopy({ savedAt: now - 3 * 3600_000, owner: 'ana@example.com', items: db.pictures, total: db.pictures.length, folders: db.folders, tags: db.tags });

const scope = q.get('scope');
const never = () => new Promise<never>(() => {});
const offline = () => Promise.reject(Object.assign(new Error('no_connection'), { code: 'offline', message: 'no_connection' }));
const pageSize = Number(q.get('page')) || 0;
const page = (query: ListPageQuery) => {
  if (state === 'loading') return never();
  if (state === 'error') return Promise.reject(new Error('timeout'));
  if (state === 'offline') return offline();
  if (state === 'more' && query.cursor) return never();
  return new Promise<ListPage>((done) => setTimeout(() => done(fakePage(db.pictures, { ...query, limit: pageSize || query.limit })), 20));
};
const rename = (id: string, title: string) => {
  if (state === 'renamefail') return Promise.reject(Object.assign(new Error('rejected'), { code: 'rejected', message: 'try_later', serviceMessage: 'SkitchCraft Cloud is busy. Try again in a minute.' }));
  const x = db.pictures.find((p) => p.id === id)!;
  const slug = title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
  const url = `https://skitchcraft.com/s/${slug}-${id}`;
  const next = { ...x, title, url, rawUrl: `${url}.png` };
  db.pictures = db.pictures.map((p) => (p.id === id ? next : p));
  return new Promise<Publication>((done) => setTimeout(() => done(next), 150));
};
const remove = (id: string) => { db.pictures = db.pictures.filter((p) => p.id !== id); return Promise.resolve(); };
const removeMany = (ids: string[]) => { db.pictures = db.pictures.filter((p) => !ids.includes(p.id)); return Promise.resolve(ids.map((id) => ({ id, ok: true, error: null }))); };
function Harness() {
  const [open, setOpen] = useState(!q.has('closed'));
  return (
    <main style={{ minHeight: '100vh' }}>
      <button id="opener" type="button" onClick={() => setOpen(true)}>Cloud library</button>
      {open && (
        <CloudLibrary
          page={page} rename={rename} remove={remove} removeMany={removeMany} batchMax={100}
          folders={() => (state === 'loading' ? never() : state === 'offline' ? offline() : Promise.resolve(db.folders.map((f) => ({ ...f, count: db.pictures.filter((x) => x.folderId === f.id).length }))))}
          tags={() => (state === 'loading' ? never() : state === 'offline' ? offline() : Promise.resolve(db.tags))} filing={filing}
          account={() => (state === 'loading' ? never() : state === 'offline' ? offline() : Promise.resolve(account))}
          copy={() => Promise.resolve()} open={() => {}} openDocument={() => Promise.resolve()}
          onAccount={() => {}} onPlans={() => {}} onOpenPicture={() => {}} onHow={() => {}}
          scope={scope === 'folder' ? { type: 'folder', id: q.get('folder') ?? 'f2' } : scope === 'expiring' ? { type: 'expiring' } : undefined}
          onClose={() => setOpen(false)} />
      )}
    </main>
  );
}

const lang = q.get('lang');
if (lang) setLangPref(lang);
void loadLang().catch(() => {}).then(() => {
  applyLang();
  createRoot(document.getElementById('root')!).render(<Harness />);
});
