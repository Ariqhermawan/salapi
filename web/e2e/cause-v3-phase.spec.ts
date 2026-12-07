import { resolve } from "node:path";
import { expect, test, type Page } from "@playwright/test";

// DESIGN.md PR-05 [C21]: the USDC deployment's `v3-` routes and namespace. The CI E2E server sets no rollout variable,
// so these specs see Production's state (`off`), and the harness-only `salapi_e2e_phase=default` cookie drives the flip:
// v3 the only listed catalog, Cause v2 an archive that takes no new gift and is reached by link.

test.beforeEach(({ baseURL }) => {
  test.skip(!["localhost", "127.0.0.1", "[::1]"].includes(new URL(baseURL!).hostname),
    "The rollout harness runs only on development and CI servers");
});

const contractId = "CBXKHSDDOZPMPXSKVQ6IYWGZFJK44PGOY6MEGAL7Y7NQTZHSMC7CC2WD";

async function quietReads(page: Page) {
  await page.route("**/api/market-prices", route => route.fulfill({ json: { status: "unavailable", source: "CoinGecko", reason: "provider-unavailable" } }));
  await page.route("https://salapi.invalid/**", route => route.fulfill({
    path: resolve("public/prototype-causes/cause-bohol-library.jpg"), contentType: "image/jpeg",
  }));
}

async function setPhase(page: Page, baseURL: string | undefined) {
  await page.context().addCookies([{ name: "salapi_e2e_phase", value: "default", url: baseURL! }]);
}

test("rollout off: the v3 catalog answers unlisted and empty, and /causes shows Cause v1 and v2 as before", async ({ page }) => {
  await quietReads(page);
  await page.route("**/api/public/cause-campaign-v1/catalog*", route => route.fulfill({ json: {
    ok: true, page: { contractId, now: "1800000000", nextBefore: null, trendingAsOf: null, causes: [] } } }));
  // Cause v2 answers with the CI server's own catalog shape but a fixture cause, as the other catalog specs do.
  await page.route("**/api/public/cause-campaign-v2/catalog*", route => route.fulfill({ json: { ok: true, role: "current", listed: true, page: {
    contractId, now: "1800000000", nextOffset: null, causes: [{ id: "7", title: "Shelter kits for Leyte", category: "Community",
      summary: "Kits.", creatorWallet: "GAKZLTZFGSSM372XUKW2ZIJ5GSHVVIW5BYZIKIXRW2BW4MM6TUI5536Y", creatorUsername: "readers_club",
      location: "Leyte, PH", coverSrc: "https://salapi.invalid/cover.jpg",
      media: [{ url: "https://salapi.invalid/cover.jpg", type: "image", sha256: "a".repeat(64), cover: true }],
      createdAt: "1799990000", fundingDeadline: "1800086400", goal: "100000000", goalUsdCents: 20_000, total: "0", netTotal: "0",
      donorCount: 0, recentDonorCount: 0, ratings: { count: 0, sum: 0 }, state: "Funding", paused: false, recurring: false }] } } }));
  const v3 = page.waitForResponse(response => response.url().includes("/api/public/cause-campaign-v3/catalog"));
  await page.goto("/causes");
  const answer = await (await v3).json() as { ok: boolean; listed: boolean; role: string; page: { causes: unknown[] } };
  expect(answer.ok).toBe(true);
  expect(answer.listed).toBe(false);
  expect(answer.page.causes).toHaveLength(0);
  await expect(page.getByRole("link", { name: /Shelter kits for Leyte/ }).first()).toHaveAttribute("href", "/cause/v2-7");
  await expect(page.locator('a[href^="/cause/v3-"]')).toHaveCount(0);
});

test("rollout off: a v3 link is addressable (the harness twin), and an unknown v3 cause is CauseMissing", async ({ page }) => {
  await quietReads(page);
  await page.goto("/cause/v3-90001");
  await expect(page.getByTestId("cause-v2-detail")).toBeVisible();
  await expect(page.getByTestId("cause-v2-donate")).toHaveAttribute("href", "/donate/v3-90001");
  for (const path of ["/cause/v3-999999", "/donate/v3-999999", "/cause/v3-0"]) {
    await page.goto(path);
    await expect(page.getByTestId("cause-missing"), path).toBeVisible();
  }
  // Cause v2 keeps its donate form for everyone.
  await page.goto("/donate/v2-90001");
  await expect(page.getByTestId("cause-v2-donation-amount")).toBeVisible();
  await expect(page.getByTestId("cause-v2-donate-archived")).toHaveCount(0);
});

test("phase `default` (harness cookie): /causes lists only v3, never asks Cause v1 or v2, and hides the archive link", async ({ page, baseURL }) => {
  await setPhase(page, baseURL);
  await quietReads(page);
  // Owner decision (7 Dec 2026): the earlier causes are no longer listed, so their catalogs are not requested at all.
  const earlier: string[] = [];
  page.on("request", request => {
    if (/\/api\/public\/cause-campaign-v[12]\/catalog/.test(request.url())) earlier.push(request.url());
  });
  const v3 = page.waitForResponse(response => response.url().includes("/api/public/cause-campaign-v3/catalog"));
  await page.goto("/causes");
  const answer = await (await v3).json() as { listed: boolean; role: string };
  expect([answer.role, answer.listed]).toEqual(["current", true]);
  const row = page.getByRole("list", { name: "Community", exact: true });
  await expect(row.locator('a[href="/cause/v3-90001"]')).toHaveCount(1);
  await expect(page.locator('a[href="/cause/v2-90001"]')).toHaveCount(0);
  await expect(page.getByRole("link", { name: "View earlier Testnet campaigns", exact: true })).toHaveCount(0);
  await page.goto("/causes?q=Leyte");
  await expect(page.getByRole("link", { name: "View earlier Testnet campaigns", exact: true })).toHaveCount(0);
  expect(earlier).toEqual([]);
  // The earlier cause stays reachable by direct link, and the D4 archive page by its own URL.
  await page.goto("/cause/v2-90001");
  await expect(page.getByTestId("cause-v2-detail")).toBeVisible();
  await page.goto("/campaigns?mode=testnet");
  await expect(page.getByRole("link", { name: "Testnet causes", exact: true })).toHaveAttribute("aria-current", "page");
});

test("phase `default` (harness cookie): a Cause v2 gift is refused with the archive note; v3 takes the form", async ({ page, baseURL }) => {
  await setPhase(page, baseURL);
  await quietReads(page);
  await page.goto("/donate/v2-90001");
  await expect(page.getByTestId("cause-v2-donate-archived")).toBeVisible();
  await expect(page.getByRole("heading", { name: "This cause is archived" })).toBeVisible();
  await expect(page.getByText("It ran on an earlier Testnet contract. New gifts go to current causes.")).toBeVisible();
  await expect(page.getByTestId("cause-v2-donation-amount")).toHaveCount(0);
  await page.goto("/donate/v3-90001");
  await expect(page.getByTestId("cause-v2-donate-archived")).toHaveCount(0);
  await expect(page.getByTestId("cause-v2-donation-amount")).toBeVisible();
});
