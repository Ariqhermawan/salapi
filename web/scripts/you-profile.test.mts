import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { appRequire } from "./app-require.ts";
import { controlsStub } from "./cause-deployments-stub.mts";
import { DISASTER_SHOWCASES } from "../lib/disaster-showcase.ts";
import { givingSummary, storedGift, storedGiftTip, storedTip } from "../lib/you-profile.ts";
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

test("Tips given counts the tip inside a Cause v5 donation, once, beside the tips sent on their own", async () => {
  const v5 = row({ receipt: { grossStroops: "50000000", tipStroops: "10000000" } });
  assert.deepEqual(storedGiftTip(v5, routeOf), { asset: "USDC", units: "10000000", at: "2026-12-10T03:00:00.000Z" });
  for (const none of [row(), row({ receipt: null }), row({ receipt: { grossStroops: "50000000", tipStroops: "0" } }), row({ contract_id: "COTHER", receipt: { tipStroops: "1" } }), null])
    assert.equal(storedGiftTip(none, routeOf), null, JSON.stringify(none));

  // The public total, over the real server read: $5 given, $1 inside it, $3 sent on its own.
  const answers: Record<string, unknown> = { cause_campaign_v2_operations: { data: [v5, row()], error: null },
    organizer_tips: { data: [{ asset: "USDC", amount_units: "30000000", confirmed_at: "2026-12-05T10:00:00Z" }], error: null } };
  const admin = { from: (table: string) => { const query: object = new Proxy({}, { get: (_, name) => name === "then"
    ? (done: (value: unknown) => void) => done(answers[table]) : () => query }); return query; } };
  const { readPublicGiving } = appRequire({ stubs: { "@/lib/server/causeDeployments": { causeDeploymentByContract: routeOf } } })<typeof import("../lib/server/youProfile.ts")>("@/lib/server/youProfile");
  const read = () => readPublicGiving(admin as never, { id: "me", app_metadata: { salapi_show_giving: true } } as never, new Date("2026-12-14T12:00:00Z"));
  const giving = await read();
  assert.deepEqual([giving?.usdcUnits, giving?.tipsUsdcUnits], ["70000000", "40000000"]);
  answers.organizer_tips = { data: null, error: { message: "down" } };
  assert.equal(await read(), null, "a total nobody could read in full is not shown");
});

test("This month on the public card is the month in Jakarta, whatever clock the server runs on", async () => {
  const rows = [row({ amount_stroops: "500000000", receipt: null, confirmed_at: "2026-12-31T03:00:00Z" }), row({ amount_stroops: "200000000", receipt: null, confirmed_at: "2026-12-31T19:00:00Z" })];
  const admin = { from: (table: string) => { const query: object = new Proxy({}, { get: (_, name) => name === "then"
    ? (done: (value: unknown) => void) => done({ data: table === "organizer_tips" ? [] : rows, error: null }) : () => query }); return query; } };
  const { readPublicGiving } = appRequire({ stubs: { "@/lib/server/causeDeployments": { causeDeploymentByContract: routeOf } } })<typeof import("../lib/server/youProfile.ts")>("@/lib/server/youProfile");
  // 1 Jan 2027, 06:00 WIB: $50 on 31 Dec and $20 on 1 Jan, 02:00 WIB. In UTC all of it is still December.
  const before = process.env.TZ;
  try {
    for (const zone of ["UTC", "America/New_York", "Asia/Jakarta"]) {
      process.env.TZ = zone;
      const giving = await readPublicGiving(admin as never, { id: "me", app_metadata: { salapi_show_giving: true } } as never, new Date("2026-12-31T23:00:00Z"));
      assert.deepEqual([giving?.monthUsdcUnits, giving?.usdcUnits], ["200000000", "700000000"], zone);
    }
  } finally { if (before === undefined) delete process.env.TZ; else process.env.TZ = before; }
});

test("every You profile phrase is translated (only proper names stay English)", () => {
  const shared = new Set(["Stellar Testnet", "Followers", "Public view", "Update", "Payout", "1 donor", "{count} donors"]);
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
  assert.match(actions, /tabs: wantTabs \? youTabs\(profile, savedList\)/);
  assert.match(actions, /owned: wantTabs \? /);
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

type YouCausesExports = { readCauseCards(routes: string[]): Promise<Array<{ route: string }> | null>; readYouCauses(supported: string[], saved: string[]): Promise<{ ok: boolean; news?: unknown;
  causes?: Array<{ route: string; coverSrc: string | null; organizer: { wallet: string; handle: string | null } }> }> };

/** lib/server/youCauses.ts with Stellar, Supabase and the shared snapshot replaced. `campaign` answers per cause id;
 *  `username` per wallet (a throw is the registry not answering); `releases`: confirmed payout rows News finds. */
function youCausesWith(campaign: (id: string) => Promise<unknown>, { creator = () => "GORG", username = async () => "organizer",
  title = id => `Cause ${id}`, cover = null, releases = [], phase = "off", v5News = async () => [], controls = [] }: { controls?: Parameters<typeof controlsStub>[0];  title?: (id: string) => string; cover?: string | null; creator?: (id: string) => string; username?: (wallet: string) => Promise<unknown>; releases?: Array<Record<string, unknown>>;
  phase?: string; v5News?: (read: { campaign: { id: bigint } }) => Promise<unknown[]> } = {}) {
  const calls: string[] = [];
  const snapshots: Array<{ key: string[]; args: unknown[]; answer: unknown }> = [];
  const feeds: unknown[] = [];
  const query = (data: unknown[]) => { const chain: Record<string, unknown> = new Proxy({}, { get: (_target, prop) =>
    prop === "then" ? (resolve: (value: unknown) => void) => resolve({ data, error: null }) : () => chain }); return chain; };
  const exports = appRequire({ stubs: {
    "@/lib/server/causeControls": controlsStub(controls),
    "@/lib/organizer-activity": { organizerActivityItems: (input: unknown) => { feeds.push(input); return []; } },
    "@/lib/server/causeCampaignV2": {
      checkedCauseV2Campaign: (id: bigint) => { calls.push(`campaign ${id}`); return campaign(String(id)); },
      projectCauseV2CatalogCause: (_campaign: unknown, row: { campaignId: string }) => ({ id: row.campaignId, title: title(row.campaignId),
        coverSrc: cover, creatorWallet: creator(row.campaignId), state: "Funding", createdAt: "2026-12-01T00:00:00.000Z" }) },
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

test("News, Supported and Saved show an illustrated disaster with the cover that goes with its title", async () => {
  const [haze, tsunami] = ["v3-6", "v3-5"].map(id => DISASTER_SHOWCASES.find(item => item.routeId === id)!);
  const { exports } = youCausesWith(async () => ({ ok: true, contractId: "CV3", campaign: { stages: [] } }),
    { title: id => id === "5" ? tsunami.chainTitle : id === "6" ? haze.chainTitle : `Cause ${id}`, cover: "https://store.example/own.jpg" });
  assert.deepEqual((await exports.readYouCauses(["v3-5", "v3-6", "v3-7"], [])).causes?.map(cause => [cause.route, cause.coverSrc]),
    [["v3-5", tsunami.photos[0].src], ["v3-6", haze.photos[0].src], ["v3-7", "https://store.example/own.jpg"]]);
});

test("a cause that could not be read is left out; when none could, the tab says so instead of an empty list", async () => {
  const some = youCausesWith(async id => { if (id === "1") throw new Error("down"); return { ok: true, contractId: "CV3", campaign: { stages: [] } }; });
  assert.deepEqual((await some.exports.readYouCauses(["v3-1", "v3-2"], [])).causes?.map(cause => cause.route), ["v3-2"]);
  const none = youCausesWith(async () => { throw new Error("down"); });
  assert.deepEqual(await none.exports.readYouCauses(["v3-1", "v3-2"], []), { ok: false });
});

test("a cause an admin hid leaves the causes shown on a public profile, and stays in its donor's own lists", async () => {
  const answer = async () => ({ ok: true, contractId: "CV3", campaign: { stages: [] } }), routes = ["v3-1", "v3-2", "v5-7"];
  const { exports } = youCausesWith(answer, { phase: "default", controls: [["CV3:2", "hide"], ["CV3:1", "hold"], ["CV5:2", "hide"]] });
  assert.deepEqual((await exports.readCauseCards(routes))?.map(cause => cause.route), ["v3-1", "v5-7"]);
  assert.deepEqual((await exports.readYouCauses(routes, ["v3-2"])).causes?.map(cause => cause.route), routes);
  const unread = youCausesWith(answer, { phase: "default", controls: null });
  assert.equal(await unread.exports.readCauseCards(routes), null, "said to be unread, never shown whole");
  assert.equal((await unread.exports.readYouCauses(routes, [])).causes?.length, 3);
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


// ── Your causes (owner pick A, 24 Dec 2026): the one list an organizer manages their causes from ─────────────────────

type YouTabsProps = React.ComponentProps<typeof import("../components/YouTabs.tsx").YouTabs>;
/** You's tabs as they are drawn: their order, the open one, the number on Your causes and the open panel's words. */
async function drawnTabs(over: Partial<YouTabsProps> = {}, { query = "", web = false } = {}) {
  const load = appRequire({ stubs: {
    "@/components/WebView": { useWebLayoutShown: () => web }, "@/lib/ui/usePublicAccountPhotos": { usePublicAccountPhotos: () => new Map() },
    "next/navigation": { useSearchParams: () => new URLSearchParams(query) },
  } });
  const { YouTabs } = load<typeof import("../components/YouTabs.tsx")>("@/components/YouTabs");
  const html = renderToStaticMarkup(React.createElement(YouTabs, { gifts: [], tabs: { ok: true, causes: [], news: [], saved: [] }, owned: null, launched: null, onOwned: () => undefined,
    ownerId: "owner", shown: [], onShown: () => undefined, toast: () => undefined, locale: "en", c: (phrase, vars) => youCopy("en", phrase, vars), ...over }));
  const words = (part: string) => part.replaceAll("&#x27;", "'").replace(/<[^>]+>/g, "|").replace(/\|+/g, "|");
  const [list, panel] = html.split('role="tabpanel"');
  return { html, order: [...list.matchAll(/id="you-tab-(\w+)"/g)].map(match => match[1]), open: /aria-selected="true"[^>]*/.exec(list) ? /id="you-tab-(\w+)"[^>]*aria-selected="true"/.exec(list)?.[1] : null,
    tab: words(list.slice(list.indexOf('id="you-tab-causes"'), list.indexOf("</button>", list.indexOf('id="you-tab-causes"')))), panel: words(panel), cards: [...html.matchAll(/data-cause="([^"]+)"/g)].map(match => match[1]) };
}
const { previewOwnedCauses } = appRequire({ stubs: { "@/app/owned-causes-actions": {} } })<typeof import("../lib/owned-causes-preview.ts")>("@/lib/owned-causes-preview");

test("an organizer's tabs start with Your causes, open, with how many causes and how many wait for them", async () => {
  const drawn = await drawnTabs({ owned: previewOwnedCauses("act"), launched: 3 });
  assert.deepEqual([drawn.order, drawn.open], [["causes", "news", "supported", "saved"], "causes"]);
  assert.match(drawn.tab, /\|3\|.*2.*\|Your causes\|/);
  // What waits comes first, whatever the date; then the open fee.
  assert.deepEqual(drawn.cards, ["v5-3", "v5-2", "v5-1"]);
  assert.match(drawn.panel, /Show donors what their \$205\.00 bought\. This opens your \$26\.07\.\|Add photos\|/);
  assert.match(drawn.panel, /\|Live\|22 donors\|Shelter and clean water for coastal families\|\$640\.00\| raised\|\$560\.00\| to go\|/);
  // The two balances of a Cause v5, and its one Manage page.
  assert.match(drawn.panel, /\|To withdraw\|\$402\.99\|Fee and tips\|\$26\.07\|History\|Manage\|/);
  assert.match(drawn.html, /href="\/manage\/v5-2\/withdraw"/);
  assert.match(drawn.panel, /Your causes are public\. Next steps show only to you\./);
});

test("an account without a cause keeps News open and finds Your causes last, unless a link asked for it", async () => {
  const none = previewOwnedCauses("none"), news = await drawnTabs({ owned: none, launched: 0 });
  assert.deepEqual([news.order, news.open], [["news", "supported", "saved", "causes"], "news"]);
  const asked = await drawnTabs({ owned: none, launched: 0 }, { query: "tab=causes" });
  assert.deepEqual([asked.order.at(-1), asked.open], ["causes", "causes"]);
  assert.match(asked.panel, /\|No causes yet\|Start one and manage it here\.\|Create a cause\|/);
});

test("Your causes holds its place while it is read, and says when it could not be", async () => {
  // How many causes were launched is known before the causes: the tab is first and open at once, so nothing moves.
  const loading = await drawnTabs({ launched: 2 });
  assert.deepEqual([loading.order[0], loading.open], ["causes", "causes"]);
  assert.match(loading.tab, /\|2\|Your causes\|/);
  assert.equal(loading.html.match(/sl-skel/g)?.length, 2);
  // Nothing could be read is never "no causes yet", and one that could not be read never shortens the count.
  const failed = await drawnTabs({ owned: { ...previewOwnedCauses("none"), problem: true }, launched: 2 });
  assert.equal(failed.open, "causes");
  assert.match(failed.panel, /These causes couldn't be loaded right now\.\|Try again/);
  assert.doesNotMatch(failed.panel, /No causes yet/);
  const some = await drawnTabs({ owned: { ...previewOwnedCauses("one"), problem: true }, launched: 2 });
  assert.match(some.tab, /\|2\|/);
  assert.match(some.panel, /Some of your causes couldn't be loaded right now\.\|Try again/);
});

test("a list that is not read to its end is never \"No causes yet\", and the tab still leads", async () => {
  const none = previewOwnedCauses("none"), further = { ...none, next: { ...none.next, v4: "21" } };
  const drawn = await drawnTabs({ owned: further, launched: null });
  assert.deepEqual([drawn.order[0], drawn.open], ["causes", "causes"]);
  assert.match(drawn.panel, /Your causes may be further back\.\|Load older causes/);
  assert.doesNotMatch(drawn.panel, /No causes yet/);
  assert.match(drawn.tab, /\|—\|Your causes\|/, "no count is made up");
  // Causes above, and older pages left: the same button under them.
  const some = previewOwnedCauses("act");
  assert.match((await drawnTabs({ owned: { ...some, next: { ...some.next, v4: "21" } }, launched: null })).panel, /\|Load older causes\|/);
  assert.doesNotMatch((await drawnTabs({ owned: some, launched: 3 })).panel, /Load older causes/);
});

test("a link to Your causes opens it first from the start, so the tabs do not change places once it is read", async () => {
  const asked = await drawnTabs({}, { query: "tab=causes" });
  assert.deepEqual([asked.order[0], asked.open], ["causes", "causes"]);
  assert.equal((await drawnTabs({ owned: previewOwnedCauses("act"), launched: 3 }, { query: "tab=causes" })).order[0], "causes");
  // Nobody asked and nothing is known: News, as for a donor.
  assert.deepEqual([(await drawnTabs()).order.at(-1), (await drawnTabs({ launched: 0 }, { query: "tab=causes" })).order.at(-1)], ["causes", "causes"]);
});

test("a withdrawal that has not settled is the cause's next step, and a stopped cause promises no fee", async () => {
  const drawn = await drawnTabs({ owned: previewOwnedCauses("money"), launched: 3 });
  assert.match(drawn.panel, /\|\$15\.00 has not reached your exchange yet\. It is safe in this cause's wallet\.\|Check it\|/);
  assert.match(drawn.panel, /\|\$15\.00 was sent to your exchange\. Check that it arrived\.\|Check it\|/);
  assert.match(drawn.html, /href="\/manage\/v5-3"[^>]*>Check it/);
  assert.match(drawn.html, /Fee and tips \$0\.00, No longer open for this cause/);
});

test("earlier causes have no second balance, and their step follows their contract", async () => {
  const drawn = await drawnTabs({ owned: previewOwnedCauses("old"), launched: 3 });
  assert.doesNotMatch(drawn.panel, /To withdraw|Fee and tips/);
  // The same places as on a Cause v5: the step above its card, the history and the page below. A finished one has no step.
  assert.match(drawn.panel, /\|Share your cause\|Live\|No donors yet\|[^]*\|History\|Manage\|[^]*\|Post an update\|Live\|1 donor\|[^]*\|History\|Manage\|Released\|3 donors\|[^]*\|History\|Manage\|/);
  // One that only waits says what for, without a button.
  assert.match((await drawnTabs({ owned: previewOwnedCauses("xlm"), launched: 1 })).panel, /\|Donors are checking your proof\.\|In review\|[^]*\|History\|Manage\|/);
  assert.match(drawn.html, /data-tone="quiet">Released</);
  assert.match(drawn.html, /href="\/manage\/v4-2\/updates\/new"/);
});

test("more than three causes split into Ongoing and Done, a few at a time", async () => {
  const phone = await drawnTabs({ owned: previewOwnedCauses("many"), launched: 10 });
  assert.match(phone.panel, /\|Ongoing\|7\|Done\|3\|2 need you\|/);
  assert.equal(phone.cards.length, 4);
  assert.match(phone.panel, /\|Show 3 more\|/);
  assert.equal((await drawnTabs({ owned: previewOwnedCauses("many"), launched: 10 }, { web: true })).cards.length, 5);
});

test("Your causes says which causes are not on the public profile", async () => {
  const list = previewOwnedCauses("act");
  const drawn = await drawnTabs({ owned: { ...list, causes: list.causes.map((cause, index) => index ? cause : { ...cause, onProfile: false }) }, launched: 3 });
  assert.equal(drawn.panel.match(/Not on profile/g)?.length, 1);
  assert.match(drawn.panel, /2 of 3 on profile\. Next steps show only to you\./);
  assert.doesNotMatch(drawn.panel, /Your causes are public/);
  // One that could not be read is neither: no mark, no count, and nothing says they are all public.
  const unread = await drawnTabs({ owned: { ...list, causes: list.causes.map((cause, index) => index ? cause : { ...cause, onProfile: null }) }, launched: 3 });
  assert.doesNotMatch(unread.panel, /Not on profile|on profile\.|Your causes are public/);
  assert.match(unread.panel, /\|Next steps show only to you\.\|/);
});


// ── Followers, Following and Causes supported open what they count (owner, 24 Dec 2026) ──────────────────────────────

const words = (html: string) => html.replaceAll("&#x27;", "'").replace(/<[^>]+>/g, "|").replace(/\|+/g, "|");
const profileModules = appRequire({ stubs: {
  "@/app/organizer-follow-actions": {}, "@/app/account-details-actions": {}, "next/navigation": { useRouter: () => ({}) },
  "@/components/ui/MoneyFlow": { __esModule: true, default: ({ value }: { value: string }) => value },
} });

test("the card's numbers are buttons on the account's own Profile only, named with their number, and shut until it is read", () => {
  const { ProfileCounts } = profileModules<typeof import("../components/YouProfile.tsx")>("@/components/YouProfile");
  const draw = (over: Partial<React.ComponentProps<typeof ProfileCounts>>) => renderToStaticMarkup(React.createElement(ProfileCounts,
    { followers: 1, following: 0, supported: 1_213, c: (phrase, vars) => youCopy("en", phrase, vars), ...over }));
  const open = draw({ onOpen: () => undefined });
  assert.deepEqual([...open.matchAll(/<button[^>]*aria-label="([^"]+)"/g)].map(match => match[1]), ["Followers, 1", "Following, 0", "Causes supported, 1,213"]);
  assert.deepEqual([...open.matchAll(/<button[^>]*>/g)].map(([tag]) => tag.includes('aria-haspopup="dialog"')), [true, true, false], "Causes supported opens no sheet");
  assert.doesNotMatch(open, /disabled/);
  const unread = [...draw({ onOpen: () => undefined, followers: null }).matchAll(/<button[^>]*>/g)].map(([tag]) => tag);
  assert.deepEqual(unread.map(tag => tag.includes("disabled")), [true, false, false]);
  assert.match(unread[0], /aria-label="Followers"/, "a dash is not read out as a number");
  // A public profile: the same words and numbers, nothing to press.
  const plainCounts = draw({});
  assert.doesNotMatch(plainCounts, /<button|<a /);
  assert.equal(words(plainCounts), words(open));
  const organizer = readFileSync(new URL("../components/screens/OrganizerProfileScreen.tsx", import.meta.url), "utf8");
  assert.doesNotMatch(organizer, /onOpen|FollowListSheet|readOwnFollows/, "who follows whom is for the account itself");
});

test("the list says which of its states it is in: loading, failed, really empty, and longer than it shows", () => {
  const { FollowList } = profileModules<typeof import("../components/FollowListSheet.tsx")>("@/components/FollowListSheet");
  type Read = React.ComponentProps<typeof FollowList>["read"];
  const draw = (read: Read, kind: "followers" | "following" = "followers", locale: "en" | "id" = "en", expected = 3) => renderToStaticMarkup(React.createElement(FollowList,
    { read, expected, kind, locale, c: (phrase, vars) => youCopy(locale, phrase, vars), onRetry: () => undefined }));
  const loading = draw(null);
  assert.match(loading, /aria-busy="true"/);
  assert.equal(loading.split("<li").length - 1, 3, "as many rows as the number that was tapped");
  assert.equal(draw(null, "followers", "en", 900).split("<li").length - 1, 50);
  assert.equal(draw(null, "following", "en", 0).split("<li").length - 1, 1, "a count of 0 shows that it is loading too");
  const failed = draw({ ok: false });
  assert.match(words(failed), /This list couldn't be loaded right now\.[^]*Try again/);
  assert.match(failed, /role="alert"/);
  assert.doesNotMatch(failed, /No followers yet/);
  assert.match(words(draw({ ok: true, total: 0, people: [] })), /No followers yet/);
  const nobody = draw({ ok: true, total: 0, people: [] }, "following");
  assert.match(words(nobody), /You don't follow anyone yet/);
  assert.match(nobody, /href="\/causes"/);

  const two = [{ username: "rina_p", photoUrl: null, day: "2026-12-24" }, { username: null, photoUrl: null, day: "2026-12-01" }];
  const named = draw({ ok: true, total: 2, people: two });
  assert.match(words(named), /\|@rina_p\|Followed 24 Dec 2026\|[^]*\|Salapi user\|Followed 1 Dec 2026\|/);
  assert.deepEqual([...named.matchAll(/href="([^"]+)"/g)].map(match => match[1]), ["/organizer/rina_p"], "an account without a username leads nowhere");
  assert.doesNotMatch(named, /Showing the newest/);
  assert.match(words(draw({ ok: true, total: 1_204, people: two }, "following")), /Following since 24 Dec 2026[^]*Showing the newest 2 of 1,204\./);
  assert.match(words(draw({ ok: true, total: 2, people: two }, "followers", "id")), /Mengikutimu sejak 24 Des 2026[^]*Pengguna Salapi/);
});

test("on Profile the third number opens the Supported tab that already lists those causes", () => {
  const screen = readFileSync(new URL("../components/screens/SettingsScreen.tsx", import.meta.url), "utf8");
  assert.match(screen, /<YouProfileExtras [^>]*[^]{0,400}onSupported=\{\(\) => showSupportedTab\(webLayout\)\}/);
  // The lists are asked for the account this card shows, and the card takes over the count a list has just read.
  assert.match(screen, /<YouProfileExtras ownerId=\{youProfile\?\.ownerId \?\? null\}/);
  assert.match(screen, /onTotal=\{\(kind, total\) => setYouProfile\(value => value && \{ \.\.\.value, \[kind\]: total \}\)\}/);
  // The jump itself, in a browser: e2e/you-people.spec.ts.
});
