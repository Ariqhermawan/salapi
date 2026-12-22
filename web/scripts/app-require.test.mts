// The one loader for tests that run a real app module: app-require.ts.
import test, { after } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { runInNewContext } from "node:vm";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import * as sdk from "@stellar/stellar-sdk";
import { UserIcon } from "@phosphor-icons/react/dist/csr/User";
import { appRequire, pageModules } from "./app-require.ts";

const HERE = dirname(fileURLToPath(import.meta.url)), WEB = join(HERE, "..");
const made: string[] = [];
after(() => { for (const folder of made) rmSync(folder, { recursive: true, force: true }); });
/** A small app of its own, outside the repository; gives the path a test loads each file by. */
function app(files: Record<string, string>): (name: string) => string {
  const folder = realpathSync(mkdtempSync(join(tmpdir(), "app-require-")));
  made.push(folder);
  for (const [name, code] of Object.entries(files)) { mkdirSync(dirname(join(folder, name)), { recursive: true }); writeFileSync(join(folder, name), code); }
  return name => relative(HERE, join(folder, name)).replaceAll("\\", "/");
}
type Any = Record<string, (...args: unknown[]) => unknown>;

test("a brand-new import of a brand-new file works with no change in the test", () => {
  const before = app({ "screen.tsx": `import { price } from "./price"; export default function Screen() { return <b>{price()}</b>; }`,
    "price.ts": `export const price = () => "$1";` });
  // The same test, after somebody gave the screen a component, a hook, a style, an image and a package.
  const later = app({ "screen.tsx": `import { price } from "./price"; import Badge from "./new/Badge"; import { useNew } from "./new/hook"; import Link from "next/link";
    import styles from "./Screen.module.css"; import photo from "./new/photo.png"; import { formatUsdcList } from "@/lib/usdc-money";
    export default function Screen() { return <b className={styles.price} data-photo={photo}>{price()}<Badge /><Link href="/x">{useNew()}{formatUsdcList("12500000")}</Link></b>; }`,
  "price.ts": `export const price = () => "$1";`, "Screen.module.css": ".price { color: red }", "new/photo.png": "",
  "new/Badge.tsx": `export default function Badge() { return <i>new</i>; }`,
  "new/hook.ts": `import { createContext, useContext, useSyncExternalStore } from "react"; const Words = createContext("hook ");
    export const useNew = () => useContext(Words) + useSyncExternalStore(() => () => {}, () => "live ", () => "server ");` });
  const drawn = (path: string) => renderToStaticMarkup(React.createElement(appRequire({ stubs: {} })<{ default: React.FC }>(path).default));
  assert.equal(drawn(before("screen.tsx")), "<b>$1</b>");
  assert.match(drawn(later("screen.tsx")), /^<b class="price" data-photo="[^"]*new\/photo\.png">\$1<i>new<\/i><a href="\/x">hook server \$1\.25<\/a><\/b>$/);

  // A fake React without those hooks answers them as a first server render does.
  const react = { useState: () => ["mine", () => {}] };
  assert.equal(appRequire({ stubs: { react } })<Any>(later("new/hook.ts")).useNew(), "hook server ");
});

test("a stand-in is matched by file, and the members it leaves out are the real ones", () => {
  const at = app({ "a.ts": `import { rate, name } from "./money.ts"; import { again } from "./deep/b"; export const all = () => [rate(), name, again()];`,
    "money.ts": `export const rate = () => "real rate"; export const name = "real name"; export default "real default";`,
    "deep/b.ts": `import word, { rate } from "../money"; export const again = () => [rate(), word];` });
  assert.deepEqual(appRequire()<Any>(at("a.ts")).all(), ["real rate", "real name", ["real rate", "real default"]]);
  // This small app sits outside web/, so its file is named from there; in a test it is "@/lib/money".
  const money = `@/${relative(WEB, join(HERE, at("money.ts"))).replaceAll("\\", "/")}`;
  let imports = 0;
  const load = appRequire({ stubs: { get [money]() { imports++; return { rate: () => "stand-in" }; } } });
  assert.equal(imports, 0);
  assert.deepEqual(load<Any>(at("a.ts")).all(), ["stand-in", "real name", ["stand-in", "real default"]]);
  assert.equal(imports, 2, "a getter is read once for each file that imports it");
  assert.throws(() => appRequire({ stubs: { "./money": {} } }), /name the file from the app root/);
  assert.throws(() => appRequire({ stubs: { "@/lib/no-such-file": {} } }), /Cannot resolve app module lib\/no-such-file/);

  // A default on its own, and a package stand-in without one, read as they do in the app.
  const uses = app({ "c.tsx": `import Image from "next/image"; import crypto from "node:crypto"; export const seen = () => [Image, crypto.randomUUID()];` });
  assert.deepEqual(appRequire({ stubs: { "next/image": { default: "Image" }, "node:crypto": { randomUUID: () => "id" } } })<Any>(uses("c.tsx")).seen(), ["Image", "id"]);
});

test("an import nobody uses is never run, and a broken one says so where it is used", () => {
  const at = app({ "a.ts": `import { heavy } from "./heavy"; export const light = () => 1; export const use = () => heavy;`, "heavy.ts": `throw new Error("heavy ran"); export const heavy = 1;` });
  const { light, use } = appRequire()<Any>(at("a.ts"));
  assert.equal(light(), 1);
  assert.throws(use, /heavy ran/);
  assert.throws(use, /heavy ran/, "and again, never half a module");
  assert.throws(() => appRequire()(app({ "b.ts": `import { x } from "./gone"; export const y = () => x;` })("b.ts")), /Cannot resolve app module .*gone/);
});

test("a server boundary may be imported freely and fails loudly when it is called", () => {
  const at = app({ "page.tsx": `import { cookies } from "next/headers"; import { useRouter } from "next/navigation"; import { unstable_cache } from "next/cache";
      import { createClient } from "@supabase/supabase-js"; import { pay, quote } from "./actions"; import "server-only";
      const cached = unstable_cache(async () => 1, ["k"]); export const table = { pay };
      export const calls = { cookies: () => cookies(), router: () => useRouter(), cached: () => cached(), db: () => createClient("u", "k"), pay: () => pay(), quote: () => quote() };`,
    "actions.ts": `// Money.\n/* Signed in only. */\n"use server";\nexport async function pay() { return "paid"; }\nexport async function quote() { return "quoted"; }` });
  const { calls, table } = appRequire()<{ calls: Any; table: Any }>(at("page.tsx"));
  assert.equal(typeof table.pay, "function");
  assert.throws(calls.cookies, /next\/headers: cookies\(\) was called without a stand-in \(imported by @\/.*page\)\. Add it to this test's stubs: \{ "next\/headers": \{ cookies: … \} \}/);
  assert.throws(calls.router, /next\/navigation: useRouter\(\)/);
  assert.throws(calls.cached, /next\/cache: unstable_cache\(\)/);
  assert.throws(calls.db, /@supabase\/supabase-js: createClient\(\)/);
  assert.throws(calls.pay, /@\/.*actions: pay\(\) was called without a stand-in/);

  // A stand-in for one of its functions leaves the others refused; the real file runs only when the test loads it itself.
  const actions = `@/${relative(WEB, join(HERE, at("actions.ts"))).replaceAll("\\", "/")}`;
  const part = appRequire({ stubs: { [actions]: { quote: () => "mine" } } })<{ calls: Any }>(at("page.tsx")).calls;
  assert.equal(part.quote(), "mine");
  assert.throws(part.pay, /actions: pay\(\)/);
  const load = appRequire();
  load(at("actions.ts"));
  return assert.doesNotReject(async () => assert.equal(await load<{ calls: Any }>(at("page.tsx")).calls.pay(), "paid"));
});

test("everything loaded sees the test's globals, in the test's realm, with one instance of each module per loader", () => {
  const at = app({ "a.ts": `import { where, bump } from "./b"; export const seen = () => ({ where: where(), at: Date.now(), count: bump() });`,
    "b.ts": `const document = "its own"; let count = 0; export const bump = () => ++count; export const where = () => [document, typeof window === "undefined" ? "server" : window.name];` });
  const globals = { window: { name: "tab" }, document: {}, Date: { now: () => 7 } };
  const first = appRequire({ globals }), second = appRequire();
  assert.deepEqual(first<Any>(at("a.ts")).seen(), { where: ["its own", "tab"], at: 7, count: 1 });
  assert.equal(first<Any>(at("b.ts")).bump(), 2);
  assert.deepEqual((second<Any>(at("a.ts")).seen() as { where: string[]; count: number }).where, ["its own", "server"]);
  assert.equal(second<Any>(at("b.ts")).bump(), 2, "not the first loader's count");
  // A package is the copy the test itself imports, so its classes match.
  const packages = app({ "p.ts": `import { Keypair } from "@stellar/stellar-sdk"; import React, { useState } from "react"; import { UserIcon } from "@phosphor-icons/react/dist/csr/User";
    export const seen = () => [Keypair, React, useState, UserIcon];` });
  const [Keypair, react, useState, icon] = first<Any>(packages("p.ts")).seen() as unknown[];
  assert.equal(Keypair, sdk.Keypair);
  assert.equal(react, React);
  assert.equal(useState, React.useState);
  assert.equal(icon, UserIcon);
});

test("no really loaded module reaches the internet; this machine is allowed", async () => {
  const at = app({ "read.ts": `import { rpc } from "@stellar/stellar-sdk"; export const read = (url: string) => fetch(url).then(answer => answer.text());
    export const health = () => new rpc.Server("https://soroban-testnet.stellar.org").getHealth();` });
  const { read, health } = appRequire()<{ read(url: string): Promise<string>; health(): Promise<unknown> }>(at("read.ts"));
  for (const url of ["https://horizon-testnet.stellar.org/", "http://192.0.2.1:81/"])
    await assert.rejects(read(url), (error: Error) => /^A unit test tried to reach (horizon-testnet\.stellar\.org:443|192\.0\.2\.1:81)\. Nothing was sent/.test((error.cause as Error).message));
  await assert.rejects(health());
  const server = createServer((_, answer) => answer.end("local")).listen(0, "127.0.0.1");
  await new Promise(done => server.once("listening", done));
  const { port } = server.address() as AddressInfo;
  assert.equal(await read(`http://127.0.0.1:${port}/`), "local");
  server.closeAllConnections();
  server.close();
});

test("forbid proves a module is not imported, however deep and however it is spelled", () => {
  const at = app({ "xlm.ts": `import { a } from "./step"; export const x = () => a;`, "step.ts": `import { units } from "@/lib/usdc-money"; export const a = () => units;`,
    "clean.ts": `import type { UsdcLine } from "@/lib/usdc-spend-check"; export const later = () => import("@/lib/usdc-money"); export const y = 1 as unknown as UsdcLine;`,
    "sdk.ts": `import { Keypair } from "@stellar/stellar-sdk"; export const k = Keypair;` });
  assert.throws(() => appRequire({ forbid: ["@/lib/usdc-money"] })(at("xlm.ts")), /step must not import @\/lib\/usdc-money: this test forbids @\/lib\/usdc-money \(.*xlm > .*step > @\/lib\/usdc-money\)/);
  assert.throws(() => appRequire({ forbid: ["@/lib"] })(at("xlm.ts")), /this test forbids @\/lib \(/);
  assert.throws(() => appRequire({ forbid: ["@stellar"] })(at("sdk.ts")), /must not import @stellar\/stellar-sdk/);
  // Forbidden and given a stand-in is still an import; a stand-in for the module between them ends the branch.
  assert.throws(() => appRequire({ forbid: ["@/lib/usdc-money"], stubs: { "@/lib/usdc-money": {} } })(at("xlm.ts")), /must not import/);
  const step = `@/${relative(WEB, join(HERE, at("step.ts"))).replaceAll("\\", "/")}`;
  assert.doesNotThrow(() => appRequire({ forbid: ["@/lib/usdc-money"], stubs: { [step]: {} } })(at("xlm.ts")));
  // A type is no import. `import()` is not in the module's own bundle: it counts when it runs.
  const { later } = appRequire({ forbid: ["@/lib/usdc-money", "@/lib/usdc-spend-check"] })<Any>(at("clean.ts"));
  assert.throws(() => appRequire({ forbid: ["@/lib/usdc-mony"] }), /forbid "@\/lib\/usdc-mony"|Cannot resolve app module lib\/usdc-mony/);
  assert.throws(() => appRequire({ forbid: ["@stelar/sdk"] }), /names no module, folder or package/);
  return assert.rejects(later() as Promise<unknown>, /clean must not import @\/lib\/usdc-money/);
});

test("the page table runs the same graph with the same rules, packages included", () => {
  const at = app({ "Screen.tsx": `import { useState } from "react"; import Link from "next/link"; import { useRouter } from "next/navigation"; import { tip } from "./new"; import { save } from "./actions";
      import styles from "./Screen.module.css"; import { rate } from "./rate"; export const go = () => useRouter(); export const send = () => save();
      export default function Screen() { const [n] = useState(2); return <Link className={styles.row} href="/">{tip()}{rate()}{n}</Link>; }`,
  "new.ts": `import { formatUsdcList } from "@/lib/usdc-money"; export const tip = () => formatUsdcList("20000000");`, "rate.ts": `export const rate = () => " real ";`,
  "Screen.module.css": "", "actions.ts": `"use server"; export async function save() {}` });
  const name = (file: string) => `@/${relative(WEB, join(HERE, at(file))).replaceAll("\\", "/")}`, screen = name("Screen.tsx").replace(".tsx", "");
  const table = pageModules([screen, "react", "react-dom/server.browser"], { "next/link": `{ default: props => require("react").createElement("a", { ...props, title: here }) }`,
    [name("rate.ts")]: `{ rate: () => " mine " }` });
  const errors: string[] = [];
  const browser = { console: { error: (text: string) => errors.push(text) }, URL, TextEncoder, setTimeout, queueMicrotask,
    MessageChannel: class { port1 = {}; port2 = { postMessage() {} }; } }; // a real channel would keep this process open
  const page = runInNewContext(`const here = "page scope";\n${table}\n({ require })`, browser) as { require(name: string): Record<string, unknown> };
  const { renderToStaticMarkup: draw } = page.require("react-dom/server.browser") as { renderToStaticMarkup(element: unknown): string };
  const { createElement } = page.require("react") as { createElement(type: unknown): unknown };
  const real = page.require(screen) as Any;
  assert.equal(draw(createElement(real.default)), `<a class="row" href="/" title="page scope">$2.00 mine 2</a>`);
  assert.throws(real.go, /next\/navigation: useRouter\(\) was called without a stand-in/);
  assert.throws(real.send, /actions: save\(\) was called without a stand-in/);
  assert.equal(errors.length, 2);
  assert.throws(() => page.require("@/lib/money"), /add it to the entries of pageModules/);
  assert.throws(() => pageModules([screen], { "@/lib/no-such-file": "{}" }), /Cannot resolve app module/);
});

// A file that compiles app code by hand, or refuses a dependency it does not know, keeps its own list of imports: the
// next import breaks it.
const OWN_MAP = /transpileModule|\btranspiled\(|compileFunction|stripTypeScriptTypes|\b(?:Unexpected|Unreviewed|Unstubbed|Forbidden|Unknown) [\w -]*(?:dependency|import|module|require)\b/;
/** Files that stay as they are, each with the reason. */
const ALLOWED: Record<string, string> = {
  "scripts/app-require.test.mts": "this check's own words",
  "scripts/seed/app-modules.ts": "the compiler every loader here shares",
  "scripts/qa-circles-provision.mts": "no test: run by hand, it talks to Testnet, which the tests' loader refuses",
  "scripts/verify-account-photo-provider.mts": "no test: run by hand, it talks to the storage provider, which the tests' loader refuses",
  "scripts/verify-arisan-funding-abi.mts": "no test: run by hand with the Rust toolchain",
};

test("no test or browser fixture keeps its own map of imports", () => {
  const files = ["scripts", "e2e"].flatMap(folder => readdirSync(join(WEB, folder), { recursive: true, encoding: "utf8" }).map(name => `${folder}/${name.replaceAll("\\", "/")}`))
    .filter(name => /\.m?tsx?$/.test(name));
  const own = files.filter(name => !(name in ALLOWED) && OWN_MAP.test(readFileSync(join(WEB, name), "utf8")));
  // Files not converted yet, one a line. It only gets shorter: a converted file must leave it, and none may join.
  const toConvert = readFileSync(join(HERE, "app-require-to-convert.txt"), "utf8").split(/\s+/).filter(Boolean);
  assert.deepEqual(own.filter(name => !toConvert.includes(name)), [], "these keep their own import map: load the module with appRequire or pageModules (scripts/app-require.ts)");
  assert.deepEqual(toConvert.filter(name => !own.includes(name)), [], "these are converted, or gone: take them out of scripts/app-require-to-convert.txt");
  assert.deepEqual(Object.keys(ALLOWED).filter(name => !files.includes(name)), [], "an allowed file that is gone");
});
