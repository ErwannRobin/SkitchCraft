// What the app hands the feedback page in its address (public/feedback-link.js).
import { test } from "node:test";
import assert from "node:assert/strict";
import { decodeFeedbackLink, platformOf } from "../public/feedback-link.js";

// Made by the app (app/src/support/feedback.ts, feedbackPageUrl): the two must keep reading each other.
const FROM_APP = "#feedback=zJc89SgRBEAbQqzRfpNA97IAs0pEgLJhosIHJgBQ9NTPN9s_QVborYmzuBYw8iRfyCKKe4PFecIhlhEdoJAssMovQzPD4eiOzJirK5vvj_RMWnCkmeNBIV3yivCbuQs2wIFUKC_xESdhijDSXKhqDwGN_iBqW60aTmk3Xd5uh7J9FOXtzH8tYj2L63pydLrcP24vzoQzFOWcSiZpUZ5NiYTHOuaHc3O7ujCg1hYUsVeG1PbLFEzeJtcDjD4DFmkin2jI8jv8ILFINlH5vU8PrDw";

const b64url = (bytes) => btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const plain = (data) => `#feedback=j${b64url(new TextEncoder().encode(JSON.stringify(data)))}`;

test("reads the app's compressed link", async () => {
  assert.deepEqual(await decodeFeedbackLink(FROM_APP), {
    kind: "crash", message: "Ça plante 💥", email: "ada@example.com", attach: false,
    diagnostics: "SkitchCraft 0.1.0\nSystem: Windows 11 (x86_64)\n\n--- last log lines ---\nINFO start",
    shot: true, version: "0.1.0", platform: "windows", locale: "fr",
  });
});

test("reads a plain link, and checks every field", async () => {
  const got = await decodeFeedbackLink(plain({ kind: "rant", message: 5, email: "x".repeat(300), version: "1.0<b>", platform: "amiga", locale: "f r", diagnostics: "d".repeat(40_000) }));
  assert.equal(got.kind, "bug");
  assert.equal(got.message, "");
  assert.equal(got.email.length, 254);
  assert.equal(got.attach, true);
  assert.equal(got.shot, false);
  assert.equal(got.version, "1.0b");
  assert.equal(got.platform, "unknown");
  assert.equal(got.locale, "fr");
  assert.equal(got.diagnostics.length, 30_000);
});

test("anything else is no link", async () => {
  for (const hash of ["", "#", "#top", "#feedback=", "#feedback=x123", "#feedback=jnot*base64", "#feedback=j" + b64url([1, 2, 3]), "#feedback=zAAAA", plain([1]), plain(null)]) {
    assert.equal(await decodeFeedbackLink(hash), null, hash);
  }
});

test("names the browser's system", () => {
  assert.equal(platformOf("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)"), "macos");
  assert.equal(platformOf("Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X)"), "unknown");
  assert.equal(platformOf("Mozilla/5.0 (Windows NT 10.0; Win64; x64)"), "windows");
  assert.equal(platformOf("Mozilla/5.0 (X11; Linux x86_64)"), "linux");
  assert.equal(platformOf("Mozilla/5.0 (Linux; Android 14)"), "unknown");
});
