// Loads the app's own server modules (app/, lib/) into a Node script so the seed runs the exact /create code
// path instead of a copy of it. Next.js aliases (`@/…`) and extensionless imports are resolved against web/,
// TypeScript is transpiled to CommonJS with the repository's TypeScript, and each module runs in this realm
// (not a VM context) so SDK values keep their identity. Only the modules named in `overrides` are replaced:
// the request-bound identity (cookie session, custody signer) and, in a dry run, every network write.
import { createRequire } from "node:module";
import { existsSync, readFileSync, statSync } from "node:fs";
import { dirname, relative, resolve, sep } from "node:path";
import { runInThisContext } from "node:vm";
import ts from "typescript";

export type AppModuleLoader = {
  /** Load an app module by app-relative path ("app/cause-v1-actions") or alias ("@/lib/server/stellar"). */
  load<T = Record<string, unknown>>(spec: string): T;
  /** App-relative paths of every module evaluated so far (overrides excluded). */
  loaded(): string[];
};

const EXTENSIONS = ["", ".ts", ".tsx", "/index.ts", "/index.tsx"];
/** Modules that only exist inside a Next.js request. Loading one means an override is missing. */
const REQUEST_ONLY = new Set(["next/headers", "next/navigation", "next/cache", "@supabase/ssr"]);

/** Compiled once per process: a test that makes a loader per case reads the same files each time. */
const compiled = new Map<string, string>();
function compile(file: string): string {
  const kept = compiled.get(file);
  if (kept !== undefined) return kept;
  const output = ts.transpileModule(readFileSync(file, "utf8"), {
    fileName: file,
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true, jsx: ts.JsxEmit.ReactJSX },
  }).outputText;
  compiled.set(file, output);
  return output;
}

/**
 * @param webRoot absolute path of the Next.js app (web/)
 * @param overrides app-relative module path without extension (e.g. "lib/server/confirmationIntent") → exports
 */
export function createAppModuleLoader(webRoot: string, overrides: Record<string, unknown>): AppModuleLoader {
  const root = resolve(webRoot);
  const nodeRequire = createRequire(resolve(root, "package.json"));
  const cache = new Map<string, { exports: Record<string, unknown> }>();

  const appPath = (file: string) => relative(root, file).split(sep).join("/").replace(/\.(tsx?|mts)$/, "");
  function resolveFile(base: string, from: string): string {
    for (const extension of EXTENSIONS) {
      const candidate = base + extension;
      if (existsSync(candidate) && statSync(candidate).isFile()) return candidate;
    }
    throw new Error(`Cannot resolve app module ${relative(root, base)} (from ${from})`);
  }

  function requireFrom(fromFile: string, spec: string): unknown {
    if (spec === "server-only") return {};
    if (spec.startsWith("@/") || spec.startsWith(".")) {
      const base = spec.startsWith("@/") ? resolve(root, spec.slice(2)) : resolve(dirname(fromFile), spec);
      const key = appPath(base.replace(/\.(tsx?|mts)$/, ""));
      if (Object.hasOwn(overrides, key)) return overrides[key];
      return evaluate(resolveFile(base, appPath(fromFile)));
    }
    if (REQUEST_ONLY.has(spec)) throw new Error(`${spec} needs a Next.js request; override the module that imports it (from ${appPath(fromFile)})`);
    return nodeRequire(spec);
  }

  function evaluate(file: string): Record<string, unknown> {
    const cached = cache.get(file);
    if (cached) return cached.exports;
    const record = { exports: {} as Record<string, unknown> };
    cache.set(file, record);
    const wrapper = runInThisContext(`(function (exports, require, module, __filename, __dirname) {${compile(file)}\n})`, { filename: file }) as
      (exports: unknown, require: (spec: string) => unknown, module: unknown, filename: string, dirname: string) => void;
    wrapper(record.exports, spec => requireFrom(file, spec), record, file, dirname(file));
    return record.exports;
  }

  return {
    load<T>(spec: string): T {
      const key = spec.startsWith("@/") ? spec.slice(2) : spec;
      if (Object.hasOwn(overrides, key)) return overrides[key] as T;
      return evaluate(resolveFile(resolve(root, key), "seed")) as T;
    },
    loaded: () => [...cache.keys()].map(appPath).sort(),
  };
}
