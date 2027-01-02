// The history of one cause's money, as its organizer reads it in Money and history and as anyone reads it on the
// organizer's profile: over the fake Stellar and database of scripts/cause-v5-world.mts for a Cause v5, and over saved
// rows for the stages of Cause v2 to v4.
import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { formatCauseDate } from "../lib/cause-date.ts";
import { causeStageHistory, type CauseHistoryItem } from "../lib/cause-history.ts";
import { CAUSE_HISTORY_COPY } from "../lib/i18n/cause-history.ts";
import { FIRST_WITHDRAWAL_NOTE } from "../lib/cause-v5-withdrawal.ts";
import { appRequire } from "./app-require.ts";
import { OWNER, STRANGER, TO, review, sha256, withdraw, world, type World } from "./cause-v5-world.mts";
import { IDS } from "./usdc-registry-fixture.mts";

type Answer = { ok: boolean; history?: CauseHistoryItem[] };
const publicRead = async (w: World, id = "v5-7", query = "") => {
  const { GET } = w.load<typeof import("../app/api/public/cause-history/[id]/route.ts")>("app/api/public/cause-history/[id]/route.ts");
  const response = await GET(new Request(`https://salapi.app/api/public/cause-history/${id}${query}`), { params: Promise.resolve({ id }) });
  return { status: response.status, edge: response.headers.get("Vercel-CDN-Cache-Control"), body: await response.json() as Answer };
};
const ownRead = (w: World) => w.load<typeof import("../lib/server/causeHistory.ts")>("lib/server/causeHistory.ts").readOwnCauseHistory("v5-7");
const kinds = (items: CauseHistoryItem[] | undefined) => items?.map(item => [item.kind, item.at, item.units]);
const T0 = 1_800_000_000_000;

/** One proof with a photo Salapi holds, posted on Stellar. */
function prove(w: World) {
  const metadata = JSON.stringify({ schema: "salapi:cause:v5:proof:1", photos: [{ sha256: "0".repeat(64), mimeType: "image/jpeg", sizeBytes: 1 }] });
  const hash = sha256(metadata).toString("hex");
  w.tables.cause_campaign_v2_proofs.push({ contract_id: IDS.v5, campaign_id: "7", stage_index: 0, proof_hash: hash, metadata_json: metadata });
  w.chain.proofs.push({ hash, at: w.chain.now });
  w.chain.proven = w.chain.withdrawn; w.chain.claimable = w.chain.income; w.chain.income = 0n;
}
const claimed = (w: World, units: bigint, hash: string) => {
  w.chain.claimed += units;
  w.tables.cause_campaign_v2_operations.push({ operation_id: hash, owner_id: OWNER, contract_id: IDS.v5, campaign_id: "7", action: "claim_fee", status: "confirmed",
    transaction_hash: hash.repeat(64), amount_stroops: units.toString(), confirmed_at: new Date(Number(w.chain.now) * 1000).toISOString() });
};

test("anyone reads every withdrawal that arrived and the photos, newest first, and never where the money went", async () => {
  const w = world();
  await withdraw(w); w.chain.now += 100n; prove(w); w.chain.now += 100n; claimed(w, 4_000_000n, "c");
  const { status, edge, body } = await publicRead(w);
  assert.deepEqual([status, edge], [200, "max-age=10, stale-while-revalidate=20"]);
  assert.deepEqual(kinds(body.history), [["proof", T0 + 100_000, undefined], ["out", T0, "150000000"]], "the organizer's fee and tips are not in it");
  const [proof, out] = body.history!;
  assert.deepEqual(proof.photos?.map(src => src.replace(/[a-f0-9]{64}/, "<hash>")), ["/api/public/cause-campaign-v5/7/proof/<hash>/0"]);
  assert.deepEqual([out.note, out.hash], [FIRST_WITHDRAWAL_NOTE, w.tables.cause_v5_withdrawals[0].withdraw_hash], "the receipt is the cause's own transaction");
  // The fees are the ones saved with the withdrawal, and with what arrived they are all that left the cause.
  const [saved] = w.tables.cause_v5_withdrawals;
  assert.deepEqual(out.fees, { salapi: (BigInt(String(saved.vault_units)) + BigInt(String(saved.salapi_units))).toString(), organizer: String(saved.organizer_units) });
  assert.equal(BigInt(out.units!) + BigInt(out.fees!.salapi) + BigInt(out.fees!.organizer), BigInt(String(saved.gross_units)));
  assert.notEqual(out.fees!.organizer, "0");
  const said = JSON.stringify(body);
  for (const secret of [TO.address, TO.memo, "binance", "destination", "memo", String(w.tables.cause_v5_withdrawals[0].forward_hash)]) assert.ok(!said.toLowerCase().includes(secret.toLowerCase()), secret);
});

test("money that left the cause and has not arrived is the organizer's to read, and is not in the public history", async () => {
  const w = world();
  w.chain.forward = "failed";
  await w.actions.causeV5ConfirmWithdraw((await review(w)).intentId);
  assert.deepEqual((await publicRead(w)).body, { ok: true, history: [] });
  const own = await ownRead(w);
  assert.deepEqual([kinds(own), own[0].underway], [[["out", T0, "150000000"]], true]);
  // Once Salapi stops the cause it is no longer on its way to anyone: its donors take it back.
  Object.assign(w.chain, { state: "Frozen", frozenAt: w.chain.now }); w.chain.now += 60n;
  const [stopped] = await ownRead(w);
  assert.deepEqual([stopped.underway, stopped.returned, (await publicRead(w)).body], [undefined, true, { ok: true, history: [] }]);
});

test("when Salapi stops a cause, the organizer fees no proof had opened are the donors' again, also of money that arrived", async () => {
  const w = world(), fees = async () => (await publicRead(w)).body.history!.filter(item => item.kind === "out").map(item => item.fees!.returned);
  await withdraw(w); prove(w);
  assert.ok((await w.actions.causeV5MarkSeen(String(w.rows()[0].id))).ok);
  w.chain.now += 100n;
  await withdraw(w, { grossUnits: "200000000", note: "More books" });
  assert.deepEqual(await fees(), [undefined, undefined], "held or paid, it is still the organizer's");
  Object.assign(w.chain, { state: "Frozen", frozenAt: w.chain.now }); w.chain.now += 60n;
  assert.deepEqual(await fees(), [true, undefined], "the photos had already opened the first one");
  assert.deepEqual((await ownRead(w)).filter(item => item.kind === "out").map(item => item.fees!.returned), [true, undefined]);
});

test("the organizer also reads what of their fee and tips moved to Personal, as much as the contract says", async () => {
  const w = world();
  await withdraw(w); w.chain.now += 100n; prove(w); w.chain.now += 100n; claimed(w, 4_000_000n, "c");
  assert.deepEqual(kinds(await ownRead(w)), [["moved", T0 + 200_000, "4000000"], ["proof", T0 + 100_000, undefined], ["out", T0, "150000000"]]);
  // A move Salapi has no record of still adds up, without a date or a receipt.
  w.chain.claimed += 1_000_000n;
  const last = (await ownRead(w)).at(-1)!;
  assert.deepEqual([last.kind, last.units, last.at, last.hash], ["moved", "1000000", null, undefined]);
  w.viewer.address = "G" + "A".repeat(55); w.viewer.ownerId = STRANGER;
  await assert.rejects(ownRead(w), "someone else's cause");
});

test("fee and tips that went on to the exchange say so, once each, and are never called moved to Personal when nobody could read where they went", async () => {
  const w = world();
  w.chain.income = 3_000_000n;
  await withdraw(w);
  assert.ok((await w.actions.causeV5MarkSeen(String(w.rows()[0].id))).ok);
  prove(w);
  const ready = await w.actions.causeV5PrepareIncomeSend("v5-7");
  assert.ok(ready.ok);
  assert.ok((await w.actions.causeV5ConfirmIncomeSend(ready.intentId)).ok);
  const own = async () => (await ownRead(w)).filter(item => item.kind === "moved").map(({ units, exchange, underway, hash }) => ({ units, exchange, underway, hash }));
  const [saved] = w.sends(), units = String(w.chain.claimed);
  assert.deepEqual(await own(), [{ units, exchange: true, underway: undefined, hash: saved.forward_hash }]);
  saved.status = "sending";
  assert.deepEqual(await own(), [{ units, exchange: undefined, underway: true, hash: saved.claim_hash }]);
  saved.status = "held";
  assert.deepEqual(await own(), [{ units, exchange: undefined, underway: undefined, hash: saved.claim_hash }], "it stands in the Personal wallet");
  w.chain.broken.add("cause_v5_income_sends:read");
  await assert.rejects(ownRead(w));
});

test("a history that could not be read is never an empty one, and only a whole one is kept at the edge", async () => {
  const w = world();
  await withdraw(w); prove(w);
  for (const broken of ["cause_v5_withdrawals:read", "cause_campaign_v2_proofs:read"]) {
    w.chain.broken.add(broken);
    const { status, edge, body } = await publicRead(w);
    assert.deepEqual([status, edge, body.ok, body.history], [503, null, false, undefined], broken);
    await assert.rejects(ownRead(w), broken);
    w.chain.broken.clear();
  }
  claimed(w, 1n, "c");
  w.chain.broken.add("cause_campaign_v2_operations:read");
  await assert.rejects(ownRead(w), "the moves could not be read");
  w.chain.broken.clear(); w.chain.rpcDown = true;
  assert.equal((await publicRead(w)).status, 503);
});

test("the address takes one whole cause id and nothing else, and answers for no contract that is switched off", async () => {
  const w = world();
  for (const id of ["7", "v1-7", "v5-0", "v6-1", "v5-7x"]) assert.equal((await publicRead(w, id)).status, 400, id);
  assert.equal((await publicRead(w, "v5-7", "?fresh=1")).status, 400);
  const off = world({ phase: "off" });
  off.calls.length = 0;
  assert.deepEqual([(await publicRead(off)).status, off.calls], [404, []]);
});

// ── Cause v2 to v4: stages ───────────────────────────────────────────────────────────────────────────────────────────

const creator = "G" + "A".repeat(55), contractId = "C" + "3".repeat(55), proofHash = "ab".repeat(32);
const stage = (over: Record<string, unknown> = {}) => ({ funded: "250000000", vaultFee: "2551020", salapiFee: "2551020", organizerFee: "0", proofHash: null, released: false, ...over });
const operation = (action: string, stageIndex: number, hash: string, at: string) => ({ contract_id: contractId, campaign_id: "4", wallet_address: creator, action, status: "confirmed",
  transaction_hash: hash.repeat(64), receipt: { campaignId: "4", stageIndex }, confirmed_at: at });
const staged = (stages: unknown[], operations: unknown = [], notes = new Map<string, string>(), feeClaims?: (string | null)[]) => causeStageHistory({ key: "v4", contractId, operations, notes,
  campaign: { id: "4", title: "Books", config: { creator }, stages, feeClaims } as never });

test("a stage's payout and proof come from the contract; a saved record adds their date and receipt", () => {
  const stages = [stage({ proofHash, released: true }), stage({ proofHash: "cd".repeat(32) }), stage()];
  const items = staged(stages, [operation("release", 0, "b", "2026-12-12T09:00:00Z"), operation("submit_proof", 0, "a", "2026-12-10T09:00:00Z")], new Map([[proofHash, "Forty kits"]]));
  assert.deepEqual(items, [
    { id: "proof:1", kind: "proof", at: null, stage: 2, photos: [] },
    { id: "out:0", kind: "out", at: Date.parse("2026-12-12T09:00:00Z"), stage: 1, units: "250000000", fees: { salapi: "5102040", organizer: "0" }, hash: "b".repeat(64) },
    { id: "proof:0", kind: "proof", at: Date.parse("2026-12-10T09:00:00Z"), stage: 1, note: "Forty kits", photos: ["/api/public/cause-campaign-v4/4/proof/0/image"] },
  ]);
  // Nothing on record: the money the contract released is still said, and a cause of one stage names no stage.
  assert.deepEqual(staged([stage({ released: true })]), [{ id: "out:0", kind: "out", at: null, units: "250000000", fees: { salapi: "5102040", organizer: "0" } }]);
  assert.deepEqual(staged([stage()]), []);
  // A record alone moves nothing, and neither does another cause's.
  assert.deepEqual(staged([stage()], [operation("release", 0, "b", "2026-12-12T09:00:00Z")]), []);
  assert.equal(staged([stage({ released: true })], [{ ...operation("release", 0, "b", "2026-12-12T09:00:00Z"), campaign_id: "5" }])[0].at, null);
});

test("the organizer's fee is paid with its stage, or on its own once they claimed it", () => {
  const stages = [stage({ organizerFee: "7500000", released: true }), stage({ organizerFee: "7500000", released: true }), stage({ organizerFee: "7500000" })];
  const paid = [operation("release", 0, "b", "2026-12-12T09:00:00Z"), operation("release", 1, "d", "2026-12-14T09:00:00Z")];
  const fees = (items: CauseHistoryItem[]) => items.filter(item => item.kind === "moved").map(({ stage, at, units, fee, hash }) => [stage, at, units, fee, hash?.[0]]);
  // Cause v2 and v3: one transaction pays the stage and the fee.
  assert.deepEqual(fees(staged(stages, paid)), [[2, Date.parse("2026-12-14T09:00:00Z"), "7500000", true, "d"], [1, Date.parse("2026-12-12T09:00:00Z"), "7500000", true, "b"]]);
  // Cause v4 says when each was claimed. The first one was claimed last, so it comes first.
  const late = Date.parse("2026-12-20T09:00:00Z"), claim = { ...operation("claim_fee", 0, "e", "2026-12-20T09:00:05Z"), receipt: { action: "claim_fee", campaignId: "4", stageIndex: 0 } };
  const v4 = staged(stages, [...paid, claim], undefined, [String(late / 1000), null, null]);
  assert.deepEqual([fees(v4), v4.map(item => item.id)], [[[1, late, "7500000", true, "e"]], ["fee:0", "out:1", "out:0"]]);
  assert.deepEqual(fees(staged(stages, [], undefined, [null, null, null])), [], "still in escrow: nothing moved");
});

test("a stage cause's history needs its record on Stellar and both of its tables", async () => {
  const metadata = JSON.stringify({ note: "Forty kits" }), hash = createHash("sha256").update(metadata).digest("hex");
  const down = new Set<string>();
  let wallet = creator;
  const rows: Record<string, unknown[]> = { cause_campaign_v2_operations: [operation("submit_proof", 0, "a", "2026-12-10T09:00:00Z")],
    // Words that do not hash to the proof on Stellar are not the organizer's.
    cause_campaign_v2_proofs: [{ proof_hash: hash, metadata_json: metadata }, { proof_hash: proofHash, metadata_json: metadata }] };
  const query = (table: string): unknown => new Proxy({}, { get: (_, name) => name === "then"
    ? (resolve: (value: unknown) => void) => resolve(down.has(table) ? { data: null, error: { code: "57014" } } : { data: rows[table], error: null }) : () => query(table) });
  const { readPublicCauseHistory, readOwnCauseHistory } = appRequire({ stubs: {
    "@/lib/server/confirmationIntent": { getConfirmationWallet: async () => { if (!wallet) throw new Error("Sign in."); return { ownerId: OWNER, address: wallet }; } },
    "@/lib/server/causeDeployments": { causeDeployment: (key: string) => key === "v4" ? { key, contractId } : null },
    "@/lib/server/causeCampaignV2": { publicCauseV2Detail: async () => down.has("stellar") ? { ok: false, error: "down" }
      : { ok: true, contractId, campaign: { id: "4", title: "Books", config: { creator }, stages: [stage({ proofHash: hash }), stage({ proofHash, released: true, organizerFee: "7500000" })] } } },
    "@/lib/supabase/admin": { createSupabaseAdmin: () => ({ from: query }) },
  } })<typeof import("../lib/server/causeHistory.ts")>("@/lib/server/causeHistory");
  const items = await readPublicCauseHistory("v4-4");
  assert.deepEqual(items?.map(item => [item.id, item.note, item.photos?.length]), [["out:1", undefined, undefined], ["proof:1", undefined, 0], ["proof:0", "Forty kits", 1]]);
  // The organizer reads the same, and the fee they were paid, which the public never does.
  assert.deepEqual((await readOwnCauseHistory("v4-4")).map(item => item.id), ["fee:1", "out:1", "proof:1", "proof:0"]);
  for (const other of ["G" + "B".repeat(55), ""]) { wallet = other; await assert.rejects(readOwnCauseHistory("v4-4"), "not their cause, or nobody is signed in"); }
  wallet = creator;
  assert.equal(await readPublicCauseHistory("v3-4"), null, "a contract that is not pinned");
  for (const id of ["v3-4", "v1-4", "4", null]) await assert.rejects(readOwnCauseHistory(id), String(id));
  for (const broken of ["stellar", "cause_campaign_v2_operations", "cause_campaign_v2_proofs"]) {
    down.clear(); down.add(broken);
    await assert.rejects(readPublicCauseHistory("v4-4"), broken);
    await assert.rejects(readOwnCauseHistory("v4-4"), broken);
  }
});

test("a stage's payout names the fees the contract recorded for it", () => {
  // v4-1 on Stellar Testnet: 54.00 given, 50.22 paid out, 0.54 and 0.54 to Salapi, 2.70 set apart for the organizer.
  const real = stage({ funded: "502200000", vaultFee: "5400000", salapiFee: "5400000", organizerFee: "27000000", released: true });
  const [out] = staged([real], [], undefined, [null]);
  assert.deepEqual([out.units, out.fees], ["502200000", { salapi: "10800000", organizer: "27000000" }]);
  assert.match(drawn([out]).words, /^\|\$50\.22 withdrawn\|Fees: Salapi 2% \$1\.08\| · \|organizer \$2\.70\|$/);
});

// ── The one list both screens draw ───────────────────────────────────────────────────────────────────────────────────

/** When T0 was for a reader in Jakarta: there in the server's own HTML (30 Dec 2026: it came in only once the app woke). */
const ZONE = "Asia/Jakarta", AT_T0 = formatCauseDate(T0 / 1000, "en", { withYear: false, withTime: true, timeZone: ZONE });
const drawn = (items: CauseHistoryItem[] | null | undefined, over: Record<string, unknown> = {}, locale = "en") => {
  const load = appRequire({ stubs: { "@/components/I18nProvider": { useT: () => ({ locale }) } } });
  const { default: CauseHistory } = load<typeof import("../components/cause/CauseHistory.tsx")>("@/components/cause/CauseHistory");
  const { ViewerTimeZone } = load<typeof import("../components/ViewerTimeZone.tsx")>("@/components/ViewerTimeZone");
  const html = renderToStaticMarkup(React.createElement(ViewerTimeZone, { zone: ZONE }, React.createElement(CauseHistory, { items, none: "Nothing yet.", ...over })));
  return { html, words: html.replaceAll("&#x27;", "'").replace(/<[^>]+>/g, "|").replace(/\|+/g, "|") };
};

test("a failed read says so and offers to try again; only a history that was read can be empty", () => {
  const failed = drawn(null, { onRetry: () => undefined });
  assert.equal(failed.words, "|The history couldn't be loaded right now.|Try again|");
  assert.match(drawn(undefined).html, /role="status"[^>]*aria-label="Loading…"/);
  assert.equal(drawn([]).words, "|Nothing yet.|");
  assert.match(drawn(null, { onRetry: () => undefined }, "id").words, /Coba lagi/);
});

test("each row says what happened, and only what has a public transaction has a receipt", () => {
  const hash = "7".repeat(64);
  const { html, words } = drawn([
    { id: "moved:earlier", kind: "moved", at: null, units: "54500000" },
    { id: "proof:0", kind: "proof", at: T0, photos: ["/one.jpg", "/two.jpg"], stage: 2, note: "Forty kits" },
    { id: "proof:1", kind: "proof", at: T0, photos: [] },
    { id: "out:1", kind: "out", at: T0, units: "150000000", note: FIRST_WITHDRAWAL_NOTE, hash, underway: true },
    { id: "out:0", kind: "out", at: T0, units: "317000000", hash },
    { id: "out:9", kind: "out", at: null, units: "10000000" },
  ]);
  assert.match(words.replaceAll(AT_T0, "T0"), /^\|\$5\.45 moved to Personal\|Photos added\|T0\| · Stage 2 · Forty kits\|Photos added\|T0\|These photos can't be shown right now\.\|\$15\.00 on its way\|T0\| · Has not arrived yet · First small withdrawal[^|]*\|Receipt\|/);
  assert.equal(html.match(/<img/g)?.length, 2);
  assert.equal(drawn([{ id: "fee:0", kind: "moved", at: null, units: "7500000", fee: true, stage: 1 }]).words, "|$0.75 fee paid to you|Stage 1|");
  assert.equal(drawn([{ id: "out:0", kind: "out", at: T0, units: "150000000", returned: true, fees: { salapi: "3225806", organizer: "0" } }]).words, `|$15.00 goes back to donors|${AT_T0}| · Salapi stopped it before it reached the organizer|Fees: Salapi 2% $0.32|`);
  // Four show, then the rest on a tap.
  assert.equal(html.match(/<li/g)?.length, 4);
  assert.match(words, /\|Show all 6\|$/);
  assert.deepEqual([...html.matchAll(/href="([^"]+)"/g)].map(match => match[1]), [`https://stellar.expert/explorer/testnet/tx/${hash}`]);
});

test("each withdrawal says what was cut from it, and a cut nobody could read is never zero", () => {
  const row = { id: "out:0", kind: "out", at: null, units: "150000000" } as const, fees = { salapi: "3225806", organizer: "8064516" };
  assert.match(drawn([{ ...row, fees }]).words, /\|Fees: Salapi 2% \$0\.32\| · \|organizer \$0\.80\|/);
  assert.match(drawn([{ ...row, fees }], {}, "id").words, /\|Biaya: Salapi 2% \$0\.32\| · \|penggalang \$0\.80\|/);
  assert.match(drawn([{ ...row, underway: true, fees }]).words, /organizer \$0\.80/);
  // A stopped cause gives a fee that was still held back to its donors: it is no cost of theirs, whether the money arrived or not.
  for (const state of [{}, { returned: true }] as const) assert.match(drawn([{ ...row, ...state, fees: { ...fees, returned: true } }]).words, /\|Fees: Salapi 2% \$0\.32\| · \|\$0\.80 back to donors\|/);
  assert.match(drawn([{ ...row, fees: { salapi: "3061224", organizer: "0" } }]).words, /\|Fees: Salapi 2% \$0\.30\|$/, "no organizer fee, no word about one");
  // An answer kept at the edge from before the fees were in it.
  const unread = drawn([row]).words;
  assert.match(unread, /\|These fees can't be shown right now\.\|/);
  assert.doesNotMatch(unread, /\$0\.00|Fees:/);
  // Only money for the work has a cut: photos, and the organizer's own fee, do not.
  assert.doesNotMatch(drawn([{ id: "proof:0", kind: "proof", at: null, photos: [] }, { id: "fee:0", kind: "moved", fee: true, at: null, units: "1" }]).words, /[Ff]ees/);
  // A cause that held XLM names its own money, or says that its value is not known.
  const xlm = (feeAmount: unknown) => drawn([{ ...row, fees }], { amount: () => "15.00 XLM", feeAmount }).words;
  assert.match(xlm((_: unknown, units: string, part: string) => `${part}:${units} XLM`), /\|Fees: Salapi 2% salapi:3225806 XLM\| · \|organizer organizer:8064516 XLM\|/);
  assert.match(xlm(() => null), /can't be shown right now/);
  assert.doesNotMatch(xlm(() => null), /\$/);
});

test("every word of the list is in four languages, keeps its figures, and names no place the money went to", () => {
  const slots = (text: string) => [...text.matchAll(/\{\w+\}/g)].map(match => match[0]).sort().join();
  for (const [english, words] of Object.entries(CAUSE_HISTORY_COPY)) for (const text of [english, ...words]) {
    assert.equal(slots(text), slots(english), `${english} → ${text}`);
    assert.doesNotMatch(text, /[–—]|\bQA\b|memo|vault/i, text);
    // The organizer's own fee and tips are never in the public list.
    if (english !== "{amount} sent to your exchange") assert.doesNotMatch(text, /exchange/i, text);
  }
});

test("the list draws a Cause v5 proof photo from its small copy, and any other photo as it is", () => {
  const { default: CauseHistory } = appRequire({ stubs: { "@/components/I18nProvider": { useT: () => ({ locale: "en" }) } } })<typeof import("../components/cause/CauseHistory.tsx")>("@/components/cause/CauseHistory");
  const v5 = `/api/public/cause-campaign-v5/7/proof/${"ab".repeat(32)}/0`, v3 = "/api/public/cause-campaign-v3/4/proof/0/image";
  const html = renderToStaticMarkup(React.createElement(CauseHistory, { none: "", items: [{ id: "a", kind: "proof", at: T0, photos: [v5] }, { id: "b", kind: "proof", at: T0, photos: [v3] }] }));
  assert.deepEqual([...html.matchAll(/<img[^>]* src="([^"]+)"/g)].map(match => match[1]), [`${v5}?w=256`, v3]);
});
