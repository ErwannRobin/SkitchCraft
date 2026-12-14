// "Send to" targets of the export sheet: copy, system share services, social sites, cloud folders.
import type { CloudFolder, ShareService } from '../lib/backend';
import { t } from '../i18n';
import { SOCIAL_MARKS } from './socialMarks';

export type SendGroup = 'copy' | 'system' | 'social' | 'cloud';
export interface SendTarget {
  /** 'link' | 'copy' | `system:${title}` | `social:${id}` | `cloud:${path}` */
  id: string; group: SendGroup; label: string;
  /** data: URL of the service's own icon, or null. */
  icon: string | null;
  /** Brand colour of the monogram badge shown when there is no icon. */
  tint?: string; monogram?: string;
  /** SVG path (24x24) of the brand mark, drawn white on the tint instead of the monogram. */
  mark?: string;
  /** Why it is unavailable (the tile is disabled and shows this as its tooltip). */
  reason?: string;
  /** Tooltip of an available tile (default: the label). */
  hint?: string;
}
export interface SocialSite { id: string; label: string; url: string; tint: string; monogram: string }

/** Compose / create pages. A site cannot take a file through a URL: the app copies the picture, then opens the page. */
export const SOCIAL: SocialSite[] = [
  { id: 'x', label: 'X', url: 'https://x.com/compose/post', tint: '#111111', monogram: 'X' },
  { id: 'facebook', label: 'Facebook', url: 'https://www.facebook.com/', tint: '#1877f2', monogram: 'f' },
  { id: 'instagram', label: 'Instagram', url: 'https://www.instagram.com/', tint: '#d6249f', monogram: 'Ig' },
  { id: 'linkedin', label: 'LinkedIn', url: 'https://www.linkedin.com/feed/?shareActive=true', tint: '#0a66c2', monogram: 'in' },
  { id: 'reddit', label: 'Reddit', url: 'https://www.reddit.com/submit?type=IMAGE', tint: '#ff4500', monogram: 'R' },
  { id: 'bluesky', label: 'Bluesky', url: 'https://bsky.app/intent/compose', tint: '#1185fe', monogram: 'Bs' },
  { id: 'threads', label: 'Threads', url: 'https://www.threads.net/intent/post', tint: '#1c1c1c', monogram: '@' },
  { id: 'whatsapp', label: 'WhatsApp', url: 'https://web.whatsapp.com/', tint: '#25a244', monogram: 'W' },
  { id: 'pinterest', label: 'Pinterest', url: 'https://www.pinterest.com/pin-creation-tool/', tint: '#e60023', monogram: 'P' },
];

const CLOUD_BADGE: Record<string, { tint: string; monogram: string }> = {
  icloud: { tint: '#3b82f6', monogram: 'iC' },
  dropbox: { tint: '#0061ff', monogram: 'Db' },
  gdrive: { tint: '#1fa463', monogram: 'GD' },
  onedrive: { tint: '#0f6cbd', monogram: 'OD' },
  box: { tint: '#0061d5', monogram: 'Bx' },
};
const NEUTRAL = '#6b7280';
const monogramOf = (s: string) => (s.trim().charAt(0) || '?').toUpperCase();

export function buildSendTargets(o: { canCopy: boolean | string; services: ShareService[]; clouds: CloudFolder[]; link?: boolean | string }): SendTarget[] {
  const out: SendTarget[] = [];
  // SkitchCraft Cloud: publish and copy a skitchcraft.com link (desktop only, absent in the browser build)
  if (o.link !== undefined && o.link !== false) {
    out.push({
      id: 'link', group: 'copy', label: t('Share link'), icon: null, hint: t('Publish on skitchcraft.com and copy the link'),
      ...(o.link === true ? {} : { reason: o.link }),
    });
  }
  out.push({
    id: 'copy', group: 'copy', label: t('Copy'), icon: null,
    ...(o.canCopy === true ? {} : { reason: typeof o.canCopy === 'string' ? o.canCopy : t('This cannot be copied') }),
  });
  const seen = new Set<string>();
  for (const s of o.services) {
    const key = s.title.trim().toLowerCase();
    if (!key || seen.has(key)) continue;
    seen.add(key);
    out.push({ id: `system:${s.title}`, group: 'system', label: s.title, icon: s.icon, tint: NEUTRAL, monogram: monogramOf(s.title) });
  }
  for (const site of SOCIAL) {
    if (seen.has(site.label.toLowerCase())) continue;
    out.push({
      id: `social:${site.id}`, group: 'social', label: site.label, icon: null, tint: site.tint, monogram: site.monogram, mark: SOCIAL_MARKS[site.id],
      hint: t('Copies the picture, then opens {site}: paste it into your post', { site: site.label }),
    });
  }
  const paths = new Set<string>();
  for (const c of o.clouds) {
    if (paths.has(c.path)) continue;
    paths.add(c.path);
    const b = CLOUD_BADGE[c.id] ?? { tint: NEUTRAL, monogram: monogramOf(c.name) };
    out.push({ id: `cloud:${c.path}`, group: 'cloud', label: c.name, icon: c.icon, tint: b.tint, monogram: b.monogram, hint: c.path });
  }
  return out;
}

export type ParsedSendId = { kind: 'link' } | { kind: 'copy' } | { kind: 'system'; title: string } | { kind: 'social'; site: SocialSite } | { kind: 'cloud'; path: string };

export function parseSendId(id: string): ParsedSendId | null {
  if (id === 'link') return { kind: 'link' };
  if (id === 'copy') return { kind: 'copy' };
  if (id.startsWith('system:')) { const title = id.slice(7); return title ? { kind: 'system', title } : null; }
  if (id.startsWith('social:')) { const site = SOCIAL.find((s) => s.id === id.slice(7)); return site ? { kind: 'social', site } : null; }
  if (id.startsWith('cloud:')) { const path = id.slice(6); return path ? { kind: 'cloud', path } : null; }
  return null;
}
