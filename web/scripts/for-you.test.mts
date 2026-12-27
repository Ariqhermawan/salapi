import test from "node:test";
import assert from "node:assert/strict";
import { appRequire } from "./app-require.ts";
import { causeDeploymentsStub } from "./cause-deployments-stub.mts";
import { FOR_YOU_SIZE, forYouPicks, type ForYouCause, type ForYouSignals } from "../lib/for-you.ts";

// "For you" on Causes (owner decision 14 Dec 2026). A catalog shaped like Production's: two causes in each of six
// categories, one organizer each.
const NOW = 1_797_200_000;
const DAY = 86_400;
const CATEGORIES = ["Medical", "Education", "Family", "Community", "Care & meals", "Disaster relief"];
const catalog: ForYouCause[] = CATEGORIES.flatMap((category, c) => [0, 1].map(n => ({
  id: `v3-${c * 2 + n + 1}`, title: `${category} ${n + 1}`, category, place: n ? "Cebu, Philippines" : "Bandung, West Java, Indonesia",
  donors: 3 + c + n * 5, status: "Funding",
  pick: { createdAt: String(NOW - (c * 2 + n + 1) * DAY), goal: "1000000000", recentDonorCount: c + n, recentDonors72h: n, recentNetTotal: "0" },
})));
const signals = (donated: [string, number][], followed: string[] = []): ForYouSignals =>
  ({ donated: donated.map(([id, daysAgo]) => ({ id, at: NOW - daysAgo * DAY })), followed });
const category = (id: string) => catalog.find(cause => cause.id === id)!.category;

test("no gift in the catalog: no row, the general order stands", () => {
  assert.deepEqual(forYouPicks(catalog, signals([]), NOW, "2026-12-14"), []);
  assert.deepEqual(forYouPicks(catalog, signals([], ["v3-3"]), NOW, "2026-12-14"), [], "a follow alone opens no row");
  assert.deepEqual(forYouPicks(catalog, signals([["v9-99", 1]]), NOW, "2026-12-14"), [], "a cause no longer listed adds nothing");
});

test("a gift to Medical 1 brings Medical 2 first, named after it, and never offers the cause given to", () => {
  const picks = forYouPicks(catalog, signals([["v3-1", 2]]), NOW, "2026-12-14");
  assert.equal(picks.length, FOR_YOU_SIZE);
  assert.deepEqual(picks[0], { id: "v3-2", reason: { kind: "gave", title: "Medical 1" } });
  assert.equal(new Set(picks.map(pick => pick.id)).size, picks.length, "no cause twice");
  assert.ok(!picks.some(pick => pick.id === "v3-1"), "the cause given to stays in its category row only");
  assert.equal(picks[3].reason.kind, "fresh", "every fourth card is for a cause few have helped");
  assert.equal(picks[7].reason.kind, "fresh");
});

test("the personal share grows with the viewer's gifts and never fills the row", () => {
  const personal = (donated: [string, number][], followed: string[] = []) =>
    forYouPicks(catalog, signals(donated, followed), NOW, "2026-12-14").filter(pick => pick.reason.kind === "gave" || pick.reason.kind === "follow").length;
  const one = personal([["v3-1", 1]]);
  const three = personal([["v3-1", 1], ["v3-3", 2], ["v3-5", 3]]);
  assert.ok(three > one, `three gifts (${three}) give more personal cards than one (${one})`);
  assert.ok(three <= 6, "the fresh cards are always kept");
  const fresh = forYouPicks(catalog, signals([["v3-1", 1], ["v3-3", 2], ["v3-5", 3]]), NOW, "2026-12-14");
  assert.deepEqual([fresh[3].reason.kind, fresh[7].reason.kind], ["fresh", "fresh"]);
});

test("a cause given to is never offered, even when it is the most popular", () => {
  const hot = catalog.map(cause => cause.id === "v3-1" ? { ...cause, pick: { ...cause.pick!, recentDonorCount: 50, recentDonors72h: 40 } } : cause);
  const picks = forYouPicks(hot, signals([["v3-1", 1], ["v3-12", 9]]), NOW, "2026-12-14");
  assert.ok(!picks.some(pick => pick.id === "v3-1" || pick.id === "v3-12"));
});

test("a followed organizer's cause is offered with its own reason", () => {
  const picks = forYouPicks(catalog, signals([["v3-1", 1]], ["v3-7"]), NOW, "2026-12-14");
  assert.ok(picks.some(pick => pick.id === "v3-7" && pick.reason.kind === "follow"));
});

test("only open causes, and the same order all day for the same viewer", () => {
  const closed = catalog.map(cause => cause.id === "v3-2" ? { ...cause, status: "Closed" } : cause);
  const picks = forYouPicks(closed, signals([["v3-1", 1]]), NOW, "2026-12-14");
  assert.ok(!picks.some(pick => pick.id === "v3-2"));
  assert.deepEqual(forYouPicks(catalog, signals([["v3-1", 1]]), NOW, "2026-12-14"),
    forYouPicks(catalog, signals([["v3-1", 1]]), NOW + 3_600, "2026-12-14"));
});

test("two neighbours never share a category when another card can swap in", () => {
  for (const donated of [[["v3-1", 1]], [["v3-1", 1], ["v3-3", 1], ["v3-5", 40]]] as [string, number][][]) {
    const picks = forYouPicks(catalog, signals(donated, ["v3-2", "v3-4"]), NOW, "2026-12-15");
    for (let i = 1; i < picks.length; i++) assert.notEqual(category(picks[i].id), category(picks[i - 1].id), `cards ${i - 1} and ${i}`);
  }
});

test("a recent gift outweighs an old one, so its category comes first", () => {
  const picks = forYouPicks(catalog, signals([["v3-1", 90], ["v3-3", 1], ["v3-5", 120]]), NOW, "2026-12-14");
  assert.equal(picks[0].id, "v3-4");
  assert.deepEqual(picks[0].reason, { kind: "gave", title: "Education 1" });
});

test("For you starts from what this device last read for the account; a guest asks for nothing", () => {
  const kept = { ok: true, ownerId: "owner", donated: [{ id: "v3-1", at: 1 }], followedWallets: ["G"] };
  const first = (cookie: string | null, copy: unknown, enabled = true) => {
    let state: unknown;
    const { useForYouSignals: read } = appRequire({ stubs: {
      react: { useState: (start: () => unknown) => [state = start(), () => {}], useEffect: () => {} },
      "@/lib/ui/session-owner": { sessionCookieOwner: () => cookie },
      "@/lib/ui/private-read": { keptForYou: (owner: string) => owner === "owner" ? copy : null },
    } })<{ useForYouSignals(enabled: boolean): unknown }>("@/lib/ui/useForYouSignals");
    read(enabled);
    return state;
  };
  assert.deepEqual(first("owner", kept), { status: "ready", donated: kept.donated, followedWallets: ["G"] });
  assert.deepEqual(first("owner", null), { status: "loading" });
  assert.deepEqual(first("someone else", kept), { status: "loading" });
  assert.deepEqual([first(null, kept), first("owner", kept, false)], [{ status: "none" }, { status: "none" }]);
});

test("a gift to a Cause v5 counts like any other, and one to Cause v1 or a contract that is not pinned does not", async () => {
  const wallet = "GBZKV6ES57B5SWSWOOUNLYHXRFKJHJQHP73JRUOF33RXHPLMJCRGWO57", confirmed_at = "2026-12-20T00:00:00.000Z";
  const rows: Record<string, unknown[]> = { organizer_follows: [{ organizer_wallet: wallet }],
    cause_campaign_v2_operations: ["CV5", "CV3", "CV1", "COTHER"].map((contract_id, at) => ({ contract_id, campaign_id: String(at + 1), confirmed_at })) };
  const { readForYouSignals } = appRequire({ stubs: {
    "@/lib/server/accountWallet": { readAccountWallet: async () => ({ ok: true, ownerId: "owner" }) },
    "@/lib/server/causeDeployments": causeDeploymentsStub({ v1: "CV1", v3: "CV3", v5: "CV5" }),
    "@/lib/supabase/admin": { createSupabaseAdmin: () => ({ from: (table: string) => {
      const query: Record<string, unknown> = new Proxy({}, { get: (_, key) => key === "then" ? (done: (value: unknown) => void) => done({ data: rows[table], error: null }) : () => query });
      return query;
    } }) },
  } })<typeof import("../lib/server/forYou.ts")>("@/lib/server/forYou");
  const at = Date.parse(confirmed_at) / 1000;
  assert.deepEqual(await readForYouSignals(), { ok: true, ownerId: "owner", donated: [{ id: "v5-1", at }, { id: "v3-2", at }], followedWallets: [wallet] });
});
