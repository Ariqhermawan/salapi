import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import {
  CAUSE_POPUP_ROWS, cardPeek, HOME_TICKER_CAUSES, homeCauseHref, homeCausePicks, homeCauseProgress, homePickCategories, homeTickerCauses, openHomeCauses,
  parseHomeRecentDonations, readHomeCausePages, readHomeListedCauses, readHomeRecentDonations, readPublicHomeCauses, type HomeCause,
} from "../lib/home-campaigns.ts";
import { nextOrganizer, organizerSummaryRating } from "../lib/ui/usePublicOrganizerRatings.ts";
import { CAUSE_CATEGORIES, causePickerCategories } from "../lib/cause-categories.ts";

const ALL_CATEGORIES = ["All", "Community", "Medical", "Disaster relief", "Education", "Family", "Care & meals",
  "Animal care", "Volunteer action", "Creator support", "Housing", "Environment", "Clean water"];

const now = 2_000_000;
const contractId = "CAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAABSC4";

function cause(id: string, fields: Partial<HomeCause> = {}): HomeCause {
  return { id, title: `Cause ${id}`, category: "Medical", coverSrc: null, createdAt: String(now - 86_400),
    fundingDeadline: String(now + 1), goal: "100000000", total: fields.netTotal ?? "1000000", netTotal: "1000000", recentDonorCount: 0, ...fields };
}

function page(causes: HomeCause[], nextBefore: string | null) {
  return { ok: true, page: { contractId, now: String(now), causes, nextBefore } };
}

test("Home reads older Cause v1 pages after an empty verified page", async () => {
  const cursors: string[] = [];
  const saved = cause("5");
  const catalog = await readHomeCausePages(async before => {
    cursors.push(before);
    return before === "0" ? page([], "6") : page([saved], null);
  });
  assert.deepEqual(cursors, ["0", "6"]);
  assert.deepEqual(catalog.causes, [saved]);
});

test("Home rejects a failed or malformed page and a repeated cursor", async () => {
  await assert.rejects(() => readHomeCausePages(async () => page([], "6")), /cursor did not advance/);
  await assert.rejects(() => readHomeCausePages(async before => before === "0" ? page([cause("7")], "6") : { ok: false }), /catalog unavailable/);
  await assert.rejects(() => readHomeCausePages(async () => ({ ok: true, campaigns: [{ id: "5" }] })), /catalog unavailable/);
  await assert.rejects(() => readHomeCausePages(async () => page([cause("5", { coverSrc: "//untrusted.example/cover.jpg" })], null)), /catalog unavailable/);
});

test("Home ranks recent verified donors, new causes, then closest net goal without duplicates", () => {
  const trending = cause("4", { recentDonorCount: 10, netTotal: "99000000" });
  const recent = cause("3", { recentDonorCount: 1, createdAt: String(now - 2 * 86_400), category: "Education" });
  const almost = cause("2", { recentDonorCount: null, netTotal: "88123456", createdAt: "1" });
  const older = cause("1", { netTotal: "50000000", createdAt: "1" });
  const list = [trending, recent, almost, older];
  assert.deepEqual(homePickCategories(list), ALL_CATEGORIES);
  assert.deepEqual(homeCausePicks(list, "All", String(now)).map(({ kind, cause }) => [kind, cause.id]), [
    ["trending", "4"], ["new", "3"], ["almost", "2"],
  ]);
  // One donor in 7 days is not Trending (lib/cause-trending.ts): the Education cause is only New.
  assert.deepEqual(homeCausePicks(list, "Education", String(now)).map(({ kind, cause }) => [kind, cause.id]), [["new", "3"]]);
  assert.deepEqual(homeCausePicks([almost], "All", String(now)).map(({ kind }) => kind), ["almost"]);
  assert.equal(homeCauseProgress(almost), 88.12);
});

test("Home removes expired, fully funded and future rows before offering categories", () => {
  const causes = [
    cause("4"),
    cause("3", { category: "Community", fundingDeadline: String(now) }),
    cause("2", { category: "Education", netTotal: "100000000" }),
    cause("1", { category: "Family", createdAt: String(now + 1) }),
  ];
  const active = openHomeCauses({ causes, now: String(now) });
  assert.deepEqual(active.map(row => row.id), ["4"]);
  assert.deepEqual(homePickCategories(active), ALL_CATEGORIES);
});

// Owner, 4 Dec 2026: Home's Category picker showed seven tiles (All and the six categories an open cause sat in); the
// prototype's shows every category. Each is offered in the create wizard's order, with a cause or not; a cause filed
// under a name the list lacks keeps its category, after the list. A category with no pick shows the empty state.
test("Home's Category picker offers every category in the prototype's order, with causes in them or not", () => {
  assert.deepEqual(ALL_CATEGORIES, ["All", "Community", "Medical", "Disaster relief", "Education", "Family", "Care & meals",
    "Animal care", "Volunteer action", "Creator support", "Housing", "Environment", "Clean water"]);
  assert.deepEqual(CAUSE_CATEGORIES, ALL_CATEGORIES.slice(1));
  assert.deepEqual(homePickCategories([]), ALL_CATEGORIES);
  const live = ["Medical", "Family", "Education", "Disaster relief", "Community", "Care & meals"].map((category, index) =>
    cause(String(index + 1), { category, recentDonorCount: 1 }));
  assert.deepEqual(homePickCategories(live), ALL_CATEGORIES, "the six live categories do not narrow or reorder the list");
  assert.deepEqual(homePickCategories([...live, cause("9", { category: "Retired category" }), cause("10", { category: "Retired category" })]),
    [...ALL_CATEGORIES, "Retired category"]);
  assert.deepEqual(homeCausePicks(live, "Housing", String(now)), [], "an empty category has no pick (Home shows its empty state)");
  assert.deepEqual(causePickerCategories(["Education", "Medical"]), CAUSE_CATEGORIES);
});

test("Home routes v2 and v3 causes to their versioned detail page and keeps v1 links stable", () => {
  assert.equal(homeCauseHref("v2-12"), "/cause/v2-12");
  assert.equal(homeCauseHref("v3-12"), "/cause/v3-12");
  assert.equal(homeCauseHref("12"), "/cause-v1/12");
});

test("Home merges Cause v2 into verified Cause v1 discovery", async () => {
  const originalFetch = globalThis.fetch;
  const v1 = cause("1", { createdAt: String(now - 100) });
  const v2 = cause("2", { createdAt: String(now - 50), coverSrc: "https://media.example/cause.jpg", recentDonorCount: null });
  globalThis.fetch = async input => {
    const url = String(input);
    return url.startsWith("/api/public/cause-campaign-v1/catalog")
      ? Response.json({ ok: true, page: { contractId, now: String(now), nextBefore: null, causes: [v1] } })
      : Response.json({ ok: true, page: { contractId, now: String(now), nextOffset: null, causes: [v2] } });
  };
  try {
    const catalog = await readPublicHomeCauses(new AbortController().signal);
    assert.deepEqual(catalog.causes.map(row => row.id), ["v2-2", "1"]);
    assert.equal(homeCauseHref(catalog.causes[0].id), "/cause/v2-2");
  } finally {
    globalThis.fetch = originalFetch;
  }
});

// Live bug (3 Dec 2026): no Cause v2 cause was open (one awaiting proof, one scheduled), so Home's picks were empty while
// Causes listed both. Home asks the browse scope whether anything is listed before it says "No causes yet".
test("Home tells none-open from none-listed through the catalogs' browse scope", async () => {
  const originalFetch = globalThis.fetch;
  const seen: string[] = [];
  const answer = (v1: unknown[][], v2: unknown[][], fail = "") => async (input: RequestInfo | URL) => {
    const url = String(input);
    seen.push(url);
    if (fail && url.startsWith(fail)) return new Response("{}", { status: 503 });
    if (url.startsWith("/api/public/cause-campaign-v1/catalog")) {
      const page = Number(new URL(url, "https://salapi.invalid").searchParams.get("before") === "0" ? 0 : 1);
      return Response.json({ ok: true, page: { contractId, now: String(now), nextBefore: page + 1 < v1.length ? "7" : null, causes: v1[page] } });
    }
    const offset = Number(new URL(url, "https://salapi.invalid").searchParams.get("offset"));
    const page = offset / 20;
    return Response.json({ ok: true, page: { contractId, now: String(now), nextOffset: page + 1 < v2.length ? String(offset + 20) : null, causes: v2[page] } });
  };
  try {
    globalThis.fetch = answer([[]], [[cause("4", { state: "AwaitingProof" } as Partial<HomeCause>)]]) as typeof fetch;
    assert.equal(await readHomeListedCauses(new AbortController().signal), true);
    assert.ok(seen.every(url => url.includes("scope=browse")), "only the browse scope is asked");

    // An empty first page with a cursor is followed before saying none.
    globalThis.fetch = answer([[], [cause("9")]], [[]]) as typeof fetch;
    assert.equal(await readHomeListedCauses(new AbortController().signal), true);

    globalThis.fetch = answer([[]], [[], []]) as typeof fetch;
    assert.equal(await readHomeListedCauses(new AbortController().signal), false);

    // One catalog unreadable and the other empty: unknown, never "none".
    globalThis.fetch = answer([[]], [[]], "/api/public/cause-campaign-v2/catalog") as typeof fetch;
    await assert.rejects(readHomeListedCauses(new AbortController().signal));
    // One catalog unreadable but the other lists a cause: something is listed.
    globalThis.fetch = answer([[cause("3")]], [[]], "/api/public/cause-campaign-v2/catalog") as typeof fetch;
    assert.equal(await readHomeListedCauses(new AbortController().signal), true);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

const donation = (id: string, createdAt: number, display: unknown = { kind: "anonymous" }, extra: Record<string, unknown> = {}) =>
  ({ id, amountStroops: "50000000", createdAt: String(createdAt), display, ...extra });

test("the LIVE strip's page is read strictly: only causes Home asked for, only valid donations, two each", () => {
  const result = { ok: true, page: { now: String(now), causes: [
    { id: "29", recentDonors: [
      donation("1", now - 60, { kind: "public_handle", handle: "jamamam" }, { wallet: "GABC", ownerId: "x", transactionHash: "f".repeat(64) }),
      donation("2", now - 120),
      donation("3", now - 30),
    ] },
    // Not asked for: dropped.
    { id: "5", recentDonors: [donation("1", now - 10)] },
    { id: "26", recentDonors: [
      donation("1", now + 10),
      donation("2", now - 10, { kind: "public_handle", handle: "Not Valid" }),
      donation("3", now - 10, { kind: "wallet", address: "GABC" }),
      donation("4", now - 10, { kind: "anonymous" }, { amountStroops: "0" }),
      donation("5", now - 10, { kind: "anonymous" }, { amountStroops: "12.5" }),
      donation("6", now - 20),
      donation("6", now - 25),
    ] },
    // A repeated cause keeps its first entry.
    { id: "29", recentDonors: [donation("9", now - 1)] },
    { id: "v2-28", recentDonors: [donation("1", now - 1)] },
  ] } };
  const donations = parseHomeRecentDonations(result, ["v2-29", "v2-26", "v2-28"]);
  assert.deepEqual([...donations.keys()], ["v2-29", "v2-26"]);
  assert.deepEqual(donations.get("v2-29"), [
    { id: "3", amountStroops: "50000000", createdAt: String(now - 30), display: { kind: "anonymous" } },
    { id: "1", amountStroops: "50000000", createdAt: String(now - 60), display: { kind: "public_handle", handle: "jamamam" } },
  ], "newest first, two at most, and nothing but the printed fields survives");
  assert.deepEqual(donations.get("v2-26"), [donation("6", now - 20)], "future, invalid handle, unknown display, zero or fractional amounts and repeats are dropped");
  for (const broken of [null, { ok: false }, { ok: true }, { ok: true, page: { now: "x", causes: [] } }, { ok: true, page: { now: String(now), causes: {} } }])
    assert.throws(() => parseHomeRecentDonations(broken, ["v2-29"]), /Recent donations unavailable/);
});

test("the LIVE strip asks only for the Cause v2 causes among Home's first eight open ones, in Home's order", async () => {
  const originalFetch = globalThis.fetch;
  const seen: string[] = [];
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    seen.push(String(input));
    return Response.json({ ok: true, page: { now: String(now), causes: [{ id: "29", recentDonors: [donation("1", now - 5)] }] } });
  }) as typeof fetch;
  try {
    assert.equal(HOME_TICKER_CAUSES, 8);
    const open = [cause("v2-29"), cause("7"), cause("v2-26"), cause("v2-25"), cause("v2-24"), cause("v2-23"), cause("v2-22"), cause("v2-21"),
      cause("v2-20")];
    assert.deepEqual(homeTickerCauses(open).map(row => row.id), open.slice(0, 8).map(row => row.id));
    const donations = await readHomeRecentDonations(open, new AbortController().signal);
    assert.deepEqual(seen, ["/api/public/cause-campaign-v2/recent-donations?ids=29,26,25,24,23,22,21"]);
    assert.deepEqual([...donations.keys()], ["v2-29"]);

    // A Realtime push re-reads under its own moment, so every open Home shares one fresh edge copy; junk is never sent.
    seen.length = 0;
    await readHomeRecentDonations(open, new AbortController().signal, "1797059132000");
    await readHomeRecentDonations(open, new AbortController().signal, "x&ids=1");
    assert.deepEqual(seen, ["/api/public/cause-campaign-v2/recent-donations?ids=29,26,25,24,23,22,21&at=1797059132000",
      "/api/public/cause-campaign-v2/recent-donations?ids=29,26,25,24,23,22,21"]);

    // The web version's cause popup asks for four of its one cause, and keeps four.
    seen.length = 0;
    const hashes = ["a", "b", "c", "d", "e"].map(letter => letter.repeat(64));
    globalThis.fetch = (async (input: RequestInfo | URL) => {
      seen.push(String(input));
      return Response.json({ ok: true, page: { now: String(now), causes: [{ id: "29", recentDonors: hashes.map((hash, index) => donation(hash, now - index)) }] } });
    }) as typeof fetch;
    const popup = await readHomeRecentDonations([cause("v2-29")], new AbortController().signal, "1797059132000", CAUSE_POPUP_ROWS);
    assert.deepEqual(seen, ["/api/public/cause-campaign-v2/recent-donations?ids=29&at=1797059132000&rows=4"]);
    assert.deepEqual(popup.get("v2-29")?.map(row => row.id), hashes.slice(0, 4));
    assert.equal((await readHomeRecentDonations([cause("v2-29")], new AbortController().signal)).get("v2-29")?.length, 2, "Home's strip keeps two");

    seen.length = 0;
    assert.equal((await readHomeRecentDonations([cause("7"), cause("8")], new AbortController().signal)).size, 0);
    assert.equal((await readHomeRecentDonations([], new AbortController().signal)).size, 0);
    assert.deepEqual(seen, [], "no Cause v2 cause, no request");

    globalThis.fetch = (async () => new Response("{}", { status: 503 })) as typeof fetch;
    await assert.rejects(readHomeRecentDonations([cause("v2-29")], new AbortController().signal), /Recent donations unavailable/);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("a Cause v2 catalog row's donations, if ever sent, pass the same check as Cause v1's", async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = (async (input: RequestInfo | URL) => String(input).startsWith("/api/public/cause-campaign-v1/catalog")
    ? Response.json({ ok: true, page: { contractId, now: String(now), nextBefore: null, causes: [] } })
    : Response.json({ ok: true, page: { contractId, now: String(now), nextOffset: null, causes: [
      { ...cause("2"), recentDonors: [donation("1", now - 5, { kind: "wallet", address: "GABC" }), donation("2", now - 6, { kind: "anonymous" }, { wallet: "GABC" })] },
      { ...cause("3"), recentDonors: "not a list" },
    ] } })) as typeof fetch;
  try {
    const catalog = await readPublicHomeCauses(new AbortController().signal);
    const byId = new Map(catalog.causes.map(row => [row.id, row]));
    assert.deepEqual(byId.get("v2-2")?.recentDonors, [donation("2", now - 6)]);
    assert.equal("recentDonors" in (byId.get("v2-3") ?? {}), false);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("a card on Donate, Saved or an organizer's page opens the popup only for a cause that takes gifts now, never an earlier one", () => {
  const open = cause("v3-7", { state: "Funding", paused: false });
  assert.deepEqual(cardPeek(open, String(now)), { cause: open, now: String(now) });
  // Past its goal a Cause v5 still takes gifts; an earlier one is full.
  assert.ok(cardPeek(cause("v5-7", { state: "Funding", netTotal: "200000000" }), String(now)));
  for (const [why, card] of Object.entries({
    "a Cause v1": cause("7", { state: "Funding" }), "a Cause v2, whose page the web version opens too": cause("v2-7", { state: "Funding", paused: false }), full: cause("v3-7", { state: "Funding", netTotal: "100000000" }),
    paused: cause("v3-7", { state: "Funding", paused: true }), "past its deadline": cause("v3-7", { state: "Funding", fundingDeadline: String(now) }),
    "not open yet": cause("v3-7", { state: "Funding", createdAt: String(now + 1) }),
    "awaiting proof": cause("v3-7", { state: "AwaitingProof" }), "giving refunds": cause("v3-7", { state: "Refunding" }), released: cause("v4-7", { state: "Released" }),
  })) assert.equal(cardPeek(card, String(now)), undefined, why);
  // The gate is asked by every card, and the tap is the popup's only when the card has one: a modified click and the web version keep the link.
  const source = readFileSync(new URL("../components/CausePeek.tsx", import.meta.url), "utf8");
  assert.match(source, /if \(web \|\| event\.defaultPrevented \|\| event\.metaKey \|\| event\.ctrlKey \|\| event\.shiftKey \|\| event\.altKey \|\| !causes\.some\(cause => cause\.id === id && cause\.peek\)\) return;/);
  // With Data Saver or on a slow connection the popup fetches nothing ahead.
  assert.match(source, /if \(id && ahead\) loadDonateScreen\(id\);/);
  assert.match(source, /href=\{page\} prefetch=\{ahead\}/, "Full page: the whole page");
  assert.match(source, /href=\{donate\} prefetch=\{ahead && \(stayed\?\.signedIn \|\| undefined\)\}/, "Donate: whole for somebody signed in, else its loading frame");
  assert.match(source, /ahead = extras && stayed\?\.on === id;/, "only for the cause the popup stays on");
  assert.match(source, /tapped \? OPEN_MS : 1_000\)/, "one reached by a swipe waits a second, so a look through the row does not fetch every page");
});

test("the peek's organizer row takes the organizer, never a rating summed over Home's open-only catalog [C1]", async () => {
  // Home lists only open causes, and an open (Funding) cause never carries ratings, so a rating summed from these
  // rows stayed empty for organizers whose rated causes are finished. The peek now reads each organizer's profile
  // aggregate when it opens (lib/ui/usePublicOrganizerRatings.ts), the figure the profile and the cause page show.
  const organizer = `G${"B".repeat(55)}`;
  const row = (id: string, ratings: unknown) => ({ ...cause(id), creatorWallet: organizer, creatorUsername: "readers_club",
    location: "Jakarta, ID", ratings });
  const catalog = await readHomeCausePages(async () => page([row("3", { count: 3, sum: 12 }), row("2", { count: 0, sum: 0 })] as HomeCause[], null));
  assert.deepEqual(catalog.causes.map(item => item.organizer), [
    { wallet: organizer, handle: "readers_club", place: "Jakarta, ID" },
    { wallet: organizer, handle: "readers_club", place: "Jakarta, ID" },
  ]);
  const peek = readFileSync(new URL("../components/CausePeek.tsx", import.meta.url), "utf8");
  assert.match(peek, /usePublicOrganizerRatings\(causes\.map\(item => item\.organizer\?\.wallet\), cause\?\.organizer\?\.wallet\)/,
    "the organizer of the cause in view is read first");
  assert.match(peek, /rating=\{item\.organizer \? ratings\.get\(item\.organizer\.wallet\) \?\? null : null\}/);
  const hook = readFileSync(new URL("../lib/ui/usePublicOrganizerRatings.ts", import.meta.url), "utf8");
  assert.match(hook, /fetch\(`\/api\/public\/cause-organizers\/\$\{wallet\}\?scope=peek`/, "the summary, from the peek's share of the bounded reads");
  assert.match(hook, /while \(waiting\.length && !controller\.signal\.aborted\) \{/, "one organizer at a time");
  assert.equal(nextOrganizer(["a", "b", "c"], "c"), "c");
  assert.equal(nextOrganizer(["a", "b"], "z"), "a");
  assert.equal(nextOrganizer(["a", "b"], null), "a");
  assert.equal(nextOrganizer([], "a"), undefined);
  // The route keeps refused, failed, timed-out and degraded [C11] answers out of the edge cache.
  const route = readFileSync(new URL("../app/api/public/cause-organizers/[wallet]/route.ts", import.meta.url), "utf8");
  // ...nor a profile whose Activity · Organizer read failed (scripts/organizer-activity.test.mts).
  assert.match(route, /\{ headers: profile && !profile\.degraded && \(scope !== "profile" \|\| profile\.activity !== null\) \? edge : headers \}/);
  assert.match(route, /scope !== "profile" && scope !== "peek"/);
  assert.equal(organizerSummaryRating({ handle: "x", rating: { figure: "4.7", count: 6 } })?.figure, "4.7");
  assert.equal(organizerSummaryRating({ rating: { figure: null, count: 0 } })?.count, 0);
  for (const bad of [null, { rating: null }, { rating: { figure: "9.9", count: 1 } }, { rating: { figure: "4.0", count: -1 } }, { rating: "4.0" }])
    assert.equal(organizerSummaryRating(bad), null);
});
