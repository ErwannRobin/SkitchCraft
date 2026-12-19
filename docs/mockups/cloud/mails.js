/* The transactional mails of SkitchCraft Cloud (mission 0.4d, issue #287 §3.9).

   Package 8 lifts this file: every mail is a pure function `build(c)` that returns
   { subject, preheader, html, text } from a context `c`:
     c.t(key, args, n)  the translation of `key` in the account's language; `args` are already formatted strings,
                        `n` the raw count for plural keys
     c.f                every figure, already formatted with Intl in that language (no figure is written in a text)
     c.lang, c.dir      the account's language and its direction
     c.links            the addresses of the buttons and footer links
     c.logo             the logo (hosted in production: mail clients block data: images)
   The HTML is mail-safe: tables for layout, inline styles, no script, no web font, no external resource but the
   hosted logo. One media query narrows the padding on phones, another one draws the dark theme where the mail client
   supports it. The layout follows the sign-in mail of #272 (site/src/sign-in-mail.js); colours are the tokens of
   docs/ui/cloud.md (pink everywhere, 8 px button corners, 16 px body text). */
(function () {
  'use strict';

  // ---------- Colours (docs/ui/cloud.md §2.1), light then dark ----------
  const C = {
    page: '#f4f4f6', card: '#ffffff', box: '#f4f4f6', ink: '#1d1d1f', muted: '#6e6e73', rule: '#e5e5ea',
    brand: '#f0326e', button: '#d42a62', onButton: '#ffffff', link: '#c4184f', track: '#e9e9ec',
    warnBg: '#fff2d9', warnInk: '#7a4a00', warnFill: '#b26a00',
    dangerBg: '#fde3e3', dangerInk: '#8f1a1a', dangerFill: '#c62828',
    okBg: '#e4f3ea', okInk: '#17693c',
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
    .sc-ok { background: #173a26 !important; color: #8fe0ae !important; }
    .sc-logo-dark { display: inline-block !important; }`;
  const FONT = "-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif";
  const MONO = "ui-monospace,SFMono-Regular,Menlo,Consolas,'Liberation Mono',monospace";

  const e = (s) => String(s).replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch]);

  // ---------- Parts: each one gives its HTML and its plain text ----------
  const part = {
    p(text, o = {}) {
      const color = o.muted ? C.muted : C.ink;
      const size = o.small ? '14px/1.6' : '16px/1.6';
      return { html: `<p class="${o.muted ? 'sc-muted' : 'sc-ink'}" style="margin:0 0 ${o.mb ?? 16}px;font:${o.bold ? '600 ' : ''}${size} ${FONT};color:${color}">${e(text)}</p>`, text };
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
      const map = { warn: [C.warnBg, C.warnInk, 'sc-warn'], danger: [C.dangerBg, C.dangerInk, 'sc-danger'], ok: [C.okBg, C.okInk, 'sc-ok'], info: [C.box, C.ink, 'sc-box sc-ink'] };
      const [bg, ink, cls] = map[tone];
      return {
        html: `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:0 0 20px"><tr>
      <td class="${cls}" align="${c.align}" style="background:${bg};color:${ink};border-radius:8px;padding:12px 16px;font:14px/1.55 ${FONT}">${title ? `<strong style="font-weight:600">${e(title)}</strong><br>` : ''}${e(text)}</td></tr></table>`,
        text: title ? `${title}\n${text}` : text,
      };
    },
    list(items) {
      return {
        html: `<ul class="sc-ink" style="margin:0 0 20px;padding:0 20px;font:15px/1.7 ${FONT};color:${C.ink}">${items.map((i) => `<li style="margin:0 0 4px">${e(i)}</li>`).join('')}</ul>`,
        text: items.map((i) => `- ${i}`).join('\n'),
      };
    },
    /** Rows of a name and a value (the pictures that expire). */
    rows(rows, c) {
      const other = c.dir === 'rtl' ? 'left' : 'right';
      return {
        html: `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:0 0 20px">${rows.map(([a, b], i) => `<tr>
        <td class="sc-ink sc-rule" align="${c.align}" style="padding:10px 0;${i ? `border-top:1px solid ${C.rule};` : ''}font:600 15px/1.4 ${FONT};color:${C.ink}">${e(a)}</td>
        <td class="sc-muted sc-rule" align="${other}" style="padding:10px 0;${i ? `border-top:1px solid ${C.rule};` : ''}font:14px/1.4 ${FONT};color:${C.muted};white-space:nowrap">${e(b)}</td></tr>`).join('')}</table>`,
        text: rows.map(([a, b]) => `- ${a}: ${b}`).join('\n'),
      };
    },
    /** The storage meter: the label says the state too (never colour alone). */
    meter(label, ratio, tone, c) {
      const fill = tone === 'danger' ? C.dangerFill : tone === 'warn' ? C.warnFill : C.button;
      const w = Math.max(2, Math.min(100, Math.round(ratio * 100)));
      return {
        html: `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:0 0 20px"><tr>
      <td class="sc-box" style="background:${C.box};border-radius:10px;padding:16px 18px" align="${c.align}">
        <div class="sc-ink" style="font:600 15px/1.4 ${FONT};color:${C.ink};margin:0 0 10px">${e(label)}</div>
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr>
          <td width="${w}%" height="8" bgcolor="${fill}" style="background:${fill};height:8px;border-radius:4px;font-size:0;line-height:0">&nbsp;</td>
          ${w < 100 ? `<td class="sc-track" height="8" style="background:${C.track};height:8px;border-radius:4px;font-size:0;line-height:0">&nbsp;</td>` : ''}
        </tr></table>
      </td></tr></table>`,
        text: label,
      };
    },
    /** The leaving timeline of §3.8, the same steps as the app (plan-sheet.html). */
    timeline(steps, c) {
      const dot = (tone) => (tone === 'ok' ? C.okInk : tone === 'now' ? C.button : C.muted);
      return {
        html: `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:0 0 24px">${steps.map((s, i) => `<tr>
        <td width="22" valign="top" style="padding:3px 0 0;${i < steps.length - 1 ? `background-image:linear-gradient(${C.rule},${C.rule});background-size:2px 100%;background-repeat:no-repeat;background-position:center;` : ''}">
          <div style="width:12px;height:12px;margin:0 auto;border-radius:6px;background:${dot(s.tone)};font-size:0;line-height:0">&nbsp;</div></td>
        <td width="12" style="font-size:0">&nbsp;</td>
        <td align="${c.align}" valign="top" style="padding:0 0 18px">
          <div class="sc-ink" style="font:600 15px/1.4 ${FONT};color:${s.tone === 'ok' ? C.okInk : C.ink}">${e(s.when)}</div>
          ${s.what ? `<div class="sc-muted" style="font:14px/1.5 ${FONT};color:${C.muted};margin:2px 0 0">${e(s.what)}</div>` : ''}
        </td></tr>`).join('')}</table>`,
        text: steps.map((s) => (s.what ? `- ${s.when}: ${s.what}` : `- ${s.when}`)).join('\n'),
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
   * The branded layout of #272. `label` is the small header word (what kind of mail), `heading` the title,
   * `parts` the body, `button` the one main action (also given as a plain link under the card), `reason` why the
   * mail was sent, `optOut` ({ label, link }) only for the mails that are not required.
   */
  function layout(c, { label, heading, parts, button, reason, optOut, extraFooter, preheader }) {
    const { t } = c;
    const other = c.dir === 'rtl' ? 'left' : 'right';
    const body = [part.p(t('Hi,')), { html: `<h1 class="sc-ink" style="margin:0 0 16px;font:600 22px/1.35 ${FONT};color:${C.ink};letter-spacing:-.3px">${e(heading)}</h1>`, text: heading }, ...parts];
    // spacer after the preheader so that the client does not fill the preview with the body
    const pad = '&#847;&zwnj;&nbsp;'.repeat(40);
    const footer = [
      `<p style="margin:0 0 8px">${e(reason)}</p>`,
      optOut ? `<p style="margin:0 0 8px"><a class="sc-muted" href="${e(optOut.link)}" target="_blank" style="color:${C.muted};text-decoration:underline">${e(optOut.label)}</a></p>` : '',
      extraFooter ? `<p style="margin:0 0 8px"><a class="sc-muted" href="${e(extraFooter.link)}" target="_blank" style="color:${C.muted};text-decoration:underline">${e(extraFooter.label)}</a></p>` : '',
      button ? `<p style="margin:0 0 8px">${e(t('If the button does not work, copy this link into your browser:'))}<br><a class="sc-muted" href="${e(button.link)}" style="color:${C.muted};word-break:break-all">${e(button.link)}</a></p>` : '',
      `<p style="margin:0"><a class="sc-muted" href="${e(c.links.site)}" style="color:${C.muted};text-decoration:none">skitchcraft.com</a></p>`,
    ].join('\n    ');
    const html = `<!doctype html>
<html lang="${e(c.lang)}" dir="${c.dir}" xmlns="http://www.w3.org/1999/xhtml">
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
        <a class="sc-ink" href="${e(c.links.site)}" style="text-decoration:none;color:${C.ink};font:600 18px/1 ${FONT}">
          <img src="${e(c.logo)}" width="32" height="32" alt="" style="vertical-align:middle;border:0;border-radius:8px">
          <span dir="ltr" style="vertical-align:middle;padding:0 8px;letter-spacing:-.2px">SkitchCraft</span>
        </a>
      </td>
      <td class="sc-muted" align="${other}" style="vertical-align:middle;font:500 12px/1 ${FONT};color:${C.muted};white-space:nowrap">${e(label)}</td>
    </tr></table>
  </td></tr>
  <tr><td class="sc-pad sc-card" align="${c.align}" style="background:${C.card};border:1px solid ${C.rule};border-top:3px solid ${C.brand};border-radius:12px;padding:40px 40px 32px">
    ${body.map((x) => x.html).join('\n    ')}
    ${button ? part.button(button.label, button.link).html : ''}
    <div class="sc-rule" style="border-top:1px solid ${C.rule};padding-top:24px">
      ${part.p(t('Thanks,'), { mb: 0 }).html}
      ${part.p(t('The SkitchCraft Team'), { mb: 0, bold: true }).html}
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
    // The plain-text version: the same content, in the same order.
    const text = [
      ...body.map((x) => x.text),
      button && part.button(button.label, button.link).text,
      `${t('Thanks,')}\n${t('The SkitchCraft Team')}`,
      '--',
      reason,
      optOut && `${optOut.label}: ${optOut.link}`,
      extraFooter && `${extraFooter.label}: ${extraFooter.link}`,
      c.links.site,
    ].filter(Boolean).join('\n\n');
    // Right-to-left plain text: a right-to-left mark opens each line, so that lines that start with a Latin word or
    // a dash still read from the right.
    const lines = c.dir === 'rtl' ? text.split('\n').map((l) => (l && !/^https?:/.test(l) ? '\u200F' + l : l)).join('\n') : text;
    return { html, text: `${lines}\n` };
  }

  // ---------- The mails ----------
  // group: the header label; required: false gives the opt-out link of its category (§3.9).
  const MAILS = [
    {
      id: 'sign-in', name: 'Sign-in code', group: 'security', required: true, trigger: '§3.7 · The app asks to sign in. One 6-digit code to type in the app, one button for the browser.',
      build(c) {
        const { t, f } = c;
        const subject = t('Sign in to SkitchCraft on {device}', { device: f.device });
        const preheader = t('Your sign-in code works for {minutes} minutes. Never give it to anyone.', { minutes: f.minutes });
        return { subject, preheader, ...layout(c, {
          label: '\u{1F512}\u00a0' + t('Secure sign-in'), preheader,
          heading: t('Your sign-in code'),
          parts: [
            part.p(t('Type this code in SkitchCraft, on the device that asked:'), { muted: true }),
            part.code(t('Your code'), f.code, t('Asked by {device} on {day} at {time}.', { device: f.device, day: f.reqDay, time: f.reqTime }), c),
            part.note(t('Type this code only in SkitchCraft on your own device. Never give it to anyone, not even someone who says they work for SkitchCraft.'), 'warn', c),
            part.p(t('Or sign in with this button, on the same device:'), { muted: true, mb: 4 }),
          ],
          button: { label: t('Sign in to SkitchCraft'), link: c.links.signIn },
          reason: t('The code and the button work once, for {minutes} minutes. Didn’t ask to sign in? Ignore this mail: nobody can sign in without them.', { minutes: f.minutes }),
        }) };
      },
    },
    {
      id: 'welcome', name: 'Welcome', group: 'account', required: true, trigger: '§3.9 · First sign-in of an account. Sent once, so no opt-out.',
      build(c) {
        const { t, f } = c;
        const subject = t('Welcome to SkitchCraft Cloud');
        const preheader = t('Your links, folders and tags, on every device where you sign in.');
        return { subject, preheader, ...layout(c, {
          label: t('Account'), preheader,
          heading: t('Your account is ready'),
          parts: [
            part.p(t('From now on, the pictures you share from SkitchCraft are kept in your account, on every device where you sign in.'), { muted: true }),
            part.list([
              t('{storage} of storage on the Free plan', { storage: f.freeStorage }),
              t('Your library, in the app and on the web, with folders and tags that only you see'),
              t('Delete a link at any time: its public page goes away at once'),
            ]),
          ],
          button: { label: t('Open my library'), link: c.links.library },
          reason: t('You get this mail once, after the first sign-in with {email}.', { email: f.email }),
        }) };
      },
    },
    {
      id: 'expiry-30', name: 'Pictures expire in 30 days', group: 'reminder', required: false, trigger: '§3.9 · Free plan: pictures whose link was not viewed for 11 months. One mail a day at most, listing every picture of that day.',
      build(c) { return expiry(c, c.f.exp30, c.f.notice[0], false); },
    },
    {
      id: 'expiry-7', name: 'Pictures expire in 7 days', group: 'reminder', required: false, trigger: '§3.9 · The last reminder, 7 days before. Shown here with one picture (singular forms).',
      build(c) { return expiry(c, c.f.exp7, c.f.notice[1], true); },
    },
    {
      id: 'storage-80', name: 'Storage at 80 %', group: 'reminder', required: false, trigger: '§3.9 · Storage crosses 80 % of the plan quota. Once per crossing.',
      build(c) { return storage(c, false); },
    },
    {
      id: 'storage-full', name: 'Storage full', group: 'reminder', required: false, trigger: '§3.9 · Storage reaches the quota: the next share would be refused.',
      build(c) { return storage(c, true); },
    },
    {
      id: 'pro-welcome', name: 'Welcome to Pro', group: 'billing', required: true, trigger: '§3.8 · Checkout succeeded. Stripe sends the receipt itself.',
      build(c) {
        const { t, f } = c;
        const subject = t('Welcome to Pro');
        const preheader = t('No strip, {storage} of storage, and links kept for as long as you subscribe.', { storage: f.proStorage });
        return { subject, preheader, ...layout(c, {
          label: t('Billing'), preheader,
          heading: t('You are on Pro'),
          parts: [
            part.p(t('Thank you. Pro is active on every device where you are signed in.'), { muted: true }),
            part.list([t('No strip, also on pictures already shared'), t('{storage} of storage', { storage: f.proStorage }), t('Links kept for as long as you subscribe')]),
            part.p(t('The strip is being removed from your {n} pictures already shared.', { n: f.stripPending }, f.stripPendingRaw), { small: true }),
            part.note(t('Stripe sends your receipt in a separate mail.'), 'info', c, t('Renews on {date} for {price}', { date: f.renew, price: f.proYear })),
          ],
          button: { label: t('Open my library'), link: c.links.library },
          reason: t('You get this mail because {email} has a Pro subscription.', { email: f.email }),
          extraFooter: { label: t('Manage subscription'), link: c.links.portal },
        }) };
      },
    },
    {
      id: 'payment-failed', name: 'Payment failed', group: 'billing', required: true, trigger: '§3.8 · past_due: Stripe could not take the renewal. The app shows a banner too.',
      build(c) {
        const { t, f } = c;
        const subject = t('Your payment for Pro did not go through');
        const preheader = t('Update your card to keep Pro. Nothing changes for now.');
        return { subject, preheader, ...layout(c, {
          label: t('Billing'), preheader,
          heading: t('Your payment did not go through'),
          parts: [
            part.p(t('We could not take {price} for your Pro subscription. Pro stays active, and we try again on {date}.', { price: f.proYear, date: f.retry }), { muted: true }),
            part.note(t('If the payment still fails, Pro ends. Nothing is deleted.'), 'warn', c),
            part.p(t('Your card is updated on the page of Stripe, our payment provider.'), { small: true, muted: true, mb: 4 }),
          ],
          button: { label: t('Update your card'), link: c.links.portal },
          reason: t('You get this mail because {email} has a Pro subscription.', { email: f.email }),
        }) };
      },
    },
    {
      id: 'cancelled', name: 'Subscription cancelled', group: 'billing', required: true, trigger: '§3.8 · The subscription was cancelled (in the Stripe portal). The same timeline as the app.',
      build(c) {
        const { t, f } = c;
        const subject = t('Your Pro subscription is cancelled');
        const preheader = t('Pro until {date}. Nothing is deleted.', { date: f.proEnd });
        return { subject, preheader, ...layout(c, {
          label: t('Billing'), preheader,
          heading: t('Pro ends on {date}', { date: f.proEnd }),
          parts: [
            part.p(t('Your subscription is cancelled. Here is what happens next:'), { muted: true }),
            part.timeline([
              { when: t('Pro until {date}', { date: f.proEnd }), what: t('Everything stays as it is until then.'), tone: 'now' },
              { when: t('From {date}', { date: f.proEnd }), what: t('The strip comes back on new pictures.') },
              { when: t('Until {date}', { date: f.graceEnd }), what: t('You have {days} days to go under {limit}.', { days: f.graceDays, limit: f.freeStorage }) + ' ' + t('You use {used} today.', { used: f.proUsed }) },
              { when: t('Nothing is deleted.'), tone: 'ok' },
            ], c),
            part.p(t('Changed your mind? You can keep Pro until {date}.', { date: f.proEnd }), { small: true, muted: true, mb: 4 }),
          ],
          button: { label: t('Keep Pro'), link: c.links.portal },
          reason: t('You get this mail because {email} has a Pro subscription.', { email: f.email }),
        }) };
      },
    },
    {
      id: 'grace-started', name: 'Grace started', group: 'account', required: true, trigger: '§3.8 · Pro ended and the account holds more than the Free quota: the grace period starts.',
      build(c) {
        const { t, f } = c;
        const subject = t('Pro has ended: {days} days to go under {limit}', { days: f.graceDays, limit: f.freeStorage });
        const preheader = t('Nothing is deleted. Free up space before {date} to keep sharing.', { date: f.graceEnd });
        return grace(c, subject, preheader, t('Your Pro plan has ended'));
      },
    },
    {
      id: 'grace-3days', name: 'Grace: 3 days left', group: 'account', required: true, trigger: '§3.8 · 3 days before the end of the grace period, if still over the quota.',
      build(c) {
        const { t, f } = c;
        const subject = t('{n} days left to go under {limit}', { n: f.graceLeft, limit: f.freeStorage }, f.graceLeftRaw);
        const preheader = t('After {date}, new shares stop until you free up space. Nothing is deleted.', { date: f.graceEnd });
        return grace(c, subject, preheader, subject);
      },
    },
    {
      id: 'grace-ended', name: 'Grace ended', group: 'account', required: true, trigger: '§3.8 · The grace period ended and the account is still over the quota.',
      build(c) {
        const { t, f } = c;
        const subject = t('New shares are paused');
        const preheader = t('Your links keep working and nothing is deleted. Free up space to share again.');
        return { subject, preheader, ...layout(c, {
          label: t('Account'), preheader,
          heading: subject,
          parts: [
            part.meter(t('{used} of {limit} used', { used: f.graceUsed, limit: f.freeStorage }) + ' · ' + t('Storage full'), 1, 'danger', c),
            part.p(t('You still use {over} more than the Free plan allows, so new shares stop until you go under {limit}.', { over: f.over, limit: f.freeStorage }), { muted: true }),
            part.note(t('Your links keep working, and nothing is deleted.'), 'ok', c),
            part.aside(t('Pro gives you {storage} of storage.', { storage: f.proStorage }), t('See plans'), c.links.pricing),
          ],
          button: { label: t('Free up space'), link: c.links.largest },
          reason: t('You get this mail because the Pro subscription of {email} has ended.', { email: f.email }),
        }) };
      },
    },
  ];

  function expiry(c, pictures, days, last) {
    const { t, f } = c;
    const n = pictures.length;
    const date = pictures[0].date;
    const subject = last
      ? t('Last reminder: {n} pictures expire on {date}', { n: c.num(n), date }, n)
      : t('{n} pictures expire on {date}', { n: c.num(n), date }, n);
    const preheader = t('Their links have not been opened for a long time. A new view keeps a picture.');
    return { subject, preheader, ...layout(c, {
      label: t('Reminder'), preheader,
      heading: t('{n} pictures will be deleted in {days} days', { n: c.num(n), days }, n),
      parts: [
        part.p(t('On the Free plan, a picture whose link is not viewed for {months} months is deleted.', { months: f.months }), { muted: true }),
        part.rows(pictures.map((p) => [p.title, t('Expires {date}', { date: p.date })]), c),
        part.p(t('Each time someone opens a link, its picture is kept {months} months more.', { months: f.months }), { small: true }),
        part.aside(t('Pro keeps links for as long as you subscribe.'), t('See plans'), c.links.pricing),
      ],
      button: { label: t('Open my library'), link: c.links.expiring },
      reason: t('You get this reminder {days} days and {days2} days before a picture of {email} expires.', { days: f.notice[0], days2: f.notice[1], email: f.email }),
      optOut: { label: t('Turn off expiry reminders'), link: c.links.optOutExpiry },
    }) };
  }

  function storage(c, full) {
    const { t, f } = c;
    const subject = full ? t('Your storage is full') : t('Your storage is {pct} full', { pct: f.warnPct });
    const preheader = full
      ? t('New shares stop until you free up space. Your links keep working.')
      : t('{used} of {limit} used. Free up space to keep sharing.', { used: f.warnUsed, limit: f.freeStorage });
    const meter = full
      ? part.meter(t('{used} of {limit} used', { used: f.fullUsed, limit: f.freeStorage }) + ' · ' + t('Storage full'), 1, 'danger', c)
      : part.meter(t('{used} of {limit} used', { used: f.warnUsed, limit: f.freeStorage }) + ' · ' + t('Almost full'), f.warnRatio, 'warn', c);
    return { subject, preheader, ...layout(c, {
      label: t('Reminder'), preheader,
      heading: full ? t('Your storage is full') : t('Your storage is almost full'),
      parts: [
        meter,
        part.p(full ? t('New shares stop until you free up space. Your links keep working.') : t('When it is full, new shares stop until you free up space. Your links keep working.'), { muted: true }),
        part.p(t('Your library shows the largest pictures first.'), { small: true }),
        part.aside(t('Pro gives you {storage} of storage.', { storage: f.proStorage }), t('See plans'), c.links.pricing),
      ],
      button: { label: t('Free up space'), link: c.links.largest },
      reason: t('You get this mail when the storage of {email} is almost full, and again when it is full.', { email: f.email }),
      optOut: { label: t('Turn off storage reminders'), link: c.links.optOutStorage },
    }) };
  }

  function grace(c, subject, preheader, heading) {
    const { t, f } = c;
    return { subject, preheader, ...layout(c, {
      label: t('Account'), preheader,
      heading,
      parts: [
        part.meter(t('{used} of {limit} used', { used: f.graceUsed, limit: f.freeStorage }), 1, 'danger', c),
        part.p(t('You use {over} more than the Free plan allows. Until {date}, everything works as before.', { over: f.over, date: f.graceEnd }), { muted: true }),
        part.note(t('After that, new shares stop until you go under {limit}. Nothing is deleted.', { limit: f.freeStorage }), 'warn', c),
        part.aside(t('Pro gives you {storage} of storage.', { storage: f.proStorage }), t('See plans'), c.links.pricing),
      ],
      button: { label: t('Free up space'), link: c.links.largest },
      reason: t('You get this mail because the Pro subscription of {email} has ended.', { email: f.email }),
    }) };
  }

  window.SC_MAILS = { list: MAILS, layout, part, DARK };
})();
