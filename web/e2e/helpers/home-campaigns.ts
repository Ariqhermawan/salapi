import type { Page } from "@playwright/test";
import type { HomeCause } from "../../lib/home-campaigns";

export const HOME_CATALOG_NOW = Math.floor(Date.UTC(2026, 10, 28, 12) / 1000);
const CONTRACT_ID = "CAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAABSC4";

export function homeCause(id: string, title: string, fields: Partial<Omit<HomeCause, "id" | "title">> = {}): HomeCause {
  return {
    id, title, category: "Medical", coverSrc: null, createdAt: String(HOME_CATALOG_NOW - 86_400),
    fundingDeadline: String(HOME_CATALOG_NOW + 86_400), goal: "100000000", netTotal: "25000000",
    recentDonorCount: 0, ...fields,
  };
}

/** The network fixture is used only for read-only Home catalog browser tests. */
export async function mockHomeCauses(page: Page, causes: HomeCause[]) {
  await page.route("**/api/public/cause-campaign-v1/catalog?before=0", route => route.fulfill({
    json: { ok: true, page: { contractId: CONTRACT_ID, now: String(HOME_CATALOG_NOW),
      nextBefore: null, trendingAsOf: String(HOME_CATALOG_NOW), causes } },
  }));
  await page.route("**/api/public/cause-campaign-v2/catalog*", route => route.fulfill({
    json: { ok: true, page: { contractId: CONTRACT_ID, now: String(HOME_CATALOG_NOW), nextOffset: null, causes: [] } },
  }));
}
