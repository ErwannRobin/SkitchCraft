// wrangler.preview-data.jsonc runs a local Worker on remote storage: it must only ever name the previews' one.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const config = (name) => JSON.parse(readFileSync(new URL(`../${name}`, import.meta.url), "utf8").replace(/^\s*\/\/.*$/gm, ""));

test("the preview-data config binds the previews' storage only", () => {
  const main = config("wrangler.jsonc");
  const dev = config("wrangler.preview-data.jsonc");
  const without = (list) => list.map(({ remote, migrations_dir, ...binding }) => binding);
  for (const kind of ["kv_namespaces", "r2_buckets", "d1_databases"]) {
    assert.ok(dev[kind].every((b) => b.remote === true), kind);
    assert.deepEqual(without(dev[kind]), without(main.previews[kind]), kind);
  }
  assert.deepEqual(dev.assets, main.assets);
  assert.equal(dev.compatibility_date, main.compatibility_date);
});
