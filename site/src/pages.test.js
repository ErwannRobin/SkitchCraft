// The pages of the header: the comparison, the FAQ and the changelog's frame (its content: src/changelog.test.js).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { PUBLIC } from "../scripts/i18n.mjs";

const NAMES = ["compare", "changelog", "faq"];
const read = (name) => readFile(`${PUBLIC}${name}`, "utf8");
const pages = Object.fromEntries(await Promise.all(NAMES.map(async (name) => [name, await read(`${name}.html`)])));
const privacy = await read("privacy.html");
const header = (s) => s.match(/<header class="top">[\s\S]*?<\/header>/)[0];
const graph = (s) => JSON.parse(s.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/)[1])["@graph"];
const text = (s) => s.replace(/<[^>]+>/g, "").replace(/\s+/g, " ").trim();

test("each has the shared header, its address, a description and one h1", () => {
  const shared = header(privacy);
  for (const [name, page] of Object.entries(pages)) {
    assert.equal(header(page), shared, name);
    assert.ok(page.includes(`<link rel="canonical" href="https://skitchcraft.com/${name}">`), name);
    const description = page.match(/<meta name="description" content="([^"]+)">/)[1];
    assert.ok(description.length >= 50 && description.length <= 160, `${name}: ${description.length}`);
    assert.equal(page.match(/<h1/g).length, 1, name);
    assert.equal(graph(page)[0]["@type"], "BreadcrumbList");
  }
});

test("the FAQ's structured data repeats what the page shows", () => {
  const shown = [...pages.faq.matchAll(/<summary[^>]*>([\s\S]*?)<\/summary>\s*<p[^>]*>([\s\S]*?)<\/p>/g)].map((m) => [text(m[1]), text(m[2])]);
  const faq = graph(pages.faq).find((n) => n["@type"] === "FAQPage");
  assert.ok(shown.length > 15);
  assert.deepEqual(faq.mainEntity.map((q) => [q.name, q.acceptedAnswer.text]), shown);
});

test("the comparison names the other apps without sending anybody to them", () => {
  const main = pages.compare.slice(pages.compare.indexOf("<main"), pages.compare.indexOf("<footer"));
  const out = [...main.matchAll(/href="https?:\/\/([^/"]+)/g)].map((m) => m[1]);
  assert.deepEqual([...new Set(out)], ["skitchcraft.app"]);
});

test("the links inside the pages lead to a page or a section that exists", async () => {
  for (const [name, page] of Object.entries(pages)) {
    for (const [, path, id] of page.matchAll(/<a [^>]*href="\/([a-z/]*)(?:#([\w-]+))?"/g)) {
      const target = await read(`${path || "index"}.html`);
      if (id) assert.ok(target.includes(`id="${id}"`), `${name}: /${path}#${id}`);
    }
  }
});
