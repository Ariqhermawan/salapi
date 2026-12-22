// USDC Send (DESIGN.md §1.4, §1.5, §2 PR-11; CRITIQUE [C9], [C26]): the tagged amount, the exact dollar conversion,
// which asset a viewer's Send uses under the rollout switch, and the recipient trustline read. The server actions and
// the screen are exercised in server-action-safety.test.mts and send-preview-receipt.test.mts.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import ts from "typescript";
import * as sendAsset from "../lib/send-asset.ts";
import { REVAMP_MONEY_COPY, moneyMessage } from "../lib/i18n/revamp-money.ts";
import { REVIEW_TTL_MS, reviewStale } from "../lib/ui/useReviewRefresh.ts";
import { instantTapStub } from "./instant-taps-stubs.mts";

const source = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");
const compile = (path: string) => ts.transpileModule(source(path), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText;
function load<T>(path: string, dependencies: Record<string, unknown>, env: Record<string, string> = {}): T {
  const sandbox = { exports: {} as T };
  runInNewContext(compile(path), { module: sandbox, exports: sandbox.exports, process: { env }, require(name: string) {
    if (instantTapStub(name)) return instantTapStub(name); assert.ok(name in dependencies, `Unexpected ${name}`);
    return dependencies[name];
  } });
  return sandbox.exports;
}
const plain = (value: unknown) => JSON.parse(JSON.stringify(value)) as unknown;

test("[C9] the amount is tagged: USD text only inside { asset: 'USDC' }, and an untagged amount is the legacy XLM stroops", () => {
  assert.deepEqual(sendAsset.parseSendAmountInput("153846154"), { asset: "XLM", stroops: "153846154" });
  assert.deepEqual(sendAsset.parseSendAmountInput({ asset: "XLM", stroops: "153846154" }), { asset: "XLM", stroops: "153846154" });
  assert.deepEqual(sendAsset.parseSendAmountInput({ asset: "USDC", usd: "10" }), { asset: "USDC", usd: "10" });
  for (const value of [{ asset: "USDC", stroops: "10" }, { asset: "XLM", usd: "10" }, { asset: "USDC", usd: "10", stroops: "1" },
    { asset: "USDC", usd: 10 }, { asset: "usdc", usd: "10" }, { usd: "10" }, ["USDC", "10"], null, undefined, 10, true])
    assert.equal(sendAsset.parseSendAmountInput(value), null, JSON.stringify(value));
});

test("USD to USDC is exact for Send: cents × 100,000 within $1 to $1,000,000,000, refused (never rounded) otherwise", () => {
  assert.equal(sendAsset.usdcSendUnits("1"), 10_000_000n);
  assert.equal(sendAsset.usdcSendUnits("12.34"), 123_400_000n);
  assert.equal(sendAsset.usdcSendUnits("1000000000"), 10_000_000_000_000_000n);
  assert.equal(sendAsset.USDC_SEND_MIN_UNITS, 10_000_000n);
  for (const value of ["0.99", "0", "0.00", "1.001", "1e3", "-1", " ", "", "1000000000.01", "1,000", 5, null])
    assert.equal(sendAsset.usdcSendUnits(value), null, String(value));
});

test("the screen's draft keeps what is being typed exact, and gives the server canonical dollars", () => {
  for (const [typed, usd, units] of [["5", "5.00", 50_000_000n], ["5.", "5.00", 50_000_000n], [".5", "0.50", 5_000_000n], ["12.34", "12.34", 123_400_000n],
    ["0", "0.00", 0n], ["0.99", "0.99", 9_900_000n], ["007", "7.00", 70_000_000n]] as const)
    assert.deepEqual(sendAsset.usdcSendDraft(typed), { usd, units }, typed);
  for (const typed of ["", ".", "1.234", "1e3", "-1", "1,5", "$5", "5.5.5"]) assert.equal(sendAsset.usdcSendDraft(typed), null, typed);
  // Whatever the draft hands over, the server's conversion gives the same units.
  for (const typed of ["5", "12.34", "999999.99"]) assert.equal(sendAsset.usdcSendUnits(sendAsset.usdcSendDraft(typed)!.usd), sendAsset.usdcSendDraft(typed)!.units);
});

test("'Send now uses …' is a typed answer whose lines ship in EN/TL/ID/VI", () => {
  assert.deepEqual(sendAsset.sendAssetChangedResult("USDC"), { ok: false, code: "send_asset_changed", asset: "USDC", error: "Send now uses USDC. Review again." });
  assert.deepEqual(sendAsset.sendAssetChangedResult("XLM"), { ok: false, code: "send_asset_changed", asset: "XLM", error: "Send now uses Testnet XLM. Review again." });
  assert.equal(sendAsset.isSendAssetChanged(sendAsset.sendAssetChangedResult("USDC")), true);
  assert.equal(sendAsset.isSendAssetChanged({ ok: false, code: "send_asset_changed", asset: "EURC" }), false);
  for (const key of [...Object.values(sendAsset.SEND_ASSET_CHANGED_MESSAGES),
    "The recipient's USDC trustline could not be checked. Nothing was prepared.",
    "The prepared transfer does not match your review. Nothing was sent. Review it again.",
    "Send Testnet USDC with no real value. Review the amount and username before confirming."]) {
    assert.ok(Object.prototype.hasOwnProperty.call(REVAMP_MONEY_COPY, key), key);
    for (const locale of ["tl", "id", "vi"] as const) assert.notEqual(moneyMessage(locale, key), key, `${locale}: ${key}`);
  }
  // The existing XLM line is unchanged.
  assert.equal(moneyMessage("id", "Send valueless Testnet XLM. Review the amount and username before confirming."),
    "Kirim XLM Testnet yang bukan uang sungguhan. Cek nominal dan username sebelum konfirmasi.");
});

type UsdcSendModule = {
  sendAssetForUser(ownerId: string | null): "XLM" | "USDC";
  viewerSendAsset(): Promise<"XLM" | "USDC">;
  readUsdcRecipientLine(address: string): Promise<unknown>;
};
const OWNER = "00000000-0000-4000-8000-000000000001";
function usdcSend(env: Record<string, string>, options: { harnessPhase?: "default" | null; viewer?: object; account?: object | null | Error } = {}) {
  const reads = { viewer: 0, accounts: 0 };
  const rollout = load<object>("../lib/server/usdcRollout.ts", { "server-only": {} }, env);
  const loaded = load<UsdcSendModule>("../lib/server/usdcSend.ts", {
    "server-only": {}, "@/lib/server/usdcRollout": rollout,
    "@/lib/server/e2eHarness": { harnessRolloutPhase: async () => options.harnessPhase ?? null },
    "@/lib/server/accountWallet": { readAccountWallet: async () => { reads.viewer++; return options.viewer ?? { ok: true, ownerId: OWNER, address: "G" }; } },
    "@/lib/server/usdcWallet": {
      readTestnetAccount: async () => { reads.accounts++; if (options.account instanceof Error) throw options.account; return options.account === undefined ? { balances: [] } : options.account; },
      testnetUsdcBalance: (account: { line?: object }) => ({ trustline: false, authorized: false, balanceUnits: "0", ...account.line }),
      usdcLineHeadroomUnits: (line: { headroomUnits?: bigint }) => line.headroomUnits ?? null,
    },
  });
  return { module: loaded, reads };
}

test("rollout off (Production today): every viewer's Send is XLM, and the page reads no session to decide it", async () => {
  const envs: Record<string, string>[] = [{}, { SALAPI_USDC_ROLLOUT: "off" }, { SALAPI_USDC_ROLLOUT: "on" },
    { SALAPI_USDC_ROLLOUT: "preview", SALAPI_USDC_ROLLOUT_OWNERS: "", VERCEL_ENV: "production" }];
  for (const env of envs) {
    const { module, reads } = usdcSend(env);
    assert.equal(await module.viewerSendAsset(), "XLM", JSON.stringify(env));
    assert.equal(module.sendAssetForUser(OWNER), "XLM", JSON.stringify(env));
    assert.equal(reads.viewer, 0, JSON.stringify(env));
  }
});

test("preview: only an allowlisted owner gets USDC Send; default: everyone; the harness cookie stands in on dev/CI only", async () => {
  const preview = { SALAPI_USDC_ROLLOUT: "preview", SALAPI_USDC_ROLLOUT_OWNERS: `someone-else,${OWNER}` };
  assert.equal(await usdcSend(preview).module.viewerSendAsset(), "USDC");
  assert.equal(usdcSend(preview).module.sendAssetForUser(OWNER), "USDC");
  assert.equal(usdcSend(preview).module.sendAssetForUser("someone-other"), "XLM");
  assert.equal(usdcSend(preview).module.sendAssetForUser(null), "XLM");
  assert.equal(await usdcSend(preview, { viewer: { ok: true, ownerId: "not-listed", address: "G" } }).module.viewerSendAsset(), "XLM");
  // A signed-in owner whose wallet is not set up yet is still that owner; an unreadable session is nobody.
  assert.equal(await usdcSend(preview, { viewer: { ok: false, code: "no_wallet", ownerId: OWNER } }).module.viewerSendAsset(), "USDC");
  assert.equal(await usdcSend(preview, { viewer: { ok: false, code: "unavailable" } }).module.viewerSendAsset(), "XLM");
  const everyone = usdcSend({ SALAPI_USDC_ROLLOUT: "default" });
  assert.equal(await everyone.module.viewerSendAsset(), "USDC"); assert.equal(everyone.reads.viewer, 0);
  // [C21] The CI E2E server sets no rollout variable; the harness phase cookie (null in production) drives `default`.
  const harness = usdcSend({}, { harnessPhase: "default" });
  assert.equal(await harness.module.viewerSendAsset(), "USDC"); assert.equal(harness.reads.viewer, 0);
  // Server actions decide from the switch alone, never from a cookie (lib/server/usdcSend.ts sendAssetForUser).
  assert.equal(harness.module.sendAssetForUser(OWNER), "XLM");
});

test("[C26] the recipient's USDC line: a 404 account is null (\"can't receive USDC yet\"), an outage throws, never a made-up line", async () => {
  assert.equal(await usdcSend({}, { account: null }).module.readUsdcRecipientLine("G"), null);
  assert.deepEqual(plain(await usdcSend({}, { account: { line: { trustline: true, authorized: true } } }).module.readUsdcRecipientLine("G")),
    { trustline: true, authorized: true, headroomUnits: null });
  assert.deepEqual(plain(await usdcSend({}, { account: { balances: [] } }).module.readUsdcRecipientLine("G")),
    { trustline: false, authorized: false, headroomUnits: null });
  await assert.rejects(usdcSend({}, { account: new Error("Stellar Testnet account lookup failed") }).module.readUsdcRecipientLine("G"));
});

test("the recipient's USDC line carries the room left under its limit, read with the real Horizon line parser", async () => {
  // lib/usdc.ts and lib/money.ts, and the real lib/server/usdcWallet.ts testnetUsdcBalance / usdcLineHeadroomUnits.
  const run = <T,>(path: string, dependencies: Record<string, unknown>): T => {
    const exports = {} as T;
    runInNewContext(compile(path), { exports, URLSearchParams, require(name: string) {
      if (instantTapStub(name)) return instantTapStub(name); assert.ok(name in dependencies, `Unexpected ${name}`);
      return dependencies[name];
    } });
    return exports;
  };
  const usdc = run<object>("../lib/usdc.ts", { "./wallet-activity": { USDC_TESTNET_ISSUER: "GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5" } });
  const wallet = run<{ testnetUsdcBalance: unknown; usdcLineHeadroomUnits: unknown }>("../lib/server/usdcWallet.ts", {
    "server-only": {}, "@stellar/stellar-sdk": { Networks: {}, StrKey: {} }, "@/lib/money": run<object>("../lib/money.ts", {}), "@/lib/usdc": usdc });
  const recipientLine = async (fields: Record<string, unknown> | null) => {
    const rollout = load<object>("../lib/server/usdcRollout.ts", { "server-only": {} });
    const send = load<UsdcSendModule>("../lib/server/usdcSend.ts", {
      "server-only": {}, "@/lib/server/usdcRollout": rollout,
      "@/lib/server/e2eHarness": { harnessRolloutPhase: async () => null },
      "@/lib/server/accountWallet": { readAccountWallet: async () => { throw Error("not read"); } },
      "@/lib/server/usdcWallet": { readTestnetAccount: async () => ({ balances: fields ? [{ asset_type: "credit_alphanum4", asset_code: "USDC",
        asset_issuer: "GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5", is_authorized: true, ...fields }] : [] }),
        testnetUsdcBalance: wallet.testnetUsdcBalance, usdcLineHeadroomUnits: wallet.usdcLineHeadroomUnits },
    });
    return plain(await send.readUsdcRecipientLine("G"));
  };
  // 200 limit, 150 held and 20 promised in by an offer: 30 USDC of room, whatever is spendable.
  assert.deepEqual(await recipientLine({ balance: "150", buying_liabilities: "20", limit: "200" }),
    { trustline: true, authorized: true, headroomUnits: "300000000" });
  // A full line has no room at all.
  assert.deepEqual(await recipientLine({ balance: "200", limit: "200" }), { trustline: true, authorized: true, headroomUnits: "0" });
  // No limit reported: unknown, never a guess. No line: nothing to measure.
  assert.deepEqual(await recipientLine({ balance: "1" }), { trustline: true, authorized: true, headroomUnits: null });
  assert.deepEqual(await recipientLine(null), { trustline: false, authorized: false, headroomUnits: null });
});

test("the /send page passes the asset only for USDC, so the XLM screen renders with exactly its old props", () => {
  const page = source("../app/send/(form)/page.tsx");
  // The asset check starts beside the session gate; the spendable balance read the page starts streams to both screens.
  assert.match(page, /const asset = viewerSendAsset\(\);/);
  assert.match(page, /if \(await asset === "USDC"\)\n\s+return <SendScreen initialTo=\{recipient\} harnessBalance=\{harnessBalance\} sendAsset="USDC" harnessUsdc=\{await harnessUsdcSpending\(\)\}\n\s+networkFeeSponsored=\{networkFeeSponsored\(\)\} initialSpending=\{initialSpending\} \/>;/);
  assert.match(page, /\n\s+return <SendScreen initialTo=\{recipient\} harnessBalance=\{harnessBalance\} initialSpending=\{initialSpending\} \/>;\n\}/);
  // The screen never reads the switch: no environment, no rollout module, no NEXT_PUBLIC flag.
  const screen = source("../components/screens/SendScreen.tsx");
  assert.doesNotMatch(screen, /process\.env|usdcRollout|usdcForUser|NEXT_PUBLIC/);
  // Nothing public or edge-cached decides a Send asset ([C8]); the per-user choice lives in a server-only module.
  assert.match(source("../lib/server/usdcSend.ts"), /^import "server-only";/);
});

test("K10: a local amount is fixed as exact USDC at Review, at a fresh rate only, and nothing after Review reads a rate", () => {
  const screen = source("../components/screens/SendScreen.tsx");
  const review = screen.slice(screen.indexOf("  function reviewTransfer() {"), screen.indexOf("  function doSend() {"));
  const send = screen.slice(screen.indexOf("  function doSend() {"), screen.indexOf("  function checkSubmitted() {"));
  // The lock: a fresh CoinGecko quote only (freshOnly = true); a stale one is refreshed and Review waits for another tap.
  assert.match(review, /const lockedCents = usdcMode && localTyped \? localTextToUsdcCents\(amount, prices, localTyped, Date\.now\(\), true\) : null;/);
  assert.match(review, /if \(usdcMode && localTyped && lockedCents === null\) \{\n\s+void refresh\(true\);\n\s+return;\n\s+\}/);
  // The locked cents become the dollars the server reads and the units this screen expects ([C9]); Review shows them.
  assert.match(review, /const lockedDraft = lockedCents === null \? null : usdcSendDraft\(usdCentsToText\(lockedCents\)\);/);
  assert.match(review, /\{ amount: lockedDraft\?\.usd \?\? amount, currency: "en" \}/);
  assert.match(review, /const usdcAmount = usdcMode \? lockedDraft \?\? usdcDraft : null;/);
  assert.match(review, /prepareUsernameSend\(clean, \{ asset: "USDC", usd: usdcAmount\.usd \}, r\.address\)/);
  assert.match(review, /preparedUsdc\?\.amountUnits !== usdcAmount\.units\.toString\(\)/);
  // After Review only the intent moves money: Send reads no price, no conversion and no local text.
  assert.doesNotMatch(send, /localTextToUsdcCents|usdcUnitsToLocalText|prices|localTyped/);
  assert.match(send, /confirmUsernameSend\(recipient\.intentId, "USDC"\)/);
  // A shortfall answer is matched to the field as it was reviewed, not to the locked dollars.
  assert.match(send, /keepUsdcShortfall\(r, recipient\.fieldText, recipient\.username\)/);
  // The typed currency is fixed by the first edit, so a rate arriving later never re-reads typed digits.
  assert.match(screen, /if \(typeIn === null && usdcMode\) setTypeIn\(localTyped \?\? "en"\);/);
  // The web share card shows the dollars the local amount makes, never the local digits read as dollars.
  assert.match(screen, /const cardAmount = recipient \? recipient\.input\.amount : localTyped \? usdcDraft\?\.usd \?\? "" : amount;/);
  assert.match(screen, /<WebSendPreview amount=\{done\?\.posterAmount \?\? previewAmount\(cardAmount\)\}/);
  // No rate, no local typing: the default is USD until a rate is known.
  assert.match(screen, /typeIn === null \? localRate \? localCurrency : null : frozenLocal/);
});

test("Send's and Tip's Review run out with the server's intent: no later, and never sent in its last 15 seconds", async () => {
  const { CONFIRMATION_INTENT_TTL_SECONDS } = await import("../lib/confirmation-intent.ts");
  assert.equal(REVIEW_TTL_MS, CONFIRMATION_INTENT_TTL_SECONDS * 1000);
  assert.equal(reviewStale(Date.now() - 100_000), false);
  assert.equal(reviewStale(Date.now() - 105_000), true);
});
