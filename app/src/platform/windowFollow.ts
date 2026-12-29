// Why the recording of a window does not follow it on this machine, for the settings.
import type { CaptureCapabilities } from '../lib/types';

/** What to say (English, translated where it is shown); null when recordings follow the window, or cannot take one. */
export function windowFollowNote(c: Pick<CaptureCapabilities, 'platform' | 'videoModes' | 'videoWindowFollow'>): string | null {
  if (c.videoWindowFollow || !c.videoModes.includes('window')) return null;
  switch (c.platform) {
    case 'macos': return 'Window recordings follow the window on macOS 15 or later.';
    case 'windows': return 'Update ffmpeg to version 8.1 or later so that window recordings follow the window.';
    case 'linux': return 'Window recordings follow the window only with a compositing window manager and a recent ffmpeg.';
    default: return null;
  }
}
