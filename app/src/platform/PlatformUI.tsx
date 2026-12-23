// Everything usePlatform renders at the app root: settings, permission help and the capture status.
import type { Backend, SizedRecord } from '../lib/backend';
import type { CaptureCapabilities, CaptureMode, CaptureShortcuts } from '../lib/types';
import type { WheelMode } from '../ui/commands';
import { CaptureStatus } from './CaptureStatus';
import { PermissionSheet } from './PermissionSheet';
import { RecordSetupSheet } from './RecordSetupSheet';
import { RecordStatus } from './RecordStatus';
import { SettingsSheet } from './SettingsSheet';
import { SizedCaptureSheet } from './SizedCaptureSheet';
import { TimedCaptureSheet } from './TimedCaptureSheet';
import type { TimedChoice } from './timedCapture';

export interface PlatformUIProps {
  backend: Backend; capabilities: CaptureCapabilities | null; mac: boolean;
  /** `onCancelCapture` absent: the running capture cannot be cancelled. */
  capturing: CaptureMode | null; onCancelCapture?(): void;
  /** The running capture is picked with the system's own tool. */
  systemTool: boolean;
  /** The "Capture sized window" or "Record sized window" sheet (advanced mode), null when closed. */
  sizedOpen: 'capture' | 'record' | null; onSizedCapture(r: SizedRecord): void; onSizedClose(): void;
  /** The "Timed capture" sheet: the capture modes it offers and those picked before the countdown, null when closed. */
  timedOpen: { modes: CaptureMode[]; picksFirst: CaptureMode[] } | null; onTimedCapture(c: TimedChoice): void; onTimedClose(): void;
  /** A screen recording runs (in this window, unless the window is hidden while it records). */
  recording: CaptureMode | null;
  /** The recording tools are missing and a recording was asked for: the install help sheet. */
  setup: boolean; onSetupCheckAgain(): Promise<boolean>; onSetupStart(): void; onSetupClose(): void;
  /** No screenshot tool is installed (Linux) and a screenshot was asked for: the install help sheet. */
  captureSetup: boolean; onCaptureSetupCheckAgain(): Promise<boolean>; onCaptureSetupStart(): void; onCaptureSetupClose(): void;
  permission: { mode: CaptureMode } | null; onOpenCaptureSettings(): void; onPermissionRetry(): Promise<boolean>; onPermissionCancel(): void;
  settingsOpen: boolean; onCloseSettings(): void; onShortcuts(s: CaptureShortcuts): void; onWheelMode?(m: WheelMode): void;
}

export function PlatformUI(p: PlatformUIProps) {
  return (
    <>
      {p.recording && <RecordStatus backend={p.backend} mode={p.recording} />}
      {p.capturing && <CaptureStatus mode={p.capturing} snippingHint={p.capabilities?.platform === 'windows' && p.systemTool && p.capturing === 'window' && !!p.onCancelCapture /* not a capture at a size */} onCancel={p.onCancelCapture} />}
      {p.setup && <RecordSetupSheet backend={p.backend} onCheckAgain={p.onSetupCheckAgain} onStart={p.onSetupStart} onClose={p.onSetupClose} />}
      {p.captureSetup && <RecordSetupSheet backend={p.backend} kind="capture" onCheckAgain={p.onCaptureSetupCheckAgain} onStart={p.onCaptureSetupStart} onClose={p.onCaptureSetupClose} />}
      {p.permission && <PermissionSheet onOpenSettings={p.onOpenCaptureSettings} onTryAgain={p.onPermissionRetry} onCancel={p.onPermissionCancel} />}
      {p.sizedOpen && <SizedCaptureSheet backend={p.backend} picker={!!p.capabilities?.appPicker} record={p.sizedOpen === 'record'} onCapture={p.onSizedCapture} onCancel={p.onSizedClose} />}
      {p.timedOpen && <TimedCaptureSheet {...p.timedOpen} onCapture={p.onTimedCapture} onCancel={p.onTimedClose} />}
      {p.settingsOpen && <SettingsSheet backend={p.backend} capabilities={p.capabilities} mac={p.mac} onClose={p.onCloseSettings} onShortcuts={p.onShortcuts} onWheelMode={p.onWheelMode} />}
    </>
  );
}
