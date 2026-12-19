// The e-mails of SkitchCraft Cloud: the sign-in mail (src/account.js), with the secret code to type in the app and one
// button (issue #287, 3.7 and decision 22: the code is never in the subject nor in the preheader), and the library mail (src/library.js). One branded layout. Built for e-mail clients: tables for layout, inline styles, a hosted logo (clients block data: images),
// and a plain-text version with the same content.
import { escapeHtml } from "./share-public.js";
import { RTL } from "../public/locales/index.js";

const LOGO = "https://skitchcraft.com/img/icon.png";
const SITE = "https://skitchcraft.com";
const BUTTON = "#d11f5a"; // the call to action: the site's pink buttons (--pink-deep), white text stays readable
const PINK = "#f0326e"; // the brand (the logo, the site)
const INK = "#1d1d1f";
const MUTED = "#6e6e73";
const RULE = "#e5e5ea";
const FONT = "-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif";
const MONO = "ui-monospace,SFMono-Regular,Menlo,Consolas,'Liberation Mono',monospace";

const e = escapeHtml;
const p = (text, style = "") => `<p style="margin:0 0 16px;font:16px/1.6 ${FONT};color:${INK};${style}">${e(text)}</p>`;

/** The texts every mail shares, translated with `t`. */
function common(t, minutes) {
  return {
    label: t("Secure sign-in"),
    hello: t("Hi,"),
    linkTitle: t("This link:"),
    once: t("Can only be used once."),
    expires: t("Expires in {minutes} minutes.", { minutes }),
    notYou: t("Didn’t request this sign-in?"),
    ignore: t("You can safely ignore this email. Your account won’t be accessed unless someone uses the sign-in link."),
    fallback: t("If the button does not work, copy this link into your browser:"),
    thanks: t("Thanks,"),
    team: t("The SkitchCraft Team"),
  };
}

/**
 * A branded mail, as HTML and plain text. `heading` and `intro` open it; `button` ({ label, link, intro? }) is the call
 * to action; `code` ({ label, value, caption, warning }) a code to type, before the button; `minutes` adds what the link
 * does and what to do when you did not ask, unless `reason` says it in one paragraph; `notes` are plain paragraphs in
 * place of that. `preheader`: the line mail clients show after the subject (never a code).
 */
function layout({ t, lang = "en", heading, intro, button, code, minutes, reason, preheader: pre, notes = [] }) {
  const x = common(t, minutes);
  const dir = RTL.has(lang) ? "rtl" : "ltr";
  const align = dir === "rtl" ? "right" : "left";
  const link = button?.link;
  const parts = [p(x.hello), `<h1 style="margin:0 0 8px;font:600 22px/1.35 ${FONT};color:${INK};letter-spacing:-.3px">${e(heading)}</h1>`];
  if (intro) parts.push(p(intro, `color:${MUTED};margin-bottom:${code ? 12 : 28}px`));
  if (code) {
    parts.push(`<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:0 0 12px"><tr>
      <td style="background:#f4f4f6;border-radius:10px;padding:18px 20px" align="${align}">
        <div style="font:500 13px/1.4 ${FONT};color:${MUTED};margin:0 0 6px">${e(code.label)}</div>
        <div dir="ltr" style="font:700 32px/1.2 ${MONO};color:${INK};letter-spacing:8px">${e(code.value)}</div>
      </td>
    </tr></table>`, p(code.caption, `font-size:14px;color:${MUTED};margin-bottom:16px`),
    `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:0 0 28px"><tr>
      <td style="border-${align}:3px solid ${BUTTON};background:#fff4f7;border-radius:6px;padding:12px 16px" align="${align}">
        <p style="margin:0;font:600 14px/1.6 ${FONT};color:${INK}">${e(code.warning)}</p>
      </td>
    </tr></table>`);
  }
  if (button?.intro) parts.push(p(button.intro, `color:${MUTED};margin-bottom:8px`));
  if (button) {
    parts.push(`<table role="presentation" class="sc-btn" cellpadding="0" cellspacing="0" border="0" style="margin:0 0 32px"><tr>
      <td align="center" bgcolor="${BUTTON}" style="border-radius:8px">
        <a href="${e(link)}" target="_blank" style="display:inline-block;padding:14px 28px;font:600 16px/1.2 ${FONT};color:#ffffff;text-decoration:none;border-radius:8px;background:${BUTTON}">${e(button.label)}</a>
      </td>
    </tr></table>`);
  }
  if (reason) parts.push(p(reason, `font-size:14px;color:${MUTED};margin-bottom:24px`));
  else if (link) {
    parts.push(`<p style="margin:0 0 6px;font:600 14px/1.6 ${FONT};color:${INK}">${e(x.linkTitle)}</p>
    <ul style="margin:0 0 28px;padding:0 20px;font:14px/1.7 ${FONT};color:${MUTED}">
      <li>${e(x.once)}</li>
      <li>${e(x.expires)}</li>
    </ul>`);
  }
  for (const note of notes) parts.push(p(note, `color:${MUTED}`));
  parts.push(`<div style="border-top:1px solid ${RULE};padding-top:24px">
      ${link && !reason ? `<p style="margin:0 0 4px;font:600 14px/1.6 ${FONT};color:${INK}">${e(x.notYou)}</p>
      ${p(x.ignore, `font-size:14px;color:${MUTED};margin-bottom:24px`)}` : ""}
      ${p(x.thanks, "margin-bottom:0")}
      ${p(x.team, "margin-bottom:0;font-weight:600")}
    </div>`);
  const preheader = pre ?? intro ?? notes[0] ?? "";
  const html = `<!doctype html>
<html lang="${e(lang)}" dir="${dir}" xmlns="http://www.w3.org/1999/xhtml">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="color-scheme" content="light">
<meta name="supported-color-schemes" content="light">
<title>${e(heading)}</title>
<style>
  @media (max-width: 600px) {
    .sc-pad { padding: 28px 22px !important; }
    .sc-outer { padding: 16px 8px !important; }
    .sc-btn a { display: block !important; }
  }
</style>
</head>
<body style="margin:0;padding:0;background:#f4f4f6;-webkit-text-size-adjust:100%">
<div style="display:none;max-height:0;overflow:hidden;opacity:0;color:transparent">${e(preheader)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:#f4f4f6">
<tr><td class="sc-outer" align="center" style="padding:40px 16px">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:520px">
  <tr><td style="padding:0 4px 20px" align="${align}">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr>
      <td align="${align}" style="vertical-align:middle">
        <a href="${SITE}" style="text-decoration:none;color:${INK};font:600 18px/1 ${FONT}">
          <img src="${LOGO}" width="32" height="32" alt="" style="vertical-align:middle;border:0;border-radius:8px">
          <span style="vertical-align:middle;padding:0 8px;letter-spacing:-.2px">SkitchCraft</span>
        </a>
      </td>
      <td align="${dir === "rtl" ? "left" : "right"}" style="vertical-align:middle;font:500 12px/1 ${FONT};color:${MUTED};white-space:nowrap">
        &#128274;&nbsp;${e(x.label)}
      </td>
    </tr></table>
  </td></tr>
  <tr><td class="sc-pad" align="${align}" style="background:#ffffff;border:1px solid ${RULE};border-top:3px solid ${PINK};border-radius:12px;padding:40px 40px 32px">
    ${parts.join("\n    ")}
  </td></tr>
  <tr><td align="${align}" style="padding:20px 4px 0;font:12px/1.6 ${FONT};color:${MUTED}">
    ${link ? `<p style="margin:0 0 8px">${e(x.fallback)}<br><a href="${e(link)}" style="color:${MUTED};word-break:break-all">${e(link)}</a></p>` : ""}
    <p style="margin:0"><a href="${SITE}" style="color:${MUTED};text-decoration:none">skitchcraft.com</a></p>
  </td></tr>
  </table>
</td></tr>
</table>
</body>
</html>`;
  const text = [
    x.hello,
    intro ? `${heading}\n${intro}` : heading,
    code && `${code.label} ${code.value}\n${code.caption}\n\n${code.warning}`,
    button && `${button.intro ? `${button.intro}\n` : ""}${button.label}:\n${link}`,
    reason,
    link && !reason && `${x.linkTitle}\n- ${x.once}\n- ${x.expires}`,
    ...notes,
    link && !reason && `${x.notYou}\n${x.ignore}`,
    `${x.thanks}\n${x.team}\n${SITE}`,
  ].filter(Boolean).join("\n\n");
  return { html, text: `${text}\n` };
}

/**
 * The sign-in mail of the app (src/account.js): the secret `code` to type in the app, then `link` as the second way,
 * both for `minutes`; `device` (the system that asked) and `when` (the time of the request, as text) say who asked.
 */
export function signInMail({ t, lang, link, code, device, when, minutes }) {
  return layout({
    t, lang, minutes,
    preheader: t("Your sign-in code works for {minutes} minutes. Never give it to anyone.", { minutes }),
    heading: t("Your sign-in code"),
    intro: t("Type this code in SkitchCraft, on the device that asked:"),
    code: {
      label: t("Your verification code:"),
      value: code,
      caption: t("Asked by SkitchCraft on {device}, {date}.", { device: device || "—", date: when }),
      warning: t("Type this code only in SkitchCraft on your own device. Never give it to anyone, not even someone who says they work for SkitchCraft."),
    },
    button: { label: t("Sign in to SkitchCraft"), link, intro: t("Or sign in with this button, on the same device:") },
    reason: t("The code and the button work once, for {minutes} minutes. Didn’t ask to sign in? Ignore this mail: nobody can sign in without them.", { minutes }),
  });
}

/** The library mail (src/library.js): a link that opens the library in this browser, or, with no `link`, the news that no account uses the address. */
export function libraryMail({ t, lang, link, minutes }) {
  if (!link) {
    return layout({
      t, lang,
      heading: t("No SkitchCraft account uses this address"),
      notes: [
        t("Someone asked to sign in to the SkitchCraft library with this address, but no SkitchCraft account uses it."),
        t("To make an account, open Shared links in the SkitchCraft app and sign in there. If you did not ask, ignore this e-mail."),
      ],
    });
  }
  return layout({
    t, lang, minutes,
    heading: t("You requested to open your SkitchCraft library."),
    intro: t("Click the button below to see your library in this browser."),
    button: { label: t("Open my library"), link },
  });
}
