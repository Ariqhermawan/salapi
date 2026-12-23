// A cause started before an account's new causes moved to Cause v5 goes on there: the real Create actions, draft module and
// deployment registry, over an in-memory draft table and photo store.
import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { appRequire } from "./app-require.ts";
import { CAUSE_ORGANIZER_COPY } from "../lib/i18n/cause-organizer.ts";
import { IDS, loadRegistry, strict } from "./usdc-registry-fixture.mts";

type Row = Record<string, unknown>;
type Actions = typeof import("../app/cause-v1-actions.ts");
type Chain = { status?: Row; ledger?: number; causes?: Row[] | null };
type Open = { session: { ok: boolean; error?: string }; latest?: { ok: boolean; draft: Row | null }; requested?: Row; created?: { ok: boolean; draftId?: string } | null;
  unfinished?: { draftId: string; title: string } | null };

const OWNER = "11111111-1111-4111-8111-111111111111", WALLET = "GBNLHGO5OMUC32EQYVU5NQBS5MHTO63VJWZU7UJV4G2R3ZSSLMC47SAT";
const ID = (n: number) => `4444444${n}-4444-4444-8444-444444444444`;
const STORE = "https://x.supabase.co", MEDIA = "cause-campaign-v1-media";
const link = (path: string) => `${STORE}/storage/v1/object/public/${MEDIA}/${path}`;
const file = (n: number) => `0000000${n}-0000-4000-8000-000000000000.jpg`;
const now = Date.now(), ago = (hours: number) => new Date(now - hours * 3_600_000).toISOString();
const plain = <T,>(value: T): T => JSON.parse(JSON.stringify(value)) as T;

/** A saved draft with three photos and one private proof, as step 3 leaves it. */
const draft = (id: string, contractId: string, status: string, change: Row = {}): Row => ({ draft_id: id, owner_id: OWNER, contract_id: contractId,
  creator_wallet: WALLET, status, public_acknowledged: true, campaign_id: null, updated_at: ago(1), transaction_hash: status === "submitted" || status === "published" ? "f".repeat(64) : null,
  beneficiary_wallet: null, metadata_json: ["draft", "media_uploaded"].includes(status) ? null : "{}", metadata_hash: ["draft", "media_uploaded"].includes(status) ? null : "e".repeat(64),
  form_data: { title: "Water for Leyte", goalCents: 250_000, budget: [], stages: [{ title: "One-time goal", amountCents: 250_000, dueAt: "" }], recurring: false },
  public_media: [1, 2, 3].map(n => ({ path: `public/${id}/${file(n)}`, url: link(`public/${id}/${file(n)}`), type: "image", mimeType: "image/jpeg", sizeBytes: 100, sha256: String(n).repeat(64), cover: n === 2 })),
  beneficiary_proofs: [{ path: `proof/${id}/${file(4)}`, privatePath: `normalized/${id}/${file(5)}`, url: link(`proof/${id}/${file(4)}`), mimeType: "image/jpeg", sizeBytes: 50, sha256: "4".repeat(64) }], ...change });

/** A launch sent `hours` ago on v4 that nobody checked since, and the cause it made if it landed. */
function leftLaunch(hours: number, change: Row = {}) {
  const metadata = JSON.stringify({ draftId: ID(1), beneficiaryProofs: [] }), hash = createHash("sha256").update(metadata).digest();
  const cause = { id: 7n, config: { creator: WALLET, beneficiary: WALLET, token: IDS.usdcSac, organizer_fee_bps: 0, funding_deadline: 1_900_000_000n, recurring: false },
    title: "Water for Leyte", category: "Community", summary: "Clean water for families in Leyte after a very long dry season.",
    metadata_uri: `https://salapi.app/api/public/cause-campaign-v4/metadata/${ID(1)}`, metadata_hash: new Uint8Array(hash), photo_count: 3, created_at: 1_800_000_000n,
    state: ["Funding"], total: 0n, net_total: 0n, donor_count: 0, goal: 1_000n, escrow: 0n,
    stages: [{ amount: 1_000n, due_date: 0n, title: "One-time payout", funded: 0n, gross_funded: 0n, vault_fee: 0n, salapi_fee: 0n, organizer_fee: 0n, proof_hash: null, proof_uri: "",
      review_deadline: 0n, ratings_count: 0, ratings_sum: 0, approved: false, released: false, approved_at: null }],
    current_stage: 0, funding_closed_at: null, last_release_at: null, review_deadline: 0n, proof_hash: null, proof_uri: "", ratings_count: 0, ratings_sum: 0,
    paused: false, unlisted: false, refund_started: false };
  return { cause, row: draft(ID(1), IDS.v4, "submitted", { updated_at: ago(hours), beneficiary_wallet: WALLET, metadata_json: metadata, metadata_hash: hash.toString("hex"), beneficiary_proofs: [], ...change }) };
}

/** One signed-in account. `phase` is SALAPI_CAUSE_V5; `signers` is who Horizon says can sign for the wallet (null: no answer).
 *  `chain` can be changed between calls: what the RPC says of the saved hash, how old its newest ledger is, and the contract's
 *  causes (null: neither could be read). `refuse` names a file the photo store does not copy, or a status the table does not save. */
function account(initial: Row[], { phase = "default", signers = [WALLET] as string[] | null, chain = {} as Chain, refuse = new Set<string>() } = {}) {
  const rows = structuredClone(initial), copied: string[] = [], asked: string[] = [];
  const from = () => {
    const filters: Array<(row: Row) => boolean> = [];
    let write: ((found: Row[]) => Row[]) | null = null, clash = false, limit = Infinity, saves = "";
    const run = () => {
      if (saves && refuse.has(saves)) return { data: null, error: { code: "57014" } };
      const found = rows.filter(row => filters.every(filter => filter(row))).toSorted((a, b) => String(b.updated_at).localeCompare(String(a.updated_at)));
      const data = write ? write(found) : found;
      return clash ? { data: null, error: { code: "23505" } } : { data: structuredClone(data.slice(0, limit)), error: null };
    };
    const one = async () => { const { data, error } = run(); return { data: data?.[0] ?? null, error }; };
    const query = {
      select: () => query, order: () => query, gte: () => query, single: one, maybeSingle: one,
      limit(count: number) { limit = count; return query; },
      eq(key: string, value: unknown) { filters.push(row => row[key] === value); return query; },
      in(key: string, values: unknown[]) { filters.push(row => values.includes(row[key])); return query; },
      insert(value: Row) { write = () => {
        clash = rows.some(row => row.draft_id === value.draft_id);
        const row = { draft_id: crypto.randomUUID(), campaign_id: null, public_media: [], beneficiary_proofs: [], public_acknowledged: false, metadata_json: null, metadata_hash: null,
          transaction_hash: null, beneficiary_wallet: null, updated_at: new Date().toISOString(), ...value };
        if (!clash) rows.push(row);
        return [row];
      }; return query; },
      update(value: Row) { saves = String(value.status); write = found => found.map(row => Object.assign(rows.find(at => at.draft_id === row.draft_id)!, value)); return query; },
      then(done: (value: unknown) => void) { done(run()); },
    };
    return query;
  };
  const storage = { from: (bucket: string) => ({
    async remove(paths: string[]) { copied.splice(0, copied.length, ...copied.filter(line => !paths.some(path => line.endsWith(`> ${path}`)))); return { data: [], error: null }; },
    async copy(source: string, to: string) { if (refuse.has(source.split("/").at(-1)!)) return { data: null, error: new Error("storage") }; copied.push(`${bucket}: ${source} > ${to}`); return { data: { path: to }, error: null }; },
    async createSignedUrl(path: string) { return { data: { signedUrl: `${STORE}/signed/${path}` }, error: null }; },
  }) };
  const { env, stellar } = loadRegistry({ pin: { v3: IDS.v3, v4: IDS.v4, v5: IDS.v5, usdcVault: IDS.usdcVault }, env: { SALAPI_CAUSE_V5: phase, SALAPI_USDC_ROLLOUT: "default" } });
  const load = appRequire({ globals: { process: { env }, fetch: async (url: string) => {
    asked.push(url);
    return signers ? Response.json({ account_id: WALLET, thresholds: { low_threshold: 0, med_threshold: 0, high_threshold: 0 }, signers: signers.map(key => ({ key, weight: 1 })) }) : new Response("", { status: 503 });
  } }, stubs: {
    "@/lib/supabase/admin": { createSupabaseAdmin: () => ({ from, storage }) }, "@/lib/supabase/env": { SUPABASE_URL: STORE, supabaseAdminConfigured: () => true },
    "@/lib/server/confirmationIntent": strict("confirmationIntent", { getConfirmationWallet: async () => ({ ownerId: OWNER, address: WALLET }) }),
    "@/lib/server/userWallet": strict("userWallet", { currentUserId: async () => OWNER }),
    "@/lib/server/stellar": strict("stellar", { ...stellar, HORIZON: "https://horizon.isolated.invalid", CONTRACTS: { ...stellar.CONTRACTS as object, usernameRegistry: "registry" },
      sc: { addr: (value: string) => value, u64: (value: bigint) => value, u32: (value: number) => value }, txLink: (hash: string) => `https://stellar.expert/${hash}`,
      submittedTransactionStatus: async (hash: string) => chain.status ?? { ok: false, pending: true, hash, error: "unknown" },
      readTransactionForReceipt: async () => chain.causes === null ? null : { status: "NOT_FOUND", latestLedgerCloseTime: String(Math.floor(now / 1000) - (chain.ledger ?? 0)) },
      readContract: async (contractId: string, method: string, [id]: unknown[]) => {
        if (contractId === "registry") return "rina_p";
        assert.equal(contractId, IDS.v4, "a launch is looked for on its own contract");
        if (!chain.causes) throw new Error("rpc timeout");
        return method === "campaigns" ? chain.causes : chain.causes.find(cause => cause.id === id);
      } }),
  } });
  const actions = load<Actions>("@/app/cause-v1-actions");
  const { causeCreateOpen } = load<typeof import("../app/cause-create-open-actions.ts")>("@/app/cause-create-open-actions");
  const { causeV2DraftCopyId } = load<typeof import("../lib/server/causeV1Drafts.ts")>("@/lib/server/causeV1Drafts");
  const contract = phase === "default" ? IDS.v5 : IDS.v4;
  return { rows, copied, asked, actions, copyId: causeV2DraftCopyId, row: (id: string) => rows.find(row => row.draft_id === id),
    open: async (id = "") => plain(await causeCreateOpen(2, contract, id, false)) as Open };
}

test("whatever was saved on the earlier contract is offered on Cause v5 with its photos, once, and the old row stays as it was", async () => {
  for (const status of ["draft", "media_uploaded", "prepared", "failed"]) for (const source of [IDS.v4, IDS.v3, IDS.v2]) {
    const saved = draft(ID(1), source, status, status === "draft" ? { public_media: [], beneficiary_proofs: [] } : {});
    const { open, copyId, copied, row, rows } = account([saved]);
    const label = `${status} on ${source}`, id = copyId(ID(1), IDS.v5), first = await open();
    assert.deepEqual(first.unfinished, { draftId: id, title: "Water for Leyte" }, label);
    assert.equal(first.created?.ok, true, "the form itself opens empty");
    const copy = row(id)!;
    assert.deepEqual([copy.contract_id, copy.status, copy.metadata_json], [IDS.v5, status === "draft" ? "draft" : "media_uploaded", null], label);
    assert.deepEqual([(copy.public_media as Row[]).map(photo => photo.path), (copy.beneficiary_proofs as Row[]).length],
      status === "draft" ? [[], 0] : [[1, 2, 3].map(n => `public/${id}/${file(n)}`), 1], label);
    assert.deepEqual(row(ID(1)), saved, label);
    const files = copied.length;
    assert.equal(files, status === "draft" ? 0 : 4, label);
    // Opened again, and by a link to the old draft: the same copy.
    assert.equal((await open()).unfinished?.draftId, id, label);
    const linked = await open(ID(1));
    assert.deepEqual([linked.requested?.ok, linked.requested?.draftId, (linked.requested?.publicMedia as unknown[]).length], [true, id, status === "draft" ? 0 : 3], label);
    assert.deepEqual([rows.length, copied.length], [3, files], `${label}: the old draft, its copy and the empty form`);
  }
});

test("an empty form already waiting on Cause v5 does not hide the earlier draft, and an empty earlier one is not brought over", async () => {
  const empty = (contractId: string, n: number) => draft(ID(n), contractId, "draft", { form_data: { title: "", category: "Community" }, public_media: [], beneficiary_proofs: [], updated_at: ago(0) });
  const both = account([draft(ID(1), IDS.v4, "media_uploaded"), empty(IDS.v5, 2)]);
  assert.equal((await both.open()).unfinished?.draftId, both.copyId(ID(1), IDS.v5));
  const none = account([empty(IDS.v4, 1)]);
  assert.equal((await none.open()).unfinished, null);
  assert.deepEqual(none.rows.map(row => row.contract_id), [IDS.v4, IDS.v5]);
});

test("a staged cause becomes a one-time one with the same goal, because Cause v5 pays in no stages", async () => {
  const stages = [{ title: "Shelves", amountCents: 100_000, dueAt: "2027-02-01T00:00:00.000Z" }, { title: "Books", amountCents: 150_000, dueAt: "2027-03-01T00:00:00.000Z" }];
  const budget = [{ item: "Shelf", qty: 2, unitCents: 50_000 }];
  const { open, row, copyId } = account([draft(ID(1), IDS.v4, "media_uploaded", { form_data: { title: "A library", goalCents: 250_000, recurring: true, stages, budget } })]);
  await open();
  const form = row(copyId(ID(1), IDS.v5))!.form_data as Row;
  assert.deepEqual(plain([form.recurring, form.goalCents, form.stages, form.budget]), [false, 250_000, [{ title: "One-time payout", amountCents: 250_000, dueAt: "" }], budget]);
  assert.deepEqual((row(ID(1))!.form_data as Row).stages, stages, "the old draft keeps its stages");
  // On the contract before it a staged draft stays staged.
  const today = account([draft(ID(1), IDS.v3, "media_uploaded", { form_data: { title: "A library", goalCents: 250_000, recurring: true, stages, budget } })], { phase: "off" });
  await today.open();
  assert.deepEqual(plain((today.row(today.copyId(ID(1), IDS.v4))!.form_data as Row).stages), stages);
});

test("one cause never becomes two: a draft that was continued is followed to its copy, and the next draft gets its turn", async () => {
  const { copyId: at } = account([]);
  const onV4 = at(ID(1), IDS.v4);
  // Started on v3, continued on v4 with a better title: Cause v5 goes on from there, not from v3.
  const going = account([draft(ID(1), IDS.v3, "media_uploaded", { updated_at: ago(0) }), draft(onV4, IDS.v4, "media_uploaded", { form_data: { title: "Clean water for Leyte" } })]);
  assert.deepEqual((await going.open()).unfinished, { draftId: at(onV4, IDS.v5), title: "Clean water for Leyte" });
  assert.equal((await going.open(ID(1))).requested?.draftId, at(onV4, IDS.v5), "a link to the first draft opens the newest copy");
  // Launched on v4: the v3 draft it came from is not offered again, and its link opens the launched cause.
  const launched = account([draft(ID(1), IDS.v3, "media_uploaded", { updated_at: ago(0) }), draft(onV4, IDS.v4, "published", { campaign_id: "9" }), draft(ID(2), IDS.v2, "draft", { form_data: { title: "Older idea" }, updated_at: ago(90) })]);
  assert.deepEqual((await launched.open()).unfinished, { draftId: at(ID(2), IDS.v5), title: "Older idea" });
  const { requested } = await launched.open(ID(1));
  assert.deepEqual([requested?.status, requested?.campaignId, requested?.routeKey], ["published", "9", "v4"]);
  // Its copy launched on Cause v5: nothing is left to offer.
  Object.assign(launched.row(at(ID(2), IDS.v5))!, { status: "published", campaign_id: "3", metadata_json: "{}", metadata_hash: "e".repeat(64), transaction_hash: "f".repeat(64) });
  assert.equal((await launched.open()).unfinished, null);
});

test("a launch still being confirmed on the earlier contract opens first and stays there", async () => {
  const sent = draft(ID(1), IDS.v4, "submitted"), started = draft(ID(2), IDS.v5, "draft", { form_data: { title: "Next cause" }, updated_at: ago(0) });
  for (const rows of [[sent], [sent, started]]) {
    const { open, rows: after } = account(rows);
    const opened = await open();
    assert.deepEqual([opened.latest?.draft?.draftId, opened.latest?.draft?.routeKey, opened.latest?.draft?.contractId, opened.created], [ID(1), "v4", IDS.v4, null]);
    assert.equal(after.length, rows.length, "nothing is copied or saved while its transaction is open");
  }
});

test("a launch nobody came back to is settled as Create opens: live, or a draft that goes on, never gone", async () => {
  // It landed, and the RPC has forgotten its hash: the cause is the organizer's, and nothing offers to launch it again.
  const { row: sent, cause } = leftLaunch(48), other = { ...cause, id: 8n, metadata_hash: new Uint8Array(32).fill(1) };
  const landed = account([sent], { chain: { causes: [other, cause] } }), live = await landed.open();
  assert.deepEqual([live.latest?.draft, live.created?.ok, live.unfinished], [null, true, null]);
  assert.deepEqual([landed.row(ID(1))!.status, landed.row(ID(1))!.campaign_id, landed.copied], ["published", "7", []]);
  assert.equal((await landed.open(ID(1))).requested?.campaignId, "7", "its link opens the live cause");
  // It never landed: its words and photos go on, once.
  const lost = account([sent], { chain: { causes: [other] } }), id = lost.copyId(ID(1), IDS.v5);
  assert.deepEqual((await lost.open()).unfinished, { draftId: id, title: "Water for Leyte" });
  assert.deepEqual([lost.row(ID(1))!.status, lost.row(id)!.status, lost.copied.length], ["failed", "media_uploaded", 3]);
  // Stellar could not be read: the launch itself opens, and nothing is decided or copied.
  const silent = account([sent], { chain: { causes: null } }), opened = await silent.open();
  assert.deepEqual([opened.latest?.draft?.draftId, opened.latest?.draft?.status, opened.latest?.draft?.routeKey, opened.created], [ID(1), "submitted", "v4", null]);
  assert.deepEqual(silent.rows, [sent]);
});

test("Check launch status keeps a sent launch until Stellar has said how it ended", async () => {
  const { row: sent, cause } = leftLaunch(1), hash = String(sent.transaction_hash), landed = { ok: true, hash, value: 7n };
  const failed = { ok: false, hash, error: "Transaction failed on Testnet (txFailed)." };
  const check = async (chain: Chain, refuse = "") => {
    const made = account([sent], { chain, refuse: new Set([refuse]) }), answer = await made.actions.causeV2ReconcilePublish(OWNER, ID(1));
    return [answer.ok, answer.ok ? answer.routeId : answer.pending === true, made.row(ID(1))!.status];
  };
  const kept = [false, true, "submitted"];
  assert.deepEqual(await check({ status: landed, causes: null }), kept, "the cause could not be read back");
  assert.deepEqual(await check({ status: landed, causes: [cause] }, "published"), kept, "its page could not be saved");
  assert.deepEqual(await check({ status: failed }, "failed"), kept, "it failed, and that could not be saved");
  assert.deepEqual(await check({ ledger: 3_300, causes: [] }), kept, "the network's clock is still within its envelope");
  assert.deepEqual(await check({ status: landed, causes: [cause] }), [true, "v4-7", "published"]);
  assert.deepEqual(await check({ status: failed }), [false, false, "failed"]);
  // The RPC does not know the hash: an hour on, the contract's own list says it.
  assert.deepEqual(await check({ causes: [cause] }), [true, "v4-7", "published"]);
  assert.deepEqual(await check({ causes: [] }), [false, false, "failed"]);
});

test("photos the store did not copy are copied the next time Create opens, and an edited copy keeps its words", async () => {
  const refuse = new Set([file(3)]), { open, row, copyId, copied } = account([draft(ID(1), IDS.v4, "media_uploaded")], { refuse }), id = copyId(ID(1), IDS.v5);
  assert.equal((await open()).unfinished?.draftId, id);
  assert.deepEqual([row(id)!.status, (row(id)!.public_media as Row[]).length, copied.length], ["draft", 0, 0]);
  Object.assign(row(id)!, { form_data: { title: "Clean water for Leyte" } });
  refuse.clear();
  assert.deepEqual((await open()).unfinished, { draftId: id, title: "Clean water for Leyte" });
  assert.deepEqual([row(id)!.status, (row(id)!.public_media as Row[]).length, copied.length], ["media_uploaded", 3, 4]);
  await open();
  assert.equal(copied.length, 4, "and only then");
});

test("a wallet that also signs with a passkey hears it as Create opens, and nothing is saved", async () => {
  const shared = { signers: [WALLET, "GDHK2FTU5RSIPFTTZIHQIAOZZG7TAEHN4EZCZGF6XC7KQZ3VQVV6OQKG"] };
  const saved = draft(ID(1), IDS.v5, "media_uploaded");
  for (const id of ["", ID(1)]) {
    const { open, rows } = account([saved], shared);
    const { session, ...rest } = await open(id);
    assert.deepEqual([session.ok, rest], [false, {}]);
    assert.equal((CAUSE_ORGANIZER_COPY as Record<string, readonly string[]>)[session.error!]?.length, 3, session.error);
    assert.deepEqual(rows, [saved]);
  }
  // What was already sent still opens, an answer Horizon could not give stops nobody, and the contract before asks nothing.
  assert.equal((await account([draft(ID(1), IDS.v4, "submitted")], shared).open()).latest?.draft?.routeKey, "v4");
  assert.equal((await account([], { signers: null }).open()).created?.ok, true);
  const today = account([], { phase: "off", ...shared });
  assert.equal((await today.open()).created?.ok, true);
  assert.deepEqual(today.asked, []);
});

test("a Create page that was open at the switch says to reload, in every language, and writes nothing", async () => {
  const { actions, rows } = account([]);
  const saved = await actions.causeV2SaveDraft(OWNER, null, {}, IDS.v4), review = await actions.causeV2PreparePublish(OWNER, ID(1), IDS.v4);
  const moved = saved.ok ? "" : saved.error;
  assert.match(moved, /Reload this page/);
  assert.equal(review.ok ? "" : review.error, moved);
  assert.equal((CAUSE_ORGANIZER_COPY as Record<string, readonly string[]>)[moved]?.length, 3);
  assert.deepEqual(rows, []);
  // A contract nobody pinned, and Cause v5 itself while an account does not create there, keep the general refusal.
  for (const [who, contractId] of [[actions, "CNOTPINNED"], [account([], { phase: "off" }).actions, IDS.v5]] as const) {
    const refused = await who.causeV2SaveDraft(OWNER, null, {}, contractId);
    assert.match(refused.ok ? "" : refused.error, /Cause deployment is not configured\./);
  }
});

test("Create follows the draft's own contract, and nothing outside it promises stages", () => {
  const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");
  const wizard = read("../components/screens/PrototypeCreateCauseScreen.tsx");
  assert.match(wizard, /const v5 = launchedKey === "v5";/);
  assert.match(wizard, /const moved = elsewhere \? await causeV2ReadDraft\(ownerId, draftId, v2Contract\) : null;/, "a launch that failed there goes on as its copy");
  // Only that copy (saved here, not sent) replaces it: any other answer leaves the screen on the launch that was sent.
  assert.match(wizard, /moved\?\.ok && moved\.status !== "published" \? savedDraftForm\(moved\) : null;\s+if \(moved\?\.ok && form && !form\.routeKey\) \{/);
  assert.match(wizard, /\} else if \(!elsewhere\) setPendingPublish\(false\);/);
  assert.doesNotMatch(read("../app/create/page.tsx").split("\n").find(line => line.startsWith("export const metadata"))!, /staged|recurring/i);
  assert.doesNotMatch(read("../components/screens/RecurringCampaignScreen.tsx"), /\/create\?kind=recurring/);
});
