import { test } from "node:test";
import assert from "node:assert/strict";
import { attention, daily, weeks } from "../public/admin/home.js";

const noon = (day) => new Date(2026, 11, day, 12).getTime();

test("daily counts the last days, oldest first, and leaves out the others", () => {
  const series = daily([[noon(14), 1], [noon(14), 2], [noon(12), 1], [noon(1), 5], [noon(15), 5]], 3, noon(14));
  assert.deepEqual(series, [1, 0, 3]);
});

test("weeks compares the last 7 days with the 7 before", () => {
  const series = [9, ...Array(7).fill(1), ...Array(7).fill(2)];
  assert.deepEqual(weeks(series), { last: 14, previous: 7 });
});

test("attention is empty when all is well or nothing is loaded", () => {
  assert.deepEqual(attention({}), []);
  const cloud = { configured: true, last_24h: { bytes: 1 }, limits: { globalDailyBytes: 100 }, reports: {} };
  assert.deepEqual(attention({ cloud, releases: { latest: {} }, feedback: { records: [{ kind: "bug", doneAt: "x" }] } }), []);
});

test("attention lists the critical items first", () => {
  const cloud = { configured: true, salt_missing: true, last_24h: { bytes: 90 }, limits: { globalDailyBytes: 100 }, reports: { open: 2 } };
  const feedback = { records: [{ kind: "crash", doneAt: null }] };
  const items = attention({ cloud, feedback, releases: { latest: null } });
  assert.deepEqual(items.map((i) => i.level), ["critical", "critical", "warning", "warning", "warning"]);
  assert.ok(items.some((i) => i.text === "2 open reports on shared pictures." && i.href === "#cloud/reports"));
  assert.ok(items.some((i) => i.text === "1 crash report still open."));
});
