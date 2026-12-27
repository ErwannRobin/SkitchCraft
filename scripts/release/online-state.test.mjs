import assert from "node:assert/strict";
import { test } from "node:test";
import { onlineState } from "./online-state.mjs";

const mac = { version: "0.1.3", platforms: { "darwin-aarch64": {} }, downloads: { macos: "0.1.3/a.dmg" } };
const both = {
  version: "0.1.3",
  platforms: { "darwin-aarch64": {}, "windows-x86_64": {} },
  downloads: { macos: "0.1.3/a.dmg", windows: "0.1.3/a-setup.exe" },
};
const older = { version: "0.1.2", platforms: { "darwin-aarch64": {} }, downloads: { macos: "0.1.2/a.dmg" } };

test("a system is missing until the version's own manifest has it", () => {
  assert.equal(onlineState("0.1.3", { latest: null, own: null }, "macos"), "missing");
  assert.equal(onlineState("0.1.3", { latest: older, own: null }, "macos"), "missing");
  assert.equal(onlineState("0.1.3", { latest: mac, own: mac }, "windows"), "missing");
});

test("a system is online when both manifests have it", () => {
  assert.equal(onlineState("0.1.3", { latest: mac, own: mac }, "macos"), "online");
  assert.equal(onlineState("0.1.3", { latest: both, own: both }, "windows"), "online");
  assert.equal(onlineState("0.1.3", { latest: { ...mac, version: "0.1.4" }, own: mac }, "macos"), "online");
});

test("an upload stopped before latest.json is partial", () => {
  assert.equal(onlineState("0.1.3", { latest: older, own: mac }, "macos"), "partial");
  assert.equal(onlineState("0.1.3", { latest: null, own: mac }, "macos"), "partial");
  assert.equal(onlineState("0.1.3", { latest: mac, own: both }, "windows"), "partial");
});
