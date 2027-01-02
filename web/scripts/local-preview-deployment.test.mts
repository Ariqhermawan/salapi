import test from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { runInNewContext } from "node:vm";
import ts from "typescript";

type Config = {
  typescript: { ignoreBuildErrors: boolean };
  headers(): Promise<{ source: string; headers: { key: string; value: string }[] }[]>;
  rewrites(): Promise<{ beforeFiles: { source: string; destination: string }[]; afterFiles: unknown[]; fallback: unknown[] }>;
};

/** The matcher Next itself reads these paths with; it ships without types. */
const { pathToRegexp } = createRequire(import.meta.url)("next/dist/compiled/path-to-regexp") as { pathToRegexp(path: string): RegExp };

// Exercise the real Next config, not a copied guard. No build, provider, network,
// host environment, or deployed project is contacted by this regression matrix.
const code = ts.transpileModule(
  readFileSync(new URL("../next.config.ts", import.meta.url), "utf8"),
  { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }
).outputText;

function loadConfig(env: Record<string, string | undefined>): Config {
  const exported = {} as { default: Config };
  runInNewContext(code, {
    exports: exported,
    process: { env: { ...env } },
    require(name: string) { throw new Error(`Unexpected config dependency: ${name}`); },
  });
  return exported.default;
}

for (const nodeEnv of ["production", "development"] as const) {
  test(`Vercel production rejects preview flag 1 with NODE_ENV=${nodeEnv}`, () => {
    assert.throws(
      () => loadConfig({ NODE_ENV: nodeEnv, VERCEL_ENV: "production", NEXT_PUBLIC_LOCAL_PREVIEW: "1" }),
      /Local preview is not allowed in Vercel production\. Rebuild/
    );
  });
}

for (const flag of [undefined, "0", ""] as const) {
  test(`Vercel production accepts a non-preview build with flag ${String(flag)}`, () => {
    assert.ok(loadConfig({ NODE_ENV: "production", VERCEL_ENV: "production", NEXT_PUBLIC_LOCAL_PREVIEW: flag }));
  });
}

for (const vercelEnv of [undefined, "preview", "development"] as const) {
  test(`Local or demo preview remains supported with VERCEL_ENV=${String(vercelEnv)}`, () => {
    assert.ok(loadConfig({ NODE_ENV: "production", VERCEL_ENV: vercelEnv, NEXT_PUBLIC_LOCAL_PREVIEW: "1" }));
  });
}

test("only a build outside Vercel can skip the types, and CI then checks them, those of routes included", () => {
  const skips = (env: Record<string, string>) => loadConfig({ NODE_ENV: "production", ...env }).typescript.ignoreBuildErrors;
  assert.equal(skips({}), false);
  assert.equal(skips({ SALAPI_BUILD_SKIPS_TYPES: "1" }), true);
  for (const VERCEL_ENV of ["production", "preview", "development"]) assert.equal(skips({ SALAPI_BUILD_SKIPS_TYPES: "1", VERCEL_ENV }), false, VERCEL_ENV);
  assert.match(readFileSync(new URL("../../.github/workflows/ci.yml", import.meta.url), "utf8"), /^ +run: npx next typegen && npx tsc --noEmit$/m);
});

test("Preview keeps the app at root and preserves landing security headers and route", async () => {
  const config = loadConfig({ NODE_ENV: "production", NEXT_PUBLIC_LOCAL_PREVIEW: "1" });
  const headers = await config.headers();
  const universal = headers.find(route => route.source === "/:path*");
  assert.ok(universal);
  assert.ok(universal.headers.some(header => header.key === "X-Frame-Options" && header.value === "SAMEORIGIN"));
  assert.ok(universal.headers.some(header => header.key === "Permissions-Policy" && header.value === "camera=(), microphone=(), geolocation=()"));
  const landing = headers.find(route => route.source === "/landing");
  assert.ok(landing);
  const landingCsp = landing.headers.find(header => header.key === "Content-Security-Policy")?.value ?? "";
  assert.match(landingCsp, /frame-ancestors 'none'/);
  assert.match(landingCsp, /frame-src 'self'/);
  assert.equal(headers.some(route => route.source === "/"), false, "preview root keeps its live app CSP");
  // Kept on the device: the landing's drawings and typeface, and the app's own pictures. Never a page, a script, a style,
  // the worker or the install files, and never a photo of a person or a cause (those have rules of their own).
  const kept = headers.filter(route => route.headers.some(header => header.key === "Cache-Control")).map(route => pathToRegexp(route.source));
  const isKept = (path: string) => kept.some(source => source.test(path));
  for (const path of ["/landing/comic/a.webp", "/landing/assets/outfit-latin.woff2", "/prototype-causes/cat-family-96.png", "/prototype-ui/doodle-coins.png",
    "/disasters/tsunami-aceh-2004/photo-1.jpg", "/illustrations/empty-causes.png", "/salapi-mark-prototype.svg", "/stellar.png"]) assert.ok(isKept(path), path);
  for (const path of ["/", "/app", "/causes", "/disasters", "/landing", "/landing/index.html", "/landing/landing.js", "/landing/landing.css", "/sw.js",
    "/manifest.webmanifest", "/icon-192.png", "/version.json", "/api/account/photo", "/api/public/account-photo/rina"]) assert.ok(!isKept(path), path);
  assert.equal(JSON.stringify(await config.rewrites()), JSON.stringify({
    beforeFiles: [{ source: "/landing", destination: "/landing/index.html" }], afterFiles: [], fallback: [],
  }));
});

test("Production root serves the landing with its static CSP while the app alias stays available", async () => {
  const config = loadConfig({ NODE_ENV: "production", VERCEL_ENV: "production" });
  const headers = await config.headers();
  const root = headers.find(route => route.source === "/");
  assert.ok(root);
  assert.match(root.headers.find(header => header.key === "Content-Security-Policy")?.value ?? "", /frame-ancestors 'none'/);
  const rewrites = await config.rewrites();
  assert.deepEqual(JSON.parse(JSON.stringify(rewrites.beforeFiles)), [
    { source: "/", destination: "/landing/index.html" },
    { source: "/landing", destination: "/landing/index.html" },
  ]);
  assert.equal(JSON.stringify(await config.rewrites()), JSON.stringify({
    beforeFiles: [
      { source: "/", destination: "/landing/index.html" },
      { source: "/landing", destination: "/landing/index.html" },
    ], afterFiles: [], fallback: [],
  }));
  assert.match(readFileSync(new URL("../public/landing/index.html", import.meta.url), "utf8"), /class="live-app" title="Interactive Salapi app preview"/);
  assert.match(readFileSync(new URL("../app/app/page.tsx", import.meta.url), "utf8"), /import Home from "\.\.\/page"/);
});

// A Preview for every push was over half of the build time (1 January 2027); the browser tests build the app themselves.
test("Vercel builds main and no other branch", () => {
  const config = JSON.parse(readFileSync(new URL("../vercel.json", import.meta.url), "utf8")) as { git: { deploymentEnabled: unknown } };
  assert.deepEqual(config.git.deploymentEnabled, { main: true, "**": false });
});

// People who clone the repo follow README.md, "How to run". On 29 December 2026 it sent them to Supabase values that
// .env.example did not name, and the app then opened with nothing in it.
test("README's commands exist, and .env.example names every setting the app reads", () => {
  const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
  const scripts = JSON.parse(read("package.json")).scripts as Record<string, string>;
  const commands = [...read("../README.md").matchAll(/npm run ([\w:-]+)/g)].map(match => match[1]);
  assert.ok(commands.includes("demo"));
  // Closed in the live app, so the README leaves them out (owner, 22 and 23 December 2026).
  assert.doesNotMatch(read("../README.md"), /arisan|paluwagan|disaster vault/i);
  for (const name of commands) assert.ok(scripts[name], `README: npm run ${name}`);
  for (const [, file] of read("../README.md").matchAll(/scripts\/([\w-]+\.m[jt]s)/g)) assert.ok(read(`scripts/${file}`), file);
  // The fresh install workflow tries the README's setup, so both use one version of the Supabase CLI.
  const cli = (path: string) => [...new Set([...read(path).matchAll(/supabase@([\w.-]+)/g)].map(match => match[1]))];
  assert.equal(cli("../README.md").length, 1);
  assert.deepEqual(cli("../README.md"), cli("../.github/workflows/fresh-install.yml"));

  const named = new Set([...read(".env.example").matchAll(/^(?:# )?([A-Z][A-Z0-9_]+)=/gm)].map(match => match[1]));
  // Set by Node, Next or Vercel, or only by our own tests and CI: nobody fills these in.
  const given = /^(NODE_ENV|NEXT_RUNTIME|VERCEL(_\w+)?|SALAPI_E2E_HARNESS|SALAPI_BUILD_SKIPS_TYPES)$/;
  const files = ["app", "components", "hooks", "lib"].flatMap(folder => readdirSync(fileURLToPath(new URL(`../${folder}`, import.meta.url)), { recursive: true, encoding: "utf8" })
    .filter(name => /\.tsx?$/.test(name)).map(name => `${folder}/${name}`)).concat("next.config.ts", "proxy.ts", "instrumentation-client.ts");
  assert.ok(files.length > 300, String(files.length));
  const missing = new Set(files.flatMap(file => [...read(file.replaceAll("\\", "/")).matchAll(/\benv\.([A-Z][A-Z0-9_]+)/g)].map(match => match[1])
    .filter(name => !named.has(name) && !given.test(name))));
  assert.deepEqual([...missing], []);
});
