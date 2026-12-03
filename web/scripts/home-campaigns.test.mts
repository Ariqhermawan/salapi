import assert from "node:assert/strict";
import test from "node:test";
import { homeCauseHref, homeCausePicks, homeCauseProgress, homePickCategories, openHomeCauses, readHomeCausePages, readHomeListedCauses, readPublicHomeCauses, type HomeCause } from "../lib/home-campaigns.ts";

const now = 2_000_000;
const contractId = "CAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAABSC4";

function cause(id: string, fields: Partial<HomeCause> = {}): HomeCause {
  return { id, title: `Cause ${id}`, category: "Medical", coverSrc: null, createdAt: String(now - 86_400),
    fundingDeadline: String(now + 1), goal: "100000000", netTotal: "1000000", recentDonorCount: 0, ...fields };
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
  assert.deepEqual(homePickCategories(list), ["All", "Medical", "Education"]);
  assert.deepEqual(homeCausePicks(list, "All", String(now)).map(({ kind, cause }) => [kind, cause.id]), [
    ["trending", "4"], ["new", "3"], ["almost", "2"],
  ]);
  assert.deepEqual(homeCausePicks(list, "Education", String(now)).map(({ kind, cause }) => [kind, cause.id]), [["trending", "3"]]);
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
  assert.deepEqual(homePickCategories(active), ["All", "Medical"]);
});

test("Home routes v2 causes to their versioned detail page and keeps v1 links stable", () => {
  assert.equal(homeCauseHref("v2-12"), "/cause/v2-12");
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
