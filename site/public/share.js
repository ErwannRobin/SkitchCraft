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
  key('Secure sign-in'), key('Hi,'), key('Your verification code:'), key('This link:'),
  key('Your sign-in code works for {minutes} minutes. Never give it to anyone.'), key('Your sign-in code'),
  key('Type this code in SkitchCraft, on the device that asked:'), key('Asked by SkitchCraft on {device}, {date}.'),
  key('Type this code only in SkitchCraft on your own device. Never give it to anyone, not even someone who says they work for SkitchCraft.'),
  key('Or sign in with this button, on the same device:'),
  key('The code and the button work once, for {minutes} minutes. Didn’t ask to sign in? Ignore this mail: nobody can sign in without them.'),
  key('Can only be used once.'), key('Expires in {minutes} minutes.'), key('Didn’t request this sign-in?'),
  key('You can safely ignore this email. Your account won’t be accessed unless someone uses the sign-in link.'),
  key('If the button does not work, copy this link into your browser:'), key('Thanks,'), key('The SkitchCraft Team'),
  key('Sign in'), key('Account:'), key('Sign in on this device?'),
  key('A device asked to sign in to your SkitchCraft account. Check that it is yours.'), key('Device'), key('Asked'),
  key('SkitchCraft on {device}'),
  key('Only confirm if you asked for this yourself, a moment ago. Nobody from SkitchCraft will ever ask you to.'),
  key('Yes, sign in'), key('No, this was not me'), key('Nobody was signed in'),
  key('The request was cancelled and the device stays signed out. Your account is safe: there is nothing else to do.'),
  key('You are signed in'), key('You can go back to SkitchCraft.'), key('This link no longer works'), key('All set'),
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
