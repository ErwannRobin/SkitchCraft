// The sign-in mails of SkitchCraft Cloud, in the layout of every mail (src/mail-layout.js, the 0.4d mock-up): the app's
// sign-in mail (src/account.js), with the secret code to type in the app and one button (issue #287, 3.7 and decision
// 22: the code is never in the subject nor in the preheader), and the library mail (src/library.js).
import { layout, part, direction } from "./mail-layout.js";

/**
 * The sign-in mail of the app (src/account.js): the secret `code` to type in the app, then `link` as the second way,
 * both for `minutes`; `device` (the system that asked) and `when` (the time of the request, as text) say who asked.
 */
export function signInMail({ t, lang = "en", link, code, device, when, minutes }) {
  const c = direction(lang);
  return layout({
    t, lang,
    label: `\u{1F512}\u00a0${t("Secure sign-in")}`,
    preheader: t("Your sign-in code works for {minutes} minutes. Never give it to anyone.", { minutes }),
    heading: t("Your sign-in code"),
    parts: [
      part.p(t("Type this code in SkitchCraft, on the device that asked:"), { muted: true }),
      part.code(t("Your verification code:"), code, t("Asked by SkitchCraft on {device}, {date}.", { device: device || "—", date: when }), c),
      part.note(t("Type this code only in SkitchCraft on your own device. Never give it to anyone, not even someone who says they work for SkitchCraft."), "warn", c),
      part.p(t("Or sign in with this button, on the same device:"), { muted: true, mb: 4 }),
    ],
    button: { label: t("Sign in to SkitchCraft"), link },
    reason: t("The code and the button work once, for {minutes} minutes. Didn’t ask to sign in? Ignore this mail: nobody can sign in without them.", { minutes }),
  });
}

/** The library mail (src/library.js): a link that opens the library in this browser, or, with no `link`, the news that no account uses the address. */
export function libraryMail({ t, lang = "en", link, minutes }) {
  const label = `\u{1F512}\u00a0${t("Secure sign-in")}`;
  if (!link) {
    const first = t("Someone asked to sign in to the SkitchCraft library with this address, but no SkitchCraft account uses it.");
    return layout({
      t, lang, label, preheader: first,
      heading: t("No SkitchCraft account uses this address"),
      parts: [
        part.p(first, { muted: true }),
        part.p(t("To make an account, open the Cloud library in the SkitchCraft app and sign in there. If you did not ask, ignore this e-mail."), { muted: true }),
      ],
    });
  }
  const intro = t("Click the button below to see your library in this browser.");
  return layout({
    t, lang, label, preheader: intro,
    heading: t("You requested to open your SkitchCraft library."),
    parts: [part.p(intro, { muted: true, mb: 4 })],
    button: { label: t("Open my library"), link },
    reason: `${t("Can only be used once.")} ${t("Expires in {minutes} minutes.", { minutes })} ${t("Didn’t request this sign-in?")} ${t("You can safely ignore this email. Your account won’t be accessed unless someone uses the sign-in link.")}`,
  });
}
