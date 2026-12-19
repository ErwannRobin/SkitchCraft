// Who is calling the API (issue #287, 5.3 A and D; docs/cloud-compatibility.md, section 5). The app sends
//   User-Agent: SkitchCraft/<version> (<system>; <arch>; <channel>)
// e.g. "SkitchCraft/0.3.0 (macos; aarch64; direct)". Builds before 0.3.0 sent only "SkitchCraft/<version>"; browsers and
// the web library send anything. Nothing here trusts the header: it only counts versions and decides whether an app is
// too old to be served (426 upgrade_required).
import { apiError } from "./api-errors.js";

const APP_AGENT = /^SkitchCraft\/(\d{1,4}\.\d{1,4}\.\d{1,4}(?:-[0-9A-Za-z.-]{1,32})?)(?:\s+\(([^()]{0,120})\))?/;
const SYSTEMS = new Set(["macos", "windows", "linux"]);
const WORD = /^[a-z0-9_-]{1,16}$/;

/**
 * The app behind a User-Agent: `{ version, system, arch, channel, full }`, or null for anything that is not the app.
 * `full` is true for the form with the parentheses (0.3.0 and later): only those apps understand 426. Unknown or odd
 * values become "other"; missing ones are null.
 */
export function parseClient(userAgent) {
  const match = APP_AGENT.exec(typeof userAgent === "string" ? userAgent.trim() : "");
  if (!match) return null;
  const [, version, inside] = match;
  if (inside === undefined) return { version, system: null, arch: null, channel: null, full: false };
  const [system = "", arch = "", channel = ""] = inside.split(";").map((s) => s.trim().toLowerCase());
  const word = (s) => (WORD.test(s) ? s : "other");
  return { version, system: SYSTEMS.has(system) ? system : "other", arch: word(arch), channel: word(channel), full: true };
}

/** The app calling, from the request's User-Agent (see parseClient). */
export const clientOf = (request) => parseClient(request.headers.get("User-Agent"));

/** A short label for the events table ("0.3.0 macos aarch64 direct"), or "" for a caller that is not the app. */
export function clientLabel(client) {
  if (!client) return "";
  return [client.version, client.system, client.arch, client.channel].filter(Boolean).join(" ");
}

const parts = (v) => {
  const [core, pre = null] = v.split(/-(.*)/s);
  return { nums: core.split(".").map((n) => Number(n) || 0), pre };
};

/** Compares two versions "a.b.c[-pre]": negative when a < b. A pre-release comes before its release. */
export function compareVersions(a, b) {
  const x = parts(a);
  const y = parts(b);
  for (let i = 0; i < 3; i++) if ((x.nums[i] ?? 0) !== (y.nums[i] ?? 0)) return (x.nums[i] ?? 0) - (y.nums[i] ?? 0);
  if (x.pre === y.pre) return 0;
  if (x.pre === null) return 1;
  if (y.pre === null) return -1;
  return x.pre < y.pre ? -1 : 1;
}

/**
 * 426 upgrade_required for an app older than `MIN_APP_VERSION` (unset: no gate), else null. Only apps that send the
 * full User-Agent are gated: browsers, the web library and builds before 0.3.0 cannot understand the answer.
 * The action leads to where this build is updated: `APP_STORE_URL` for the Mac App Store build, else the site.
 */
export function upgradeGate(request, env) {
  const min = typeof env.MIN_APP_VERSION === "string" ? env.MIN_APP_VERSION.trim() : "";
  if (!/^\d{1,4}\.\d{1,4}\.\d{1,4}(?:-[0-9A-Za-z.-]{1,32})?$/.test(min)) return null;
  const client = clientOf(request);
  if (!client?.full || compareVersions(client.version, min) >= 0) return null;
  const site = `${new URL(request.url).origin}/`;
  const url = client.channel === "appstore" && /^https:\/\//.test(env.APP_STORE_URL ?? "") ? env.APP_STORE_URL : site;
  return apiError("upgrade_required", 426, {}, { action: { label: "Update SkitchCraft", url } });
}
