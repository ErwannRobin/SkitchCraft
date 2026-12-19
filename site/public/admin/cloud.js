// The Cloud tab of the admin page (app.js, which passes its helpers): figures, shared pictures and their preview,
// reports and the security log, from /admin/api/share/* (src/share-admin.js). Pictures load only when a preview is
// opened: nobody sees a shared picture by scrolling a list. User text only ever goes in textContent.
const STATUS_NAMES = { active: "Active", expired: "Expired", deleted: "Deleted", removed: "Removed" };
const REASON_NAMES = { illegal: "Illegal content", abuse: "Harassment or abuse", privacy: "Personal information", copyright: "Copyright", spam: "Spam or scam", other: "Other" };
const REPORT_STATUSES = [["open", "Open"], ["actioned", "Actioned"], ["dismissed", "Dismissed"], ["", "All"]];
const VIEWS = ["overview", "pictures", "reports", "log"];
// What each action asks before it runs.
const CONFIRMS = {
  remove: "Remove this picture? Its links stop working and its files are deleted. This cannot be undone.",
  block_hash: "Block this file? Every copy of it is removed for good and it cannot be uploaded again.",
  suspend_owner: "Suspend this device? It cannot publish and all its links stop working.",
  reactivate_owner: "Reactivate this device? Its remaining links work again.",
  set_pro: "Give this owner Pro? The strip goes from their pictures and they get the Pro storage. A Stripe event can set the plan again.",
  set_free: "Put this owner back on Free? Nothing is deleted; the strip comes back on pictures made since stage 2.",
};

export function createCloud({ period, $, el, tile, count, stamp, size, getJson, postJson, segment, lineChart, barChart, buckets, breakdownRow, startOfDay, startOfWeek, addDays, onStats }) {
  const state = { view: "overview", stats: null, health: null, reports: null, log: null, list: null, offset: 0, owner: "", reportStatus: "open", shown: null };

  const date = (value) => (value ? stamp.format(Date.parse(value)) : "");
  const status = (text) => ($("cl-status").textContent = text);
  const cells = (...values) => values.map((v) => (v instanceof Node ? v : el("td", { textContent: v ?? "" })));
  const headRow = (names) => el("thead", {}, el("tr", {}, ...names.map((n) => el("th", { textContent: n, attrs: { scope: "col" } }))));
  const fill = (id, names, rows, empty) => {
    const table = $(id);
    table.replaceChildren(headRow(names), el("tbody", {}, ...rows));
    table.parentElement.querySelector(".more")?.remove();
    if (!rows.length) table.parentElement.append(el("div", { className: "more", textContent: empty }));
  };
  const link = (text, onClick, label) => {
    const button = el("button", { type: "button", className: "link", textContent: text, attrs: label ? { "aria-label": label } : {} });
    button.addEventListener("click", onClick);
    return button;
  };
  const previewButton = (id, title) => {
    const button = el("button", { type: "button", className: "btn small", textContent: "Preview", attrs: { "aria-label": `Preview ${title || id}` } });
    button.addEventListener("click", () => open(id));
    return button;
  };

  // ---- loading ----

  async function load() {
    status("Loading…");
    try {
      const [stats, reports, log] = await Promise.all(["stats", "reports", "log"].map((name) => getJson(`/admin/api/share/${name}`)));
      Object.assign(state, { stats, reports: reports.reports, log });
      status(stats.configured ? "" : "SkitchCraft Cloud has no database here (SHARE_DB).");
      const openCount = stats.reports?.open ?? 0;
      $("cl-badge").hidden = !openCount;
      $("cl-badge").textContent = count.format(openCount);
      render();
      onStats(true);
      void loadHealth(); // on its own: health failing leaves the rest
      await loadList();
    } catch (error) {
      status(`Could not load Cloud (${error.message}).`);
      onStats(false);
    }
  }

  async function loadHealth() {
    try {
      state.health = await getJson("/admin/api/share/health");
    } catch (error) {
      state.health = { error: error.message };
    }
    renderHealth();
  }

  /** /api/health with each part's detail and last failure, then the indicators of /api/status with their counts. */
  function renderHealth() {
    const h = state.health;
    if (!h) return;
    if (h.error) {
      $("cl-health-note").textContent = `Could not load the health (${h.error}).`;
      return;
    }
    const ms = (v) => (v === null || v === undefined ? "" : `${count.format(v)} ms`);
    const pct = (v) => (v === null || v === undefined ? "–" : `${(v * 100).toFixed(v >= 0.999 && v < 1 ? 2 : 1)}%`);
    const { health, details, status: s } = h;
    $("cl-health-note").textContent = [
      `Overall: ${health.status} (${health.time ? date(health.time) : ""}).`,
      !h.metrics && "No METRICS binding: requests are not measured.",
      !h.measuring && "CF_ACCOUNT_ID or CF_ANALYTICS_TOKEN is not set: /api/status has no indicators.",
      s.time && `Indicators of ${date(s.time)}.`,
    ].filter(Boolean).join(" ");
    const rows = [
      ...Object.entries(health.checks).map(([name, c]) => el("tr", {}, ...cells(name, c.status, "live", ms(c.ms), "", ""))),
      ...Object.entries(health.observed).map(([name, p]) =>
        el("tr", {}, ...cells(name, p.status, p.at ? date(p.at) : "never", ms(p.ms), details[name]?.detail ?? "", details[name]?.failed_at ? date(details[name].failed_at) : ""))),
    ];
    fill("cl-health", ["Part", "Status", "Last seen", "Time", "Detail", "Last failure"], rows, "");
    const windows = ["1h", "24h", "30d"];
    const w = (name) => s.windows?.[name] ?? {};
    const n = (name, kind) => {
      const c = s.counts?.[name]?.[kind];
      return c ? ` · ${count.format(c.ok + c.refused + c.error)}` : "";
    };
    const line = (label, kind, show, measured = kind) => el("tr", {}, ...cells(label, ...windows.map((name) => `${show(w(name)[kind] ?? {})}${n(name, measured)}`)));
    const served = (i) => `${pct(i.error_rate)} errors · p95 ${ms(i.p95_ms) || "–"}`;
    const v = s.volumes;
    fill("cl-indicators", ["Indicator (· requests)", "Last hour", "24 hours", "30 days"], [
      line("Publishing", "publish", (i) => `${pct(i.success_rate)} · p50 ${ms(i.p50_ms) || "–"} · p95 ${ms(i.p95_ms) || "–"}`),
      line("Share page", "share_page", served),
      line("Raw file", "raw", served),
      line("API outside uploads", "api", served),
      line("Sign-in mail", "sign_in_mail", (i) => pct(i.success_rate), "mail"),
      line("Availability (canary)", "availability", (i) => pct(i.rate), "canary"),
      ...(v ? [el("tr", {}, ...cells("Volumes", `${count.format(v.pictures.published_24h)} pictures in 24 h`, `${count.format(v.pictures.published_30d)} pictures in 30 days · ${count.format(v.payments.webhook_events_30d)} payment events`, `${count.format(v.accounts.total)} accounts · ${count.format(v.accounts.paying)} paying`))] : []),
    ], "");
  }

  let listRequest = 0;
  async function loadList() {
    const query = new URLSearchParams({ q: $("cl-search").value.trim(), status: $("cl-state").value, sort: $("cl-sort").value, owner: state.owner, offset: state.offset });
    const asked = ++listRequest;
    try {
      const list = await getJson(`/admin/api/share/publications?${query}`);
      if (asked !== listRequest) return; // a later search answered first
      state.list = list;
      renderPictures();
    } catch (error) {
      status(`Could not load the pictures (${error.message}).`);
    }
  }

  // ---- overview ----

  function renderOverview() {
    const s = state.stats;
    if (!s?.configured) return;
    const alerts = [
      s.salt_missing && "SHARE_SALT is not set: the share API answers 503.",
      s.uploads_disabled && "Uploads are turned off (SHARE_DISABLED).",
      s.expiry_guard_at && `The expiry job stopped itself on ${date(s.expiry_guard_at)}: too many pictures were due at once.`,
    ].filter(Boolean);
    $("cl-alerts").replaceChildren(...alerts.map((text) => el("p", { className: "card alert", textContent: text })));

    const of = (key) => s.publications[key] ?? 0;
    const total = Object.values(s.publications).reduce((a, b) => a + b, 0);
    const daily = Math.round((s.last_24h.bytes / s.limits.globalDailyBytes) * 100);
    $("cl-tiles").replaceChildren(
      tile("Active pictures", count.format(of("active")), `${count.format(total)} shared in all`),
      tile("Stored", size(s.stored_bytes), `${count.format(s.in_grace)} expired, not yet deleted`),
      tile("Views", count.format(s.page_views + s.raw_hits), `${count.format(s.page_views)} pages · ${count.format(s.raw_hits)} files`),
      tile("Owners", count.format(s.owners.total), `${count.format(s.owners.accounts)} accounts · ${count.format(s.owners.pro)} Pro · ${count.format(s.owners.publishers)} shared in 30 days · ${count.format(s.owners.week)} new this week`),
      tile("Open reports", count.format(s.reports.open ?? 0), `${count.format(s.reports.actioned ?? 0)} actioned · ${count.format(s.reports.dismissed ?? 0)} dismissed`),
      tile("Last 24 hours", size(s.last_24h.bytes), `${count.format(s.last_24h.attempts)} upload attempts · ${daily}% of the daily ceiling`),
      tile("Expiring", count.format(s.expiring_soon), "without a view, within 30 days"),
      tile("Moderation", count.format(of("removed")), `removed · ${count.format(s.blocked)} files blocked · ${count.format(s.owners.suspended)} suspended`),
    );

    charts();
    const card = (title, items, empty) => {
      const sum = items.reduce((n, i) => n + i.n, 0);
      const list = el("ol", {}, ...[...items].sort((a, b) => b.n - a.n).slice(0, 8).map((i) => el("li", {}, breakdownRow("div", i.name || "Unknown", i.n, sum))));
      return el("div", { className: "card breakdown" }, el("h3", { textContent: title }), items.length ? list : el("p", { className: "muted", textContent: empty }));
    };
    $("cl-breakdowns").replaceChildren(
      card("Status", Object.entries(s.publications).map(([k, n]) => ({ name: STATUS_NAMES[k] ?? k, n })), "Nothing shared yet."),
      card("Format", s.formats, "Nothing shared yet."),
      card("App version", s.versions, "Nothing shared yet."),
      card(`Refused uploads · last ${s.limits.eventDays} days`, s.refusals, "None."),
    );
    const L = s.limits;
    const limits = [
      ["Largest file", size(L.maxBytes)],
      ["Uploads per device", `${count.format(L.deviceHour)} an hour, ${count.format(L.deviceDay)} a day`],
      ["Uploads per address", `${count.format(L.ipHour)} an hour`],
      ["New devices per address", `${count.format(L.newDevicesPerIpDay)} a day`],
      ["All uploads", `${size(L.globalDailyBytes)} a day`],
      ["One picture's traffic", `${count.format(L.publicationDailyHits)} views and ${size(L.publicationDailyBytes)} a day`],
      ["Retention", `${L.retentionDays} days without a view, then ${L.graceDays} days before the files go`],
    ];
    $("cl-limits").replaceChildren(el("tbody", {}, ...limits.map(([k, v]) => el("tr", {}, ...cells(k, v)))));
  }

  /** The three activity charts, from the server's counts per UTC day. */
  function charts() {
    const { per_day: perDay } = state.stats;
    const local = (day) => {
      const [y, m, d] = day.split("-").map(Number);
      return new Date(y, m - 1, d).getTime();
    };
    const all = [...perDay.uploads, ...perDay.devices, ...perDay.reports].map((r) => local(r.day));
    const today = startOfDay(Date.now());
    const days = period();
    const from = days ? addDays(today, -(days - 1)) : Math.min(today, ...all);
    const unit = (today - from) / 86_400_000 > 120 ? "week" : "day";
    const start = unit === "week" ? startOfWeek : startOfDay;
    for (const [id, series, label] of [["cl-uploads", perDay.uploads, "Pictures shared"], ["cl-devices", perDay.devices, "New devices"], ["cl-reported", perDay.reports, "Reports received"]]) {
      const counts = new Map();
      for (const r of series) counts.set(start(local(r.day)), (counts.get(start(local(r.day))) ?? 0) + r.n);
      const points = buckets([], from, unit).map((p) => ({ t: p.t, y: counts.get(p.t) ?? 0 }));
      $(id).previousElementSibling.textContent = `${label} per ${unit}`;
      barChart($(id), points, { label: `${label} per ${unit}`, title: (p) => `${unit === "week" ? "Week of " : ""}${new Date(p.t).toLocaleDateString()}` });
    }
  }

  // ---- pictures ----

  function renderPictures() {
    const { publications, total, page_size: pageSize } = state.list;
    const chip = $("cl-owner");
    chip.hidden = !state.owner;
    if (state.owner) {
      const clear = el("button", { type: "button", textContent: "×", attrs: { "aria-label": "Show every device" } });
      clear.addEventListener("click", () => showOwner(""));
      chip.replaceChildren(`@${state.owner}`, clear);
    }
    const rows = publications.map((p) =>
      el(
        "tr",
        {},
        el("td", {}, previewButton(p.public_id, p.title)),
        el("td", { className: "title-cell", title: p.title }, link(p.title || "(no title)", () => open(p.public_id))),
        el("td", {}, statusLabel(p)),
        el("td", { className: "num", textContent: date(p.created_at) }),
        el("td", { className: "num", textContent: count.format(p.views) }),
        el("td", { className: "num", textContent: date(p.last_viewed_at) }),
        el("td", { className: "num", textContent: `${p.rendition_width} × ${p.rendition_height} · ${size(p.rendition_bytes)}` }),
        el("td", {}, link(`@${p.namespace}`, () => showOwner(p.namespace), `Pictures of ${p.namespace}`)),
      ),
    );
    fill("cl-table", ["", "Title", "Status", "Shared", "Views", "Last viewed", "Size", "Device"], rows, "No picture matches.");
    $("cl-page").textContent = total ? `${count.format(state.offset + 1)}–${count.format(state.offset + publications.length)} of ${count.format(total)}` : "";
    $("cl-prev").disabled = state.offset === 0;
    $("cl-next").disabled = state.offset + pageSize >= total;
  }

  function statusLabel(p) {
    const parts = [STATUS_NAMES[p.status] ?? p.status];
    if (p.owner_state === "suspended") parts.push("device suspended");
    if (p.owner_plan === "pro") parts.push("Pro");
    if (p.recipe && p.recipe !== "none") parts.push("strip");
    if (p.open_reports) parts.push(`${count.format(p.open_reports)} open report${p.open_reports > 1 ? "s" : ""}`);
    return el("span", { className: parts.length > 1 ? "flag" : "", textContent: parts.join(" · ") });
  }

  function showOwner(namespace) {
    state.owner = namespace;
    state.offset = 0;
    $("cl-search").value = "";
    $("cl-state").value = "";
    $("cl-dialog").close();
    showView("pictures");
    void loadList();
  }

  // ---- reports and log ----

  function renderReports() {
    const all = state.reports ?? [];
    $("cl-report-status").replaceChildren(
      ...REPORT_STATUSES.map(([value, name]) => {
        const n = value ? all.filter((r) => r.report_status === value).length : all.length;
        const button = el("button", { type: "button", textContent: `${name} ${count.format(n)}`, attrs: { "aria-pressed": String(state.reportStatus === value) } });
        button.addEventListener("click", () => {
          state.reportStatus = value;
          renderReports();
        });
        return button;
      }),
    );
    const rows = all
      .filter((r) => !state.reportStatus || r.report_status === state.reportStatus)
      .map((r) =>
        el(
          "tr",
          {},
          el("td", {}, previewButton(r.public_id, r.title)),
          el("td", { className: "num", textContent: date(r.created_at) }),
          el("td", { textContent: REASON_NAMES[r.reason] ?? r.reason }),
          el("td", { className: "wrap", textContent: r.message }),
          el("td", {}, r.email ? el("a", { href: `mailto:${r.email}`, textContent: r.email }) : ""),
          el("td", { className: "title-cell", textContent: r.title || "(no title)", title: r.title }),
          el("td", { textContent: `${STATUS_NAMES[r.status] ?? r.status}${r.owner_state === "suspended" ? " · device suspended" : ""}` }),
          el("td", { textContent: r.report_status }),
        ),
      );
    fill("cl-report-table", ["", "Received", "Reason", "Details", "From", "Picture", "Picture status", "Report"], rows, "No report here.");
  }

  function renderLog() {
    if (!state.log) return;
    const blocked = state.log.blocked.map((b) => {
      const button = el("button", { type: "button", className: "btn small", textContent: "Unblock" });
      button.addEventListener("click", () => {
        if (button.textContent === "Unblock") return void (button.textContent = "Confirm unblock");
        button.disabled = true;
        void act({ action: "unblock_hash", hash: b.content_hash });
      });
      return el("tr", {}, ...cells(date(b.created_at), `${b.content_hash.slice(0, 16)}…`, b.reason), el("td", {}, button));
    });
    fill("cl-blocked", ["Blocked", "File (SHA-256)", "Reason", ""], blocked, "No file is blocked.");
    const events = state.log.events.map((e) =>
      el(
        "tr",
        {},
        ...cells(date(e.created_at), e.kind, el("td", { className: "wrap", textContent: e.detail }), e.bytes ? size(e.bytes) : ""),
        el("td", {}, e.namespace ? link(`@${e.namespace}`, () => showOwner(e.namespace)) : ""),
        el("td", { textContent: e.address ?? "", title: "Start of the salted address hash" }),
      ),
    );
    fill("cl-events", ["Time", "Event", "Detail", "Size", "Device", "Address"], events, "No event yet.");
  }

  // ---- preview ----

  async function open(id) {
    state.shown = id;
    const dialog = $("cl-dialog");
    dialog.replaceChildren(el("p", { className: "muted", textContent: "Loading…" }));
    if (!dialog.open) dialog.showModal();
    try {
      const data = await getJson(`/admin/api/share/publication?id=${encodeURIComponent(id)}`);
      if (state.shown === id) draw(data);
    } catch (error) {
      dialog.replaceChildren(el("p", { className: "muted", textContent: `Could not load this picture (${error.message}).` }), closeButton());
    }
  }

  function closeButton() {
    const button = el("button", { type: "button", className: "btn", textContent: "Close" });
    button.addEventListener("click", () => $("cl-dialog").close());
    return button;
  }

  function draw({ publication: p, reports, owner, blocked }) {
    const src = `/admin/api/share/file?id=${encodeURIComponent(p.public_id)}`;
    const picture = p.files_dropped
      ? el("p", { className: "muted", textContent: "The file was deleted: there is nothing to preview." })
      : el("a", { href: src, target: "_blank", rel: "noopener" }, el("img", { className: "shot", src, alt: p.title || "Shared picture" }));
    const external = (url) => el("a", { href: url, target: "_blank", rel: "noopener", textContent: url });
    const facts = [
      ["Status", statusLabel(p)],
      ["Page", external(p.url)],
      ["Permanent", external(p.permanent_url)],
      ["Shared", date(p.created_at)],
      ["Views", `${count.format(p.page_views)} pages · ${count.format(p.raw_hits)} files · ${count.format(p.hits_today)} today (${size(p.bytes_today)})`],
      ["Last viewed", date(p.last_viewed_at)],
      [p.status === "active" ? "Expires" : "Ended", date(p.status === "active" ? p.expires_at : p.ended_at)],
      ["End reason", p.end_reason],
      ["File", `${p.rendition_width} × ${p.rendition_height} px · ${p.rendition_format.toUpperCase()} · ${size(p.rendition_bytes)}${blocked ? " · blocked" : ""}`],
      ["App version", p.app_version],
      ["Device", el("span", {}, link(`@${p.namespace}`, () => showOwner(p.namespace)), ` since ${date(owner.created_at)} · ${count.format(owner.publications)} shared, ${count.format(owner.active)} active, ${count.format(owner.removed)} removed`)],
    ].filter(([, v]) => v);
    const dl = el("dl", {}, ...facts.flatMap(([k, v]) => [el("dt", { textContent: k }), el("dd", {}, v)]));

    const reportList = reports.map((r) => {
      const head = el("strong", { textContent: `${REASON_NAMES[r.reason] ?? r.reason} · ${date(r.created_at)} · ${r.status}` });
      const from = r.email ? el("a", { href: `mailto:${r.email}`, textContent: r.email }) : null;
      const dismiss = r.status === "open" && el("button", { type: "button", className: "btn small", textContent: "Dismiss" });
      if (dismiss) dismiss.addEventListener("click", () => act({ id: p.public_id, action: "dismiss_report", report: r.id }, dismiss));
      return el("div", { className: "report" }, head, r.message && el("p", { textContent: r.message }), el("div", { className: "tools" }, from, dismiss));
    });

    $("cl-dialog").replaceChildren(
      el("header", {}, el("h3", { textContent: p.title || "(no title)" }), closeButton()),
      picture,
      dl,
      ...(reports.length ? [el("h4", { textContent: "Reports" }), ...reportList] : []),
      actions(p, blocked),
    );
  }

  /** The moderation buttons: each asks once, with an optional reason kept in the log. */
  function actions(p, blocked) {
    const box = el("div", { className: "actions" });
    const offer = [
      (p.status === "active" || p.status === "expired") && ["remove", "Remove"],
      !blocked && ["block_hash", "Block file"],
      p.owner_state === "suspended" ? ["reactivate_owner", "Reactivate device"] : ["suspend_owner", "Suspend device"],
      p.owner_plan === "pro" ? ["set_free", "Back to Free"] : ["set_pro", "Give Pro"],
    ].filter(Boolean);
    const ask = () =>
      box.replaceChildren(
        ...offer.map(([action, label]) => {
          const button = el("button", { type: "button", className: "btn danger", textContent: label });
          button.addEventListener("click", () => confirm(action, label));
          return button;
        }),
      );
    const confirm = (action, label) => {
      const reason = el("input", { type: "text", maxLength: 200, placeholder: "Reason (optional)", attrs: { "aria-label": "Reason" } });
      const yes = el("button", { type: "button", className: "btn danger solid", textContent: label });
      const no = el("button", { type: "button", className: "btn", textContent: "Cancel" });
      yes.addEventListener("click", () => act({ id: p.public_id, action, reason: reason.value.trim() }, yes));
      no.addEventListener("click", ask);
      box.replaceChildren(el("span", { className: "muted", textContent: CONFIRMS[action] }), reason, yes, no);
      no.focus();
    };
    ask();
    return box;
  }

  async function act(body, button) {
    if (button) button.disabled = true;
    try {
      await postJson("/admin/api/share/action", body);
    } catch (error) {
      if (button) button.disabled = false;
      status(`Could not do that (${error.message}).`);
      $("cl-dialog").close();
      return;
    }
    await load();
    if ($("cl-dialog").open && body.id) await open(body.id);
  }

  // ---- views and wiring ----

  function render() {
    for (const view of VIEWS) $(`cl-${view}`).hidden = view !== state.view;
    for (const button of $("cl-views").querySelectorAll("button")) button.setAttribute("aria-pressed", String(button.dataset.view === state.view));
    if (state.view === "overview") renderOverview();
    else if (state.view === "reports") renderReports();
    else if (state.view === "log") renderLog();
    else if (state.list) renderPictures();
  }

  function showView(view) {
    state.view = view;
    render();
  }

  segment("cl-views", (b) => (state.view = b.dataset.view), render);
  const search = () => {
    state.offset = 0;
    void loadList();
  };
  let typing;
  $("cl-search").addEventListener("input", () => {
    clearTimeout(typing);
    typing = setTimeout(search, 250);
  });
  $("cl-state").addEventListener("change", search);
  $("cl-sort").addEventListener("change", search);
  const turn = (step) => {
    state.offset = Math.max(0, state.offset + step * state.list.page_size);
    void loadList();
  };
  $("cl-prev").addEventListener("click", () => turn(-1));
  $("cl-next").addEventListener("click", () => turn(1));
  $("cl-dialog").addEventListener("close", () => (state.shown = null));
  // A click on the backdrop closes the preview.
  $("cl-dialog").addEventListener("click", (event) => event.target === $("cl-dialog") && $("cl-dialog").close());

  const setView = (view) => {
    if (VIEWS.includes(view)) state.view = view;
  };

  return { load, render, setView, stats: () => state.stats };
}
