import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  causeProgressPercent,
  causeV2DraftIdFromMetadataUri,
  isActiveDisasterCause,
} from "../lib/cause-v2-disaster-feed.ts";
import { disasterStatus, joinDisasterFeeds, takesDonations } from "../lib/featured-disaster.ts";
import { disasterVaultCopy } from "../lib/i18n/disaster-vault.ts";

const activeCause = {
  category: "Disaster relief",
  state: "Funding",
  paused: false,
  unlisted: false,
  config: { fundingDeadline: "2000" },
};

test("featured response includes only a published, visible, active disaster cause", () => {
  assert.equal(isActiveDisasterCause(activeCause, 1000n), true);
  for (const candidate of [
    { ...activeCause, category: "Medical" },
    { ...activeCause, paused: true },
    { ...activeCause, unlisted: true },
    { ...activeCause, state: "Released" },
    { ...activeCause, config: { fundingDeadline: "1000" } },
  ]) assert.equal(isActiveDisasterCause(candidate, 1000n), false);
  assert.equal(isActiveDisasterCause({ ...activeCause, state: "InReview" }, 1000n), true);
});

test("an illustrated disaster stays while refunds are open, never when hidden or finished", () => {
  const refundable = { ...activeCause, state: "Refundable" };
  assert.equal(isActiveDisasterCause(refundable, 1000n), false, "any other cause leaves the Vault when refunds open");
  assert.equal(isActiveDisasterCause(refundable, 1000n, true), true);
  for (const candidate of [{ ...refundable, unlisted: true }, { ...refundable, paused: true }, { ...refundable, category: "Medical" },
    { ...activeCause, state: "Closed" }, { ...activeCause, state: "Released" }, { ...activeCause, config: { fundingDeadline: "1000" } }])
    assert.equal(isActiveDisasterCause(candidate, 1000n, true), false, JSON.stringify(candidate));
});

const disaster = (id: string, state: string, fundingDeadline: string | null = "1797854400") => ({ id, title: "Flood", summary: "s", story: "s",
  location: "Cebu", coverSrc: "/a.jpg", media: [{ url: "/a.jpg", cover: true }], goal: "10", raised: "1", createdAt: "1", state, fundingDeadline,
  organizer: null, organizerPhoto: null, donors: 1 });
const feed = (...disasters: ReturnType<typeof disaster>[]) => ({ ok: true as const, featured: disasters[0] ?? null, disasters });

test("the USDC Vault joins its cause contracts' feeds: open disasters first, each by its own route id", () => {
  const joined = joinDisasterFeeds([{ key: "v3", answer: feed(disaster("6", "AwaitingProof"), disaster("5", "Refundable")) },
    { key: "v4", answer: feed(disaster("6", "Funding")) }]);
  assert.ok(joined.ok);
  assert.deepEqual(joined.disasters.map(item => item.routeId), ["v4-6", "v3-6", "v3-5"]);
  assert.equal(joined.featured?.routeId, "v4-6");
  // One feed down: the other's disasters still show. Nothing read and a feed down: unavailable, never "no disaster".
  const down = { ok: false as const, error: "down" };
  const half = joinDisasterFeeds([{ key: "v3", answer: down }, { key: "v4", answer: feed(disaster("2", "Funding")) }]);
  assert.deepEqual(half.ok && half.disasters.map(item => item.routeId), ["v4-2"]);
  assert.deepEqual(joinDisasterFeeds([{ key: "v3", answer: down }, { key: "v4", answer: feed() }]), down);
  assert.deepEqual(joinDisasterFeeds([{ key: "v3", answer: feed() }, { key: "v4", answer: feed() }]), { ok: true, featured: null, disasters: [] });
});

test("a disaster with an old and a new cause shows once in the USDC Vault, by the new one", () => {
  const named = (id: string, state: string, title: string) => ({ ...disaster(id, state), title });
  const joined = joinDisasterFeeds([
    { key: "v3", answer: feed(named("6", "AwaitingProof", "Tarps, rice and water for 60 storm-hit families in Guiuan"),
      named("5", "Refundable", "Mud clean-up kits for 40 homes after a flash flood in Garut")) },
    { key: "v4", answer: feed(named("3", "Funding", "Aceh tsunami, 26 Dec 2004: shelter and clean water for coastal families"),
      named("2", "Funding", "Masks and clean water for families in the West Kalimantan haze")) }]);
  assert.deepEqual(joined.ok && joined.disasters.map(item => item.routeId), ["v4-2", "v4-3"]);
  assert.equal(joined.ok && joined.featured?.routeId, "v4-2");
});

test("a disaster says where its cause stands, and only an open one offers a donation", () => {
  const status = (item: ReturnType<typeof disaster>, locale: "en" | "tl" | "id" | "vi" = "en") => disasterStatus(item, locale, disasterVaultCopy(locale));
  assert.equal(status(disaster("1", "Funding")), "Closes 21 Dec");
  assert.equal(status(disaster("1", "Funding", null)), null);
  for (const state of ["Scheduled", "AwaitingProof", "InReview", "Approved"]) {
    assert.equal(status(disaster("1", state)), "Donations closed", state);
    assert.equal(takesDonations(disaster("1", state)), false);
  }
  assert.equal(status(disaster("1", "Refundable")), "Closed · refunds open");
  assert.equal(takesDonations(disaster("1", "Funding")), true);
  for (const phrase of ["See this disaster", "Donations closed", "Closed · refunds open"])
    for (const locale of ["tl", "id", "vi"] as const) assert.notEqual(disasterVaultCopy(locale)(phrase), phrase, `${locale} ${phrase}`);
});

test("metadata URI must be the canonical HTTPS v2/v3/v4 metadata route on this site, and names its namespace", () => {
  const id = "ab0a22a3-446d-4f96-b17d-ced49abcaa83";
  assert.deepEqual(causeV2DraftIdFromMetadataUri(`https://salapi.app/api/public/cause-campaign-v2/metadata/${id}`, "https://salapi.app"),
    { namespace: "cause-campaign-v2", draftId: id });
  // A USDC cause commits its metadata under the v3 namespace; the caller compares it with its deployment's namespace.
  assert.deepEqual(causeV2DraftIdFromMetadataUri(`https://salapi.app/api/public/cause-campaign-v3/metadata/${id}`, "https://salapi.app"),
    { namespace: "cause-campaign-v3", draftId: id });
  assert.deepEqual(causeV2DraftIdFromMetadataUri(`https://salapi.app/api/public/cause-campaign-v4/metadata/${id}`, "https://salapi.app"),
    { namespace: "cause-campaign-v4", draftId: id });
  for (const other of ["cause-campaign-v1", "cause-campaign-v5", "cause-campaign-v2/x"])
    assert.equal(causeV2DraftIdFromMetadataUri(`https://salapi.app/api/public/${other}/metadata/${id}`, "https://salapi.app"), null, other);
  assert.equal(causeV2DraftIdFromMetadataUri(`https://salapi.app/api/public/cause-campaign-v3/metadata/not-a-uuid`, "https://salapi.app"), null);
  assert.equal(causeV2DraftIdFromMetadataUri(`https://outside.example/api/public/cause-campaign-v2/metadata/${id}`, "https://salapi.app"), null);
  assert.equal(causeV2DraftIdFromMetadataUri(`https://salapi.app/api/public/cause-campaign-v2/metadata/${id}?next=x`, "https://salapi.app"), null);
  assert.equal(causeV2DraftIdFromMetadataUri(`ipfs://cause/${id}`, "https://salapi.app"), null);
});

test("funding progress uses integer arithmetic and stays within the progress-bar bounds", () => {
  assert.equal(causeProgressPercent("1", "4"), 25);
  assert.equal(causeProgressPercent("8", "4"), 100);
  assert.equal(causeProgressPercent("0", "4"), 0);
  assert.equal(causeProgressPercent("-1", "4"), 0);
  assert.equal(causeProgressPercent("bad", "4"), 0);
});

test("a Vault feed that did not answer says one plain sentence, in the reader's language", () => {
  const text = "The Vault's latest activity could not be loaded. Try again in a moment.";
  const files = ["lib/server/disasterV4Events.ts", "app/api/public/disaster-vault/events/route.ts", "app/disaster-actions.ts", "components/DisasterControls.tsx",
    "components/screens/DisasterRecipientScreen.tsx"];
  for (const file of files) assert.ok(readFileSync(new URL(`../${file}`, import.meta.url), "utf8").includes(`error: "${text}"`), file);
  assert.equal(disasterVaultCopy("en")(text), text);
  for (const locale of ["tl", "id", "vi"] as const) assert.notEqual(disasterVaultCopy(locale)(text), text, locale);
});
