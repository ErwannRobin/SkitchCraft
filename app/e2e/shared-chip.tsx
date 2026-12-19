// Test harness for the shared chip (e2e/a11y.mjs and screenshots): a top bar with the picture's name and the chip in
// one state, without the desktop backend. Served by the Vite dev server only; not part of the app's build.
//   /e2e/shared-chip.html?state=shared|open|loading|changed|offline|offline-changed|deleting
//     &theme=light|dark&lang=en|ar|de|ja…   (?closed: the chip only, its menu closed)
import { useState } from 'react';
import { createRoot } from 'react-dom/client';
import '../src/styles.css';
import { applyLang, loadLang, setLangPref } from '../src/i18n';
import { SharedChip, SharedChipAnnouncer } from '../src/cloud/SharedChip';
import { storedViews, type SharedLink, type ViewsState } from '../src/cloud/sharedChipModel';

const q = new URLSearchParams(location.search);
const state = q.get('state') ?? 'open';
document.documentElement.dataset.theme = q.get('theme') === 'dark' ? 'dark' : 'light';

const link: SharedLink = {
  docKey: '/shots/login.png', publicationId: 'k7Qm2xTb3a', url: 'https://skitchcraft.com/s/k7Qm2xTb', rawUrl: 'https://skitchcraft.com/s/k7Qm2xTb.png',
  title: 'Login bug', fingerprint: 'v1:a', sharedAt: Date.UTC(2026, 11, 12, 10), pageViews: 21, rawHits: 3, viewsAt: Date.UTC(2026, 11, 18, 9),
};

function Harness() {
  const [open, setOpen] = useState(!q.has('closed') && state !== 'shared' && state !== 'deleting');
  const [message, setMessage] = useState('');
  const views: ViewsState = state === 'loading' ? { kind: 'loading' } : storedViews(link);
  const noop = () => {};
  return (
    <main style={{ minHeight: '100vh' }}>
      <header className="topbar" role="toolbar" aria-label="Main toolbar">
        <div className="top-left">
          <button type="button" className="doc-name"><span className="doc-title">login.png</span></button>
          <SharedChip link={link} kind={state.includes('changed') ? 'changed' : 'shared'} online={!state.startsWith('offline')} views={views} open={open}
            keyboard={false} copied={false} deleting={state === 'deleting'} onToggle={() => setOpen(!open)} onClose={() => setOpen(false)}
            onCopy={() => { setOpen(false); setMessage('Link copied'); }} onOpen={noop} onLibrary={noop} onDelete={noop} onUndo={noop} onShareNew={noop} />
        </div>
      </header>
      <SharedChipAnnouncer message={message} />
    </main>
  );
}

const lang = q.get('lang');
if (lang) setLangPref(lang);
void loadLang().catch(() => {}).then(() => {
  applyLang();
  createRoot(document.getElementById('root')!).render(<Harness />);
});
