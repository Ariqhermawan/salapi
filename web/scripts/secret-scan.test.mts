import test, { after } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

// The laptop hook and the CI scan are one set of rules (.githooks). Real git in an empty repository; every "secret"
// here is put together while the test runs, so this file never holds one.
const HOOKS = fileURLToPath(new URL("../../.githooks", import.meta.url));
// On Windows a plain "bash" can be WSL's; git's own sits beside it.
const BASH = process.platform === "win32"
  ? resolve(execFileSync("git", ["--exec-path"], { encoding: "utf8" }).trim(), "../../../bin/bash.exe") : "bash";
const fill = "Ab3".repeat(20);
const SECRETS = {
  "stellar.txt": "S" + "A".repeat(55),
  "jwt.txt": ["eyJ" + fill, fill, fill].join("."),
  "wallet.txt": "WALLET_ENC_" + "KEY=" + fill,
  "telegram.txt": "123456789" + ":" + fill.slice(0, 35),
  "supabase.txt": "sb_" + "secret_" + fill,
  "named.txt": "PAYMENT_" + "SECRET=" + fill,
};
const made: string[] = [];
after(() => { for (const dir of made) rmSync(dir, { recursive: true, force: true }); });

function repo() {
  const dir = mkdtempSync(join(tmpdir(), "salapi-secret-scan-"));
  made.push(dir);
  const git = (...args: string[]) => spawnSync("git", ["-c", `core.hooksPath=${HOOKS}`, "-c", "user.name=t", "-c", "user.email=t@example.test", ...args],
    { cwd: dir, encoding: "utf8" });
  const put = (file: string, text: string) => { mkdirSync(dirname(join(dir, file)), { recursive: true }); writeFileSync(join(dir, file), text); };
  /** As on a laptop where the hook never ran. */
  const commit = (message: string) => { git("add", "-A"); assert.equal(git("commit", "--no-verify", "-qm", message).status, 0); };
  const scan = (from = "base", to = "HEAD") => {
    const run = spawnSync(BASH, [join(HOOKS, "scan-range"), from, to], { cwd: dir, encoding: "utf8" });
    return { status: run.status, text: run.stdout + run.stderr };
  };
  git("init", "-q");
  put("readme.txt", "start\n");
  commit("start");
  git("tag", "base");
  return { dir, git, put, commit, scan };
}

test("CI refuses every kind of secret a commit adds and names the file, never the line", () => {
  const r = repo();
  for (const [file, secret] of Object.entries(SECRETS)) r.put(`app/[id]/${file}`, `x\n${secret}\n`);
  r.put("web/.env.local", "NAME=1\n");
  r.commit("add");
  const { status, text } = r.scan();
  assert.equal(status, 1);
  for (const [file, secret] of Object.entries(SECRETS)) {
    assert.ok(text.includes(`app/[id]/${file}`), `${file} must be named`);
    assert.ok(!text.includes(secret), `${file}: the secret itself must never be printed`);
  }
  assert.ok(text.includes("web/.env.local"));
});

test("a secret that a later commit removed, or that came with a rename, is still found", () => {
  const removed = repo();
  removed.put("notes.txt", SECRETS["supabase.txt"]); removed.commit("add");
  removed.put("notes.txt", "clean\n"); removed.commit("remove");
  assert.equal(removed.scan().status, 1);

  const renamed = repo();
  const body = Array.from({ length: 40 }, (_, line) => `line ${line}`).join("\n");
  renamed.put("old.txt", `${body}\n`); renamed.commit("long file"); renamed.git("tag", "long");
  renameSync(join(renamed.dir, "old.txt"), join(renamed.dir, "new.txt"));
  renamed.put("new.txt", `${body}\n${SECRETS["telegram.txt"]}\n`); renamed.commit("rename");
  assert.equal(renamed.scan("long").status, 1);
});

test("ordinary text passes, and a range that cannot be read fails instead of passing unread", () => {
  const r = repo();
  r.put("web/.env.example", "WALLET_ENC_KEY=\n");
  r.put("code.ts", `const key = process.env.WALLET_ENC_KEY;\nconst account = "G${"A".repeat(55)}";\n`);
  r.commit("plain");
  assert.deepEqual([r.scan().status, r.scan().text.trim()], [0, "scan-range: 1 commits scanned, no secrets or dotenv files."]);
  assert.equal(r.scan("no-such-commit").status, 1);
});

test("the same rules stop the commit itself on a laptop", () => {
  const r = repo();
  r.put("fine.txt", "hello\n"); r.git("add", "-A");
  assert.equal(r.git("commit", "-qm", "fine").status, 0);
  r.put("token.txt", SECRETS["named.txt"]); r.git("add", "-A");
  const refused = r.git("commit", "-qm", "token");
  assert.equal(refused.status, 1);
  assert.ok(refused.stderr.includes("token.txt") && !refused.stderr.includes(SECRETS["named.txt"]));
});
