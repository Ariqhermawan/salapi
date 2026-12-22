// docs/feature-map.md turns the words people use for a screen into its route and files. Every one it names must exist.
import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import test from "node:test";

const WEB = new URL("../", import.meta.url);
const map = readFileSync(new URL("../docs/feature-map.md", WEB), "utf8");

/** Every address app/ and public/ answer, as the map writes them: no route groups, an optional tail also without it. */
const routes = new Set(["/landing"].filter(() => existsSync(new URL("public/landing/index.html", WEB))));
for (const file of readdirSync(new URL("app", WEB), { recursive: true, encoding: "utf8" })) {
  const parts = file.split(/[\\/]/);
  if (!/^(?:page\.tsx|route\.ts)$/.test(parts.pop()!)) continue;
  const path = parts.filter(part => !/^\(.*\)$/.test(part));
  routes.add(`/${path.join("/")}`);
  if (path.at(-1)?.startsWith("[[...")) routes.add(`/${path.slice(0, -1).join("/")}`);
}

function missing(text: string): string[] {
  const named = [...text.matchAll(/`([^`\s]+)`/g)].map(match => match[1]);
  const answers = (path: string) => routes.has(path)
    || [...routes].some(route => new RegExp(`^${route.replace(/\[[^\]]+\]/g, "[^/[\\]]+")}$`).test(path));
  return [...new Set(named)].filter(name => name.startsWith("/") ? !answers(name.split("?")[0])
    : /^(?:app|components|e2e|lib|public|scripts)\//.test(name) && !existsSync(new URL(name, WEB)));
}

test("every route and file in the feature map exists", () => {
  assert.deepEqual(missing(map), [], "Moved or removed: write the new place in docs/feature-map.md.");
  assert.ok(routes.size > 60 && map.split("\n").length <= 150, "the map stays short enough to read");
});

test("it names what is gone", () => {
  assert.deepEqual(missing("`/vaultz`, `/cause/v3-1`, `/organizer/[username]/tip`, `components/Gone.tsx`, `lib/i18n`"), ["/vaultz", "components/Gone.tsx"]);
});
