import type { TraySettings } from '../lib/types';

/** macOS: where the app icon shows (issue #263): the menu bar icon and the Dock icon, each on or off. */
export type IconPlace = 'both' | 'menuBar' | 'dock' | 'none';

export const ICON_PLACES: Record<IconPlace, Pick<TraySettings, 'tray' | 'dock'>> = {
  both: { tray: true, dock: true },
  menuBar: { tray: true, dock: false },
  dock: { tray: false, dock: true },
  none: { tray: false, dock: false },
};

export const iconPlace = ({ tray, dock }: Pick<TraySettings, 'tray' | 'dock'>): IconPlace =>
  tray ? (dock ? 'both' : 'menuBar') : dock ? 'dock' : 'none';
