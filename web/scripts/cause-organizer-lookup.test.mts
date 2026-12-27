import test from "node:test";
import assert from "node:assert/strict";
import { appRequire } from "./app-require.ts";
import { causeDeploymentsStub, controlsStub } from "./cause-deployments-stub.mts";

function harness(rowCount = 1, failFirstRead = false, handle: unknown = "registered_handle",
  options: { failVerify?: "v1" | "v2" | "v3" | "v5" | "both"; pinned?: { v1?: string | null; v2?: string | null; v3?: string | null; v5?: string | null };
    phase?: "off" | "preview" | "default"; /** Changes one Cause v5 record. */ v5?: (id: bigint) => Record<string, unknown>; v3Token?: string; d4?: { id: string }[] | null;
    /** What an admin did, by `<contract>:<id>`; null: not readable. */ controls?: Parameters<typeof controlsStub>[0] } = {}) {
  let release: () => void;
  const gate = new Promise<void>(resolve => { release = resolve; });
  const count = { username: 0, campaign: 0, publications: 0, verify: 0, v2Reviews: [] as [string | null, string[]][] };
  const projectCatalog = (value: { id: string; metadataHash: string; stages: { ratingsCount: number; ratingsSum: number }[] },
    row: { metadataHash: string }) => value.metadataHash === row.metadataHash
    ? { id: value.id, createdAt: "1800000000", ratings: value.stages.reduce((totals, stage) => ({
      count: totals.count + stage.ratingsCount, sum: totals.sum + stage.ratingsSum,
    }), { count: 0, sum: 0 }) } : null;
  const modules: Record<string, unknown> = {
    "@/lib/cause-campaign-v1": { parseCauseV1Campaign: (value: unknown) => value },
    "@/lib/cause-campaign-v2": { parseCauseV2Campaign: (value: unknown) => value },
    "@/lib/server/causeCampaignV1": { verifiedCauseV1Deployment: async () => {
      count.verify++;
      if (options.failVerify === "v1" || options.failVerify === "both") throw new Error("Temporary Cause v1 RPC error.");
      return "v1";
    }, projectCauseV1CatalogCause: projectCatalog },
    "@/lib/server/causeCampaignV2": { verifiedCauseDeployment: async (deployment: { key: string; contractId: string }) => {
      count.verify++;
      if (options.failVerify === deployment.key || (options.failVerify === "both" && deployment.key === "v2")) throw new Error(`Temporary Cause ${deployment.key} RPC error.`);
      return deployment.contractId;
    }, projectCauseV2CatalogCause: projectCatalog },
    "@/lib/server/publicCatalogSnapshot": { publicCatalogSnapshot: (_key: string[], read: unknown) => read },
    "@/lib/server/causeV5Rollout": { causeV5Phase: () => options.phase ?? "off" },
    "@/lib/server/causeCampaignV5": { verifiedCauseV5: async () => {
      count.verify++;
      if (options.failVerify === "v5") throw new Error("Temporary Cause v5 RPC error.");
      return { contractId: "v5" };
    } },
    // Already in its parsed shape below.
    "@/lib/cause-campaign-v5": { parseCauseV5Campaign: (value: unknown) => value },
    "@/lib/server/causeV5Pages": { causeV5PageOf: () => ({ photos: ["/cover.webp"], location: "Cebu" }) },
    // Every pinned deployment is read; an unpinned one is skipped (lib/server/causeDeployments.ts).
    "@/lib/server/causeDeployments": causeDeploymentsStub({ v1: "v1", v2: "v2", tokenXlmSac: "token", ...options.pinned }),
    "@/lib/server/causeControls": controlsStub(options.controls === undefined ? [] : options.controls),
    "@/lib/server/d4CreatorCampaigns": { publicD4CreatorCampaigns: async () => options.d4 === null ? { ok: false, error: "Campaigns unavailable" }
      : { ok: true, contractId: "d4", now: "0", campaigns: options.d4 ?? [] } },
    "@/lib/server/causeV1RatingReviews": { readOrganizerV1Reviews: async () => [] },
    "@/lib/server/organizerActivity": { readOrganizerActivity: async () => [] },
    // Social links (14 Dec 2026): read for the profile scope only, beside the reviews and activity.
    "@/lib/server/organizerSocials": { readOrganizerAccount: async (wallet: string) => ({ socials: { instagram: `${wallet.replace("-", "_")}.ig` }, giving: null }) },
    // Cause v2 review rows read the deployment the v2 causes were verified on, only for rated causes.
    "@/lib/server/causeV2Reviews": { readOrganizerV2Reviews: async (contractId: string | null, causeIds: string[], version: "v2" | "v3") => {
      count.v2Reviews.push([contractId, [...causeIds]]);
      return causeIds.map(causeId => ({ id: "00000000-0000-4000-9000-000000000001", causeId, version, by: "Anonymous", stars: 4, text: "Clear", stage: 1, createdAt: "2026-12-04T00:00:00.000Z" }));
    } },
    "@/lib/server/publicAccountPhoto": { readPublicAccountPhotos: async (wallets: string[]) => ({ complete: true,
      photos: new Map(wallets.filter(wallet => wallet === "wallet-0").map(wallet => [wallet, `/api/public/account-photo/${wallet}?v=fixture`])) }) },
    "@/lib/server/causeV1Drafts": {
      async readPublishedOrganizerCauses(_contract: string, _wallet: string, limit: number) {
        count.publications++;
        // 33 for the profile; 1 for showsAnyCause, which first asks only whether any cause exists.
        assert.ok(limit === 33 || limit === 1, `limit ${limit}`);
        if (count.publications === 1 && failFirstRead) throw new Error("Temporary catalog error.");
        return { count: rowCount, rows: Array.from({ length: rowCount }, (_, index) => ({ campaignId: String(index + 1), metadataHash: "match", media: [], publishedAt: 1_800_000_000 - index })) };
      },
    },
    "@/lib/server/stellar": {
      CONTRACTS: { usernameRegistry: "registry", tokenXlmSac: "token" },
      sc: { addr: (value: string) => value, u64: (value: bigint) => value },
      async readContract(contract: string, method: string, args: unknown[]) {
        if (method === "username_of") {
          count.username++;
          await gate;
          return handle;
        }
        if (method === "clock") return 1_800_000_000n;
        count.campaign++;
        if (contract === "v5") return { id: args[0], creator: "wallet-0", causeWallet: `pass-through-${args[0]}`, token: "usdc-token", title: `Books ${args[0]}`, category: "Education",
          summary: "", createdAt: 1_800_000_000n, deadline: 1_900_000_000n, goal: 500_0000000n, donated: 25_0000000n, donorCount: 2, proofCount: 1, state: "Open", unlisted: false,
          ...options.v5?.(args[0] as bigint) };
        // The v3 deployment holds USDC causes (its own token); v1 and v2 hold XLM ones.
        return { id: String(args[0]), config: { creator: "wallet-0", token: contract === "v3" ? options.v3Token ?? "usdc-token" : "token" }, metadataHash: "match",
          unlisted: false, state: "Released", total: "1000",
          stages: [{ ratingsCount: 2, ratingsSum: contract === "v1" ? 9 : contract === "v3" ? 10 : 7 }] };
      },
    },
  };
  const api = appRequire({ stubs: modules })<typeof import("../lib/server/causeOrganizer.ts")>("@/lib/server/causeOrganizer");
  return { api, count, release: () => release() };
}

test("organizer ratings coalesce and cache lookups with a bounded distinct-wallet concurrency", async () => {
  const { api, count, release } = harness();
  const first = api.publicCauseOrganizer("wallet-0");
  assert.equal(api.publicCauseOrganizer("wallet-0"), first);
  const remaining = ["wallet-1", "wallet-2", "wallet-3"].map(wallet => api.publicCauseOrganizer(wallet));
  assert.equal((await api.publicCauseOrganizer("wallet-4")).rating, null);
  assert.equal(count.username, 4);
  release();
  await Promise.all(remaining);
  const result = await first;
  assert.equal(result.handle, "registered_handle");
  // The organizer's public photo URL is read beside the rest; a wallet with no photo reads null.
  assert.equal(result.photoUrl, "/api/public/account-photo/wallet-0?v=fixture");
  assert.equal((await remaining[0]).photoUrl, null);
  assert.deepEqual(result.rating, { count: 4, figure: "4.0" });
  assert.equal(api.publicCauseOrganizer("wallet-0"), first);
  assert.equal(result.profile?.causes.length, 2);
  assert.equal(result.profile?.now, "1800000000");
  assert.equal(count.publications, 8);
  // The summary (a cause page's organizer row, Home's peek) never reads written reviews.
  assert.deepEqual(count.v2Reviews, []);
  assert.equal(result.profile?.v2Reviews, undefined);
});

test("only the profile scope reads written reviews: Cause v2 rows from the v2 deployment, for rated causes only", async () => {
  const { api, count, release } = harness();
  release();
  const summary = await api.publicCauseOrganizer("wallet-0");
  assert.deepEqual(count.v2Reviews, [], "summary: no review query");
  const profile = await api.publicCauseOrganizer("wallet-0", "profile");
  assert.deepEqual(count.v2Reviews, [["v2", ["1"]]]);
  assert.deepEqual(JSON.parse(JSON.stringify(profile.profile?.v2Reviews)), [
    { id: "00000000-0000-4000-9000-000000000001", causeId: "1", version: "v2", by: "Anonymous", stars: 4, text: "Clear", stage: 1, createdAt: "2026-12-04T00:00:00.000Z" },
  ]);
  assert.deepEqual(JSON.parse(JSON.stringify(profile.profile?.reviews)), []);
  assert.equal(profile.handle, summary.handle);
  assert.ok(profile.handle, "the fixture organizer has a username");
  assert.deepEqual(profile.socials, { instagram: "wallet_0.ig" }, "the profile carries the organizer's social links");
  assert.equal(summary.socials, undefined, "a cause page's organizer row does not read them");
  await api.publicCauseOrganizer("wallet-0", "profile");
  assert.equal(count.v2Reviews.length, 1, "the profile's reviews are shared for 30 s");
});

test("Home peek reads may hold at most two of the four slots, so a cause page or profile read is never starved", async () => {
  const { api, count, release } = harness();
  const peeks = ["wallet-1", "wallet-2"].map(wallet => api.publicCauseOrganizer(wallet, "peek"));
  assert.equal((await api.publicCauseOrganizer("wallet-3", "peek")).profile, null, "a third peek read is refused at once");
  const page = api.publicCauseOrganizer("wallet-4");
  const profile = api.publicCauseOrganizer("wallet-5", "profile");
  assert.equal(count.username, 4, "the cause page and the profile still got slots");
  assert.equal((await api.publicCauseOrganizer("wallet-6")).profile, null, "all four slots in use");
  assert.equal(api.publicCauseOrganizer("wallet-1", "peek"), peeks[0], "a peek of an organizer already being read shares that read");
  release();
  await Promise.all([...peeks, page, profile]);
  assert.notEqual((await api.publicCauseOrganizer("wallet-3", "peek")).profile, null, "slots free again");
});

test("history above the combined cap stays usable but withholds the overall rating", async () => {
  const { api, count, release } = harness(17);
  const result = api.publicCauseOrganizer("wallet-0");
  release();
  const resolved = await result;
  assert.equal(resolved.rating, null);
  assert.equal(resolved.profile?.partial, true);
  assert.equal(resolved.profile?.causes.length, 32);
  assert.equal(count.campaign, 32);
  assert.equal(count.publications, 2);
});

test("Retry after a temporary profile failure issues a new verified read", async () => {
  // The first published-causes read (Cause v1's) fails: the profile still shows Cause v2, degraded and not kept [C11].
  const { api, count, release } = harness(1, true);
  const first = api.publicCauseOrganizer("wallet-0");
  release();
  const degraded = await first;
  assert.equal(degraded.profile?.degraded, true);
  assert.equal(degraded.profile?.partial, true);
  assert.deepEqual(Array.from(degraded.profile?.causes ?? [], cause => cause.version), ["v2"]);
  assert.equal(degraded.rating, null, "part of the history: no overall rating");
  const retry = api.publicCauseOrganizer("wallet-0");
  assert.notEqual(retry, first);
  assert.equal((await retry).rating?.figure, "4.0");
  assert.equal(count.username, 2);
});

test("a photo is given only for a person this page shows: a registry name or published causes, never a wallet alone", async () => {
  // wallet-0 has a photo in the fixture. Without a @username and without published causes it reads no photo.
  const bare = harness(0, false, null);
  const unknown = bare.api.publicCauseOrganizer("wallet-0");
  bare.release();
  assert.equal((await unknown).handle, null); assert.equal((await unknown).photoUrl, null);

  const organizer = harness(1, false, null);
  const creator = organizer.api.publicCauseOrganizer("wallet-0");
  organizer.release();
  assert.equal((await creator).handle, null);
  assert.equal((await creator).photoUrl, "/api/public/account-photo/wallet-0?v=fixture", "a cause creator is shown by their causes");
});

test("one deployment failing on Stellar marks the profile degraded, keeps the others, and is never cached [C11]", async () => {
  for (const failVerify of ["v1", "v2", "v3"] as const) {
    const { api, count, release } = harness(1, false, "registered_handle", { failVerify, pinned: { v3: "v3" } });
    const first = api.publicCauseOrganizer("wallet-0");
    release();
    const result = await first;
    assert.equal(result.profile?.degraded, true, failVerify);
    assert.deepEqual(Array.from(result.profile?.unread ?? []), [failVerify], "and which one it was");
    assert.equal(result.profile?.partial, true, failVerify);
    assert.deepEqual(Array.from(result.profile?.causes ?? [], cause => cause.version).sort(),
      ["v1", "v2", "v3"].filter(version => version !== failVerify), `${failVerify}: the other deployments still render`);
    assert.equal(result.rating, null, `${failVerify}: no overall rating over part of the history`);
    assert.equal(count.verify, 3, `${failVerify}: every deployment is still read`);
    // Nothing is kept: the next visit reads every deployment again.
    const retry = api.publicCauseOrganizer("wallet-0");
    assert.notEqual(retry, first);
    await retry;
    assert.equal(count.publications, 6);
  }
});

test("v3 USDC causes join the organizer's history and rating, each deployment with its own token check", async () => {
  const { api, count, release } = harness(1, false, "registered_handle", { pinned: { v3: "v3" } });
  const result = api.publicCauseOrganizer("wallet-0");
  release();
  const resolved = await result;
  assert.equal(resolved.profile?.degraded, false);
  assert.equal(resolved.profile?.unread?.length, 0);
  assert.equal(resolved.profile?.partial, false);
  assert.deepEqual(Array.from(resolved.profile?.causes ?? [], cause => `${cause.version}:${cause.asset}`).sort(),
    ["v1:XLM", "v2:XLM", "v3:USDC"]);
  // Ratings do not depend on the asset: (9 + 7 + 10) / 6.
  assert.deepEqual(resolved.rating, { count: 6, figure: "4.3" });
  assert.equal(count.publications, 3);
  // The profile lists the v3 causes' ratings too, each read on its own deployment (owner request, 17 Dec 2026).
  const profile = await api.publicCauseOrganizer("wallet-0", "profile");
  assert.deepEqual(count.v2Reviews, [["v2", ["1"]], ["v3", ["1"]]]);
  assert.deepEqual(Array.from(profile.profile?.v2Reviews ?? [], review => `${review.version}-${review.causeId}`), ["v2-1", "v3-1"]);

  // A cause on the v3 contract whose token is not the USDC one is not this deployment's: it is dropped.
  const wrongToken = harness(1, false, "registered_handle", { pinned: { v3: "v3" }, v3Token: "token" });
  const dropped = wrongToken.api.publicCauseOrganizer("wallet-0");
  wrongToken.release();
  assert.deepEqual(Array.from((await dropped).profile?.causes ?? [], cause => cause.version).sort(), ["v1", "v2"]);
});

test("an unpinned deployment is skipped, not counted as a failure", async () => {
  const { api, count, release } = harness(1, false, "registered_handle", { pinned: { v1: null } });
  const result = api.publicCauseOrganizer("wallet-0");
  release();
  const resolved = await result;
  assert.equal(resolved.profile?.partial, false);
  assert.deepEqual(Array.from(resolved.profile?.causes ?? [], cause => cause.version), ["v2"]);
  assert.deepEqual(resolved.rating, { count: 2, figure: "3.5" });
  assert.equal(count.publications, 1);
  assert.equal(count.verify, 1);
});

test("every deployment failing on Stellar is an unavailable profile, as before, and Retry reads again", async () => {
  const { api, release } = harness(1, false, "registered_handle", { failVerify: "both" });
  const first = api.publicCauseOrganizer("wallet-0");
  release();
  assert.equal((await first).profile, null);
  assert.notEqual(api.publicCauseOrganizer("wallet-0"), first);
});

test("only a wallet with a cause to show opens as an organizer; any failed read keeps the organizer page", async () => {
  const shows = (...of: Parameters<typeof harness>) => { const { api, release } = harness(...of); release(); return api.showsAnyCause("wallet-0"); };
  assert.equal(await shows(1), true, "a published cause");
  assert.equal(await shows(0), false, "no cause anywhere: a donor");
  assert.equal(await shows(0, false, "h", { d4: [{ id: "12" }] }), true, "an earlier D4 cause");
  assert.equal(await shows(0, false, "h", { d4: null }), null, "D4 unread");
  assert.equal(await shows(0, true), null, "a published-causes read failed");
  // Owner, 28 Dec 2026: a cause that no longer shows anywhere left its maker an organizer's page of zeros.
  const only = { phase: "default", pinned: { v1: null, v2: null, v5: "v5" } } as const;
  assert.equal(await shows(1, false, "h", { ...only, v5: () => ({ unlisted: true }) }), false, "its only cause is unlisted: a donor");
  assert.equal(await shows(1, false, "h", { ...only, v5: () => ({ unlisted: true }), d4: [{ id: "12" }] }), true, "unlisted, with an earlier D4 cause");
  assert.equal(await shows(1, false, "h", { failVerify: "both" }), null, "Stellar unread");
});

const profileOf = async (options: Parameters<typeof harness>[3], causes = 1) => {
  const { api, count, release } = harness(causes, false, "registered_handle", options);
  release();
  return { ...await api.publicCauseOrganizer("wallet-0"), count, api };
};

test("the public profile lists Cause v5 only while its switch is default, and nothing reads it before", async () => {
  for (const phase of ["off", "preview"] as const) {
    const { profile, rating, count } = await profileOf({ phase, pinned: { v5: "v5" } });
    assert.deepEqual([profile?.causes.map(cause => cause.version), rating?.count, count.publications, count.verify], [["v1", "v2"], 4, 2, 2], phase);
  }
  const { profile, rating, count } = await profileOf({ phase: "default", pinned: { v5: "v5" } });
  assert.deepEqual([profile?.causes.map(cause => cause.version).sort(), profile?.partial, count.publications], [["v1", "v2", "v5"], false, 3]);
  // The card the catalog draws: what donors gave whole, in USDC, and no rating of its own, so the organizer's stays.
  assert.deepEqual(profile!.causes.find(cause => cause.version === "v5"), { version: "v5", asset: "USDC", id: "1", title: "Books 1", category: "Education", location: "Cebu", coverSrc: "/cover.webp", createdAt: "1800000000",
    state: "Funding", paused: false, total: "250000000", netTotal: "250000000", goal: "5000000000", goalUsdCents: null, fundingDeadline: "1900000000", donorCount: 2, media: [], ratings: { count: 0, sum: 0 }, proofDocumented: true });
  assert.deepEqual(rating, { count: 4, figure: "4.0" });
  assert.doesNotMatch(JSON.stringify(profile), /pass-through/, "the wallet a withdrawal passes through is nobody's profile");
});

test("two Cause v5 causes with a wallet each are one organizer's, and what the catalog leaves out stays out here", async () => {
  const only = { v1: null, v2: null, v5: "v5" };
  const both = await profileOf({ phase: "default", pinned: only }, 2);
  assert.deepEqual([both.profile?.causes.map(cause => cause.id).sort(), both.rating], [["1", "2"], { figure: null, count: 0 }]);
  const left = async (change: Record<string, unknown>) => (await profileOf({ phase: "default", pinned: only, v5: id => id === 1n ? change : {} }, 2)).profile?.causes.map(cause => cause.id);
  for (const change of [{ unlisted: true }, { state: "Frozen" }, { state: "Ended", donated: 0n }, { creator: "wallet-1" }, { creator: "wallet-1", causeWallet: "wallet-0" }, { token: "token" }, { id: 9n }])
    assert.deepEqual(await left(change), ["2"], JSON.stringify(change, (_, value) => typeof value === "bigint" ? String(value) : value as unknown));
  assert.deepEqual(await left({ state: "Ended" }), ["1", "2"], "one that raised something stays, as finished");
  const refunds = await profileOf({ phase: "default", pinned: only, v5: () => ({ state: "Refunding", pool: 1n }) });
  assert.equal(refunds.profile?.causes[0]?.state, "Refundable", "its card says refunds are open, as in the Causes list");
});

test("a cause an admin hid is not on the public profile, one that is held reads as paused, and unread controls make the profile not whole", async () => {
  const shown = async (controls: Parameters<typeof controlsStub>[0]) => {
    const { profile, rating } = await profileOf({ phase: "default", pinned: { v5: "v5" }, controls });
    return [profile?.causes.map(cause => `${cause.version}${cause.paused ? " paused" : ""}`).sort(), profile?.degraded, rating === null];
  };
  assert.deepEqual(await shown([]), [["v1", "v2", "v5"], false, false]);
  assert.deepEqual(await shown([["v2:1", "hide"]]), [["v1", "v5"], false, false]);
  assert.deepEqual(await shown([["v5:1", "hold"], ["v1:1", "hide"]]), [["v2", "v5 paused"], false, false]);
  assert.deepEqual(await shown(null), [["v1", "v2", "v5"], true, true], "shown for now, said to be not whole, and never kept");
});

test("hiding a cause leaves its organizer's overall rating as it was, and nothing on the profile names it: not among their causes, not by a review", async () => {
  const of = async (controls: Parameters<typeof controlsStub>[0]) => {
    const { api, release } = harness(1, false, "registered_handle", { controls }); release();
    const { rating, profile } = await api.publicCauseOrganizer("wallet-0", "profile");
    return { rating, reviews: [...profile!.reviews ?? [], ...profile!.v2Reviews ?? []].map(review => `${review.version ?? "v1"}:${review.causeId}`), causes: profile!.causes.map(cause => cause.version).sort(), text: JSON.stringify(profile) };
  };
  const all = await of([]), hidden = await of([["v2:1", "hide"]]);
  assert.deepEqual(hidden.rating, all.rating); assert.deepEqual([all.reviews, hidden.reviews, (await of([["v1:1", "hide"]])).reviews], [["v2:1"], [], ["v2:1"]]);
  assert.deepEqual([all.rating, all.causes, hidden.causes], [{ count: 4, figure: "4.0" }, ["v1", "v2"], ["v1"]]);
  assert.doesNotMatch(hidden.text, /"title":"[^"]*","[^}]*"version":"v2"/);
});

test("Stellar failing on Cause v5 alone keeps the earlier causes and says the profile is not whole", async () => {
  const { profile, rating } = await profileOf({ phase: "default", pinned: { v5: "v5" }, failVerify: "v5" });
  assert.deepEqual([profile?.causes.map(cause => cause.version).sort(), profile?.degraded, rating], [["v1", "v2"], true, null]);
});

test("someone whose only cause is a Cause v5 is an organizer, not a donor", async () => {
  const opens = (phase: "preview" | "default") => { const { api, release } = harness(1, false, "h", { phase, pinned: { v1: null, v2: null, v5: "v5" } }); release(); return api.showsAnyCause("wallet-0"); };
  assert.deepEqual([await opens("default"), await opens("preview")], [true, false]);
});
