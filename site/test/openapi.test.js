// The OpenAPI description (site/openapi.json) is the reference of the cloud contract (issue #287, 5.3 L). These tests
// keep it honest: it parses, every route the Worker answers under /api/share, /api/account, /api/health and
// /api/status is in it and nothing more, with the same methods, and every error code it names is one the service has.
// The answers themselves are checked against its schemas by the contract replay (contract.test.js) and below.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import worker from "../src/worker.js";
import { ERROR_MESSAGES } from "../src/api-errors.js";
import { DEVICE_KEY, makeShareEnv } from "../src/share.fakes.js";
import { assertAnswerMatches, check, spec, specRoutes } from "./openapi.js";

const ORIGIN = "https://skitchcraft.example";

/**
 * The cloud routes of the Worker, with a concrete path to probe each. The routing is a chain of tests and regular
 * expressions (src/worker.js, src/share.js, src/account.js), so this table is kept by hand; the tests below check it
 * against both the code and the OpenAPI file. `anyMethod`: the route answers every method as GET (no 405).
 */
const ROUTES = [
  { path: "/api/share/config", probe: "/api/share/config", methods: ["GET", "HEAD"] },
  { path: "/api/share/exports", probe: "/api/share/exports", methods: ["GET", "POST"] },
  { path: "/api/share/exports/batch", probe: "/api/share/exports/batch", methods: ["POST"] },
  { path: "/api/share/exports/{id}", probe: "/api/share/exports/Ab3dEf7hJk", methods: ["PATCH", "DELETE"] },
  { path: "/api/share/exports/{id}/document", probe: "/api/share/exports/Ab3dEf7hJk/document", methods: ["GET", "PUT", "DELETE"] },
  { path: "/api/share/exports/{id}/languages/{lang}", probe: "/api/share/exports/Ab3dEf7hJk/languages/fr", methods: ["PUT"] },
  { path: "/api/share/thumb/{id}", probe: "/api/share/thumb/Ab3dEf7hJk", methods: ["GET", "HEAD"] },
  { path: "/api/share/folders", probe: "/api/share/folders", methods: ["GET", "POST"] },
  { path: "/api/share/folders/{id}", probe: "/api/share/folders/f_abc", methods: ["PATCH", "DELETE"] },
  { path: "/api/share/tags", probe: "/api/share/tags", methods: ["GET"] },
  { path: "/api/share/tags/{name}", probe: "/api/share/tags/work", methods: ["PATCH", "DELETE"] },
  { path: "/api/share/reports", probe: "/api/share/reports", methods: ["POST"] },
  { path: "/api/share/oembed", probe: "/api/share/oembed", methods: ["GET"], anyMethod: true },
  { path: "/api/account", probe: "/api/account", methods: ["GET", "DELETE"] },
  { path: "/api/account/sign-in", probe: "/api/account/sign-in", methods: ["POST"] },
  { path: "/api/account/sign-in/{request}", probe: "/api/account/sign-in/ABCDEFGHJKMNPQRSTUVWXYZ2", methods: ["GET", "DELETE"] },
  { path: "/api/account/sign-in/{request}/code", probe: "/api/account/sign-in/ABCDEFGHJKMNPQRSTUVWXYZ2/code", methods: ["POST"] },
  { path: "/api/account/devices", probe: "/api/account/devices", methods: ["GET"] },
  { path: "/api/account/devices/{device}", probe: "/api/account/devices/0123456789abcdef", methods: ["DELETE"] },
  { path: "/api/account/sign-out", probe: "/api/account/sign-out", methods: ["POST"] },
  { path: "/api/account/checkout", probe: "/api/account/checkout", methods: ["POST"] },
  { path: "/api/account/portal", probe: "/api/account/portal", methods: ["POST"] },
  { path: "/api/account/web-link", probe: "/api/account/web-link", methods: ["POST"] },
  { path: "/api/health", probe: "/api/health", methods: ["GET", "HEAD"] },
  { path: "/api/status", probe: "/api/status", methods: ["GET", "HEAD"] },
];

const CLOUD = /^\/api\/(share|account|health|status)(\/|$)/;
const normal = (path) => path.replace(/\{[^}]+\}/g, "{}");

test("the OpenAPI file parses and is OpenAPI 3.1", () => {
  assert.equal(spec.openapi, "3.1.0");
  assert.ok(spec.info.description.includes("additional properties"), "states the tolerant-reading rule");
  assert.ok(Object.keys(spec.paths).length > 0);
  // Every $ref points at something.
  const refs = [...JSON.stringify(spec).matchAll(/"\$ref":"([^"]+)"/g)].map((m) => m[1]);
  for (const ref of new Set(refs)) {
    const parts = ref.replace(/^#\//, "").split("/");
    assert.ok(parts.reduce((node, key) => node?.[key], spec), `${ref} resolves`);
  }
  const ids = specRoutes().map((r) => {
    const [method, path] = r.split(" ");
    return spec.paths[path][method.toLowerCase()].operationId;
  });
  assert.equal(new Set(ids).size, ids.length, "operation ids are unique");
});

test("the route table, the OpenAPI file and the Worker's methods agree", () => {
  const table = ROUTES.flatMap((r) => r.methods.map((m) => `${m} ${r.path}`)).sort();
  assert.deepEqual(specRoutes().filter((r) => CLOUD.test(r.split(" ")[1])), table);
  assert.deepEqual(specRoutes(), table, "the file describes the cloud routes only");
});

test("every cloud path written in the Worker's code is in the OpenAPI file, and every path of the file is in the code", () => {
  // The literal paths and the regular expressions of the routing, read from the code (comments left out).
  const found = new Set();
  const dir = new URL("../src/", import.meta.url);
  for (const file of readdirSync(dir).filter((f) => f.endsWith(".js") && !f.endsWith(".test.js") && !f.endsWith(".fakes.js"))) {
    const code = readFileSync(new URL(file, dir), "utf8").split("\n").filter((l) => !/^\s*(\/\/|\*|\/\*)/.test(l)).join("\n");
    for (const [, path] of code.matchAll(/"(\/api\/[a-z/-]*[a-z])"/g)) if (CLOUD.test(path)) found.add(path);
    for (const [, source] of code.matchAll(/\/\^(\\\/api\\\/[^ ]*?)\$\//g)) {
      const plain = source.replace(/\\\//g, "/");
      const variants = plain.includes("(?:/([^/]+))?") ? [plain.replace("(?:/([^/]+))?", ""), plain.replace("(?:/([^/]+))?", "/([^/]+)")] : [plain];
      for (const v of variants) found.add(v.replaceAll("([^/]+)", "{}"));
    }
  }
  const inSpec = new Set(Object.keys(spec.paths).map(normal));
  const inCode = new Set([...found].filter((p) => CLOUD.test(p)));
  assert.deepEqual([...inCode].filter((p) => !inSpec.has(p)).sort(), [], "paths of the code missing from openapi.json");
  assert.deepEqual([...inSpec].filter((p) => !inCode.has(p)).sort(), [], "paths of openapi.json the code does not route");
});

test("each route answers 405 with the methods of the OpenAPI file in Allow", async () => {
  const env = makeShareEnv();
  for (const route of ROUTES) {
    const res = await worker.fetch(new Request(`${ORIGIN}${route.probe}`, { method: "OPTIONS", headers: { Authorization: `Bearer ${DEVICE_KEY}` } }), env, { waitUntil() {} });
    if (route.anyMethod) {
      assert.notEqual(res.status, 405, route.path);
      continue;
    }
    assert.equal(res.status, 405, route.path);
    const allow = (res.headers.get("Allow") ?? "").split(",").map((m) => m.trim()).filter(Boolean).sort();
    assert.deepEqual(allow, [...route.methods].sort(), `Allow of ${route.path}`);
    assertAnswerMatches(route.methods[0], route.probe, 405, await res.json());
  }
});

test("every error code of the file is one the service has, and every code the service has is in the file", () => {
  const known = spec.components.schemas.Error.properties.error.enum;
  assert.deepEqual([...known].sort(), Object.keys(ERROR_MESSAGES).sort());
  for (const route of specRoutes()) {
    const [method, path] = route.split(" ");
    const op = spec.paths[path][method.toLowerCase()];
    for (const [code, status] of Object.entries(op["x-error-codes"] ?? {})) {
      assert.ok(known.includes(code), `${route}: ${code} is a known code`);
      assert.ok(op.responses[String(status)], `${route}: ${code} answers ${status}, which the operation lists`);
    }
  }
});

test("every enumeration of an answer names its fallback", () => {
  const missing = [];
  const walk = (node, at, request) => {
    if (!node || typeof node !== "object") return;
    if (Array.isArray(node.enum) && !request && !node["x-fallback"]) missing.push(at);
    for (const [key, value] of Object.entries(node)) walk(value, `${at}/${key}`, request);
  };
  // Request bodies and parameters are closed enumerations (the service answers 400 to another value).
  const requestOnly = new Set(["UploadMeta", "Change", "BatchRequest", "FolderChange", "TagChange", "Report", "SignInRequest", "CodeRequest", "CheckoutRequest"]);
  for (const [name, schema] of Object.entries(spec.components.schemas)) walk(schema, `#/components/schemas/${name}`, requestOnly.has(name));
  assert.deepEqual(missing, []);
});

test("the validator itself: tolerant of extra fields, strict on types, required fields and enumerations", () => {
  const schema = { $ref: "#/components/schemas/Folder" };
  assert.deepEqual(check({ id: "f_1", name: "A", parent_id: null, count: 1, updated_at: null, later: [1] }, schema), []);
  assert.equal(check({ id: "f_1", name: "A", parent_id: null, count: "1", updated_at: null }, schema).length, 1);
  assert.equal(check({ id: "f_1", name: "A", count: 1, updated_at: null }, schema).length, 1);
  assert.equal(check({ status: "maybe", ms: 1 }, { $ref: "#/components/schemas/Check" }).length, 1);
});
