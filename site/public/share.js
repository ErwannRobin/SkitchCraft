// The share page of a published picture (src/share-public.js): its texts in the visitor's language (the page is
// written in English, with <html lang> set from Accept-Language), and the copy buttons, which need a script.
import { key, t } from './i18n.js';

// The texts of the pages written by the Worker (src/account.js, src/library.js), so that scripts/i18n.mjs asks every
// language for them. The share page's own texts are in share-texts.js.
export const TEXTS = [
  key('Copied'),
  // The sign-in page and e-mail of SkitchCraft Cloud accounts (src/account.js: the e-mail is translated on the server).
  key('Sign in to SkitchCraft'), key('Sign in to SkitchCraft on {device}'),
  // The sign-in e-mail itself (src/sign-in-mail.js).
  key('Secure sign-in'), key('Hi,'), key('Your verification code:'),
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
  key('You are signed in'), key('You can go back to SkitchCraft.'), key('This link no longer works'),
  key('Open my library'), key('Your shared pictures, from any browser.'),
  // The return from a payment (/account/done, /account/cancelled), written by the Worker.
  key('No payment was made'), key('You left the payment page. Nothing changed: you are still on the Free plan.'),
  key('Back to SkitchCraft'), key('SkitchCraft did not open? Switch to it yourself: it shows your plan by itself within a minute. You can close this tab.'),
  key('{storage} of storage'), key('You are on {plan}'), key('Stripe sends the receipts by e-mail. Manage the subscription from your library or the app.'),
  key('Thank you'), key('If you paid, your plan is being updated. It usually takes a few seconds, and SkitchCraft shows it by itself.'),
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
