import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import worker from "./worker.js";
import { PAGE_LINKS, wantsMarkdown } from "./agents.js";

const BASE = "https://skitchcraft.example";
const PUBLIC = new URL("../public/", import.meta.url);

/** The static assets: the Markdown page, and every other path as HTML naming itself. */
function makeEnv() {
  return {
    ASSETS: {
      fetch: async (request) => {
        const { pathname } = new URL(request.url);
        if (pathname === "/index.md") {
          return new Response("# Skitch, reinvented.\n", { headers: { "Content-Type": "text/markdown", ETag: '"md"' } });
        }
        return new Response(`<p>${pathname}</p>`, { headers: { "Content-Type": "text/html; charset=utf-8" } });
      },
    },
  };
}

const get = (path, headers = {}, method = "GET") => worker.fetch(new Request(`${BASE}${path}`, { method, headers }), makeEnv());

test("wantsMarkdown reads the Accept header", () => {
  const accepts = (value) => wantsMarkdown(new Request(BASE, { headers: value === null ? {} : { Accept: value } }));
  assert.equal(accepts(null), false);
  assert.equal(accepts("text/html,application/xhtml+xml,*/*;q=0.8"), false);
  assert.equal(accepts("text/markdown"), true);
  assert.equal(accepts("text/markdown, text/html;q=0.9"), true);
  assert.equal(accepts("text/html, Text/Markdown;q=0.5"), true);
  assert.equal(accepts("text/markdown;q=0, text/html"), false);
});

test("the home page answers in Markdown when asked", async () => {
  const res = await get("/", { Accept: "text/markdown" });
  assert.equal(res.status, 200);
  assert.equal(res.headers.get("Content-Type"), "text/markdown; charset=utf-8");
  assert.equal(res.headers.get("Vary"), "Accept");
  assert.match(res.headers.get("Link"), /<https:\/\/skitchcraft\.example\/>; rel="canonical"; type="text\/html"/);
  assert.match(await res.text(), /^# Skitch, reinvented\./);
});

test("a language page answers with the English Markdown", async () => {
  const res = await get("/fr/", { Accept: "text/markdown" });
  assert.equal(res.headers.get("Content-Type"), "text/markdown; charset=utf-8");
  assert.equal(res.headers.get("Content-Language"), "en");
  assert.match(res.headers.get("Link"), /<https:\/\/skitchcraft\.example\/fr\/>; rel="canonical"/);
});

test("HEAD in Markdown has the headers and no body", async () => {
  const res = await get("/", { Accept: "text/markdown" }, "HEAD");
  assert.equal(res.headers.get("Content-Type"), "text/markdown; charset=utf-8");
  assert.equal(await res.text(), "");
});

test("browsers still get the HTML, with Vary and the Link header", async () => {
  const res = await get("/", { Accept: "text/html,*/*;q=0.8" });
  assert.equal(res.headers.get("Content-Type"), "text/html; charset=utf-8");
  assert.equal(res.headers.get("Vary"), "Accept");
  assert.equal(res.headers.get("Link"), PAGE_LINKS);
  assert.equal(await res.text(), "<p>/</p>");
});

test("the Link header names the Markdown, the API catalog, the OpenAPI file and llms.txt", () => {
  assert.match(PAGE_LINKS, /<\/index\.md>; rel="alternate"; type="text\/markdown"/);
  assert.match(PAGE_LINKS, /<\/\.well-known\/api-catalog>; rel="api-catalog"/);
  assert.match(PAGE_LINKS, /<\/openapi\.json>; rel="service-desc"/);
  assert.match(PAGE_LINKS, /<\/llms\.txt>; rel="describedby"/);
});

test("other paths are not pages", async () => {
  const res = await get("/xx/", { Accept: "text/markdown" });
  assert.equal(res.headers.get("Content-Type"), "text/html; charset=utf-8");
  assert.equal(res.headers.get("Link"), null);
});

test("the API catalog is an RFC 9727 linkset", async () => {
  const res = await get("/.well-known/api-catalog");
  assert.equal(res.status, 200);
  assert.match(res.headers.get("Content-Type"), /^application\/linkset\+json; profile="https:\/\/www\.rfc-editor\.org\/info\/rfc9727"$/);
  const { linkset } = await res.json();
  assert.equal(linkset[0].anchor, `${BASE}/api/`);
  assert.equal(linkset[0]["service-desc"][0].href, `${BASE}/openapi.json`);
  assert.equal((await get("/.well-known/api-catalog", {}, "HEAD")).status, 200);
  assert.equal((await get("/.well-known/api-catalog", {}, "POST")).status, 405);
});

test("the static agent files are consistent", async () => {
  const read = (name) => readFile(new URL(name, PUBLIC), "utf8");
  const openapi = JSON.parse(await read("openapi.json"));
  assert.ok(openapi.paths["/api/waitlist"].post);
  assert.ok(openapi.paths["/download/{target}"].get, "the public beta downloads are listed");
  const { PLATFORM_LINKS } = await import("./downloads.js");
  assert.deepEqual(new Set(openapi.paths["/download/{target}"].get.parameters[0].schema.enum), PLATFORM_LINKS);
  const robots = await read("robots.txt");
  const groups = robots.split(/\n\s*\n/).filter((g) => /^User-agent:/m.test(g));
  assert.ok(groups.length >= 2);
  for (const group of groups) {
    assert.match(group, /^Content-Signal: search=yes, ai-input=yes, ai-train=(yes|no)$/m);
    assert.match(group, /^Disallow: \/api\/$/m);
  }
  assert.match(await read("llms.txt"), /^# SkitchCraft\n\n> /);
  assert.match(await read("index.md"), /^---\n[\s\S]*?\n---\n\n# Skitch, reinvented\.$/m);
});
