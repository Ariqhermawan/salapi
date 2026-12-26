import { expect, test, type Page } from "@playwright/test";

// Public profile photos (owner decision, 4 Dec 2026): an account's photo shows wherever that person appears to others.
// Every read is mocked: the catalogs, the batched photo lookup and the photo route itself (a tiny JPEG). Anonymous
// donors never get a photo, and a person with no photo keeps their initials.

test.beforeEach(({ baseURL }) => {
  test.skip(!["localhost", "127.0.0.1", "[::1]"].includes(new URL(baseURL!).hostname), "Mocked reads never target a live deployment");
});

const JPEG = Buffer.from("/9j/2wBDAA0JCgsKCA0LCgsODg0PEyAVExISEyccHhcgLikxMC4pLSwzOko+MzZGNywtQFdBRkxOUlNSMj5aYVpQYEpRUk//2wBDAQ4ODhMREyYVFSZPNS01T09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT0//wAARCAAQABADASIAAhEBAxEB/8QAFQABAQAAAAAAAAAAAAAAAAAAAAT/xAAUEAEAAAAAAAAAAAAAAAAAAAAA/8QAFAEBAAAAAAAAAAAAAAAAAAAABv/EABQRAQAAAAAAAAAAAAAAAAAAAAD/2gAMAwEAAhEDEQA/AKgBgrf/2Q==", "base64");
const contractId = "CBXKHSDDOZPMPXSKVQ6IYWGZFJK44PGOY6MEGAL7Y7NQTZHSMC7CC2WD";
const withPhoto = "GAKZLTZFGSSM372XUKW2ZIJ5GSHVVIW5BYZIKIXRW2BW4MM6TUI5536Y";
const noPhoto = "GACDLQK73IU467WJDG62L56OPU7G7MW5O6YFJDMKOX44GTSVEKI5BMCY";
const photoUrl = (key: string) => `/api/public/account-photo/${key}?v=AAAAAAAAAAAAAAAA`;
/** What a circle of 48 px or less asks for: the 128 px copy. */
const smallPhotoUrl = (key: string) => `${photoUrl(key)}&s=128`;
// next/image writes the resolved (absolute) URL into `src`, so photos are matched by their ending.
const NOW = 1_800_000_000;

const catalogCause = (id: string, title: string, creatorWallet: string, creatorUsername: string, createdAt = NOW - 100) => ({
  id, title, category: "Education", summary: `${title} summary.`, creatorWallet, creatorUsername,
  location: "Jakarta, ID", coverSrc: "https://media.example/cause.jpg", media: [{ url: "https://media.example/cause.jpg", type: "image", sha256: "a".repeat(64), cover: true }],
  createdAt: String(createdAt), fundingDeadline: String(NOW + 86_400), goal: "1000000000000", goalUsdCents: 20_000,
  total: "50000000", netTotal: "50000000", donorCount: 2, recentDonorCount: 2, ratings: { count: 0, sum: 0 }, state: "Funding", paused: false, recurring: false,
});

async function mockReads(page: Page, ticker: unknown = { ok: true, page: { now: String(NOW), causes: [] } }) {
  const seen = { lookups: [] as string[], images: [] as string[] };
  await page.route("**/api/market-prices*", route => {
    const updatedAt = Math.floor(Date.now() / 1000);
    return route.fulfill({ json: { status: "fresh", source: "CoinGecko", fetchedAt: updatedAt, assets: {
      xlm: { prices: { usd: 0.2, php: 11, idr: 3_200, vnd: 5_200 }, updatedAt }, usdc: { prices: { usd: 1, php: 56, idr: 16_000, vnd: 26_000 }, updatedAt },
    } } });
  });
  await page.route("https://media.example/**", route => route.fulfill({ status: 404, body: "" }));
  await page.route("**/api/public/cause-campaign-v1/catalog*", route => route.fulfill({ json: {
    ok: true, page: { contractId, now: String(NOW), nextBefore: null, trendingAsOf: null, causes: [] } } }));
  await page.route("**/api/public/cause-campaign-v2/catalog*", route => route.fulfill({ json: { ok: true, page: { contractId, now: String(NOW), nextOffset: null, causes: [
    catalogCause("29", "A water tank and pipe for a primary school", withPhoto, "readers_club"),
    catalogCause("26", "Compost bins for 50 homes", noPhoto, "green_rw06", NOW - 200),
  ] } } }));
  await page.route("**/api/public/disaster-vault", route => route.fulfill({ json: { ok: true, balance: "156501600000" } }));
  await page.route("**/api/public/cause-campaign-v2/recent-donations*", route => route.fulfill({ json: ticker }));
  await page.route("**/api/public/account-photos?*", route => {
    const wallets = (new URL(route.request().url()).searchParams.get("wallets") ?? "").split(",");
    seen.lookups.push(wallets.sort().join(","));
    return route.fulfill({ json: { ok: true, photos: wallets.includes(withPhoto) ? { [withPhoto]: photoUrl(withPhoto) } : {} } });
  });
  await page.route("**/api/public/account-photo/*", route => {
    seen.images.push(new URL(route.request().url()).pathname);
    return route.fulfill({ status: 200, contentType: "image/jpeg", body: JPEG });
  });
  return seen;
}

test("Causes cards show the organizer's profile photo after the catalog draws, and initials for an organizer without one", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const seen = await mockReads(page);
  await page.goto("/causes");
  const tank = page.getByRole("tabpanel").getByRole("listitem").filter({ hasText: "A water tank and pipe for a primary school" }).first();
  await expect(tank).toBeVisible({ timeout: 20_000 });
  await expect(tank.locator(`img[src$="${smallPhotoUrl(withPhoto)}"]`)).toBeVisible();
  await expect.poll(() => seen.lookups).toEqual([[noPhoto, withPhoto].sort().join(",")]);
  const compost = page.getByRole("listitem").filter({ hasText: "Compost bins for 50 homes" }).first();
  await expect(compost.locator('img[src*="/api/public/account-photo/"]')).toHaveCount(0);
  await expect(compost.getByText("G", { exact: true })).toBeVisible();
});

test("Home's cards and peek show the organizer with their photo, read after the cards are drawn", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const seen = await mockReads(page);
  await page.goto("/app");
  const pick = page.getByTestId("home-cause-pick").first();
  await expect(pick).toBeVisible({ timeout: 20_000 });
  // One read, for the organizers on the row alone (owner pick "Geser", 23 Dec 2026: a face on each card).
  await expect(page.getByTestId("home-cause-pick")).toHaveCount(1);
  await expect.poll(() => seen.lookups).toEqual([withPhoto]);
  await expect(page.getByTestId("home-cause-pick").filter({ hasText: "A water tank" }).locator(`img[src$="${smallPhotoUrl(withPhoto)}"]`)).toBeVisible();
  await page.getByTestId("home-cause-pick").filter({ hasText: "A water tank" }).click();
  const peek = page.getByTestId("cause-peek");
  await expect(peek).toBeVisible();
  const organizer = peek.locator('section[aria-label="A water tank and pipe for a primary school"]').getByTestId("cause-peek-organizer");
  await expect(organizer.getByRole("link", { name: "Organizer @readers_club" })).toHaveAttribute("href", "/organizer/readers_club");
  await expect(organizer.locator(`img[src$="${smallPhotoUrl(withPhoto)}"]`)).toBeVisible();
  // The peek swipes on to the other causes: it asks for their organizers alone, never again for one already read.
  expect(seen.lookups).toEqual([withPhoto, noPhoto]);
});

test("the LIVE strip shows a named donor's photo, initials for a named donor without one, and never a photo for Anonymous", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await mockReads(page, { ok: true, page: { now: String(NOW), causes: [
    { id: "29", recentDonors: [
      { id: "1", amountStroops: "250000000", createdAt: String(NOW - 60), display: { kind: "public_handle", handle: "ana_reyes", photoUrl: photoUrl("ana_reyes") } },
      { id: "2", amountStroops: "250000000", createdAt: String(NOW - 90), display: { kind: "public_handle", handle: "rina_p" } },
    ] },
    { id: "26", recentDonors: [{ id: "1", amountStroops: "262500000", createdAt: String(NOW - 120), display: { kind: "anonymous", photoUrl: photoUrl("ana_reyes") } }] },
  ] } });
  await page.goto("/app");
  const ticker = page.getByRole("group", { name: "Live donations" });
  await expect(ticker).toBeVisible({ timeout: 20_000 });
  const items = ticker.getByTestId("home-donation-ticker-item");
  await expect(items).toHaveCount(3);
  await expect(items.nth(0).locator(`img[src$="${smallPhotoUrl("ana_reyes")}"]`)).toBeVisible();
  await expect(items.nth(1).locator("img[data-testid=home-donation-ticker-photo]")).toHaveCount(0);
  await expect(items.nth(1)).toContainText("RP");
  await expect(items.nth(2)).toContainText("Anonymous");
  await expect(items.nth(2).locator("img[data-testid=home-donation-ticker-photo]")).toHaveCount(0);
  await expect(ticker).not.toContainText(/G[A-Z2-7]{55}/);
});

async function harness(page: Page, query: string) {
  const response = await page.goto(`/qa-cause-v1-detail${query}`);
  test.skip(response?.status() === 404, "The Cause fixture is disabled outside development or the CI harness.");
}

test("the organizer profile header, its cards and the cause organizer row show the organizer's photo", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const seen = await mockReads(page);
  const base = { category: "Education", location: "Jakarta, ID", coverSrc: "/cause-v1-qa-assets/cover.jpg", createdAt: "1799991000",
    paused: false, goal: "100000000", goalUsdCents: 2_500, fundingDeadline: "1800086400", donorCount: 5,
    proofDocumented: false, ratings: { count: 0, sum: 0 }, state: "Funding", total: "30000000", netTotal: "30000000" };
  await page.route("**/api/public/cause-organizers/*", route => {
    const profile = new URL(route.request().url()).searchParams.get("scope") === "profile";
    return route.fulfill({ json: { handle: "readers_club", rating: null, photoUrl: photoUrl(noPhoto),
      ...(profile ? { profile: { partial: false, now: String(NOW), causes: [{ ...base, id: "9", version: "v2", title: "A library for new readers" }], reviews: [] } } : {}) } });
  });
  await page.route(/\/api\/public\/campaigns\?creator=G[A-Z2-7]{55}$/, route => route.fulfill({ json: { ok: true, now: String(NOW), campaigns: [] } }));
  await harness(page, "?surface=organizer");
  const identity = page.getByRole("region", { name: "Organizer profile" });
  await expect(identity.locator(`img[src$="${photoUrl(noPhoto)}"]`)).toBeVisible({ timeout: 20_000 });
  await expect(page.getByRole("tabpanel").locator(`img[src$="${smallPhotoUrl(noPhoto)}"]`).first()).toBeVisible();

  await harness(page, "?version=v2");
  const row = page.getByRole("link", { name: "Organizer @readers_club" });
  await expect(row.locator(`img[src$="${smallPhotoUrl(noPhoto)}"]`)).toBeVisible({ timeout: 20_000 });
  expect(seen.images.length).toBeGreaterThan(0);
});

test("a cause's Activity shows the photo of a donor shown by @username, never of an Anonymous donor", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await mockReads(page);
  await page.route("**/api/public/cause-organizers/*", route => route.fulfill({ json: { handle: "readers_club", rating: null, photoUrl: null } }));
  await harness(page, "?version=v2&tab=activity&activity=1");
  const donations = page.getByTestId("cause-activity-donation");
  await expect(donations).toHaveCount(2, { timeout: 20_000 });
  await expect(donations.nth(0).locator(`img[src$="${smallPhotoUrl("rina_p")}"]`)).toBeVisible();
  await expect(donations.nth(1)).toContainText("Anonymous");
  await expect(donations.nth(1).locator("img")).toHaveCount(0);
});
