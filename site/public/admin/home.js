// The Home tab of the admin page (app.js, which passes its helpers and the data it already loaded, so this tab asks
// the server nothing more): the chosen period, what needs attention, the latest release and where installs come from.
// The links to related pages are in the page itself (src/admin.js). User text only ever goes in textContent.
const NS = "http://www.w3.org/2000/svg";
const DAILY_CEILING_WARNING = 0.8;
const LATEST_MESSAGES = 5;

const startOfDay = (time) => new Date(time).setHours(0, 0, 0, 0);

/** Counts per local day over the `days` days that end on `now`'s, oldest first. `items` are [time, count] pairs. */
export function daily(items, days, now = Date.now()) {
  const index = new Map();
  const day = new Date(startOfDay(now));
  for (let i = days - 1; i >= 0; i--) {
    index.set(day.getTime(), i);
    day.setDate(day.getDate() - 1);
  }
  const out = Array(days).fill(0);
  for (const [time, n] of items) {
    const i = index.get(startOfDay(time));
    if (i !== undefined) out[i] += n;
  }
  return out;
}

/** How many days a period covers: `days`, or for all time (0), from the first item's day to `now`'s. */
export function span(days, items, now = Date.now()) {
  if (days) return days;
  const first = items.reduce((min, [time]) => Math.min(min, time), now);
  return Math.round((startOfDay(now) - startOfDay(first)) / 86_400_000) + 1;
}

/** The sums of the last `days` of a daily series and of the `days` before them (null when the series is too short). */
export function periods(series, days) {
  const sum = (values) => values.reduce((a, b) => a + b, 0);
  return { last: sum(series.slice(-days)), previous: series.length >= 2 * days ? sum(series.slice(-2 * days, -days)) : null };
}

/** The period's name in labels: "last 7 days", "last year" or "all time". */
export function periodName(days) {
  if (!days) return "all time";
  return days === 365 ? "last year" : `last ${days} days`;
}

/** What someone should look at, most serious first: [{ level: "critical" | "warning", text, href }]. */
export function attention({ feedback, cloud, releases }) {
  const items = [];
  const add = (level, text, href) => items.push({ level, text, href });
  const plural = (n, word, many = `${word}s`) => `${n} ${n === 1 ? word : many}`;
  if (cloud?.configured) {
    if (cloud.salt_missing) add("critical", "SHARE_SALT is not set: the share API answers 503.", "#cloud/overview");
    if (cloud.expiry_guard_at) add("critical", "The expiry job stopped itself: too many pictures were due at once.", "#cloud/overview");
    if (cloud.uploads_disabled) add("warning", "Uploads are turned off (SHARE_DISABLED).", "#cloud/overview");
    const used = cloud.last_24h.bytes / cloud.limits.globalDailyBytes;
    if (used >= DAILY_CEILING_WARNING) add("warning", `Uploads are at ${Math.round(used * 100)}% of the daily ceiling.`, "#cloud/overview");
    if (cloud.reports?.open) add("warning", `${plural(cloud.reports.open, "open report")} on shared pictures.`, "#cloud/reports");
  }
  if (releases && !releases.latest) add("critical", "No latest.json in the bucket: downloads and updates have nothing to serve.", "#releases");
  const open = (kind) => feedback?.records.filter((r) => r.kind === kind && !r.doneAt).length ?? 0;
  if (open("crash")) add("warning", `${plural(open("crash"), "crash report")} still open.`, "#feedback");
  if (open("bug")) add("warning", `${plural(open("bug"), "bug")} still open.`, "#feedback");
  return items.sort((a, b) => (a.level === "critical" ? 0 : 1) - (b.level === "critical" ? 0 : 1));
}

function sparkline(series) {
  if (series.length < 2) return null;
  const max = Math.max(1, ...series);
  const points = series.map((y, i) => `${((i / (series.length - 1)) * 100).toFixed(2)},${(28 - (y / max) * 26).toFixed(2)}`).join(" L");
  const root = document.createElementNS(NS, "svg");
  root.setAttribute("class", "spark");
  root.setAttribute("viewBox", "0 0 100 30");
  root.setAttribute("preserveAspectRatio", "none");
  root.setAttribute("role", "img");
  const title = document.createElementNS(NS, "title");
  title.textContent = `Last ${series.length} days, per day. Highest: ${Math.max(...series)}.`;
  const area = document.createElementNS(NS, "path");
  area.setAttribute("class", "area");
  area.setAttribute("d", `M${points} L100,30 L0,30 Z`);
  const line = document.createElementNS(NS, "path");
  line.setAttribute("class", "line");
  line.setAttribute("d", `M${points}`);
  root.append(title, area, line);
  return root;
}

export function createHome({ $, el, count, stamp, dayFormat, breakdown, downloadOrigin, downloadSource, downloadSystem, kindNames, targets }) {
  const fmt = (n) => count.format(n);

  const kpi = (href, label, value, lines, series) =>
    el(
      "a",
      { className: "card tile kpi", href },
      el("span", { className: "label", textContent: label }),
      el("span", { className: "value", textContent: value }),
      ...lines.map((text) => el("span", { className: "sub", textContent: text })),
      series && sparkline(series),
    );
  const waiting = (href, label, failed) => kpi(href, label, failed ? "–" : "…", [failed ? "Could not load." : "Loading…"]);

  const times = (records) => records.filter((r) => r.time !== null).map((r) => [r.time, 1]);

  function tiles({ waitlist, feedback, downloads, clicks, cloud, failed, days }) {
    const out = [];
    const name = periodName(days);
    const before = days === 365 ? "the year before" : `the ${days} days before`;
    // The series covers the period and, for a comparison, the one before it; the sparkline shows the period only.
    const measure = (items) => {
      const n = span(days, items);
      const series = daily(items, days ? 2 * n : n);
      return { ...periods(series, n), series: series.slice(-n) };
    };
    const change = ({ last, previous }) => {
      if (previous === null) return null;
      const diff = last - previous;
      if (!diff) return `Same as ${before} (${fmt(previous)})`;
      return `${diff > 0 ? "▲" : "▼"} ${fmt(Math.abs(diff))} ${diff < 0 ? "fewer" : "more"} than ${before} (${fmt(previous)})`;
    };
    const lines = (...texts) => texts.filter(Boolean);

    if (downloads) {
      const installs = downloads.records.filter((r) => r.kind === "install");
      const m = measure(times(installs));
      out.push(kpi("#downloads", `Installs · ${name}`, fmt(m.last), lines(change(m), `${fmt(installs.length)} in all`), m.series));
    } else out.push(waiting("#downloads", `Installs · ${name}`, failed.has("downloads")));

    if (waitlist) {
      const m = measure(times(waitlist.records));
      out.push(kpi("#waitlist", `Sign-ups · ${name}`, fmt(m.last), lines(change(m), `${fmt(waitlist.records.length)} on the list`), m.series));
    } else out.push(waiting("#waitlist", `Sign-ups · ${name}`, failed.has("waitlist")));

    if (feedback) {
      const m = measure(times(feedback.records));
      const open = feedback.records.filter((r) => !r.doneAt);
      const of = (kind) => open.filter((r) => r.kind === kind).length;
      out.push(kpi("#feedback", "Open feedback", fmt(open.length), [`${fmt(of("bug"))} bugs · ${fmt(of("crash"))} crashes · ${fmt(of("idea"))} ideas`, `${fmt(m.last)} received · ${name}`], m.series));
    } else out.push(waiting("#feedback", "Open feedback", failed.has("feedback")));

    // Clicks on the home page's "Star on GitHub" link (src/clicks.js); the tile opens the stargazers.
    const stars = "https://github.com/SkitchCraft/SkitchCraft/stargazers";
    if (clicks) {
      const m = measure(times(clicks.records));
      out.push(kpi(stars, `GitHub clicks · ${name}`, fmt(m.last), lines(change(m), `${fmt(clicks.records.length)} in all`), m.series));
    } else out.push(waiting(stars, `GitHub clicks · ${name}`, failed.has("clicks")));

    if (cloud?.configured) {
      // The server counts per UTC day: noon of that day is the same date in every time zone near enough.
      const m = measure(cloud.per_day.uploads.map((r) => [Date.parse(`${r.day}T12:00:00Z`), r.n]));
      out.push(kpi("#cloud/overview", `Pictures shared · ${name}`, fmt(m.last), lines(change(m), `${fmt(cloud.publications.active ?? 0)} active`), m.series));
    } else if (cloud) out.push(kpi("#cloud/overview", `Pictures shared · ${name}`, "–", ["No Cloud database here."]));
    else out.push(waiting("#cloud/overview", `Pictures shared · ${name}`, failed.has("cloud")));

    $("hm-tiles").replaceChildren(...out);
  }

  function alerts(data) {
    const items = attention(data);
    const loading = ["feedback", "releases", "cloud"].some((name) => !data[name] && !data.failed.has(name));
    const rows = items.map((i) =>
      el("li", {}, el("a", { href: i.href, className: `notice ${i.level}` }, el("b", { textContent: i.level === "critical" ? "■ Critical" : "▲ Check" }), el("span", { textContent: i.text }))),
    );
    const none = loading ? "Checking…" : data.failed.size ? "Nothing found in what could be loaded." : "✓ All clear.";
    $("hm-attention").replaceChildren(rows.length ? el("ul", {}, ...rows) : el("p", { className: "muted", textContent: none }));
  }

  function messages({ feedback, failed }) {
    const open = feedback?.records.filter((r) => !r.doneAt).slice(0, LATEST_MESSAGES) ?? [];
    const rows = open.map((r) =>
      el(
        "li",
        {},
        el(
          "a",
          { href: `#feedback/${encodeURIComponent(r.key)}`, className: "message-row" },
          el("span", { className: "kind", textContent: kindNames[r.kind] ?? r.kind }),
          el("span", { className: "preview-text", textContent: r.preview || "(empty)" }),
          el("span", { className: "muted", textContent: r.time === null ? "" : dayFormat.format(r.time) }),
        ),
      ),
    );
    const none = feedback ? "No open message." : failed.has("feedback") ? "Could not load." : "Loading…";
    $("hm-messages").replaceChildren(rows.length ? el("ul", {}, ...rows) : el("p", { className: "muted", textContent: none }));
  }

  function release({ releases, downloads, failed }) {
    const box = $("hm-release");
    const title = el("h3", { textContent: "Latest release" });
    const note = (text) => box.replaceChildren(title, el("p", { className: "muted", textContent: text }));
    if (!releases) return note(failed.has("releases") ? "Could not load." : "Loading…");
    const { latest } = releases;
    if (!latest) return note("No release is served.");
    const entry = releases.releases.find((r) => r.version === latest.version);
    const of = (kind) => (downloads ? fmt(downloads.records.filter((r) => r.kind === kind && r.version === latest.version).length) : "…");
    const facts = [
      ["Published", entry?.date ? stamp.format(Date.parse(entry.date)) : "Unknown"],
      ["Installs", of("install")],
      ["Updates", of("update")],
      ["Targets served", `${fmt(Object.keys(latest.downloads ?? {}).length)} / ${fmt(targets)}`],
      ["Targets updated in-app", fmt(latest.updates?.length ?? 0)],
    ];
    box.replaceChildren(
      title,
      el("a", { className: "version", href: "#releases", textContent: latest.version }),
      el("dl", {}, ...facts.flatMap(([k, v]) => [el("dt", { textContent: k }), el("dd", { textContent: v })])),
    );
  }

  function sources({ downloads, failed, days }) {
    const box = $("hm-sources");
    if (!downloads) return box.replaceChildren(el("div", { className: "card breakdown" }, el("p", { className: "muted", textContent: failed.has("downloads") ? "Could not load the downloads." : "Loading…" })));
    const from = new Date(startOfDay(Date.now()));
    from.setDate(from.getDate() - (days - 1));
    const recent = downloads.records.filter((r) => r.kind === "install" && r.time !== null && (!days || r.time >= from.getTime()));
    const empty = "No installs in this range.";
    box.replaceChildren(
      breakdown(`Installs by system · ${periodName(days)}`, recent, downloadSystem, empty),
      breakdown(`Installs by origin · ${periodName(days)}`, recent, downloadOrigin, empty),
      breakdown(`Installs by source · ${periodName(days)}`, recent, downloadSource, empty),
    );
  }

  /** `data`: { waitlist, feedback, downloads, clicks, releases, cloud (stats), failed: Set of names, days: the period (0: all
   * time) }; a list is null while loading. */
  function render(data) {
    tiles(data);
    alerts(data);
    messages(data);
    release(data);
    sources(data);
  }

  return { render };
}
