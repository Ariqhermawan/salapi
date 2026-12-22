// Runs every scripts/*.test.mts that no other CI step names, so a new test file runs in CI without being registered
// anywhere. Same command on a laptop and in CI: `npm run test:rest` (add --list to only print the files).
import { spawnSync } from "node:child_process";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const WEB = fileURLToPath(new URL("..", import.meta.url));

/** Left out on purpose. Each needs its reason, e.g. "wallet-live.test.mts": "talks to the live Testnet". */
const SKIPPED = {};

/** The files no `run:` step reaches, by name or by pattern, directly or through an npm script. */
export function restOf(workflow, scripts, files) {
  const seen = new Set();
  const commands = [];
  const follow = command => {
    commands.push(command);
    for (const [, name] of command.matchAll(/npm run ([\w:-]+)/g)) if (scripts[name] && !seen.has(name)) { seen.add(name); follow(scripts[name]); }
  };
  // A commented-out step runs nothing.
  follow(workflow.split("\n").filter(line => !line.trim().startsWith("#")).join("\n"));
  const named = commands.flatMap(command => [...command.matchAll(/scripts\/([\w.*-]+\.test\.mts)/g)])
    .map(([, pattern]) => new RegExp(`^${pattern.replaceAll(".", "\\.").replaceAll("*", ".*")}$`));
  return files.filter(file => file.endsWith(".test.mts") && !named.some(pattern => pattern.test(file)));
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  const files = readdirSync(join(WEB, "scripts"));
  const gone = Object.keys(SKIPPED).filter(file => !files.includes(file));
  if (gone.length) { console.error(`SKIPPED names files that are gone: ${gone.join(", ")}`); process.exit(1); }
  const rest = restOf(readFileSync(join(WEB, "../.github/workflows/ci.yml"), "utf8"),
    JSON.parse(readFileSync(join(WEB, "package.json"), "utf8")).scripts, files);
  for (const [file, reason] of Object.entries(SKIPPED)) console.log(`Skipped ${file}: ${reason}`);
  const run = rest.filter(file => !Object.hasOwn(SKIPPED, file));
  console.log(`${run.length} test files that no other CI step names:\n  ${run.join("\n  ")}`);
  if (!process.argv.includes("--list") && run.length)
    process.exit(spawnSync(process.execPath, ["--experimental-strip-types", "--test", ...run.map(file => `scripts/${file}`)],
      { cwd: WEB, stdio: "inherit" }).status ?? 1);
}
