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
  // The sign-in page and e-mail of SkitchCraft Cloud accounts (src/account.js: the e-mail is translated on the server).
  key('Sign in to SkitchCraft'), key('Sign in to SkitchCraft on {device}'),
  // The sign-in e-mail itself (src/sign-in-mail.js).
  key('Secure sign-in'), key('Hi,'), key('You requested to sign in to SkitchCraft.'),
  key('Click the button below to securely access your account.'), key('Your verification code:'),
  key('Before continuing, make sure the code displayed on the sign-in page matches this one.'), key('This link:'),
  key('Can only be used once.'), key('Expires in {minutes} minutes.'), key('Didn’t request this sign-in?'),
  key('You can safely ignore this email. Your account won’t be accessed unless someone uses the sign-in link.'),
  key('If the button does not work, copy this link into your browser:'), key('Thanks,'), key('The SkitchCraft Team'),
  key('Sign in'), key('Account:'), key('Check that the app shows this code:'),
  key('If the codes differ, or if you did not ask to sign in, close this page.'), key('You are signed in'),
  key('You can go back to SkitchCraft.'), key('This link no longer works'),
  key('It was already used, or it is older than 30 minutes. Ask for a new one in the app.'), key('All set'),
  key('You can go back to SkitchCraft. Your plan shows in Shared links once the payment is confirmed.'),
  key('Open my library'), key('Your shared pictures, from any browser.'), key('Payment cancelled'),
  key('Nothing was charged. You can go back to SkitchCraft and try again at any time.'),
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
