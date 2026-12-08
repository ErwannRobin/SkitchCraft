// The Linux download page (linux.html): picks the processor (from the address's ?arch=, else guessed from the
// browser), points every button to that processor's package (/download/linux… and /download/linux-arm64…,
// src/downloads.js), and shows the command to install each file, with its name from the update manifest. The page's
// own ?src= tag goes along to the downloads, so they are counted under it.
import { t } from './i18n.js';
import { archParam, fileName, guessArch, installCommand, linkFor, sourceTag } from './linux-pick.js';

const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

function render(arch, downloads) {
  for (const button of $$('[data-arch]')) button.setAttribute('aria-checked', String(button.dataset.arch === arch));
  const src = sourceTag(location.search);
  for (const section of $$('[data-format]')) {
    const format = section.dataset.format;
    const link = linkFor(format, arch);
    // Without the manifest (it could not be read), every link is offered: the server answers 404 for a missing one.
    const available = !downloads || typeof downloads[link] === 'string';
    const download = $('[data-download]', section);
    download.href = `/download/${link}?src=${encodeURIComponent(src)}`;
    download.hidden = !available;
    $('[data-missing]', section).hidden = available;
    $('[data-cmd]', section).textContent = installCommand(format, fileName(downloads, format, arch));
    $('.lx-cmd', section).hidden = !available;
  }
  const version = downloads?.[linkFor('appimage', arch)]?.split('/')[0];
  const versionLine = $('[data-version]');
  versionLine.hidden = !version;
  if (version) versionLine.textContent = t('Version {version}', { version });
}

async function readDownloads() {
  try {
    const res = await fetch('/download/latest.json', { cache: 'no-cache' });
    return res.ok ? (await res.json()).downloads ?? null : null;
  } catch {
    return null;
  }
}

if (typeof document !== 'undefined' && $('.linux-page')) {
  let arch = archParam(location.search);
  const downloadsRead = readDownloads();
  if (!arch) arch = await guessArch();
  render(arch, null);
  const downloads = await downloadsRead;
  render(arch, downloads);
  for (const button of $$('[data-arch]')) {
    button.addEventListener('click', () => {
      arch = button.dataset.arch;
      render(arch, downloads);
    });
  }

  // Each Copy button copies the command or the prompt of its box.
  for (const copy of $$('[data-copy]')) {
    const text = $('[data-copy-text]', copy.parentElement);
    copy.addEventListener('click', async () => {
      try {
        await navigator.clipboard.writeText(text.textContent);
        copy.textContent = t('Copied');
      } catch {
        // No clipboard (an insecure page, a refusal): select the text so that it can be copied by hand.
        getSelection()?.selectAllChildren(text);
      }
    });
  }
}
