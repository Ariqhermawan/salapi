// Run the contract TTL keeper (lib/server/contractTtl.ts) by hand, the same code the daily cron runs.
// docs/operations/contract-ttl.md. From web/:
//
//   node --experimental-strip-types scripts/contract-ttl.mts                       read-only: every watched entry and its TTL
//   node --experimental-strip-types scripts/contract-ttl.mts --execute             restore + extend what is due, rent paid by
//                                                                                  a fresh Friendbot account (no secret, no authority)
//   node --experimental-strip-types scripts/contract-ttl.mts --username sopranos   also watch (and with --execute restore and
//                                                                                  extend) that username's Name and Owner entries
//
// Stellar Testnet only. No env file is read and no Telegram message is sent.
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { createAppModuleLoader } from "./seed/app-modules.ts";
import type * as Keeper from "../lib/server/contractTtl.ts";
import { LEDGERS_PER_DAY } from "../lib/contract-ttl-plan.ts";

const { values } = parseArgs({ options: { execute: { type: "boolean", default: false }, username: { type: "string", multiple: true, default: [] } } });
const loader = createAppModuleLoader(resolve(dirname(fileURLToPath(import.meta.url)), ".."), {
  "lib/server/telegram": { async sendTelegram() { return { ok: false, configured: false }; } },
});
const keeper = loader.load<typeof Keeper>("lib/server/contractTtl");

const extra = [];
for (const username of values.username) extra.push(...await keeper.usernameKeys(username.replace(/^@/, "")));
const run = await keeper.runContractTtlKeeper({ mode: values.execute ? "extend" : "report", extra });

for (const entry of run.entries) {
  const left = entry.liveUntil === null ? "not found" : entry.liveUntil <= run.latest ? "ARCHIVED" : `${((entry.liveUntil - run.latest) / LEDGERS_PER_DAY).toFixed(1)} d`;
  console.log(`${entry.label.padEnd(64)} ${String(entry.liveUntil ?? "-").padStart(9)}  ${left}`);
}
console.log(`\nLedger ${run.latest} · mode ${run.mode} · watched ${run.tracked} · due ${run.due} · restored ${run.restored} · extended ${run.extended}`);
for (const hash of run.transactions) console.log(`tx https://stellar.expert/explorer/testnet/tx/${hash}`);
for (const alert of run.alerts) console.log(`ALERT ${alert}`);
process.exitCode = run.ok ? 0 : 1;
