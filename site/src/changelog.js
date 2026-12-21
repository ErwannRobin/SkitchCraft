// /changelog: public/changelog.html with two parts written in on each request, so that neither a release nor a new
// idea needs a deploy of the site:
//   <!--cooking-->   the open ideas and bugs of the public repository (REPOSITORY_URL), most voted first; each links
//                    to its issue, where a thumbs up is a vote
//   <!--releases-->  the release notes of every version, from the releases bucket (src/downloads.js), in the page's language
// Every language has its page (/fr/changelog, scripts/i18n.mjs). The words written here are read from the page's
// <template id="cl-words">, which is translated like the rest of it.
// Both are kept in Workers KV (CACHE_KEY) for FRESH_MS; an older copy is still served while a new one is fetched, and a
// part that cannot be read keeps its last copy, and one that has none is asked for again after RETRY_MS. With none, the page says where to find it on GitHub.
//
// The pull request previews have an empty bucket and no GitHub token: both parts come from PREVIEW_FILE, which
// their workflow writes before the deploy (scripts/changelog-file.mjs). The live site has no such file.
//
// Not every issue is shown (shownIssue): anyone can open one in the public repository, and the app's feedback form files
// them unread, so an issue is listed only once a maintainer wrote or sorted it.
import { REPOSITORY_URL } from "./clicks.js";
import { readReleases } from "./downloads.js";
import { json } from "./shared.js";

export const CACHE_KEY = "site:changelog";
export const PREVIEW_FILE = "/changelog-preview.json";
const FRESH_MS = 10 * 60 * 1000;
const RETRY_MS = 30 * 1000;
const MAX_ISSUES = 100;

/** Issues that are not for this page: the Cloud launch, not announced yet, and a plan of our own. */
const HIDDEN_ISSUES = new Set([242, 243, 287]);
/** The label a maintainer puts on an issue to keep it out of the page. */
const HIDDEN_LABELS = new Set(["internal", "documentation", "dependencies", "duplicate", "wontfix", "invalid"]);
/** The label a maintainer puts on a message or on somebody's issue once it is sorted. */
const SORTED_LABEL = "user-suggestion";
const TEAM = new Set(["OWNER", "MEMBER", "COLLABORATOR"]);

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

/** Whether an issue of GitHub's list goes on the page. */
export function shownIssue(issue) {
  if (issue.pull_request || HIDDEN_ISSUES.has(issue.number)) return false;
  const labels = (issue.labels ?? []).map((l) => (typeof l === "string" ? l : l.name));
  if (labels.some((l) => HIDDEN_LABELS.has(l))) return false;
  if (!labels.includes("enhancement") && !labels.includes("bug")) return false;
  if (labels.includes(SORTED_LABEL)) return true;
  // Issues filed by the feedback form carry the token owner's name, so the author says nothing about them.
  return TEAM.has(issue.author_association) && !labels.includes("feedback");
}

/** What the page needs of an issue. */
const shortIssue = (issue) => ({
  number: issue.number,
  title: String(issue.title),
  votes: Number(issue.reactions?.["+1"]) || 0,
  bug: issue.labels.some((l) => (l.name ?? l) === "bug"),
});

export async function fetchIssues(env) {
  const headers = { Accept: "application/vnd.github+json", "X-GitHub-Api-Version": "2022-11-28", "User-Agent": "skitchcraft-site" };
  if (env.GITHUB_TOKEN) headers.Authorization = `Bearer ${env.GITHUB_TOKEN}`;
  const res = await fetch(`https://api.github.com/repos${new URL(REPOSITORY_URL).pathname}/issues?state=open&per_page=${MAX_ISSUES}`, { headers, signal: AbortSignal.timeout(5000) });
  if (!res.ok) throw new Error(`GitHub answered ${res.status}`);
  return (await res.json()).filter(shownIssue).map(shortIssue).sort((a, b) => b.votes - a.votes || b.number - a.number);
}

/** What the page needs of the releases (readReleases, or /download/releases.json). */
export const shownReleases = (releases) => releases.filter((r) => r.notes).map(({ version, date, notes, notes_i18n }) => ({ version, date, notes, notes_i18n }));

async function fetchReleases(env) {
  const shown = shownReleases(await readReleases(env.RELEASES));
  if (!shown.length) throw new Error("no release");
  return shown;
}

/** The lists written for a pull request preview, or {}. */
async function previewLists(env, origin) {
  try {
    const res = await env.ASSETS.fetch(new Request(new URL(PREVIEW_FILE, origin)));
    return res.ok ? await res.json() : {};
  } catch {
    return {};
  }
}

/** Reads both parts again and stores them; a part that fails keeps what `old` holds, or takes the preview's. */
async function refresh(env, old, origin) {
  const [issues, releases] = await Promise.allSettled([fetchIssues(env), fetchReleases(env)]);
  for (const r of [issues, releases]) if (r.status === "rejected") console.error("changelog refresh failed", String(r.reason?.message).slice(0, 120));
  const file = issues.value && releases.value ? {} : await previewLists(env, origin);
  const data = {
    at: Date.now(),
    issues: issues.value ?? file.issues ?? old?.issues ?? null,
    releases: releases.value ?? file.releases ?? old?.releases ?? null,
  };
  try {
    await env.WAITLIST.put(CACHE_KEY, JSON.stringify(data));
  } catch (error) {
    console.error("changelog cache failed", error?.name);
  }
  return data;
}

async function changelogData(env, ctx, origin) {
  let old = null;
  try {
    old = JSON.parse(await env.WAITLIST.get(CACHE_KEY));
  } catch {
    // unreadable: fetched again
  }
  const age = Date.now() - (old?.at ?? 0);
  // Something is missing: worth waiting for, but not on every request while the source is down.
  if (!old || ((!old.issues || !old.releases?.length) && age > RETRY_MS)) return refresh(env, old, origin);
  if (age > FRESH_MS) {
    const work = refresh(env, old, origin);
    if (!ctx?.waitUntil) return work;
    ctx.waitUntil(work);
  }
  return old;
}

/** The kinds of entry, by the emoji that starts each one (docs/beta.md, release notes). */
const KINDS = { "✨": "New", "🎨": "Look", "⚡": "Faster", "🧭": "Easier", "🌍": "Languages", "♿": "Accessibility", "🔒": "Privacy", "🐛": "Fixed" };

/** The entries of a release's notes: `- <emoji> title`, then indented lines. [{ kind, title, text }] */
export function parseNotes(notes) {
  const items = [];
  for (const line of notes.split("\n")) {
    const head = /^[-*]\s+(.*)$/.exec(line);
    if (head) {
      const [, mark, rest] = /^(\p{Extended_Pictographic})\uFE0F?\s*(.*)$/u.exec(head[1]) ?? [null, "", head[1]];
      const kind = KINDS[mark] ?? "";
      const title = (kind === "Fixed" ? rest.replace(/^Fixed:\s*/i, "") : rest).trim();
      items.push({ kind, title: title.charAt(0).toUpperCase() + title.slice(1), text: "" });
    } else if (/^#/.test(line)) {
      break; // the downloads, or another section that is not a change
    } else if (line.trim() && items.length) {
      const last = items.at(-1);
      last.text += `${last.text ? " " : ""}${line.trim()}`;
    }
  }
  return items;
}

const dates = (lang) => new Intl.DateTimeFormat(lang === "en" ? "en-GB" : lang, { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });

/** The English words, for a page without a <template id="cl-words">. */
const WORDS = {
  also: "Also in this release",
  unloaded: "The list could not be loaded just now.",
  releases: "The releases are also on GitHub",
  ideas: "The ideas are also on GitHub",
  nothing: "Nothing is waiting right now.",
  send: "Send the next idea",
  bug: "Bug to fix",
  idea: "Idea",
  vote: "Vote",
  onGitHub: "Vote on GitHub",
  votes: "Votes: {n}",
};

/** The words of the page: the text of each `data-k` element of its template, over the English ones. */
export function pageWords(html) {
  const template = /<template id="cl-words">([\s\S]*?)<\/template>/.exec(html)?.[1] ?? "";
  return { ...WORDS, ...Object.fromEntries([...template.matchAll(/<span [^>]*data-k="(\w+)"[^>]*>([^<]*)<\/span>/g)].map((m) => [m[1], m[2].trim()])) };
}

/** A drawing for each kind of entry (24 x 24, stroked). */
const ICONS = {
  New: '<path d="M12 3.5l2.2 6.3 6.3 2.2-6.3 2.2-2.2 6.3-2.2-6.3L3.5 12l6.3-2.200z"/>',
  Look: '<path d="M12 3.500c3.5 4 5.5 7 5.5 9.800a5.5 5.5 0 0 1-11 0c0-2.8 2-5.8 5.5-9.800z"/>',
  Faster: '<path d="M13 3 5.5 13.500H12L11 21l7.5-10.500H12z"/>',
  Easier: '<circle cx="12" cy="12" r="8.5"/><path d="m15.5 8.5-2 5-5 2 2-5z"/>',
  Languages: '<circle cx="12" cy="12" r="8.5"/><path d="M3.5 12h17M12 3.500c5 5.5 5 11.5 0 17M12 3.500c-5 5.5-5 11.5 0 17"/>',
  Accessibility: '<circle cx="12" cy="5" r="1.5"/><path d="M5 9l7 1.500L19 9M12 10.500V15l-3 5.500M12 15l3 5.5"/>',
  Privacy: '<path d="M6 11h12v9H6zM8.5 11V8a3.5 3.5 0 0 1 7 0v3"/>',
  Fixed: '<path d="m5 12.5 4.5 4.500L19 7.5"/>',
};
const kindHtml = (kind, words) => `<span class="cl-kind" data-kind="${kind}">${ICONS[kind] ? `<svg viewBox="0 0 24 24" aria-hidden="true">${ICONS[kind]}</svg>` : ""}${words[kind] ?? kind}</span>`;

/** The new features, told in full; the rest, one line each that opens on its details. With nothing new, all in full. */
function entriesHtml(items, words) {
  const isNew = items.some((i) => i.kind === "New") ? (i) => i.kind === "New" : () => true;
  const main = items.filter(isNew), more = items.filter((i) => !isNew(i));
  const full = main.map(({ kind, title, text }) => `<li>${kind === "New" ? "" : kindHtml(kind, words)}<h4>${esc(title)}</h4>${text ? `<p>${esc(text)}</p>` : ""}</li>`).join("\n");
  const lines = more.map(({ kind, title, text }) => {
    const line = `${kindHtml(kind, words)}<span>${esc(title)}</span>`;
    return `<li>${text ? `<details><summary>${line}</summary><p>${esc(text)}</p></details>` : `<div class="cl-line">${line}</div>`}</li>`;
  }).join("\n");
  return `<ul class="cl-new">\n${full}\n</ul>${more.length ? `\n<ul class="cl-more" aria-label="${esc(words.also)}">\n${lines}\n</ul>` : ""}`;
}

export function releasesHtml(releases, { lang = "en", words = WORDS } = {}) {
  if (!releases?.length) return `<p class="pg-sub">${words.unloaded} <a href="${REPOSITORY_URL}/releases">${words.releases}</a>.</p>`;
  const format = dates(lang);
  return releases.map(({ version, date, notes, notes_i18n }) => {
    const day = date && !Number.isNaN(Date.parse(date)) ? new Date(date) : null;
    const id = `v${esc(version)}`;
    return `<article class="cl-rel" id="${id}" aria-labelledby="${id}-title">
<div class="cl-ver"><h3 id="${id}-title"><a href="#${id}">${esc(version)}</a></h3>${day ? `<time datetime="${day.toISOString().slice(0, 10)}">${format.format(day)}</time>` : ""}</div>
<div class="cl-body">
${entriesHtml(parseNotes(notes_i18n?.[lang] || notes), words)}
</div>
</article>`;
  }).join("\n");
}

export function cookingHtml(issues, { lang = "en", words = WORDS } = {}) {
  const feedback = `${lang === "en" ? "" : `/${lang}`}/feedback`;
  if (issues?.length === 0) return `<p class="pg-sub">${words.nothing} <a href="${feedback}">${words.send}</a>.</p>`;
  if (!issues) return `<p class="pg-sub">${words.unloaded} <a href="${REPOSITORY_URL}/issues">${words.ideas}</a>.</p>`;
  return `<ul class="ck-list">
${issues.map(({ number, title, votes, bug }) => `<li><a class="ck-item" href="${REPOSITORY_URL}/issues/${Number(number)}"><span class="ck-title"><span lang="en" dir="auto">${esc(title)}</span><small>${bug ? words.bug : words.idea} #${Number(number)}</small></span><span class="ck-vote"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="m5 15 7-7 7 7"/></svg>${votes ? `${Number(votes)}<span class="sr"> ${words.votes.replace("{n}", Number(votes))}. ${words.onGitHub}</span>` : `${words.vote}<span class="sr">. ${words.onGitHub}</span>`}</span></a></li>`).join("\n")}
</ul>`;
}

export async function handleChangelog(request, env, ctx) {
  if (request.method !== "GET" && request.method !== "HEAD") return json({ error: "method_not_allowed" }, 405, { Allow: "GET, HEAD" });
  const { pathname } = new URL(request.url);
  const lang = /^\/([a-z]{2})\//.exec(pathname)?.[1] ?? "en";
  // A plain GET: the visitor's conditional headers are about the filled page, not about the file.
  const [asset, data] = await Promise.all([env.ASSETS.fetch(new Request(new URL(pathname, request.url))), changelogData(env, ctx, request.url)]);
  if (!asset.ok) return asset;
  const page = await asset.text();
  const options = { lang, words: pageWords(page) };
  const html = page
    .replace("<!--cooking-->", () => cookingHtml(data.issues, options))
    .replace("<!--releases-->", () => releasesHtml(data.releases, options));
  const headers = new Headers(asset.headers);
  headers.delete("ETag");
  headers.delete("Content-Length");
  headers.set("Cache-Control", "public, max-age=300");
  return new Response(request.method === "HEAD" ? null : html, { headers });
}
