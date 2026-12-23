import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import ts from "typescript";

type Config = {
  headers(): Promise<{ source: string; headers: { key: string; value: string }[] }[]>;
  rewrites(): Promise<{ beforeFiles: { source: string; destination: string }[]; afterFiles: unknown[]; fallback: unknown[] }>;
};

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
  // Only the landing's drawings and typeface are kept on the device; its page, scripts and styles must match each other.
  assert.deepEqual([...headers].filter(route => route.headers.some(header => header.key === "Cache-Control")).map(route => route.source),
    ["/landing/:folder(comic|assets)/:file*"]);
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
