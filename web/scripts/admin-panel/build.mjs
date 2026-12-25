// Bundles ./client.ts into public/admin-panel.js and writes its address into lib/admin-script.ts. The bundle is committed, so
// nothing builds it on Vercel. After a change to client.ts:  node scripts/admin-panel/build.mjs   (needs esbuild on the path,
// or its folder in ESBUILD). scripts/admin-kit.test.mts fails when the bundle is older than its source.
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";

export const sourceHash = () => createHash("sha256").update(["scripts/admin-panel/client.ts", "components/ui/react-bits/spark.ts"].map(file => readFileSync(new URL(`../../${file}`, import.meta.url), "utf8").replaceAll("\r\n", "\n")).join("\0")
  + JSON.parse(readFileSync(new URL("../../node_modules/number-flow/package.json", import.meta.url), "utf8")).version).digest("hex").slice(0, 12);

if (process.argv[1]?.endsWith("build.mjs")) {
  const at = path => new URL(`../../${path}`, import.meta.url), hash = sourceHash();
  const js = execFileSync(process.execPath, [`${process.env.ESBUILD ?? "node_modules/esbuild"}/bin/esbuild`, "scripts/admin-panel/client.ts", "--bundle", "--minify", "--format=iife", "--target=es2022", "--legal-comments=none"], { encoding: "utf8" });
  writeFileSync(at("public/admin-panel.js"), `/* ${hash} · built from scripts/admin-panel/client.ts · number-flow (MIT, Maxwell Barvian) · React Bits (MIT + Commons Clause, David Haz) */\n${js}`);
  writeFileSync(at("lib/admin-script.ts"), `// Written by scripts/admin-panel/build.mjs.\nexport const ADMIN_SCRIPT = "/admin-panel.js?v=${hash}";\n`);
  console.log(`admin-panel.js ${js.length} bytes, ${hash}`);
}
