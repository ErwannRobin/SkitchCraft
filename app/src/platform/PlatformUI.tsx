// Everything usePlatform renders at the app root: settings, permission help and the capture status.
import type { Backend } from '../lib/backend';
import type { CaptureCapabilities, CaptureMode, CaptureShortcuts } from '../lib/types';
import type { WheelMode } from '../ui/commands';
import { CaptureStatus } from './CaptureStatus';
import { PermissionSheet } from './PermissionSheet';
import { RecordSetupSheet } from './RecordSetupSheet';
import { RecordStatus } from './RecordStatus';
import { SettingsSheet } from './SettingsSheet';

export interface PlatformUIProps {
  backend: Backend; capabilities: CaptureCapabilities | null; mac: boolean;
  capturing: CaptureMode | null; onCancelCapture(): void;
  /** A screen recording runs (in this window, unless the window is hidden while it records). */
  recording: CaptureMode | null; onStopRecording(): void; onDiscardRecording(): void;
  /** The recording tools are missing and a recording was asked for: the install help sheet. */
  setup: boolean; onSetupCheckAgain(): Promise<boolean>; onSetupStart(): void; onSetupClose(): void;
  permission: { mode: CaptureMode } | null; onOpenCaptureSettings(): void; onPermissionRetry(): Promise<boolean>; onPermissionCancel(): void;
  settingsOpen: boolean; onCloseSettings(): void; onShortcuts(s: CaptureShortcuts): void; onWheelMode?(m: WheelMode): void;
}

export function PlatformUI(p: PlatformUIProps) {
  return (
    <>
      {p.recording && <RecordStatus mode={p.recording} onStop={p.onStopRecording} onDiscard={p.onDiscardRecording} />}
      {p.capturing && <CaptureStatus mode={p.capturing} snippingHint={p.capabilities?.platform === 'windows' && p.capturing !== 'screen'} onCancel={p.onCancelCapture} />}
      {p.setup && <RecordSetupSheet backend={p.backend} onCheckAgain={p.onSetupCheckAgain} onStart={p.onSetupStart} onClose={p.onSetupClose} />}
      {p.permission && <PermissionSheet onOpenSettings={p.onOpenCaptureSettings} onTryAgain={p.onPermissionRetry} onCancel={p.onPermissionCancel} />}
      {p.settingsOpen && <SettingsSheet backend={p.backend} capabilities={p.capabilities} mac={p.mac} onClose={p.onCloseSettings} onShortcuts={p.onShortcuts} onWheelMode={p.onWheelMode} />}
    </>
  );
}
