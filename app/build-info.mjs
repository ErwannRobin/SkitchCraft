// The build date and commit, for vite.config.ts `define` (read by src/lib/buildInfo.ts), and whether the build offers
// SkitchCraft Cloud (src/lib/cloudSwitch.ts). Plain JS: the app's TypeScript setup has no Node types. The commit is
// empty outside a git checkout.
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

/** Whether a build offers SkitchCraft Cloud when SKITCHCRAFT_CLOUD is neither 1 nor 0 (same as CLOUD_DEFAULT in
 * src-tauri/src/cloud_switch.rs). */
export const CLOUD_DEFAULT = false;

/** SkitchCraft Cloud: SKITCHCRAFT_CLOUD=1 turns it on, 0 off, else CLOUD_DEFAULT (the Rust side reads it too). */
export function cloudSwitch(env = process.env, fallback = CLOUD_DEFAULT) {
  const v = env.SKITCHCRAFT_CLOUD;
  return { __CLOUD__: JSON.stringify(v === '1' ? true : v === '0' ? false : fallback) };
}
