import { StrictMode, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import { createBackend, isTauri } from './lib/backend';
import App from './App';
import './styles.css';
import { applyTheme, watchSystemTheme } from './ui/theme';
import { applyLang } from './i18n';
import { CameraBubble } from './record/CameraBubble';
import { LiveDraw } from './record/LiveDraw';
import { RecordBar } from './record/RecordBar';
import { RegionPicker } from './record/RegionPicker';
import { ScreenPicker, screenIndex } from './record/ScreenPicker';

applyTheme();
applyLang();
watchSystemTheme();

/** The Tauri window label: screen recording helper windows (`rec-*`) load the same page but show their own view. */
async function windowLabel(): Promise<string> {
  if (!isTauri()) return new URLSearchParams(location.search).get('window') ?? 'main';
  const { getCurrentWindow } = await import('@tauri-apps/api/window');
  return getCurrentWindow().label;
}

Promise.all([createBackend(), windowLabel()]).then(([backend, label]) => {
  let view: ReactNode = <App backend={backend} />;
  const screen = screenIndex(label);
  if (label === 'rec-bar' || label === 'rec-draw' || label === 'rec-camera' || label.startsWith('rec-region-') || screen !== null) {
    document.documentElement.classList.add('rec-window');
    view = label === 'rec-bar' ? <RecordBar backend={backend} />
      : label === 'rec-draw' ? <LiveDraw backend={backend} />
      : label === 'rec-camera' ? <CameraBubble backend={backend} />
      : screen !== null ? <ScreenPicker backend={backend} index={screen} />
      : <RegionPicker backend={backend} />;
  }
  createRoot(document.getElementById('root')!).render(<StrictMode>{view}</StrictMode>);
});
