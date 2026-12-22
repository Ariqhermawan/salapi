// Loads the app's own server modules (app/, lib/) into a Node script so the seed runs the exact /create code
// path instead of a copy of it. Next.js aliases (`@/…`) and extensionless imports are resolved against web/,
// TypeScript is transpiled to CommonJS with the repository's TypeScript, and each module runs in this realm
// (not a VM context) so SDK values keep their identity. Only the modules named in `overrides` are replaced:
// the request-bound identity (cookie session, custody signer) and, in a dry run, every network write.
//
// The tests' loader (../app-require.ts) is made of the same resolveAppFile, compileAppFile and runAppFile.
import { createRequire } from "node:module";
import { existsSync, readFileSync, statSync } from "node:fs";
import { dirname, relative, resolve, sep } from "node:path";
import { Script } from "node:vm";
import ts from "typescript";

export type AppModuleLoader = {
  /** Load an app module by app-relative path ("app/cause-v1-actions") or alias ("@/lib/server/stellar"). */
  load<T = Record<string, unknown>>(spec: string): T;
  /** App-relative paths of every module evaluated so far (overrides excluded). */
  loaded(): string[];
};
export type AppModule = { exports: Record<string, unknown> };

const EXTENSIONS = ["", ".ts", ".tsx", "/index.ts", "/index.tsx"];
/** Modules that only exist inside a Next.js request. Loading one means an override is missing. */
const REQUEST_ONLY = new Set(["next/headers", "next/navigation", "next/cache", "@supabase/ssr"]);

/** "lib/server/stellar" for web/lib/server/stellar.ts. */
export const appPath = (root: string, file: string) => relative(root, file).split(sep).join("/").replace(/\.(tsx?|mts)$/, "");

/** The file an app import names ("@/…", or relative to the file `from`), or null for a package. */
export function resolveAppFile(root: string, spec: string, from: string): string | null {
  if (!spec.startsWith("@/") && !spec.startsWith(".")) return null;
  const base = spec.startsWith("@/") ? resolve(root, spec.slice(2)) : resolve(dirname(from), spec);
  for (const extension of EXTENSIONS) {
    const candidate = base + extension;
    if (existsSync(candidate) && statSync(candidate).isFile()) return candidate;
  }
  throw new Error(`Cannot resolve app module ${appPath(root, base)} (from ${appPath(root, from)})`);
}

const compiled = new Map<string, string>();
/** An app file as CommonJS, compiled once per process. */
export function compileAppFile(file: string): string {
  let code = compiled.get(file);
  if (code === undefined) compiled.set(file, code = ts.transpileModule(readFileSync(file, "utf8"), {
    fileName: file,
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true, jsx: ts.JsxEmit.ReactJSX },
  }).outputText);
  return code;
}

const scripts = new Map<string, Script>();
/** Runs an app file into `record`, in this realm. The file sees each of `globals` instead of the real global of that name. */
export function runAppFile(file: string, record: AppModule, require: (spec: string) => unknown, globals: Record<string, unknown> = {}): void {
  const names = Object.keys(globals).join(", "), key = `${names}\n${file}`;
  let script = scripts.get(key);
  // Two functions: a file may declare a name of its own that is also one of `globals`.
  if (!script) scripts.set(key, script = new Script(
    `(function (${names}) { return function (exports, require, module, __filename, __dirname) {${compileAppFile(file)}\n}; })`, { filename: file }));
  script.runInThisContext()(...Object.values(globals))(record.exports, require, record, file, dirname(file));
}

/**
 * @param webRoot absolute path of the Next.js app (web/)
 * @param overrides app-relative module path without extension (e.g. "lib/server/confirmationIntent") → exports
 */
export function createAppModuleLoader(webRoot: string, overrides: Record<string, unknown>): AppModuleLoader {
  const root = resolve(webRoot);
  const nodeRequire = createRequire(resolve(root, "package.json"));
  const cache = new Map<string, AppModule>();

  function requireFrom(fromFile: string, spec: string): unknown {
    if (spec === "server-only") return {};
    if (spec.startsWith("@/") || spec.startsWith(".")) {
      const key = appPath(root, spec.startsWith("@/") ? resolve(root, spec.slice(2)) : resolve(dirname(fromFile), spec));
      if (Object.hasOwn(overrides, key)) return overrides[key];
      return evaluate(resolveAppFile(root, spec, fromFile)!);
    }
    if (REQUEST_ONLY.has(spec)) throw new Error(`${spec} needs a Next.js request; override the module that imports it (from ${appPath(root, fromFile)})`);
    return nodeRequire(spec);
  }

  function evaluate(file: string): Record<string, unknown> {
    const cached = cache.get(file);
    if (cached) return cached.exports;
    const record: AppModule = { exports: {} };
    cache.set(file, record);
    runAppFile(file, record, spec => requireFrom(file, spec));
    return record.exports;
  }

  return {
    load<T>(spec: string): T {
      const key = spec.startsWith("@/") ? spec.slice(2) : spec;
      if (Object.hasOwn(overrides, key)) return overrides[key] as T;
      return evaluate(resolveAppFile(root, `@/${key}`, resolve(root, "seed"))!) as T;
    },
    loaded: () => [...cache.keys()].map(file => appPath(root, file)).sort(),
  };
}
