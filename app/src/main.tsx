import { lazy, StrictMode, Suspense, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import { createBackend } from './lib/backend';
import './styles.css';
import { applyTheme, watchSystemTheme } from './ui/theme';
import { applyLang, loadLang } from './i18n';
import { RegionPicker } from './record/RegionPicker';
import { ScreenPicker, screenIndex } from './record/ScreenPicker';

// Each window loads only its own view: the region and screen pickers (small, loaded with this file) open at once, without
// first loading the whole app; the studio windows and the pins load their code when they open.
const RecordBar = lazy(() => import('./record/RecordBar').then((m) => ({ default: m.RecordBar })));
const LiveDraw = lazy(() => import('./record/LiveDraw').then((m) => ({ default: m.LiveDraw })));
const CameraBubble = lazy(() => import('./record/CameraBubble').then((m) => ({ default: m.CameraBubble })));
const LiveChrome = lazy(() => import('./record/LiveChrome').then((m) => ({ default: m.LiveChrome })));
const CaptureCountdown = lazy(() => import('./platform/CaptureCountdown').then((m) => ({ default: m.CaptureCountdown })));
const ScrollPanel = lazy(() => import('./record/ScrollPanel').then((m) => ({ default: m.ScrollPanel })));
const ScrollFrame = lazy(() => import('./record/ScrollPanel').then((m) => ({ default: m.ScrollFrame })));
const PinView = lazy(() => import('./pin/PinView').then((m) => ({ default: m.PinView })));

applyTheme();
watchSystemTheme();

/** The Tauri window label: screen recording helper windows (`rec-*`) and pinned pictures (`pin-*`) load the same page but show their own view.
 * Read where `getCurrentWindow()` reads it (as index.html does for its start screen), without loading that module first. */
function windowLabel(): string {
  const tauri = (window as { __TAURI_INTERNALS__?: { metadata: { currentWindow: { label: string } } } }).__TAURI_INTERNALS__;
  return tauri ? tauri.metadata.currentWindow.label : new URLSearchParams(location.search).get('window') ?? 'main';
}

const label = windowLabel();
const screen = screenIndex(label);
const picker = label.startsWith('rec-region-') || screen !== null;
const recording = picker || ['rec-bar', 'rec-countdown', 'rec-draw', 'rec-camera', 'rec-ui', 'rec-scroll', 'rec-scroll-frame', 'rec-countdown-frame'].includes(label);
const pin = /^pin-\d+$/.test(label);
// A workspace loads the app beside the backend and the language, not after them. The first render waits for it: that render
// removes the start screen of index.html, so there must be an app to put in its place.
const loadApp = recording || pin ? null : import('./App');

Promise.all([createBackend(), loadApp, loadLang().catch(() => {})]).then(([backend, app]) => {
  applyLang();
  let view: ReactNode = app && <app.default backend={backend} />;
  if (recording) {
    document.documentElement.classList.add('rec-window');
    view = label === 'rec-bar' ? <RecordBar backend={backend} />
      : label === 'rec-draw' ? <LiveDraw backend={backend} />
      : label === 'rec-camera' ? <CameraBubble backend={backend} />
      : label === 'rec-ui' ? <LiveChrome backend={backend} />
      : label === 'rec-countdown' ? <CaptureCountdown backend={backend} />
      : label === 'rec-scroll' ? <ScrollPanel backend={backend} />
      : label === 'rec-scroll-frame' || label === 'rec-countdown-frame' ? <ScrollFrame />
      : screen !== null ? <ScreenPicker backend={backend} index={screen} />
      : <RegionPicker backend={backend} />;
  }
  // a pinned picture (Pin to screen): see-through, like the recording helpers
  if (pin) {
    document.documentElement.classList.add('pin-window');
    view = <PinView backend={backend} />;
  }
  createRoot(document.getElementById('root')!).render(<StrictMode><Suspense fallback={null}>{view}</Suspense></StrictMode>);
  // a picker was dimmed by its window's start script while this code loaded: the picker dims the screen itself now
  requestAnimationFrame(() => document.documentElement.classList.remove('rec-dim'));
});
