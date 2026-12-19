// Test harness for the Cloud library explorer (e2e/a11y.mjs and screenshots): the explorer over an empty page, with a
// fake service, without the desktop backend. Served by the Vite dev server only; not part of the app's build.
//   /e2e/library.html?state=free|pro|loading|empty|error|many&view=list|details|preview&scope=all|expiring|folder
//     &theme=light|dark&lang=en|ar|de|ja…   (?closed: only the button that opens it)
import { useState } from 'react';
import { createRoot } from 'react-dom/client';
import '../src/styles.css';
import { applyLang, loadLang, setLangPref } from '../src/i18n';
import { accountFromWire, type CloudFolder, type CloudTag, type Publication } from '../src/lib/cloud';
import { CloudLibrary } from '../src/cloud/library/CloudLibrary';
import { fakeFolders, fakePictures, fakeTags } from '../src/cloud/library/fake';

const q = new URLSearchParams(location.search);
const state = q.get('state') ?? 'free';
document.documentElement.dataset.theme = q.get('theme') === 'dark' ? 'dark' : 'light';
const pro = state === 'pro';
const now = Date.UTC(2026, 11, 19, 12);
const view = q.get('view');
// The view is remembered on this device: the harness sets it for "All pictures" before the explorer reads it.
localStorage.removeItem('sc-library-prefs');
if (view) localStorage.setItem('sc-library-prefs', JSON.stringify({ views: { all: view, expiring: view, 'folder:f2': view } }));

const pictures: Publication[] = state === 'empty' ? [] : fakePictures(state === 'many' ? 1000 : 40, { free: !pro, now });
const folders: CloudFolder[] = state === 'empty' ? [] : fakeFolders(pictures);
const tags: CloudTag[] = state === 'empty' ? [] : fakeTags();
const account = accountFromWire({
  signed_in: true, email: 'ana@example.com', plan: pro ? 'pro' : 'free', plan_label: pro ? 'Pro' : 'Free', plan_rank: pro ? 1 : 0,
  storage: { used: pro ? 1.2e9 : 120 * 1024 * 1024, limit: pro ? 50 * 1024 ** 3 : 250 * 1024 * 1024, count: pictures.length },
  watermark: !pro, retention_days: pro ? null : 365, purchases: true, prices: { month: '€4.99', year: '€49' },
});

const scope = q.get('scope');
const never = () => new Promise<never>(() => {});
function Harness() {
  const [open, setOpen] = useState(!q.has('closed'));
  return (
    <main style={{ minHeight: '100vh' }}>
      <button id="opener" type="button" onClick={() => setOpen(true)}>Cloud library</button>
      {open && (
        <CloudLibrary
          list={() => (state === 'loading' ? never() : state === 'error' ? Promise.reject(new Error('timeout')) : Promise.resolve(pictures))}
          folders={() => (state === 'loading' ? never() : Promise.resolve(folders))}
          tags={() => (state === 'loading' ? never() : Promise.resolve(tags))}
          account={() => (state === 'loading' ? never() : Promise.resolve(account))}
          copy={() => Promise.resolve()} open={() => {}} openDocument={() => Promise.resolve()}
          onAccount={() => {}} onPlans={() => {}} onOpenPicture={() => {}} onHow={() => {}}
          scope={scope === 'folder' ? { type: 'folder', id: 'f2' } : scope === 'expiring' ? { type: 'expiring' } : undefined}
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
