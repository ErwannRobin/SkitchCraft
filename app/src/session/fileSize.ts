// File size text, like the macOS Finder: 1000-based units (KB, MB, GB), localised number and unit names.
import { currentLang } from '../i18n';

const UNITS = ['byte', 'kilobyte', 'megabyte', 'gigabyte'] as const;

/**
 * "523 KB", "1.4 MB", "2 GB"; French gets "1,4 Mo". Bytes are whole, KB whole, MB and GB keep one decimal. `base` 1024
 * counts as the cloud service does (its 25 MB is 25 × 1024² bytes), with the same unit names.
 */
export function formatBytes(n: number, locale: string = currentLang(), base: 1000 | 1024 = 1000): string {
  const bytes = Number.isFinite(n) && n > 0 ? n : 0;
  let i = 0;
  let v = bytes;
  while (i < UNITS.length - 1 && round(v, i) >= base) { v /= base; i++; }
  v = round(v, i);
  const digits = i >= 2 ? 1 : 0;
  try {
    const parts = new Intl.NumberFormat(locale, { style: 'unit', unit: UNITS[i], unitDisplay: 'short', minimumFractionDigits: 0, maximumFractionDigits: digits }).formatToParts(v);
    // Intl spells the English unit "kB" and the byte "byte"; the Finder shows "KB" and "B".
    return parts.map((p) => (p.type === 'unit' ? (p.value === 'kB' ? 'KB' : p.value === 'byte' ? 'B' : p.value) : p.value)).join('');
  } catch {
    return `${v.toLocaleString(undefined, { maximumFractionDigits: digits })} ${['B', 'KB', 'MB', 'GB'][i]}`;
  }
}

function round(v: number, unit: number): number {
  if (unit === 0) return Math.round(v);
  return unit === 1 ? Math.round(v) : Math.round(v * 10) / 10;
}
