// Icons of the account panel and the sign-in sheet (16 px grid, from docs/mockups/cloud/mockup.js).
import type { ReactNode } from 'react';

const Icon = ({ children, size = 16 }: { children: ReactNode; size?: number }) => (
  <svg width={size} height={size} viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">{children}</svg>
);
type P = { size?: number };
export const DeviceIcon = ({ size }: P) => <Icon size={size}><rect x="3" y="3.5" width="10" height="7" rx="1" /><path d="M1.5 12.5h13" /></Icon>;
export const MailIcon = ({ size }: P) => <Icon size={size}><rect x="2" y="3.5" width="12" height="9" rx="1.5" /><path d="M2.5 4.5L8 9l5.5-4.5" /></Icon>;
export const InfoIcon = ({ size }: P) => <Icon size={size}><circle cx="8" cy="8" r="6.2" /><path d="M8 7.5V11M8 5v.2" /></Icon>;
