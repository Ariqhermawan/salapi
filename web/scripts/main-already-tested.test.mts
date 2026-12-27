// main leaves CI out only when a pull request's CI passed on the very files that landed (.github/workflows/main.yml). The
// question, .github/already-tested.sh, is asked here in throwaway repos with a made-up `gh`: only a clear yes answers 0.
import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const script = fileURLToPath(new URL("../../.github/already-tested.sh", import.meta.url));
const temp = mkdtempSync(join(tmpdir(), "already-tested-"));
test.after(() => rmSync(temp, { recursive: true, force: true, maxRetries: 5 }));

// It knows one run: a pull request's CI that passed on $PASSED. FAKE_GH is what goes wrong instead.
mkdirSync(join(temp, "bin"));
writeFileSync(join(temp, "bin/gh"), `#!/bin/sh
[ -z "$FAKE_GH" ] || eval "$FAKE_GH"
case "$*" in "run list --workflow ci.yml --event pull_request --commit $PASSED --status success "*) echo 42 ;; esac
`, { mode: 0o755 });
const env: Record<string, string | undefined> = { ...Object.fromEntries(Object.entries(process.env).filter(([name]) => !name.startsWith("GIT_"))),
  GIT_CONFIG_NOSYSTEM: "1", GIT_CONFIG_GLOBAL: join(temp, "none"), GIT_AUTHOR_NAME: "T", GIT_AUTHOR_EMAIL: "t@example.test", GIT_COMMITTER_NAME: "T", GIT_COMMITTER_EMAIL: "t@example.test" };
// From PowerShell a plain "bash" can be WSL's: the one that comes with git goes first.
const tools = process.platform === "win32" ? [resolve(execFileSync("git", ["--exec-path"], { encoding: "utf8" }).trim(), "../../../usr/bin")] : [];
env.PATH = [join(temp, "bin"), ...tools, process.env.PATH ?? process.env.Path ?? ""].join(delimiter);
if (process.platform === "win32") delete env.Path;

let repos = 0, commits = 0;
/** A repo on `main` with a branch `work` cut from it. */
function repo() {
  const dir = join(temp, `repo-${++repos}`);
  mkdirSync(join(dir, "web"), { recursive: true });
  const git = (...args: string[]) => execFileSync("git", args, { cwd: dir, env: env as NodeJS.ProcessEnv, encoding: "utf8" }).trim();
  const commit = (file: string, text: string) => { writeFileSync(join(dir, file), text); git("add", "."); git("commit", "-qm", `commit ${++commits}`); return git("rev-parse", "HEAD"); };
  git("init", "-q", "-b", "main");
  commit("web/package-lock.json", "1");
  git("switch", "-qc", "work");
  return { dir, git, commit, merge: () => { git("switch", "-q", "main"); git("merge", "-q", "--no-ff", "-m", "merge", "work"); } };
}
function ask(dir: string, passed: string, more: Record<string, string> = {}, ...args: string[]) {
  const own: Record<string, string> = { PASSED: passed, ...more };
  const { status, stdout, stderr, error } = spawnSync("bash", [script, ...args], { cwd: dir, env: { ...env, ...own } as NodeJS.ProcessEnv, encoding: "utf8", timeout: 60_000 });
  assert.ifError(error);
  return { status, says: `${stdout}${stderr}` };
}

test("a merge that lands exactly what its pull request's CI passed on is not tested again", () => {
  const { dir, commit, merge } = repo(), head = commit("a.txt", "a");
  merge();
  assert.deepEqual(ask(dir, head), { status: 0, says: `Already tested: run 42 passed on ${head}, which has the same files\n` });
  // No run, a broken gh and one that answers something else are all no answer.
  assert.match(ask(dir, "0".repeat(40)).says, /no CI run of a pull request passed/);
  for (const [passed, FAKE_GH] of [["0".repeat(40), ""], [head, "exit 4"], [head, "echo '{\"message\":\"Not Found\"}'; exit 0"]]) assert.notEqual(ask(dir, passed, { FAKE_GH }).status, 0, FAKE_GH);
  assert.notEqual(ask(dir, head, {}, "no-such-commit").status, 0);
});

test("whatever else lands on main is tested in full", () => {
  const direct = repo(), alone = direct.commit("a.txt", "a");
  assert.match(ask(direct.dir, alone).says, /not the merge of one branch/);

  const lock = repo(), locked = lock.commit("web/package-lock.json", "2");
  lock.merge();
  for (const from of [lock.dir, join(lock.dir, "web")]) assert.match(ask(from, locked).says, /package-lock\.json changed/);

  const byHand = repo(), before = byHand.commit("a.txt", "a");
  byHand.merge();
  writeFileSync(join(byHand.dir, "a.txt"), "changed in the merge");
  byHand.git("commit", "-qa", "--amend", "--no-edit");
  assert.match(ask(byHand.dir, before).says, /other files than its branch/);

  // The same files, yet the branch never held main's own commit: its CI ran on something else.
  const behind = repo(), late = behind.commit("a.txt", "a");
  behind.git("switch", "-q", "main");
  behind.commit("a.txt", "a");
  behind.merge();
  assert.match(ask(behind.dir, late).says, /did not have the latest main/);
  for (const [each, head] of [[direct, alone], [lock, locked], [byHand, before], [behind, late]] as const) assert.equal(ask(each.dir, head).status, 1);
});

test("GitHub counts a skipped job as passed: no job of ci.yml has a condition, and only a yes leaves it out on main", () => {
  const workflow = (name: string) => readFileSync(new URL(`../../.github/workflows/${name}.yml`, import.meta.url), "utf8");
  const conditions = (text: string) => [...text.matchAll(/^ {4}if: (.*)$/gm)].map(([, condition]) => condition);
  assert.deepEqual(conditions(workflow("ci")), ["${{ always() }}"]);
  assert.deepEqual(conditions(workflow("main")), ["${{ always() && needs.tested.outputs.already != 'true' }}"]);
  // Checks passed on another base would stay when a PR is moved to main, and main would take them for its own.
  assert.match(workflow("ci"), /^ {2}pull_request:\n {4}branches: \[main\]$/m);
  assert.match(workflow("main"), /^ {4}uses: \.\/\.github\/workflows\/ci\.yml$/m);
});
