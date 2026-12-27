import { expect, test } from "@playwright/test";
import { untilSettled } from "./helpers";

// Owner, 20 Dec 2026 ("walaupun saya pakai dekstop ketika klik docs itu malah kelempar ke halaman 2, harusnya berubah ke
// docs versi web"): on a computer the landing's Docs opens the web version's Docs, laid out as Donate (title row, section
// rail, wide content), not the 480 px phone column. Docs reads no live data, so this runs on any server.

test.use({ isMobile: false, hasTouch: false });

const SPLIT_CAUSES = "CAMC4NZIL7OVKXDYA3A6CUHK2LG6VUMZFTVBHVKM7V62ASY2Z7VEPV55";

test("the landing's Docs opens the web Docs on a computer, with the rail and full contract ids", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/landing");
  const settled = untilSettled(page);
  await page.getByRole("navigation", { name: "Pages" }).getByRole("link", { name: "Docs", exact: true }).click();
  await expect(page).toHaveURL(/\/docs$/, { timeout: 30_000 });

  const docs = page.locator("[data-web-docs]");
  await expect(docs).toBeVisible({ timeout: 30_000 });
  await expect(docs.getByRole("heading", { level: 1, name: "Docs" })).toBeVisible();
  const rail = docs.getByRole("navigation", { name: "On this page" });
  await expect(rail.getByRole("button")).toHaveText(["The rules", "Contracts", "Evidence", "Limits"]);
  await expect(docs.getByText(SPLIT_CAUSES, { exact: true })).toBeVisible();
  // The phone screen stays mounted underneath, out of sight.
  await expect(docs.locator("~ *").first()).toBeHidden();

  // A tap right as the page arrives can lose its scroll to the route's own scroll reset, so the page settles first.
  await settled();
  await rail.getByRole("button", { name: "Limits" }).click();
  await expect(rail.getByRole("button", { name: "Limits" })).toHaveAttribute("aria-current", "true");
  await expect(docs.getByRole("heading", { level: 2, name: "Limits" })).toBeInViewport();
});

test("a narrower window keeps the phone Docs, and without the web version nothing changes", async ({ page, baseURL }) => {
  await page.context().addCookies([{ name: "salapi_view", value: "web", url: baseURL! }]);
  await page.setViewportSize({ width: 900, height: 800 });
  await page.goto("/docs");
  await expect(page.locator("[data-web-docs]")).toBeHidden();
  await expect(page.getByText(SPLIT_CAUSES.slice(0, 4) + "…" + SPLIT_CAUSES.slice(-4)).first()).toBeVisible({ timeout: 30_000 });

  await page.context().clearCookies();
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/docs");
  await expect(page.getByText(SPLIT_CAUSES.slice(0, 4) + "…" + SPLIT_CAUSES.slice(-4)).first()).toBeVisible({ timeout: 30_000 });
  await expect(page.locator("[data-web-docs]")).toHaveCount(0);
});
