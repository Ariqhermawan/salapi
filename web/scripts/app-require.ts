// Runs a real app module (app/, components/, lib/) in a unit test. A test names only what it replaces on purpose; every
// other import is the real module, compiled the same way, so a new import needs no change here (a browser spec uses
// e2e/screen-modules.ts):
//
//   const load = appRequire({ stubs: { "@/lib/supabase/env": { supabaseConfigured: () => true } }, globals: { window } });
//   const { default: Screen } = load<typeof import("../components/X.tsx")>("@/components/X");
//
// - A stand-in is matched by file: "@/lib/x" also answers "./x.ts" and "../lib/x". A member it leaves out is the real one.
// - A module runs when something first reads a member of it: an import nobody uses costs nothing and cannot fail.
// - 'use server' files, next/headers, next/navigation, next/cache and @supabase/* need no entry. Calling one without a
//   stand-in throws, naming the module, the function and the stub to add. The internet is never reached.
// - Each appRequire() has its own instances, in this realm: keep one per mount, and take a module's state from load().
import { existsSync, readFileSync } from "node:fs";
import { createRequire, isBuiltin } from "node:module";
import net from "node:net";
import { resolve } from "node:path";
import { appPath, compileAppFile, resolveAppFile, runAppFile, type AppModule } from "./seed/app-modules.ts";

type Exports = Record<string | symbol, unknown>;
export type AppRequireOptions = {
  /** Module name ("@/lib/x" or a package) → what importers get. A getter is read at each import. */
  stubs?: Record<string, unknown>;
  /** Names every loaded app module sees instead of the real global: window, document, fetch, Date, process… */
  globals?: Record<string, unknown>;
  /** Modules, folders or packages that nothing loaded here may import: "@/lib/usdc-money", "@/lib/server", "@stellar/stellar-sdk". */
  forbid?: string[];
};

// Playwright runs this file as CommonJS, where `import.meta` does not exist: the app is found from where tests are run.
const WEB = ["", "web"].map(folder => resolve(folder)).find(folder => existsSync(resolve(folder, "scripts/app-require.ts")))!;
if (!WEB) throw new Error("Run the tests from web/ (or the repository root).");
const nodeRequire = createRequire(resolve(WEB, "package.json"));
const BOUNDARY = /^(?:next\/(?:headers|navigation|cache)$|@supabase\/)/;
const STATIC_IMPORT = /^(?:(?:const|var) \w+ = )?(?:__\w+\()?require\("([^"]+)"\)/gm;

/** The file an import names (null for a package) and its one name: "@/lib/x" however it is spelled. */
function target(spec: string, from: string): { file: string | null; name: string } {
  const file = resolveAppFile(WEB, spec, from);
  return { file, name: file ? `@/${appPath(WEB, file)}` : spec.replace(/^node:/, "") };
}
function stubNames(stubs: Record<string, unknown>): Map<string, string> {
  return new Map(Object.keys(stubs).map(key => {
    if (key.startsWith(".")) throw new Error(`Stub "${key}": name the file from the app root ("@/…"); it then answers every spelling of that import.`);
    return [target(key, resolve(WEB, "stubs")).name, key];
  }));
}

const serverActions = new Map<string, boolean>();
function isServerAction(file: string): boolean {
  if (!serverActions.has(file)) serverActions.set(file, /^(?:\s|\/\/.*|\/\*[^]*?\*\/)*["']use server["']/.test(readFileSync(file, "utf8")));
  return serverActions.get(file)!;
}
/** A CSS module's class names are their own names, an image is its path; undefined for code. */
function asset(file: string): Exports | undefined {
  if (file.endsWith(".css")) return { __esModule: true, default: new Proxy({}, { get: (_, name) => typeof name === "string" ? name : undefined }) };
  if (/\.(?:png|jpe?g|webp|avif|gif|svg|ico)$/.test(file)) return { __esModule: true, default: `/${appPath(WEB, file)}` };
}

const told = new Set<string>();
/** The error, and its text once on stderr: app code often catches a failed read, and an SDK drops the cause. */
function refusal(message: string): Error {
  if (!told.has(message)) { told.add(message); process.stderr.write(`[app-require] ${message}\n`); }
  return new Error(message);
}

/** What an importer sees: `own` (a test's stand-in) first, then `rest`, which is not asked for before it is needed. */
function moduleView(own: object | null | undefined, rest: () => object, isPackage: boolean): object {
  const mine = own as Exports | null | undefined;
  let lower: Exports | undefined;
  const real = () => lower ??= rest() as Exports;
  const view: object = new Proxy(own ?? {}, {
    get(_, key) {
      if (key === "__esModule") return true;
      const value = mine?.[key];
      if (value !== undefined || own && key in own || typeof key === "symbol" || key === "then") return value;
      if (key !== "default" || !isPackage) return real()[key];
      // As esModuleInterop reads it: a CommonJS package is its own default.
      return own ? view : real().__esModule ? real().default : real();
    },
    ...(own ? {} : {
      has: (_: object, key: string | symbol) => key in real(),
      ownKeys: () => Reflect.ownKeys(real()),
      getOwnPropertyDescriptor(_: object, key: string | symbol) {
        const found = Reflect.getOwnPropertyDescriptor(real(), key);
        return found && { ...found, configurable: true };
      },
    }),
  });
  return view;
}
/** A module that only works inside Next.js or against a server: importing it is fine, calling it is not. */
function boundaryModule(name: string, from: string): object {
  const members: Record<string, unknown> = {};
  const refused = (member: string) => function () {
    throw refusal(`${name}: ${member}() was called without a stand-in (imported by ${from}). Add it to this test's stubs: { "${name}": { ${member}: … } }`);
  };
  return new Proxy(members, { get(_, key) {
    if (key === "__esModule") return true;
    if (typeof key === "symbol" || key === "then") return undefined;
    // unstable_cache only wraps a read, often while a module is imported: the wrapped read is the use.
    return members[key] ??= key === "unstable_cache" ? () => refused(key) : refused(key);
  } });
}

/** Hooks a test's own fake React leaves out answer as in a first server render, so a new hook does not need one. */
const firstRender = (react: object) => ({ ...react,
  useState: (first: unknown) => [typeof first === "function" ? first() : first, () => {}],
  useReducer: (_: unknown, first: unknown, init?: (value: unknown) => unknown) => [init ? init(first) : first, () => {}],
  useRef: (current: unknown) => ({ current }), useMemo: (make: () => unknown) => make(), useCallback: (fn: unknown) => fn, useEffectEvent: (fn: unknown) => fn,
  useContext: (context: { _currentValue: unknown }) => context._currentValue, useId: () => "id", useDeferredValue: (value: unknown) => value,
  useSyncExternalStore: (_: unknown, now: () => unknown, server?: () => unknown) => (server ?? now)(),
  useTransition: () => [false, (run: () => void) => run()], useOptimistic: (value: unknown) => [value, () => {}],
  useEffect() {}, useLayoutEffect() {}, useInsertionEffect() {}, useImperativeHandle() {}, useDebugValue() {},
});

/**
 * The copy of a package that `import` gives the test itself, so its classes are the same ones: a package may ship two
 * builds (@stellar/stellar-sdk does) and `require` alone takes the other. A package without `exports` has one.
 */
function loadPackage(spec: string): object {
  const [, name, path = ""] = /^((?:@[^/]+\/)?[^/]+)(\/.*)?$/.exec(spec)!;
  const manifest = resolve(WEB, "node_modules", name, "package.json");
  if (isBuiltin(spec) || !existsSync(manifest)) return nodeRequire(spec) as object;
  const { exports } = JSON.parse(readFileSync(manifest, "utf8")) as { exports?: Record<string, unknown> };
  // "./dist/csr/*" is a key too: the longest one that fits wins.
  const key = Object.keys(exports ?? {}).filter(at => at === `.${path}` || at.endsWith("*") && `.${path}`.startsWith(at.slice(0, -1))).sort((a, b) => b.length - a.length)[0];
  let entry: unknown = key ? exports![key] : path ? undefined : exports;
  while (entry && typeof entry === "object")
    entry = Object.entries(entry).find(([condition]) => /^(?:node|import|module-sync|default)$/.test(condition))?.[1];
  const file = typeof entry === "string" ? resolve(manifest, "..", entry.replace("*", `.${path}`.slice((key ?? "").length - 1))) : spec;
  return asset(file) ?? nodeRequire(file) as object;
}

let guarded = false;
/** Refuses every connection that is not to this machine, for as long as the test process runs. */
function blockInternet(): void {
  // Not in a Playwright worker: its own requests to the site under test leave from that process.
  if (guarded || process.env.TEST_WORKER_INDEX) return;
  guarded = true;
  const connect = net.Socket.prototype.connect as (...args: unknown[]) => net.Socket;
  net.Socket.prototype.connect = function (this: net.Socket, ...args: unknown[]) {
    // connect(options), connect(port, host), connect(path), or Node's own [options, callback].
    const [first, second] = Array.isArray(args[0]) ? args[0] : args;
    const to = (typeof first === "object" && first ? first : Number.isNaN(Number(first)) ? { path: first } : { port: first, host: second }) as { path?: string; host?: unknown; port?: unknown };
    const host = typeof to.host === "string" && to.host ? to.host : "localhost";
    if (to.path || /^(?:(?:.+\.)?localhost|127(?:\.\d+){3}|\[?::1\]?)$/i.test(host)) return connect.apply(this, args);
    const error = refusal(`A unit test tried to reach ${host}:${String(to.port)}. Nothing was sent: give this test a stub for the module that reads it, or its own fetch in globals.`);
    process.nextTick(() => this.destroy(error));
    return this;
  } as typeof net.Socket.prototype.connect;
}

/** A loader with its own module instances. `path` is "@/lib/x" or, as a test would import it, "../lib/x.ts". */
export function appRequire({ stubs = {}, globals = {}, forbid = [] }: AppRequireOptions = {}): <T = Record<string, unknown>>(path: string) => T {
  blockInternet();
  const stubbed = stubNames(stubs);
  const cache = new Map<string, AppModule>();
  const forbidden = forbid.map(entry => entry.replace(/^node:/, ""));
  for (const entry of forbidden) {
    // A misspelt entry would never fail.
    if (entry.startsWith("@/") ? !existsSync(resolve(WEB, entry.slice(2))) && !target(entry, WEB) : !isBuiltin(entry) && !existsSync(resolve(WEB, "node_modules", entry)))
      throw new Error(`forbid "${entry}" names no module, folder or package of this app.`);
  }
  function refuseForbidden(name: string, path: string[]): void {
    const rule = forbidden.find(entry => name === entry || name.startsWith(`${entry}/`));
    if (rule) throw new Error(`${path.at(-1)} must not import ${name}: this test forbids ${rule} (${[...path, name].join(" > ")}).`);
  }
  /** Follows every static import from the entry, whether or not the test runs that code. A stand-in ends its branch. */
  function walkForbidden(file: string, path: string[], seen = new Set<string>()): void {
    if (seen.has(file)) return;
    seen.add(file);
    for (const [, spec] of compileAppFile(file).matchAll(STATIC_IMPORT)) {
      const next = target(spec, file);
      refuseForbidden(next.name, path);
      if (next.file && !stubbed.has(next.name) && !asset(next.file) && !isServerAction(next.file)) walkForbidden(next.file, [...path, next.name], seen);
    }
  }

  function evaluate(file: string): Exports {
    const cached = cache.get(file);
    if (cached) return cached.exports;
    const record: AppModule = { exports: {} };
    cache.set(file, record);
    try { runAppFile(file, record, spec => importFrom(file, spec), globals); } catch (error) { cache.delete(file); throw error; }
    return record.exports;
  }
  function importFrom(from: string, spec: string): object {
    const { file, name } = target(spec, from), importer = `@/${appPath(WEB, from)}`;
    refuseForbidden(name, [importer]);
    const real = (): object => {
      if (/^(?:server|client)-only$/.test(name)) return {};
      // A server action file the test loaded itself is the real one for its importers too.
      if (file ? !cache.has(file) && isServerAction(file) : BOUNDARY.test(name)) return boundaryModule(name, importer);
      return asset(file ?? name) ?? (file ? evaluate(file) : loadPackage(spec));
    };
    const key = stubbed.get(name);
    if (key !== undefined) return moduleView(stubs[key] as object, name === "react" ? () => firstRender(real()) : real, !file);
    return moduleView(null, real, !file);
  }

  return <T,>(path: string) => {
    const file = resolveAppFile(WEB, path, resolve(WEB, "scripts/test"));
    if (!file) throw new Error(`"${path}" is not an app module: use "@/…" or a path from web/scripts.`);
    if (forbidden.length) walkForbidden(file, [`@/${appPath(WEB, file)}`]);
    return evaluate(file) as T;
  };
}
