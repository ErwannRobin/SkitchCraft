// Prints the feedback sent from the app as CSV on stdout, oldest first. Run: `npm run -s export-feedback > feedback.csv`.
// Screenshots are saved in site/feedback-screenshots/ (git-ignored); the `screenshot` column names the file.
// Reads the remote WAITLIST namespace (`feedback:` keys) through wrangler (you must be logged in: `npx wrangler login`).
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const siteDir = fileURLToPath(new URL("..", import.meta.url)); // where wrangler.jsonc lives
const shotsDir = join(siteDir, "feedback-screenshots");
const COLUMNS = ["createdAt", "kind", "version", "platform", "locale", "country", "email", "message", "screenshot", "diagnostics"];

function wrangler(...args) {
  return wranglerRaw(...args).toString("utf8");
}

function wranglerRaw(...args) {
  return execFileSync("npx", ["wrangler", "kv", "key", ...args, "--binding", "WAITLIST", "--remote"], {
    cwd: siteDir,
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

const keys = parseJson(wrangler("list", "--prefix", "feedback:"))
  .map((entry) => entry.name)
  .sort();
console.log(COLUMNS.join(","));
for (const key of keys) {
  const record = parseJson(wrangler("get", key, "--text"));
  if (record.screenshot) {
    // "feedback-shot:2026-…:uuid.jpg" -> "2026-…_uuid.jpg", a name every system accepts
    const file = record.screenshot.slice("feedback-shot:".length).replaceAll(":", "-");
    mkdirSync(shotsDir, { recursive: true });
    if (!existsSync(join(shotsDir, file))) writeFileSync(join(shotsDir, file), wranglerRaw("get", record.screenshot));
    record.screenshot = `feedback-screenshots/${file}`;
  }
  console.log(COLUMNS.map((column) => csvCell(record[column])).join(","));
}
