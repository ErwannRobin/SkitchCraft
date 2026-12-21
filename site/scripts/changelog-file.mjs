// Writes public/changelog-preview.json: the releases and the open ideas that /changelog shows on a pull request preview
// (src/changelog.js, PREVIEW_FILE), whose Worker can read neither. Run by .github/workflows/preview-site.yml, with
// GITHUB_TOKEN to read the public issues.
import { writeFile } from 'node:fs/promises';
import { fetchIssues, shownReleases } from '../src/changelog.js';

const RELEASES = 'https://skitchcraft.com/download/releases.json';

async function fetchPublished() {
  const res = await fetch(RELEASES, { signal: AbortSignal.timeout(10_000) });
  if (!res.ok) throw new Error(`${RELEASES} answered ${res.status}`);
  return shownReleases((await res.json()).releases);
}

const [issues, releases] = await Promise.allSettled([fetchIssues(process.env), fetchPublished()]);
for (const r of [issues, releases]) if (r.status === 'rejected') console.error(r.reason.message);
await writeFile(new URL('../public/changelog-preview.json', import.meta.url), JSON.stringify({ issues: issues.value ?? null, releases: releases.value ?? null }));
console.log(`Wrote ${issues.value?.length ?? 'no'} ideas and ${releases.value?.length ?? 'no'} releases.`);
