// Rollback check (issue #287, 5.4; rule S8 of docs/cloud-compatibility.md): the Worker of an earlier commit must keep
// working on the database after this commit's migrations, so that a Worker rollback after a migration is safe.
//
//   npm run rollback-check -- [ref]      (default: origin/main, the Worker in production)
//
// Checks `ref` out in a temporary git worktree, replaces its site/migrations with every migration of this checkout, and
// runs that version's own Worker tests there (its fakes build the database from the migrations they find). Nothing is
// installed: the Worker tests use only Node's built-ins. The worktree is removed afterwards.
import { execFileSync, spawnSync } from "node:child_process";
import { cpSync, mkdtempSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const ref = process.argv[2] ?? "origin/main";
const site = fileURLToPath(new URL("..", import.meta.url));
const root = execFileSync("git", ["rev-parse", "--show-toplevel"], { cwd: site, encoding: "utf8" }).trim();
const work = join(mkdtempSync(join(tmpdir(), "skitchcraft-rollback-")), "tree");

execFileSync("git", ["worktree", "add", "--quiet", "--detach", work, ref], { cwd: root, stdio: "inherit" });
try {
  const old = join(work, "site");
  const before = readdirSync(join(old, "migrations")).filter((f) => f.endsWith(".sql"));
  rmSync(join(old, "migrations"), { recursive: true });
  cpSync(join(site, "migrations"), join(old, "migrations"), { recursive: true });
  const now = readdirSync(join(old, "migrations")).filter((f) => f.endsWith(".sql"));
  const added = now.filter((f) => !before.includes(f));
  const removed = before.filter((f) => !now.includes(f));
  if (removed.length) throw new Error(`migrations of ${ref} are missing here: ${removed.join(", ")} (a migration is never removed)`);
  console.log(`Worker of ${ref} with ${added.length ? `the new migrations ${added.join(", ")}` : "no new migration"}`);
  const tests = ["src", "test"].flatMap((dir) => {
    try {
      return readdirSync(join(old, dir)).filter((f) => f.endsWith(".test.js")).map((f) => `${dir}/${f}`);
    } catch {
      return [];
    }
  });
  const run = spawnSync(process.execPath, ["--test", "--test-reporter=dot", ...tests], { cwd: old, stdio: "inherit" });
  if (run.status !== 0) {
    console.error(`\nThe Worker of ${ref} fails on this checkout's migrations: a rollback would break (S8).`);
    process.exitCode = 1;
  } else {
    console.log(`\nThe Worker of ${ref} passes its tests on this checkout's migrations.`);
  }
} finally {
  execFileSync("git", ["worktree", "remove", "--force", work], { cwd: root });
  rmSync(dirname(work), { recursive: true, force: true });
}
