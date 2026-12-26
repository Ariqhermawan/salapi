import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { appRequire } from "./app-require.ts";
import { shortOverWhole } from "../lib/cause-v2-catalog.ts";
import { causeV5CatalogCause } from "../lib/cause-v5-card.ts";
import { giveView } from "../lib/cause-v5-give-preview.ts";
import { causesClosestFirst, causeTakesGifts, donatePicks, webCauseHighlights } from "../lib/donate-catalog.ts";
import { homeCausePickLists, homeCausePicks, homeCauseProgress, homeCausesClosestFirst, homeTickerDonations, openHomeCauses, readHomeListedCauses,
  readHomeRecentDonations, readPublicHomeCauses, type HomeCause } from "../lib/home-campaigns.ts";
import { PROTOTYPE_CAUSES, type PrototypeCause } from "../lib/prototype-causes.ts";

/*
 * Cause v5 in Home, Causes and Saved: in every list once its switch is `default`, nowhere before, and open past its goal
 * until its deadline, where a v3 or v4 cause is full (lib/cause-deployment.ts causeHasRoom).
 */

const now = 2_000_000, DAY = 86_400;
const contractId = "CAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAABSC4";
const signal = () => new AbortController().signal;

type Row = Record<string, unknown> & { id: string };
function row(id: string, age: number, more: Record<string, unknown> = {}): Row {
  return { id, title: `Cause ${id}`, category: "Medical", summary: "Care.", creatorWallet: "G" + "A".repeat(55), creatorUsername: null,
    location: "Manila, PH", coverSrc: "https://media.example/cause.jpg", media: [], createdAt: String(now - age),
    fundingDeadline: String(now + DAY), goal: "1000", total: "100", netTotal: "100", goalUsdCents: null,
    donorCount: 1, recentDonorCount: 0, state: "Funding", paused: false, recurring: false, ...more };
}
const answer = (listed: boolean, causes: Row[] = [], nextOffset: string | null = null) => Response.json({ ok: true, role: "current", listed,
  page: { contractId, now: listed ? String(now) : "0", nextOffset, causes } });
/** The catalogs once USDC is the main list: v3 and v4 with a cause each, and v5 as `v5` answers for its offset. */
const catalogs = (v5: (offset: number) => Response) => (url: string) => {
  const at = new URL(url, "https://salapi.invalid"), key = /cause-campaign-(v\d)\/catalog$/.exec(at.pathname)?.[1];
  if (key === "v3") return answer(true, [row("3", 30)]);
  if (key === "v4") return answer(true, [row("4", 20)]);
  if (key === "v5") return v5(Number(at.searchParams.get("offset")));
  throw new Error(`Not asked in this phase: ${url}`);
};
async function withFetch<T>(read: (url: string) => Response, run: () => Promise<T>): Promise<T> {
  const original = globalThis.fetch;
  globalThis.fetch = (async (input: RequestInfo | URL) => read(String(input))) as typeof fetch;
  try { return await run(); } finally { globalThis.fetch = original; }
}
type Read = { causes: Array<{ source: string; cause: { id: string } }>; now: string };
function causesScreen(read: (url: string) => Response) {
  const seen: string[] = [];
  const screen = appRequire({ globals: { fetch: async (input: RequestInfo | URL) => { seen.push(String(input)); return read(String(input)); } } })<{
    readCausesCatalog(signal: AbortSignal, options: { archive: boolean; usdcPhase?: boolean; savedIds?: () => Promise<string[]> }): Promise<Read>;
    catalogCauseViews(catalog: Read, prices: null): PrototypeCause[] }>("@/components/screens/CauseV1CausesScreen");
  return { seen, ids: async (options: Parameters<typeof screen.readCausesCatalog>[1]) =>
    [...(await screen.readCausesCatalog(signal(), options)).causes].map(({ source, cause }) => `${source}-${cause.id}`), screen };
}

test("Home and Causes hold v5 beside v3 and v4 once it is listed, newest first; preview and off add nothing", async () => {
  const listed = catalogs(() => answer(true, [row("7", 10), row("6", 40, { state: "Closed" })]));
  const home = await withFetch(listed, () => readPublicHomeCauses(signal()));
  assert.deepEqual(home.causes.map(cause => cause.id), ["v5-7", "v4-4", "v3-3"]);
  assert.deepEqual(await causesScreen(listed).ids({ archive: false }), ["v5-7", "v4-4", "v3-3", "v5-6"]);
  // `preview` and `off` give one answer, an empty page that is not listed: both screens read as they did before.
  const hidden = catalogs(() => answer(false));
  assert.deepEqual((await withFetch(hidden, () => readPublicHomeCauses(signal()))).causes.map(cause => cause.id), ["v4-4", "v3-3"]);
  assert.deepEqual(await causesScreen(hidden).ids({ archive: false }), ["v4-4", "v3-3"]);
  // Even a page that carries causes shows none of them while it does not say it is listed.
  assert.deepEqual((await withFetch(catalogs(() => answer(false, [row("7", 10)])), () => readPublicHomeCauses(signal()))).causes.length, 2);
});

test("a list that misses a cause says so on Home and Causes, and an empty one is never \"no causes\"", async () => {
  const short = (causes: Row[]) => Response.json({ ok: true, partial: true, role: "current", listed: true, page: { contractId, now: String(now), nextOffset: null, causes } });
  const one = catalogs(() => short([row("7", 10)])), whole = catalogs(() => answer(true, [row("7", 10)])), read = (from: typeof one) => withFetch(from, () => readPublicHomeCauses(signal()));
  const screen = async (from: typeof one) => (await causesScreen(from).screen.readCausesCatalog(signal(), { archive: false }) as { partial?: true }).partial;
  assert.deepEqual([(await read(one)).partial, (await read(whole)).partial, await screen(one), await screen(whole)], [true, undefined, true, undefined]);
  // Over the whole list already drawn: a gift to a cause that was read shows, and the cause that was missed stays.
  assert.deepEqual(shortOverWhole([row("8", 5), row("7", 10)], [row("7", 10, { total: "200" })], cause => cause.id).map(cause => [cause.id, cause.total]), [["8", "100"], ["7", "200"]]);
  for (const file of ["../app/page.tsx", "../components/screens/CauseV1CausesScreen.tsx"]) assert.match(readFileSync(new URL(file, import.meta.url), "utf8"), /shortOverWhole\((drawn|current)\.causes, (result|next)\.causes, /);
  const none = (v5: Response) => (url: string) => url.includes("/cause-campaign-v5/") ? v5 : answer(true);
  assert.equal(await withFetch(none(answer(true)), () => readHomeListedCauses(signal())), false);
  await assert.rejects(withFetch(none(short([])), () => readHomeListedCauses(signal())));
});

test("a v5 cause that pays its donors back says Refunds open, and nothing offers to give to it", async () => {
  const view = giveView("open"), state = (state: typeof view.state, poolUnits: string) => causeV5CatalogCause({ ...view, state, poolUnits })?.state;
  assert.deepEqual([state("Open", "1"), state("Paused", "1"), state("Refunding", "1"), state("Refunding", "0"), state("Ended", "1"), state("Frozen", "1"), state("Closed", "0")],
    ["Funding", "Funding", "Refundable", "Closed", "Closed", "Closed", "Closed"]);
  const listed = catalogs(() => answer(true, [row("7", 10, { state: "Refundable" }), row("8", 5, { fundingDeadline: String(now) })])), causes = causesScreen(listed).screen;
  const cards = causes.catalogCauseViews(await causes.readCausesCatalog(signal(), { archive: false }), null).filter(cause => cause.id.startsWith("v5-"));
  assert.deepEqual(cards.map(cause => [cause.id, cause.status, causeTakesGifts(cause)]), [["v5-8", "Closed", false], ["v5-7", "Refunds open", false]]);
  assert.deepEqual(donatePicks(cards), []);
  assert.ok((await withFetch(listed, () => readPublicHomeCauses(signal()))).causes.every(cause => cause.id !== "v5-7"), "Home lists only what takes gifts");
});

test("a v5 list that cannot be read is an error, as a v3 or v4 one is: a cause never drops out without a word", async () => {
  const down = catalogs(() => new Response("{}", { status: 503 }));
  // Home and Causes then ask the earlier catalogs, which this phase calls the archive: the USDC failure stands.
  const archive = (url: string) => /-v[12]\//.test(url) ? Response.json({ ok: true, role: "archive", listed: true, page: { contractId, now: String(now),
    nextBefore: null, nextOffset: null, trendingAsOf: null, causes: [] } }) : down(url);
  await assert.rejects(withFetch(archive, () => readPublicHomeCauses(signal())));
  await assert.rejects(causesScreen(archive).ids({ archive: false }));
});

test("more than one page of v5 causes: a cause that is on two pages of different ages is drawn once", async () => {
  // A cause launched between the two reads pushes the last one of the first page onto the second.
  const first = Array.from({ length: 20 }, (_, index) => row(String(40 - index), index + 1));
  const read = catalogs(offset => offset === 0 ? answer(true, first, "20") : answer(true, [row("21", 20), row("20", 21)]));
  const home = (await withFetch(read, () => readPublicHomeCauses(signal()))).causes.map(cause => cause.id).filter(id => id.startsWith("v5-"));
  assert.equal(home.length, 21);
  assert.equal(new Set(home).size, 21);
  const causes = (await causesScreen(read).ids({ archive: false })).filter(id => id.startsWith("v5-"));
  assert.deepEqual([causes.length, new Set(causes).size], [21, 21]);
});

test("Home's check for any cause at all counts v5 once it is listed", async () => {
  const empty = (v5: Response) => (url: string) => url.includes("-v5/") ? v5 : answer(true);
  assert.equal(await withFetch(empty(answer(true, [row("7", 10)])), () => readHomeListedCauses(signal())), true);
  assert.equal(await withFetch(empty(answer(false)), () => readHomeListedCauses(signal())), false);
});

test("Saved: a v5 cause in the list is drawn once; only the others are read by their id", async () => {
  const sample = giveView("open");
  const byId = (id: string) => Response.json({ ok: true, cause: { ...sample, routeId: `v5-${id}`,
    page: { ...sample.page, photos: sample.page!.photos.map(path => `https://media.example${path}`) } } });
  const read = (list: Response) => (url: string) => {
    const id = /cause-campaign-v5\/(\d+)$/.exec(url)?.[1];
    return id ? byId(id) : catalogs(() => list)(url);
  };
  const options = { archive: true, usdcPhase: true, savedIds: async () => ["v5-7", "v5-9", "v3-3"] };
  // v5-9 is hidden from the lists by its organizer: its card still stands in Saved.
  const listed = causesScreen(read(answer(true, [row("7", 10)])));
  assert.deepEqual((await listed.ids(options)).toSorted(), ["v3-3", "v4-4", "v5-7", "v5-9"]);
  assert.deepEqual(listed.seen.filter(url => !url.includes("/catalog")), ["/api/public/cause-campaign-v5/9"]);
  // In `preview` the list holds none, so each is read by its id, as before.
  const preview = causesScreen(read(answer(false)));
  assert.deepEqual((await preview.ids(options)).toSorted(), ["v3-3", "v4-4", "v5-7", "v5-9"]);
});

const home = (id: string, netTotal: string, more: Partial<HomeCause> = {}): HomeCause => ({ id, title: id, category: "Medical", coverSrc: null,
  createdAt: String(now - DAY), fundingDeadline: String(now + DAY), goal: "1000", total: netTotal, netTotal, recentDonorCount: 0, state: "Funding", paused: false, ...more });
/** The same causes as the Causes page's cards. */
const cards = (causes: HomeCause[]): PrototypeCause[] => causes.map(cause => ({ ...PROTOTYPE_CAUSES[0], id: cause.id, status: "Funding", donors: cause.donorCount ?? 0,
  pick: { createdAt: cause.createdAt, now: String(now), goal: cause.goal, total: cause.total, netTotal: cause.netTotal, recentDonorCount: cause.recentDonorCount,
    fundingDeadline: cause.fundingDeadline } }));
const ids = (causes: readonly { id: string }[]) => causes.map(cause => cause.id);

test("a v5 cause at 100% and at 120% of its goal still takes gifts, until its deadline; a v3 or v4 cause at its goal does not", () => {
  const causes = [home("v5-1", "1000"), home("v5-2", "1200"), home("v5-3", "999"), home("v3-1", "1000"), home("v3-2", "999"), home("v4-1", "1200"), home("v4-2", "1")];
  assert.deepEqual(ids(openHomeCauses({ causes, now: String(now) })), ["v5-1", "v5-2", "v5-3", "v3-2", "v4-2"]);
  assert.deepEqual(ids(cards(causes).filter(causeTakesGifts)), ["v5-1", "v5-2", "v5-3", "v3-2", "v4-2"]);
  // Its deadline, a pause and its end still close it.
  const over = [home("v5-1", "1200", { fundingDeadline: String(now) }), home("v5-2", "1200", { paused: true }), home("v5-3", "1200", { state: "Closed" })];
  assert.deepEqual(openHomeCauses({ causes: over, now: String(now) }), []);
  assert.equal(cards(causes).filter(cause => causeTakesGifts({ ...cause, status: "Closed" })).length, 0);
  assert.equal(homeCauseProgress(causes[1]), 100, "the bar is full, never past its end");
});

test("past its goal a v5 cause can be Trending and New, is never Almost there, and comes after the causes still short of theirs", () => {
  const met = home("v5-2", "1200", { recentDonorCount: 5, donorCount: 9 });
  const causes = [met, home("v5-1", "1000"), home("v3-1", "600"), home("v4-1", "900"), home("v4-2", "100")];
  const lists = homeCausePickLists(causes, String(now));
  assert.deepEqual(ids(lists.trending), ["v5-2"]);
  assert.ok(ids(lists.new).includes("v5-2"));
  assert.deepEqual(ids(lists.almost), ["v4-1", "v3-1"]);
  assert.deepEqual(homeCausePicks(causes, "All", String(now)).map(({ kind }) => kind), ["trending", "new", "almost"]);
  const closest = ["v4-1", "v3-1", "v4-2", "v5-2", "v5-1"];
  assert.deepEqual(ids(homeCausesClosestFirst(causes)), closest);
  assert.deepEqual(ids(causesClosestFirst(cards(causes))), closest);
  const web = webCauseHighlights(cards(causes));
  assert.deepEqual(ids(web.slots.find(slot => slot.kind === "closest")!.causes), closest);
  assert.deepEqual([[...web.trending], web.almost.has("v5-2")], [["v5-2"], false]);
  assert.deepEqual(ids(donatePicks(cards(causes)).find(pick => pick.kind === "trending")!.causes), ["v5-2"]);
});

test("the LIVE strip asks v5 for its own causes and keeps its gifts, which are USDC", async () => {
  const seen: string[] = [], causes = [home("v5-7", "1200"), home("v4-4", "1")];
  const gift = { id: "1", amountStroops: "50000000", createdAt: String(now - 5), display: { kind: "anonymous" } };
  const donations = await withFetch(url => {
    seen.push(url);
    const [, deployment, id] = /cause-campaign-(v\d)\/recent-donations\?ids=(\d+)$/.exec(url)!;
    return Response.json({ ok: true, page: { deployment, now: String(now), causes: [{ id, recentDonors: [gift] }] } });
  }, () => readHomeRecentDonations(causes, signal()));
  assert.deepEqual(seen, ["/api/public/cause-campaign-v4/recent-donations?ids=4", "/api/public/cause-campaign-v5/recent-donations?ids=7"]);
  assert.deepEqual([...donations.keys()].toSorted(), ["v4-4", "v5-7"]);
  assert.deepEqual(ids(homeTickerDonations(causes, donations, true).map(({ cause }) => cause)).toSorted(), ["v4-4", "v5-7"], "kept where only dollars show");
});
