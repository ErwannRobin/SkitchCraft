import { describe, expect, it } from 'vitest';
import { LOCALES } from '../i18n/locales';
import type { CaptureCapabilities } from '../lib/types';
import { windowFollowNote } from './windowFollow';

const caps = (platform: CaptureCapabilities['platform'], follow: boolean, window = true) =>
  ({ platform, videoModes: window ? ['screen', 'region', 'window'] : [], videoWindowFollow: follow }) as CaptureCapabilities;

describe('the note on window recordings', () => {
  it('says what is missing for them to follow the window, in every language', () => {
    for (const p of ['macos', 'windows', 'linux'] as const) {
      const note = windowFollowNote(caps(p, false));
      expect(note).toBeTruthy();
      for (const strings of Object.values(LOCALES)) expect(strings[note!]).toBeTruthy();
    }
  });
  it('is left out when they do, or when no window can be recorded', () => {
    expect(windowFollowNote(caps('windows', true))).toBeNull();
    expect(windowFollowNote(caps('linux', false, false))).toBeNull();
  });
});
