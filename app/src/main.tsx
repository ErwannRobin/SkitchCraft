import { lazy, StrictMode, Suspense, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import { createBackend, isTauri } from './lib/backend';
import './styles.css';
import { applyTheme, watchSystemTheme } from './ui/theme';
import { applyLang, loadLang } from './i18n';
import { RegionPicker } from './record/RegionPicker';
import { ScreenPicker, screenIndex } from './record/ScreenPicker';

// Each window loads only its own view: the region and screen pickers (small, loaded with this file) open at once, without
// first loading the whole app; the app and the studio windows load their code when they open.
const App = lazy(() => import('./App'));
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

/** The Tauri window label: screen recording helper windows (`rec-*`) and pinned pictures (`pin-*`) load the same page but show their own view. */
async function windowLabel(): Promise<string> {
  if (!isTauri()) return new URLSearchParams(location.search).get('window') ?? 'main';
  const { getCurrentWindow } = await import('@tauri-apps/api/window');
  return getCurrentWindow().label;
}

Promise.all([createBackend(), windowLabel(), loadLang().catch(() => {})]).then(([backend, label]) => {
  applyLang();
  let view: ReactNode = <App backend={backend} />;
  const screen = screenIndex(label);
  if (label === 'rec-bar' || label === 'rec-countdown' || label === 'rec-draw' || label === 'rec-camera' || label === 'rec-ui' || label === 'rec-scroll' || label === 'rec-scroll-frame' || label === 'rec-countdown-frame' || label.startsWith('rec-region-') || screen !== null) {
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
  if (/^pin-\d+$/.test(label)) {
    document.documentElement.classList.add('pin-window');
    view = <PinView backend={backend} />;
  }
  createRoot(document.getElementById('root')!).render(<StrictMode><Suspense fallback={null}>{view}</Suspense></StrictMode>);
  // a picker was dimmed by its window's start script while this code loaded: the picker dims the screen itself now
  requestAnimationFrame(() => document.documentElement.classList.remove('rec-dim'));
});
