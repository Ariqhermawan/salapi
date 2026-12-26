import { expect, test, type Page } from "@playwright/test";

/**
 * Cause v5 (withdraw anytime) in Home, Causes and the LIVE strip once its catalog says it is listed, open past its goal
 * until its deadline; while the switch is `preview` its catalog says it is not listed, and no screen shows it. Every read
 * is a fixed answer, in Production's USDC phase (lib/server/e2eHarness.ts).
 */
test.beforeEach(({ baseURL }) => {
  test.skip(!["localhost", "127.0.0.1", "[::1]"].includes(new URL(baseURL!).hostname), "Fixed public answers run only on development and CI servers");
});
test.afterEach(({ page }) => page.unrouteAll({ behavior: "ignoreErrors" }));

const contractId = "CBXKHSDDOZPMPXSKVQ6IYWGZFJK44PGOY6MEGAL7Y7NQTZHSMC7CC2WD";
const wallet = "GAKZLTZFGSSM372XUKW2ZIJ5GSHVVIW5BYZIKIXRW2BW4MM6TUI5536Y";
const PHOTO = "https://media.example/cause.jpg";
const V5 = "Water filters for a hillside school", V4 = "Reading lamps for a night class";

const row = (id: string, title: string, now: number, raised: string, recentDonorCount: number) => ({
  id, title, category: "Education", summary: `${title}.`, creatorWallet: wallet, creatorUsername: "readers_club", location: "Jakarta, ID",
  coverSrc: PHOTO, media: [{ url: PHOTO, type: "image", sha256: "a".repeat(64), cover: true }],
  createdAt: String(now - 86_400), fundingDeadline: String(now + 9 * 86_400), goal: "1000000000", goalUsdCents: null, total: raised, netTotal: raised,
  donorCount: 6, recentDonorCount, state: "Funding", paused: false, recurring: false });

/** v3 empty, v4 one cause at 40% of its goal, v5 one at 120% (or its unlisted answer). */
async function lists(page: Page, base: string, { listed = true, web = false } = {}) {
  const now = Math.floor(Date.now() / 1000);
  await page.context().addCookies([["salapi_e2e_phase", "default"], ["salapi_welcome", "1"], ...(web ? [["salapi_view", "web"]] : [])]
    .map(([name, value]) => ({ name, value, url: base })));
  const answer = (causes: unknown[], shown = true) => ({ json: { ok: true, role: "current", listed: shown,
    page: { contractId, now: shown ? String(now) : "0", nextOffset: null, causes } } });
  await page.route("**/api/market-prices*", route => route.fulfill({ json: { status: "unavailable", source: "CoinGecko", reason: "provider-unavailable" } }));
  await page.route("https://media.example/**", route => route.fulfill({ status: 404, body: "" }));
  await page.route("**/api/public/cause-campaign-v3/catalog*", route => route.fulfill(answer([])));
  await page.route("**/api/public/cause-campaign-v4/catalog*", route => route.fulfill(answer([row("4", V4, now, "400000000", 0)])));
  await page.route("**/api/public/cause-campaign-v5/catalog*", route => route.fulfill(answer(listed ? [row("7", V5, now, "1200000000", 5)] : [], listed)));
  const gift = (id: string, handle: string, amountStroops: string, ago: number) => ({ id, recentDonors: [
    { id: "1", amountStroops, createdAt: String(now - ago), display: { kind: "public_handle", handle } }] });
  for (const [key, cause] of [["v4", gift("4", "ana_reyes", "20000000", 90)], ["v5", gift("7", "rina_p", "250000000", 60)]] as const)
    await page.route(`**/api/public/cause-campaign-${key}/recent-donations*`, route => route.fulfill({ json: { ok: true, page: { deployment: key, now: String(now), causes: [cause] } } }));
}

test("Home shows a Cause v5 past its goal among its picks, and its gift in dollars in the LIVE strip", async ({ page, baseURL }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await lists(page, baseURL!);
  await page.goto("/app");
  const pick = page.getByTestId("home-cause-pick").filter({ hasText: V5 });
  await expect(pick.first()).toBeVisible({ timeout: 30_000 });
  await expect(pick.first()).toHaveAttribute("data-cause-href", "/cause/v5-7");
  const gift = page.getByTestId("home-donation-ticker-item").filter({ hasText: V5 });
  await expect(gift).toContainText("@rina_p");
  await expect(gift).toContainText("$25");
});

test("Causes shows it beside the others", async ({ page, baseURL }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await lists(page, baseURL!);
  await page.goto("/causes");
  await expect(page.locator('a[href="/cause/v5-7"]').filter({ hasText: V5 }).first()).toBeVisible({ timeout: 30_000 });
  await expect(page.locator('a[href="/cause/v4-4"]').first()).toBeAttached();
});

test.describe("on a computer", () => {
  test.use({ isMobile: false, hasTouch: false });
  test("the web version's Home opens its Donate popup over the page, and says a goal that is met takes gifts still", async ({ page, baseURL }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await lists(page, baseURL!, { web: true });
    await page.goto("/app");
    const lead = page.locator("[data-web-lead]");
    await expect(lead).toContainText(V5, { timeout: 30_000 });
    await expect(lead).toContainText("Goal met, still open");
    await lead.getByTestId("web-lead-donate").click();
    await expect(page.getByTestId("web-quick-donate")).toContainText(V5);
    await expect(page).toHaveURL(/\/app$/);
  });
});

test("while its catalog says it is not listed, Home and Causes show the others alone", async ({ page, baseURL }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await lists(page, baseURL!, { listed: false });
  for (const path of ["/app", "/causes"]) {
    await page.goto(path);
    await expect(page.getByText(V4).locator("visible=true").first()).toBeVisible({ timeout: 30_000 });
    await expect(page.getByText(V5)).toHaveCount(0);
  }
});
