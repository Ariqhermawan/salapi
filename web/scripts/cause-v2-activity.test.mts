import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { causeV2ActivityDays, causeV2DonationRows, causeV2PayoutRows, causeV2UpdateMedia, causeV2UpdateRows } from "../lib/cause-v2-activity.ts";

const source = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");
const hash = (n: number) => n.toString(16).padStart(64, "0");
const owner = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const walletA = "GBNLHGO5OMUC32EQYVU5NQBS5MHTO63VJWZU7UJV4G2R3ZSSLMC47SAT";
const walletB = "GAKZLTZFGSSM372XUKW2ZIJ5GSHVVIW5BYZIKIXRW2BW4MM6TUI5536Y";
const creator = "GACDLQK73IU467WJDG62L56OPU7G7MW5O6YFJDMKOX44GTSVEKI5BMCY";
const storage = "https://fixture.supabase.co";

function donation(n: number, changes: Record<string, unknown> = {}, receipt: Record<string, unknown> = {}) {
  return { owner_id: owner(n), wallet_address: n % 2 ? walletA : walletB, campaign_id: "4", action: "donate", status: "confirmed",
    transaction_hash: hash(n), confirmed_at: `2026-12-0${n}T01:00:00.000Z`,
    receipt: { campaignId: "4", action: "donate", amountUsd: "10.00", grossStroops: "400000000", ...receipt }, ...changes };
}

test("donors are Anonymous unless that donation opted in and the username belongs to the donating wallet", () => {
  const operations = [donation(1), donation(2), donation(3), donation(4)];
  const displays = [
    { transaction_hash: hash(1), owner_id: owner(1), show_username: true },
    { transaction_hash: hash(2), owner_id: owner(2), show_username: false },
    // Opt-in row from another owner: ignored.
    { transaction_hash: hash(3), owner_id: owner(9), show_username: true },
    { transaction_hash: hash(4), owner_id: owner(4), show_username: true },
  ];
  const wallets = [
    { user_id: owner(1), public_key: walletA, username: "rina_p" },
    { user_id: owner(2), public_key: walletB, username: "ben" },
    { user_id: owner(9), public_key: walletA, username: "intruder" },
    // Owner 4's cached username is for another wallet than the one that donated: stays Anonymous.
    { user_id: owner(4), public_key: walletA, username: "stale_name" },
  ];
  const rows = causeV2DonationRows("4", operations, displays, wallets);
  assert.deepEqual(rows.map(row => [row.transactionHash, row.donor]),
    [[hash(4), null], [hash(3), null], [hash(2), null], [hash(1), "@rina_p"]]);
  assert.deepEqual(rows[3], { id: hash(1), transactionHash: hash(1), donor: "@rina_p", grossStroops: "400000000", amountUsd: "10.00",
    confirmedAt: "2026-12-01T01:00:00.000Z" });
  // Without any display rows everyone is Anonymous.
  assert.ok(causeV2DonationRows("4", operations, [], wallets).every(row => row.donor === null));
});

test("only confirmed donate operations for this cause with a verified gross amount are listed", () => {
  const rows = causeV2DonationRows("4", [
    donation(1),
    donation(2, { status: "pending" }),
    donation(3, { action: "rate" }),
    donation(4, { campaign_id: "5" }),
    donation(5, {}, { campaignId: "5" }),
    donation(6, {}, { grossStroops: "0" }),
    donation(7, {}, { grossStroops: "12.5" }),
    donation(8, { transaction_hash: "nope" }),
    donation(9, { confirmed_at: "not a date" }),
    donation(1),
    donation(6, {}, { amountUsd: "1e3", grossStroops: "123" }),
  ], [], []);
  assert.deepEqual(rows.map(row => row.transactionHash), [hash(6), hash(1)]);
  assert.equal(rows[0].amountUsd, null);
  assert.deepEqual(causeV2DonationRows("4", "not rows", null, undefined), []);
});

test("updates are listed only while published by the on-chain creator, with media from this store", () => {
  const update = (id: string, changes: Record<string, unknown> = {}) => ({ update_id: id, campaign_id: "4", author_wallet: creator,
    title: " Week one ", body: "Bought rice and medicine.\nPhotos below.", status: "published", created_at: "2026-12-02T03:00:00Z",
    media: [{ url: `${storage}/storage/v1/object/public/cause-campaign-v1-media/public/u/1.jpg`, type: "image" },
      { url: "https://elsewhere.test/a.jpg", type: "image" },
      { url: `${storage}/storage/v1/object/public/../private/x.jpg`, type: "image" },
      { url: `${storage}/storage/v1/object/public/b/2.mp4`, type: "video" },
      { url: `${storage}/storage/v1/object/public/b/3.gif`, type: "gif" }], ...changes });
  const id = (n: number) => `00000000-0000-4000-8000-00000000000${n}`;
  const rows = causeV2UpdateRows("4", creator, [
    update(id(1)),
    update(id(2), { author_wallet: walletA }),
    update(id(3), { status: "removed" }),
    update(id(4), { campaign_id: "5" }),
    update(id(5), { title: "  " }),
    update(id(6), { body: "x".repeat(2001) }),
    update("not-a-uuid"),
    update(id(7), { created_at: "2026-12-03T03:00:00Z", media: "nope" }),
  ], storage);
  assert.deepEqual(rows.map(row => row.id), [id(7), id(1)]);
  assert.equal(rows[1].title, "Week one");
  assert.deepEqual(rows[1].media, [
    { url: `${storage}/storage/v1/object/public/cause-campaign-v1-media/public/u/1.jpg`, type: "image" },
    { url: `${storage}/storage/v1/object/public/b/2.mp4`, type: "video" }]);
  assert.deepEqual(rows[0].media, []);
  assert.deepEqual(causeV2UpdateMedia([{ url: `${storage}/storage/v1/object/public/a.jpg`, type: "image" }], ""), []);
});

test("donations group under the day the viewer reads them in", () => {
  const rows = [{ confirmedAt: "2026-12-01T20:00:00.000Z" }, { confirmedAt: "2026-12-01T17:30:00.000Z" }, { confirmedAt: "2026-12-01T10:00:00.000Z" }];
  const jakarta = (iso: string) => new Date(iso).toLocaleDateString("en-GB", { timeZone: "Asia/Jakarta" });
  // 20:00 and 17:30 UTC are already 2 Dec in Jakarta; 10:00 UTC is still 1 Dec.
  assert.deepEqual(causeV2ActivityDays(rows, jakarta).map(day => [day.day, day.rows.length]), [["02/12/2026", 2], ["01/12/2026", 1]]);
});

test("the migration is additive, service-role only, and the opt-in is written only for an explicit true", () => {
  const migration = source("../supabase/migrations/20261203110000_cause_v2_activity.sql");
  assert.doesNotMatch(migration, /\b(drop table|drop column|delete from|truncate|update public\.|alter column)\b/i);
  for (const table of ["cause_v2_donor_display", "cause_v2_updates"]) {
    assert.match(migration, new RegExp(`create table if not exists public\\.${table} \\(`));
    assert.match(migration, new RegExp(`alter table public\\.${table} enable row level security;`));
    assert.match(migration, new RegExp(`revoke all on public\\.${table} from public, anon, authenticated;`));
    assert.match(migration, new RegExp(`create policy "${table}_no_client_access" on public\\.${table} as restrictive\\nfor all to anon, authenticated using \\(false\\) with check \\(false\\);`));
  }
  assert.match(migration, /show_username boolean not null default false/);
  assert.match(migration, /references public\.cause_campaign_v2_operations \(contract_id, transaction_hash\) on delete cascade/);

  const action = source("../app/cause-v2-actions.ts");
  assert.match(action, /export async function causeV2ConfirmDonation\(intentId: string, showUsernameValue: unknown = false\) \{\n\s+let sent = "";\n\s+try \{\n\s+const showUsername = showUsernameValue === true;/);
  // Recorded after the operation row exists and before the transfer, for the intent's own owner.
  const save = action.indexOf("action: \"donate\", transactionHash: hash");
  const record = action.indexOf("await recordCauseV2DonorDisplay({ ownerId: intent.ownerId, contractId, campaignId: campaign.id, transactionHash: hash, showUsername });");
  const submit = action.indexOf("const result = await submitPreparedContractCallAs(signer.secret, intent.transactionXdr, expected);", save);
  assert.ok(save > 0 && record > save && submit > record);
  const server = source("../lib/server/causeV2Activity.ts");
  assert.match(server, /export async function recordCauseV2DonorDisplay[\s\S]+catch \{ return false; \}/);
  assert.match(server, /\.eq\("action", "donate"\)\.eq\("status", "confirmed"\)/);
  assert.match(server, /causeV2UpdateRows\(campaign\.id, campaign\.config\.creator, data, storageOrigin\(\)\)/);

  // A payout is linked to its own transaction only from a confirmed operation whose receipt names this cause.
  const paid = (over: object = {}, receipt: object = {}) => ({ campaign_id: "4", action: "release", status: "confirmed", transaction_hash: "a".repeat(64),
    receipt: { campaignId: "4", action: "release", stageIndex: 0, amountStroops: "5", ...receipt }, ...over });
  assert.deepEqual(causeV2PayoutRows("4", [paid(), paid({ action: "claim_fee", transaction_hash: "b".repeat(64) }, { action: "claim_fee" })]),
    [{ action: "release", stageIndex: 0, transactionHash: "a".repeat(64) }, { action: "claim_fee", stageIndex: 0, transactionHash: "b".repeat(64) }]);
  assert.deepEqual(causeV2PayoutRows("4", [paid({ status: "pending" }), paid({ campaign_id: "5" }), paid({}, { campaignId: "5" }), paid({ action: "donate" }, { action: "donate" }),
    paid({ transaction_hash: "javascript:alert(1)" }), paid({}, { stageIndex: "0" }), paid({ action: "claim_fee" }), null]), []);
  assert.deepEqual(causeV2PayoutRows("4", null), []);
  assert.match(server, /\.in\("action", \["release", "claim_fee"\]\)/);

  const review = source("../components/screens/CauseV2DonationScreen.tsx");
  // "Donate anonymously" (owner decision, 7 Dec 2026): unticked by default, and the name is sent only with a username.
  assert.match(review, /const \[anonymous, setAnonymous\] = useState\(kept \? kept\.anonymous === "1" : search\?\.get\("anon"\) === "1"\);/);
  assert.match(review, /const showName = !anonymous && !!handle;/);
  // Read once, at the Donate tap (K2), so the tip that follows the donation shows the donor the same way.
  assert.match(review, /tipShowName\.current = showName;/);
  assert.match(review, /causeV2ConfirmDonation\(prepared\.intentId, tipShowName\.current\)/);
  assert.match(review, /disabled=\{!handle \|\| busy \|\| handlePending\}/);
  const feed = source("../components/cause/CauseActivityFeed.tsx");
  assert.match(feed, /\{row\.donor \?\? t\("Anonymous"\)\}/);
  assert.match(source("../app/cause/[id]/page.tsx"), /publicCauseV2Activity\(result\.contractId, result\.campaign\)/);
});
