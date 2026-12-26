import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { appRequire } from "./app-require.ts";
import { causeDeploymentsStub } from "./cause-deployments-stub.mts";
import { ORGANIZER_ACTIVITY_LIMIT, causeV5ActivityItems, organizerActivityItems, type OrganizerActivityItem } from "../lib/organizer-activity.ts";
import type { OrganizerCause } from "../lib/cause-organizer.ts";

const wallet = "G" + "A".repeat(55), other = "G" + "B".repeat(55);
const v2 = "C" + "2".repeat(55), v3 = "C" + "3".repeat(55), stranger = "C" + "9".repeat(55);
const hash = (n: number) => n.toString(16).padStart(64, "0");
const origin = "https://store.example";
const cause = (version: OrganizerCause["version"], id: string, createdAt: string, extra: Partial<OrganizerCause> = {}) => ({
  version, id, title: `Cause ${version}-${id}`, category: "Health", location: "", coverSrc: "", createdAt, state: "Funding", paused: false,
  total: "0", netTotal: "0", goal: "0", fundingDeadline: "0", donorCount: 0, goalUsdCents: null, proofDocumented: false, ratings: { count: 0, sum: 0 },
  asset: version === "v3" ? "USDC" : "XLM", stageFunded: ["400000000", "0"], ...extra,
}) as OrganizerCause;
const causes = [cause("v2", "5", "1765000000"), cause("v3", "7", "1765100000"), cause("v1", "3", "1764000000")];
const contracts = new Map<string, OrganizerCause["version"]>([[v2, "v2"], [v3, "v3"]]);
const update = (id: string, extra: Record<string, unknown> = {}) => ({ update_id: id, contract_id: v3, campaign_id: "7", author_wallet: wallet,
  title: "Water tank installed", body: "40 families draw water.", media: [{ url: `${origin}/storage/v1/object/public/u/a.jpg`, type: "image" }],
  status: "published", created_at: "2026-12-12T09:00:00Z", ...extra });
const operation = (n: number, extra: Record<string, unknown> = {}) => ({ contract_id: v2, campaign_id: "5", wallet_address: wallet, action: "release",
  status: "confirmed", transaction_hash: hash(n), receipt: { campaignId: "5", stageIndex: 0 }, confirmed_at: "2026-12-10T09:00:00Z", ...extra });

test("the Organizer feed: the organizer's own updates, proofs and payouts on their verified causes, and when each cause started", () => {
  const items = organizerActivityItems({ wallet, causes, contracts, storageOrigin: origin,
    updates: [
      update("11111111-1111-4111-8111-111111111111"),
      update("22222222-2222-4222-8222-222222222222", { author_wallet: other }), // someone else's words
      update("33333333-3333-4333-8333-333333333333", { contract_id: stranger }), // not a pinned deployment
      update("44444444-4444-4444-8444-444444444444", { campaign_id: "8" }), // not one of this organizer's causes
      update("55555555-5555-4555-8555-555555555555", { status: "removed" }),
    ],
    operations: [
      operation(1),
      operation(2, { action: "submit_proof", confirmed_at: "2026-12-11T09:00:00Z" }),
      operation(3, { wallet_address: other }), // signed by another wallet
      operation(4, { status: "submitted" }),
      operation(5, { transaction_hash: "not-a-hash" }),
      operation(6, { receipt: { campaignId: "5", stageIndex: 5 } }), // no such stage
      operation(7, { receipt: { campaignId: "5", stageIndex: 1 } }), // a stage that moved nothing
      operation(8, { receipt: { campaignId: "6", stageIndex: 0 } }), // receipt names another cause
      operation(9, { action: "donate" }),
    ],
  });
  assert.deepEqual(items.map(item => [item.kind, item.at.slice(0, 10), item.cause.version + "-" + item.cause.id]), [
    ["update", "2026-12-12", "v3-7"], ["proof", "2026-12-11", "v2-5"], ["release", "2026-12-10", "v2-5"],
    ["started", "2025-12-07", "v3-7"], ["started", "2025-12-06", "v2-5"], ["started", "2025-11-24", "v1-3"],
  ]);
  const [shown, proof, payout] = items;
  assert.equal(shown.title, "Water tank installed");
  assert.equal(shown.media?.length, 1);
  assert.equal(shown.cause.asset, "USDC");
  assert.deepEqual([proof.stage, proof.transactionHash, proof.amountUnits], [1, hash(2), undefined]);
  // A payout reads the stage's on-chain funded amount, as the cause page counts released money.
  assert.deepEqual([payout.stage, payout.amountUnits, payout.transactionHash], [1, "400000000", hash(1)]);
});

test("the feed is newest first and bounded, and unreadable rows add nothing", () => {
  const many = Array.from({ length: 30 }, (_, n) => operation(100 + n, { confirmed_at: new Date(Date.UTC(2026, 11, 1, n)).toISOString() }));
  const items = organizerActivityItems({ wallet, causes, contracts, storageOrigin: origin, updates: null, operations: many });
  assert.equal(items.length, ORGANIZER_ACTIVITY_LIMIT);
  assert.ok(items.every((item, index) => index === 0 || items[index - 1].at >= item.at));
  assert.deepEqual(organizerActivityItems({ wallet, causes: [], contracts, storageOrigin: origin, updates: "x", operations: [null, 1] }), []);
});

test("the profile reads the feed for its own scope only, and the read is the organizer's wallet on Cause v2-WASM deployments", () => {
  const server = readFileSync(new URL("../lib/server/organizerActivity.ts", import.meta.url), "utf8");
  assert.match(server, /\.eq\("author_wallet", wallet\)\.eq\("status", "published"\)\.in\("contract_id", ids\)/);
  assert.match(server, /\.eq\("wallet_address", wallet\)\.eq\("status", "confirmed"\)\.in\("action", \["submit_proof", "release"\]\)\.in\("contract_id", ids\)/);
  const organizer = readFileSync(new URL("../lib/server/causeOrganizer.ts", import.meta.url), "utf8");
  assert.match(organizer, /if \(scope !== "profile"\) return base;/);
  assert.match(organizer, /readOrganizerActivity\(wallet, result\.profile\.causes\)/);
  // A failed read (null) is never kept at the edge, so the feed's Retry reads again.
  const route = readFileSync(new URL("../app/api/public/cause-organizers/[wallet]/route.ts", import.meta.url), "utf8");
  assert.match(route, /profile && !profile\.degraded && \(scope !== "profile" \|\| profile\.activity !== null\) \? edge : headers/);
});

test("the web organizer page lists the organizer's updates in its own tab and leaves the dock room to the shell", () => {
  const screen = readFileSync(new URL("../components/screens/OrganizerProfileScreen.tsx", import.meta.url), "utf8");
  const css = readFileSync(new URL("../components/screens/OrganizerProfileScreen.module.css", import.meta.url), "utf8");
  // Updates is a web-only tab beside Running, fed by the profile's own feed (no new read).
  assert.match(screen, /const webTabs = \[tabs\[0\], \{ key: "updates", label: "Updates" \}, \.\.\.tabs\.slice\(1\)\] as const;/);
  assert.match(screen, /profile\?\.activity\?\.filter\(item => item\.kind === "update"\)/);
  assert.match(screen, /data-web-only=\{key === "updates" \? "" : undefined\}/);
  // Rows open the cause page, not Quick donate.
  assert.match(screen, /className=\{styles\.updates\} data-full-story=""/);
  // The shell already keeps 104 px for the dock; the screen adds none, so a page that fits never scrolls.
  assert.match(css, /\.screen\[data-web-profile\] \{[^}]*padding: 24px 0 0; \}/);
  // Its title is in the shared web header (option A): one column, one 48 px title, Back in the gutter from 1416 px.
  assert.match(css, /\.screen\[data-web-profile\] \{[^}]*width: var\(--web-col\)/);
  assert.match(css, /@media \(min-width: 1416px\) and \(pointer: fine\) \{[\s\S]*?> header > button \{ position: absolute; top: 8px; left: -52px; \}/);
});

const books = { id: "7", title: "Books for Barangay Malaya" };
const paid = { index: 0, grossUnits: "153061225", arriveUnits: "150000000", forwarded: true, vaultUnits: "1530612", salapiUnits: "1530613", organizerUnits: "0", note: "Books, first batch", at: Date.UTC(2026, 11, 20), hash: hash(1) };

test("Cause v5 in the feeds: every withdrawal with its date, amount and note, and every proof, with no stage", () => {
  const about = { version: "v5", asset: "USDC", ...books };
  assert.deepEqual(causeV5ActivityItems(books, { withdrawals: [{ ...paid, index: 1, forwarded: false, hash: hash(2) }, paid], proofs: [{ index: 0, at: Date.UTC(2026, 11, 21), photos: ["/a.webp"] }] }), [
    { id: "release:v5-7:1", kind: "release", at: "2026-12-20T00:00:00.000Z", cause: about, amountUnits: "150000000", note: "Books, first batch", underway: true, transactionHash: hash(2) },
    { id: "release:v5-7:0", kind: "release", at: "2026-12-20T00:00:00.000Z", cause: about, amountUnits: "150000000", note: "Books, first batch", transactionHash: hash(1) },
    { id: "proof:v5-7:0", kind: "proof", at: "2026-12-21T00:00:00.000Z", cause: about },
  ]);
  const [stopped] = causeV5ActivityItems(books, { withdrawals: [{ ...paid, forwarded: false, stopped: true }], proofs: [] });
  assert.deepEqual([stopped.underway, stopped.returned], [undefined, true], "money of a stopped cause is not on its way to the organizer");
});

test("the organizer's feed puts Cause v5 beside the earlier causes, and one that could not be read is never a shorter feed", async () => {
  const asked: string[] = [];
  let answer: () => Promise<OrganizerActivityItem[]> = async () => causeV5ActivityItems(books, { withdrawals: [paid], proofs: [] });
  const { readOrganizerActivity } = appRequire({ stubs: {
    "@/lib/local-preview": { isLocalPreview: false },
    "@/lib/server/causeDeployments": causeDeploymentsStub({ v2, v5: "CV5" }),
    "@/lib/server/causeCampaignV5": { readCauseV5: async (id: bigint) => { asked.push(`v5-${id}`); return { contractId: "CV5", campaign: { id } }; } },
    "@/lib/server/causeV5News": { causeV5Activity: async () => answer() },
    "@/lib/supabase/env": { SUPABASE_URL: origin, supabaseAdminConfigured: () => true },
    "@/lib/supabase/admin": { createSupabaseAdmin: () => ({ from: (table: string) => {
      asked.push(table);
      const query: Record<string, unknown> = new Proxy({}, { get: (_, key) => key === "then" ? (done: (value: unknown) => void) => done({ data: [], error: null }) : () => query });
      return query;
    } }) },
  } })<typeof import("../lib/server/organizerActivity.ts")>("@/lib/server/organizerActivity");
  const v5 = cause("v5", "7", "1765200000");
  assert.deepEqual((await readOrganizerActivity(wallet, [v5]))?.map(item => item.id), ["release:v5-7:0", "started:v5-7"]);
  assert.deepEqual(asked, ["v5-7"], "someone with only Cause v5 costs no read of the earlier tables");
  assert.deepEqual((await readOrganizerActivity(wallet, [v5, causes[0]]))?.map(item => item.id), ["release:v5-7:0", "started:v5-7", "started:v2-5"]);
  answer = async () => { throw new Error("Stellar did not answer"); };
  assert.equal(await readOrganizerActivity(wallet, [v5, causes[0]]), null);
});

test("a cause with open refunds is a finished one on its organizer's profile, whichever contract it is on", () => {
  const nowSeconds = "1800000000", handle = "readers_club";
  const base = { category: "Education", location: "Jakarta, ID", coverSrc: "/cover.jpg", createdAt: "1799991000", paused: false, goal: "100000000",
    goalUsdCents: 2_500, total: "30000000", netTotal: "30000000", fundingDeadline: "1799992000", donorCount: 5, proofDocumented: false, ratings: { count: 0, sum: 0 } };
  const refunding = ["v1", "v2", "v3", "v4", "v5"].map((version, index) => ({ ...base, id: String(index + 1), version, title: `Refunding ${version}`, state: "Refundable" }));
  const causes = [...refunding, { ...base, id: "9", version: "v5", title: "Still open", state: "Funding", fundingDeadline: "1800086400" },
    { ...base, id: "8", version: "v4", title: "Waits for proof", state: "AwaitingProof" }];
  let tab = "";
  const screen = appRequire({ stubs: {
    "next/navigation": { useRouter: () => ({ push() {}, replace() {} }), usePathname: () => `/organizer/${handle}`, useSearchParams: () => new URLSearchParams(tab ? { tab } : {}) },
    "@/components/I18nProvider": { useT: () => ({ locale: "en", t: (key: string) => key }) },
    "@/components/MarketPricesProvider": { useMarketPrices: () => ({ prices: null }) },
    "@/lib/ui/usePublicCauseOrganizer": { usePublicCauseOrganizer: () => ({ handle, rating: null, photoUrl: null, profile: { partial: false, now: nowSeconds, causes, reviews: [], activity: [] } }) },
  } })<typeof import("../components/screens/OrganizerProfileScreen.tsx")>("@/components/screens/OrganizerProfileScreen");
  const html = () => renderToStaticMarkup(createElement(screen.default, { handle, address: "G" + "A".repeat(55) }));
  const running = html();
  tab = "completed";
  const completed = html();
  assert.deepEqual(running.match(/(?:Running|Completed) · \d+(?=")/g), ["Running · 2", "Completed · 5"]);
  for (const { title } of refunding) {
    assert.ok(completed.includes(title), `${title} is under Completed`);
    assert.ok(!running.includes(title), `${title} is not work being supported now`);
  }
  for (const title of ["Still open", "Waits for proof"]) assert.ok(running.includes(title) && !completed.includes(title), title);
  // The oldest contract has no state of its own for it: the review time is over without two approvals.
  const oldest = { id: "3", title: "Oldest", state: "Funding", total: "20000000", escrow: "20000000", proofHash: null, proofUrl: "", approvals: [],
    config: { creator: "G", beneficiary: "G", token: "C", creator_cut_bps: 0, funding_deadline: "1799990000", review_deadline: "1799995000", approvers: [] } };
  const card = (campaign: typeof oldest) => { const { card: { status }, finished } = screen.legacyCard(campaign as never, handle, nowSeconds, null); return [status, finished]; };
  assert.deepEqual(card(oldest), ["Refunds open", true]);
  assert.deepEqual(card({ ...oldest, config: { ...oldest.config, review_deadline: "1800086400" } }), ["Awaiting proof", false]);
});
