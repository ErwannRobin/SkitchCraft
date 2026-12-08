// What the Linux download page (linux.html, linux.js) decides, apart from the page: which link and file each package
// and processor has, the processor asked for or guessed, and the command that installs a file. No DOM, no
// translations: src/linux-pick.test.js tests it in Node.

/** The download link of each package, for x86_64; ARM64 adds -arm64 after "linux" (scripts/release/manifest.mjs). */
export const LINKS = { appimage: 'linux', deb: 'linux-deb', rpm: 'linux-rpm', flatpak: 'linux-flatpak' };
export const linkFor = (format, arch) => (arch === 'aarch64' ? LINKS[format].replace('linux', 'linux-arm64') : LINKS[format]);

/** The processor an address asks for (?arch=), or null. */
export function archParam(search) {
  const value = new URLSearchParams(search).get('arch')?.toLowerCase();
  if (value === 'aarch64' || value === 'arm64') return 'aarch64';
  if (value === 'x86_64' || value === 'amd64' || value === 'x64') return 'x86_64';
  return null;
}

/**
 * The processor, guessed from the browser: Chromium tells it through its client hints, Firefox in its user agent.
 * Chromium's user agent says "Linux x86_64" on every Linux computer, so it is only the last resort.
 */
export async function guessArch(nav = navigator) {
  try {
    const hints = await nav.userAgentData?.getHighEntropyValues?.(['architecture', 'bitness']);
    if (hints?.architecture === 'arm' && hints.bitness === '64') return 'aarch64';
    if (hints?.architecture === 'x86') return 'x86_64';
  } catch { /* no hints */ }
  return /\b(aarch64|arm64|armv8)/i.test(nav.userAgent ?? '') ? 'aarch64' : 'x86_64';
}

/** The tag the downloads are counted under: the page's own ?src= (src/shared.js sanitizeTag keeps the same), or linux-page. */
export function sourceTag(search) {
  const src = new URLSearchParams(search).get('src') ?? '';
  return /^[\w-]{1,32}$/.test(src) ? src : 'linux-page';
}

/** The command that installs (or starts) a downloaded package, given its file name. */
export function installCommand(format, file) {
  switch (format) {
    case 'appimage': return `chmod +x ${file}\n./${file}`;
    case 'deb': return `sudo apt install ./${file}`;
    case 'rpm': return `sudo dnf install ./${file}`;
    case 'flatpak': return `flatpak install --user ${file}`;
    default: return '';
  }
}

/** The file name the manifest's link leads to (`<version>/<file>`), or a pattern when the manifest is not known. */
export function fileName(downloads, format, arch) {
  const path = downloads?.[linkFor(format, arch)];
  if (typeof path === 'string' && path.includes('/')) return path.slice(path.indexOf('/') + 1);
  const pattern = { appimage: 'SkitchCraft_*.AppImage', deb: 'SkitchCraft_*.deb', rpm: 'SkitchCraft-*.rpm', flatpak: 'SkitchCraft_*.flatpak' };
  return pattern[format];
}
