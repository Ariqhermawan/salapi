// The secret scan in .githooks/pre-commit, as a commit hook and over a commit range (what CI runs). Every case works in
// a throwaway git repo. The secrets are made up and put together here, so that no source line looks like a real one.
import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const hooks = fileURLToPath(new URL("../../.githooks", import.meta.url));
const temp = mkdtempSync(join(tmpdir(), "secret-scan-test-"));
test.after(() => rmSync(temp, { recursive: true, force: true, maxRetries: 5 }));

const STELLAR = "S" + "ABCDEFG234567".repeat(5).slice(0, 55);
const JWT = ["ey" + "J" + "hbGciOiJ".repeat(3), "c3ViIjoi".repeat(4), "x-Y_z012".repeat(4)].join(".");
const WALLET = "k9+/".repeat(10) + "abc=";
const LITERAL = "a1B2".repeat(8);
const SUPABASE = "sb_" + "secret_" + LITERAL;
const TELEGRAM = "123456789" + ":" + "AbCdE-_".repeat(5);
const RESEND = "re" + "_AbCd1234_" + LITERAL;
const SECRETS = [STELLAR, JWT, WALLET, LITERAL, TELEGRAM];
const ROOT = "0".repeat(40);

// No setting of this machine, and no GIT_DIR from a hook that started the tests, may reach the throwaway repos.
writeFileSync(join(temp, "gitconfig"), "");
type Env = Record<string, string | undefined>;
const env: Env = {
  ...Object.fromEntries(Object.entries(process.env).filter(([name]) => !name.startsWith("GIT_"))),
  GIT_CONFIG_NOSYSTEM: "1", GIT_CONFIG_GLOBAL: join(temp, "gitconfig"),
};
// From PowerShell a plain "bash" can be WSL's, which reads no Windows path: the tools that come with git go first.
if (process.platform === "win32") {
  const tools = resolve(execFileSync("git", ["--exec-path"], { encoding: "utf8" }).trim(), "../../../usr/bin");
  env.PATH = [tools, env.PATH ?? env.Path ?? ""].join(delimiter);
  delete env.Path;
}

type Files = Record<string, string | Buffer | null | { link: string }>;
type Finding = [path: string, kind: string];
type Result = { status: number | null; output: string };

function run(command: string, args: string[], cwd: string, extra: Env = {}, input: string | Buffer = ""): Result {
  const result = spawnSync(command, args, { cwd, env: { ...env, ...extra } as NodeJS.ProcessEnv, input, timeout: 60_000, maxBuffer: 1 << 26 });
  assert.ifError(result.error); // A missing bash or git fails the test, it never skips it.
  return { status: result.status, output: `${result.stdout}${result.stderr}` };
}

function newRepo(name: string) {
  const dir = join(temp, name);
  mkdirSync(dir);
  const git = (args: string[], input?: string | Buffer) => {
    const { status, output } = run("git", args, dir, {}, input);
    assert.equal(status, 0, `git ${args.join(" ")}: ${output}`);
    return output.trim();
  };
  git(["init", "-q", "-b", "main"]);
  // protectNTFS off: Windows then accepts the odd names below, because they only ever live in the index.
  for (const [key, value] of [["user.name", "Test"], ["user.email", "test@example.test"], ["core.protectNTFS", "false"]]) git(["config", key, value]);
  const head = () => run("git", ["rev-parse", "--verify", "-q", "HEAD"], dir).output.trim() || ROOT;
  const stage = (files: Files) => {
    const entries = Object.entries(files).map(([path, content]) => {
      if (content === null) return `0 ${ROOT}\t${path}\0`;
      const link = typeof content === "object" && "link" in content;
      const blob = git(["hash-object", "-w", "--stdin"], link ? content.link : content);
      return `${link ? "120000" : "100644"} ${blob}\t${path}\0`;
    });
    git(["update-index", "-z", "--index-info"], entries.join(""));
  };
  const commit = (files: Files, message = "work") => {
    stage(files);
    git(["commit", "-q", "--no-verify", "--allow-empty", "-F", "-"], message);
    return head();
  };
  // A merge commit whose tree is the first parent plus `files`, which is what somebody left after solving conflicts.
  const merge = (parents: string[], files: Files) => {
    git(["read-tree", parents[0]]);
    stage(files);
    const sha = git(["commit-tree", git(["write-tree"]), ...parents.flatMap((parent) => ["-p", parent]), "-m", "merge"]);
    git(["update-ref", "HEAD", sha]);
    return sha;
  };
  const range = (base: string, tip: string, extra?: Env) => run("bash", [join(hooks, "pre-commit"), base, tip], dir, extra);
  // A real `git commit`, so the hook starts through its own first line: dash on Ubuntu, bash on Windows.
  const hook = () => run("git", ["-c", `core.hooksPath=${hooks}`, "commit", "-m", "work"], dir);
  return { dir, git, head, stage, commit, merge, range, hook };
}
type Repo = ReturnType<typeof newRepo>;

function assertFound({ status, output }: Result, commit: string, expected: Finding[]) {
  const found = [...output.matchAll(/^ {2}\* (.*) \[(\w+)\]: (.*)$/gm)].map(([, path, where, kind]) => [path, where, kind]);
  const missing = expected.filter(([path, kind]) => !found.some((f) => f[0] === path && f[1] === commit && f[2].includes(kind)));
  assert.deepEqual(missing, [], `not caught, output was:\n${output}`);
  assert.equal(found.length, expected.length, `more findings than expected:\n${output}`);
  assert.equal(status, 1, output);
  for (const secret of SECRETS) assert.ok(!output.includes(secret.slice(0, 20)), "the value itself was printed");
}

function assertClean({ status, output }: Result) {
  assert.equal(status, 0, output);
  assert.match(output, /no (staged )?secrets or dotenv files/);
}

/** The same change must be stopped as a commit, and found again as a commit that is already there. */
function caught(repo: Repo, files: Files, expected: Finding[]) {
  const before = repo.head();
  repo.stage(files);
  assertFound(repo.hook(), "staged", expected);
  assert.equal(repo.head(), before, "the hook let the commit through");
  const sha = repo.commit({});
  assertFound(repo.range(before, sha), sha, expected);
}

function clean(repo: Repo, files: Files) {
  const before = repo.head();
  repo.stage(files);
  assertClean(repo.hook());
  assert.notEqual(repo.head(), before);
  assertClean(repo.range(before, repo.head()));
}

test("every kind of secret is caught, from the first commit on", () => {
  caught(newRepo("kinds"), {
    "bare.txt": STELLAR,
    "quoted.ts": `const key = "${STELLAR}";\n`,
    "assigned.txt": `one\nSTELLAR_KEY=${STELLAR}\nthree\n`,
    "jwt.ts": `const token = '${JWT}';\n`,
    "wallet.txt": `WALLET_ENC_KEY=${WALLET}\n`,
    "wallet.json": `{ "WALLET_ENC_KEY": "${WALLET}" }\n`,
    "supabase.txt": `${SUPABASE}\n`,
    "telegram.txt": `bot ${TELEGRAM}\n`,
    "resend.txt": `${RESEND}\n`,
    "secret.ts": `export const CRON_SECRET = "${LITERAL}";\n`,
    "api.yml": `OPENAI_API_KEY: ${LITERAL}\n`,
    "private.txt": `X_PRIVATE_KEY=${LITERAL}`,
    "role.sh": `export SERVICE_ROLE_KEY='${LITERAL}'\n`,
  }, [
    ["bare.txt", "Stellar"], ["quoted.ts", "Stellar"], ["assigned.txt", "Stellar"], ["jwt.ts", "JWT"],
    ["wallet.txt", "WALLET_ENC_KEY"], ["wallet.json", "WALLET_ENC_KEY"], ["supabase.txt", "provider"],
    ["telegram.txt", "provider"], ["resend.txt", "provider"], ["secret.ts", "long literal"], ["api.yml", "long literal"],
    ["private.txt", "long literal"], ["role.sh", "long literal"],
  ]);
});

test("dotenv files are caught by name, templates and env.ts are not", () => {
  const repo = newRepo("dotenv");
  const template = "NEXT_PUBLIC_URL=\nCRON_SECRET=\nWALLET_ENC_KEY= # 32 bytes, base64\n".repeat(5);
  clean(repo, {
    ".env.example": template, "web/.env.example": template, ".env.sample": template, "a.template.env": template, "conf.env.dist": template,
    ".env.local.example.bak": template, "web/lib/env.ts": "export const url = process.env.URL;\n", "env.d.ts": "declare const x: 1;\n",
    "docs/environment.md": "See .env.local\n",
  });
  const kind = "dotenv";
  caught(repo, {
    ".env": "", "web/.env.local": "A=1\n", ".env.local.bak": "A=1\n", "ops/prod.env": "A=1\n", "env.local": "A=1\n", "env.js": "A=1\n", "my app/.env": "A=1\n", "é/.env": "A=1\n",
  }, [[".env", kind], ["web/.env.local", kind], [".env.local.bak", kind], ["ops/prod.env", kind], ["env.local", kind], ["env.js", kind], ["my app/.env", kind], ["é/.env", kind]]);
  clean(repo, { ".env": null, "web/.env.local": null });
  caught(repo, { "web/.env.example": null, "web/.env": template }, [["web/.env", kind]]); // a pure rename
});

test("text that only names the variables, public keys, this test and the hook itself pass", () => {
  const repo = newRepo("clean");
  clean(repo, {
    "README.md": "Set WALLET_ENC_KEY, SPONSOR_SECRET= and SUPABASE_SERVICE_ROLE_KEY: ask the owner. Tokens start with eyJ or sb_secret_.\n",
    "code.ts": "const key = process.env.WALLET_ENC_KEY;\nconst SPONSOR_SECRET = process.env.SPONSOR_SECRET ?? readTheSponsorSecretFromVault();\n",
    "public.txt": `G${STELLAR.slice(1)}\nC${STELLAR.slice(1)}\nlonger A${STELLAR}\n`,
    "photo.png": Buffer.from(Array.from({ length: 65_536 }, (_, i) => (i * i * 31 + (i >> 3)) & 255)),
    "secret-scan.test.mts": readFileSync(fileURLToPath(import.meta.url)),
    "pre-commit": readFileSync(join(hooks, "pre-commit")),
  });
  repo.commit({ "leak.txt": STELLAR, "stay.txt": `a\n${STELLAR}\nb\n` });
  clean(repo, { "leak.txt": null, "stay.txt": "a\nb\n" }); // taking a secret out is not adding one
});

test("a commit that touches web/ also passes the money check, a missing node is said and stops nothing, and CI's call never runs it", () => {
  const repo = newRepo("money"), script = join(repo.dir, "web", "scripts", "check-money-path.mjs");
  mkdirSync(join(repo.dir, "web", "scripts"), { recursive: true });
  const check = (code: number) => writeFileSync(script, `console.error("the money check ran"); process.exit(${code});\n`);
  // As `git commit` starts it (the hook's own folder), with what is on the PATH.
  const commit = (files: Files, extra: Env = {}) => {
    const before = repo.head();
    repo.stage(files);
    const { status, output } = run("git", ["-c", `core.hooksPath=${hooks}`, "commit", "-m", "work"], repo.dir, extra);
    return { status, output, ran: output.includes("the money check ran"), landed: repo.head() !== before };
  };
  check(1);
  const bad = commit({ "web/a.ts": "a\n" });
  assert.deepEqual([bad.status, bad.ran, bad.landed], [1, true, false], bad.output);
  assert.match(bad.output, /BLOCKED: the money check/);
  assertClean(repo.range(ROOT, repo.commit({ "web/a.ts": "b\n" })));
  const outside = commit({ "docs/a.md": "a\n", "website.txt": "a\n" });
  assert.deepEqual([outside.status, outside.ran, outside.landed], [0, false, true], outside.output);
  const gone = commit({ "web/a.ts": null });
  assert.deepEqual([gone.status, gone.ran], [1, true], "a file taken out of web/ counts");
  check(0);
  const good = commit({ "web/b.ts": "b\n" });
  assert.deepEqual([good.status, good.ran, good.landed], [0, true, true], good.output);

  check(1);
  const bin = join(temp, "bin-node");
  mkdirSync(bin);
  writeFileSync(join(bin, "node"), "#!/bin/sh\nexit 127\n"); // what the shell itself answers without a node
  chmodSync(join(bin, "node"), 0o755);
  const PATH = [bin, env.PATH ?? env.Path ?? ""].join(delimiter);
  const without = commit({ "web/c.ts": "c\n" }, { PATH, Path: PATH });
  assert.deepEqual([without.status, without.ran, without.landed], [0, false, true], without.output);
  assert.match(without.output, /NOT checked here/);
});

test("odd file names are read and named", () => {
  const names = ["with space.txt", "[slug]/page.tsx", ":(top)magic.txt", "*.glob", "-dash.txt", "naïve-日本.txt", " b/ b/x.txt", 'quote".txt', "tab\there.txt"];
  const shown = (name: string) => (/["\t]/.test(name) ? JSON.stringify(name) : name); // git quotes these two itself
  caught(newRepo("names"), Object.fromEntries(names.map((name) => [name, `${STELLAR}\n`])), names.map((name) => [shown(name), "Stellar"]));
});

test("a secret inside a file name is caught without printing the name", () => {
  caught(newRepo("secret-name"), { [`keys/${STELLAR}.json`]: "{}\n" }, [["(name withheld: it holds the secret)", "Stellar"]]);
});

test("content that git or a line reader would skip is read", () => {
  const repo = newRepo("content");
  // Attributes from .git/info work like a .gitattributes file, for both modes.
  writeFileSync(join(repo.dir, ".git", "info", "attributes"), "*.lock -diff\n*.wasm binary\n");
  const lines = Array.from({ length: 40 }, (_, i) => `line ${i}\n`).join("");
  repo.commit({ "old.txt": lines, "link": { link: "target" }, "edited.txt": lines });
  const quoted = `"${STELLAR}"`;
  caught(repo, {
    "nul.bin": Buffer.from(`\0\x01\x02before\0${STELLAR}\0after\0`),
    "utf16.txt": Buffer.from(`\uFEFFkey\r\nK=${STELLAR}\r\n`, "utf16le"), // PowerShell: echo ... > file
    "deps.lock": `a\n${STELLAR}\n`,
    "tool.wasm": `a\n${STELLAR}\n`,
    "crlf.txt": `a\r\n${STELLAR}\r\nCRON_SECRET=${LITERAL}\r\n`,
    "app.min.js": `${"x=1;".repeat(750_000)}k=${quoted};${"y=2;".repeat(1000)}`,
    "diff-like.txt": `++ b/x ${quoted}\n`, // shows up in a diff as "+++ b/x ..."
    "fake-header.txt": `diff --git a/z b/z\ncommit 123\n@@ -0,0 +0,0 @@\nBinary files a and b differ\n${STELLAR}\n`,
    "edited.txt": lines.replace("line 20\n", `line 20 ${quoted}\n`),
    "link": `${STELLAR}\n`, // was a symlink
    "new-link": { link: STELLAR },
    "old.txt": null, "moved here.txt": `${lines}${STELLAR}\n`, // renamed and edited
  }, [
    ["nul.bin", "Stellar"], ["utf16.txt", "Stellar"], ["deps.lock", "Stellar"], ["tool.wasm", "Stellar"], ["crlf.txt", "Stellar"],
    ["crlf.txt", "long literal"], ["app.min.js", "Stellar"], ["diff-like.txt", "Stellar"], ["fake-header.txt", "Stellar"],
    ["edited.txt", "Stellar"], ["link", "Stellar"], ["new-link", "Stellar"], ["moved here.txt", "Stellar"],
  ]);
});

test("personal git settings cannot hide anything", () => {
  const repo = newRepo("settings");
  for (const setting of [
    "diff.noprefix=true", "diff.mnemonicPrefix=true", "diff.external=true", "diff.renames=copies", "diff.context=5", "diff.interHunkContext=9",
    "diff.relative=true", "color.ui=always", "core.quotePath=true", "log.showRoot=false", "log.diffMerges=off", "log.showSignature=true",
    "diff.hidden.textconv=true", "diff.hidden.binary=true",
  ]) repo.git(["config", ...setting.split("=")]);
  writeFileSync(join(repo.dir, ".git", "info", "attributes"), "*.pdf diff=hidden\n");
  const lines = "a\nb\nc\nd\ne\nf\ng\n";
  caught(repo, { "a.txt": `a\n${STELLAR}\n`, "é.txt": STELLAR, "b.pdf": STELLAR, "lines.txt": lines }, [["a.txt", "Stellar"], ["é.txt", "Stellar"], ["b.pdf", "Stellar"]]);
  caught(repo, { "lines.txt": lines.replace("b", "B").replace("e", STELLAR) }, [["lines.txt", "Stellar"]]); // two changes, close together
  mkdirSync(join(repo.dir, "sub"));
  assert.equal(run("bash", [join(hooks, "pre-commit"), ROOT, "HEAD"], join(repo.dir, "sub")).status, 1); // diff.relative looks only below sub/
});

test("a range checks every commit: a secret that a later commit removed, and one in a commit message", () => {
  const repo = newRepo("range");
  const base = repo.commit({ "a.txt": "a\n" });
  const leak = repo.commit({ "a.txt": `a\n${STELLAR}\n` });
  const tip = repo.commit({ "a.txt": "a\n" });
  assertFound(repo.range(base, tip), leak, [["a.txt", "Stellar"]]);
  assertClean(repo.range(leak, tip));
  const message = repo.commit({}, `subject\n\ndiff --git a/x b/x\nkey ${STELLAR}`);
  assertFound(repo.range(tip, message), message, [["(commit message)", "Stellar"]]);
  // All zeros is what GitHub sends as "before" for a new branch: everything is new, the first commit included.
  assert.equal(repo.range(ROOT, message).status, 1);
  assertClean(repo.range(ROOT, base));
  const empty = repo.range(tip, tip);
  assertClean(empty);
  assert.match(empty.output, / 0 commit/);
});

test("a merge is checked for what was typed in it, not for what it brings along", () => {
  const repo = newRepo("merge");
  const start = repo.commit({ "shared.txt": "one\ntwo\nthree\n" });
  // main already holds a (published) secret. A branch that merges main must not fail on it.
  const main = repo.commit({ "main-only.txt": STELLAR, "shared.txt": "one\nmain\nthree\n" });
  const branch = (files: Files) => {
    repo.git(["update-ref", "HEAD", start]);
    repo.git(["read-tree", start]);
    return repo.commit(files);
  };
  const apart = branch({ "branch.txt": "b\n" });
  const ordinary = repo.merge([apart, main], { "main-only.txt": STELLAR, "shared.txt": "one\nmain\nthree\n" });
  assertClean(repo.range(main, ordinary));

  const conflicting = branch({ "shared.txt": "one\nbranch\nthree\n" });
  const solved = repo.merge([conflicting, main], { "main-only.txt": STELLAR, "shared.txt": "one\nmain and branch\nthree\n" });
  assertClean(repo.range(main, solved));
  const typed = repo.merge([conflicting, main], {
    "main-only.txt": STELLAR, "shared.txt": `one\n${JWT}\nthree\n`, "extra.bin": Buffer.from(`\0${WALLET}\0WALLET_ENC_KEY=${WALLET}\0`),
  });
  assertFound(repo.range(main, typed), typed, [["shared.txt", "JWT"], ["extra.bin", "WALLET_ENC_KEY"]]);
  assertFound(repo.range(main, repo.commit({ "shared.txt": "one\n", "extra.bin": null })), typed, [["shared.txt", "JWT"], ["extra.bin", "WALLET_ENC_KEY"]]);

  // Git shows no such diff for three or more parents, so that must stop the scan instead of passing.
  const octopus = repo.range(main, repo.merge([apart, conflicting, main], { "x.txt": STELLAR }));
  assert.equal(octopus.status, 2, octopus.output);
});

test("a scan that could not read everything fails, it never says clean", () => {
  const repo = newRepo("broken");
  const base = repo.commit({ "a.txt": "a\n" });
  const middle = repo.commit({ "a.txt": "a\nb\n" });
  const tip = repo.commit({ "z.txt": "to be lost\n" });
  assertClean(repo.range(base, tip));
  const refused = ({ status, output }: Result, reason: RegExp) => {
    assert.equal(status, 2, output);
    assert.match(output, reason);
    assert.doesNotMatch(output, /no (staged )?secrets/);
  };
  refused(repo.range("f".repeat(40), tip), /commit not found/);
  refused(repo.range(base, "no-such-branch"), /commit not found/);
  refused(repo.range("", tip), /commit not found/);
  refused(repo.range(base, ""), /commit not found/);
  refused(run("bash", [join(hooks, "pre-commit"), base], repo.dir), /usage/);
  refused(run("bash", [join(hooks, "pre-commit"), base, tip], temp, { GIT_CEILING_DIRECTORIES: temp }), /cannot read this repository/);

  repo.git(["clone", "-q", "--depth", "1", pathToFileURL(repo.dir).href, join(temp, "shallow")]);
  refused(run("bash", [join(hooks, "pre-commit"), ROOT, tip], join(temp, "shallow")), /shallow/);

  // One tool at a time that stops with an error, in both modes.
  for (const tool of ["mktemp", "tr", "awk", "grep"]) {
    const bin = join(temp, `bin-${tool}`);
    mkdirSync(bin);
    writeFileSync(join(bin, tool), "#!/bin/sh\nexit 2\n");
    chmodSync(join(bin, tool), 0o755);
    const PATH = [bin, env.PATH ?? env.Path ?? ""].join(delimiter);
    refused(repo.range(base, tip, { PATH, Path: PATH }), /secret scan FAILED/);
    refused(run("bash", [join(hooks, "pre-commit")], repo.dir, { PATH, Path: PATH }), /secret scan FAILED/);
  }

  // A git that says nothing and claims success.
  const bin = join(temp, "bin-git");
  mkdirSync(bin);
  writeFileSync(join(bin, "git"), '#!/bin/sh\ncase " $* " in *" log "*) exit 0 ;; esac\nPATH=${PATH#*:}\nexec git "$@"\n');
  chmodSync(join(bin, "git"), 0o755);
  const PATH = [bin, env.PATH ?? env.Path ?? ""].join(delimiter);
  refused(repo.range(base, tip, { PATH, Path: PATH }), /git stopped early/);

  const lose = (blob: string) => rmSync(join(repo.dir, ".git", "objects", blob.slice(0, 2), blob.slice(2)), { force: true });
  lose(repo.git(["rev-parse", `${tip}:z.txt`]));
  refused(repo.range(base, tip), /git stopped early/);
  assertClean(repo.range(base, middle));
  repo.stage({ "staged.txt": "to be lost too\n" });
  lose(repo.git(["rev-parse", ":staged.txt"]));
  refused(run("bash", [join(hooks, "pre-commit")], repo.dir), /git stopped early/);
});

test("a finding that was checked by hand is skipped for that one commit and file only", () => {
  const repo = newRepo("known");
  const base = repo.commit({ "a.txt": "a\n" });
  const known = repo.commit({ "fixture.ts": STELLAR });
  const entry = /'[0-9a-f]{40} \S+'\) return 0 ;;/;
  const source = readFileSync(join(hooks, "pre-commit"), "utf8");
  assert.match(source, entry);
  const copy = join(temp, "pre-commit-known");
  writeFileSync(copy, source.replace(entry, `'${known} fixture.ts') return 0 ;;`));
  assertClean(run("bash", [copy, base, known], repo.dir));
  const again = repo.commit({ "fixture.ts": `${STELLAR}\n`, "other.ts": STELLAR });
  assertFound(run("bash", [copy, base, again], repo.dir), again, [["fixture.ts", "Stellar"], ["other.ts", "Stellar"]]);
});
