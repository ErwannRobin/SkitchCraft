// Time markers for the notification timeline: a time is printed only on the first item and after a significant gap,
// in a short, relative form ("Now", "5 min. ago", "14:32", "Yesterday 14:32", "Nov 2, 14:32"…). Pure, so it is tested.
import { currentLang } from '../i18n';

/** Two consecutive notifications further apart than this get a time marker. */
export const GAP_MS = 10 * 60_000;

const upFirst = (s: string, lang: string) => (s ? s.charAt(0).toLocaleUpperCase(lang) + s.slice(1) : s);
const startOfDay = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();

/** A short label for one moment, relative to `now`, in `lang`. */
export function markerLabel(at: number, now = Date.now(), lang = currentLang()): string {
  const diff = now - at;
  const rtf = new Intl.RelativeTimeFormat(lang, { numeric: 'auto', style: 'short' });
  if (diff < 60_000) return upFirst(rtf.format(0, 'second'), lang); // also covers clocks slightly ahead
  if (diff < 3_600_000) return upFirst(rtf.format(-Math.round(diff / 60_000), 'minute'), lang);
  const when = new Date(at);
  const time = new Intl.DateTimeFormat(lang, { hour: 'numeric', minute: '2-digit' }).format(when);
  const days = Math.round((startOfDay(new Date(now)) - startOfDay(when)) / 86_400_000);
  if (days <= 0) return time;
  if (days === 1) return `${upFirst(rtf.format(-1, 'day'), lang)} ${time}`;
  const sameYear = when.getFullYear() === new Date(now).getFullYear();
  return new Intl.DateTimeFormat(lang, { month: 'short', day: 'numeric', ...(sameYear ? {} : { year: 'numeric' }), hour: 'numeric', minute: '2-digit' }).format(when);
}

/**
 * One entry per item of `ats` (timestamps, newest first): the marker label to print above it, or null when none is
 * wanted (not the first item, and within `gapMs` of the item before it).
 */
export function timelineMarkers(ats: readonly number[], now = Date.now(), lang = currentLang(), gapMs = GAP_MS): (string | null)[] {
  return ats.map((at, i) => (i === 0 || Math.abs(ats[i - 1] - at) > gapMs ? markerLabel(at, now, lang) : null));
}
