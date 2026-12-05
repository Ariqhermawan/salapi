/**
 * The real lib/server/legacyXlmDonations.ts [C17] over the real lib/server/usdcRollout.ts, in an isolated context that
 * reads `env` (unset = `off`). The D4, D5 and Circles action harnesses pass it as "@/lib/server/legacyXlmDonations", so
 * every action test runs the real gate: `{}` keeps today's behaviour, `{ SALAPI_USDC_ROLLOUT: "default" }` closes it.
 */
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import ts from "typescript";

export type LegacyXlmModule = typeof import("../lib/server/legacyXlmDonations.ts");

const compile = (path: string) => ts.transpileModule(readFileSync(new URL(path, import.meta.url), "utf8"), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText;

function load<T>(path: string, modules: Record<string, unknown>, env: Record<string, string | undefined>): T {
  const exports = {} as T;
  // This realm's Error, so `error instanceof Error` in lib/campaign.ts keeps the gate's message.
  runInNewContext(compile(path), { exports, Error, process: { env }, require(name: string) {
    if (name === "server-only") return {};
    if (Object.hasOwn(modules, name)) return modules[name];
    throw new Error(`Unexpected dependency ${name}`);
  } });
  return exports;
}

/** The real lib/server/usdcRollout.ts reading `env`, for a module that imports the switch itself (app/campaigns/page.tsx). */
export function usdcRolloutModule(env: Record<string, string | undefined> = {}): typeof import("../lib/server/usdcRollout.ts") {
  return load("../lib/server/usdcRollout.ts", {}, env);
}

export function legacyXlmModule(env: Record<string, string | undefined> = {}): LegacyXlmModule {
  return load<LegacyXlmModule>("../lib/server/legacyXlmDonations.ts", { "@/lib/server/usdcRollout": usdcRolloutModule(env) }, env);
}
