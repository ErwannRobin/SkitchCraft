// Pure formatting for the inspector. No React, no backend.
import type { ImageMetadata } from '../lib/types';

const num = (n: number, digits = 1): string => String(Number(n.toFixed(digits)));

/** "1/125 s · f/2.8 · ISO 100 · 50 mm (75 mm eq.)"; parts that are missing are skipped. */
export function cameraSummary(m: ImageMetadata): string {
  const parts: string[] = [];
  if (m.exposureTime) parts.push(m.exposureTime);
  if (m.fNumber != null) parts.push(`f/${num(m.fNumber)}`);
  if (m.iso != null) parts.push(`ISO ${m.iso}`);
  if (m.focalLengthMm != null) {
    const eq = m.focalLength35mm != null && Math.round(m.focalLength35mm) !== Math.round(m.focalLengthMm) ? ` (${m.focalLength35mm} mm eq.)` : '';
    parts.push(`${num(m.focalLengthMm)} mm${eq}`);
  } else if (m.focalLength35mm != null) parts.push(`${m.focalLength35mm} mm eq.`);
  return parts.join(' · ');
}

/** "Mockon M-1": the make is dropped from the model when the model already starts with it. */
export function cameraName(m: ImageMetadata): string {
  const make = m.cameraMake?.trim() ?? ''; const model = m.cameraModel?.trim() ?? '';
  if (make && model) return model.toLowerCase().startsWith(make.toLowerCase()) ? model : `${make} ${model}`;
  return model || make;
}

/** "14 Jul 2026, 18:32 (+02:00)" from an ISO 8601 local time; the wall-clock time is shown as recorded (no time zone shift). Unparsable text is returned as is. */
export function formatDateTaken(iso: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})(?::\d{2}(?:\.\d+)?)?\s*(Z|[+-]\d{2}:?\d{2})?$/.exec(iso.trim());
  if (!m) return iso;
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const mon = months[Number(m[2]) - 1]; if (!mon) return iso;
  let off = '';
  if (m[6]) off = m[6] === 'Z' ? ' (UTC)' : ` (${m[6].length === 5 ? `${m[6].slice(0, 3)}:${m[6].slice(3)}` : m[6]})`;
  return `${Number(m[3])} ${mon} ${m[1]}, ${m[4]}:${m[5]}${off}`;
}

/** "48.8584° N, 2.2945° E" */
export function formatCoordinates(g: { latitude: number; longitude: number }): string {
  const lat = `${Math.abs(g.latitude).toFixed(4)}° ${g.latitude >= 0 ? 'N' : 'S'}`;
  const lon = `${Math.abs(g.longitude).toFixed(4)}° ${g.longitude >= 0 ? 'E' : 'W'}`;
  return `${lat}, ${lon}`;
}

/** Rows of the "details" list beyond the camera summary; only fields that exist. */
export function detailRows(m: ImageMetadata): [string, string][] {
  const rows: [string, string | null][] = [
    ['Lens', m.lens],
    ['Exposure bias', m.exposureBiasEv != null ? `${m.exposureBiasEv > 0 ? '+' : ''}${num(m.exposureBiasEv, 2)} EV` : null],
    ['Flash', m.flash], ['White balance', m.whiteBalance],
    ['Resolution', m.dpi ? `${num(m.dpi[0], 0)} × ${num(m.dpi[1], 0)} dpi` : null],
    ['Software', m.software], ['Artist', m.artist], ['Copyright', m.copyright], ['Description', m.description],
  ];
  return rows.filter((r): r is [string, string] => !!r[1]);
}

/** True when the file has nothing to show (no curated field, no GPS, no entries). */
export function isEmptyMetadata(m: ImageMetadata): boolean {
  return !cameraName(m) && !cameraSummary(m) && !m.dateTaken && !m.gps && detailRows(m).length === 0 && m.entries.length === 0;
}

/** Entries grouped by their group name, in first-seen order. */
export function groupEntries(entries: ImageMetadata['entries']): { group: string; rows: { tag: string; value: string }[] }[] {
  const out = new Map<string, { tag: string; value: string }[]>();
  for (const e of entries) { const l = out.get(e.group); if (l) l.push({ tag: e.tag, value: e.value }); else out.set(e.group, [{ tag: e.tag, value: e.value }]); }
  return [...out].map(([group, rows]) => ({ group, rows }));
}

export function formatFileSize(n: number): string {
  if (!Number.isFinite(n) || n < 0) return '';
  if (n < 1024) return `${n} B`;
  const u = ['KB', 'MB', 'GB', 'TB']; let v = n / 1024, i = 0;
  while (v >= 1024 && i < u.length - 1) { v /= 1024; i++; }
  return `${v >= 100 ? v.toFixed(0) : v.toFixed(1)} ${u[i]}`;
}

export function formatModified(ms: number): string {
  if (!Number.isFinite(ms) || ms <= 0) return '';
  return new Date(ms).toLocaleString(undefined, { year: 'numeric', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
}

/** Rows of the GPS group (or tags named GPS…): hidden until the user reveals the location. */
export const isGpsEntry = (e: { group: string; tag: string }): boolean => /^gps$/i.test(e.group) || /^gps/i.test(e.tag);
export function splitGpsEntries(entries: ImageMetadata['entries']): { gps: ImageMetadata['entries']; rest: ImageMetadata['entries'] } {
  return { gps: entries.filter(isGpsEntry), rest: entries.filter((e) => !isGpsEntry(e)) };
}
/** The file records a location (curated GPS or any GPS row). */
export const hasLocation = (m: ImageMetadata): boolean => !!m.gps || m.entries.some(isGpsEntry);
