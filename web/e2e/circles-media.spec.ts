import { test, expect, type Page } from "@playwright/test";
import { HOME_CATALOG_NOW, homeCause, mockHomeCauses } from "./helpers/home-campaigns";

// Candidate UI coverage. Guest contexts only; all mutation HTTP methods are
// intercepted. No auth session, signup, transfer, campaign or database write.
// Expected to run against an approved candidate Preview, not an older release.
// Owner decision, 2 Dec 2026: the Circles example screens render only in
// local preview (build and runner both set NEXT_PUBLIC_LOCAL_PREVIEW=1).
const CIRCLES_PREVIEW = process.env.NEXT_PUBLIC_LOCAL_PREVIEW === "1";
const CIRCLES_CLOSED = "The Circles examples render only in local preview";
test.use({ serviceWorkers: "block" });
test.beforeEach(async ({ page }) => {
  await page.route("**/*", async route => {
    if (["POST", "PUT", "PATCH", "DELETE"].includes(route.request().method())) {
      await route.fulfill({ status: 403, contentType: "application/json", body: JSON.stringify({ error: "Read-only QA: mutation blocked" }) });
      return;
    }
    await route.continue();
  });
});

test("a cold gallery waits for real React handlers and the first permitted Next click changes the photo", async ({ page }) => {
  test.skip(!CIRCLES_PREVIEW, CIRCLES_CLOSED);
  await page.setViewportSize({ width: 390, height: 844 });
  let release!: () => void;
  const gate = new Promise<void>(resolve => { release = resolve; });
  let heldScripts = 0;
  await page.route("**/_next/**", async route => {
    if (route.request().resourceType() === "script") {
      heldScripts++;
      await gate;
    }
    await route.fallback();
  });
  try {
    await page.goto("/circles/tino-relief", { waitUntil: "domcontentloaded", timeout: 45000 });
    const gallery = page.getByRole("region", { name: "Fictional cause photo gallery", exact: true });
    const next = gallery.getByRole("button", { name: "Next photo", exact: true });
    const caption = gallery.locator("figcaption");
    await expect(gallery).toBeVisible();
    await expect(gallery).toHaveAttribute("aria-busy", "true");
    await expect(next).toBeDisabled();
    await expect(gallery.getByRole("button", { name: "Previous photo", exact: true })).toBeDisabled();
    for (const button of await gallery.getByRole("button", { name: /^Show photo/ }).all()) await expect(button).toBeDisabled();
    expect(heldScripts, "Disabled controls are observed with actual React chunks held").toBeGreaterThan(0);
    await next.evaluate(button => (button as HTMLButtonElement).click());
    await expect(caption).toContainText("Photo 1 of 3");
    // Native disabled state makes actionability wait for the real handler.
    const firstClick = next.click();
    release();
    await firstClick;
    await expect(gallery).toHaveAttribute("aria-busy", "false");
    await expect(caption).toContainText("Photo 2 of 3");
  } finally { release(); }
});

async function noHorizontalOverflow(page: Page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBe(true);
}

for (const width of [320, 390, 1280]) test(`gallery and fictional donor feed are usable at ${width}px`, async ({ page }) => {
  test.skip(!CIRCLES_PREVIEW, CIRCLES_CLOSED);
  await page.setViewportSize({ width, height: width === 1280 ? 800 : 844 });
  await page.goto("/circles/tino-relief", { waitUntil: "domcontentloaded", timeout: 45000 });
  const gallery = page.getByRole("region", { name: "Fictional cause photo gallery", exact: true });
  await expect(gallery).toBeVisible({ timeout: 20000 });
  await expect(gallery.getByRole("button", { name: /^Show photo/ })).toHaveCount(3);
  const caption = gallery.locator("figcaption");
  await expect(caption).toContainText("Photo 1 of 3");
  const next = gallery.getByRole("button", { name: "Next photo", exact: true });
  const bounds = await next.boundingBox();
  const targetSize = width < 1024 ? 44 : 36; // Desktop app frame is visually scaled inside the page.
  expect(bounds?.width).toBeGreaterThanOrEqual(targetSize); expect(bounds?.height).toBeGreaterThanOrEqual(targetSize);
  await next.click(); await expect(caption).toContainText("Photo 2 of 3");
  await expect(caption).toContainText(/Not an actual cause photo|Not a photo of this cause/);
  await gallery.getByRole("button", { name: "Previous photo", exact: true }).click();
  await expect(caption).toContainText("Photo 1 of 3");
  await gallery.getByRole("button", { name: "Show photo 3 of 3", exact: true }).click();
  await expect(caption).toContainText("Photo 3 of 3");
  await gallery.focus(); await gallery.press("Home"); await expect(caption).toContainText("Photo 1 of 3");
  await gallery.press("ArrowLeft"); await expect(caption).toContainText("Photo 3 of 3");
  const activePhoto = gallery.locator("figure img");
  await expect.poll(() => activePhoto.evaluate(image => (image as HTMLImageElement).complete && (image as HTMLImageElement).naturalWidth > 0)).toBe(true);
  await expect(activePhoto).toHaveAttribute("alt", /AI-generated|Generated illustrative/);
  await expect(gallery.getByText("AI illustration", { exact: true })).toBeVisible();
  // Blocked mapping reads are unknown, not proof this cause is unlinked.
  if (await page.getByTestId("circle-testnet-summary").count()) {
    await expect(page.getByRole("region", { name: "Example donor activity", exact: true })).toHaveCount(0);
  }
  // Completed fictional history is definitively an example in either mode.
  await page.goto("/circles/cebu-boat-repairs", { waitUntil: "domcontentloaded" });
  const feed = page.getByRole("region", { name: "Example donor activity", exact: true });
  await expect(feed.getByText("5 sample entries", { exact: true })).toBeVisible();
  await expect(feed.locator("li")).toHaveCount(5);
  await expect(feed.getByText("Anonymous (example)", { exact: true })).toHaveCount(2);
  const anonymousRows = feed.locator("li").filter({ has: page.getByText("Anonymous (example)", { exact: true }) });
  await expect(anonymousRows.locator("img")).toHaveCount(0);
  await expect(feed.getByText("Lina P. (example)", { exact: true })).toBeVisible();
  await expect(feed.getByText("Example amount", { exact: true })).toHaveCount(5);
  await expect(feed.locator("time")).toHaveCount(5);
  await expect(feed).toContainText("No real donations or public donor records.");
  await noHorizontalOverflow(page);
});

test("organizer identities show a fictional individual portrait or NGO logo with disclaimers", async ({ page }) => {
  test.skip(!CIRCLES_PREVIEW, CIRCLES_CLOSED);
  for (const [cause, expectedPath] of [["tino-relief", /face-1\.png/], ["cats-recovery", /organizers(?:%2F|\/)paws-home\.svg/]] as const) {
    await page.goto(`/circles/${cause}/organizer`, { waitUntil: "domcontentloaded", timeout: 45000 });
    const identity = page.locator('section[aria-labelledby="organizer-name"]');
    const avatar = identity.locator("img");
    await expect(avatar).toHaveCount(1);
    await expect(avatar).toHaveAttribute("src", expectedPath);
    await expect.poll(() => avatar.evaluate(image => (image as HTMLImageElement).complete && (image as HTMLImageElement).naturalWidth > 0)).toBe(true);
    await expect(identity).toContainText("Fictional profile. Verification, histories and ratings are simulated.");
    await expect(page.getByRole("link", { name: /^View completed example cause:/ })).toHaveCount(3);
  }
});

test("Home ranks open verified causes and uses category art only when the cover is absent", async ({ page }) => {
  const cover = "/prototype-causes/cause-tino.jpg";
  await mockHomeCauses(page, [
    homeCause("7", "Older open cause", { coverSrc: cover, recentDonorCount: 5 }),
    homeCause("9", "Newest open cause"),
    homeCause("10", "Fully funded cause", { netTotal: "100000000" }),
    homeCause("11", "Expired cause", { fundingDeadline: String(HOME_CATALOG_NOW) }),
  ]);
  await page.goto("/", { waitUntil: "domcontentloaded", timeout: 45000 });
  const home = page.locator('[data-testid="home-dashboard"], [data-testid="prototype-home"]');
  await expect(home).toHaveCount(1);
  const causes = home.locator('section[aria-labelledby="prototype-home-causes"]');
  const cards = causes.getByTestId("home-cause-pick");
  await expect(cards).toHaveCount(2);
  await expect(cards.nth(0)).toHaveAttribute("data-cause-href", "/cause-v1/7");
  await expect(cards.nth(0).locator("img")).toHaveAttribute("src", cover);
  await expect(cards.nth(1)).toHaveAttribute("data-cause-href", "/cause-v1/9");
  await expect(cards.nth(1)).toHaveAttribute("data-photo", "none");
  await expect(cards.nth(1).locator("img")).toHaveAttribute("src", "/prototype-causes/cat-medical.png");
  await expect(causes).not.toContainText("Fully funded cause");
  await expect(causes).not.toContainText("Expired cause");
  await expect(causes.getByRole("link", { name: "See all", exact: true })).toHaveAttribute("href", "/causes");
  await noHorizontalOverflow(page);
});
