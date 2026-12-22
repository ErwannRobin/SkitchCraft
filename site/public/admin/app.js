// The admin page (src/admin.js serves it at /admin/, behind the password): Home (home.js), the waitlist, the feedback,
// the downloads, the releases and Cloud (cloud.js).
// Data comes from /admin/api/*; everything is drawn here, with no library. User text only ever goes in textContent.
import { createCloud } from "./cloud.js";
import { createHome, periodName } from "./home.js";
import { downloadOrigin } from "./origins.js";

const NS = "http://www.w3.org/2000/svg";
const DAY = 86_400_000;
const KINDS = ["bug", "idea", "praise", "crash", "other"];
const KIND_NAMES = { bug: "Bug", idea: "Idea", praise: "Praise", crash: "Crash", other: "Other" };
const KIND_PLURALS = { bug: "Bugs", idea: "Ideas", praise: "Praise", crash: "Crashes", other: "Other" };
const PLATFORM_NAMES = { macos: "macOS", windows: "Windows", linux: "Linux", unknown: "Unknown" };
const DOWNLOAD_PLATFORMS = { macos: "macOS", windows: "Windows", linux: "Linux (AppImage)", "linux-deb": "Linux (.deb)", "linux-rpm": "Linux (.rpm)", "linux-flatpak": "Linux (Flatpak)", "linux-arm64": "Linux ARM64 (AppImage)", "linux-arm64-deb": "Linux ARM64 (.deb)", "linux-arm64-rpm": "Linux ARM64 (.rpm)", "linux-arm64-flatpak": "Linux ARM64 (Flatpak)" };
const TABS = ["home", "waitlist", "feedback", "downloads", "releases", "cloud"];
const TAB_BUTTONS = TABS.slice(1); // Home has no tab: the logo opens it
const PERIODS = [7, 30, 90, 365, 0]; // days; 0 is all time
const PERIOD_KEY = "admin-period";
const TABLE_PAGE = 50;

const $ = (id) => document.getElementById(id);
const count = new Intl.NumberFormat();
const dayFormat = new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric" });
const longDay = new Intl.DateTimeFormat(undefined, { weekday: "short", year: "numeric", month: "short", day: "numeric" });
const stamp = new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" });
const languageNames = safeNames("language");
const regionNames = safeNames("region");

function safeNames(type) {
  try {
    return new Intl.DisplayNames(undefined, { type });
  } catch {
    return null;
  }
}

function named(names, code) {
  if (!code) return "Unknown";
  try {
    const name = names?.of(code);
    return name && name !== code ? `${name} (${code})` : code;
  } catch {
    return code;
  }
}

/** An element; `props` are properties (className, textContent…) or, for `attrs`, attributes. */
function el(tag, props = {}, ...children) {
  const node = document.createElement(tag);
  const { attrs, ...rest } = props;
  Object.assign(node, rest);
  for (const [name, value] of Object.entries(attrs ?? {})) node.setAttribute(name, value);
  node.append(...children.filter((c) => c != null && c !== false));
  return node;
}

function svg(tag, attrs = {}) {
  const node = document.createElementNS(NS, tag);
  for (const [name, value] of Object.entries(attrs)) node.setAttribute(name, value);
  return node;
}

// ---- dates ----

const startOfDay = (time) => {
  const d = new Date(time);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
};
/** Monday of the week of `time`, at midnight. */
const startOfWeek = (time) => {
  const d = new Date(startOfDay(time));
  d.setDate(d.getDate() - ((d.getDay() + 6) % 7));
  return d.getTime();
};
const addDays = (time, days) => {
  const d = new Date(time);
  d.setDate(d.getDate() + days);
  return d.getTime();
};
const timeOf = (record) => {
  const t = Date.parse(record.createdAt);
  return Number.isNaN(t) ? null : t;
};

/** Counts per bucket from `from` to today: [{ t, y }], buckets of one day or one week. */
function buckets(times, from, unit) {
  const start = unit === "week" ? startOfWeek : startOfDay;
  const step = unit === "week" ? 7 : 1;
  const out = [];
  const index = new Map();
  for (let t = start(from); t <= Date.now(); t = addDays(t, step)) {
    index.set(t, out.length);
    out.push({ t, y: 0 });
  }
  for (const time of times) {
    const i = index.get(start(time));
    if (i !== undefined) out[i].y++;
  }
  return out;
}

// ---- charts ----

/** A rounded max with 4 even steps: 4, 8, 20, 40, 100… */
function niceMax(value) {
  if (value <= 4) return 4;
  const power = 10 ** Math.floor(Math.log10(value / 4));
  for (const m of [1, 2, 2.5, 5, 10]) if (m * power * 4 >= value) return m * power * 4;
  return value;
}

function frame(container, points, label) {
  container.replaceChildren();
  const width = Math.max(container.clientWidth, 240);
  const height = container.clientHeight || 220;
  const m = { top: 10, right: 10, bottom: 24, left: 40 };
  const root = svg("svg", { viewBox: `0 0 ${width} ${height}`, role: "img", "aria-label": label });
  container.append(root);
  const max = niceMax(Math.max(0, ...points.map((p) => p.y)));
  const plot = { x: m.left, y: m.top, w: width - m.left - m.right, h: height - m.top - m.bottom };
  const yOf = (v) => plot.y + plot.h - (v / max) * plot.h;
  for (let i = 0; i <= 4; i++) {
    const v = (max / 4) * i;
    const y = yOf(v);
    if (i > 0) root.append(svg("line", { class: "grid", x1: plot.x, x2: plot.x + plot.w, y1: y, y2: y }));
    const text = svg("text", { class: "axis", x: plot.x - 6, y: y + 4, "text-anchor": "end" });
    text.textContent = count.format(Number.isInteger(v) ? v : Number(v.toFixed(1)));
    root.append(text);
  }
  root.append(svg("line", { class: "base", x1: plot.x, x2: plot.x + plot.w, y1: plot.y + plot.h, y2: plot.y + plot.h }));
  return { root, plot, yOf, width };
}

function xLabels(root, plot, points, xOf) {
  const n = points.length;
  const want = Math.max(2, Math.min(6, Math.floor(plot.w / 90)));
  const step = Math.max(1, Math.ceil((n - 1) / (want - 1)));
  for (let i = 0; i < n; i += step) {
    const text = svg("text", { class: "axis", x: xOf(i), y: plot.y + plot.h + 16, "text-anchor": i === 0 ? "start" : "middle" });
    text.textContent = dayFormat.format(points[i].t);
    root.append(text);
  }
}

function tooltip(container) {
  const tip = el("div", { className: "tip", hidden: true });
  container.append(tip);
  return {
    show(x, y, title, value) {
      tip.replaceChildren(el("div", { textContent: title }), el("b", { textContent: value }));
      tip.hidden = false;
      const left = Math.min(Math.max(x - tip.offsetWidth / 2, 0), container.clientWidth - tip.offsetWidth);
      tip.style.left = `${left}px`;
      tip.style.top = `${Math.max(y - tip.offsetHeight - 10, -8)}px`;
    },
    hide() {
      tip.hidden = true;
    },
  };
}

/** The hover layer: calls `onIndex(i)` with the point nearest the pointer, or -1 when it leaves. */
function hover(root, plot, n, xOf, onIndex) {
  const layer = svg("rect", { x: plot.x, y: plot.y, width: plot.w, height: plot.h, fill: "transparent" });
  root.append(layer);
  const pick = (event) => {
    const box = root.getBoundingClientRect();
    const x = ((event.clientX - box.left) / box.width) * root.viewBox.baseVal.width;
    let best = 0;
    for (let i = 1; i < n; i++) if (Math.abs(xOf(i) - x) < Math.abs(xOf(best) - x)) best = i;
    onIndex(best);
  };
  layer.addEventListener("pointermove", pick);
  layer.addEventListener("pointerdown", pick);
  layer.addEventListener("pointerleave", () => onIndex(-1));
}

function emptyChart(container, text) {
  container.replaceChildren();
  const root = svg("svg", { viewBox: "0 0 300 100", preserveAspectRatio: "xMidYMid meet" });
  const t = svg("text", { class: "empty", x: 150, y: 54, "text-anchor": "middle" });
  t.textContent = text;
  root.append(t);
  container.append(root);
}

function lineChart(container, points, { label, title }) {
  if (points.length < 2) return emptyChart(container, "Not enough days yet");
  const { root, plot, yOf } = frame(container, points, label);
  const xOf = (i) => plot.x + (i / (points.length - 1)) * plot.w;
  const path = points.map((p, i) => `${i ? "L" : "M"}${xOf(i).toFixed(1)},${yOf(p.y).toFixed(1)}`).join("");
  root.append(svg("path", { class: "area", d: `${path}L${xOf(points.length - 1)},${yOf(0)}L${xOf(0)},${yOf(0)}Z` }));
  root.append(svg("path", { class: "line", d: path }));
  xLabels(root, plot, points, xOf);
  const cross = svg("line", { class: "cross", y1: plot.y, y2: plot.y + plot.h, visibility: "hidden" });
  const dot = svg("circle", { class: "dot", r: 4.5, visibility: "hidden" });
  root.append(cross, dot);
  const tip = tooltip(container);
  hover(root, plot, points.length, xOf, (i) => {
    const visible = i >= 0 ? "visible" : "hidden";
    cross.setAttribute("visibility", visible);
    dot.setAttribute("visibility", visible);
    if (i < 0) return tip.hide();
    const x = xOf(i);
    const y = yOf(points[i].y);
    cross.setAttribute("x1", x);
    cross.setAttribute("x2", x);
    dot.setAttribute("cx", x);
    dot.setAttribute("cy", y);
    const scale = container.clientWidth / root.viewBox.baseVal.width;
    tip.show(x * scale, y * scale, title(points[i]), count.format(points[i].y));
  });
}

function barChart(container, points, { label, title }) {
  if (points.length === 0) return emptyChart(container, "Nothing yet");
  const { root, plot, yOf } = frame(container, points, label);
  const slot = plot.w / points.length;
  const gap = Math.min(2, slot * 0.25);
  const xOf = (i) => plot.x + slot * i + slot / 2;
  const bars = points.map((p, i) => {
    const top = yOf(p.y);
    const h = plot.y + plot.h - top;
    const w = Math.max(slot - gap, 1);
    const r = Math.min(4, w / 2, h);
    const x = xOf(i) - w / 2;
    // rounded at the top only, flat on the baseline
    const d = h <= 0 ? "" : `M${x},${top + h}V${top + r}Q${x},${top} ${x + r},${top}H${x + w - r}Q${x + w},${top} ${x + w},${top + r}V${top + h}Z`;
    const bar = svg("path", { class: "bar", d });
    root.append(bar);
    return bar;
  });
  xLabels(root, plot, points, xOf);
  const tip = tooltip(container);
  hover(root, plot, points.length, xOf, (i) => {
    bars.forEach((bar, j) => bar.classList.toggle("dim", i >= 0 && j !== i));
    if (i < 0) return tip.hide();
    const scale = container.clientWidth / root.viewBox.baseVal.width;
    tip.show(xOf(i) * scale, yOf(points[i].y) * scale, title(points[i]), count.format(points[i].y));
  });
}

function tile(label, value, sub) {
  return el("div", { className: "card tile" }, el("div", { className: "label", textContent: label }), el("div", { className: "value", textContent: value }), sub && el("div", { className: "sub", textContent: sub }));
}

// ---- data ----

/** The period picked last time on this browser, or 30 days. */
function storedPeriod() {
  try {
    const days = Number(localStorage.getItem(PERIOD_KEY));
    if (localStorage.getItem(PERIOD_KEY) !== null && PERIODS.includes(days)) return days;
  } catch {
    // no storage: the default
  }
  return 30;
}

const state = { tab: "home", failed: new Set(), waitlist: null, feedback: null, downloads: null, clicks: null, releases: null, days: storedPeriod(), fbKind: "", fbDone: "open", picked: null, tableAll: false, wlPlatform: "", wlSent: "", dlKind: "install", dlPlatform: "", dlCountry: "", dlOrigin: "", dlSource: "" };

async function getJson(path) {
  const response = await fetch(path, { credentials: "same-origin", cache: "no-store" });
  loginIfNeeded(response);
  if (!response.ok) throw new Error(`${path}: ${response.status}`);
  return response.json();
}

async function postJson(path, body) {
  const response = await fetch(path, {
    method: "POST",
    credentials: "same-origin",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  loginIfNeeded(response);
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error ?? String(response.status));
  return data;
}

/** The session ended (expired, or the password changed): back to the form. */
function loginIfNeeded(response) {
  if (response.status === 401) location.assign("/admin/login");
}

function setStatus(text) {
  $("status").textContent = text;
}

let cloud;
let home;

/** A link to one message (/admin/#feedback/<key>, as in the GitHub issue of a report with an e-mail) opens it. */
function openLinked() {
  const linked = /^#feedback\/(.+)$/.exec(location.hash);
  if (!linked || state.tab !== "feedback" || !state.feedback) return;
  try {
    const key = decodeURIComponent(linked[1]);
    if (state.picked !== key) void pick(key);
  } catch {
    // a broken link opens the list only
  }
}

async function load() {
  state.failed.clear();
  void cloud.load(); // on its own: a Cloud failure leaves the other tabs
  setStatus("Loading…");
  // Each list is shown as soon as it arrives, and one that fails leaves the others.
  const errors = [];
  await Promise.all(
    ["waitlist", "feedback", "downloads", "clicks", "releases"].map(async (name) => {
      try {
        const data = await getJson(`/admin/api/${name}`);
        data.records &&= data.records.map((r) => ({ ...r, time: timeOf(r) })).sort((a, b) => (b.time ?? 0) - (a.time ?? 0));
        state[name] = data;
        if (state.tab === name || state.tab === "home") render();
        if (name === "feedback") openLinked();
      } catch (error) {
        state.failed.add(name);
        errors.push(error.message);
        if (state.tab === "home") render();
      }
    }),
  );
  const pending = ["waitlist", "feedback", "downloads", "clicks"].reduce((n, name) => n + (state[name]?.pending ?? 0), 0);
  if (errors.length) setStatus(`Could not load the data (${errors.join(", ")}).`);
  else setStatus(pending ? `${count.format(pending)} older records are not counted yet: they are being indexed. Click the logo to reload.` : "");
}

function render() {
  if (state.tab === "cloud") return cloud.render();
  if (state.tab === "home") {
    const { waitlist, feedback, downloads, clicks, releases, failed } = state;
    return home.render({ waitlist, feedback, downloads, clicks, releases, failed, cloud: cloud.stats(), days: state.days });
  }
  if (!state[state.tab]) return;
  if (state.tab === "waitlist") renderWaitlist();
  else if (state.tab === "feedback") renderFeedback();
  else if (state.tab === "downloads") renderDownloads();
  else renderReleases();
}

// ---- waitlist ----

function rangeStart(records, days = state.days) {
  if (days) return addDays(startOfDay(Date.now()), -(days - 1));
  const first = records.reduce((min, r) => (r.time !== null && r.time < min ? r.time : min), Date.now());
  return startOfDay(first);
}

function renderWaitlist() {
  const { records } = state.waitlist;
  const times = records.map((r) => r.time).filter((t) => t !== null);
  const today = startOfDay(Date.now());
  const since = (days) => times.filter((t) => t >= addDays(today, -(days - 1))).length;
  const week = since(7);
  const prevWeek = times.filter((t) => t >= addDays(today, -13) && t < addDays(today, -6)).length;
  $("wl-tiles").replaceChildren(
    tile("On the list", count.format(records.length)),
    tile("Today", count.format(since(1))),
    tile("Last 7 days", count.format(week), `${count.format(prevWeek)} the 7 days before`),
    tile("Last 30 days", count.format(since(30))),
    tile("Sent", count.format(records.filter((r) => r.sentAt).length), `${count.format(records.filter((r) => !r.sentAt).length)} not yet`),
  );

  const from = rangeStart(records);
  const unit = (today - from) / DAY > 120 ? "week" : "day";
  const per = buckets(times, from, unit);
  const before = times.filter((t) => t < from).length;
  let total = before;
  const cumulative = buckets(times, from, "day").map((p) => ({ t: p.t, y: (total += p.y) }));
  lineChart($("wl-total"), cumulative, { label: "Total sign-ups over time", title: (p) => longDay.format(p.t) });
  $("wl-daily").previousElementSibling.textContent = unit === "week" ? "New sign-ups per week" : "New sign-ups per day";
  barChart($("wl-daily"), per, {
    label: `New sign-ups per ${unit}`,
    title: (p) => (unit === "week" ? `Week of ${dayFormat.format(p.t)}` : longDay.format(p.t)),
  });

  const inRange = records.filter((r) => r.time !== null && r.time >= from);
  const rangeName = periodName(state.days);
  $("wl-breakdowns").replaceChildren(
    breakdown(`Platform · ${rangeName}`, inRange, (r) => PLATFORM_NAMES[r.platform] ?? r.platform),
    breakdown(`Language · ${rangeName}`, inRange, (r) => named(languageNames, r.locale)),
    breakdown(`Country · ${rangeName}`, inRange, (r) => named(regionNames, r.country)),
    breakdown(`Source · ${rangeName}`, inRange, (r) => r.source || "Unknown"),
  );
  renderTable();
}

/** Rows of a breakdown: [name, count], most first; past 7, the smallest are summed into one "Other" row: [name, count, its rows]. */
function countRows(records, keyOf) {
  const counts = new Map();
  for (const r of records) counts.set(keyOf(r), (counts.get(keyOf(r)) ?? 0) + 1);
  let rows = [...counts].sort((a, b) => b[1] - a[1]);
  if (rows.length > 7) {
    const rest = rows.slice(6);
    rows = [...rows.slice(0, 6), [`Other (${rest.length})`, rest.reduce((sum, [, n]) => sum + n, 0), rest]];
  }
  return rows;
}

/** One row of a breakdown: its name, its count and share of `total`, and a meter. */
function breakdownRow(tag, name, n, total) {
  const share = total ? n / total : 0;
  const meter = el("span", { className: "meter", attrs: { "aria-hidden": "true" } }, el("i"));
  meter.firstChild.style.width = `${(share * 100).toFixed(1)}%`;
  return el(tag, { className: "entry" }, el("span", { className: "name", textContent: name, title: name }), el("span", { className: "count", textContent: `${count.format(n)} · ${Math.round(share * 100)}%` }), meter);
}

/** The breakdown rows opened by hand: each filter, period or window size draws the cards again, and they stay open. */
const openRows = new Set();

/** A breakdown row that opens on `items`; `id` names it in `openRows`. */
function openableRow(id, summary, items) {
  const details = el("details", { open: openRows.has(id) }, summary, el("ol", {}, ...items));
  details.addEventListener("toggle", () => (details.open ? openRows.add(id) : openRows.delete(id)));
  return el("li", {}, details);
}

/**
 * A card of counts by `keyOf`. With `detailOf`, a row whose records have more than one detail opens on a list of
 * them (the Linux row of the download platforms lists its bundles). The "Other" row opens on the
 * rows it sums. With `pickOf`, a plain row is the button it makes from one of the row's records.
 */
function breakdown(title, records, keyOf, empty = "No sign-ups in this range.", detailOf = null, pickOf = null) {
  const rows = countRows(records, keyOf);
  const list = el("ol");
  const plain = (name, n) => {
    const sample = pickOf && records.find((r) => keyOf(r) === name);
    const row = breakdownRow(sample ? "button" : "div", name, n, records.length);
    return el("li", {}, sample ? pickOf(row, sample) : row);
  };
  for (const [name, n, rest] of rows) {
    if (rest) {
      list.append(openableRow(`${title}|Other`, breakdownRow("summary", name, n, records.length), rest.map(([d, m]) => plain(d, m))));
      continue;
    }
    const inRow = detailOf ? records.filter((r) => keyOf(r) === name) : [];
    const details = detailOf ? countRows(inRow, detailOf) : [];
    if (details.length > 1 || (details.length === 1 && details[0][0] !== name)) {
      const sub = details.map(([d, m]) => el("li", {}, breakdownRow("div", d, m, records.length)));
      list.append(openableRow(`${title}|${name}`, breakdownRow("summary", name, n, records.length), sub));
    } else {
      list.append(plain(name, n));
    }
  }
  return el("div", { className: "card breakdown" }, el("h3", { textContent: title }), rows.length ? list : el("p", { className: "muted", textContent: empty }));
}

const WL_COLUMNS = [
  ["email", "E-mail"],
  ["createdAt", "Signed up"],
  ["platform", "Platform"],
  ["locale", "Language"],
  ["country", "Country"],
  ["source", "Source"],
  ["sentAt", "Sent"],
  ["tags", "Tags"],
];
const MAX_TAGS = 8;
const MAX_TAG_LENGTH = 24;

const platformOf = (r) => r.platform || "unknown";

/** The sign-ups that match the search and the Platform and Sent filters of the table header. */
function filteredWaitlist() {
  const query = $("wl-search").value.trim().toLowerCase();
  return state.waitlist.records.filter(
    (r) =>
      (!state.wlPlatform || platformOf(r) === state.wlPlatform) &&
      (!state.wlSent || Boolean(r.sentAt) === (state.wlSent === "sent")) &&
      (!query ||
        WL_COLUMNS.some(([key]) => (key === "tags" ? r.tags ?? [] : [r[key]]).some((v) => String(v ?? "").toLowerCase().includes(query)))),
  );
}

/** A header cell holding a filter menu: `options` are [value, label] pairs, "" meaning all. */
function filterHeader(name, id, options, key) {
  const select = el("select", { id, className: state[key] ? "filter on" : "filter", attrs: { "aria-label": `Filter by ${name.toLowerCase()}` } });
  for (const [value, label] of [["", `${name}: all`], ...options]) select.append(el("option", { value, textContent: label, selected: value === state[key] }));
  select.addEventListener("change", () => {
    state[key] = select.value;
    state.tableAll = false;
    renderTable();
    $(id).focus();
  });
  return el("th", { attrs: { scope: "col" } }, select);
}

function waitlistHeader() {
  const platforms = [...new Set(state.waitlist.records.map(platformOf))];
  if (state.wlPlatform && !platforms.includes(state.wlPlatform)) platforms.push(state.wlPlatform);
  const platformName = (p) => PLATFORM_NAMES[p] ?? p;
  platforms.sort((a, b) => (a === "unknown") - (b === "unknown") || platformName(a).localeCompare(platformName(b)));
  return el(
    "tr",
    {},
    ...WL_COLUMNS.map(([key, name]) => {
      if (key === "platform") return filterHeader(name, "wl-filter-platform", platforms.map((p) => [p, platformName(p)]), "wlPlatform");
      if (key === "sentAt") return filterHeader(name, "wl-filter-sent", [["sent", "Sent"], ["unsent", "Not sent"]], "wlSent");
      return el("th", { textContent: name, attrs: { scope: "col" } });
    }),
  );
}

/** An e-mail address with a button, shown on hover or focus, that copies it to the clipboard. */
function copyButton(email) {
  const button = el("button", { type: "button", className: "copy", textContent: "Copy", title: "Copy the e-mail address", attrs: { "aria-label": `Copy ${email}` } });
  let timer;
  button.addEventListener("click", async () => {
    try {
      await navigator.clipboard.writeText(email);
      button.textContent = "Copied";
      button.classList.add("done");
      clearTimeout(timer);
      timer = setTimeout(() => {
        button.textContent = "Copy";
        button.classList.remove("done");
      }, 1200);
    } catch (error) {
      setStatus(`Could not copy ${email} (${error.message}).`);
    }
  });
  return button;
}

function renderTable() {
  renderTagList();
  const rows = filteredWaitlist();
  const shown = state.tableAll ? rows : rows.slice(0, TABLE_PAGE);
  const head = waitlistHeader();
  const body = el("tbody");
  for (const r of shown) {
    body.append(
      el(
        "tr",
        {},
        el("td", { className: "email" }, el("span", { textContent: r.email }), copyButton(r.email)),
        el("td", { className: "num", textContent: r.time === null ? "" : stamp.format(r.time) }),
        el("td", { textContent: PLATFORM_NAMES[r.platform] ?? r.platform ?? "" }),
        el("td", { textContent: r.locale ?? "" }),
        el("td", { textContent: r.country ?? "" }),
        el("td", { textContent: r.source ?? "" }),
        el("td", {}, sentButton(r)),
        el("td", { className: "tags-cell" }, tagEditor(r)),
      ),
    );
  }
  const table = $("wl-table");
  table.replaceChildren(el("thead", {}, head), body);
  table.parentElement.querySelector(".more")?.remove();
  if (shown.length < rows.length) {
    const more = el("button", { className: "btn", type: "button", textContent: `Show all ${count.format(rows.length)}` });
    more.addEventListener("click", () => {
      state.tableAll = true;
      renderTable();
    });
    table.parentElement.append(el("div", { className: "more" }, more));
  } else if (rows.length === 0) {
    table.parentElement.append(el("div", { className: "more", textContent: "No sign-ups match." }));
  }
}

/** Saves `change` ({ sent } or { tags }) for the sign-up `r`, then redraws its row's data. */
async function updateSignUp(r, change) {
  try {
    const { record } = await postJson("/admin/api/waitlist/update", { email: r.email, ...change });
    Object.assign(r, record);
    setStatus("");
  } catch (error) {
    setStatus(`Could not save ${r.email} (${error.message}).`);
  }
  renderWaitlist();
}

function sentButton(r) {
  const sent = Boolean(r.sentAt);
  const time = sent ? timeOf({ createdAt: r.sentAt }) : null;
  const button = el("button", {
    type: "button",
    className: `btn small${sent ? " on" : ""}`,
    textContent: sent ? `Sent${time === null ? "" : ` · ${dayFormat.format(time)}`}` : "Mark sent",
    title: sent ? `Sent ${time === null ? "" : stamp.format(time)} · click to undo` : "Mark as sent",
    attrs: { "aria-pressed": String(sent), "aria-label": `Sent to ${r.email}` },
  });
  button.addEventListener("click", () => {
    button.disabled = true;
    updateSignUp(r, { sent: !sent });
  });
  return button;
}

/** The tag chips of a sign-up, each removable, and a field to add one (Enter or comma). */
function tagEditor(r) {
  const tags = r.tags ?? [];
  const box = el("div", { className: "tags" });
  for (const tag of tags) {
    const remove = el("button", { type: "button", textContent: "×", attrs: { "aria-label": `Remove tag ${tag}` } });
    remove.addEventListener("click", () => {
      remove.disabled = true;
      updateSignUp(r, { tags: tags.filter((t) => t !== tag) });
    });
    box.append(el("span", { className: "tag" }, el("span", { textContent: tag }), remove));
  }
  if (tags.length < MAX_TAGS) {
    const input = el("input", {
      type: "text",
      placeholder: tags.length ? "+" : "Add tag",
      maxLength: MAX_TAG_LENGTH,
      attrs: { list: "wl-tag-list", "aria-label": `Add a tag to ${r.email}` },
    });
    const add = () => {
      const tag = input.value.replace(/,/g, " ").replace(/\s+/g, " ").trim();
      if (!tag) return;
      if (tags.some((t) => t.toLowerCase() === tag.toLowerCase())) {
        input.value = "";
        return;
      }
      input.disabled = true;
      updateSignUp(r, { tags: [...tags, tag] }).then(() => document.querySelector(`input[aria-label="${CSS.escape(input.getAttribute("aria-label"))}"]`)?.focus());
    };
    input.addEventListener("keydown", (event) => {
      if (event.key === "Enter" || event.key === ",") {
        event.preventDefault();
        add();
      } else if (event.key === "Escape") {
        input.value = "";
        input.blur();
      }
    });
    input.addEventListener("change", add); // picking a suggestion
    box.append(input);
  }
  return box;
}

/** The suggestions of the tag fields: every tag in use, most used first. */
function renderTagList() {
  const counts = new Map();
  for (const r of state.waitlist.records) for (const tag of r.tags ?? []) counts.set(tag, (counts.get(tag) ?? 0) + 1);
  const options = [...counts].sort((a, b) => b[1] - a[1]).map(([tag]) => el("option", { value: tag }));
  let list = $("wl-tag-list");
  if (!list) document.body.append((list = el("datalist", { id: "wl-tag-list" })));
  list.replaceChildren(...options);
}

// Quote fields, and defuse spreadsheet formulas in user-supplied text (as scripts/export-waitlist.mjs does).
function csvCell(value) {
  let text = value == null ? "" : String(value);
  if (/^[=+\-@\t\r]/.test(text)) text = `'${text}`;
  return /[",\n\r]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
}

function downloadCsv() {
  const keys = ["email", "platform", "locale", "country", "source", "createdAt", "sentAt", "tags"];
  const value = (r, k) => (k === "tags" ? (r.tags ?? []).join("; ") : r[k]);
  const lines = [keys.join(","), ...filteredWaitlist().map((r) => keys.map((k) => csvCell(value(r, k))).join(","))];
  const url = URL.createObjectURL(new Blob([`${lines.join("\n")}\n`], { type: "text/csv" }));
  const link = el("a", { href: url, download: `waitlist-${new Date().toISOString().slice(0, 10)}.csv` });
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

// ---- feedback ----

function renderFeedback() {
  const { records } = state.feedback;
  const weekAgo = addDays(startOfDay(Date.now()), -6);
  const of = (kind) => records.filter((r) => r.kind === kind);
  const recent = (list) => `${count.format(list.filter((r) => r.time !== null && r.time >= weekAgo).length)} in the last 7 days`;
  $("fb-tiles").replaceChildren(tile("Messages", count.format(records.length), recent(records)), ...KINDS.map((k) => tile(KIND_PLURALS[k], count.format(of(k).length), recent(of(k)))));

  const times = records.map((r) => r.time).filter((t) => t !== null);
  const first = times.length ? Math.min(...times) : Date.now();
  const from = Math.max(startOfWeek(first), addDays(startOfWeek(Date.now()), -7 * 51));
  barChart($("fb-weekly"), buckets(times, from, "week"), { label: "Feedback messages per week", title: (p) => `Week of ${dayFormat.format(p.t)}` });

  const kinds = $("fb-kinds");
  kinds.replaceChildren(
    ...["", ...KINDS].map((k) => {
      const n = k ? of(k).length : records.length;
      const button = el("button", { type: "button", textContent: `${k ? KIND_NAMES[k] : "All"} ${n}`, attrs: { "aria-pressed": String(state.fbKind === k) } });
      button.addEventListener("click", () => {
        state.fbKind = k;
        renderFeedback();
      });
      return button;
    }),
  );
  const done = records.filter((r) => r.doneAt).length;
  const status = $("fb-status");
  status.replaceChildren(
    ...[["open", "Open", records.length - done], ["done", "Done", done], ["", "All", records.length]].map(([value, name, n]) => {
      const button = el("button", { type: "button", textContent: `${name} ${count.format(n)}`, attrs: { "aria-pressed": String(state.fbDone === value) } });
      button.addEventListener("click", () => {
        state.fbDone = value;
        renderFeedback();
      });
      return button;
    }),
  );
  renderInbox();
}

function renderInbox() {
  const query = $("fb-search").value.trim().toLowerCase();
  const rows = state.feedback.records.filter(
    (r) =>
      (!state.fbKind || r.kind === state.fbKind) &&
      (!state.fbDone || Boolean(r.doneAt) === (state.fbDone === "done")) &&
      (!query || [r.preview, r.email, r.version, r.platform, r.country, r.locale].some((v) => String(v ?? "").toLowerCase().includes(query))),
  );
  const list = $("fb-list");
  list.replaceChildren(
    ...rows.map((r) => {
      const meta = el(
        "span",
        { className: "meta" },
        el("span", { className: "kind", textContent: KIND_NAMES[r.kind] ?? r.kind }),
        el("span", { textContent: r.time === null ? "" : stamp.format(r.time) }),
        el("span", { textContent: [r.version && `v${r.version}`, PLATFORM_NAMES[r.platform]].filter(Boolean).join(" · ") }),
        r.shot && el("span", { textContent: "· screenshot" }),
        r.source === "web" && el("span", { textContent: "· website" }),
        r.source === "demo" && el("span", { textContent: "· demo" }),
        r.issue && el("span", { textContent: "· GitHub issue" }),
        r.doneAt && el("span", { className: "done", textContent: "✓ done" }),
      );
      const button = el("button", { type: "button", attrs: { "aria-current": String(state.picked === r.key) } }, meta, el("span", { className: "preview", textContent: r.preview || "(empty)" }));
      button.addEventListener("click", () => pick(r.key));
      return el("li", { className: r.doneAt ? "is-done" : "" }, button);
    }),
  );
  if (rows.length === 0) list.append(el("li", { className: "more", textContent: "No messages match." }));
}

async function pick(key) {
  state.picked = key;
  const hash = `#feedback/${encodeURIComponent(key)}`;
  if (location.hash !== hash) history.replaceState(null, "", hash);
  renderInbox();
  const detail = $("fb-detail");
  detail.replaceChildren(el("p", { className: "muted", textContent: "Loading…" }));
  let record;
  try {
    record = await getJson(`/admin/api/feedback/item?key=${encodeURIComponent(key)}`);
  } catch (error) {
    detail.replaceChildren(el("p", { className: "muted", textContent: `Could not load this message (${error.message}).` }));
    return;
  }
  if (state.picked !== key) return;
  const time = timeOf(record);
  const facts = [
    ["Sent", time === null ? "" : stamp.format(time)],
    ["From", { web: "Website", demo: "Browser demo" }[record.source] ?? "App"],
    ["E-mail", record.email],
    ["GitHub", record.issue],
    ["Version", record.version],
    ["Platform", PLATFORM_NAMES[record.platform] ?? record.platform],
    ["Language", record.locale && named(languageNames, record.locale)],
    ["Country", record.country && named(regionNames, record.country)],
  ].filter(([, v]) => v);
  const dl = el("dl");
  for (const [name, value] of facts) {
    const dd = el("dd");
    if (name === "E-mail") {
      dd.className = "email";
      dd.append(el("a", { href: `mailto:${value}`, textContent: value }), copyButton(value));
    }
    else if (name === "GitHub") dd.append(el("a", { href: value, target: "_blank", rel: "noopener", textContent: value.replace(/^https:\/\/github\.com\//, "") }));
    else dd.textContent = value;
    dl.append(el("dt", { textContent: name }), dd);
  }
  const shot = record.screenshot && `/admin/api/screenshot?key=${encodeURIComponent(record.screenshot)}`;
  const parts = [
    el("h3", {}, el("span", { className: "kind", textContent: KIND_NAMES[record.kind] ?? record.kind }), "Message"),
    el("p", { className: "message", textContent: record.message }),
    dl,
    shot && el("a", { href: shot, target: "_blank", rel: "noopener" }, el("img", { src: shot, alt: "Screenshot sent with the message", loading: "lazy" })),
    record.diagnostics && el("details", {}, el("summary", { textContent: "Diagnostics" }), el("pre", { textContent: record.diagnostics })),
    deleteControls(key, doneButton(key)),
  ];
  detail.replaceChildren(...parts.filter(Boolean));
}

/** "Done" while the message is open, "Done · date" (pressed, click to reopen) once handled. */
function doneButton(key) {
  const button = el("button", { type: "button" });
  const show = () => {
    const doneAt = state.feedback.records.find((r) => r.key === key)?.doneAt ?? null;
    const time = doneAt ? timeOf({ createdAt: doneAt }) : null;
    button.className = `btn${doneAt ? " on" : ""}`;
    button.textContent = doneAt ? `✓ Done${time === null ? "" : ` · ${dayFormat.format(time)}`}` : "Done";
    button.title = doneAt ? `Done ${time === null ? "" : stamp.format(time)} · click to reopen` : "Mark as done";
    button.setAttribute("aria-pressed", String(Boolean(doneAt)));
  };
  button.addEventListener("click", async () => {
    const done = button.getAttribute("aria-pressed") !== "true";
    button.disabled = true;
    try {
      const { record } = await postJson("/admin/api/feedback/update", { key, done });
      state.feedback.records = state.feedback.records.map((r) => (r.key === key ? { ...r, ...record } : r));
      setStatus("");
    } catch (error) {
      setStatus(`Could not save this message (${error.message}).`);
    }
    button.disabled = false;
    show();
    renderFeedback();
  });
  show();
  return button;
}

/** "Delete", then "Delete for good" or "Cancel": one click alone never deletes. `before` sits left of "Delete". */
function deleteControls(key, before) {
  const box = el("div", { className: "actions" });
  const ask = () => {
    const del = el("button", { type: "button", className: "btn danger", textContent: "Delete" });
    del.addEventListener("click", confirm);
    box.replaceChildren(...[before, del].filter(Boolean));
  };
  const confirm = () => {
    const yes = el("button", { type: "button", className: "btn danger solid", textContent: "Delete for good" });
    const no = el("button", { type: "button", className: "btn", textContent: "Cancel" });
    yes.addEventListener("click", async () => {
      yes.disabled = no.disabled = true;
      try {
        await postJson("/admin/api/feedback/delete", { key });
      } catch (error) {
        box.replaceChildren(el("span", { className: "muted", textContent: `Could not delete (${error.message}). ` }));
        setTimeout(ask, 3000);
        return;
      }
      state.feedback.records = state.feedback.records.filter((r) => r.key !== key);
      if (state.picked === key) {
        state.picked = null;
        $("fb-detail").replaceChildren(el("p", { className: "muted", textContent: "Message deleted." }));
      }
      renderFeedback();
    });
    no.addEventListener("click", ask);
    box.replaceChildren(el("span", { className: "muted", textContent: "Delete this message and its screenshot?" }), yes, no);
    no.focus();
  };
  ask();
  return box;
}

// ---- downloads ----

/** The site or assistant that led the visitor to ours: "Google", "ChatGPT"… */
const originOf = (r) => downloadOrigin(r, location.hostname);

/** Where a download came from: the link's ?src= tag, else the referring site, else "Direct". */
const downloadSource = (r) => (r.source ? `Link: ${r.source}` : r.referrer || "Direct or unknown");

/** The system a download is for: every Linux bundle (AppImage, .deb, .rpm, Flatpak, x86_64 or ARM64) is "Linux". */
const downloadSystem = (r) => (r.platform?.startsWith("linux") ? "Linux" : DOWNLOAD_PLATFORMS[r.platform] ?? r.platform ?? "Unknown");

/** The country code of a download; "unknown" when Cloudflare gave none (an empty value would mean "all" in the menu). */
const downloadCountry = (r) => r.country || "unknown";

/** The Platform, Country, Origin and Source menus of the Downloads tab; each lists the values of every download, most frequent first. */
function downloadFilters() {
  const menu = (name, id, key, valueOf, labelOf) => {
    const counts = new Map();
    for (const r of state.downloads.records) counts.set(valueOf(r), (counts.get(valueOf(r)) ?? 0) + 1);
    if (state[key] && !counts.has(state[key])) counts.set(state[key], 0);
    const options = [...counts].sort((a, b) => b[1] - a[1] || labelOf(a[0]).localeCompare(labelOf(b[0])));
    const select = el("select", { id, className: state[key] ? "filter boxed on" : "filter boxed", attrs: { "aria-label": `Filter downloads by ${name.toLowerCase()}` } });
    for (const [value, label] of [["", `${name}: all`], ...options.map(([v]) => [v, labelOf(v)])]) select.append(el("option", { value, textContent: label, selected: value === state[key] }));
    select.addEventListener("change", () => {
      state[key] = select.value;
      renderDownloads();
      $(id).focus();
    });
    return select;
  };
  $("dl-filters").replaceChildren(
    menu("Platform", "dl-filter-platform", "dlPlatform", (r) => r.platform ?? "", (p) => DOWNLOAD_PLATFORMS[p] ?? (p || "Unknown")),
    menu("Country", "dl-filter-country", "dlCountry", downloadCountry, (c) => (c === "unknown" ? "Unknown" : named(regionNames, c))),
    menu("Origin", "dl-filter-origin", "dlOrigin", originOf, (o) => o),
    menu("Source", "dl-filter-source", "dlSource", downloadSource, (s) => s),
  );
}

/** Makes `button` filter the Downloads tab by its value; a click on the value already picked shows all again. */
function filterButton(button, key, value) {
  const on = state[key] === value;
  button.type = "button";
  button.classList.add("pick");
  button.title = on ? "Show all again" : `Show only ${button.title || (button.querySelector(".name") ?? button).textContent}`;
  button.setAttribute("aria-pressed", String(on));
  button.addEventListener("click", () => {
    const area = button.closest("#dl-breakdowns, #dl-table");
    state[key] = on ? "" : value;
    renderDownloads();
    // The rows were drawn again: the focus goes to the same value, without moving the page.
    [...area.querySelectorAll("button.pick")].find((b) => b.dataset.key === key && b.dataset.value === value)?.focus({ preventScroll: true });
  });
  button.dataset.key = key;
  button.dataset.value = value;
  return button;
}

function renderDownloads() {
  downloadFilters();
  const all = state.downloads.records.filter(
    (r) =>
      (!state.dlPlatform || (r.platform ?? "") === state.dlPlatform) &&
      (!state.dlCountry || downloadCountry(r) === state.dlCountry) &&
      (!state.dlOrigin || originOf(r) === state.dlOrigin) &&
      (!state.dlSource || downloadSource(r) === state.dlSource),
  );
  const records = all.filter((r) => r.kind === state.dlKind);
  const times = records.map((r) => r.time).filter((t) => t !== null);
  const today = startOfDay(Date.now());
  const since = (days) => times.filter((t) => t >= addDays(today, -(days - 1))).length;
  const prevWeek = times.filter((t) => t >= addDays(today, -13) && t < addDays(today, -6)).length;
  const updates = all.filter((r) => r.kind === "update");
  $("dl-tiles").replaceChildren(
    tile("Installs", count.format(all.length - updates.length), "installers downloaded by people"),
    tile("Updates", count.format(updates.length), "fetched by the in-app updater"),
    tile("Today", count.format(since(1))),
    tile("Last 7 days", count.format(since(7)), `${count.format(prevWeek)} the 7 days before`),
    tile("Last 30 days", count.format(since(30))),
  );

  const noun = state.dlKind === "update" ? "Updates" : "Downloads";
  const from = rangeStart(records);
  const unit = (today - from) / DAY > 120 ? "week" : "day";
  let total = times.filter((t) => t < from).length;
  const cumulative = buckets(times, from, "day").map((p) => ({ t: p.t, y: (total += p.y) }));
  $("dl-total").previousElementSibling.textContent = `Total ${noun.toLowerCase()}`;
  lineChart($("dl-total"), cumulative, { label: `Total ${noun.toLowerCase()} over time`, title: (p) => longDay.format(p.t) });
  $("dl-daily").previousElementSibling.textContent = `${noun} per ${unit}`;
  barChart($("dl-daily"), buckets(times, from, unit), {
    label: `${noun} per ${unit}`,
    title: (p) => (unit === "week" ? `Week of ${dayFormat.format(p.t)}` : longDay.format(p.t)),
  });

  const inRange = records.filter((r) => r.time !== null && r.time >= from);
  const rangeName = periodName(state.days);
  const empty = "No downloads in this range.";
  $("dl-breakdowns").replaceChildren(
    breakdown(`Origin · ${rangeName}`, inRange, originOf, empty, null, (row, r) => filterButton(row, "dlOrigin", originOf(r))),
    breakdown(`Source · ${rangeName}`, inRange, downloadSource, empty, null, (row, r) => filterButton(row, "dlSource", downloadSource(r))),
    breakdown(`Platform · ${rangeName}`, inRange, downloadSystem, empty, (r) => DOWNLOAD_PLATFORMS[r.platform] ?? r.platform ?? "Unknown"),
    breakdown(`Version · ${rangeName}`, inRange, (r) => r.version || "Unknown", empty),
    breakdown(`Country · ${rangeName}`, inRange, (r) => named(regionNames, r.country), empty, null, (row, r) => filterButton(row, "dlCountry", downloadCountry(r))),
  );

  const head = el("tr", {}, ...["Time", "File", "Platform", "Origin", "Source", "Country"].map((name) => el("th", { textContent: name, attrs: { scope: "col" } })));
  const body = el("tbody");
  for (const r of records.slice(0, TABLE_PAGE)) {
    body.append(
      el(
        "tr",
        {},
        el("td", { className: "num", textContent: r.time === null ? "" : stamp.format(r.time) }),
        el("td", { textContent: r.file ?? "" }),
        el("td", { textContent: DOWNLOAD_PLATFORMS[r.platform] ?? r.platform ?? "" }),
        el("td", {}, filterButton(el("button", { textContent: originOf(r) }), "dlOrigin", originOf(r))),
        el("td", {}, filterButton(el("button", { textContent: downloadSource(r) }), "dlSource", downloadSource(r))),
        el("td", {}, r.country && filterButton(el("button", { textContent: r.country, title: named(regionNames, r.country) }), "dlCountry", r.country)),
      ),
    );
  }
  const table = $("dl-table");
  table.replaceChildren(el("thead", {}, head), body);
  table.parentElement.querySelector(".more")?.remove();
  const filtered = state.dlPlatform || state.dlCountry || state.dlOrigin || state.dlSource;
  if (records.length === 0) table.parentElement.append(el("div", { className: "more", textContent: filtered ? "No downloads match the filters." : "No downloads yet." }));
}

// ---- releases ----

const size = (bytes) => (bytes == null ? "" : bytes >= 1073741824 ? `${(bytes / 1073741824).toFixed(1)} GB` : bytes >= 1048576 ? `${(bytes / 1048576).toFixed(1)} MB` : `${count.format(Math.ceil(bytes / 1024))} KB`);

function renderReleases() {
  const { latest, releases } = state.releases;
  const links = Object.keys(DOWNLOAD_PLATFORMS);
  const served = latest?.downloads ?? {};
  const servedVersion = (link) => (typeof served[link] === "string" ? served[link].slice(0, served[link].indexOf("/")) : null);
  const live = links.filter((link) => servedVersion(link));
  $("rl-tiles").replaceChildren(
    tile("Latest version", latest?.version ?? "None", latest ? "in latest.json" : "no latest.json in the bucket"),
    tile("Versions", count.format(releases.length), "folders in the bucket"),
    tile("Targets served", `${count.format(live.length)} / ${count.format(links.length)}`, "with a /download/ link"),
    tile("In-app updates", count.format(latest?.updates?.length ?? 0), "targets the updater can update"),
  );

  const head = el("tr", {}, el("th", { textContent: "Version", attrs: { scope: "col" } }), ...links.map((link) => el("th", { textContent: DOWNLOAD_PLATFORMS[link], attrs: { scope: "col" } })));
  const now = el(
    "tr",
    { className: "now" },
    el("th", { textContent: "Served now", attrs: { scope: "row" } }),
    ...links.map((link) => el("td", { className: servedVersion(link) ? "" : "none", textContent: servedVersion(link) ?? "–", title: served[link] ?? "No link" })),
  );
  const body = el("tbody", {}, now);
  for (const r of releases) {
    const cells = links.map((link) => {
      const files = r.files.filter((f) => f.link === link);
      const isLive = files.some((f) => served[link] === `${r.version}/${f.name}`);
      const update = r.updates.includes(link);
      if (!files.length && !update) return el("td", { className: "none", textContent: "–" });
      const title = [...files.map((f) => `${f.name} (${size(f.size)})`), update ? "Signed update bundle" : ""].filter(Boolean).join("\n");
      return el(
        "td",
        { title },
        files.length ? "✓" : "",
        isLive && el("span", { className: "live", textContent: "Live" }),
        update && el("span", { className: "upd", textContent: "↻", attrs: { "aria-label": "update" } }),
      );
    });
    const label = el("th", { attrs: { scope: "row" } }, r.version, r.date ? el("div", { className: "muted", textContent: dayFormat.format(Date.parse(r.date)) }) : el("div", { className: "muted", textContent: "No manifest" }));
    body.append(el("tr", {}, label, ...cells));
  }
  $("rl-table").replaceChildren(el("thead", {}, head), body);
  $("rl-table").parentElement.querySelector(".more")?.remove();
  if (!releases.length) $("rl-table").parentElement.append(el("div", { className: "more", textContent: "No release in the bucket." }));

  const fileLink = (path, text) => el("a", { href: `/admin/api/releases/file?key=${encodeURIComponent(path)}`, textContent: text, target: "_blank", rel: "noopener" });
  $("rl-files").replaceChildren(
    ...(latest ? [el("p", { className: "muted" }, "Served manifest: ", fileLink("latest.json", "latest.json"))] : []),
    ...releases.map((r, i) => {
      const rows = r.files.map((f) =>
        el(
          "tr",
          {},
          el("td", {}, fileLink(f.path, f.name)),
          el("td", { textContent: f.link ? DOWNLOAD_PLATFORMS[f.link] ?? f.link : "" }),
          el("td", { className: "num", textContent: size(f.size) }),
          el("td", { className: "num", textContent: f.uploaded ? stamp.format(Date.parse(f.uploaded)) : "" }),
        ),
      );
      const table = el("table", {}, el("thead", {}, el("tr", {}, ...["File", "Target", "Size", "Uploaded"].map((n) => el("th", { textContent: n, attrs: { scope: "col" } })))), el("tbody", {}, ...rows));
      return el("details", { className: "card files", open: i === 0 }, el("summary", { textContent: `${r.version} · ${count.format(r.files.length)} files` }), el("div", { className: "table-wrap" }, table));
    }),
  );
}

/** Wires a .seg group of buttons: `apply(button)` sets the state, then the tab is drawn again. */
function segment(id, apply, draw) {
  const buttons = $(id).querySelectorAll("button");
  for (const button of buttons) {
    button.addEventListener("click", () => {
      apply(button);
      for (const b of buttons) b.setAttribute("aria-pressed", String(b === button));
      draw();
    });
  }
}

// ---- tabs and wiring ----

function showTab(tab, focus = false) {
  state.tab = tab;
  for (const name of TABS) $(name).hidden = name !== tab;
  // Feedback and Releases do not depend on the period: the picker keeps its place but is hidden there.
  $("period-box").style.visibility = tab === "feedback" || tab === "releases" ? "hidden" : "";
  for (const name of TAB_BUTTONS) {
    const button = $(`tab-${name}`);
    button.setAttribute("aria-selected", String(name === tab));
    // On Home no tab is picked: the first one takes the keyboard focus.
    button.tabIndex = name === tab || (tab === "home" && name === TAB_BUTTONS[0]) ? 0 : -1;
    if (focus && name === tab) button.focus();
  }
  // "#feedback/<key>" (one message open) stays while the feedback tab shows.
  const kept = tab === "feedback" && location.hash.startsWith("#feedback/");
  if (location.hash !== `#${tab}` && !kept) history.replaceState(null, "", `#${tab}`);
  render();
}

/** Opens or closes the header menu (only shown as a menu on narrow screens). */
function setMenu(open) {
  $("menu-btn").setAttribute("aria-expanded", String(open));
  $("menu-btn").closest(".top").classList.toggle("open", open);
}

/** Shows what the address names: "#<tab>", "#cloud/<view>" or "#feedback/<key>". */
function route() {
  const [tab, rest] = location.hash.slice(1).split("/");
  if (tab === "cloud" && rest) cloud.setView(rest);
  showTab(TABS.includes(tab) ? tab : "home");
  openLinked();
}

function init() {
  cloud = createCloud({ period: () => state.days, $, el, tile, count, stamp, size, getJson, postJson, segment, lineChart, barChart, buckets, breakdownRow, startOfDay, startOfWeek, addDays, onStats: (ok) => {
    if (!ok) state.failed.add("cloud");
    if (state.tab === "home") render();
  } });
  home = createHome({ $, el, count, stamp, dayFormat, breakdown, downloadOrigin: originOf, downloadSource, downloadSystem, kindNames: KIND_NAMES, targets: Object.keys(DOWNLOAD_PLATFORMS).length });
  TAB_BUTTONS.forEach((name, i) => {
    const button = $(`tab-${name}`);
    button.addEventListener("click", () => {
      showTab(name);
      setMenu(false);
    });
    button.addEventListener("keydown", (event) => {
      const step = event.key === "ArrowRight" ? 1 : event.key === "ArrowLeft" ? -1 : 0;
      if (step) showTab(TAB_BUTTONS[(i + step + TAB_BUTTONS.length) % TAB_BUTTONS.length], true);
    });
  });
  // Narrow screens: the menu button shows the tabs and Log out; Escape or a click outside closes them.
  $("menu-btn").addEventListener("click", () => setMenu($("menu-btn").getAttribute("aria-expanded") !== "true"));
  addEventListener("keydown", (event) => {
    if (event.key === "Escape" && $("menu-btn").getAttribute("aria-expanded") === "true") {
      setMenu(false);
      $("menu-btn").focus();
    }
  });
  addEventListener("click", (event) => {
    if (!event.target.closest(".top")) setMenu(false);
  });
  // Medium screens: the tabs row hides while scrolling down and comes back when scrolling up (CSS uses .tabs-hidden).
  // Showing or hiding the row moves the page under it: scroll events during the change are ignored, or it would flicker.
  let lastY = scrollY;
  let settling = 0;
  addEventListener("scroll", () => {
    const y = Math.max(0, scrollY);
    if (performance.now() < settling) return void (lastY = y);
    if (Math.abs(y - lastY) < 6) return;
    const top = $("menu-btn").closest(".top");
    const hide = y > lastY && y > 60;
    lastY = y;
    if (hide === top.classList.contains("tabs-hidden")) return;
    top.classList.toggle("tabs-hidden", hide);
    settling = performance.now() + 300;
  }, { passive: true });
  // The logo opens Home and loads the data again.
  $("logo").addEventListener("click", (event) => {
    event.preventDefault();
    if (location.hash !== "#home") history.replaceState(null, "", "#home");
    showTab("home");
    setMenu(false);
    scrollTo(0, 0);
    void load();
  });
  // One period for every tab, kept for the next visit.
  $("period").value = String(state.days);
  $("period").addEventListener("change", () => {
    state.days = Number($("period").value);
    try {
      localStorage.setItem(PERIOD_KEY, String(state.days));
    } catch {
      // kept for this visit only
    }
    render();
  });
  segment("dl-kind", (b) => (state.dlKind = b.dataset.kind), renderDownloads);
  $("wl-search").addEventListener("input", () => {
    state.tableAll = false;
    renderTable();
  });
  $("wl-csv").addEventListener("click", downloadCsv);
  $("fb-search").addEventListener("input", renderInbox);
  let resize;
  addEventListener("resize", () => {
    clearTimeout(resize);
    resize = setTimeout(render, 150);
  });
  addEventListener("hashchange", () => {
    route();
    scrollTo(0, 0);
  });
  route();
  load();
}

init();
