// The OpenAPI description of the cloud API (site/openapi.json) for the tests: loading it, and checking an answer against
// one of its schemas. A small validator of the JSON Schema words the file uses (type, enum, const, required,
// properties, items, minimum, pattern, oneOf, anyOf, allOf, $ref), so the tests need no dependency. Additional properties are
// always allowed: that is the tolerant-reading rule of the contract (C1).
import { readFileSync } from "node:fs";

export const SPEC_FILE = new URL("../openapi.json", import.meta.url);
export const spec = JSON.parse(readFileSync(SPEC_FILE, "utf8"));

export const HTTP_METHODS = ["get", "head", "post", "put", "patch", "delete", "options"];

/** Every route of the file: `"<METHOD> <path>"`, sorted. */
export function specRoutes(doc = spec) {
  const out = [];
  for (const [path, item] of Object.entries(doc.paths)) {
    for (const method of HTTP_METHODS) if (item[method]) out.push(`${method.toUpperCase()} ${path}`);
  }
  return out.sort();
}

function resolve(schema, doc) {
  let s = schema;
  while (s && s.$ref) {
    const parts = s.$ref.replace(/^#\//, "").split("/");
    s = parts.reduce((node, key) => node?.[key], doc);
    if (!s) throw new Error(`unknown $ref ${schema.$ref}`);
  }
  return s;
}

const typeOf = (v) => (v === null ? "null" : Array.isArray(v) ? "array" : Number.isInteger(v) ? "integer" : typeof v);
const isType = (v, t) => typeOf(v) === t || (t === "number" && typeof v === "number");

/** The problems of `value` against `schema` (an empty list when it matches). */
export function check(value, schema, doc = spec, at = "$") {
  const s = resolve(schema, doc);
  if (!s || s === true) return [];
  const problems = [];
  if (s.allOf) for (const part of s.allOf) problems.push(...check(value, part, doc, at));
  if (s.oneOf) {
    const ok = s.oneOf.filter((part) => check(value, part, doc, at).length === 0).length;
    if (ok !== 1) problems.push(`${at}: matches ${ok} of oneOf`);
  }
  if (s.anyOf && !s.anyOf.some((part) => check(value, part, doc, at).length === 0)) problems.push(`${at}: matches none of anyOf`);
  if ("const" in s && value !== s.const) problems.push(`${at}: ${JSON.stringify(value)} is not ${JSON.stringify(s.const)}`);
  if (s.type) {
    const types = Array.isArray(s.type) ? s.type : [s.type];
    if (!types.some((t) => isType(value, t))) {
      problems.push(`${at}: ${typeOf(value)} is not ${types.join(" or ")}`);
      return problems;
    }
  }
  if (s.enum && !s.enum.includes(value)) problems.push(`${at}: ${JSON.stringify(value)} is not one of ${s.enum.join(", ")}`);
  if (typeof value === "number" && s.minimum !== undefined && value < s.minimum) problems.push(`${at}: ${value} < ${s.minimum}`);
  if (typeof value === "string" && s.pattern && !new RegExp(s.pattern, "u").test(value)) problems.push(`${at}: ${JSON.stringify(value)} does not match ${s.pattern}`);
  if (typeOf(value) === "object") {
    for (const key of s.required ?? []) if (!(key in value)) problems.push(`${at}.${key}: missing`);
    for (const [key, sub] of Object.entries(s.properties ?? {})) {
      if (key in value) problems.push(...check(value[key], sub, doc, `${at}.${key}`));
    }
  }
  if (Array.isArray(value) && s.items) value.forEach((item, i) => problems.push(...check(item, s.items, doc, `${at}[${i}]`)));
  return problems;
}

/** The schema of the answer of `method path` with `status` (JSON content), or null when the file gives none. */
export function answerSchema(method, path, status, doc = spec) {
  const op = doc.paths[path]?.[method.toLowerCase()];
  if (!op) throw new Error(`${method} ${path} is not in the OpenAPI file`);
  const response = resolve(op.responses[String(status)], doc);
  if (!response) throw new Error(`${method} ${path} has no answer ${status} in the OpenAPI file`);
  return response.content?.["application/json"]?.schema ?? null;
}

/** The OpenAPI path a concrete path stands for (`/api/share/exports/Ab3dEf7hJk` → `/api/share/exports/{id}`). */
export function specPathOf(pathname, doc = spec) {
  const paths = Object.keys(doc.paths);
  if (paths.includes(pathname)) return pathname;
  return paths.find((p) => new RegExp(`^${p.replace(/\{[^}]+\}/g, "[^/]+")}$`).test(pathname)) ?? null;
}

/** Throws when the answer (status and JSON body) does not match the OpenAPI file. */
export function assertAnswerMatches(method, pathname, status, body) {
  const path = specPathOf(pathname);
  if (!path) throw new Error(`${pathname} is not in the OpenAPI file`);
  const schema = answerSchema(method, path, status);
  if (!schema) return;
  const problems = check(body, schema);
  if (problems.length) throw new Error(`${method} ${path} ${status} does not match the OpenAPI file:\n  ${problems.join("\n  ")}`);
}
