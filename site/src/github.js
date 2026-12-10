// Bug reports, crash reports and ideas sent as feedback become issues of the project's GitHub repository
// (`env.GITHUB_REPO`, "owner/name", a public repository), made with the Worker secret `env.GITHUB_TOKEN`. The issue
// never shows the sender's e-mail: when they gave one, the message is also kept in Workers KV for the admin page, and
// the issue and that copy link to each other (src/feedback.js). Each issue is
// labelled with its kind, the system and the app version, so they can be filtered on GitHub. GitHub creates a label the
// first time it is used. Screenshots stay in Workers KV: the issue shows them, folded, from their public address
// (SCREENSHOT_PATH in src/shared.js), which GitHub fetches through its image proxy.
// Praise and "other" stay in KV only (src/feedback.js).
import { screenshotUrl } from "./shared.js";

export const ISSUE_KINDS = new Set(["bug", "crash", "idea"]);
const KIND_LABELS = { bug: ["bug"], crash: ["bug", "crash"], idea: ["enhancement"] };
const KIND_NAMES = { bug: "Bug", crash: "Crash", idea: "Idea" };
const MAX_TITLE_LENGTH = 80;

export const canFileIssue = (record, env) =>
  ISSUE_KINDS.has(record.kind) && typeof env.GITHUB_TOKEN === "string" && env.GITHUB_TOKEN !== "" && /^[\w.-]+\/[\w.-]+$/.test(env.GITHUB_REPO ?? "");

/** The labels of the issue: "feedback", the kind's, "os:<system>" and "version:<app version>" (when known). */
export function issueLabels(record) {
  const labels = ["feedback", ...KIND_LABELS[record.kind], `os:${record.platform || "unknown"}`];
  if (record.version) labels.push(`version:${record.version}`);
  return labels;
}

/** Text that GitHub shows as typed: no @mention pings anyone, no HTML or Markdown takes effect. */
export function plain(text) {
  return text
    .replace(/[\\`*_{}[\]<>()#+\-!|~]/g, "\\$&")
    .replace(/@(?=\w)/g, "@​");
}

/** "[Bug] the first line of the message", cut to MAX_TITLE_LENGTH characters. */
export function issueTitle(record) {
  const first = record.message.split("\n").find((line) => line.trim() !== "")?.trim() ?? "";
  const prefix = `[${KIND_NAMES[record.kind]}] `;
  const room = MAX_TITLE_LENGTH - prefix.length;
  return prefix + (first.length > room ? `${first.slice(0, room - 1).trimEnd()}…` : first);
}

/** A fenced block that no run of backticks in `text` can close. */
function fenced(text) {
  const longest = Math.max(2, ...[...text.matchAll(/`+/g)].map((m) => m[0].length));
  const fence = "`".repeat(longest + 1);
  return `${fence}text\n${text}\n${fence}`;
}

/**
 * The issue's Markdown: the message as typed, a table of what came with it, and the screenshot and diagnostics folded.
 * `adminUrl` is the address of the private copy on the admin page, when the sender gave an e-mail; the e-mail itself is
 * never in the issue.
 */
export function issueBody(record, siteOrigin, adminUrl = null) {
  const shotUrl = record.screenshot ? screenshotUrl(record.screenshot, siteOrigin) : null;
  const shot = shotUrl ? `[open](${shotUrl}) (below)` : "none";
  const rows = [
    ["Kind", KIND_NAMES[record.kind]],
    ["From", { web: "the feedback page of the site", demo: "the browser demo" }[record.source] ?? "the app"],
    ["App version", record.version ? `\`${record.version}\`` : "unknown"],
    ["System", record.platform || "unknown"],
    ["Language", record.locale || "unknown"],
    ["Country", record.country || "unknown"],
    ["Reply", adminUrl ? `the sender left an e-mail, kept private: [admin page](${adminUrl})` : "no e-mail given"],
    ["Screenshot", shot],
    ["Received", record.createdAt],
  ];
  const quoted = plain(record.message).split("\n").map((line) => `> ${line}`).join("\n");
  const parts = [quoted, "", "| | |", "|---|---|", ...rows.map(([k, v]) => `| ${k} | ${v} |`)];
  if (shotUrl) parts.push("", "<details><summary>Screenshot</summary>", "", `![Screenshot](${shotUrl})`, "", "</details>");
  if (record.diagnostics) parts.push("", "<details><summary>Diagnostics</summary>", "", fenced(record.diagnostics), "", "</details>");
  parts.push("", "_Sent with SkitchCraft's feedback form._");
  return parts.join("\n");
}

async function post(env, issue) {
  return fetch(`https://api.github.com/repos/${env.GITHUB_REPO}/issues`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${env.GITHUB_TOKEN}`,
      Accept: "application/vnd.github+json",
      "X-GitHub-Api-Version": "2022-11-28",
      "Content-Type": "application/json",
      "User-Agent": "skitchcraft-site",
    },
    body: JSON.stringify(issue),
  });
}

/** Files the record as an issue; returns its address. Throws when GitHub refuses it. */
export async function fileIssue(record, env, siteOrigin, adminUrl = null) {
  const issue = { title: issueTitle(record), body: issueBody(record, siteOrigin, adminUrl), labels: issueLabels(record) };
  let res = await post(env, issue);
  // 422: a label GitHub would not take (the token may not create labels); the table still names the system and version.
  if (res.status === 422) res = await post(env, { ...issue, labels: [] });
  if (!res.ok) throw new Error(`GitHub answered ${res.status}`);
  const { html_url: url } = await res.json();
  return url;
}
