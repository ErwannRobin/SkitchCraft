// One small icon per notification type (24x24 grid, currentColor), drawn for this project.
import { Svg } from './icons';
import type { NotifyType } from './notifications';

const PATHS: Record<NotifyType, string[]> = {
  save: ['M5 4h11l3 3v13H5z', 'M8 4v5h7V4', 'M8 20v-6h8v6'],
  capture: ['M4 9V5h4', 'M16 5h4v4', 'M20 15v4h-4', 'M8 19H4v-4', 'M12 9.5a2.5 2.5 0 1 0 0 5 2.5 2.5 0 0 0 0-5z'],
  clipboard: ['M6 5.5h12V21H6z', 'M9 5.5V4h6v1.5', 'M9 11h6', 'M9 14.5h6'],
  edit: ['M5 19l1-4 10-10 3 3-10 10z', 'M14 7l3 3'],
  'file-change': ['M7 3h7l4 4v14H7z', 'M14 3v4h4', 'M9.5 15h5', 'M12.5 12.5l2.5 2.5-2.5 2.5'],
  pdf: ['M7 3h7l4 4v14H7z', 'M14 3v4h4', 'M10 12h5', 'M10 15h5', 'M10 18h3'],
  share: ['M12 15V4', 'M7.5 8.5L12 4l4.5 4.5', 'M5 13v6h14v-6'],
  text: ['M5 6h14', 'M12 6v13', 'M9 19h6'],
  app: ['M12 4a8 8 0 1 0 0 16 8 8 0 0 0 0-16z', 'M12 11v5', 'M12 8h.01'],
  error: ['M12 4l9 16H3z', 'M12 10v4', 'M12 17h.01'],
};

export function NotifyTypeIcon({ type, size = 16 }: { type: NotifyType; size?: number }) {
  return <Svg size={size}>{PATHS[type].map((d) => <path key={d} d={d} />)}</Svg>;
}
