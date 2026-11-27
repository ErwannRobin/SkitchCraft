// The build date and commit, for vite.config.ts `define` (read by src/lib/buildInfo.ts). Plain JS: the app's
// TypeScript setup has no Node types. The commit is empty outside a git checkout.
import { execSync } from 'node:child_process';

const git = (args) => {
  try {
    return execSync(`git ${args}`, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
  } catch {
    return '';
  }
};

export function buildInfo(now = new Date()) {
  const commit = git('rev-parse --short HEAD');
  const dirty = commit && git('status --porcelain --untracked-files=no') ? '-dirty' : '';
  return { __BUILD_DATE__: JSON.stringify(now.toISOString()), __BUILD_COMMIT__: JSON.stringify(commit + dirty) };
}
