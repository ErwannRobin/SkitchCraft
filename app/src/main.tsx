import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { createBackend } from './lib/backend';
import App from './App';
import './styles.css';
import { applyTheme, watchSystemTheme } from './ui/theme';

applyTheme();
watchSystemTheme();

createBackend().then((backend) => {
  createRoot(document.getElementById('root')!).render(<StrictMode><App backend={backend} /></StrictMode>);
});
