// Test harness for the first-share sheet (e2e/a11y.mjs and screenshots): the sheet in one state, over an empty window,
// without the desktop backend. Served by the Vite dev server only; not part of the app's build.
//   /e2e/first-share.html?state=ready|loading|error|offline|pro&theme=light|dark&lang=en|ar|de|ja…
import { useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import '../src/styles.css';
import { applyLang, loadLang, setLangPref } from '../src/i18n';
import { FirstShareView, type PreviewState } from '../src/cloud/FirstShareSheet';
import { useModal } from '../src/ui/useModal';

const q = new URLSearchParams(location.search);
const state = q.get('state') ?? 'ready';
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
  g.fillStyle = '#1d1d1f'; g.fillRect(880, 380, 520, 120); // the redaction, burned in
  g.strokeStyle = '#f0326e'; g.lineWidth = 18; g.lineCap = 'round';
  g.beginPath(); g.moveTo(1300, 800); g.lineTo(1000, 560); g.stroke();
  g.beginPath(); g.moveTo(1000, 560); g.lineTo(1080, 570); g.moveTo(1000, 560); g.lineTo(1010, 640); g.stroke();
  return c.toDataURL('image/png');
}

function Sheet({ onClose }: { onClose(): void }) {
  const root = useRef<HTMLDivElement>(null);
  const [keep, setKeep] = useState(state === 'pro');
  useModal(root, onClose);
  const preview: PreviewState = state === 'loading' ? { kind: 'loading', skeleton: true } : state === 'error' ? { kind: 'error' }
    : { kind: 'ready', preview: { url: picture, width: 1600, height: 1000 } };
  return (
    <div ref={root} className="sc-scrim">
      <FirstShareView size={{ width: 1600, height: 1000 }} state={preview} strip={state !== 'pro'} online={state !== 'offline'} keepCopy={keep}
        howUrl="https://skitchcraft.com/cloud" onKeepCopy={setKeep} onRetry={() => {}} onShare={onClose} onCancel={onClose} onHow={() => {}} />
    </div>
  );
}

/** The Share link button that opens the sheet (focus returns to it), and the sheet, open at first unless ?closed. */
function Harness() {
  const [open, setOpen] = useState(!q.has('closed'));
  return (
    <main style={{ padding: 24 }}>
      <button type="button" id="opener" className="dlg-btn" onClick={() => setOpen(true)}>Share link</button>
      {open && <Sheet onClose={() => setOpen(false)} />}
    </main>
  );
}

const picture = samplePicture();
const lang = q.get('lang');
if (lang) setLangPref(lang);
void loadLang().catch(() => {}).then(() => {
  applyLang();
  createRoot(document.getElementById('root')!).render(<Harness />);
});
