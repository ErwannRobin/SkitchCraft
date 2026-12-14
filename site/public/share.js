// The share page of a published picture (src/share-public.js): its texts in the visitor's language (the page is
// written in English, with <html lang> set from Accept-Language), and the copy buttons, which need a script.
import { key, t } from './i18n.js';

// The texts of the page (src/share-public.js), so that scripts/i18n.mjs asks every language for them.
export const TEXTS = [
  key('Copy link'), key('Copy raw link'), key('Copy Markdown'), key('Copy HTML'), key('Download'), key('Raw file'),
  key('Embed'), key('Markdown'), key('HTML'), key('Command line'),
  key('Made with SkitchCraft, free screenshot annotation for macOS, Windows and Linux.'), key('Get SkitchCraft'),
  key('Anyone with the link can see this picture.'), key('Report this picture'), key('Reason'), key('Illegal content'),
  key('Harassment or abuse'), key('Personal information'), key('Copyright'), key('Spam or scam'), key('Other'),
  key('Details (optional)'), key('Your e-mail (optional)'), key('Send report'), key('This picture is no longer available'),
  key('Its owner deleted it, or it expired after a year without views, or it was removed.'),
  key('Pictures shared from this device are only visible to people who have their link.'), key('Copied'),
];

for (const el of document.querySelectorAll('[data-t]')) el.textContent = t(el.textContent.trim());

for (const button of document.querySelectorAll('[data-copy]')) {
  button.hidden = false;
  const label = button.textContent;
  button.addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(button.dataset.copy);
      button.textContent = t('Copied');
      button.dataset.done = '';
      setTimeout(() => { button.textContent = label; delete button.dataset.done; }, 1600);
    } catch {
      // No clipboard (an old browser, a denied permission): the Embed section has the same texts to select.
      document.querySelector('.sc-embed')?.setAttribute('open', '');
    }
  });
}
