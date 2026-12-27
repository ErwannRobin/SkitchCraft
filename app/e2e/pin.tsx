// Test harness for a pinned picture (e2e/a11y.mjs): the view of a pin window with a picture drawn here, without the
// desktop backend (so the window itself does not move or resize; the keys, the opacity and the messages work).
// Served by the Vite dev server only; not part of the app's build.
//   /e2e/pin.html?lang=en|ar|de|ja…   (?opaque: a window that cannot be see-through)
import { createRoot } from 'react-dom/client';
import '../src/styles.css';
import { applyLang, loadLang, setLangPref, t } from '../src/i18n';
import type { Backend, PinInfo } from '../src/lib/backend';
import { PinView } from '../src/pin/PinView';

const q = new URLSearchParams(location.search);
document.documentElement.classList.add('pin-window');

/** A screenshot-like picture: a pale page with a few lines and an arrow. */
function picture(): string {
  const c = document.createElement('canvas');
  c.width = 640; c.height = 400;
  const g = c.getContext('2d')!;
  g.fillStyle = '#f4f1ea'; g.fillRect(0, 0, 640, 400);
  g.fillStyle = '#2b2b33';
  for (let i = 0; i < 6; i++) g.fillRect(40, 50 + i * 44, 360 - i * 28, 14);
  g.strokeStyle = '#d42a62'; g.lineWidth = 8; g.lineCap = 'round';
  g.beginPath(); g.moveTo(560, 330); g.lineTo(440, 120); g.moveTo(440, 120); g.lineTo(446, 176); g.moveTo(440, 120); g.lineTo(492, 146); g.stroke();
  return c.toDataURL('image/png');
}

const lang = q.get('lang');
if (lang) setLangPref(lang);
void loadLang().catch(() => {}).then(() => {
  applyLang();
  const info: PinInfo = { id: 1, url: picture(), name: 'login.png', title: t('Pinned picture: {name}', { name: 'login.png' }), width: 640, height: 400, seeThrough: !q.has('opaque') };
  const backend = { pinInfo: async () => info, pinCopy: async () => {}, pinSave: async () => true, pinEveryDesktop: async () => {} } as unknown as Backend;
  createRoot(document.getElementById('root')!).render(<PinView backend={backend} />);
});
