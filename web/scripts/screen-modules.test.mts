import test, { after } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { runInNewContext } from "node:vm";
import { screenModules } from "../e2e/screen-modules.ts";

const root = mkdtempSync(join(tmpdir(), "salapi-screen-modules-"));
after(() => rmSync(root, { recursive: true, force: true }));
const put = (file: string, text: string) => { mkdirSync(dirname(join(root, file)), { recursive: true }); writeFileSync(join(root, file), text); };
const run = (entry: string, standIns: Record<string, string> = {}) =>
  runInNewContext(`${screenModules([entry], standIns, root)}\nrequire(${JSON.stringify(`@/${entry}`)})`, { window: {} }) as Record<string, unknown>;

test("a new pure module or component loads by itself, through @/ and relative paths", () => {
  put("components/Screen.tsx", `import styles from "./Screen.module.css";\nimport { label } from "@/lib/label";\nexport const shown = label() + styles.row;`);
  put("components/Screen.module.css", ".row{}");
  put("lib/label.ts", `import { word } from "./word.ts";\nexport const label = () => word;`);
  put("lib/word.ts", `export const word = "real ";`);
  assert.equal(run("components/Screen").shown, "real row");
});

test("server actions, server code, Supabase and packages stop the test, with the way there, until they get a stand-in", () => {
  put("app/pay-actions.ts", `"use server";\nexport async function pay() { return "for real"; }`);
  put("lib/server/vault.ts", `export const read = 1;`);
  put("lib/hidden.ts", `import "server-only";\nexport const read = 1;`);
  put("lib/supabase/client.ts", `export const read = 1;`);
  for (const [name, spec] of Object.entries({ Pay: "@/app/pay-actions", Vault: "@/lib/server/vault", Hidden: "@/lib/hidden", Base: "@/lib/supabase/client", Wallet: "@stellar/stellar-sdk" })) {
    const target = spec.replace(/^@\/(?=app|lib)/, "");
    put(`components/${name}.tsx`, `import * as edge from "${spec}";\nexport const got = edge;`);
    put(`components/${name}Screen.tsx`, `import { got } from "./${name}";\nexport const seen = got;`);
    assert.throws(() => screenModules([`components/${name}Screen`], {}, root),
      (error: Error) => error.message.startsWith(`${target} `) && error.message.includes(`components/${name}Screen → components/${name} → ${target}`));
    assert.equal((run(`components/${name}Screen`, { [target]: "{__esModule:true,mark:'stand-in'}" }).seen as { mark: string }).mark, "stand-in");
  }
});

test("a direct network call throws unless the test brings its own", () => {
  put("lib/read.ts", `export const read = () => (window as any).fetch("/api/private");`);
  assert.throws(() => (run("lib/read").read as () => unknown)(), /fetch needs a stand-in/);
});
