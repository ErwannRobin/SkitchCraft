// Everything usePlatform renders at the app root: settings, permission help and the capture status.
import type { Backend } from '../lib/backend';
import type { CaptureCapabilities, CaptureMode, CaptureShortcuts } from '../lib/types';
import type { WheelMode } from '../ui/commands';
import { CaptureStatus } from './CaptureStatus';
import { PermissionSheet } from './PermissionSheet';
import { SettingsSheet } from './SettingsSheet';

export interface PlatformUIProps {
  backend: Backend; capabilities: CaptureCapabilities | null; mac: boolean;
  capturing: CaptureMode | null; onCancelCapture(): void;
  permission: { mode: CaptureMode } | null; onOpenCaptureSettings(): void; onPermissionRetry(): Promise<boolean>; onPermissionCancel(): void;
  settingsOpen: boolean; onCloseSettings(): void; onShortcuts(s: CaptureShortcuts): void; onWheelMode?(m: WheelMode): void;
}

export function PlatformUI(p: PlatformUIProps) {
  return (
    <>
      {p.capturing && <CaptureStatus mode={p.capturing} snippingHint={p.capabilities?.platform === 'windows' && p.capturing !== 'screen'} onCancel={p.onCancelCapture} />}
      {p.permission && <PermissionSheet onOpenSettings={p.onOpenCaptureSettings} onTryAgain={p.onPermissionRetry} onCancel={p.onPermissionCancel} />}
      {p.settingsOpen && <SettingsSheet backend={p.backend} capabilities={p.capabilities} mac={p.mac} onClose={p.onCloseSettings} onShortcuts={p.onShortcuts} onWheelMode={p.onWheelMode} />}
    </>
  );
}
