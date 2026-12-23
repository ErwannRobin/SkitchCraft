// Icons of the Cloud library (16 px grid, from the mock-up kit docs/mockups/cloud/mockup.js). Icons that point are
// mirrored in right-to-left languages (class sc-mirror); pictures and the strip never are.
import type { ReactNode } from 'react';

const Icon = ({ children, mirror, size = 16 }: { children: ReactNode; mirror?: boolean; size?: number }) => (
  <svg width={size} height={size} viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"
    aria-hidden="true" focusable="false" className={mirror ? 'sc-mirror' : undefined}>{children}</svg>
);
type P = { size?: number };
export const ImageIcon = ({ size }: P) => <Icon size={size}><rect x="2" y="3" width="12" height="10" rx="1.5" /><circle cx="6" cy="6.5" r="1.2" /><path d="M2.5 12l3.5-3.5 2.5 2.5 2-2 3 3" /></Icon>;
export const RecentIcon = ({ size }: P) => <Icon size={size} mirror><path d="M2.8 8a5.2 5.2 0 1 0 1.6-3.8" /><path d="M2.5 2.5v2.5H5" /><path d="M8 5v3l2 1.3" /></Icon>;
export const PencilIcon = ({ size }: P) => <Icon size={size}><path d="M10.5 2.5l3 3-8 8H2.5v-3z" /><path d="M9 4l3 3" /></Icon>;
export const ClockIcon = ({ size }: P) => <Icon size={size}><circle cx="8" cy="8" r="6.2" /><path d="M8 4.5V8l2.5 1.5" /></Icon>;
export const FolderIcon = ({ size }: P) => <Icon size={size}><path d="M2 4.5a1 1 0 0 1 1-1h3l1.5 1.5H13a1 1 0 0 1 1 1V12a1 1 0 0 1-1 1H3a1 1 0 0 1-1-1z" /></Icon>;
export const ChevronIcon = ({ size = 12 }: P) => <Icon size={size} mirror><path d="M6 3.5L10.5 8 6 12.5" /></Icon>;
/** Points left, whatever the language (rotate it for right). */
export const BackIcon = ({ size = 12 }: P) => <Icon size={size}><path d="M10 3.5L5.5 8 10 12.5" /></Icon>;
export const DownIcon = ({ size = 12 }: P) => <Icon size={size}><path d="M4 6l4 4 4-4" /></Icon>;
export const ListIcon = ({ size }: P) => <Icon size={size}><path d="M5.5 4h8M5.5 8h8M5.5 12h8" /><path d="M2.5 4h.01M2.5 8h.01M2.5 12h.01" /></Icon>;
export const TableIcon = ({ size }: P) => <Icon size={size}><rect x="2" y="3" width="12" height="10" rx="1.5" /><path d="M2 6.5h12M2 10h12M6 6.5V13" /></Icon>;
export const GridIcon = ({ size }: P) => <Icon size={size}><rect x="2.5" y="2.5" width="4.5" height="4.5" rx="1" /><rect x="9" y="2.5" width="4.5" height="4.5" rx="1" /><rect x="2.5" y="9" width="4.5" height="4.5" rx="1" /><rect x="9" y="9" width="4.5" height="4.5" rx="1" /></Icon>;
export const PaneIcon = ({ size }: P) => <Icon size={size} mirror><rect x="2" y="3" width="12" height="10" rx="1.5" /><path d="M10 3v10" /></Icon>;
export const SearchIcon = ({ size = 14 }: P) => <Icon size={size}><circle cx="7" cy="7" r="4.5" /><path d="M10.5 10.5L14 14" /></Icon>;
export const CopyIcon = ({ size = 14 }: P) => <Icon size={size}><rect x="5.5" y="5.5" width="8" height="8" rx="1.5" /><path d="M10.5 5.5v-2a1 1 0 0 0-1-1h-6a1 1 0 0 0-1 1v6a1 1 0 0 0 1 1h2" /></Icon>;
export const OpenIcon = ({ size = 14 }: P) => <Icon size={size} mirror><path d="M9 2.5h4.5V7M13.5 2.5L7.5 8.5" /><path d="M12 9.5v3a1 1 0 0 1-1 1H3.5a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1h3" /></Icon>;
export const CheckIcon = ({ size = 14 }: P) => <Icon size={size}><path d="M3.5 8.5l3 3 6-7" /></Icon>;
export const StripIcon = ({ size = 14 }: P) => <Icon size={size}><rect x="2" y="3" width="12" height="10" rx="1.5" /><path d="M2 10.5h12" /></Icon>;
export const CloudIcon = ({ size }: P) => <Icon size={size}><path d="M4.5 12.5a3 3 0 0 1-.3-6 4 4 0 0 1 7.6-.8 3.4 3.4 0 0 1 .2 6.8z" /></Icon>;
export const GlobeIcon = ({ size }: P) => <Icon size={size}><circle cx="8" cy="8" r="6" /><path d="M2 8h12M8 2c1.8 1.8 2.6 3.8 2.6 6S9.8 12.2 8 14C6.2 12.2 5.4 10.2 5.4 8S6.2 3.8 8 2z" /></Icon>;
export const RedactIcon = ({ size }: P) => <Icon size={size}><rect x="2" y="4" width="12" height="8" rx="1" /><path d="M5 4v8M8 4v8M11 4v8M2 8h12" /></Icon>;
export const TrashIcon = ({ size }: P) => <Icon size={size}><path d="M3 4.5h10M6.5 4.5V3h3v1.5M4.5 4.5l.6 8.5h5.8l.6-8.5" /></Icon>;
export const RetryIcon = ({ size = 14 }: P) => <Icon size={size} mirror><path d="M13 8a5 5 0 1 1-1.5-3.6" /><path d="M13 2.5v3h-3" /></Icon>;
export const ErrorIcon = ({ size }: P) => <Icon size={size}><circle cx="8" cy="8" r="6.2" /><path d="M8 4.8v4M8 10.8v.4" /></Icon>;
export const ColumnsIcon = ({ size }: P) => <Icon size={size}><rect x="2" y="3" width="12" height="10" rx="1.5" /><path d="M6 3v10M10 3v10" /></Icon>;
export const SortIcon = ({ size }: P) => <Icon size={size}><path d="M2.5 4.5h11M2.5 8h7.5M2.5 11.5h4" /></Icon>;
export const ArrowUpIcon = ({ size = 12 }: P) => <Icon size={size}><path d="M8 13V3M4 7l4-4 4 4" /></Icon>;
export const ArrowDownIcon = ({ size = 12 }: P) => <Icon size={size}><path d="M8 3v10M4 9l4 4 4-4" /></Icon>;
export const ProIcon = ({ size = 12 }: P) => <Icon size={size}><path d="M2.5 11.5L3.5 5l3 3L8 3.5 9.5 8l3-3 1 6.5z" /></Icon>;
export const UserIcon = ({ size }: P) => <Icon size={size}><circle cx="8" cy="5.5" r="2.8" /><path d="M2.8 13.5a5.2 5.2 0 0 1 10.4 0" /></Icon>;
export const CloseIcon = ({ size = 14 }: P) => <Icon size={size}><path d="M4 4l8 8M12 4l-8 8" /></Icon>;
export const OfflineIcon = ({ size }: P) => <Icon size={size}><path d="M2 6a9 9 0 0 1 3-1.8M14 6a9 9 0 0 0-6.4-2.4M4.2 8.4a5.5 5.5 0 0 1 2-1.1M11.8 8.4a5.5 5.5 0 0 0-1.6-1M6.5 10.8a2.2 2.2 0 0 1 3 0M8 13h0M2.5 2.5l11 11" /></Icon>;
export const PlusIcon = ({ size = 14 }: P) => <Icon size={size}><path d="M8 3v10M3 8h10" /></Icon>;
export const TagIcon = ({ size = 14 }: P) => <Icon size={size}><path d="M2.5 3.5v4l6 6 5-5-6-6h-4a1 1 0 0 0-1 1z" /><circle cx="5.5" cy="5.5" r="1" /></Icon>;
export const MoveIcon = ({ size = 14 }: P) => <Icon size={size} mirror><path d="M2 12V4.5a1 1 0 0 1 1-1h3l1.5 1.5H13a1 1 0 0 1 1 1V12a1 1 0 0 1-1 1H3a1 1 0 0 1-1-1z" /><path d="M5.5 9h5M8.5 7l2 2-2 2" /></Icon>;
export const FolderPlusIcon = ({ size }: P) => <Icon size={size}><path d="M2 12V4.5a1 1 0 0 1 1-1h3l1.5 1.5H13a1 1 0 0 1 1 1V12a1 1 0 0 1-1 1H3a1 1 0 0 1-1-1z" /><path d="M8 7v4M6 9h4" /></Icon>;
export const LinkIcon = ({ size }: P) => <Icon size={size}><path d="M6.5 9.5a3 3 0 0 0 4.2 0l2.1-2.1a3 3 0 0 0-4.2-4.2l-.9.9" /><path d="M9.5 6.5a3 3 0 0 0-4.2 0L3.2 8.6a3 3 0 0 0 4.2 4.2l.9-.9" /></Icon>;
