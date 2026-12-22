import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import * as sdk from "@stellar/stellar-sdk";
import { parseCauseV5Campaign } from "../lib/cause-campaign-v5.ts";
import * as campaignV5 from "../lib/cause-campaign-v5.ts";
import * as viewModel from "../lib/cause-v5-view-model.ts";
import * as withdrawal from "../lib/cause-v5-withdrawal.ts";
import * as routeIds from "../lib/cause-deployment.ts";
import * as memoize from "../lib/server/memoize-success.ts";
import { IDS, loadRegistry, source, strict, transpiled } from "./usdc-registry-fixture.mts";

// Cause v5 (withdraw anytime): the strict contract reader, its switch, its public route and its id migration. With
// SALAPI_CAUSE_V5 unset none of it exists for a visitor, and nothing is read on Stellar or in the database for it.

const account = (byte: number) => sdk.StrKey.encodeEd25519PublicKey(Buffer.alloc(32, byte));
const CREATOR = account(1), CAUSE_WALLET = account(2), SALAPI = account(3);
const PAGE = { story: "Sixty children share twelve books.", organizer: "books_for_malaya", helps: "Malaya Elementary", location: "Quezon City", photos: ["https://salapi.app/p.jpg"], video: null,
  budget: [{ item: "Storybooks", qty: 100, unitCents: 500 }], partner: null, helpsProofs: [] };
const UNREAD = { page: null, withdrawals: null, proofs: null, gifts: null };

/** `campaign(id)` as scValToNative returns it for the deployed contract's struct. */
function onChain(overrides: Record<string, unknown> = {}, config: Record<string, unknown> = {}) {
  return {
    id: 7n, config: { creator: CREATOR, cause_wallet: CAUSE_WALLET, token: IDS.usdcSac, organizer_fee_bps: 300, goal: 5_000_000_000n, deadline: 1_800_000_000n, ...config },
    title: "Books for Barangay Malaya", category: "Education", summary: "New school books for sixty children in Barangay Malaya.",
    metadata_uri: "https://salapi.app/api/public/cause-campaign-v5/metadata/x", metadata_hash: new Uint8Array(32).fill(9), photo_count: 3,
    created_at: 1_797_900_000n, kyc_waived: true, state: ["Open"], donated: 1_000_000_000n, donor_count: 4, tips: 20_000_000n,
    withdrawn: 250_000_000n, withdrawal_count: 1, shares: 1n, share_epoch: 0, share_shift: 0, forfeited: 5n, income_held: 26_600_000n,
    fee_held: 7_000_000n, fee_base: 250_000_000n, fee_refunded: 0n, proof_mark: { pool: 0n, shares: 0n, epoch: 0, shift: 0 },
    income_claimable: 0n, income_claimed: 0n, proof_count: 0, last_proof_at: null, ratings_count: 0, ratings_sum: 0, refunded: 100n, swept: 0n,
    swept_at: null, frozen_at: null, frozen_ledger: null, frozen_income: 0n, frozen_income_refunded: 0n, paused: false, unlisted: false, ...overrides,
  };
}

test("the reader keeps every amount as bigint and works out what is left in the cause", () => {
  const campaign = parseCauseV5Campaign(onChain());
  assert.equal(campaign.pool, 1_000_000_000n - 250_000_000n - 100n - 5n);
  assert.equal(campaign.causeWallet, CAUSE_WALLET);
  assert.equal(campaign.metadataHash, "09".repeat(32));
  assert.equal(campaign.state, "Open");
  assert.equal(campaign.lastProofAt, null);
  assert.equal(parseCauseV5Campaign(onChain({ last_proof_at: 1_798_000_000n, frozen_at: 1_798_000_100n, state: ["Frozen"] })).frozenAt, 1_798_000_100n);
  // A passkey organizer is a contract address; the cause wallet is always a classic account.
  assert.equal(parseCauseV5Campaign(onChain({}, { creator: IDS.v3 })).creator, IDS.v3);
  assert.throws(() => parseCauseV5Campaign(onChain({}, { cause_wallet: IDS.v3 })), /cause wallet/);
  assert.equal(parseCauseV5Campaign(onChain({ swept_at: 1_900_000_000n, swept: 749_999_895n, state: ["Closed"] })).pool, 0n, "a sweep left nothing in the cause");
  // After a freeze the contract's fee cap may stay above the income still held: read as it is, not refused.
  assert.equal(parseCauseV5Campaign(onChain({ income_held: 1n, fee_held: 7n })).feeHeld, 7n);
});

test("every field is read from its own place, and the donor view keeps each figure apart", () => {
  const campaign = parseCauseV5Campaign(onChain({ donated: 9_000n, withdrawn: 2_000n, refunded: 300n, forfeited: 40n, tips: 51n, income_held: 62n,
    fee_held: 13n, fee_base: 84n, income_claimable: 95n, income_claimed: 106n, donor_count: 4, withdrawal_count: 2, proof_count: 3, photo_count: 5,
    created_at: 1_700_000_001n, last_proof_at: 1_700_000_002n, frozen_at: 1_700_000_003n, state: ["Frozen"], unlisted: true }, { goal: 117n, deadline: 1_700_000_004n }));
  assert.deepEqual(campaign, {
    id: 7n, creator: CREATOR, causeWallet: CAUSE_WALLET, token: IDS.usdcSac, organizerFeeBps: 300, goal: 117n, deadline: 1_700_000_004n,
    title: "Books for Barangay Malaya", category: "Education", summary: "New school books for sixty children in Barangay Malaya.",
    metadataUri: "https://salapi.app/api/public/cause-campaign-v5/metadata/x", metadataHash: "09".repeat(32), photoCount: 5,
    createdAt: 1_700_000_001n, kycWaived: true, state: "Frozen", donated: 9_000n, donorCount: 4, tips: 51n, withdrawn: 2_000n, withdrawalCount: 2,
    refunded: 300n, forfeited: 40n, pool: 6_660n, incomeHeld: 62n, feeHeld: 13n, feeBase: 84n, incomeClaimable: 95n, incomeClaimed: 106n,
    proofCount: 3, lastProofAt: 1_700_000_002n, frozenAt: 1_700_000_003n, unlisted: true,
  });
  assert.deepEqual(viewModel.causeV5PublicView(campaign, { ...UNREAD, page: PAGE }), {
    routeId: "v5-7", title: campaign.title, category: "Education", summary: campaign.summary, photoUrl: "https://salapi.app/p.jpg", page: PAGE, network: "testnet",
    state: "Frozen", unlisted: true, kycWaived: true, creator: CREATOR, createdAt: 1_700_000_001_000, deadlineAt: 1_700_000_004_000,
    goalUnits: "117", donatedUnits: "9000", donorCount: 4, withdrawnUnits: "2000", poolUnits: "6660", organizerFeeBps: 300, proofCount: 3,
    lastProofAt: 1_700_000_002_000, withdrawals: null, proofs: null, gifts: null,
  });
});

test("text is limited by bytes as in the contract, and text that is not UTF-8 never hides a cause", () => {
  const titled = (title: unknown) => parseCauseV5Campaign(onChain({ title })).title;
  assert.equal(titled("é".repeat(45)), "é".repeat(45), "90 bytes");
  assert.throws(() => titled("é".repeat(46)), /title/, "92 bytes in 46 characters");
  const summary = "s".repeat(280);
  assert.equal(parseCauseV5Campaign(onChain({ summary })).summary, summary);
  assert.throws(() => parseCauseV5Campaign(onChain({ summary: `${summary}s` })), /summary/);
  for (const [bps, ok] of [[0, true], [500, true], [550, false]] as const) {
    const read = () => parseCauseV5Campaign(onChain({}, { organizer_fee_bps: bps }));
    if (ok) assert.equal(read().organizerFeeBps, bps); else assert.throws(read, /organizer fee/);
  }
  // As the SDK really returns it: a contract string that is not UTF-8 comes back as bytes.
  const raw = sdk.scValToNative(sdk.xdr.ScVal.scvString(Buffer.from([0x41, 0x42, 0x43, 0xff])));
  assert.ok(raw instanceof Uint8Array);
  assert.equal(titled(raw), "ABC\ufffd");
  assert.throws(() => titled(new Uint8Array(91).fill(0x41)), /title/);
  assert.throws(() => titled(new Uint8Array(2).fill(0x41)), /title/);
});

test("a record that breaks the contract's own rules is refused, never repaired", () => {
  const bad: Array<[Record<string, unknown>, Record<string, unknown>?]> = [
    [{ donated: 1_000_000_000 }], [{ donated: "1000000000" }], [{ donated: -1n }], [{ withdrawn: 1_000_000_000n }], [{ id: 0n }],
    [{ state: ["Funding"] }], [{ state: ["Open", "Closed"] }], [{ state: 0 }], [{ metadata_hash: new Uint8Array(32) }], [{ metadata_hash: "09" }],
    [{ title: "ab" }], [{ summary: "too short" }], [{ donor_count: 1.5 }], [{ donor_count: -1 }], [{ kyc_waived: 1 }], [{ fee_base: undefined }],
    [{}, { organizer_fee_bps: 550 }], [{}, { organizer_fee_bps: 25 }], [{}, { token: "USDC" }], [{}, { creator: "x" }], [{}, { goal: 5 }],
  ];
  for (const [campaign, config] of bad) assert.throws(() => parseCauseV5Campaign(onChain(campaign, config)), /^Error: Invalid Cause v5 /, JSON.stringify([Object.keys(campaign), config]));
  for (const value of [null, undefined, [], "x", new Uint8Array(3)]) assert.throws(() => parseCauseV5Campaign(value), /Invalid Cause v5/);
});

test("the parser reads every field the contract still writes", () => {
  const rust = readFileSync(new URL("../../contracts/cause-campaign-v5/src/lib.rs", import.meta.url), "utf8");
  const fields = (name: string) => [...rust.slice(rust.indexOf(`pub struct ${name} {`)).split("\n}")[0].matchAll(/^\s+pub (\w+):/gm)].map(match => match[1]).sort();
  assert.deepEqual(Object.keys(onChain()).sort(), fields("Campaign"));
  assert.deepEqual(Object.keys(onChain().config).sort(), fields("Config"));
  const states = rust.slice(rust.indexOf("pub enum State {")).split("\n}")[0].match(/^\s{4}(\w+)(?: = \d+)?,/gm)?.map(line => line.trim().replace(/[ ,].*$/, ""));
  assert.deepEqual(states?.map(state => parseCauseV5Campaign(onChain({ state: [state] })).state), states);
  assert.equal(states?.length, 6);
});

test("the donor view is digit strings and milliseconds; an unread withdrawal list is null, an empty one is empty", () => {
  const view = viewModel.causeV5PublicView(parseCauseV5Campaign(onChain()), UNREAD);
  assert.equal(view.routeId, "v5-7");
  assert.equal(view.donatedUnits, "1000000000");
  assert.equal(view.withdrawnUnits, "250000000");
  assert.equal(view.poolUnits, "749999895");
  assert.equal(view.deadlineAt, 1_800_000_000_000);
  assert.equal(view.withdrawals, null, "one withdrawal happened and its row was not read");
  assert.equal(view.network, "testnet");
  assert.ok(!JSON.stringify(view).includes(CAUSE_WALLET), "the cause wallet is not part of the donor view");
  const fresh = parseCauseV5Campaign(onChain({ withdrawn: 0n, withdrawal_count: 0 }));
  assert.deepEqual(viewModel.causeV5PublicView(fresh, UNREAD).withdrawals, []);
  assert.equal(view.gifts, null, "four people gave and their gifts were not read");
  assert.deepEqual(viewModel.causeV5PublicView(parseCauseV5Campaign(onChain({ donor_count: 0 })), UNREAD).gifts, []);
});

/** lib/server/causeCampaignV5.ts and its public route over the real registry, with Stellar stubbed. */
function server(setting: string | undefined, contract: Partial<Record<string, unknown>> = {}, localPreview = false) {
  const registry = loadRegistry({ pin: { v5: IDS.v5, usdcVault: IDS.usdcVault }, env: { SALAPI_CAUSE_V5: setting } });
  const reads: string[] = [];
  const answers: Record<string, unknown> = { version: 5, config: [IDS.usdcSac, IDS.usdcVault, SALAPI, new Uint8Array(32).fill(4)], campaign: onChain(), ...contract };
  const load = <T,>(path: string, modules: Record<string, unknown>): T => {
    const exports = {} as T;
    runInNewContext(transpiled(path), { exports, Buffer, Error, Uint8Array, URL, Response, process: { env: registry.env }, require(name: string) {
      if (name === "server-only") return {};
      if (Object.hasOwn(modules, name)) return modules[name];
      throw new Error(`Unexpected import ${name} in ${path}`);
    } });
    return exports;
  };
  const rollout = registry.causeV5Rollout;
  const reader = load<typeof import("../lib/server/causeCampaignV5.ts")>("../lib/server/causeCampaignV5.ts", {
    "@stellar/stellar-sdk": sdk, "@/lib/cause-campaign-v5": campaignV5, "@/lib/cause-v5-view-model": viewModel,
    "@/lib/local-preview": { isLocalPreview: localPreview }, "@/lib/server/causeDeployments": registry.causes, "@/lib/server/causeV5Rollout": rollout,
    "@/lib/server/memoize-success": memoize,
    "@/lib/server/stellar": strict("stellar", { ...registry.stellar, sc: { u64: (value: bigint) => value },
      async readContract(contractId: string, method: string) {
        assert.equal(contractId, IDS.v5);
        reads.push(method);
        if (answers[method] instanceof Error) throw answers[method];
        return answers[method];
      } }),
  });
  const views = load<typeof import("../lib/server/causeV5Views.ts")>("../lib/server/causeV5Views.ts", {
    "@/lib/cause-deployment": routeIds, "@/lib/cause-v5-view-model": viewModel, "@/lib/cause-v5-withdrawal": withdrawal, "@/lib/server/causeCampaignV5": reader,
    "@/lib/server/causeV5Rollout": rollout, "@/lib/server/causeV5Destination": strict("destination", {}), "@/lib/server/confirmationIntent": strict("intent", {}),
    "@/lib/server/causeV5Withdrawals": strict("withdrawals", { publicCauseV5Withdrawals: async () => { reads.push("withdrawals"); return null; } }),
    "@/lib/server/causeV5Proofs": strict("proofs", { publicCauseV5Proofs: async () => { reads.push("proofs"); return []; } }),
    "@/lib/server/causeV5Gifts": strict("gifts", { publicCauseV5Gifts: async () => { reads.push("gifts"); return []; } }),
    "@/lib/server/causeV5Pages": strict("pages", { causeV5Pages: async () => { reads.push("pages"); return new Map([[7n, PAGE]]); } }),
    "@/lib/supabase/admin": strict("admin", {}),
  });
  const route = load<typeof import("../app/api/public/cause-campaign-v5/[id]/route.ts")>("../app/api/public/cause-campaign-v5/[id]/route.ts", {
    "@/lib/cause-deployment": routeIds, "@/lib/server/causeV5Views": views, "@/lib/server/causeV5Rollout": rollout,
  });
  const get = async (id: string, search = "") => {
    const response = await route.GET(new Request(`https://salapi.app/api/public/cause-campaign-v5/${id}${search}`), { params: Promise.resolve({ id }) });
    return { status: response.status, cache: response.headers.get("cache-control"), body: await response.json() as Record<string, unknown> };
  };
  return { reads, rollout, reader, views, get };
}

test("the switch: only `preview` and `default` turn Cause v5 on; unset and unknown values are off", () => {
  for (const [setting, phase] of [[undefined, "off"], ["", "off"], ["off", "off"], ["on", "off"], ["Default", "off"], [" preview ", "preview"], ["preview", "preview"], ["default", "default"]] as const)
    assert.equal(server(setting).rollout.causeV5Phase(), phase, String(setting));
});

test("new causes go to v5 only for whoever the switch names; everyone else keeps creating where they do now", () => {
  const where = (setting: string | undefined, owners: string, user: string | null, rollout = "default") => {
    const registry = loadRegistry({ pin: { v3: IDS.v3, v4: IDS.v4, v5: IDS.v5, usdcVault: IDS.usdcVault },
      env: { SALAPI_CAUSE_V5: setting, SALAPI_USDC_ROLLOUT: rollout, SALAPI_USDC_ROLLOUT_OWNERS: owners } });
    const { causes } = registry;
    assert.equal(causes.causeDeploymentListed(causes.causeDeployment("v5")!), false, "the lists of earlier causes never show it");
    assert.equal(causes.causeV2DeploymentByContract(IDS.v5), null, "and no Cause v2 action takes it");
    return causes.currentCauseDeployment(user).key;
  };
  for (const off of [undefined, "off", "on"]) for (const user of ["owner", null]) assert.equal(where(off, "owner", user), "v4");
  assert.equal(where(undefined, "owner", "owner", "off"), "v2");
  assert.deepEqual([where("preview", "owner", "owner"), where("preview", "owner", "other"), where("preview", "", "owner"), where("preview", "owner", null)], ["v5", "v4", "v4", "v4"]);
  assert.deepEqual([where("default", "", "other"), where("default", "", null)], ["v5", "v4"]);
});

test("Learn and Terms tell only a viewer who sees Cause v5 about it, and ask who that is only in preview", async () => {
  const shown = async (setting: string | undefined, user: string | null | Error) => {
    let asked = 0;
    const { causeV5Rollout } = loadRegistry({ pin: { v5: IDS.v5, usdcVault: IDS.usdcVault },
      env: { SALAPI_CAUSE_V5: setting, SALAPI_USDC_ROLLOUT: "default", SALAPI_USDC_ROLLOUT_OWNERS: "owner" } });
    const answer = await causeV5Rollout.causeV5ShownTo(async () => { asked += 1; if (user instanceof Error) throw user; return user; });
    return [answer, asked];
  };
  assert.deepEqual([await shown(undefined, "owner"), await shown("off", "owner"), await shown("default", null)], [[false, 0], [false, 0], [true, 0]]);
  assert.deepEqual([await shown("preview", "owner"), await shown("preview", "other"), await shown("preview", null), await shown("preview", new Error("Auth is down"))],
    [[true, 1], [false, 1], [false, 1], [false, 1]]);
});

test("Create opens the v5 wizard only for whoever the switch names; everyone else gets today's wizard and its actions", async () => {
  const open = async (setting: string | undefined, user: string, kind?: string) => {
    const { causes } = loadRegistry({ pin: { v3: IDS.v3, v4: IDS.v4, v5: IDS.v5, usdcVault: IDS.usdcVault },
      env: { SALAPI_CAUSE_V5: setting, SALAPI_USDC_ROLLOUT: "default", SALAPI_USDC_ROLLOUT_OWNERS: "owner" } });
    const modules: Record<string, unknown> = {
      "next/navigation": strict("navigation", {}), "react/jsx-runtime": { jsx: (_type: unknown, props: unknown) => props },
      "@/components/screens/PrototypeCreateCauseScreen": { default: "wizard" }, "@/lib/local-preview": { isLocalPreview: false },
      "@/lib/server/causeDeployments": causes, "@/lib/server/causeKyc": strict("kyc", { kycReady: () => false }), "@/lib/server/causeV1Drafts": strict("drafts", {}),
      "@/lib/server/e2eHarness": { harnessCreateStart: () => null },
      "@/app/manage/_lib/organizer-server": { requireOrganizerSession: async () => ({ ok: true, ownerId: user, address: CREATOR }) },
    };
    const page = {} as { default(props: unknown): Promise<Record<string, unknown>> };
    runInNewContext(transpiled("../app/create/page.tsx"), { exports: page, URLSearchParams, Promise, setTimeout, clearTimeout, require(name: string) {
      if (Object.hasOwn(modules, name)) return modules[name];
      throw new Error(`Unexpected import ${name}`);
    } });
    const { deploymentKey, contractId, initialRecurring } = await page.default({ searchParams: Promise.resolve({ kind, version: "v5" }) });
    return { deploymentKey, contractId, initialRecurring };
  };
  const today = { deploymentKey: "v4", contractId: IDS.v4, initialRecurring: true };
  // Not even `?version=v5` in the address opens it.
  for (const [setting, user] of [[undefined, "owner"], ["off", "owner"], ["preview", "other"]] as const) assert.deepEqual(await open(setting, user, "recurring"), today);
  for (const [setting, user] of [["preview", "owner"], ["default", "other"]] as const)
    assert.deepEqual(await open(setting, user, "recurring"), { deploymentKey: "v5", contractId: IDS.v5, initialRecurring: false });
  const wizard = source("../components/screens/PrototypeCreateCauseScreen.tsx");
  assert.match(wizard, /const v5 = deploymentKey === "v5";/);
  assert.deepEqual(wizard.split("\n").filter(line => /causeV5(?:Prepare|Confirm|Reconcile|Cancel)Create/.test(line)).map(line => line.trim().split(" ")[0]), ["import", "...(v5"],
    "the v5 launch actions are reached only through that check");
});

test("while the switch is off nothing about Cause v5 is read, and its public route is not found", async () => {
  for (const setting of [undefined, "off", "anything"]) {
    const { reads, reader, views, get } = server(setting);
    assert.equal(await views.publicCauseV5(7n), null);
    await assert.rejects(reader.verifiedCauseV5(), /not available/);
    await assert.rejects(reader.readCauseV5(7n), /not available/);
    assert.equal((await get("7")).status, 404);
    assert.deepEqual(reads, []);
  }
  const local = server("default", {}, true);
  assert.equal(await local.views.publicCauseV5(7n), null, "a local preview reads no chain");
  assert.deepEqual(local.reads, []);
});

test("switched on, the route answers the donor view of a verified deployment, never cached", async () => {
  const { get, reads } = server("preview");
  const answer = await get("7");
  assert.equal(answer.status, 200);
  assert.equal(answer.cache, "no-store");
  assert.equal((answer.body.cause as { routeId: string }).routeId, "v5-7");
  assert.deepEqual(reads, ["version", "config", "campaign", "withdrawals", "proofs", "pages", "gifts"]);
  await get("7");
  assert.deepEqual(reads.slice(7), ["campaign", "withdrawals", "proofs", "pages", "gifts"], "the deployment facts are kept for a minute, the cause is not");
  for (const id of ["0", "x", "v5-7", "007", "18446744073709551616"]) assert.equal((await get(id)).status, 400, id);
  assert.equal((await get("7", "?a=1")).status, 400);
});

test("a deployment or cause that does not match the pinned facts is never shown", async () => {
  const config = [IDS.usdcSac, IDS.usdcVault, SALAPI, new Uint8Array(32).fill(4)];
  const swap = (index: number, value: unknown) => ({ config: config.map((entry, at) => at === index ? value : entry) });
  for (const [name, contract] of Object.entries({
    version: { version: 3 }, token: swap(0, IDS.xlmSac), vault: swap(1, IDS.legacyVault), receiver: swap(2, IDS.v3), key: swap(3, new Uint8Array(32)),
    short: { config: config.slice(0, 3) }, otherToken: { campaign: onChain({}, { token: IDS.xlmSac }) }, otherId: { campaign: onChain({ id: 8n }) },
    broken: { campaign: onChain({ donated: -1n }) }, down: { campaign: new Error("RPC down") },
  })) assert.equal((await server("default", contract).get("7")).status, 503, name);
});

test("the cause page and its organizer page each have one door to Cause v5, and the old donate links lead to the new page", () => {
  const cause = source("../app/cause/[id]/page.tsx");
  assert.match(cause, /if \(id\.startsWith\("v5-"\)\) \{\s*const \{ default: CauseV5Detail \}/);
  assert.doesNotMatch(cause, /lib\/server\/causeV5|causeCampaignV5|v\[2345\]/);
  for (const page of ["page.tsx", "[step]/page.tsx"]) assert.match(source(`../app/cause/[id]/donate/${page}`), /if \(causeV5RouteId\(id\)\) redirect\(`\/donate\/\$\{id\}`\);/);
  assert.match(source("../app/manage/[id]/[[...parts]]/page.tsx"), /if \(id\.startsWith\("v5-"\)\) \{\s*const \[\{ default: CauseV5Manage \}/);
});

test("the id migration only widens the v4 one to v5, and keeps the rest of it word for word", () => {
  const body = (name: string) => { const sql = source(`../supabase/migrations/${name}`); return sql.slice(sql.indexOf("\nbegin;")); };
  const v4 = body("20261220120000_cause_ids_v4.sql"), v5 = body("20261222100000_cause_ids_v5.sql");
  const code = (sql: string) => sql.replace(/^\s*--.*$/gm, "").replaceAll("v[2345]", "v[234]").replace(/before applying \d{14}/g, "before applying X");
  assert.equal(code(v5), code(v4));
  assert.equal(v5.match(/v\[2345\]/g)?.length, 7);
  assert.doesNotMatch(v5.replace(/^\s*--.*$/gm, ""), /v\[234\]/, "no check is left at v4");
});
