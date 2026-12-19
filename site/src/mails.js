// The transactional mails of SkitchCraft Cloud (issue #287 §3.9, the 0.4d mock-up docs/mockups/cloud/mails.js): one
// pure function per mail, `MAILS[id].build(c, d)` → { subject, preheader, html, text }. `c` is the mail's context
// (mailContext: the language, its translation function, Intl formatting, the links); `d` the raw facts of the mail
// (bytes, dates in ms, counts): every figure is formatted here, through Intl, never written in a text. Plurals: the
// site's locale files have no plural forms, so a count of one has its own sentence and every other count uses a sentence
// with {n}, written in each language so that it reads right for any number (decision 122's pattern).
// `required: false` marks the optional mails (decision 21): they carry an opt-out link of their category and a
// one-click unsubscribe header (src/messages.js), and are not sent once the account turned that category off.
import { layout, part, direction, SITE } from "./mail-layout.js";
import { sizeText } from "./share-public.js";

/** The formatting and links of a mail in `lang`. `links`: the addresses the mail may use (see src/messages.js). */
export function mailContext({ t, lang = "en", links = {} }) {
  const fmt = (fn, fallback) => {
    try {
      return fn();
    } catch {
      return fallback;
    }
  };
  const num = (n) => fmt(() => new Intl.NumberFormat(lang).format(n), String(n));
  return {
    t, lang, ...direction(lang), links: { site: SITE, ...links },
    num,
    date: (ms) => fmt(() => new Intl.DateTimeFormat(lang, { dateStyle: "long", timeZone: "UTC" }).format(new Date(ms)), new Date(ms).toISOString().slice(0, 10)),
    bytes: (n) => sizeText(n, lang),
    pct: (ratio) => fmt(() => new Intl.NumberFormat(lang, { style: "percent", maximumFractionDigits: 0 }).format(ratio), `${Math.round(ratio * 100)} %`),
    /** An amount in minor units (cents) of `currency`. */
    money: (minor, currency) => fmt(() => new Intl.NumberFormat(lang, { style: "currency", currency: currency.toUpperCase() }).format(minor / 100), `${minor / 100} ${currency}`),
    /** The sentence for one, or the sentence with {n} for any other count. */
    count: (one, other, n, vars = {}) => (n === 1 ? t(one, vars) : t(other, { ...vars, n: num(n) })),
  };
}

const labels = (t) => ({ account: t("Account"), reminder: t("Reminder"), billing: t("Billing") });

/** The welcome mail, after the first sign-in. d: { email, freeStorage }. */
function welcome(c, d) {
  const { t } = c;
  const subject = t("Welcome to SkitchCraft Cloud");
  const preheader = t("Your links, folders and tags, on every device where you sign in.");
  return { subject, preheader, ...layout({
    t, lang: c.lang, label: labels(t).account, preheader,
    heading: t("Your account is ready"),
    parts: [
      part.p(t("From now on, the pictures you share from SkitchCraft are kept in your account, on every device where you sign in."), { muted: true }),
      part.list([
        t("{storage} of storage on the Free plan", { storage: c.bytes(d.freeStorage) }),
        t("Your library, in the app and on the web, with folders and tags that only you see"),
        t("Delete a link at any time: its public page goes away at once"),
      ]),
    ],
    button: { label: t("Open my library"), link: c.links.library },
    reason: t("You get this mail once, after the first sign-in with {email}.", { email: d.email }),
  }) };
}

/**
 * The expiry reminders (Free plan): every picture of the account that reaches the reminder at once, in one mail.
 * d: { level: 30 | 7, pictures: [{ title, expires_at }] (soonest first, at most a few), more (pictures not listed),
 *      total, months (the retention), email, notice: [30, 7] }.
 */
function expiry(c, d) {
  const { t } = c;
  const last = d.level <= 7;
  const n = d.total;
  const date = c.date(d.pictures[0].expires_at);
  const subject = last
    ? c.count("Last reminder: a picture expires on {date}", "Last reminder: {n} pictures expire on {date}", n, { date })
    : c.count("A picture expires on {date}", "{n} pictures expire on {date}", n, { date });
  const preheader = t("Their links have not been opened for a long time. A new view keeps a picture.");
  const rows = d.pictures.map((p) => [p.title || t("Untitled"), t("Expires {date}", { date: c.date(p.expires_at) })]);
  return { subject, preheader, ...layout({
    t, lang: c.lang, label: labels(t).reminder, preheader,
    heading: (d.daysLeft ?? d.level) <= 1
      ? c.count("A picture will be deleted tomorrow", "{n} pictures will be deleted tomorrow", n)
      : c.count("A picture will be deleted in {days} days", "{n} pictures will be deleted in {days} days", n, { days: c.num(d.daysLeft ?? d.level) }),
    parts: [
      part.p(t("On the Free plan, a picture whose link is not viewed for {months} months is deleted.", { months: c.num(d.months) }), { muted: true }),
      part.rows(rows, c),
      ...(d.more > 0 ? [part.p(t("More in your library: {n}", { n: c.num(d.more) }), { small: true, muted: true })] : []),
      part.p(t("Each time someone opens a link, its picture is kept {months} months more.", { months: c.num(d.months) }), { small: true }),
      part.aside(t("Pro keeps links for as long as you subscribe."), t("See plans"), c.links.pricing),
    ],
    button: { label: t("Open my library"), link: c.links.expiring ?? c.links.library },
    reason: t("You get this reminder {days} days and {days2} days before a picture of {email} expires.", { days: c.num(d.notice[0]), days2: c.num(d.notice[1]), email: d.email }),
    optOut: { label: t("Turn off expiry reminders"), link: c.links.optOut },
  }) };
}

/** Storage at 80 %, or full. d: { full, used, limit, free (on the Free plan), proStorage, email }. */
function storage(c, d) {
  const { t } = c;
  const usedText = t("{used} of {limit} used", { used: c.bytes(d.used), limit: c.bytes(d.limit) });
  const subject = d.full ? t("Your storage is full") : t("Your storage is {pct} full", { pct: c.pct(Math.min(0.99, d.used / d.limit)) });
  const preheader = d.full
    ? t("New shares stop until you free up space. Your links keep working.")
    : t("{used} of {limit} used. Free up space to keep sharing.", { used: c.bytes(d.used), limit: c.bytes(d.limit) });
  return { subject, preheader, ...layout({
    t, lang: c.lang, label: labels(t).reminder, preheader,
    heading: d.full ? t("Your storage is full") : t("Your storage is almost full"),
    parts: [
      d.full ? part.meter(`${usedText} · ${t("Storage full")}`, 1, "danger", c) : part.meter(`${usedText} · ${t("Almost full")}`, d.used / d.limit, "warn", c),
      part.p(d.full ? t("New shares stop until you free up space. Your links keep working.") : t("When it is full, new shares stop until you free up space. Your links keep working."), { muted: true }),
      part.p(t("Your library shows the largest pictures first."), { small: true }),
      ...(d.free ? [part.aside(t("Pro gives you {storage} of storage.", { storage: c.bytes(d.proStorage) }), t("See plans"), c.links.pricing)] : []),
    ],
    button: { label: t("Free up space"), link: c.links.largest ?? c.links.library },
    reason: t("You get this mail when the storage of {email} is almost full, and again when it is full.", { email: d.email }),
    optOut: { label: t("Turn off storage reminders"), link: c.links.optOut },
  }) };
}

/** Pro started (Stripe sends the receipt). d: { proStorage, stripPending, renew (ms or null), price (text or null), email }. */
function proWelcome(c, d) {
  const { t } = c;
  const subject = t("Welcome to Pro");
  const preheader = t("No strip, {storage} of storage, and links kept for as long as you subscribe.", { storage: c.bytes(d.proStorage) });
  const renew = d.renew ? (d.price ? t("Renews on {date} for {price}", { date: c.date(d.renew), price: d.price }) : t("Renews on {date}.", { date: c.date(d.renew) })) : null;
  return { subject, preheader, ...layout({
    t, lang: c.lang, label: labels(t).billing, preheader,
    heading: t("You are on Pro"),
    parts: [
      part.p(t("Thank you. Pro is active on every device where you are signed in."), { muted: true }),
      part.list([t("No strip, also on pictures already shared"), t("{storage} of storage", { storage: c.bytes(d.proStorage) }), t("Links kept for as long as you subscribe")]),
      ...(d.stripPending > 0 ? [part.p(c.count("The strip is being removed from your picture already shared.", "The strip is being removed from your {n} pictures already shared.", d.stripPending), { small: true })] : []),
      part.note(t("Stripe sends your receipt in a separate mail."), "info", c, renew),
    ],
    button: { label: t("Open my library"), link: c.links.library },
    reason: t("You get this mail because {email} has a Pro subscription.", { email: d.email }),
    extraFooter: { label: t("Manage subscription"), link: c.links.portal },
  }) };
}

/** A renewal failed (past_due). d: { price, retry (ms or null), email }. */
function paymentFailed(c, d) {
  const { t } = c;
  const subject = t("Your payment for Pro did not go through");
  const preheader = t("Update your card to keep Pro. Nothing changes for now.");
  return { subject, preheader, ...layout({
    t, lang: c.lang, label: labels(t).billing, preheader,
    heading: t("Your payment did not go through"),
    parts: [
      part.p(d.retry
        ? t("We could not take {price} for your Pro subscription. Pro stays active, and we try again on {date}.", { price: d.price, date: c.date(d.retry) })
        : t("We could not take {price} for your Pro subscription. Pro stays active while we try again.", { price: d.price }), { muted: true }),
      part.note(t("If the payment still fails, Pro ends. Nothing is deleted."), "warn", c),
      part.p(t("Your card is updated on the page of Stripe, our payment provider."), { small: true, muted: true, mb: 4 }),
    ],
    button: { label: t("Update your card"), link: c.links.portal },
    reason: t("You get this mail because {email} has a Pro subscription.", { email: d.email }),
  }) };
}

/** Cancelled, Pro until the end of the period. d: { proEnd, graceEnd, graceDays, freeStorage, used, email }. */
function cancelled(c, d) {
  const { t } = c;
  const end = c.date(d.proEnd);
  const subject = t("Your Pro subscription is cancelled");
  const preheader = t("Pro until {date}. Nothing is deleted.", { date: end });
  const over = d.used > d.freeStorage;
  return { subject, preheader, ...layout({
    t, lang: c.lang, label: labels(t).billing, preheader,
    heading: t("Pro ends on {date}", { date: end }),
    parts: [
      part.p(t("Your subscription is cancelled. Here is what happens next:"), { muted: true }),
      part.timeline([
        { when: t("Pro until {date}", { date: end }), what: t("Everything stays as it is until then."), tone: "now" },
        { when: t("From {date}", { date: end }), what: t("The strip comes back on new pictures.") },
        ...(over ? [{ when: t("Until {date}", { date: c.date(d.graceEnd) }), what: `${t("You have {days} days to go under {limit}.", { days: c.num(d.graceDays), limit: c.bytes(d.freeStorage) })} ${t("You use {used} today.", { used: c.bytes(d.used) })}` }] : []),
        { when: t("Nothing is deleted."), tone: "ok" },
      ], c),
      part.p(t("Changed your mind? You can keep Pro until {date}.", { date: end }), { small: true, muted: true, mb: 4 }),
    ],
    button: { label: t("Keep Pro"), link: c.links.portal },
    reason: t("You get this mail because {email} has a Pro subscription.", { email: d.email }),
  }) };
}

/** The grace period after Pro, over the Free storage. d: { graceEnd, graceDays, daysLeft, used, freeStorage, proStorage, email }. */
function grace(c, d, which) {
  const { t } = c;
  const limit = c.bytes(d.freeStorage);
  const over = c.bytes(Math.max(0, d.used - d.freeStorage));
  const endText = c.date(d.graceEnd);
  const aside = part.aside(t("Pro gives you {storage} of storage.", { storage: c.bytes(d.proStorage) }), t("See plans"), c.links.pricing);
  const reason = t("You get this mail because the Pro subscription of {email} has ended.", { email: d.email });
  const button = { label: t("Free up space"), link: c.links.largest ?? c.links.library };
  if (which === "ended") {
    const subject = t("New shares are paused");
    const preheader = t("Your links keep working and nothing is deleted. Free up space to share again.");
    return { subject, preheader, ...layout({
      t, lang: c.lang, label: labels(t).account, preheader, heading: subject,
      parts: [
        part.meter(`${t("{used} of {limit} used", { used: c.bytes(d.used), limit })} · ${t("Storage full")}`, 1, "danger", c),
        part.p(t("You still use {over} more than the Free plan allows, so new shares stop until you go under {limit}.", { over, limit }), { muted: true }),
        part.note(t("Your links keep working, and nothing is deleted."), "ok", c),
        aside,
      ],
      button, reason,
    }) };
  }
  const subject = which === "started"
    ? t("Pro has ended: {days} days to go under {limit}", { days: c.num(d.graceDays), limit })
    : c.count("One day left to go under {limit}", "{n} days left to go under {limit}", d.daysLeft, { limit });
  const preheader = which === "started"
    ? t("Nothing is deleted. Free up space before {date} to keep sharing.", { date: endText })
    : t("After {date}, new shares stop until you free up space. Nothing is deleted.", { date: endText });
  return { subject, preheader, ...layout({
    t, lang: c.lang, label: labels(t).account, preheader,
    heading: which === "started" ? t("Your Pro plan has ended") : subject,
    parts: [
      part.meter(t("{used} of {limit} used", { used: c.bytes(d.used), limit }), 1, "danger", c),
      part.p(t("You use {over} more than the Free plan allows. Until {date}, everything works as before.", { over, date: endText }), { muted: true }),
      part.note(t("After that, new shares stop until you go under {limit}. Nothing is deleted.", { limit }), "warn", c),
      aside,
    ],
    button, reason,
  }) };
}

/**
 * Every mail of §3.9 but the sign-in ones (src/sign-in-mail.js). `category`: the preference that turns an optional mail
 * off (accounts.mail_<category>).
 */
export const MAILS = {
  welcome: { required: true, build: welcome },
  "expiry-30": { required: false, category: "expiry", build: expiry },
  "expiry-7": { required: false, category: "expiry", build: expiry },
  "storage-80": { required: false, category: "storage", build: storage },
  "storage-full": { required: false, category: "storage", build: storage },
  "pro-welcome": { required: true, build: proWelcome },
  "payment-failed": { required: true, build: paymentFailed },
  cancelled: { required: true, build: cancelled },
  "grace-started": { required: true, build: (c, d) => grace(c, d, "started") },
  "grace-3days": { required: true, build: (c, d) => grace(c, d, "3days") },
  "grace-ended": { required: true, build: (c, d) => grace(c, d, "ended") },
};
export const MAIL_CATEGORIES = ["expiry", "storage"];
