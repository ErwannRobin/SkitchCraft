// One-time migration of the old localStorage recents (`skitch.recentFiles`) into the application database.
import type { Backend } from '../lib/backend';

export const LEGACY_RECENTS_KEY = 'skitch.recentFiles';

interface KeyValueStore { getItem(k: string): string | null; removeItem(k: string): void }

/** Reads the legacy list (newest first), or [] when absent or malformed. */
export function readLegacyRecents(store: KeyValueStore): string[] {
  try {
    const raw = store.getItem(LEGACY_RECENTS_KEY);
    if (raw == null) return [];
    const v: unknown = JSON.parse(raw);
    return Array.isArray(v) ? v.filter((s): s is string => typeof s === 'string' && s.length > 0) : [];
  } catch { return []; }
}

/**
 * Adds the legacy recents oldest first (so the newest ends up on top), then removes the key. Resolves to how many were
 * migrated. When any add fails the key stays and the migration is retried on the next start.
 */
export async function migrateLegacyRecents(backend: Pick<Backend, 'recentAdd'>, store: KeyValueStore): Promise<number> {
  const paths = readLegacyRecents(store);
  try {
    for (const p of [...paths].reverse()) await backend.recentAdd(p);
    store.removeItem(LEGACY_RECENTS_KEY);
    return paths.length;
  } catch { return 0; }
}
