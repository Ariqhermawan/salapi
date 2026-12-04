import { test, expect } from "@playwright/test";
import { homeCause, mockHomeCauses } from "./helpers/home-campaigns";

// Owner decision, 2 Dec 2026: the fictional Circles catalog renders only in
// local preview. Run the example-screen tests against a build and runner that
// both set NEXT_PUBLIC_LOCAL_PREVIEW=1; production-mode builds assert the
// redirect to /causes and the D4 archive instead.
const CIRCLES_PREVIEW = process.env.NEXT_PUBLIC_LOCAL_PREVIEW === "1";
const CIRCLES_CLOSED = "The Circles examples render only in local preview";
const donationEntry = /^(Preview a pledge|Donate Testnet XLM)$/;
type DonationMode = "preview" | "testnet";

async function donationScreen(page: import("@playwright/test").Page, expected: DonationMode) {
  const main = page.locator("#app-content");
  const heading = main.getByRole("heading", { name: /^(Donate|Test a donation)$/, exact: true, level: 1 });
  await expect(heading).toBeVisible({ timeout: 20000 });
  await expect(heading).toHaveText(expected === "preview" ? "Donate" : "Test a donation");
  if (expected === "preview") {
    await expect(main.getByText("Prototype · no payment", { exact: true })).toBeVisible();
    await expect(main.getByText("Where your pledge would go", { exact: true })).toBeVisible();
    await expect(main.getByRole("button", { name: "Review local donation", exact: true })).toBeVisible();
    await expect(main.getByText(/No payment method, authorization or/)).toBeVisible();
  } else {
    await expect(main.getByText("Fictional cause, real Testnet transaction", { exact: true })).toBeVisible();
    await expect(main.getByText(/Testnet demo wallets receive test tokens, not the pictured organizer or NGO/)).toBeVisible();
    const signIn = main.getByRole("link", { name: "Sign in with Google", exact: true });
    const unavailableIdentity = main.getByText("Your account must be verified before donating.");
    await expect(signIn.or(unavailableIdentity)).toBeVisible({ timeout: 20000 });
    if (await signIn.count()) await expect(signIn).toHaveAttribute("href", /^\/signin\?next=%2Fcircles%2F[a-z0-9-]+%2Fdonate$/);
    else await expect(main.getByRole("button", { name: "Check account", exact: true })).toBeVisible();
    await expect(main.getByRole("button", { name: "Review Testnet donation", exact: true }).and(main.locator("button:not([disabled])"))).toHaveCount(0);
    await expect(main.getByRole("button", { name: "Confirm Testnet donation", exact: true })).toHaveCount(0);
    await expect(main.getByRole("button", { name: "Request launch notification", exact: true })).toHaveCount(0);
    await expect(main.getByText("Testnet donation confirmed", { exact: true })).toHaveCount(0);
  }
}

test("Home renders wallet actions and verified Testnet causes with a distinct browse link", async ({ page }) => {
  await mockHomeCauses(page, [homeCause("20", "Newest Testnet cause")]);
  await page.goto("/", { waitUntil: "domcontentloaded", timeout: 45000 });
  const home = page.locator('[data-testid="home-dashboard"], [data-testid="prototype-home"]');
  await expect(home).toHaveCount(1);
  const actions = home.getByRole("navigation", { name: "Wallet actions", exact: true });
  for (const label of ["Top up", "Withdraw", "Send", "Receive"]) await expect(actions.getByRole("link", { name: label, exact: true })).toBeVisible();
  const causes = home.locator('section[aria-labelledby="prototype-home-causes"]');
  const cards = causes.getByTestId("home-cause-pick");
  await expect(cards).toHaveCount(1);
  await expect(cards.first()).toHaveAttribute("data-cause-href", "/cause-v1/20");
  await expect(cards.first()).toContainText("Newest Testnet cause");
  await expect(causes.getByRole("link", { name: "See all", exact: true })).toHaveAttribute("href", "/causes");
});

test("Circles donation entry clearly separates the no-payment preview from gated Testnet donations", async ({ page }, testInfo) => {
  test.skip(!CIRCLES_PREVIEW, CIRCLES_CLOSED);
  await page.goto("/circles/tino-relief", { waitUntil: "domcontentloaded", timeout: 45000 });
  await expect(page.locator("h1#circle-title")).toBeVisible({ timeout: 20000 });
  const donate = page.getByRole("link", { name: donationEntry });
  const mode: DonationMode = (await donate.innerText()).trim() === "Preview a pledge" ? "preview" : "testnet";
  await donate.click();
  await expect(page).toHaveURL(/\/circles\/[a-z0-9-]+\/donate$/);
  await expect(page).toHaveTitle(/Salapi/);
  await donationScreen(page, mode);
  await page.screenshot({ path: testInfo.outputPath(`${mode}-donation-boundary.png`), fullPage: false });
});

test("Campaign discovery keeps fictional Circles examples separate from Testnet campaigns", async ({ page }) => {
  test.skip(!CIRCLES_PREVIEW, CIRCLES_CLOSED);
  await page.goto("/campaigns?mode=examples", { waitUntil: "domcontentloaded", timeout: 45000 });
  await expect(page.getByRole("link", { name: "Browse examples", exact: true })).toHaveAttribute("aria-current", "page");
  await expect(page.getByRole("heading", { name: "A cause can bring us closer.", exact: true })).toBeVisible();
  await expect(page.getByRole("link", { name: "Explore this concept", exact: true })).toHaveCount(29);
  await expect(page.getByRole("group", { name: "Example cause categories", exact: true }).getByRole("button")).toHaveCount(10);
  await page.getByRole("link", { name: "Testnet causes", exact: true }).click();
  await expect(page).toHaveURL(/\/campaigns\?mode=testnet$/);
  await expect(page.getByRole("link", { name: "Testnet causes", exact: true })).toHaveAttribute("aria-current", "page");
  await expect(page.getByRole("heading", { name: "Causes", exact: true })).toBeVisible();
  await expect(page.getByRole("searchbox", { name: "Search causes", exact: true })).toBeVisible();
  // Local preview lists browser-only example D4 causes, not contract reads. The
  // production test below asserts the D4 contract wording on this list.
  await expect(page.getByText("Separate D4 escrow in valueless Testnet XLM. Circles example totals are not contract balances.", { exact: true })).toBeVisible();
});

test("Arisan room list exposes create and join actions even before rooms are deployed", async ({ page }) => {
  test.skip(process.env.NEXT_PUBLIC_LOCAL_PREVIEW !== "1", "Arisan is closed to new rooms in production (owner, 3 Dec 2026)");
  await page.setViewportSize({ width: 393, height: 852 });
  await page.goto("/vaults", { waitUntil: "domcontentloaded", timeout: 45000 });
  await expect(page.getByRole("heading", { name: "Arisan", exact: true })).toBeVisible();
  const empty = page.getByTestId("arisan-empty");
  await expect(empty.getByRole("heading", { name: "No rooms yet", exact: true })).toBeVisible();
  const artwork = empty.locator('img[alt=""]');
  await expect(artwork).toBeVisible();
  const artworkBox = await artwork.boundingBox();
  const titleBox = await empty.getByRole("heading", { name: "No rooms yet", exact: true }).boundingBox();
  const actions = empty.getByRole("navigation", { name: "Create or join an Arisan room" });
  const actionsBox = await actions.boundingBox();
  expect(artworkBox).not.toBeNull();
  expect(titleBox).not.toBeNull();
  expect(actionsBox).not.toBeNull();
  // The v4.2 source screen header (back button to Home, 2026-11-30) sits above the centred empty state.
  expect(Math.abs(artworkBox!.y - 206)).toBeLessThanOrEqual(4);
  expect(Math.abs(titleBox!.y - 462)).toBeLessThanOrEqual(4);
  expect(Math.abs(actionsBox!.y - 530)).toBeLessThanOrEqual(4);
  const create = page.getByRole("link", { name: "Create a room", exact: true }).or(page.getByRole("button", { name: "Create a room", exact: true }));
  const join = page.getByRole("link", { name: "Join with a code", exact: true }).or(page.getByRole("button", { name: "Join with a code", exact: true }));
  await expect(create).toBeEnabled();
  await expect(join).toBeEnabled();
  await create.click();
  await expect(page).toHaveURL(/\/arisan\/new$/);
  await expect(page.getByRole("heading", { name: /create|new room/i })).toBeVisible();
});

test("Example organizer tools return to the cause and keep their canonical links", async ({ page }) => {
  test.skip(!CIRCLES_PREVIEW, CIRCLES_CLOSED);
  await page.goto("/circles/cats-recovery", { waitUntil: "domcontentloaded", timeout: 45000 });
  await expect(page.locator("h1#circle-title")).toHaveText("Clinic recovery for injured cats", { timeout: 20000 });
  await page.getByRole("link", { name: "Explore organizer tools", exact: true }).click();
  await expect(page).toHaveURL(/\/circles\/cats-recovery\/manage$/);
  await expect(page.getByRole("heading", { name: "Care for the cause.", exact: true, level: 1 })).toBeVisible({ timeout: 20000 });
  await page.getByRole("button", { name: "Back", exact: true }).first().click();
  await expect(page).toHaveURL(/\/circles\/cats-recovery$/);
  await page.getByRole("link", { name: /^View example organizer profile:/ }).click();
  await expect(page).toHaveURL(/\/circles\/cats-recovery\/organizer$/);
  await expect(page.locator("h1#organizer-name")).toBeVisible({ timeout: 20000 });
  await expect(page.getByRole("link", { name: "View example cause", exact: true })).toHaveAttribute("href", "/circles/cats-recovery");
  await expect(page.getByRole("link", { name: "Browse Circles", exact: true })).toHaveAttribute("href", "/circles");
});

test("Production closes every Circles example route, including unknown slugs, into the live Cause catalog", async ({ page, request }) => {
  test.skip(CIRCLES_PREVIEW, "Local preview keeps the Circles examples");
  for (const route of ["/circles", "/circles/tino-relief?tab=updates", "/circles/tino-relief/donate", "/circles/cats-recovery/manage",
    "/circles/tino-relief/organizer", "/circles/create", "/circles/supported", "/circles/not-a-real-cause", "/campaigns",
    "/campaigns?mode=examples", "/campaigns?mode=unknown"]) {
    const response = await request.get(route, { maxRedirects: 0 });
    expect(response.status(), route).toBe(307);
    expect(new URL(response.headers().location ?? "", "http://salapi.invalid").pathname, route).toBe("/causes");
  }
  await page.goto("/circles/tino-relief", { waitUntil: "domcontentloaded", timeout: 45000 });
  await expect(page).toHaveURL(/\/causes$/);
  await expect(page.getByRole("heading", { name: "Causes", exact: true })).toBeVisible({ timeout: 20000 });
  // Static catalog art is served from public/circles and must not redirect.
  for (const asset of ["/circles/generated/tino-relief.png", "/circles/face-1.png", "/circles/disaster.jpg"]) {
    const response = await request.get(asset, { maxRedirects: 0 });
    expect(response.status(), asset).toBe(200);
  }
});

test("Production keeps the D4 and D5 archive routes and points discovery at the live catalog", async ({ page }) => {
  test.skip(CIRCLES_PREVIEW, "Local preview keeps the examples tab");
  await page.goto("/campaigns?mode=testnet", { waitUntil: "domcontentloaded", timeout: 45000 });
  await expect(page).toHaveURL(/\/campaigns\?mode=testnet$/);
  const discovery = page.getByRole("navigation", { name: "Cause discovery", exact: true });
  await expect(discovery.getByRole("link", { name: "Testnet causes", exact: true })).toHaveAttribute("aria-current", "page");
  await expect(discovery.getByRole("link", { name: "Current causes", exact: true })).toHaveAttribute("href", "/causes");
  await expect(discovery.getByRole("link", { name: "Browse examples", exact: true })).toHaveCount(0);
  await expect(page.getByText("Earlier D4 causes in valueless Testnet XLM. Refunds and releases follow each cause's original terms.", { exact: true })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Causes", exact: true })).toBeVisible();
  await expect(page.getByText(/Cause terms and balances are read from the Stellar Testnet D4 contract/)).toBeVisible();
  await page.goto("/campaigns?id=1", { waitUntil: "domcontentloaded", timeout: 45000 });
  await expect(page).toHaveURL(/\/campaigns\?id=1$/);
  await expect(page.locator("#app-content")).toBeVisible({ timeout: 20000 });
  await page.goto("/campaigns?mode=recurring", { waitUntil: "domcontentloaded", timeout: 45000 });
  await expect(page).toHaveURL(/\/campaigns\?mode=recurring$/);
  await expect(page.locator("#app-content")).toBeVisible({ timeout: 20000 });
});
