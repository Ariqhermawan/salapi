import test from "node:test";
import assert from "node:assert/strict";
import * as sdk from "@stellar/stellar-sdk";
import { activityContextHref, causeDonationSplit, filterWalletActivity, normalizeWalletActivity, type WalletActivityItem, type WalletActivityContext } from "../lib/wallet-activity.ts";
import { purposeName } from "../lib/activity-receipt.ts";
import { appRequire } from "./app-require.ts";
import { nextCache } from "./next-cache.ts";

const wallet = sdk.StrKey.encodeEd25519PublicKey(Buffer.alloc(32, 7));
const other = sdk.StrKey.encodeEd25519PublicKey(Buffer.alloc(32, 8));
const contract = (n: number) => sdk.StrKey.encodeContract(Buffer.alloc(32, n));
const causeV1 = contract(23), causeV2 = contract(24), causeV3 = contract(25), causeV5 = contract(26);
const configured = { campaign: contract(9), recurringCampaign: contract(16), arisan: contract(10), disaster: contract(11), disasterV4: contract(17), paluwagan: contract(12), savings: contract(13) };
const seed = [{ id: "ate-mei-dialysis", title: "Ate Mei needs dialysis - 12 sessions to stabilize" }];
const mapping = { circleId: seed[0].id, campaignId: "7", campaignTitle: `QA Circles: ${seed[0].id}`, creatorWallet: wallet, beneficiaryWallet: other,
  approverWallets: [20, 21, 22].map(n => sdk.StrKey.encodeEd25519PublicKey(Buffer.alloc(32, n))), creatorCutBps: 500, fundingDeadline: "1800000000", reviewDeadline: "1800000100" };
type CoverRow = { campaignId: string; title: string; coverSrc: string };
type CoverOptions = { rows?: CoverRow[]; fail?: boolean; verify?(raw: unknown, stored: CoverRow): boolean };
function harness(options: { fail?: boolean; wrongId?: boolean; gate?: Promise<void>; linked?: boolean; /** The links between D4 causes and the catalog can't be read. */ linksUnread?: boolean; wrongConfig?: boolean; cause?: boolean; covers?: CoverOptions; v5?: "preview"; /** What every server shares (Next's data cache). */ kept?: Map<string, unknown> } = {}) {
  const calls: { method: string; id: unknown }[] = [];
  const coverReads: { contractId: string; ids: string[] }[] = [];
  let active = 0, maxActive = 0;
  class ReadOnlyRpc {
    constructor(url: string, config: { timeout: number }) { assert.equal(url, "https://soroban-testnet.stellar.org"); assert.ok(config.timeout > 0 && config.timeout <= 2000); }
    async simulateTransaction(tx: sdk.Transaction) {
      assert.equal(tx.signatures.length, 0);
      const op = tx.operations[0];
      assert(op.type === "invokeHostFunction" && op.func.type === "hostFunctionTypeInvokeContract");
      const call = op.func.invokeContract, method = call.functionName.toString(), id = sdk.scValToNative(call.args[0]);
      calls.push({ method, id }); active++; maxActive = Math.max(maxActive, active);
      if (options.gate) await options.gate;
      else await Promise.resolve(); active--;
      if (options.fail) throw Error("Title unavailable");
      if (options.cause && method === "campaign") return { result: { retval: sdk.nativeToScVal({ id: options.wrongId ? 99n : id, title: "Clean water for Barangay 7", category: "Clean water",
        config: { organizer_fee_bps: sc(250, "u32") }, total: 50000000n }, { type: { id: [null, "u64"] } }) } };
      const value = method === "campaign" ? { id: options.wrongId ? 99n : id, title: options.linked ? mapping.campaignTitle : "Dialysis - 12 sessions",
        config: { creator: options.wrongConfig ? other : wallet, beneficiary: other, token: contract(14), creator_cut_bps: sc(500, "u32"), funding_deadline: 1800000000n, review_deadline: 1800000100n, approvers: mapping.approverWallets },
        state: ["Funding"], total: 100000000n, escrow: 100000000n, approvals: [], proof_hash: null, proof_url: "" } : { host: wallet, name: "ARIQ IMAM NONI" };
      return { result: { retval: sdk.nativeToScVal(value) } };
    }
  }
  type Api = {
    activityContextFromRecord(item: WalletActivityItem, record: unknown, viewer: string, deployments?: typeof configured & { disasterV4Usdc?: string }): WalletActivityContext | undefined;
    attachActivityContexts(items: WalletActivityItem[], records: unknown[], viewer: string): WalletActivityItem[];
    readActivityContextTitles(items: WalletActivityItem[]): Promise<WalletActivityItem[]>;
    resolveActivityContextTitles(items: WalletActivityItem[]): Promise<(rows: WalletActivityItem[]) => WalletActivityItem[]>;
    markArchivedVaultRows(items: WalletActivityItem[], currentVault: "legacy-v4" | "usdc-v4", deployments?: typeof configured & { disasterV4Usdc?: string }): WalletActivityItem[];
  };
  const exports = appRequire({ stubs: {
    "next/cache": nextCache(options.kept),
    "@/lib/server/circlesTestnet": { readCircleDiscoveryMappings: async () => options.linksUnread ? null : options.linked ? [mapping] : [] },
    "@/lib/circles/seed": { SEED_CIRCLES: seed },
    // The published rows and the catalog's own check are lib/server/activityDonationCovers.ts; here the row read is a
    // fixture and the check is `covers.verify` (default: the campaign read on-chain has the row's id).
    "@/lib/server/activityDonationCovers": {
      async readDonationCoverPublications(contractId: string, ids: string[]) {
        coverReads.push({ contractId, ids: [...ids] });
        if (options.covers?.fail) throw Error("Published Cause data is unavailable.");
        return (options.covers?.rows ?? []).filter(row => ids.includes(row.campaignId));
      },
      verifiedDonationCover(_version: number, _contractId: string, raw: { id?: unknown } | undefined, stored: CoverRow | undefined) {
        if (!stored) return null;
        const verify = options.covers?.verify ?? ((value: { id?: unknown } | undefined, row: CoverRow) => String(value?.id) === row.campaignId);
        return verify(raw, stored) ? stored.coverSrc : null;
      },
    },
    "@stellar/stellar-sdk": { ...sdk, rpc: { Server: ReadOnlyRpc, Api: { isSimulationSuccess: (r: { result?: unknown }) => !!r.result } } },
    "@/lib/server/stellar": { CONTRACTS: { tokenXlmSac: contract(14) }, RPC_URL: "https://soroban-testnet.stellar.org", donationCampaignId: () => configured.campaign,
      recurringCampaignId: () => configured.recurringCampaign, arisanRoomsId: () => configured.arisan,
      disasterId: () => configured.disaster, disasterV4Id: () => configured.disasterV4, paluwaganId: () => configured.paluwagan, smartSavingsId: () => configured.savings,
      causeCampaignV1Id: () => causeV1, causeCampaignV2Id: () => causeV2 },
    // The Vault v4 and cause ids come from the registries (lib/server/vaultDeployments.ts, causeDeployments.ts).
    "@/lib/server/causeDeployments": { causeDeployment: (key: string) => key === "v1" ? { key, contractId: causeV1 } : key === "v2" ? { key, contractId: causeV2 } : key === "v3" ? { key, contractId: causeV3 } : key === "v5" ? { key, contractId: causeV5 } : null },
    "@/lib/server/causeV5Rollout": { causeV5Phase: () => options.v5 ?? "off" },
    "@/lib/server/vaultDeployments": { vaultDeployment: (key: string) => key === "legacy-v4" ? { key, contractId: configured.disasterV4 } : null },
  } })<Api>("@/lib/server/walletActivityContext");
  return { ...exports, calls, coverReads, get maxActive() { return maxActive; } };
}
const sc = (value: unknown, type: "u32" | "u64" | "i128" | "symbol") => sdk.nativeToScVal(value, { type });
const addr = (value = wallet) => new sdk.Address(value).toScVal();
function receipt(target: string, method: string, args: sdk.xdr.ScVal[], direction: "sent" | "received" = "sent", source = wallet) {
  const tx = new sdk.TransactionBuilder(new sdk.Account(source, "1"), { networkPassphrase: sdk.Networks.TESTNET, fee: sdk.BASE_FEE })
    .addOperation(new sdk.Contract(target).call(method, ...args)).setTimeout(30).build();
  const hash = Buffer.from(tx.hash()).toString("hex");
  const record = { id: "100", paging_token: "100", transaction_hash: hash, transaction_successful: true, source_account: source,
    type: "invoke_host_function", created_at: "2026-10-08T05:35:12Z",
    transaction: { hash, successful: true, envelope_xdr: tx.toXDR() },
    asset_balance_changes: [{ asset_type: "native", type: "transfer", from: direction === "sent" ? wallet : target, to: direction === "sent" ? target : wallet, amount: "10.0000000" }] };
  return { record, item: normalizeWalletActivity([record], wallet)[0] };
}

test("successful D4 donation identifies its exact campaign without changing actual XLM", () => {
  const { record, item } = receipt(configured.campaign, "donate", [sc(7n, "u64"), addr(), sc(100000000n, "i128")]);
  const h = harness(), result = h.attachActivityContexts([item], [record], wallet)[0];
  assert.equal(result.context?.type, "campaign-donation"); assert.equal(result.context?.referenceId, "7");
  assert.equal(result.amountStroops, item.amountStroops); assert.equal(result.hash, item.hash);
  assert.equal(activityContextHref(result.context), "/campaigns?id=7"); assert.deepEqual(h.calls, []);
});

test("D5 recurring donations, refunds and stage payouts keep their recurring campaign route", () => {
  const h = harness();
  const donation = receipt(configured.recurringCampaign, "donate", [sc(7n, "u64"), addr(), sc(100000000n, "i128")]);
  const donated = h.attachActivityContexts([donation.item], [donation.record], wallet)[0];
  assert.equal(donated.context?.type, "campaign-donation");
  assert.equal(donated.context?.referenceId, "r7");
  assert.equal(activityContextHref(donated.context), "/campaigns?id=r7");
  assert.equal(filterWalletActivity([donated], "donated").length, 1);

  const refund = receipt(configured.recurringCampaign, "refund", [sc(7n, "u64"), addr()], "received");
  const refunded = h.attachActivityContexts([refund.item], [refund.record], wallet)[0];
  assert.equal(refunded.context?.type, "campaign-refund");
  assert.equal(activityContextHref(refunded.context), "/campaigns?id=r7");

  const payout = receipt(configured.recurringCampaign, "release", [sc(7n, "u64")], "received", other);
  const released = h.attachActivityContexts([payout.item], [payout.record], wallet)[0];
  assert.equal(released.context?.type, "campaign-payout");
  assert.equal(activityContextHref(released.context), "/campaigns?id=r7");
});

test("arisan winnings are actual received funds from finalize_draw, including another caller", () => {
  const { record, item } = receipt(configured.arisan, "finalize_draw", [sc(9, "u32"), addr(other)], "received", other);
  const context = harness().activityContextFromRecord(item, record, wallet);
  assert.equal(context?.type, "arisan-win"); assert.equal(context?.referenceId, "9"); assert.equal(activityContextHref(context), "/arisan/9");
});

test("refunds never appear as arisan winnings or campaign donations", () => {
  for (const method of ["leave_room", "cancel_room", "emergency_dissolve"]) {
    const { record, item } = receipt(configured.arisan, method, [sc(9, "u32"), addr()], "received");
    assert.equal(harness().activityContextFromRecord(item, record, wallet)?.type, "arisan-refund");
  }
  const { record, item } = receipt(configured.campaign, "refund", [sc(7n, "u64"), addr()], "received");
  assert.equal(harness().activityContextFromRecord(item, record, wallet)?.type, "campaign-refund");
});

test("Disaster Vault contribution is native XLM with a separate pool purpose", () => {
  const { record, item } = receipt(configured.disaster, "contribute", [addr(), sc(100000000n, "i128")]);
  const context = harness().activityContextFromRecord(item, record, wallet);
  assert.equal(context?.type, "disaster-contribution"); assert.equal(activityContextHref(context, false, false), "/vault");
});

test("v4 pair-pool contributions and two-recipient payout receipts keep the Disaster Vault route", () => {
  const h = harness();
  const contribution = receipt(configured.disasterV4, "contribute", [addr(), sc(100000000n, "i128")]);
  assert.equal(h.activityContextFromRecord(contribution.item, contribution.record, wallet)?.type, "disaster-contribution");
  const payout = receipt(configured.disasterV4, "execute", [addr(other), sc(4n, "u64")], "received", other);
  const context = h.activityContextFromRecord(payout.item, payout.record, wallet);
  assert.equal(context?.type, "disaster-payout"); assert.equal(context?.referenceId, "4");
  assert.equal(activityContextHref(context, false, false), "/vault");
});

test("the USDC Disaster Vault's contributions and payouts read as Disaster Vault rows, matched on their asset (PR-10)", () => {
  const h = harness();
  const usdcVault = contract(18);
  const deployments = { ...configured, disasterV4Usdc: usdcVault };
  // The same receipt as a USDC SAC movement (Circle Testnet USDC), as Horizon reports a contract-mediated USDC transfer.
  const usdcReceipt = (target: string, method: string, args: sdk.xdr.ScVal[], direction: "sent" | "received" = "sent", source = wallet) => {
    const { record } = receipt(target, method, args, direction, source);
    const usdc = { ...record, asset_balance_changes: [{ asset_type: "credit_alphanum4", asset_code: "USDC",
      asset_issuer: "GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5", type: "transfer",
      from: direction === "sent" ? wallet : target, to: direction === "sent" ? target : wallet, amount: "10.0000000" }] };
    return { record: usdc, item: normalizeWalletActivity([usdc], wallet)[0] };
  };
  const contribution = usdcReceipt(usdcVault, "contribute", [addr(), sc(100000000n, "i128")]);
  assert.equal(contribution.item.asset.code, "USDC");
  const contributed = h.activityContextFromRecord(contribution.item, contribution.record, wallet, deployments);
  assert.equal(contributed?.type, "disaster-contribution");
  assert.equal(activityContextHref(contributed, false, false), "/vault");
  assert.equal(filterWalletActivity([{ ...contribution.item, context: contributed }], "donated").length, 1);
  const payout = usdcReceipt(usdcVault, "execute", [addr(other), sc(4n, "u64")], "received", other);
  const paid = h.activityContextFromRecord(payout.item, payout.record, wallet, deployments);
  assert.deepEqual([paid?.type, paid?.referenceId], ["disaster-payout", "4"]);
  // Each contract moves one asset: USDC never reads as a CB76 (or any XLM) purpose, and XLM never as the USDC vault's.
  const usdcOnLegacy = usdcReceipt(configured.disasterV4, "contribute", [addr(), sc(100000000n, "i128")]);
  assert.equal(h.activityContextFromRecord(usdcOnLegacy.item, usdcOnLegacy.record, wallet, deployments), undefined);
  const xlmOnUsdc = receipt(usdcVault, "contribute", [addr(), sc(100000000n, "i128")]);
  assert.equal(h.activityContextFromRecord(xlmOnUsdc.item, xlmOnUsdc.record, wallet, deployments), undefined);
  // Without the USDC vault pinned, a USDC movement has no purpose, and CB76's XLM rows are exactly as before.
  assert.equal(h.activityContextFromRecord(contribution.item, contribution.record, wallet), undefined);
  const legacy = receipt(configured.disasterV4, "contribute", [addr(), sc(100000000n, "i128")]);
  assert.equal(h.activityContextFromRecord(legacy.item, legacy.record, wallet, deployments)?.type, "disaster-contribution");
});

test("once the USDC vault is the viewer's current vault, CB76 rows open /vault/legacy-v4; USDC rows keep /vault; off is untouched", () => {
  const h = harness();
  const usdcVault = contract(18);
  const deployments = { ...configured, disasterV4Usdc: usdcVault };
  const withContext = (target: string, method: string, args: sdk.xdr.ScVal[], direction: "sent" | "received" = "sent", source = wallet, usdc = false) => {
    const { record } = receipt(target, method, args, direction, source);
    const moved = usdc ? { ...record, asset_balance_changes: [{ asset_type: "credit_alphanum4", asset_code: "USDC",
      asset_issuer: "GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5", type: "transfer",
      from: direction === "sent" ? wallet : target, to: direction === "sent" ? target : wallet, amount: "10.0000000" }] } : record;
    const item = normalizeWalletActivity([moved], wallet)[0];
    const context = h.activityContextFromRecord(item, moved, wallet, deployments);
    assert.ok(context, `${target} ${method}`);
    return { ...item, context };
  };
  const legacyContribution = withContext(configured.disasterV4, "contribute", [addr(), sc(100000000n, "i128")]);
  const legacyPayout = withContext(configured.disasterV4, "execute", [addr(other), sc(4n, "u64")], "received", other);
  const usdcContribution = withContext(usdcVault, "contribute", [addr(), sc(100000000n, "i128")], "sent", wallet, true);
  const usdcPayout = withContext(usdcVault, "execute", [addr(other), sc(4n, "u64")], "received", other, true);
  const singleAdmin = withContext(configured.disaster, "contribute", [addr(), sc(100000000n, "i128")]);
  const donation = withContext(configured.campaign, "donate", [sc(7n, "u64"), addr(), sc(100000000n, "i128")]);
  const items = [legacyContribution, legacyPayout, usdcContribution, usdcPayout, singleAdmin, donation];
  // Its own links, as they are once the Vault is shown again; scripts/vault-hidden.test.mts covers it hidden.
  const hrefs = (rows: WalletActivityItem[]) => rows.map(row => activityContextHref(row.context, false, false));
  // Off, or a viewer the switch has not picked: CB76 is current, so the very same rows come back and every link is as today.
  const off = h.markArchivedVaultRows(items, "legacy-v4", deployments);
  assert.equal(off, items);
  assert.ok(off.every(row => row.context && !("archivedVault" in row.context)));
  assert.deepEqual(hrefs(off), ["/vault", "/vault", "/vault", "/vault", "/vault", "/campaigns?id=7"]);
  // The USDC vault is current: CB76's contribution and payout open its archive; the USDC vault's rows open /vault.
  const flipped = h.markArchivedVaultRows(items, "usdc-v4", deployments);
  assert.deepEqual(hrefs(flipped), ["/vault/legacy-v4", "/vault/legacy-v4", "/vault", "/vault", "/vault", "/campaigns?id=7"]);
  assert.deepEqual(flipped.map(row => row.context?.archivedVault), ["legacy-v4", "legacy-v4", undefined, undefined, undefined, undefined]);
  // Only the context gains the mark: the movement itself (asset, amount, purpose) is untouched, and so are the inputs.
  assert.deepEqual({ ...flipped[0], context: { ...flipped[0].context, archivedVault: undefined } }, { ...legacyContribution, context: { ...legacyContribution.context, archivedVault: undefined } });
  assert.deepEqual(hrefs(items), ["/vault", "/vault", "/vault", "/vault", "/vault", "/campaigns?id=7"]);
  // A row without a purpose, or with CB76 not pinned (CI disables it), is never marked.
  const plainRow = normalizeWalletActivity([receipt(configured.disasterV4, "contribute", [addr(), sc(100000000n, "i128")]).record], wallet)[0];
  assert.deepEqual(h.markArchivedVaultRows([plainRow], "usdc-v4", deployments), [plainRow]);
  assert.equal(h.markArchivedVaultRows(items, "usdc-v4", { ...deployments, disasterV4: null as never }).some(row => row.context?.archivedVault), false);
});

test("unknown contracts, calls, wrong asset, amount, source, participant, failed receipt and hash mismatch never invent a purpose", () => {
  const h = harness(), { record, item } = receipt(configured.campaign, "donate", [sc(7n, "u64"), addr(), sc(100000000n, "i128")]);
  for (const broken of [{ ...record, transaction_successful: false }, { ...record, source_account: other }, { ...record, transaction_hash: "b".repeat(64) },
    { ...record, transaction: { ...record.transaction, successful: false } }, { ...record, transaction: { ...record.transaction, envelope_xdr: "bad" } }]) assert.equal(h.activityContextFromRecord(item, broken, wallet), undefined);
  assert.equal(h.activityContextFromRecord({ ...item, amountStroops: "1" }, record, wallet), undefined);
  assert.equal(h.activityContextFromRecord({ ...item, direction: "received" }, record, wallet), undefined);
  assert.equal(h.activityContextFromRecord(item, record, other), undefined);
  assert.equal(h.activityContextFromRecord(item, record, wallet, { ...configured, campaign: contract(19) }), undefined);
  const unknown = receipt(configured.arisan, "withdraw", [sc(9, "u32"), addr()], "received");
  assert.equal(h.activityContextFromRecord(unknown.item, unknown.record, wallet), undefined);
  const wrong = receipt(configured.campaign, "donate", [sc(7n, "u64"), addr(other), sc(100000000n, "i128")]);
  assert.equal(h.activityContextFromRecord(wrong.item, wrong.record, wallet), undefined);
});

test("optional title reads are parallel, unique, unsigned and bind campaign IDs; missing titles preserve movements", async () => {
  const h = harness();
  const items = [7, 8, 9].map(n => { const fixture = receipt(configured.campaign, "donate", [sc(BigInt(n), "u64"), addr(), sc(100000000n, "i128")]); return h.attachActivityContexts([fixture.item], [fixture.record], wallet)[0]; });
  const room = receipt(configured.arisan, "finalize_draw", [sc(9, "u32"), addr()], "received");
  const all = [...items, items[0], h.attachActivityContexts([room.item], [room.record], wallet)[0]];
  const enriched = await h.readActivityContextTitles(all);
  assert.equal(h.calls.length, 4); assert.equal(h.maxActive, 4);
  assert.equal(enriched[0].context?.title, "Dialysis - 12 sessions"); assert.equal(enriched.at(-1)?.context?.title, "ARIQ IMAM NONI");
  for (const fail of [{ fail: true }, { wrongId: true }]) {
    const missing = await harness(fail).readActivityContextTitles([items[0]]);
    assert.equal(missing[0].amountStroops, items[0].amountStroops); assert.equal(missing[0].context?.referenceId, "7"); assert.equal(missing[0].context?.title, null);
  }
});

test("every campaign on an Activity page gets its title, not only the newest eight, six reads at a time", async () => {
  const h = harness();
  const items = Array.from({ length: 12 }, (_, i) => {
    const fixture = receipt(configured.campaign, "donate", [sc(BigInt(i + 1), "u64"), addr(), sc(100000000n, "i128")]);
    return h.attachActivityContexts([fixture.item], [fixture.record], wallet)[0];
  });
  const titled = await h.readActivityContextTitles(items);
  assert.equal(h.calls.length, 12, "one read per campaign");
  assert.ok(h.maxActive <= 6, `at most six at once, saw ${h.maxActive}`);
  assert.deepEqual(titled.map(item => item.context?.title), Array(12).fill("Dialysis - 12 sessions"), "the ninth and later rows are named too");
});

test("recurring campaign title reads use the numeric Soroban ID and retain the route namespace", async () => {
  const h = harness();
  const fixture = receipt(configured.recurringCampaign, "donate", [sc(7n, "u64"), addr(), sc(100000000n, "i128")]);
  const contextual = h.attachActivityContexts([fixture.item], [fixture.record], wallet)[0];
  const result = (await h.readActivityContextTitles([contextual]))[0];
  assert.equal(h.calls.length, 1);
  assert.equal(h.calls[0].method, "campaign");
  assert.equal(h.calls[0].id, 7n);
  assert.equal(result.context?.title, "Dialysis - 12 sessions");
  assert.equal(result.context?.referenceId, "r7");
  assert.equal(activityContextHref(result.context), "/campaigns?id=r7");
});

test("internal purpose links cannot inject URLs or query parameters", () => {
  for (const id of ["https://evil.test", "7&redirect=evil", "0", "01", "1/../../settings", "r0", "r01", "r7&next=evil"]) {
    // Outside local preview bare /campaigns redirects to /causes; the D4 archive list stays reachable.
    assert.equal(activityContextHref({ type: "campaign-donation", referenceId: id, contractId: configured.campaign, title: null }), "/campaigns?mode=testnet");
    assert.equal(activityContextHref({ type: "campaign-donation", referenceId: id, contractId: configured.campaign, title: null }, true), "/campaigns");
  }
  for (const circleId of ["../settings", "Tino", "a".repeat(81), "tino--relief"])
    assert.equal(activityContextHref({ type: "campaign-donation", referenceId: "7", contractId: configured.campaign, title: null, circleId }, true), "/campaigns?id=7");
  assert.equal(activityContextHref({ type: "campaign-donation", referenceId: "r7", contractId: configured.recurringCampaign, title: null }), "/campaigns?id=r7");
});

test("a D4 cause whose link could not be read is named by its number, never by its internal on-chain label", async () => {
  const { item, record } = receipt(configured.campaign, "donate", [sc(7n, "u64"), addr(), sc(100000000n, "i128")]);
  const read = async (options: Parameters<typeof harness>[0]) => { const h = harness(options); return (await h.readActivityContextTitles(h.attachActivityContexts([item], [record], wallet)))[0]; };
  const row = await read({ linked: true, linksUnread: true });
  assert.equal(row.context?.title ?? null, null); assert.equal(purposeName(row, "en"), "Cause #7");
  assert.equal((await read({ linksUnread: true })).context?.title, "Dialysis - 12 sessions", "a cause's own title stays");
});

test("friendly fictional cause title and story link require the full reviewed mapping, not title inference", async () => {
  for (const wrongConfig of [false, true]) {
    const h = harness({ linked: true, wrongConfig });
    const { item, record } = receipt(configured.campaign, "donate", [sc(7n, "u64"), addr(), sc(100000000n, "i128")]);
    const result = (await h.readActivityContextTitles(h.attachActivityContexts([item], [record], wallet)))[0];
    if (wrongConfig) {
      // Unlinked, it is "Cause #7": its on-chain title is an internal label, which no row shows.
      assert.equal(result.context?.circleId, undefined); assert.equal(result.context?.title ?? null, null);
      assert.equal(activityContextHref(result.context), "/campaigns?id=7");
    } else {
      // The reviewed mapping names the title and cover; the link opens the D4 campaign, because the
      // Circles examples are closed outside local preview (/circles/* redirects to /causes).
      assert.equal(result.context?.title, seed[0].title); assert.equal(result.context?.circleId, "ate-mei-dialysis");
      assert.equal(activityContextHref(result.context), "/campaigns?id=7");
      assert.equal(activityContextHref(result.context, true), "/circles/ate-mei-dialysis");
    }
  }
});

test("Cause v1 and v2 donations are Donated, keep their own route and read the locked fee split from the campaign", async () => {
  for (const [deployment, version] of [[causeV2, 2], [causeV1, 1]] as const) {
    const h = harness({ cause: true });
    const donation = receipt(deployment, "donate", [sc(4n, "u64"), addr(), sc(100000000n, "i128")]);
    const [donated] = h.attachActivityContexts([donation.item], [donation.record], wallet);
    assert.equal(donated.context?.type, "campaign-donation"); assert.equal(donated.context?.causeVersion, version);
    assert.equal(activityContextHref(donated.context), `/cause/v${version}-4`);
    assert.equal(filterWalletActivity([donated], "donated").length, 1);
    assert.equal(filterWalletActivity([donated], "sent").length, 0);
    assert.equal(causeDonationSplit(donated), null, "No split before the campaign's own fee terms are read");
    const [titled] = await h.readActivityContextTitles([donated]);
    assert.equal(titled.context?.title, "Clean water for Barangay 7");
    assert.equal(titled.context?.organizerFeeBps, 250); assert.equal(titled.context?.category, "Clean water");
    // 10 XLM at a 2.5% organizer fee: 0.1 Vault, 0.1 Salapi, 0.25 organizer and 9.55 for the cause, in stroops.
    assert.deepEqual(causeDonationSplit(titled), { gross: 100000000n, cause: 95500000n, organizer: 2500000n, vault: 1000000n, platform: 1000000n, organizerFeeBps: 250 });
    assert.deepEqual(h.calls, [{ method: "campaign", id: 4n }]);

    const refund = receipt(deployment, "refund", [sc(4n, "u64"), addr()], "received");
    assert.equal(h.activityContextFromRecord(refund.item, refund.record, wallet)?.type, "campaign-refund");
    const release = receipt(deployment, version === 2 ? "release_testnet" : "release", [sc(4n, "u64")], "received", other);
    assert.equal(h.activityContextFromRecord(release.item, release.record, wallet)?.type, "campaign-payout");
  }
});

test("a USDC gift to the v3 Cause deployment is Donated with its cause title and route, never Sent to a Stellar contract", async () => {
  // As Horizon reports a contract-mediated Circle USDC transfer (the 7 Dec 2026 $2 gift to /cause/v3-1 read "Sent").
  const usdcReceipt = (target: string, method: string, args: sdk.xdr.ScVal[], direction: "sent" | "received" = "sent", source = wallet) => {
    const { record } = receipt(target, method, args, direction, source);
    const usdc = { ...record, asset_balance_changes: [{ asset_type: "credit_alphanum4", asset_code: "USDC",
      asset_issuer: "GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5", type: "transfer",
      from: direction === "sent" ? wallet : target, to: direction === "sent" ? target : wallet, amount: "2.0000000" }] };
    return { record: usdc, item: normalizeWalletActivity([usdc], wallet)[0] };
  };
  const h = harness({ cause: true });
  const donation = usdcReceipt(causeV3, "donate", [sc(1n, "u64"), addr(), sc(20000000n, "i128")]);
  assert.equal(donation.item.asset.code, "USDC");
  const [donated] = h.attachActivityContexts([donation.item], [donation.record], wallet);
  assert.equal(donated.context?.type, "campaign-donation"); assert.equal(donated.context?.causeVersion, 3);
  assert.equal(activityContextHref(donated.context), "/cause/v3-1");
  assert.equal(filterWalletActivity([donated], "donated").length, 1); assert.equal(filterWalletActivity([donated], "sent").length, 0);
  const [titled] = await h.readActivityContextTitles([donated]);
  assert.equal(titled.context?.title, "Clean water for Barangay 7");
  // $2 at a 2.5% organizer fee, in USDC units: $0.02 Vault, $0.02 Salapi, $0.05 organizer and $1.91 for the cause.
  assert.deepEqual(causeDonationSplit(titled), { gross: 20000000n, cause: 19100000n, organizer: 500000n, vault: 200000n, platform: 200000n, organizerFeeBps: 250 });
  assert.deepEqual(h.calls, [{ method: "campaign", id: 1n }]);
  const refund = usdcReceipt(causeV3, "refund", [sc(1n, "u64"), addr()], "received");
  assert.equal(h.attachActivityContexts([refund.item], [refund.record], wallet)[0].context?.type, "campaign-refund");
  const release = usdcReceipt(causeV3, "release_testnet", [sc(1n, "u64")], "received", other);
  assert.equal(h.attachActivityContexts([release.item], [release.record], wallet)[0].context?.type, "campaign-payout");
  // Each deployment moves one asset: XLM never reads as a v3 gift, and USDC never as a Cause v2 (XLM) gift.
  const xlmOnV3 = receipt(causeV3, "donate", [sc(1n, "u64"), addr(), sc(100000000n, "i128")]);
  assert.equal(h.attachActivityContexts([xlmOnV3.item], [xlmOnV3.record], wallet)[0].context, undefined);
  const usdcOnV2 = usdcReceipt(causeV2, "donate", [sc(1n, "u64"), addr(), sc(20000000n, "i128")]);
  assert.equal(h.attachActivityContexts([usdcOnV2.item], [usdcOnV2.record], wallet)[0].context, undefined);
});

test("a mismatched Cause campaign read keeps the honest numbered title and no fee split", async () => {
  const h = harness({ cause: true, wrongId: true });
  const donation = receipt(causeV2, "donate", [sc(4n, "u64"), addr(), sc(100000000n, "i128")]);
  const [titled] = await h.readActivityContextTitles(h.attachActivityContexts([donation.item], [donation.record], wallet));
  assert.equal(titled.context?.title, null); assert.equal(titled.context?.organizerFeeBps, undefined); assert.equal(causeDonationSplit(titled), null);
});

test("campaign and room records are kept per instance: a repeat read asks the chain nothing, and a failed read is asked again", async () => {
  const options: { fail?: boolean } = { fail: true };
  const h = harness(options);
  const fixture = receipt(configured.campaign, "donate", [sc(7n, "u64"), addr(), sc(100000000n, "i128")]);
  const room = receipt(configured.arisan, "finalize_draw", [sc(9, "u32"), addr()], "received");
  const items = [...h.attachActivityContexts([fixture.item], [fixture.record], wallet), ...h.attachActivityContexts([room.item], [room.record], wallet)];
  const failed = await h.readActivityContextTitles(items);
  assert.equal(h.calls.length, 2); assert.ok(failed.every(item => item.context?.title === null));
  options.fail = false;
  const first = await h.readActivityContextTitles(items);
  assert.equal(h.calls.length, 4, "A failed read is never kept");
  const again = await h.readActivityContextTitles(items);
  assert.equal(h.calls.length, 4, "A kept record is not read again");
  assert.deepEqual(again.map(item => item.context?.title), first.map(item => item.context?.title));
  assert.deepEqual(again.map(item => item.context?.title), ["Dialysis - 12 sessions", "ARIQ IMAM NONI"]);
});

test("a page's labels are read once for every server and never hold an amount; a page with an unread one is asked again", async () => {
  const kept = new Map<string, unknown>(), gift = receipt(causeV2, "donate", [sc(4n, "u64"), addr(), sc(100000000n, "i128")]);
  const covers = { rows: [{ campaignId: "4", title: "Clean water for Barangay 7", coverSrc: "https://fixture.invalid/cover.webp" }] };
  const page = (h: ReturnType<typeof harness>) => h.attachActivityContexts([gift.item], [gift.record], wallet);
  for (const broken of [harness({ kept, cause: true, fail: true, covers }), harness({ kept, cause: true, covers: { ...covers, fail: true } })]) {
    await broken.readActivityContextTitles(page(broken));
    assert.equal(kept.size, 0, "a missing title or cover is not what every server says next");
  }
  const first = harness({ kept, cause: true, covers }), second = harness({ kept, cause: true, covers });
  const [read] = await first.readActivityContextTitles(page(first)), [shared] = await second.readActivityContextTitles(page(second));
  assert.equal(shared.context?.title, "Clean water for Barangay 7");
  assert.deepEqual(shared, read);
  assert.deepEqual([first.calls.length, second.calls.length, second.coverReads.length], [1, 0, 0], "the second server asks Stellar nothing");
  assert.doesNotMatch(JSON.stringify([...kept]), new RegExp(`50000000|100000000|${wallet}`), "no amount and no viewer");
});

test("covers are asked for the newest rows first: the published rows of one deployment are read twenty at a time", async () => {
  const h = harness({ cause: true, covers: {} });
  const gifts = [30, 4, 12].map(id => { const gift = receipt(causeV2, "donate", [sc(BigInt(id), "u64"), addr(), sc(100000000n, "i128")]); return h.attachActivityContexts([gift.item], [gift.record], wallet)[0]; });
  await h.readActivityContextTitles(gifts);
  assert.deepEqual(h.coverReads.map(read => read.ids), [["30", "4", "12"]]);
});

test("titles resolved from the page apply to its later labelled rows, leaving rows without a campaign or room as they are", async () => {
  const h = harness();
  const fixture = receipt(configured.campaign, "donate", [sc(7n, "u64"), addr(), sc(100000000n, "i128")]);
  const [donation] = h.attachActivityContexts([fixture.item], [fixture.record], wallet);
  const apply = await h.resolveActivityContextTitles([donation]);
  const withdrawal: WalletActivityItem = { ...donation, id: "2:payment", context: { type: "wallet-withdrawal", referenceId: null, title: null } };
  const [titled, labelled] = apply([donation, withdrawal]);
  assert.equal(titled.context?.title, "Dialysis - 12 sessions");
  assert.deepEqual(labelled.context, withdrawal.context);
});

// Source ActivityCard: a gift to a cause sits on the cause's cover. Only the cover of that exact campaign's published row,
// verified against the campaign read on-chain, is attached; never one picked by title.
const cover = "https://example.supabase.co/storage/v1/object/public/cause-media/drafts/a/cover.webp";
test("a Cause donation gets its cause's verified cover from one batched read per deployment", async () => {
  for (const deployment of [causeV1, causeV2]) {
    const h = harness({ cause: true, covers: { rows: [{ campaignId: "4", title: "Clean water for Barangay 7", coverSrc: cover }] } });
    // One fixture per gift: its transaction carries a time bound, so two builds can differ in hash across a second.
    const gifts = ["4", "5"].map(id => {
      const fixture = receipt(deployment, "donate", [sc(BigInt(id), "u64"), addr(), sc(100000000n, "i128")]);
      return h.attachActivityContexts([fixture.item], [fixture.record], wallet)[0];
    });
    const titled = await h.readActivityContextTitles(gifts);
    assert.equal(titled[0].context?.coverSrc, cover);
    assert.equal(titled[1].context?.coverSrc, undefined, "No published row: the row stays plain");
    assert.deepEqual(h.coverReads, [{ contractId: deployment, ids: ["4", "5"] }]);
    await h.readActivityContextTitles(gifts);
    assert.equal(h.coverReads.length, 1, "A kept read is not asked again");
  }
});

test("a matching title alone never gives a cover: the row must be this campaign's and pass the catalog's check", async () => {
  const sameTitle = { campaignId: "9", title: "Clean water for Barangay 7", coverSrc: cover };
  const h = harness({ cause: true, covers: { rows: [sameTitle] } });
  const gift = receipt(causeV2, "donate", [sc(4n, "u64"), addr(), sc(100000000n, "i128")]);
  const [titled] = await h.readActivityContextTitles(h.attachActivityContexts([gift.item], [gift.record], wallet));
  assert.equal(titled.context?.title, "Clean water for Barangay 7"); assert.equal(titled.context?.coverSrc, undefined);

  const rejected = harness({ cause: true, covers: { rows: [{ ...sameTitle, campaignId: "4" }], verify: () => false } });
  const [unverified] = await rejected.readActivityContextTitles(rejected.attachActivityContexts([gift.item], [gift.record], wallet));
  assert.equal(unverified.context?.coverSrc, undefined);

  const wrongCampaign = harness({ cause: true, wrongId: true, covers: { rows: [{ ...sameTitle, campaignId: "4" }] } });
  const [mismatched] = await wrongCampaign.readActivityContextTitles(wrongCampaign.attachActivityContexts([gift.item], [gift.record], wallet));
  assert.equal(mismatched.context?.coverSrc, undefined);
});

test("a failed cover read leaves the row plain, keeps its title and is asked again", async () => {
  const covers: CoverOptions = { fail: true, rows: [{ campaignId: "4", title: "Clean water for Barangay 7", coverSrc: cover }] };
  const h = harness({ cause: true, covers });
  const gift = receipt(causeV2, "donate", [sc(4n, "u64"), addr(), sc(100000000n, "i128")]);
  const items = h.attachActivityContexts([gift.item], [gift.record], wallet);
  const [failed] = await h.readActivityContextTitles(items);
  assert.equal(failed.context?.coverSrc, undefined); assert.equal(failed.context?.title, "Clean water for Barangay 7");
  covers.fail = false;
  const [retried] = await h.readActivityContextTitles(items);
  assert.equal(retried.context?.coverSrc, cover); assert.equal(h.coverReads.length, 2);
});

test("a Cause's gift, refund and payout read its cover; D4 gifts, vault and other rows never do", async () => {
  const h = harness({ cause: true, covers: { rows: [{ campaignId: "4", title: "Clean water for Barangay 7", coverSrc: cover }, { campaignId: "7", title: "x", coverSrc: cover }] } });
  const attach = (rows: ReturnType<typeof receipt>[]) => rows.flatMap(({ item, record }) => h.attachActivityContexts([item], [record], wallet));
  const plain = await h.readActivityContextTitles(attach([
    receipt(configured.campaign, "donate", [sc(7n, "u64"), addr(), sc(100000000n, "i128")]),
    receipt(configured.arisan, "finalize_draw", [sc(9, "u32"), addr()], "received"),
  ]));
  assert.ok(plain.every(row => row.context?.coverSrc === undefined));
  assert.deepEqual(h.coverReads, []);
  const moved = await h.readActivityContextTitles(attach([
    receipt(causeV2, "refund", [sc(4n, "u64"), addr()], "received"),
    receipt(causeV2, "release_testnet", [sc(4n, "u64")], "received", other),
  ]));
  assert.deepEqual(moved.map(row => row.context?.type), ["campaign-refund", "campaign-payout"]);
  assert.ok(moved.every(row => row.context?.coverSrc === cover));
  assert.deepEqual(h.coverReads, [{ contractId: causeV2, ids: ["4"] }]);
});

test("a Cause v5 gift is one row with its tip inside it, and says nothing about fees that are only taken later", async () => {
  const vault = contract(30), salapi = other;
  const moved = (method: string, args: sdk.xdr.ScVal[], direction: "sent" | "received", transfers: Array<[string, string]>, source = wallet) => {
    const { record } = receipt(causeV5, method, args, direction, source);
    const usdc = { ...record, asset_balance_changes: transfers.map(([party, amount]) => ({ asset_type: "credit_alphanum4", asset_code: "USDC", asset_issuer: "GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5",
      type: "transfer", from: direction === "sent" ? wallet : party, to: direction === "sent" ? party : wallet, amount })) };
    return { record: usdc, items: normalizeWalletActivity([usdc], wallet) };
  };
  const donate = (gift: bigint, tip: bigint) => [sc(7n, "u64"), addr(), sc(gift, "i128"), sc(tip, "i128")];
  // $25 and a $2.50 tip: the contract holds $27.45, and $0.025 goes to the Vault and to Salapi.
  const tipped = moved("donate", donate(250000000n, 25000000n), "sent", [[causeV5, "27.4500000"], [vault, "0.0250000"], [salapi, "0.0250000"]]);
  const h = harness({ v5: "preview", cause: true, covers: { rows: [{ campaignId: "7", title: "x", coverSrc: "https://salapi.app/cover.jpg" }] } });
  const rows = h.attachActivityContexts(tipped.items, [tipped.record], wallet);
  assert.equal(rows.length, 1);
  assert.deepEqual([rows[0].amountStroops, rows[0].context?.type, rows[0].context?.causeVersion, rows[0].context?.tipUnits, activityContextHref(rows[0].context)],
    ["275000000", "campaign-donation", 5, "25000000", "/cause/v5-7"]);
  const [titled] = await h.readActivityContextTitles(rows);
  assert.deepEqual([titled.context?.title, titled.context?.organizerFeeBps, titled.context?.coverSrc, causeDonationSplit(titled)], ["Clean water for Barangay 7", undefined, "https://salapi.app/cover.jpg", null]);

  const plain = moved("donate", donate(250000000n, 0n), "sent", [[causeV5, "25.0000000"]]);
  const [gift] = h.attachActivityContexts(plain.items, [plain.record], wallet);
  assert.deepEqual([gift.amountStroops, gift.context?.type, gift.context?.tipUnits], ["250000000", "campaign-donation", undefined]);
  // Transfers that are not the tip's own exact fees are never folded away, and a gift of another amount is no gift.
  const extra = moved("donate", donate(250000000n, 25000000n), "sent", [[causeV5, "27.4500000"], [vault, "0.0250000"], [salapi, "0.0350000"]]);
  assert.deepEqual(h.attachActivityContexts(extra.items, [extra.record], wallet).map(item => item.amountStroops).toSorted(), ["250000", "274500000", "350000"].toSorted());
  const wrong = moved("donate", donate(250000000n, 25000000n), "sent", [[causeV5, "27.5000000"]]);
  assert.equal(h.attachActivityContexts(wrong.items, [wrong.record], wallet)[0].context, undefined);

  const claim = moved("claim_income", [sc(7n, "u64")], "received", [[causeV5, "3.0000000"]]);
  assert.equal(h.attachActivityContexts(claim.items, [claim.record], wallet)[0].context?.type, "campaign-payout");
  const refund = moved("refund", [sc(7n, "u64"), addr()], "received", [[causeV5, "25.0000000"]]);
  const [returned] = await h.readActivityContextTitles(h.attachActivityContexts(refund.items, [refund.record], wallet));
  assert.deepEqual([returned.context?.type, returned.context?.title], ["campaign-refund", "Clean water for Barangay 7"]);
  // Off, a v5 movement is what it was: a plain transfer, every row as Horizon has it.
  const off = harness().attachActivityContexts(tipped.items, [tipped.record], wallet);
  assert.deepEqual([off.length, off[0].context], [3, undefined]);
});
