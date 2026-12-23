import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { appRequire } from "./app-require.ts";
import * as youCauses from "../lib/you-causes.ts";
import { givingSummary, storedGift, storedTip } from "../lib/you-profile.ts";
import { YOU_COPY, youCopy } from "../lib/i18n/you-profile.ts";
import { causeDone, newsTime, publicSupports, supportedCauses, youCauseRoutes } from "../lib/you-causes.ts";

const USDC = "CUSDC", XLM = "CXLM";
const routeOf = (contract: string) => contract === USDC ? { asset: "USDC" as const, key: "v3" as const }
  : contract === XLM ? { asset: "XLM" as const, key: "v2" as const } : null;
const row = (over: Record<string, unknown> = {}) => ({ contract_id: USDC, campaign_id: "12", amount_stroops: "10000000",
  receipt: { grossStroops: "20000000" }, confirmed_at: "2026-12-10T03:00:00.000Z", ...over });

test("a stored donate row becomes a gift: gross from the receipt, route from the deployment", () => {
  assert.deepEqual(storedGift(row(), routeOf), { route: "v3-12", asset: "USDC", units: "20000000", at: "2026-12-10T03:00:00.000Z" });
  assert.equal(storedGift(row({ receipt: null }), routeOf)?.units, "10000000", "no receipt: the column");
  assert.equal(storedGift(row({ contract_id: XLM }), routeOf)?.route, "v2-12");
});

test("anything that does not check out is dropped, never guessed", () => {
  for (const bad of [row({ contract_id: "COTHER" }), row({ campaign_id: "x" }), row({ confirmed_at: "soon" }),
    row({ receipt: {}, amount_stroops: "0" }), row({ receipt: {}, amount_stroops: null }), null, "row"])
    assert.equal(storedGift(bad, routeOf), null, JSON.stringify(bad));
  assert.equal(storedTip({ asset: "EUR", amount_units: "1", confirmed_at: "2026-12-10T03:00:00Z" }), null);
  assert.deepEqual(storedTip({ asset: "USDC", amount_units: "5000000", confirmed_at: "2026-12-10T03:00:00Z" }),
    { asset: "USDC", units: "5000000", at: "2026-12-10T03:00:00Z" });
});

test("totals: USDC and XLM apart, this month in the reader's month, causes counted once, tips in USDC", () => {
  const gifts = [
    { route: "v3-1", asset: "USDC" as const, units: "865000000", at: "2026-09-20T10:00:00.000Z" },
    { route: "v3-1", asset: "USDC" as const, units: "120000000", at: "2026-12-02T10:00:00.000Z" },
    { route: "v2-4", asset: "XLM" as const, units: "50000000", at: "2026-12-03T10:00:00.000Z" },
  ];
  const tips = [{ asset: "USDC" as const, units: "30000000", at: "2026-12-05T10:00:00.000Z" }, { asset: "XLM" as const, units: "9", at: "2026-12-05T10:00:00.000Z" }];
  assert.deepEqual(givingSummary(gifts, tips, new Date("2026-12-14T12:00:00")), {
    usdcUnits: "985000000", xlmStroops: "50000000", causes: 2, since: "2026-09-20T10:00:00.000Z", monthUsdcUnits: "120000000", tipsUsdcUnits: "30000000",
  });
  assert.deepEqual(givingSummary([], [], new Date()), { usdcUnits: "0", xlmStroops: "0", causes: 0, since: null, monthUsdcUnits: "0", tipsUsdcUnits: "0" });
});

test("every You profile phrase is translated (only proper names stay English)", () => {
  const shared = new Set(["Stellar Testnet", "Followers", "Public view", "Update", "Payout"]);
  for (const [phrase, row] of Object.entries(YOU_COPY)) {
    assert.equal(row.length, 3, phrase);
    row.forEach((text, index) => {
      assert.ok(text.trim(), `${phrase} [${index}]`);
      if (!shared.has(phrase)) assert.notEqual(text, phrase, `${["tl", "id", "vi"][index]}: ${phrase}`);
      for (const hole of phrase.match(/\{\w+\}/g) ?? []) assert.ok(text.includes(hole), `${phrase} [${index}] keeps ${hole}`);
    });
  }
});

test("You is a profile: header, compact card, counts and Your giving; the rows stay at /settings and in the panel", () => {
  const page = readFileSync(new URL("../app/you/page.tsx", import.meta.url), "utf8");
  const settings = readFileSync(new URL("../app/settings/page.tsx", import.meta.url), "utf8");
  const screen = readFileSync(new URL("../components/screens/SettingsScreen.tsx", import.meta.url), "utf8");
  const panel = readFileSync(new URL("../components/SettingsPanel.tsx", import.meta.url), "utf8");
  assert.match(page, /<SettingsScreen view="profile" header=\{<YouHeader \/>\} \/>/);
  assert.match(settings, /<SettingsScreen \/>/, "/settings keeps every row");
  assert.match(panel, /<SettingsScreen inPanel \/>/, "the panel keeps every row");
  assert.match(screen, /\{profileView \? null : <>\n\s+\{\/\* Salapi app first/, "the profile view draws no settings rows");
  assert.match(screen, /profileView && accountRows \? <YouProfileExtras/);
  assert.match(screen, /profileView && accountRows \? <YouSocials/, "socials sit beside the photo (compact card)");
  assert.match(screen, /profileView && accountRows \? <YourGiving/);
  // The screen never imports the panel (the panel shows the screen): the header that opens it is its own module.
  assert.doesNotMatch(screen, /SettingsPanel/);
  const header = readFileSync(new URL("../components/YouHeader.tsx", import.meta.url), "utf8");
  assert.match(header, /<SettingsPanel open=\{open\}/);
});

test("public giving is off unless the owner turned it on, and the switch asks before it goes public", () => {
  const server = readFileSync(new URL("../lib/server/youProfile.ts", import.meta.url), "utf8");
  const ui = readFileSync(new URL("../components/YouProfile.tsx", import.meta.url), "utf8");
  assert.match(server, /if \(user\.app_metadata\?\.salapi_show_giving !== true\) return null;/);
  assert.match(server, /showGiving: user\.app_metadata\?\.salapi_show_giving === true/);
  assert.match(server, /if \(!user \|\| user\.id !== expectedOwner/, "only the signed-in owner can change it");
  assert.match(ui, /onClick=\{\(\) => showGiving \? void save\(false\) : setAsking\(true\)\}/, "on asks first (Y3); off does not");
});

test("Supported: one row per cause, newest gift first, dated by its first gift", () => {
  const gift = (route: string, at: string, units = "10000000", asset: "USDC" | "XLM" = "USDC") => ({ route, asset, units, at });
  assert.deepEqual(supportedCauses([gift("v3-1", "2026-09-01T00:00:00.000Z"), gift("v3-2", "2026-10-01T00:00:00.000Z"),
    gift("v3-1", "2026-12-01T00:00:00.000Z", "25000000"), gift("v2-9", "2026-08-01T00:00:00.000Z", "50000000", "XLM")]), [
    { route: "v3-1", firstAt: "2026-09-01T00:00:00.000Z", asset: "USDC", units: "35000000" },
    { route: "v3-2", firstAt: "2026-10-01T00:00:00.000Z", asset: "USDC", units: "10000000" },
    { route: "v2-9", firstAt: "2026-08-01T00:00:00.000Z", asset: "XLM", units: "50000000" }]);
});

test("Supported rows show the owner what they gave to each cause; the public profile still names cause and month only", () => {
  const tabs = readFileSync(new URL("../components/YouTabs.tsx", import.meta.url), "utf8");
  assert.match(tabs, /const given = row\.asset === "USDC" \? formatUsdcList\(row\.units\) : formatXlmList\(row\.units\);/);
  assert.match(tabs, /sub: <><b className=\{styles\.given\}>\{given\}<\/b> · \{monthOf\(row\.firstAt, locale\)\}/);
  assert.deepEqual(publicSupports([{ route: "v3-1", asset: "USDC", units: "990000000", at: "2026-12-01T00:00:00.000Z" }], ["v3-1"]),
    [{ route: "v3-1", month: "2026-12" }], "no amount ever reaches the public profile");
});

test("the tabs read only checked routes, at most 12 of each list", () => {
  assert.deepEqual(youCauseRoutes({ supported: ["v3-1", "v2-9"], saved: ["12", "v3-4"] }), { supported: ["v3-1", "v2-9"], saved: ["12", "v3-4"] });
  for (const bad of [null, [], { supported: ["12"], saved: [] }, { supported: ["v1-3"], saved: [] }, { supported: ["v3-1", "v3-1"], saved: [] },
    { supported: [], saved: ["v3-0"] }, { supported: Array.from({ length: 13 }, (_, i) => `v3-${i + 1}`), saved: [] }, { supported: [], saved: ["v3-1;"] }])
    assert.equal(youCauseRoutes(bad), null, JSON.stringify(bad));
});

test("a news card names the exact local day and clock, then how long ago while fresh", () => {
  const now = Date.parse("2026-12-14T10:00:00.000Z"), zone = "Asia/Jakarta"; // 17:00 WIB
  assert.equal(newsTime("2026-12-14T08:00:00.000Z", now, "en", zone), "Today, 15:00 · 2 hours ago");
  assert.equal(newsTime("2026-12-14T09:58:00.000Z", now, "en", zone), "Today, 16:58 · 2 minutes ago");
  assert.equal(newsTime("2026-12-13T12:40:00.000Z", now, "en", zone), "Yesterday, 19:40");
  assert.equal(newsTime("2026-12-11T09:05:00.000Z", now, "en", zone), "11 Dec, 16:05 · 3 days ago");
  assert.equal(newsTime("2026-11-02T01:00:00.000Z", now, "en", zone), "2 Nov, 08:00");
  assert.match(newsTime("2026-12-14T08:00:00.000Z", now, "id", zone), /^Hari ini, 15\.00 · 2 jam yang lalu$/);
  assert.equal(newsTime("soon", now, "en", zone), "");
});

test("News is read only for You's profile view, from the causes the account gave to", () => {
  const actions = readFileSync(new URL("../app/you-read-actions.ts", import.meta.url), "utf8");
  const screen = readFileSync(new URL("../components/screens/SettingsScreen.tsx", import.meta.url), "utf8");
  assert.match(actions, /tabs: wantTabs \? youTabs\(profile, savedList, organized\(counts, address\)\)/);
  assert.match(actions, /supportedCauses\(read\.gifts\)\.slice\(0, YOU_TAB_CAUSES\)/);
  assert.match(screen, /youOverview\(\{ tabs: profileView \}\)/);
  assert.match(screen, /profileView && signedIn \? <YouTabs/);
});

test("the earlier XLM line names the unit once (formatXlmList already writes it)", () => {
  const ui = readFileSync(new URL("../components/YouProfile.tsx", import.meta.url), "utf8");
  assert.match(ui, /c\("Plus \{amount\} from earlier causes", \{ amount: formatXlmList\(xlm\) \}\)/);
  for (const text of YOU_COPY["Plus {amount} from earlier causes"]) assert.doesNotMatch(text, /XLM/);
});

test("shown causes: only checked v2/v3 routes, unique, at most 12; the public side names month and route, never an amount", async () => {
  const { shownCauseRoutes, publicSupports } = await import("../lib/you-causes.ts");
  assert.deepEqual(shownCauseRoutes(["v3-1", "v3-1", "12", "v2-0", "v2-4", 7]), ["v3-1", "v2-4"]);
  assert.deepEqual(shownCauseRoutes("v3-1"), []);
  assert.equal(shownCauseRoutes(Array.from({ length: 20 }, (_, i) => `v3-${i + 1}`)).length, 12);
  const gift = (route: string, at: string) => ({ route, asset: "USDC" as const, units: "990000000", at });
  const gifts = [gift("v3-1", "2026-12-10T03:00:00+00:00"), gift("v3-1", "2026-09-30T23:30:00+00:00"), gift("v3-2", "2026-11-02T01:00:00+00:00")];
  assert.deepEqual(publicSupports(gifts, ["v3-1", "v3-9"]), [{ route: "v3-1", month: "2026-09" }], "never a cause it did not give to");
  assert.deepEqual(publicSupports(gifts, []), []);
});

test("a cause goes on the profile only when the signed-in owner gave to it, and only the owner can switch it", () => {
  const server = readFileSync(new URL("../lib/server/youProfile.ts", import.meta.url), "utf8");
  assert.match(server, /if \(!user \|\| user\.id !== expectedOwner \|\| !supabaseAdminConfigured\(\)\) return \{ ok: false \};\n    const admin/);
  assert.match(server, /checked\.length !== routes\.length\) return \{ ok: false \};/, "every route checked, none dropped quietly");
  assert.match(server, /const next = nextShownCauses\(current, checked, on, on \? await ownerGifts\(admin, user\.id\) : null\);\n    if \(!next\) return \{ ok: false \};/);
  assert.match(server, /app_metadata: \{ salapi_shown_causes: next \}/);
  // The public page lists only what its owner switched on, intersected with the confirmed gifts.
  assert.match(server, /return gifts \? publicSupports\(gifts, shown\) : null;/);
  const page = readFileSync(new URL("../components/screens/OrganizerProfileScreen.tsx", import.meta.url), "utf8");
  assert.match(page, /<PublicSupports handle=\{handle\} supports=\{preview \? \[\] : organizer\?\.supports\}/);
  assert.match(page, /asPublic && !\(follow\?\.ok && follow\.viewer !== "self"\)/);
});

test("switching causes: on only for causes it gave to, kept among the 12 the tab lists, newest gift first; off needs no read", async () => {
  const { nextShownCauses } = await import("../lib/you-causes.ts");
  const gift = (route: string, at: string) => ({ route, asset: "USDC" as const, units: "10000000", at });
  const gifts = Array.from({ length: 14 }, (_, i) => gift(`v3-${i + 1}`, new Date(Date.UTC(2026, 11, 14 - i)).toISOString()));
  assert.deepEqual(nextShownCauses(["v3-2"], ["v3-1", "v3-3"], true, gifts), ["v3-1", "v3-2", "v3-3"], "Show all keeps the newest-first order");
  assert.equal(nextShownCauses([], ["v3-1", "v3-99"], true, gifts), null, "never a cause it did not give to");
  assert.equal(nextShownCauses([], ["v3-1"], true, null), null, "on needs the gifts");
  assert.deepEqual(nextShownCauses(["v3-1", "v3-2", "v3-3"], ["v3-1", "v3-3"], false, null), ["v3-2"]);
  assert.deepEqual(nextShownCauses(["v3-14"], ["v3-1"], true, gifts), ["v3-1"], "a cause past the 12 listed drops out instead of stranding a switch");
  const all = gifts.map(item => item.route);
  assert.equal(nextShownCauses([], all.slice(0, 12), true, gifts)?.length, 12);
});

test("Supported has a Show all switch: on when every listed row is, one tap for all, put back if the server says no", () => {
  const tabs = readFileSync(new URL("../components/YouTabs.tsx", import.meta.url), "utf8");
  assert.match(tabs, /const head = rows\.length > 1 \?/);
  assert.match(tabs, /onClick=\{event => void switchShown\(routes, !allOn, "all", event\.currentTarget\)\} data-testid="you-shown-all"/);
  assert.match(tabs, /else \{ onShown\(shown\); toast\(c\("Could not save\. Try again\."\)\); \}/);
  assert.match(tabs, /\(supported \?\? \[\]\)\.slice\(0, YOU_TAB_CAUSES\)/, "Show all never sends more than the 12 the tab lists");
  // React Bits ClickSpark, ported: a burst only when a switch turns on, never on reduced motion.
  assert.match(tabs, /if \(on\) sparkAt\(control\);/);
  const spark = readFileSync(new URL("../components/ui/react-bits/spark.ts", import.meta.url), "utf8");
  assert.match(spark, /prefers-reduced-motion: reduce/);
  assert.match(readFileSync(new URL("../components/ui/react-bits/LICENSE.md", import.meta.url), "utf8"), /MIT \+ Commons Clause/);
});

test("an empty, loading or unread You tab is one line under the tabs, so You keeps to one screen (owner, 14 Dec 2026)", () => {
  // News empty scrolled You 74 px at 390 x 788 (the landing handset): the title, lead and padded note sat below the fold.
  const tabs = readFileSync(new URL("../components/YouTabs.tsx", import.meta.url), "utf8");
  assert.match(tabs, /panel = loading \? brief\(null\) : !items \? brief\("News couldn't be loaded right now\."\) : !items\.length \? brief\("No news yet\./);
  assert.match(tabs, /panel = loading \? brief\(null\) : !read \|\| !supported \? brief\("These causes couldn't be loaded right now\."\) : !supported\.length \? brief\("No causes yet\./);
  assert.match(tabs, /panel = loading \? brief\(null\) : !saved \? brief\("These causes couldn't be loaded right now\."\) : !saved\.length \? brief\("Nothing saved yet\./);
  assert.match(readFileSync(new URL("../components/YouTabs.module.css", import.meta.url), "utf8"), /\.brief \{ margin: 0;/);
});

test("Supported says 'most recent' only at the cap, and counts causes it could not read apart (legacy v2 rows)", () => {
  const tabs = readFileSync(new URL("../components/YouTabs.tsx", import.meta.url), "utf8");
  assert.match(tabs, /supported\.length > YOU_TAB_CAUSES \? <p className=\{styles\.note\}>\{c\("Showing your \{count\} most recent\.", \{ count: YOU_TAB_CAUSES \}\)/);
  assert.match(tabs, /c\("\{count\} earlier causes can't be shown here\."/);
  assert.doesNotMatch(tabs, /most recent\.", \{ count: rows\.length \}/);
});

test("the organizer route sends the giving totals and shown causes the profile scope reads (they never reached the page)", () => {
  const route = readFileSync(new URL("../app/api/public/cause-organizers/[wallet]/route.ts", import.meta.url), "utf8");
  assert.match(route, /giving = null, supports = null, following = null, joined = null \}/);
  assert.match(route, /scope === "profile" \? \{ handle, rating, profile, photoUrl, socials, giving, supports, following, joined \} : \{ handle, rating, photoUrl \}/);
  const server = readFileSync(new URL("../lib/server/causeOrganizer.ts", import.meta.url), "utf8");
  assert.match(server, /giving: account\?\.giving \?\? null, supports, following: account\?\.following \?\? null, joined: account\?\.joined \?\? null,/);
});

test("News and Supported split into Ongoing and Done in one small row (owner, 14 Dec 2026)", () => {
  // Finished = Released or Closed, the organizer page's Completed rule; an older answer without `done` reads as ongoing.
  assert.equal(causeDone("Released"), true);
  assert.equal(causeDone("Closed"), true);
  for (const state of ["Funding", "AwaitingProof", "InReview", "Approved", "Refundable"]) assert.equal(causeDone(state), false, state);
  // Cause v5's own states: it takes gifts while Open or Paused, and never again after any other.
  assert.deepEqual(["Open", "Paused", "Ended", "Refunding", "Frozen"].map(causeDone), [false, false, true, true, true]);
  const server = readFileSync(new URL("../lib/server/youCauses.ts", import.meta.url), "utf8");
  assert.equal(server.match(/done: causeDone\((?:projected|cause)\.state\)/g)?.length, 2, "both the v2/v3 and the Cause v1 rows carry it");
  const tabs = readFileSync(new URL("../components/YouTabs.tsx", import.meta.url), "utf8");
  assert.match(tabs, /const pick = \(done: number, total: number\) => view \?\? \(done > 0 && done === total \? "done" : "ongoing"\);/);
  assert.match(tabs, /\{bar\(done, items\.length, onlyYou\("Only you"\)\)\}/);
  assert.match(tabs, /\{bar\(done, all\.length, head\)\}/);
  // Show all switches only the rows in view, and the title and lead rows are gone so the causes show at once.
  assert.match(tabs, /const rows = all\.filter\(row => isDone\(row\.cause\.route\) === \(pick\(done, all\.length\) === "done"\)\);\n.*\n    const routes = rows\.map/);
  assert.doesNotMatch(tabs, /styles\.title|styles\.lead/);
  for (const key of ["Cause status", "Ongoing", "Done", "All on profile", "No ongoing causes right now.", "No finished causes yet."])
    assert.ok((YOU_COPY as Record<string, unknown>)[key], key);
});

test("the public profile is You's blue card: counts (Following a count only), joined month, a short Public view note", () => {
  const account = readFileSync(new URL("../lib/server/organizerSocials.ts", import.meta.url), "utf8");
  assert.match(account, /select\("organizer_wallet", \{ count: "exact", head: true \}\)\n\s+\.eq\("follower_id", owner\)/, "head-only count: no row says who");
  const screen = readFileSync(new URL("../components/screens/OrganizerProfileScreen.tsx", import.meta.url), "utf8");
  assert.match(screen, /<div className=\{`\$\{card\.profile\} \$\{you\.compact\} \$\{styles\.card\}`\}>/);
  assert.match(screen, /<ProfileCounts followers=\{followers\} following=\{organizer\?\.following \?\? null\}\s+supported=\{organizer\?\.giving\?\.causes \?\? organizer\?\.supports\?\.length \?\? null\}/);
  assert.match(account, /found\.user\.created_at\.slice\(0, 7\)/, "the month only, never the day");
  assert.match(screen, /yc\("Joined \{date\}", \{ date: monthOf\(`\$\{organizer\.joined\}-15T12:00:00Z`, locale\) \}\)/);
  assert.ok(YOU_COPY["Joined {date}"]);
  assert.match(screen, /<strong>\{yc\("Public view"\)\}<\/strong>/);
  assert.ok(YOU_COPY["Only what you switched on shows. Gift amounts never do."]);
});

test("You's reads wait on Stellar once, not three times one after another (17 Dec 2026: You took ~2 s)", () => {
  const detail = readFileSync(new URL("../lib/server/causeCampaignV2.ts", import.meta.url), "utf8");
  // K14: the fee claims of a split-claims cause are read in the same round, never after it.
  assert.match(detail, /const \[contractId, raw, claims\] = await Promise\.all\(\[verifiedCauseDeployment\(deployment\),\n\s+deployment\?\.contractId \? readContract\(deployment\.contractId, "campaign", \[sc\.u64\(id\)\]\) : null,\n\s+deployment\?\.contractId \? readFeeClaims\(deployment, id\) : null\]\);/);
  const profile = readFileSync(new URL("../lib/server/youProfile.ts", import.meta.url), "utf8");
  assert.doesNotMatch(profile, /const wallet = await admin\.from\("wallets"\)/, "the gifts never wait for the wallet row");
  // What You last showed fills the tabs while they are read again; its note about unreadable causes waits for the fresh read.
  const screen = readFileSync(new URL("../components/screens/SettingsScreen.tsx", import.meta.url), "utf8");
  assert.match(screen, /kept\?\.tabs\?\.ok \? \{ \.\.\.kept\.tabs, kept: true \} : null/);
  assert.match(screen, /if \(value\?\.ok && value\.news !== null && value\.saved !== null\) \{ fresh\.tabs = value; keep\(\); \}/);
  const tabs = readFileSync(new URL("../components/YouTabs.tsx", import.meta.url), "utf8");
  assert.match(tabs, /read && !read\.kept && supported && Math\.min/);
  // No prefetch per row: You fetched every cause page twice as it opened.
  assert.equal(tabs.match(/href=\{causeHref\(cause\.route\)\} prefetch=\{false\}/g)?.length, 2);
});

type YouCausesExports = { readYouCauses(supported: string[], saved: string[]): Promise<{ ok: boolean; news?: unknown;
  causes?: Array<{ route: string; organizer: { wallet: string; handle: string | null } }> }> };

/** lib/server/youCauses.ts with Stellar, Supabase and the shared snapshot replaced. `campaign` answers per cause id;
 *  `username` per wallet (a throw is the registry not answering); `releases`: confirmed payout rows News finds. */
function youCausesWith(campaign: (id: string) => Promise<unknown>, { creator = () => "GORG", username = async () => "organizer",
  releases = [], phase = "off", v5News = async () => [] }: { creator?: (id: string) => string; username?: (wallet: string) => Promise<unknown>; releases?: Array<Record<string, unknown>>;
  phase?: string; v5News?: (read: { campaign: { id: bigint } }) => Promise<unknown[]> } = {}) {
  const calls: string[] = [];
  const snapshots: Array<{ key: string[]; args: unknown[]; answer: unknown }> = [];
  const feeds: unknown[] = [];
  const query = (data: unknown[]) => { const chain: Record<string, unknown> = new Proxy({}, { get: (_target, prop) =>
    prop === "then" ? (resolve: (value: unknown) => void) => resolve({ data, error: null }) : () => chain }); return chain; };
  const exports = appRequire({ stubs: {
    "@/lib/organizer-activity": { organizerActivityItems: (input: unknown) => { feeds.push(input); return []; } },
    "@/lib/server/causeCampaignV2": {
      checkedCauseV2Campaign: (id: bigint) => { calls.push(`campaign ${id}`); return campaign(String(id)); },
      projectCauseV2CatalogCause: (_campaign: unknown, row: { campaignId: string }) => ({ id: row.campaignId, title: `Cause ${row.campaignId}`,
        coverSrc: null, creatorWallet: creator(row.campaignId), state: "Funding", createdAt: "2026-12-01T00:00:00.000Z" }) },
    "@/lib/server/causeDeployments": { causeDeployment: (key: string) => ({ key, contractId: `C${key.toUpperCase()}`, asset: key === "v3" ? "USDC" : "XLM" }) },
    "@/lib/server/causeV5Rollout": { causeV5Phase: () => phase },
    "@/lib/server/causeCampaignV5": { readCauseV5: async (id: bigint) => { calls.push(`v5 ${id}`); return await campaign(`v5-${id}`)
      ? { contractId: "CV5", campaign: { id, title: `Cause v5 ${id}`, creator: "GORG", state: "Open" } } : null; } },
    "@/lib/server/causeV5News": { causeV5Activity: v5News },
    "@/lib/server/causeV5Pages": { causeV5Pages: async (_contract: string, [{ id }]: Array<{ id: bigint }>) => new Map([[id, { photos: ["/cover.webp"] }]]) },
    "@/lib/server/causeV1Drafts": { readPublishedCausesByCampaign: async (contractId: string, ids: string[]) => {
      calls.push(`rows ${contractId} ${ids.join(",")}`);
      return ids.map(id => ({ campaignId: id, metadataJson: JSON.stringify({ organizer: { wallet: "GORG" } }) }));
    } },
    "@/lib/server/earlierCauseRows": { publicEarlierCauseRows: async () => ({ ok: true, sets: [] }) },
    "@/lib/server/publicCatalogSnapshot": { publicCatalogSnapshot: (key: string[], read: (...args: unknown[]) => Promise<unknown>) =>
      async (...args: unknown[]) => { const answer = await read(...args); snapshots.push({ key, args, answer }); return answer; } },
    "@/lib/server/stellar": { CONTRACTS: { usernameRegistry: "CREG" }, sc: { addr: (wallet: string) => wallet },
      readContract: async (_contract: string, method: string, [wallet]: string[]) => { calls.push(`${method} ${wallet}`); return username(wallet); } },
    "@/lib/supabase/admin": { createSupabaseAdmin: () => ({ from: (table: string) => query(table === "cause_campaign_v2_operations" ? releases : []) }) },
    "@/lib/supabase/env": { SUPABASE_URL: "https://store.example", supabaseAdminConfigured: () => true },
  } })<YouCausesExports>("@/lib/server/youCauses");
  return { exports, calls, snapshots, feeds };
}

test("You's causes come from a shared snapshot per cause, so a first visit need not wait on Stellar (17 Dec 2026)", async () => {
  const shown = { ok: true, contractId: "CV3", campaign: { stages: [{ funded: "5000000" }, { funded: "0" }] } };
  const { exports, calls, snapshots } = youCausesWith(async id => {
    // Stellar takes a while; the @username read must already be under way by then.
    await new Promise(done => setTimeout(done, 5));
    calls.push(`answered ${id}`);
    if (id === "2") return null; // Stellar answered: a cause You does not show (unlisted, another token, a record that does not parse)
    if (id === "3") throw new Error("Stellar did not answer");
    return shown;
  });
  const result = await exports.readYouCauses(["v3-1", "v3-2", "v3-3"], []);
  assert.equal(result.ok, true);
  assert.deepEqual(result.causes?.map(cause => [cause.route, cause.organizer.handle]), [["v3-1", "organizer"]]);
  // Each cause is its own entry, keyed by its contract (the data cache outlives deployments); public data only.
  assert.deepEqual(snapshots.map(entry => [entry.key.join(":"), entry.args.join(":")]).sort(),
    [["you-cause-card:1", "v3:CV3:1"], ["you-cause-card:1", "v3:CV3:2"], ["you-cause-card:1", "v3:CV3:3"]]);
  const answer = (id: string) => snapshots.find(entry => entry.args[2] === id)?.answer as { ok: boolean; card: { stages: number } | null };
  // "Not shown" is a kept answer; "not read" is not (publicCatalogSnapshot keeps ok answers only).
  assert.deepEqual(answer("2"), { ok: true, card: null });
  assert.deepEqual(answer("3"), { ok: false, card: null });
  // A kept card may be served long after it was read, so it holds the stage count and no amount.
  assert.equal(answer("1").card?.stages, 2);
  assert.doesNotMatch(JSON.stringify(answer("1")), /5000000/);
  // The @username is read alongside the campaign, from the row's organizer, not after it.
  assert.ok(calls.indexOf("username_of GORG") > -1 && calls.indexOf("username_of GORG") < calls.indexOf("answered 1"), calls.join(" | "));
});

test("a cause card names an organizer only when the on-chain record confirms them, and keeps no failed @username", async () => {
  // The published row names GORG, but Stellar says GREAL created it: GREAL's @username is read, never GORG's shown.
  const confirmed = youCausesWith(async () => ({ ok: true, contractId: "CV3", campaign: { stages: [] } }), { creator: () => "GREAL" });
  assert.deepEqual((await confirmed.exports.readYouCauses(["v3-7"], [])).causes?.map(cause => cause.organizer), [{ wallet: "GREAL", handle: "organizer" }]);
  assert.ok(confirmed.calls.includes("username_of GREAL"));
  // The registry's NotFound is no @username (kept); a registry that did not answer shows none and is not kept.
  const notFound = youCausesWith(async () => ({ ok: true, contractId: "CV3", campaign: { stages: [] } }),
    { username: async () => { throw new Error("HostError: Error(Contract, #3)"); } });
  await notFound.exports.readYouCauses(["v3-7"], []);
  assert.equal((notFound.snapshots[0].answer as { ok: boolean }).ok, true);
  const down = youCausesWith(async () => ({ ok: true, contractId: "CV3", campaign: { stages: [] } }),
    { username: async () => { throw new Error("fetch failed"); } });
  const shown = await down.exports.readYouCauses(["v3-7"], []);
  assert.deepEqual(shown.causes?.map(cause => cause.organizer), [{ wallet: "GORG", handle: null }]);
  assert.equal((down.snapshots[0].answer as { ok: boolean }).ok, false);
});

test("a cause that could not be read is left out; when none could, the tab says so instead of an empty list", async () => {
  const some = youCausesWith(async id => { if (id === "1") throw new Error("down"); return { ok: true, contractId: "CV3", campaign: { stages: [] } }; });
  assert.deepEqual((await some.exports.readYouCauses(["v3-1", "v3-2"], [])).causes?.map(cause => cause.route), ["v3-2"]);
  const none = youCausesWith(async () => { throw new Error("down"); });
  assert.deepEqual(await none.exports.readYouCauses(["v3-1", "v3-2"], []), { ok: false });
});

test("a Cause v5 cause someone gave to or saved is listed beside the others, and is not read while the switch is off", async () => {
  const answers = async (id: string) => { if (id === "v5-9") throw new Error("down"); return { ok: true, contractId: "CV3", campaign: { stages: [] } }; };
  const on = youCausesWith(answers, { phase: "preview" });
  assert.deepEqual((await on.exports.readYouCauses(["v3-1", "v5-7", "v5-9"], ["v5-7"])).causes, [
    { route: "v3-1", title: "Cause 1", coverSrc: null, organizer: { wallet: "GORG", handle: "organizer" }, done: false },
    { route: "v5-7", title: "Cause v5 7", coverSrc: "/cover.webp", organizer: { wallet: "GORG", handle: "organizer" }, done: false }]);
  const off = youCausesWith(answers);
  assert.deepEqual((await off.exports.readYouCauses(["v3-1", "v5-7"], [])).causes?.map(cause => cause.route), ["v3-1"]);
  assert.equal(off.calls.some(call => call.startsWith("v5 ")), false);
});

test("News has the withdrawals and proofs of a supported Cause v5, newest first, and one unread is never a shorter list", async () => {
  const answers = async () => ({ ok: true, contractId: "CV3", campaign: { stages: [] } });
  const event = (id: string, day: number) => ({ id, kind: "proof", at: `2026-12-${day}T00:00:00.000Z` });
  const asked: string[] = [];
  const on = youCausesWith(answers, { phase: "default", v5News: async ({ campaign }) => { asked.push(String(campaign.id)); return [event(`proof:v5-${campaign.id}:0`, 10 + Number(campaign.id))]; } });
  const read = await on.exports.readYouCauses(["v3-1", "v5-7", "v5-8"], ["v5-9"]);
  assert.deepEqual((read.news as Array<{ id: string }>).map(item => item.id), ["proof:v5-8:0", "proof:v5-7:0"]);
  assert.deepEqual(asked, ["7", "8"], "a cause that is only saved has no News here");
  const down = youCausesWith(answers, { phase: "default", v5News: async () => { throw new Error("down"); } });
  const partial = await down.exports.readYouCauses(["v5-7"], []);
  assert.deepEqual([partial.ok, partial.news, partial.causes?.length], [true, null, 1]);
});

test("a supported Cause v5 that could not be read is said, in News and in the tabs, never taken for a cause without news", async () => {
  const news = async ({ campaign }: { campaign: { id: bigint } }) => [{ id: `proof:v5-${campaign.id}:0`, kind: "proof", at: "2026-12-20T00:00:00.000Z" }];
  const read = async (failed: string[], supported: string[], saved: string[] = [], gone: string[] = []) => {
    const { exports } = youCausesWith(async id => { if (failed.includes(id)) throw new Error("down"); return gone.includes(id) ? null : { ok: true, contractId: "CV3", campaign: { stages: [] } }; },
      { phase: "default", v5News: news });
    const { ok, causes, news: items } = await exports.readYouCauses(supported, saved);
    return { ok, causes: causes?.map(cause => cause.route), news: (items as Array<{ id: string }> | null | undefined)?.map(item => item.id) ?? null };
  };
  // One of several: the others stay listed, and News says it could not be loaded.
  assert.deepEqual(await read(["v5-8"], ["v5-7", "v5-8"]), { ok: true, causes: ["v5-7"], news: null });
  // All of them, for someone who gave to nothing else: nothing could be read, as for the earlier causes.
  assert.deepEqual(await read(["v5-7", "v5-8"], ["v5-7", "v5-8"]), { ok: false, causes: undefined, news: null });
  // Beside an earlier cause that was read, that one stays.
  assert.deepEqual(await read(["v5-7"], ["v3-1", "v5-7"]), { ok: true, causes: ["v3-1"], news: null });
  // News is only about the causes someone gave to, and a cause Stellar says is not there is an answer, not a failure.
  assert.deepEqual(await read(["v5-9"], ["v5-7"], ["v5-9"]), { ok: true, causes: ["v5-7"], news: ["proof:v5-7:0"] });
  assert.deepEqual(await read([], ["v5-7", "v5-8"], [], ["v5-8"]), { ok: true, causes: ["v5-7"], news: ["proof:v5-7:0"] });
});

test("News reads a payout's amount on Stellar when it shows it, never from a kept card", async () => {
  let reads = 0;
  const { exports, feeds } = youCausesWith(async id => {
    reads++;
    // The card was read before the payout (funded 5); Stellar now says the paid stage funded 7.
    return { ok: true, contractId: "CV3", campaign: { stages: [{ funded: reads > 2 && id === "1" ? "7000000" : "5000000" }, { funded: "0" }] } };
  }, { releases: [{ contract_id: "CV3", campaign_id: "1", wallet_address: "GORG", action: "release", status: "confirmed" }] });
  const result = await exports.readYouCauses(["v3-1", "v3-4"], []);
  assert.equal(result.ok, true);
  const causes = (feeds as Array<{ causes: Array<{ id: string; stageFunded: string[] }> }>)[0].causes;
  assert.deepEqual(causes.map(cause => [cause.id, cause.stageFunded]), [["1", ["7000000", "0"]], ["4", ["0", "0"]]]);
  assert.equal(reads, 3, "one fresh read, only for the cause with a payout");
});

test("Your causes: each cause the account started, with its Manage page, first among You's tabs", () => {
  const wallet = "GBZKV6ES57B5SWSWOOUNLYHXRFKJHJQHP73JRUOF33RXHPLMJCRGWO57";
  const base = { title: "Clean water", category: "Health", location: "Cebu", coverSrc: "/c.png", createdAt: "1", paused: false, goal: "500000000",
    fundingDeadline: "0", donorCount: 3, goalUsdCents: 5000, proofDocumented: false, ratings: { count: 0, total: 0 } };
  const rows = youCauses.organizedCauses([
    { ...base, id: "1", version: "v4", asset: "USDC", state: "Funding", netTotal: "540000000" },
    { ...base, id: "7", version: "v1", state: "Released", netTotal: "10" },
  ] as never, wallet, "ariq");
  assert.deepEqual(rows.map(row => [row.route, row.manage, row.asset, row.done, row.raised]), [
    ["v4-1", "/manage/v4-1", "USDC", false, "540000000"],
    ["7", "/manage/v1-7", "XLM", true, "10"],
  ]);
  assert.deepEqual(rows[0].organizer, { wallet, handle: "ariq" });
  const tabs = readFileSync(new URL("../components/YouTabs.tsx", import.meta.url), "utf8");
  assert.match(tabs, /const showOrganized = organized === null \|\| \(organized\?\.length \?\? 0\) > 0;/);
  assert.match(tabs, /picked \?\? \(showOrganized \? "organized" :/);
  assert.match(tabs, /href=\{cause\.manage\}/);
  for (const key of ["Started", "Manage", "Manage {title}", "Manage all causes"]) assert.equal((YOU_COPY as Record<string, readonly string[]>)[key]?.length, 3, key);
});

test("Your causes takes every Cause v5 of the account from its own list, hidden and stopped ones too, and says which are public", () => {
  const row = { routeId: "v5-7", title: "Books", photoUrl: null, state: "Frozen", organizerFeeBps: 300, category: "Education", createdAt: 1, donorCount: 2, unlisted: true,
    donatedUnits: "250000000", goalUnits: "5000000000", withdrawableUnits: "0", withdrawnUnits: "0", poolUnits: "250000000" } as const;
  assert.deepEqual(youCauses.organizedCausesV5([row], "GORG", "ariq", []), [{ route: "v5-7", title: "Books", coverSrc: null, organizer: { wallet: "GORG", handle: "ariq" }, done: true,
    asset: "USDC", raised: "250000000", manage: "/manage/v5-7", offProfile: true }]);
  const off = (listed: Array<{ version: string; id: string }>) => youCauses.organizedCausesV5([row], "GORG", "ariq", listed as never)[0].offProfile;
  assert.deepEqual([off([{ version: "v5", id: "7" }]), off([{ version: "v4", id: "7" }, { version: "v5", id: "8" }])], [undefined, true]);
});

test("Your causes says a cause is on the profile only when the public profile lists it", () => {
  const { YouTabs } = appRequire({ stubs: {
    "@/components/WebView": { useWebLayoutShown: () => false },
    "@/lib/ui/usePublicAccountPhotos": { usePublicAccountPhotos: () => new Map() },
  } })<typeof import("../components/YouTabs.tsx")>("@/components/YouTabs");
  const cause = (id: number, over: { offProfile?: true; done?: boolean } = {}) => ({ route: `v5-${id}`, title: `Books ${id}`, coverSrc: null, organizer: { wallet: "GORG", handle: "ariq" }, done: false,
    asset: "USDC" as const, raised: "250000000", manage: `/manage/v5-${id}`, ...over });
  const words = (...organized: ReturnType<typeof cause>[]) => renderToStaticMarkup(React.createElement(YouTabs, { gifts: [], tabs: { ok: true, causes: [], news: [], saved: [], organized },
    ownerId: "owner", shown: [], onShown: () => undefined, toast: () => undefined, locale: "en", c: (phrase, vars) => youCopy("en", phrase, vars) })).replace(/<[^>]+>/g, "|").replace(/\|+/g, "|");
  assert.match(words(cause(1), cause(2)), /\|On your profile\|/);
  assert.doesNotMatch(words(cause(1), cause(2)), /Not on profile/);
  // One hidden or stopped cause: the line above counts, and that cause's own row says so.
  const some = words(cause(1), cause(2, { offProfile: true }));
  assert.match(some, /\|1 of 2 on profile\|/);
  assert.match(some, /Books 1\|\$25\.00\| · Ongoing\|Manage\|Books 2\|\$25\.00\| · Ongoing · Not on profile\|Manage/);
  assert.doesNotMatch(some, /On your profile/);
  // The preview phase: none of them is public. The count is of the whole list, finished causes included.
  assert.match(words(cause(1, { offProfile: true }), cause(2, { offProfile: true, done: true })), /\|0 of 2 on profile\|/);
});
