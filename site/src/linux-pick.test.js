// The Linux download page's choices (public/linux-pick.js) and the install script (public/install.sh), which make the
// same choice from the other side: each package and processor leads to the download link src/downloads.js serves.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { chmodSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { archParam, fileName, guessArch, installCommand, LINKS, linkFor, sourceTag } from '../public/linux-pick.js';
import { PLATFORM_LINKS } from './downloads.js';

const SCRIPT = fileURLToPath(new URL('../public/install.sh', import.meta.url));

test('every package and processor has a download link the site serves', () => {
  for (const format of Object.keys(LINKS)) {
    for (const arch of ['x86_64', 'aarch64']) assert.ok(PLATFORM_LINKS.has(linkFor(format, arch)), `${format} ${arch}`);
  }
  assert.equal(linkFor('appimage', 'aarch64'), 'linux-arm64');
  assert.equal(linkFor('deb', 'aarch64'), 'linux-arm64-deb');
  assert.equal(linkFor('rpm', 'x86_64'), 'linux-rpm');
});

test('the address can ask for a processor', () => {
  assert.equal(archParam('?arch=arm64'), 'aarch64');
  assert.equal(archParam('?arch=AARCH64'), 'aarch64');
  assert.equal(archParam('?arch=amd64'), 'x86_64');
  assert.equal(archParam('?arch=riscv64'), null);
  assert.equal(archParam(''), null);
});

test('the processor is guessed from the client hints, then the user agent', async () => {
  const hints = (architecture, bitness = '64') => ({ getHighEntropyValues: async () => ({ architecture, bitness }) });
  assert.equal(await guessArch({ userAgentData: hints('arm'), userAgent: 'X11; Linux x86_64' }), 'aarch64');
  assert.equal(await guessArch({ userAgentData: hints('x86'), userAgent: '' }), 'x86_64');
  assert.equal(await guessArch({ userAgentData: hints('arm', '32'), userAgent: 'X11; Linux x86_64' }), 'x86_64');
  assert.equal(await guessArch({ userAgent: 'Mozilla/5.0 (X11; Linux aarch64; rv:140.0) Gecko/20100101 Firefox/140.0' }), 'aarch64');
  assert.equal(await guessArch({ userAgent: 'Mozilla/5.0 (X11; Linux x86_64)' }), 'x86_64');
  assert.equal(await guessArch({ userAgentData: { getHighEntropyValues: async () => { throw new Error('no'); } }, userAgent: 'Linux aarch64' }), 'aarch64');
});

test('the downloads keep the page tag, or are counted as from the page', () => {
  assert.equal(sourceTag('?src=newsletter'), 'newsletter');
  assert.equal(sourceTag('?src=<script>'), 'linux-page');
  assert.equal(sourceTag(''), 'linux-page');
});

test('each package has its file name and install command', () => {
  const downloads = { 'linux-arm64-deb': '0.1.5/SkitchCraft_0.1.5_arm64.deb', linux: '0.1.5/SkitchCraft_0.1.5_amd64.AppImage' };
  assert.equal(fileName(downloads, 'deb', 'aarch64'), 'SkitchCraft_0.1.5_arm64.deb');
  assert.equal(fileName(downloads, 'rpm', 'aarch64'), 'SkitchCraft-*.rpm');
  assert.equal(fileName(null, 'appimage', 'x86_64'), 'SkitchCraft_*.AppImage');
  assert.equal(installCommand('deb', 'a.deb'), 'sudo apt install ./a.deb');
  assert.equal(installCommand('rpm', 'a.rpm'), 'sudo dnf install ./a.rpm');
  assert.equal(installCommand('flatpak', 'a.flatpak'), 'flatpak install --user a.flatpak');
  assert.equal(installCommand('appimage', 'a.AppImage'), 'chmod +x a.AppImage\n./a.AppImage');
});

// The install script, run with --dry-run on a made-up system: a folder of stand-in commands is its whole PATH.
function dryRun({ machine = 'x86_64', system = 'Linux', tools = [], args = [] }) {
  const bin = mkdtempSync(join(tmpdir(), 'sc-install-'));
  const stub = (name, body) => {
    writeFileSync(join(bin, name), `#!/bin/sh\n${body}\n`);
    chmodSync(join(bin, name), 0o755);
  };
  stub('uname', `[ "$1" = -m ] && echo ${machine} || echo ${system}`);
  for (const tool of tools) stub(tool, 'exit 0');
  return spawnSync('/bin/sh', [SCRIPT, '--dry-run', ...args], { env: { PATH: bin }, encoding: 'utf8' });
}

test('the install script picks the package of the system and the processor', () => {
  const pick = (options) => {
    const run = dryRun(options);
    assert.equal(run.status, 0, run.stderr);
    return run.stdout.match(/\/download\/(\S+)\)/)[1];
  };
  assert.equal(pick({ tools: ['apt-get', 'dpkg'] }), 'linux-deb');
  assert.equal(pick({ machine: 'aarch64', tools: ['apt-get', 'dpkg'] }), 'linux-arm64-deb');
  assert.equal(pick({ tools: ['rpm', 'dnf'] }), 'linux-rpm');
  assert.equal(pick({ machine: 'arm64', tools: ['rpm', 'zypper'] }), 'linux-arm64-rpm');
  // rpm alone (on a Debian system, say) is no rpm system
  assert.equal(pick({ tools: ['rpm'] }), 'linux');
  assert.equal(pick({ machine: 'aarch64' }), 'linux-arm64');
  assert.equal(pick({ tools: ['apt-get', 'dpkg'], args: ['--appimage'] }), 'linux');
  assert.equal(pick({ machine: 'aarch64', args: ['--flatpak'] }), 'linux-arm64-flatpak');
});

test('the install script refuses other processors, other systems and unknown options', () => {
  assert.match(dryRun({ machine: 'riscv64' }).stderr, /x86_64 and ARM64 \(aarch64\) computers, not riscv64/);
  assert.match(dryRun({ system: 'Darwin' }).stderr, /for Linux/);
  const bad = dryRun({ args: ['--snap'] });
  assert.equal(bad.status, 2);
  assert.match(bad.stderr, /usage/);
});

test('the install script is plain POSIX sh', () => {
  // dash, when the system has it, is stricter than bash's sh
  for (const shell of ['/bin/sh', '/bin/dash']) {
    try { execFileSync(shell, ['-n', SCRIPT]); } catch (e) { if (e.code !== 'ENOENT') throw e; }
  }
});
