// Prints the collected sign-ups as CSV on stdout. Run from anywhere: `npm run -s export > waitlist.csv`.
// Reads the remote WAITLIST namespace through wrangler (you must be logged in: `npx wrangler login`).
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const siteDir = fileURLToPath(new URL("..", import.meta.url)); // where wrangler.jsonc lives
const COLUMNS = ["email", "platform", "locale", "country", "source", "createdAt", "sentAt", "tags"];

function wrangler(...args) {
  return execFileSync("npx", ["wrangler", "kv", "key", ...args, "--binding", "WAITLIST", "--remote"], {
    cwd: siteDir,
    encoding: "utf8",
    maxBuffer: 64 * 1024 * 1024,
    stdio: ["ignore", "pipe", "inherit"],
  });
}

// Wrangler may print a banner before the JSON; start at the first bracket.
function parseJson(output) {
  return JSON.parse(output.slice(output.search(/[[{]/)));
}

// Quote fields, and defuse spreadsheet formulas in user-supplied text.
function csvCell(value) {
  let text = value == null ? "" : String(value);
  if (/^[=+\-@\t\r]/.test(text)) text = `'${text}`;
  return /[",\n\r]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
}

const keys = parseJson(wrangler("list", "--prefix", "email:")).map((entry) => entry.name);
console.log(COLUMNS.join(","));
for (const key of keys) {
  const record = parseJson(wrangler("get", key, "--text"));
  console.log(COLUMNS.map((column) => csvCell(column === "tags" ? (record.tags ?? []).join("; ") : record[column])).join(","));
}
