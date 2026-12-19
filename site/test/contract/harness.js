// The replay of recorded contract fixtures (issue #287, 5.4; README.md in this folder). A fixture is a JSON file of
// steps: each step is a request as an app version sends it, and the answer that version needs (a status, the headers
// it reads, and the fields it reads with their types or values). Answers may carry more than a fixture asks for, so
// additive changes pass (S1); every JSON answer is also checked against site/openapi.json.
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import worker from "../../src/worker.js";
import { DEVICE_KEY, OTHER_KEY, fakeEmail, makePng, makeShareEnv } from "../../src/share.fakes.js";
import { assertAnswerMatches, specPathOf } from "../openapi.js";

export const CONTRACT_DIR = new URL("./", import.meta.url);
export const ORIGIN = "https://skitchcraft.example";

/** Folders that are not app versions: `future` holds answers of a later service for the app's readers. */
const NOT_VERSIONS = new Set(["future"]);

/** The recorded versions: `unreleased`, then a folder per released version (frozen). */
export function versions() {
  return readdirSync(CONTRACT_DIR, { withFileTypes: true }).filter((e) => e.isDirectory() && !NOT_VERSIONS.has(e.name)).map((e) => e.name).sort();
}

/** The fixtures of a version: `[{ file, fixture }]`. */
export function fixtures(version) {
  const dir = new URL(`${version}/`, CONTRACT_DIR);
  return readdirSync(dir).filter((f) => f.endsWith(".json")).sort().map((file) => ({ file, fixture: JSON.parse(readFileSync(new URL(file, dir), "utf8")) }));
}

// ---- the service, with the fakes of src/share.fakes.js ----

const STRIPE_ENV = { STRIPE_SECRET_KEY: "sk_test_contract", STRIPE_WEBHOOK_SECRET: "whsec_contract", STRIPE_PRICE_MONTH: "price_m", STRIPE_PRICE_YEAR: "price_y" };

function fakeStripe() {
  return async (url) => {
    const path = new URL(url).pathname;
    if (path === "/v1/checkout/sessions") return Response.json({ id: "cs_contract", url: "https://checkout.stripe.com/c/pay/cs_contract" });
    if (path === "/v1/billing_portal/sessions") return Response.json({ url: "https://billing.stripe.com/p/session/contract" });
    return Response.json({ error: { code: "resource_missing" } }, { status: 404 });
  };
}

/** A fresh service for one fixture. `env` of the fixture: Worker variables (SHARE_LIMITS…), and `stripe: true`. */
export function serviceFor(fixture) {
  const { stripe, ...vars } = fixture.env ?? {};
  const extra = { EMAIL: fakeEmail(), ...vars };
  if (extra.SHARE_LIMITS && typeof extra.SHARE_LIMITS === "object") extra.SHARE_LIMITS = JSON.stringify(extra.SHARE_LIMITS);
  if (stripe) Object.assign(extra, STRIPE_ENV, { STRIPE_FETCH: fakeStripe() });
  return makeShareEnv(extra);
}

// ---- requests ----

/**
 * The bytes a fixture names: `png <w>x<h>` (a real PNG of that size; another size is another picture), or
 * `skitchcraft-document` (the smallest file the service takes as an editable copy).
 */
export function fileBytes(name) {
  const png = /^png (\d+)x(\d+)$/.exec(name);
  if (png) return makePng(Number(png[1]), Number(png[2]));
  if (name === "skitchcraft-document") {
    const enc = (t) => new TextEncoder().encode(t);
    const head = new Uint8Array(30);
    head.set([0x50, 0x4b, 0x03, 0x04]);
    head[26] = 8; // name length of "mimetype"
    return new Uint8Array([...head, ...enc("mimetype"), ...enc("image/openraster"), ...enc("PK skitchcraft/document.json")]);
  }
  throw new Error(`unknown file ${name}`);
}

/** Puts the saved values in `{{name}}` places, in strings, objects and lists. */
export function fill(value, vars) {
  if (typeof value === "string") {
    const whole = /^\{\{([\w.]+)\}\}$/.exec(value);
    if (whole && whole[1] in vars && typeof vars[whole[1]] !== "string") return vars[whole[1]];
    return value.replace(/\{\{([\w.]+)\}\}/g, (all, name) => {
      if (!(name in vars)) throw new Error(`no value saved for {{${name}}}`);
      return String(vars[name]);
    });
  }
  if (Array.isArray(value)) return value.map((v) => fill(v, vars));
  if (value && typeof value === "object") return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, fill(v, vars)]));
  return value;
}

/** A multipart body built as the app builds it (publish.rs, multipart_body), with its Content-Length. */
function multipart(parts) {
  const boundary = "skitchcraft-0123456789abcdef01234567";
  const enc = (t) => new TextEncoder().encode(t);
  const chunks = [];
  for (const part of parts) {
    const file = part.file ? `; filename="${part.filename ?? "file"}"` : "";
    chunks.push(enc(`--${boundary}\r\nContent-Disposition: form-data; name="${part.name}"${file}\r\n${part.type ? `Content-Type: ${part.type}\r\n` : ""}\r\n`));
    chunks.push(part.file ? fileBytes(part.file) : enc(part.json !== undefined ? JSON.stringify(part.json) : String(part.text ?? "")));
    chunks.push(enc("\r\n"));
  }
  chunks.push(enc(`--${boundary}--\r\n`));
  const body = new Uint8Array(chunks.reduce((n, c) => n + c.length, 0));
  chunks.reduce((at, c) => (body.set(c, at), at + c.length), 0);
  return { body, type: `multipart/form-data; boundary=${boundary}` };
}

export function buildRequest(step, vars) {
  const r = fill(step.request, vars);
  const headers = { "CF-Connecting-IP": "198.51.100.7", ...(r.headers ?? {}) };
  let body;
  if (r.json !== undefined) {
    body = JSON.stringify(r.json);
    headers["Content-Type"] ??= "application/json";
  } else if (r.multipart) {
    const m = multipart(r.multipart);
    body = m.body;
    headers["Content-Type"] = m.type;
    headers["Content-Length"] = String(m.body.length);
  } else if (r.file !== undefined) {
    // A raw body, as the app streams the editable copy (PUT …/document): with its length.
    body = fileBytes(r.file);
    headers["Content-Length"] = String(body.length);
  } else if (r.text !== undefined) {
    body = r.text;
  }
  return new Request(`${ORIGIN}${r.path}`, { method: r.method ?? "GET", headers, body });
}

// ---- answers ----

const TYPES = new Set(["string", "number", "integer", "boolean", "array", "object", "null", "any"]);
const typeOf = (v) => (v === null ? "null" : Array.isArray(v) ? "array" : Number.isInteger(v) ? "integer" : typeof v);

/**
 * Checks `actual` against a fixture's expectation:
 * - `"<string>"`, `"<integer|null>"`…: the type only (`number` takes integers, `any` anything present);
 * - `"~<regex>"`: a string that matches;
 * - an object: each key it names (others may be there); a list: at least that many items, each matched in order;
 * - `{"$items": n}`: a list of exactly n items; `"$length": n` in an object: exactly n keys;
 * - anything else: that value.
 */
export function match(actual, expected, at = "body") {
  if (typeof expected === "string" && /^<[a-z|]+>$/.test(expected)) {
    const types = expected.slice(1, -1).split("|");
    if (!types.every((t) => TYPES.has(t))) throw new Error(`${at}: unknown type in ${expected}`);
    const t = typeOf(actual);
    assert.ok(actual !== undefined && (types.includes("any") || types.includes(t) || (t === "integer" && types.includes("number"))), `${at}: ${JSON.stringify(actual)} is not ${expected}`);
    return;
  }
  if (typeof expected === "string" && expected.startsWith("~")) {
    assert.equal(typeof actual, "string", `${at}: not a string`);
    assert.match(actual, new RegExp(expected.slice(1)), at);
    return;
  }
  if (Array.isArray(expected)) {
    assert.ok(Array.isArray(actual), `${at}: not a list`);
    assert.ok(actual.length >= expected.length, `${at}: ${actual.length} items, at least ${expected.length} expected`);
    expected.forEach((e, i) => match(actual[i], e, `${at}[${i}]`));
    return;
  }
  if (expected && typeof expected === "object" && Object.keys(expected).join() === "$items") {
    assert.ok(Array.isArray(actual), `${at}: not a list`);
    assert.equal(actual.length, expected.$items, `${at}: number of items`);
    return;
  }
  if (expected && typeof expected === "object") {
    assert.ok(actual && typeof actual === "object" && !Array.isArray(actual), `${at}: not an object`);
    for (const [key, e] of Object.entries(expected)) {
      if (key === "$length") assert.equal(Object.keys(actual).length, e, `${at}: number of keys`);
      else {
        assert.ok(key in actual, `${at}.${key}: missing`);
        match(actual[key], e, `${at}.${key}`);
      }
    }
    return;
  }
  assert.deepEqual(actual, expected, at);
}

/** `a.b[0].c` of a value. */
const pick = (value, path) => path.split(/\.|\[(\d+)\]/).filter(Boolean).reduce((v, k) => v?.[k], value);

/** Runs one fixture against a fresh service; answers the saved values. */
export async function replay(fixture, { version = "unreleased", file = "" } = {}) {
  const env = serviceFor(fixture);
  const vars = { device_key: DEVICE_KEY, other_key: OTHER_KEY };
  const steps = [];
  for (const name of fixture.include ?? []) steps.push(...JSON.parse(readFileSync(new URL(`${version}/${name}`, CONTRACT_DIR), "utf8")).steps);
  steps.push(...fixture.steps);
  for (const [i, step] of steps.entries()) {
    const label = `${version}/${file} step ${i + 1} (${step.name ?? step.request.path})`;
    const request = buildRequest(step, vars);
    const jobs = [];
    const response = await worker.fetch(request, env, { waitUntil: (p) => jobs.push(p) });
    await Promise.all(jobs);
    // The sign-in mail of the step, if any: its code is what the person types.
    const mail = env.EMAIL.sent.at(-1);
    if (mail) {
      const code = /\b(\d{6})\b/.exec(mail.text)?.[1];
      if (code) Object.assign(vars, { "mail.code": code, "mail.wrong_code": String((Number(code[0]) + 1) % 10) + code.slice(1) });
    }
    const expect = fill(step.expect ?? {}, vars);
    const text = await response.text();
    try {
      assert.equal(response.status, expect.status ?? 200, `status (answer: ${text.slice(0, 300)})`);
      for (const [name, value] of Object.entries(expect.headers ?? {})) match(response.headers.get(name) ?? undefined, value, `header ${name}`);
      const isJson = (response.headers.get("Content-Type") ?? "").startsWith("application/json");
      const body = isJson && text ? JSON.parse(text) : text;
      if (expect.body !== undefined) match(body, expect.body);
      if (isJson && text && specPathOf(new URL(request.url).pathname)) assertAnswerMatches(request.method, new URL(request.url).pathname, response.status, body);
      for (const [name, path] of Object.entries(step.save ?? {})) {
        const value = path.startsWith("header ") ? response.headers.get(path.slice(7)) : pick(body, path);
        assert.ok(value !== undefined, `save ${name}: ${path} is missing`);
        vars[name] = value;
      }
    } catch (error) {
      error.message = `${label}: ${error.message}`;
      throw error;
    }
    // `advance`: seconds that pass after the step (so that two publications are not made at the same moment).
    if (step.advance) env.advance(step.advance * 1000);
  }
  return vars;
}
