import test from "node:test";
import assert from "node:assert/strict";
import { homeDonationFeedReadStatus, homeDonationFeedStatus } from "../lib/home-donation-feed.ts";
import { HOME_CAMPAIGN_PAGE_SIZE, readHomeCampaignPages, selectHomeCampaigns } from "../lib/home-campaigns.ts";

function campaign(id: number, deadline = "500") {
  return { id: String(id), title: `Campaign ${id}`, state: "Funding", total: "1", escrow: "1", config: { funding_deadline: deadline } } as never;
}

test("a partial public feed read cannot be presented as an empty donation feed", () => {
  assert.equal(homeDonationFeedReadStatus(0, 3), "unavailable");
  assert.equal(homeDonationFeedReadStatus(2, 3), "unavailable");
  assert.equal(homeDonationFeedReadStatus(3, 3), "empty");
});

test("Home donation feed is explicit while reads are loading or unavailable", () => {
  assert.equal(homeDonationFeedStatus({ loading: true, unavailable: false, campaignCount: 1, feedReady: false, feedUnavailable: false, localPreview: false }), "loading");
  assert.equal(homeDonationFeedStatus({ loading: false, unavailable: false, campaignCount: 0, feedReady: false, feedUnavailable: false, localPreview: false }), "empty");
  assert.equal(homeDonationFeedStatus({ loading: false, unavailable: true, campaignCount: 2, feedReady: false, feedUnavailable: false, localPreview: false }), "unavailable");
  assert.equal(homeDonationFeedStatus({ loading: false, unavailable: false, campaignCount: 2, feedReady: true, feedUnavailable: true, localPreview: false }), "unavailable");
});

test("Home only says there are no recent donations after every campaign feed read succeeds", () => {
  assert.equal(homeDonationFeedStatus({ loading: false, unavailable: false, campaignCount: 3, feedReady: true, feedUnavailable: false, localPreview: false }), "empty");
});

test("Home reads older pages when the newest campaigns are closed and selects the latest open campaigns", async () => {
  const cursors: string[] = [];
  const first = Array.from({ length: HOME_CAMPAIGN_PAGE_SIZE }, (_, index) => campaign(120 - index, "99"));
  const second = [campaign(110), campaign(109), campaign(108), ...Array.from({ length: 7 }, (_, index) => campaign(107 - index, "99"))];
  const result = await readHomeCampaignPages(async before => {
    cursors.push(before);
    return { ok: true, now: "100", campaigns: before === "0" ? first : second };
  });
  assert.deepEqual(cursors, ["0", "111"]);
  assert.deepEqual(selectHomeCampaigns(result.campaigns, result.now).map(item => item.id), ["110", "109", "108"]);
});

test("Home does not present a partial campaign scan as a complete empty state", async () => {
  let reads = 0;
  await assert.rejects(() => readHomeCampaignPages(async before => {
    reads++;
    return before === "0"
      ? { ok: true, now: "100", campaigns: Array.from({ length: HOME_CAMPAIGN_PAGE_SIZE }, (_, index) => campaign(120 - index, "99")) }
      : { ok: false, error: "Second page unavailable" };
  }), /Second page unavailable/);
  assert.equal(reads, 2);
});
