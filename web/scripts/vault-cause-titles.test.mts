import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import ts from "typescript";

type Read = (deployment: { key: string }, id: string) => Promise<{ campaign: { title: string } }>;
function load(read: Read, wait?: (done: () => void) => void) {
  const source = readFileSync(new URL("../lib/server/vaultCauseTitles.ts", import.meta.url), "utf8");
  const code = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  const exports = {} as { withVaultCauseTitles: (events: object[], key: string) => Promise<{ causeTitle?: string }[]> };
  runInNewContext(code, { exports, Date, Map, Set, Promise, setTimeout: (done: () => void) => { wait?.(done); return 0; }, clearTimeout() {}, require: (name: string) => {
    if (name === "server-only") return {};
    if (name === "@/lib/server/causeCampaignV2") return { readCauseV2Campaign: read };
    if (name === "@/lib/server/causeDeployments") return { causeDeployment: (key: string) => ({ key }) };
    throw Error(`Unexpected import ${name}`);
  } });
  return exports.withVaultCauseTitles;
}

test("a cause fee row says which cause paid, told apart by contract, and each title is read once", async () => {
  const reads: string[] = [];
  const titled = load(async ({ key }, id) => { reads.push(`${key}-${id}`); if (id === "9") throw Error("down"); return { campaign: { title: `Cause ${key} ${id}` } }; });
  const events = [{ id: "a", causeId: "1" }, { id: "b", causeId: "1", causeKey: "v4" }, { id: "c", causeId: "9" }, { id: "gift" }, { id: "d", causeId: "1" }];
  const titles = async () => Array.from(await titled(events, "v3"), event => event.causeTitle);
  assert.deepEqual(await titles(), ["Cause v3 1", "Cause v4 1", undefined, undefined, "Cause v3 1"]);
  assert.deepEqual(reads.sort(), ["v3-1", "v3-9", "v4-1"]);
  await titles();
  assert.deepEqual(reads.sort(), ["v3-1", "v3-9", "v3-9", "v4-1"], "only the title that failed is read again");
});

test("a title that hangs does not hold the feed", async () => {
  const titled = load(() => new Promise(() => {}), done => done());
  assert.deepEqual(Array.from(await titled([{ id: "a", causeId: "1" }], "v3"), event => event.causeTitle), [undefined]);
});
