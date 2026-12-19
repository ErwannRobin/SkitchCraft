// Contract fixtures by app version (issue #287, 5.4): every recorded version is replayed against this Worker on every
// change, so a released app keeps getting the answers it needs. Fixtures and how to record them: test/contract/.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { fixtures, match, replay, versions } from "./contract/harness.js";

for (const version of versions()) {
  for (const { file, fixture } of fixtures(version)) {
    test(`contract ${version}/${file}: ${fixture.about ?? ""}`, () => replay(fixture, { version, file }));
  }
}

test("contract: there is an unreleased set, and each fixture says what it records", () => {
  assert.ok(versions().includes("unreleased"));
  for (const version of versions()) {
    for (const { file, fixture } of fixtures(version)) {
      assert.equal(typeof fixture.about, "string", `${version}/${file} has an about`);
      assert.ok(Array.isArray(fixture.steps) && fixture.steps.length > 0, `${version}/${file} has steps`);
    }
  }
});

test("contract: the matcher takes additive answers and refuses missing or retyped fields", () => {
  match({ id: "a", extra: 1, list: [1, 2, 3] }, { id: "a", list: [1] });
  match({ n: 3, s: null }, { n: "<number>", s: "<string|null>" });
  assert.throws(() => match({ id: "a" }, { id: "a", url: "<string>" }), /url: missing/);
  assert.throws(() => match({ width: "40" }, { width: "<integer>" }), /is not <integer>/);
  assert.throws(() => match({ list: [] }, { list: [1] }), /at least 1/);
  assert.throws(() => match({ url: "http://x" }, { url: "~^https://" }));
});

test("contract: the future samples (answers of a later service, read by the app's tests) say what they test", () => {
  const dir = new URL("./contract/future/", import.meta.url);
  const files = readdirSync(dir).filter((f) => f.endsWith(".json"));
  assert.ok(files.length >= 10);
  for (const file of files) {
    const sample = JSON.parse(readFileSync(new URL(file, dir), "utf8"));
    assert.equal(typeof sample.about, "string", `${file} has an about`);
    assert.ok(sample.answer && typeof sample.answer === "object", `${file} has an answer`);
    assert.match(sample.about, /Readers: /, `${file} names the readers that test it`);
  }
});
