import type { Page } from "@playwright/test";
import type { Campaign } from "../../lib/campaign";

export type HomeCampaign = Omit<Campaign, "contribution">;

export function homeCampaign(id: string, title: string, now = Math.floor(Date.now() / 1000), state: Campaign["state"] = "Funding"): HomeCampaign {
  return {
    id,
    title,
    state,
    config: {
      creator: "GAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAWHF",
      beneficiary: "GAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAWHF",
      token: "native",
      creator_cut_bps: 500,
      funding_deadline: String(now + 86_400),
      review_deadline: String(now + 172_800),
      approvers: [],
    },
    total: "25000000",
    escrow: "25000000",
    proofHash: null,
    proofUrl: "",
    approvals: [],
  };
}

/** Supplies deterministic, read-only D4 discovery data to Home tests. */
export async function mockHomeCampaigns(page: Page, campaigns: HomeCampaign[]) {
  const now = Math.floor(Date.now() / 1000);
  await page.route("**/api/public/campaigns**", async route => {
    const request = route.request();
    const url = new URL(request.url());
    if (request.method() !== "GET" || url.pathname !== "/api/public/campaigns") return route.fallback();
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      headers: { "Cache-Control": "no-store" },
      body: JSON.stringify({ ok: true, contractId: "CQA", now: String(now), campaigns, circleLinks: {} }),
    });
  });
}
