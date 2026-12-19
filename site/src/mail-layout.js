// The branded layout of every SkitchCraft mail (issue #272, the 0.4d mock-up docs/mockups/cloud/mails.js): pure
// functions that return { html, text }. Mail-safe HTML: tables for layout, inline styles, no script, no web font, no
// outside resource but the hosted logo (mail clients block data: images). One media query narrows the padding on
// phones, another draws the dark theme where the client supports it. Colours are the tokens of docs/ui/cloud.md (pink,
// 8 px button corners, 16 px body text). The plain text has the same content in the same order.
import { escapeHtml as e } from "./share-public.js";
import { RTL } from "../public/locales/index.js";

export const LOGO = "https://skitchcraft.com/img/icon.png";
export const SITE = "https://skitchcraft.com";

// docs/ui/cloud.md §2.1, light; the dark theme is the CSS below (clients that support it).
const C = {
  page: "#f4f4f6", card: "#ffffff", box: "#f4f4f6", ink: "#1d1d1f", muted: "#6e6e73", rule: "#e5e5ea",
  brand: "#f0326e", button: "#d42a62", onButton: "#ffffff", link: "#c4184f", track: "#e9e9ec",
  warnBg: "#fff2d9", warnInk: "#7a4a00", warnFill: "#b26a00",
  dangerBg: "#fde3e3", dangerInk: "#8f1a1a", dangerFill: "#c62828",
  okBg: "#e4f3ea", okInk: "#17693c",
};
const DARK = `
    .sc-page { background: #1c1c1e !important; }
    .sc-card { background: #2a2a2d !important; border-color: #3a3a3e !important; border-top-color: #f0326e !important; }
    .sc-box { background: #38383c !important; }
    .sc-ink { color: #ececf0 !important; }
    .sc-muted { color: #b0b0b8 !important; }
    .sc-rule { border-color: #44444a !important; }
    .sc-link { color: #ff7aa3 !important; }
    .sc-track { background: #4a4a50 !important; }
    .sc-warn { background: #3d2c0c !important; color: #ffd58a !important; }
    .sc-danger { background: #4a1c1c !important; color: #ffb4b4 !important; }
    .sc-ok { background: #173a26 !important; color: #8fe0ae !important; }`;
const FONT = "-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif";
const MONO = "ui-monospace,SFMono-Regular,Menlo,Consolas,'Liberation Mono',monospace";

/** The direction and alignment of a language. */
export function direction(lang) {
  const dir = RTL.has(lang) ? "rtl" : "ltr";
  return { dir, align: dir === "rtl" ? "right" : "left", other: dir === "rtl" ? "left" : "right" };
}

/** The parts of a mail's body. `c`: { dir, align, other } of the mail's language. */
export const part = {
  p(text, o = {}) {
    const color = o.muted ? C.muted : C.ink;
    const size = o.small ? "14px/1.6" : "16px/1.6";
    return { html: `<p class="${o.muted ? "sc-muted" : "sc-ink"}" style="margin:0 0 ${o.mb ?? 16}px;font:${o.bold ? "600 " : ""}${size} ${FONT};color:${color}">${e(text)}</p>`, text };
  },
  button(label, link) {
    return {
      html: `<table role="presentation" class="sc-btn" cellpadding="0" cellspacing="0" border="0" style="margin:8px 0 28px"><tr>
      <td align="center" bgcolor="${C.button}" style="border-radius:8px">
        <a href="${e(link)}" target="_blank" style="display:inline-block;padding:14px 28px;font:600 16px/1.2 ${FONT};color:${C.onButton};text-decoration:none;border-radius:8px;background:${C.button}">${e(label)}</a>
      </td></tr></table>`,
      text: `${label}:\n${link}`,
    };
  },
  code(label, code, caption, c) {
    return {
      html: `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:0 0 16px"><tr>
      <td class="sc-box" style="background:${C.box};border-radius:10px;padding:18px 20px" align="${c.align}">
        <div class="sc-muted" style="font:500 13px/1.4 ${FONT};color:${C.muted};margin:0 0 6px">${e(label)}</div>
        <div class="sc-ink" dir="ltr" style="font:700 32px/1.2 ${MONO};color:${C.ink};letter-spacing:8px">${e(code)}</div>
        <div class="sc-muted" style="font:13px/1.5 ${FONT};color:${C.muted};margin:8px 0 0">${e(caption)}</div>
      </td></tr></table>`,
      text: `${label} ${code}\n${caption}`,
    };
  },
  /** A coloured box: tone warn, danger, ok or info. */
  note(text, tone, c, title) {
    const map = { warn: [C.warnBg, C.warnInk, "sc-warn"], danger: [C.dangerBg, C.dangerInk, "sc-danger"], ok: [C.okBg, C.okInk, "sc-ok"], info: [C.box, C.ink, "sc-box sc-ink"] };
    const [bg, ink, cls] = map[tone];
    return {
      html: `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:0 0 20px"><tr>
      <td class="${cls}" align="${c.align}" style="background:${bg};color:${ink};border-radius:8px;padding:12px 16px;font:14px/1.55 ${FONT}">${title ? `<strong style="font-weight:600">${e(title)}</strong><br>` : ""}${e(text)}</td></tr></table>`,
      text: title ? `${title}\n${text}` : text,
    };
  },
  list(items) {
    return {
      html: `<ul class="sc-ink" style="margin:0 0 20px;padding:0 20px;font:15px/1.7 ${FONT};color:${C.ink}">${items.map((i) => `<li style="margin:0 0 4px">${e(i)}</li>`).join("")}</ul>`,
      text: items.map((i) => `- ${i}`).join("\n"),
    };
  },
  /** Rows of a name and a value (the pictures that expire). */
  rows(rows, c) {
    return {
      html: `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:0 0 20px">${rows.map(([a, b], i) => `<tr>
        <td class="sc-ink sc-rule" align="${c.align}" style="padding:10px 0;${i ? `border-top:1px solid ${C.rule};` : ""}font:600 15px/1.4 ${FONT};color:${C.ink}">${e(a)}</td>
        <td class="sc-muted sc-rule" align="${c.other}" style="padding:10px 0;${i ? `border-top:1px solid ${C.rule};` : ""}font:14px/1.4 ${FONT};color:${C.muted};white-space:nowrap">${e(b)}</td></tr>`).join("")}</table>`,
      text: rows.map(([a, b]) => `- ${a}: ${b}`).join("\n"),
    };
  },
  /** The storage meter: the label says the state too (never colour alone). */
  meter(label, ratio, tone, c) {
    const fill = tone === "danger" ? C.dangerFill : tone === "warn" ? C.warnFill : C.button;
    const w = Math.max(2, Math.min(100, Math.round(ratio * 100)));
    return {
      html: `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:0 0 20px"><tr>
      <td class="sc-box" style="background:${C.box};border-radius:10px;padding:16px 18px" align="${c.align}">
        <div class="sc-ink" style="font:600 15px/1.4 ${FONT};color:${C.ink};margin:0 0 10px">${e(label)}</div>
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr>
          <td width="${w}%" height="8" bgcolor="${fill}" style="background:${fill};height:8px;border-radius:4px;font-size:0;line-height:0">&nbsp;</td>
          ${w < 100 ? `<td class="sc-track" height="8" style="background:${C.track};height:8px;border-radius:4px;font-size:0;line-height:0">&nbsp;</td>` : ""}
        </tr></table>
      </td></tr></table>`,
      text: label,
    };
  },
  /** The leaving timeline of §3.8, the same steps as the app. Steps: { when, what?, tone?: now | ok }. */
  timeline(steps, c) {
    const dot = (tone) => (tone === "ok" ? C.okInk : tone === "now" ? C.button : C.muted);
    return {
      html: `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:0 0 24px">${steps.map((s, i) => `<tr>
        <td width="22" valign="top" style="padding:3px 0 0;${i < steps.length - 1 ? `background-image:linear-gradient(${C.rule},${C.rule});background-size:2px 100%;background-repeat:no-repeat;background-position:center;` : ""}">
          <div style="width:12px;height:12px;margin:0 auto;border-radius:6px;background:${dot(s.tone)};font-size:0;line-height:0">&nbsp;</div></td>
        <td width="12" style="font-size:0">&nbsp;</td>
        <td align="${c.align}" valign="top" style="padding:0 0 18px">
          <div class="sc-ink" style="font:600 15px/1.4 ${FONT};color:${s.tone === "ok" ? C.okInk : C.ink}">${e(s.when)}</div>
          ${s.what ? `<div class="sc-muted" style="font:14px/1.5 ${FONT};color:${C.muted};margin:2px 0 0">${e(s.what)}</div>` : ""}
        </td></tr>`).join("")}</table>`,
      text: steps.map((s) => (s.what ? `- ${s.when}: ${s.what}` : `- ${s.when}`)).join("\n"),
    };
  },
  /** A quiet line with a text link, under the main action. */
  aside(text, label, link) {
    return {
      html: `<p class="sc-muted" style="margin:0 0 16px;font:14px/1.6 ${FONT};color:${C.muted}">${e(text)} <a class="sc-link" href="${e(link)}" target="_blank" style="color:${C.link};text-decoration:underline">${e(label)}</a></p>`,
      text: `${text} ${label}: ${link}`,
    };
  },
};

/**
 * A whole mail. `t`: the translation function of the mail's language `lang`; `label` the small header word (what kind
 * of mail), `heading` the title, `parts` the body, `button` ({ label, link }) the one main action (also given as a
 * plain link under the card), `reason` why the mail was sent, `optOut` ({ label, link }) only for the mails that are
 * not required, `extraFooter` ({ label, link }) one more footer link, `preheader` the line clients show after the
 * subject (never a secret). `hello: false` leaves out "Hi,".
 */
export function layout({ t, lang = "en", label, heading, parts = [], button, reason, optOut, extraFooter, preheader = "", hello = true, site = SITE }) {
  const c = direction(lang);
  const body = [
    ...(hello ? [part.p(t("Hi,"))] : []),
    { html: `<h1 class="sc-ink" style="margin:0 0 16px;font:600 22px/1.35 ${FONT};color:${C.ink};letter-spacing:-.3px">${e(heading)}</h1>`, text: heading },
    ...parts,
  ];
  // a spacer after the preheader, so that the client does not fill the preview with the body
  const pad = "&#847;&zwnj;&nbsp;".repeat(40);
  const footer = [
    reason ? `<p style="margin:0 0 8px">${e(reason)}</p>` : "",
    optOut ? `<p style="margin:0 0 8px"><a class="sc-muted" href="${e(optOut.link)}" target="_blank" style="color:${C.muted};text-decoration:underline">${e(optOut.label)}</a></p>` : "",
    extraFooter ? `<p style="margin:0 0 8px"><a class="sc-muted" href="${e(extraFooter.link)}" target="_blank" style="color:${C.muted};text-decoration:underline">${e(extraFooter.label)}</a></p>` : "",
    button ? `<p style="margin:0 0 8px">${e(t("If the button does not work, copy this link into your browser:"))}<br><a class="sc-muted" href="${e(button.link)}" style="color:${C.muted};word-break:break-all">${e(button.link)}</a></p>` : "",
    `<p style="margin:0"><a class="sc-muted" href="${e(site)}" style="color:${C.muted};text-decoration:none">skitchcraft.com</a></p>`,
  ].filter(Boolean).join("\n    ");
  const html = `<!doctype html>
<html lang="${e(lang)}" dir="${c.dir}" xmlns="http://www.w3.org/1999/xhtml">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="color-scheme" content="light dark">
<meta name="supported-color-schemes" content="light dark">
<title>${e(heading)}</title>
<style>
  @media (max-width: 600px) {
    .sc-pad { padding: 28px 22px 24px !important; }
    .sc-outer { padding: 16px 8px !important; }
    .sc-btn, .sc-btn td { width: 100% !important; }
    .sc-btn a { display: block !important; }
  }
  @media (prefers-color-scheme: dark) {${DARK}
  }
</style>
</head>
<body class="sc-page" style="margin:0;padding:0;background:${C.page};-webkit-text-size-adjust:100%">
<div style="display:none;max-height:0;overflow:hidden;opacity:0;color:transparent">${e(preheader)}${pad}</div>
<table role="presentation" class="sc-page" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:${C.page}">
<tr><td class="sc-outer" align="center" style="padding:40px 16px">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:520px">
  <tr><td style="padding:0 4px 20px" align="${c.align}">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr>
      <td align="${c.align}" style="vertical-align:middle">
        <a class="sc-ink" href="${e(site)}" style="text-decoration:none;color:${C.ink};font:600 18px/1 ${FONT}">
          <img src="${LOGO}" width="32" height="32" alt="" style="vertical-align:middle;border:0;border-radius:8px">
          <span dir="ltr" style="vertical-align:middle;padding:0 8px;letter-spacing:-.2px">SkitchCraft</span>
        </a>
      </td>
      <td class="sc-muted" align="${c.other}" style="vertical-align:middle;font:500 12px/1 ${FONT};color:${C.muted};white-space:nowrap">${e(label)}</td>
    </tr></table>
  </td></tr>
  <tr><td class="sc-pad sc-card" align="${c.align}" style="background:${C.card};border:1px solid ${C.rule};border-top:3px solid ${C.brand};border-radius:12px;padding:40px 40px 32px">
    ${body.map((x) => x.html).join("\n    ")}
    ${button ? part.button(button.label, button.link).html : ""}
    <div class="sc-rule" style="border-top:1px solid ${C.rule};padding-top:24px">
      ${part.p(t("Thanks,"), { mb: 0 }).html}
      ${part.p(t("The SkitchCraft Team"), { mb: 0, bold: true }).html}
    </div>
  </td></tr>
  <tr><td class="sc-muted" align="${c.align}" style="padding:20px 4px 0;font:12px/1.6 ${FONT};color:${C.muted}">
    ${footer}
  </td></tr>
  </table>
</td></tr>
</table>
</body>
</html>`;
  const text = [
    ...body.map((x) => x.text),
    button && part.button(button.label, button.link).text,
    `${t("Thanks,")}\n${t("The SkitchCraft Team")}`,
    "--",
    reason,
    optOut && `${optOut.label}: ${optOut.link}`,
    extraFooter && `${extraFooter.label}: ${extraFooter.link}`,
    site,
  ].filter(Boolean).join("\n\n");
  // Right-to-left plain text: a right-to-left mark opens each line, so that a line that starts with a Latin word or a
  // dash still reads from the right. Addresses stay as they are, so that clients still make them links.
  const lines = c.dir === "rtl" ? text.split("\n").map((l) => (l && !/^https?:/.test(l) ? `\u200F${l}` : l)).join("\n") : text;
  return { html, text: `${lines}\n` };
}
