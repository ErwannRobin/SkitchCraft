// Test harness for the result popover (e2e/a11y.mjs and screenshots): the popover in one state, under a Share link
// button, without the desktop backend. Served by the Vite dev server only; not part of the app's build.
//   /e2e/result-popover.html?state=uploading|copy|done|partial|error|upgrade|revoked|rate|offline|quota|free|free-off|deleting
//     &theme=light|dark&lang=en|ar|de|ja…   (?closed: the button only; it opens the "done" state)
import { useState } from 'react';
import { createRoot } from 'react-dom/client';
import '../src/styles.css';
import { applyLang, loadLang, setLangPref } from '../src/i18n';
import { ResultAnnouncer, ResultPopover } from '../src/cloud/ResultPopover';
import { newSession, withCopy, withDone, withError, type ResultSession } from '../src/cloud/resultPopoverModel';
import type { Published } from '../src/lib/cloud';

const q = new URLSearchParams(location.search);
const state = q.get('state') ?? 'done';
document.documentElement.dataset.theme = q.get('theme') === 'dark' ? 'dark' : 'light';

/** A screenshot-like picture with an arrow and a burned-in redaction, 1600 × 1000. */
function samplePicture(): string {
  const c = document.createElement('canvas');
  c.width = 1600; c.height = 1000;
  const g = c.getContext('2d')!;
  g.fillStyle = '#eef1f6'; g.fillRect(0, 0, 1600, 1000);
  g.fillStyle = '#ffffff'; g.fillRect(80, 80, 1440, 840);
  g.fillStyle = '#d9dde5'; g.fillRect(80, 80, 1440, 70);
  g.fillStyle = '#7b8aa3'; for (let i = 0; i < 6; i++) g.fillRect(140, 220 + i * 90, 600 + (i % 3) * 120, 28);
  g.fillStyle = '#1d1d1f'; g.fillRect(880, 380, 520, 120);
  g.strokeStyle = '#f0326e'; g.lineWidth = 18; g.lineCap = 'round';
  g.beginPath(); g.moveTo(1300, 800); g.lineTo(1000, 560); g.stroke();
  return c.toDataURL('image/png');
}

const pub: Published = {
  id: 'k7Qm2xTb3a', title: 'Login bug', status: 'active', url: 'https://skitchcraft.com/@ana/login-bug', rawUrl: 'https://skitchcraft.com/@ana/login-bug.png',
  permanentUrl: 'https://skitchcraft.com/s/k7Qm2xTb3a', permanentRawUrl: 'https://skitchcraft.com/s/k7Qm2xTb3a.png', format: 'png', width: 1600, height: 1000,
  bytes: 512000, createdAt: '2026-12-19T10:00:00Z', lastViewedAt: null, expiresAt: null, views: 0, reused: false, folderId: 'f1', tags: ['client-x'],
};

function session(): ResultSession {
  const base = { ...newSession('u-1', { url: samplePicture(), width: 1600, height: 1000 }) };
  const done = withDone(base, pub, true);
  const fail = (e: object) => withError(base, e, Date.now())!;
  switch (state) {
    case 'uploading': return { ...base, state: { kind: 'uploading', sent: 2_400_000, total: 3_800_000 } };
    case 'copy': return withCopy(done, { kind: 'sending', sent: 1_100_000, total: 2_800_000 });
    case 'partial': return withCopy(done, { kind: 'failed', message: '', retry: true });
    case 'deleting': return done.state.kind === 'done' ? { ...done, state: { ...done.state, deleteAt: Date.now() + 5000 } } : done;
    case 'error': return fail({ code: 'unavailable', message: 'busy_unknown', serviceMessage: 'The service is busy right now. Try again in a moment.' });
    case 'upgrade': return fail({ code: 'rejected', message: 'upgrade_required' });
    case 'revoked': return fail({ code: 'rejected', message: 'key_revoked' });
    case 'rate': return fail({ code: 'rejected', message: 'rate_limited', retryAfter: 154 });
    case 'offline': return fail({ code: 'offline', message: 'offline' });
    case 'quota': return { ...fail({ code: 'rejected', message: 'quota_exceeded' }), storage: { used: '250 MB', limit: '250 MB' } };
    case 'free': case 'free-off': return { ...done, free: { price: '€3.99' } };
    default: return done;
  }
}

/** A top bar with the Share link button the popover hangs from (focus returns to it), and the popover. */
function Harness() {
  const [open, setOpen] = useState(!q.has('closed'));
  const [s] = useState(session);
  const noop = () => {};
  return (
    <main style={{ padding: 24, minHeight: '100vh' }}>
      <div style={{ display: 'flex', justifyContent: 'center' }}>
        <div className="split share-split">
          <button type="button" className="split-main" id="opener" data-share-link aria-label="Share link" onClick={() => setOpen(true)}>Share link</button>
        </div>
      </div>
      <ResultAnnouncer session={s} />
      {open && (
        <ResultPopover session={s} keyboard={false} copied={s.state.kind === 'done' ? 'link' : null} anchor={() => document.getElementById('opener')}
          purchases canCopyPicture startStripOff={state === 'free-off'}
          filing={{ folders: [{ id: 'f1', name: 'Bugs', parentId: null, count: 3, updatedAt: null }, { id: 'f2', name: 'Clients', parentId: null, count: 1, updatedAt: null }],
            known: [{ name: 'client-x', color: '#e0245e', count: 2 }], folderId: 'f1', tags: ['client-x'], maxTags: 20, tagLength: 40, error: null, onFolder: noop, onTags: noop }}
          onCancel={noop} onClose={() => setOpen(false)} onCopy={noop} onOpen={noop} onDelete={noop} onUndo={noop} onStopCopy={noop} onRetryCopy={noop}
          onRetry={noop} onFix={noop} onCopyPicture={noop} onFreeUp={noop} onPlans={noop} />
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
