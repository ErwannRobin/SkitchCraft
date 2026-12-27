import { afterEach, test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import worker from "./worker.js";
import { CACHE_KEY, cookingHtml, pageWords, parseNotes, PREVIEW_FILE, releasesHtml, shownIssue } from "./changelog.js";
import { PUBLIC } from "../scripts/i18n.mjs";

const realFetch = globalThis.fetch;
afterEach(() => { globalThis.fetch = realFetch; });
const PAGE = await readFile(`${PUBLIC}changelog.html`, "utf8");
const NOTES = "- ✨ Timed capture\n  Pick a delay.\n  Press Esc to cancel.\n- 🐛 Fixed: saving in <Downloads>\n\n## Download\n- macOS: x";

const issue = (number, title, votes, labels = ["enhancement"], more = {}) =>
  ({ number, title, labels: labels.map((name) => ({ name })), reactions: { "+1": votes }, author_association: "OWNER", ...more });

function makeEnv({ releases = true } = {}) {
  const store = new Map();
  const files = { "0.2.0/latest.json": { pub_date: "2026-12-10T22:59:51Z", notes: NOTES } };
  return {
    store,
    WAITLIST: { get: async (k) => store.get(k) ?? null, put: async (k, v) => void store.set(k, v) },
    ASSETS: { fetch: async () => new Response(PAGE, { headers: { "Content-Type": "text/html", ETag: '"x"' } }) },
    RELEASES: releases && {
      list: async () => ({ delimitedPrefixes: ["0.2.0/"], objects: [], truncated: false }),
      get: async (k) => (files[k] ? { text: async () => JSON.stringify(files[k]) } : null),
    },
  };
}
const github = (issues) => { globalThis.fetch = async () => Response.json(issues); };
const get = (env, ctx) => worker.fetch(new Request("https://skitchcraft.example/changelog"), env, ctx);

test("the page lists the ideas by votes, linked to their issue, and the releases", async () => {
  github([issue(5, "Ruler", 1), issue(6, "Pin <b>it</b>", 4)]);
  const res = await get(makeEnv());
  assert.equal(res.status, 200);
  assert.equal(res.headers.get("ETag"), null);
  const html = await res.text();
  assert.doesNotMatch(html, /<!--/);
  assert.ok(html.indexOf("/issues/6") < html.indexOf("/issues/5"));
  assert.match(html, /href="https:\/\/github\.com\/ErwannRobin\/SkitchCraft\/issues\/6"/);
  assert.match(html, /Pin &lt;b&gt;it&lt;\/b&gt;/);
  assert.match(html, /id="v0\.2\.0"[\s\S]*<time datetime="2026-12-10">December 10, 2026<\/time>/);
  assert.match(html, /Saving in &lt;Downloads&gt;/);
});

test("entries: the emoji gives the kind, the indented lines the details, and the downloads are left out", () => {
  assert.deepEqual(parseNotes(NOTES), [
    { kind: "New", title: "Timed capture", text: "Pick a delay. Press Esc to cancel." },
    { kind: "Fixed", title: "Saving in <Downloads>", text: "" },
  ]);
  assert.deepEqual(parseNotes("- ♿️ Contrast\n- plain"), [{ kind: "Accessibility", title: "Contrast", text: "" }, { kind: "", title: "Plain", text: "" }]);
});

test("only issues a maintainer wrote or sorted are shown", () => {
  assert.equal(shownIssue(issue(5, "a", 0)), true);
  assert.equal(shownIssue(issue(5, "a", 0, ["bug"])), true);
  assert.equal(shownIssue(issue(5, "a", 0, ["enhancement"], { author_association: "NONE" })), false);
  assert.equal(shownIssue(issue(5, "a", 0, ["enhancement", "user-suggestion"], { author_association: "NONE" })), true);
  assert.equal(shownIssue(issue(5, "[Idea] unread", 0, ["enhancement", "feedback"])), false);
  assert.equal(shownIssue(issue(5, "a", 0, ["enhancement", "feedback", "user-suggestion"])), true);
  assert.equal(shownIssue(issue(5, "a", 0, ["enhancement", "internal"])), false);
  assert.equal(shownIssue(issue(5, "a", 0, [])), false);
  assert.equal(shownIssue(issue(5, "a", 0, ["enhancement"], { pull_request: {} })), false);
  assert.equal(shownIssue(issue(287, "Cloud launch", 0)), false);
});

test("a fresh copy is served without asking GitHub; an old one is served, then replaced", async () => {
  const env = makeEnv();
  let calls = 0;
  globalThis.fetch = async () => { calls++; return Response.json([issue(7, "New idea", 0)]); };
  env.store.set(CACHE_KEY, JSON.stringify({ at: Date.now(), issues: [{ number: 5, title: "Old idea", votes: 0 }], releases: [{ version: "0.2.0", date: null, notes: "- x" }] }));
  assert.match(await (await get(env)).text(), /Old idea/);
  assert.equal(calls, 0);
  env.store.set(CACHE_KEY, JSON.stringify({ ...JSON.parse(env.store.get(CACHE_KEY)), at: 0 }));
  const work = [];
  assert.match(await (await get(env, { waitUntil: (p) => work.push(p) })).text(), /Old idea/);
  await Promise.all(work);
  assert.match(await (await get(env)).text(), /New idea/);
  assert.equal(calls, 1);
});

test("when GitHub or the bucket cannot be read, the last copy stays, else the page links to GitHub", async () => {
  globalThis.fetch = async () => new Response("", { status: 403 });
  const env = makeEnv({ releases: false });
  const html = await (await get(env)).text();
  assert.match(html, /SkitchCraft\/issues">The [a-z]* are also on GitHub/);
  assert.match(html, /SkitchCraft\/releases">The [a-z]* are also on GitHub/);
  env.store.set(CACHE_KEY, JSON.stringify({ at: 0, issues: [{ number: 5, title: "Old idea", votes: 1 }], releases: null }));
  assert.match(await (await get(env)).text(), /Old idea/);
  assert.match(cookingHtml([]), /Nothing is waiting/);
});

test("a part that failed is asked for again soon, without waiting for the ten minutes", async () => {
  const env = makeEnv();
  github([issue(8, "Back again", 0)]);
  const failed = (ago) => env.store.set(CACHE_KEY, JSON.stringify({ at: Date.now() - ago, issues: null, releases: null }));
  failed(5_000);
  assert.match(await (await get(env)).text(), /could not be loaded/);
  failed(60_000);
  assert.match(await (await get(env)).text(), /Back again/);
});

test("the previews read both lists from the file of their workflow", async () => {
  globalThis.fetch = async () => new Response("", { status: 403 });
  const env = makeEnv({ releases: false });
  const file = { issues: [{ number: 5, title: "From the file", votes: 2 }], releases: [{ version: "9.9.9", date: null, notes: "- ✨ Preview" }] };
  env.ASSETS.fetch = async (request) => (new URL(request.url).pathname === PREVIEW_FILE ? Response.json(file) : new Response(PAGE));
  const html = await (await get(env)).text();
  assert.match(html, /id="v9\.9\.9"/);
  assert.match(html, /From the file/);
  env.store.clear();
  env.ASSETS.fetch = async (request) => (new URL(request.url).pathname === "/changelog" ? new Response(PAGE) : new Response("not found", { status: 404 }));
  assert.match(await (await get(env)).text(), /could not be loaded/);
});

test("other methods are refused, and HEAD has no body", async () => {
  github([]);
  const env = makeEnv();
  assert.equal((await worker.fetch(new Request("https://x.example/changelog", { method: "POST" }), env)).status, 405);
  assert.equal(await (await worker.fetch(new Request("https://x.example/changelog", { method: "HEAD" }), env)).text(), "");
});

test("a page in another language has its own words, release notes and date", async () => {
  const words = pageWords('<template id="cl-words"><span data-k="idea">Idée</span><span data-k="Fixed">Corrigé</span></template>');
  const releases = [{ version: "0.2.0", date: "2026-12-10T00:00:00Z", notes: "- 🐛 English", notes_i18n: { fr: "- 🐛 Français" } }];
  const html = releasesHtml(releases, { lang: "fr", words });
  assert.match(html, /Corrigé<\/span>/);
  assert.match(html, />Français</);
  assert.match(html, /10 décembre 2026/);
  assert.match(cookingHtml([], { lang: "fr", words }), /href="\/fr\/feedback"/);
  assert.match(cookingHtml([{ number: 1, title: "x", votes: 0, bug: false }], { lang: "fr", words }), /Idée #1/);
});
