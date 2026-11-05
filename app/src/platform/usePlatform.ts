// Platform integration: capture, clipboard paste, settings, menus, windows, recents (docs/p0-completion.md "usePlatform").
// Owner: platform UI agent. App.tsx (session UI agent) consumes this interface; keep it stable.
import { useMemo, type ReactNode } from 'react';
import type { Backend } from '../lib/backend';
import type { CaptureCapabilities, CaptureMode, ImageSummary, RecentFile } from '../lib/types';
import type { Command } from '../ui/commands';

export type Notify = (kind: 'info' | 'error', title: string, detail?: string, action?: { label: string; run(): void }) => void;

/** What App provides to the platform layer. */
export interface PlatformHost {
  /** Show a document that has no file (capture, paste) in this window, without a folder listing. */
  showDocument(summary: ImageSummary, origin: 'capture' | 'clipboard'): void;
  /** Open files or folders in this window (file association, second launch, dock drop, multi-select). */
  openPaths(paths: string[]): void;
  notify: Notify;
  /** The current command registry (buildCommands(host)); menu commands are dispatched through it by id. */
  commands(): Command[];
  /** Annotation undo / redo, used by the Edit ▸ Undo / Redo menu items when no text field has focus. */
  undo(): void;
  redo(): void;
  /** Copy the flattened image (DOM `copy` event outside text fields, e.g. Edit ▸ Copy chosen with the mouse). */
  copyImage(): void;
  /** True while an inline editor, crop draft or transform is active, or an edit is running. */
  isBusy(): boolean;
}

export interface Platform {
  capabilities: CaptureCapabilities | null;
  /** Modes usable now ([] while unknown or unavailable). */
  captureModes: CaptureMode[];
  capture(mode: CaptureMode): void;
  /** A capture is in progress (the window may be hidden). */
  capturing: boolean;
  /** New document from the clipboard image (toast when the clipboard holds none). */
  paste(): void;
  openSettings(): void;
  newWindow(paths?: string[]): void;
  recents: RecentFile[];
  /** Record an opened file (no-op for derived documents). */
  addRecent(summary: ImageSummary): void;
  clearRecents(): void;
  /** Sheets and transient UI to render once at the app root (settings, permission help, capture progress). */
  ui: ReactNode;
  /** A platform sheet is open: App must not handle its own shortcuts. */
  modalOpen: boolean;
}

/** Stub until the platform UI work lands: everything is a no-op. */
export function usePlatform(_backend: Backend, _host: PlatformHost): Platform {
  return useMemo(() => ({
    capabilities: null, captureModes: [], capture: () => {}, capturing: false, paste: () => {}, openSettings: () => {},
    newWindow: () => {}, recents: [], addRecent: () => {}, clearRecents: () => {}, ui: null, modalOpen: false,
  }), []);
}
