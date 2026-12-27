import { expect, type Locator, type Page } from "@playwright/test";
import type { HomeCause } from "../../lib/home-campaigns";
import type { HomeFit } from "../../lib/home-fit";

/** Home is drawn at the size of `fit` (lib/home-fit.ts): the header row's gap is 6 px on a short phone, 10 px on others. */
export async function expectHomeFit(home: Locator, { tier, zoom }: HomeFit) {
  await expect(home.locator("header").first()).toHaveCSS("margin-bottom", tier === "short" ? "6px" : "10px");
  await expect(home).toHaveCSS("zoom", String(zoom));
}

export const HOME_CATALOG_NOW = Math.floor(Date.UTC(2026, 10, 28, 12) / 1000);
const CONTRACT_ID = "CAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAABSC4";

export function homeCause(id: string, title: string, fields: Partial<Omit<HomeCause, "id" | "title">> = {}): HomeCause {
  return {
    id, title, category: "Medical", coverSrc: null, createdAt: String(HOME_CATALOG_NOW - 86_400),
    fundingDeadline: String(HOME_CATALOG_NOW + 86_400), goal: "100000000", total: fields.netTotal ?? "25000000", netTotal: "25000000",
    recentDonorCount: 0, ...fields,
  };
}

/** The network fixture is used only for read-only Home catalog browser tests. `listed` is what "See all" (the
 *  catalogs' browse scope) lists besides the open causes, e.g. causes waiting for proof; it defaults to the open ones. */
export async function mockHomeCauses(page: Page, causes: HomeCause[], { listed = causes }: { listed?: HomeCause[] } = {}) {
  await page.route("**/api/public/cause-campaign-v1/catalog?before=0", route => route.fulfill({
    json: { ok: true, page: { contractId: CONTRACT_ID, now: String(HOME_CATALOG_NOW),
      nextBefore: null, trendingAsOf: String(HOME_CATALOG_NOW), causes } },
  }));
  await page.route("**/api/public/cause-campaign-v1/catalog?before=0&scope=browse", route => route.fulfill({
    json: { ok: true, page: { contractId: CONTRACT_ID, now: String(HOME_CATALOG_NOW),
      nextBefore: null, trendingAsOf: String(HOME_CATALOG_NOW), causes: listed } },
  }));
  await page.route("**/api/public/cause-campaign-v2/catalog*", route => route.fulfill({
    json: { ok: true, page: { contractId: CONTRACT_ID, now: String(HOME_CATALOG_NOW), nextOffset: null, causes: [] } },
  }));
}
