// The static landing (public/landing) has no bundler, so it loads number-flow's browser build from
// /landing/number-flow/. This copies it from node_modules, with esm-env's BROWSER (the only thing taken from it) set
// to true, and every file renamed .js so any static host serves it as JavaScript. Run it after a number-flow upgrade:
// `node scripts/vendor-landing-number-flow.mjs`.
import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

export const NUMBER_FLOW_FILES = ["index.mjs", "lite.mjs", "csp.mjs", "plugins.mjs", "ssr-DvIINv8w.mjs"];
const source = new URL("../node_modules/number-flow/", import.meta.url);
export const target = new URL("../public/landing/number-flow/", import.meta.url);

export function vendored(name) {
  return readFileSync(new URL(`dist/${name}`, source), "utf8")
    .replace(/import \{ BROWSER as (\w+) \} from "esm-env";?/, "const $1 = true;")
    .replace(/from "\.\/([\w-]+)\.mjs"/g, (_, file) => `from "./${file}.js"`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  mkdirSync(target, { recursive: true });
  for (const name of NUMBER_FLOW_FILES) writeFileSync(new URL(name.replace(/\.mjs$/, ".js"), target), vendored(name));
  copyFileSync(new URL("LICENSE.md", source), new URL("LICENSE.md", target));
  console.log(`number-flow ${JSON.parse(readFileSync(new URL("package.json", source), "utf8")).version} copied to public/landing/number-flow/`);
}
