import { existsSync, readFileSync } from "node:fs";
import { test, expect, type Locator, type Page } from "@playwright/test";
import { mockHomeCauses } from "./helpers/home-campaigns";

const fixtureWallet = {
  address: "GAKZLTZFGSSM372XUKW2ZIJ5GSHVVIW5BYZIKIXRW2BW4MM6TUI5536Y",
  pesos: 65000,
  pesoLabel: "Isolated legacy nominal",
  nativeStroops: "100000000000",
};
// USDC on Home (PR-12): a USDC user's wallet state (preview owner, or anyone in `default`), and an XLM-first wallet
// that also holds USDC ([C10]), exactly as walletState sends them.
const usdcWallet = { ...fixtureWallet, asset: "USDC", usdcUnits: "1000000000", xlmAvailableStroops: "99985000000" };
const heldUsdcWallet = { ...fixtureWallet, usdcUnits: "1000000000" };

function quote(now: number, price = 0.25, status: "fresh" | "stale" = "fresh", ageMs = 0) {
  const updatedAt = Math.floor((now - ageMs) / 1000);
  return {
    status,
    source: "CoinGecko",
    fetchedAt: Math.floor(now / 1000),
    assets: {
      xlm: { prices: { usd: price, php: price * 56, idr: price * 16000, vnd: price * 25000 }, updatedAt },
      usdc: { prices: { usd: 0.9998, php: 55.9888, idr: 15996.8, vnd: 24995 }, updatedAt },
    },
  };
}

async function setup(page: Page, priceBody: () => object, wallet: object = fixtureWallet) {
  const manifestPath = [".next/server/server-reference-manifest.json", ".next/dev/server/server-reference-manifest.json"].find(file => existsSync(file))!;
  const manifest = JSON.parse(readFileSync(manifestPath, "utf8"));
  const names = new Map(Object.entries(manifest.node as Record<string, { exportedName: string }>).map(([id, value]) => [id, value.exportedName]));
  expect([...names.values()]).toContain("homeWalletOverview");
  const calls = { quotes: 0, walletFailuresVerified: 0, forbidden: [] as string[] };
  const errors: string[] = [];
  page.on("pageerror", error => errors.push(error.message));
  page.on("console", message => { if (message.type() === "error") errors.push(message.text()); });
  await page.addInitScript(() => localStorage.setItem("salapi_currency", "en"));
  await page.route("**/*", async route => {
    const request = route.request(), url = new URL(request.url());
    if (url.pathname === "/api/market-prices") {
      expect(request.method()).toBe("GET");
      calls.quotes++;
      return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(priceBody()) });
    }
    if (!new Set(["POST", "PUT", "PATCH", "DELETE"]).has(request.method())) return route.continue();
    const name = names.get(request.headers()["next-action"]);
    // Home reads its wallet through homeWalletOverview (walletState and @username in one action); either way only the
    // isolated server's honest failure is replaced, so no real wallet is ever read or shown.
    if (name === "walletState" || name === "homeWalletOverview") {
      const response = await route.fetch();
      expect(response.ok()).toBe(true);
      const body = await response.text();
      const failure = '{"ok":false,"error":"Your wallet balance is unavailable."}';
      expect(body).toContain(failure);
      calls.walletFailuresVerified++;
      return route.fulfill({ response, body: body.replace(failure, JSON.stringify(wallet)) });
    }
    if (name === "myHandle" || name === "disasterV4State") return route.continue();
    calls.forbidden.push(name ?? `${request.method()} ${url.pathname}`);
    return route.fulfill({ status: 403, body: "Isolated market-price QA: mutation blocked" });
  });
  return { calls, errors };
}

async function openHome(page: Page, { estimateLine = true }: { estimateLine?: boolean } = {}) {
  await page.goto("/", { waitUntil: "domcontentloaded" });
  await expect(page).toHaveURL(/\/$/);
  await expect(page.locator('[data-testid="home-dashboard"]')).toBeVisible();
  const wallet = page.getByRole("region", { name: "Your Testnet wallet", exact: true });
  await expect(wallet).toBeVisible();
  const estimate = wallet.locator("[data-home-balance]");
  if (await estimate.count() === 0 && await wallet.getByText("Guest account", { exact: true }).count()) {
    await expect(wallet.getByText("Guest account", { exact: true })).toBeVisible();
    // The stub may still be asking the server for the wallet (route.fetch in `setup`). "wait" does not hold it: once another
    // request finishes, Playwright turns interception off and sends the wallet's request on itself, and the stub's own answer
    // then fails with "Route is already handled!". Nothing of this test is left to answer, so that late answer is dropped.
    await page.unrouteAll({ behavior: "ignoreErrors" });
    test.skip(true, "Market value is private and is not rendered for a guest wallet.");
  }
  await expect(estimate).toHaveCount(1);
  await expect(estimate).toHaveAttribute("aria-live", "polite");
  const priceDetails = wallet.locator('button[aria-label="Price details"]');
  await expect(priceDetails).toHaveCount(estimateLine ? 1 : 0);
  return { wallet, estimate, priceDetails };
}

/** The four rows of the card stay inside it, and nothing scrolls sideways (PR-12's lines are one line each). */
async function expectCardFits(page: Page, wallet: Locator) {
  const box = await wallet.boundingBox();
  expect(box).not.toBeNull();
  for (const line of await wallet.locator("strong, a, button, p").all()) {
    const inner = await line.boundingBox();
    if (!inner) continue;
    expect(inner.x).toBeGreaterThanOrEqual(box!.x - 1);
    expect(inner.x + inner.width).toBeLessThanOrEqual(box!.x + box!.width + 1);
    expect(inner.y + inner.height).toBeLessThanOrEqual(box!.y + box!.height + 1);
  }
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
  return box!.height;
}

function localOnly(baseURL: string | undefined) {
  test.skip(!["localhost", "127.0.0.1", "[::1]"].includes(new URL(baseURL!).hostname), "Read-only wallet fixtures never target a live deployment");
}

test.describe("CoinGecko wallet estimates, isolated browser QA", () => {
  test.beforeEach(({ baseURL }) => localOnly(baseURL));

  test("fresh native balance estimate shows its source and refreshes without sending a transaction", async ({ page }, testInfo) => {
    await page.setViewportSize({ width: 390, height: 740 });
    let price = 0.25;
    const fixture = await setup(page, () => quote(Date.now(), price));
    const { estimate, priceDetails } = await openHome(page);
    await expect(priceDetails).toHaveAttribute("data-price-status", "fresh");
    await expect(estimate).toHaveText("≈ 2,500.50");
    await expect(priceDetails).toContainText("10,000.00 XLM");
    await priceDetails.click();
    const prices = page.getByRole("dialog", { name: "Prices", exact: true });
    await expect(prices).toBeVisible();
    const source = prices.getByRole("link", { name: "CoinGecko", exact: true });
    await expect(source).toHaveAttribute("href", "https://www.coingecko.com");
    await expect(source.getByRole("img", { name: "CoinGecko", exact: true })).toBeVisible();
    const home = page.getByTestId("home-dashboard");
    const actions = home.getByRole("navigation", { name: "Wallet actions", exact: true });
    for (const label of ["Top up", "Withdraw", "Send", "Receive"]) await expect(actions.getByRole("link", { name: label, exact: true })).toBeVisible();
    price = 0.3;
    await prices.getByRole("button", { name: "Refresh prices", exact: true }).click();
    await expect(estimate).toHaveText("≈ 3,000.60");
    expect(fixture.calls.quotes).toBe(2);
    expect(fixture.calls.walletFailuresVerified).toBe(1);
    expect(fixture.calls.forbidden).toEqual([]);
    expect(fixture.errors).toEqual([]);
    await page.screenshot({ path: testInfo.outputPath("market-mobile-manual-refresh.png"), fullPage: false });
  });

  test("automatic quote refresh updates the estimate without rereading the wallet", async ({ page }) => {
    let now = Date.now(), price = 0.25;
    await page.clock.install({ time: new Date(now) });
    const fixture = await setup(page, () => quote(now, price));
    const { estimate } = await openHome(page);
    await expect(estimate).toHaveText("≈ 2,500.50");
    now += 61_000;
    price = 0.4;
    await page.clock.fastForward(61_000);
    await expect(estimate).toHaveText("≈ 4,000.80");
    expect(fixture.calls.quotes).toBe(2);
    expect(fixture.calls.walletFailuresVerified).toBe(1);
    expect(fixture.calls.forbidden).toEqual([]);
    expect(fixture.errors).toEqual([]);
  });

  test("stale prices expire to unavailable instead of showing zero or a stale estimate", async ({ page }) => {
    let now = Date.now();
    let body: object = quote(now, 0.25, "stale", 121_000);
    await page.clock.install({ time: new Date(now) });
    const fixture = await setup(page, () => body);
    const { estimate, priceDetails } = await openHome(page);
    await expect(priceDetails).toHaveAttribute("data-price-status", "stale");
    await expect(estimate).toHaveText("≈ 2,500.50");
    await priceDetails.click();
    const prices = page.getByRole("dialog", { name: "Prices", exact: true });
    await expect(prices).toContainText("Last known prices · stale");
    now += 181_000;
    body = { status: "unavailable", source: "CoinGecko", reason: "provider-unavailable" };
    await page.clock.fastForward(181_000);
    await expect(priceDetails).toHaveAttribute("data-price-status", "unavailable");
    await expect(estimate).toHaveText("Market price unavailable");
    await expect(estimate).not.toContainText("$0");
    await expect(priceDetails).toContainText("10,000.00 XLM");
    expect(fixture.calls.forbidden).toEqual([]);
    expect(fixture.errors).toEqual([]);
  });

  test("unavailable market data never falls back to a fixed balance valuation", async ({ page }) => {
    const fixture = await setup(page, () => ({ status: "unavailable", source: "CoinGecko", reason: "not-configured" }));
    const { estimate, priceDetails } = await openHome(page);
    await expect(priceDetails).toHaveAttribute("data-price-status", "unavailable");
    await expect(estimate).toHaveText("Market price unavailable");
    await expect(estimate).not.toContainText("$1,120");
    await expect(estimate).not.toContainText("$0");
    expect(fixture.calls.forbidden).toEqual([]);
    expect(fixture.errors).toEqual([]);
  });

  for (const viewport of [{ width: 390, height: 740 }, { width: 1280, height: 800 }, { width: 1440, height: 950 }]) {
    test(`wallet and cause layout has no horizontal overflow at ${viewport.width}x${viewport.height}`, async ({ page }) => {
      await page.setViewportSize(viewport);
      const fixture = await setup(page, () => quote(Date.now()));
      await mockHomeCauses(page, []);
      const { wallet } = await openHome(page);
      const geometry = await page.evaluate(() => {
        const frame = document.querySelector<HTMLElement>(".sl-app-frame")!;
        const main = document.querySelector<HTMLElement>("#app-content")!;
        return { frameWidth: frame.getBoundingClientRect().width, mainWidth: main.clientWidth, mainContent: main.scrollWidth,
          documentWidth: document.documentElement.scrollWidth, viewportWidth: innerWidth };
      });
      expect(geometry.frameWidth).toBeGreaterThan(0);
      expect(geometry.mainContent).toBeLessThanOrEqual(geometry.mainWidth + 1);
      expect(geometry.documentWidth).toBeLessThanOrEqual(geometry.viewportWidth + 1);
      const causes = page.locator('section[aria-labelledby="prototype-home-causes"]');
      await expect(causes.getByRole("status")).toContainText("No causes yet");
      await expect(causes.getByRole("status")).toContainText("Start the first one.");
      await expect(causes.getByRole("link", { name: "See all", exact: true })).toHaveCount(0);
      await expect(causes.getByRole("button", { name: "Create cause", exact: true })).toBeVisible();
      expect(fixture.calls.forbidden).toEqual([]);
      expect(fixture.errors).toEqual([]);
      await expect(wallet.locator("[data-native-stroops]")).toBeVisible();
    });
  }
});

test.describe("USDC on Home (PR-12), isolated browser QA", () => {
  test.beforeEach(({ baseURL }) => localOnly(baseURL));

  test("a USDC wallet shows exact USDC first, no XLM anywhere, and estimates only in other currencies", async ({ page }) => {
    await page.setViewportSize({ width: 393, height: 852 });
    const fixture = await setup(page, () => quote(Date.now()), usdcWallet);
    const { wallet, estimate } = await openHome(page, { estimateLine: false });
    // The figure is MoneyFlow (@number-flow/react): its whole text is its accessible name, while its shadow DOM holds
    // 0-9 for each digit that can roll, so the text Playwright gathers is not the figure.
    await expect(estimate.getByRole("img", { name: "100.00", exact: true })).toBeVisible();
    await expect(estimate).toHaveAttribute("data-balance-asset", "USDC");
    const fee = wallet.locator("[data-home-fee-line]");
    // Owner decision (7 Dec 2026): a USDC user sees no XLM, so the second line names the asset, not a fee balance.
    await expect(fee).toHaveText("Testnet USDC · no real value");
    await expect(wallet).not.toContainText("XLM");
    await fee.click();
    const prices = page.getByRole("dialog", { name: "Prices", exact: true });
    await expect(prices).not.toContainText("Network fee balance");
    await expect(prices).not.toContainText("XLM");
    await expect(prices).toContainText("Your balance is Circle-issued Testnet USDC, shown exactly.");
    await page.keyboard.press("Escape");
    await wallet.getByRole("button", { name: "Balance shown in USDC. Change", exact: true }).click();
    await page.getByRole("radio", { name: /PHP · Philippine Peso/ }).click();
    // 100 USDC × ₱55.9888 per USDC: an estimate, so marked ≈; the exact USDC moves to the second line.
    await expect(estimate.getByRole("img", { name: "≈ ₱5,598.88", exact: true })).toBeVisible();
    await expect(fee).toHaveText("100.00 USDC");
    await expectCardFits(page, wallet);
    expect(fixture.calls.walletFailuresVerified).toBe(1);
    expect(fixture.calls.forbidden).toEqual([]);
    expect(fixture.errors).toEqual([]);
  });

  test("[C10] an XLM wallet that also holds USDC keeps its XLM figure and shows the USDC exactly under it", async ({ page }) => {
    await page.setViewportSize({ width: 393, height: 852 });
    const fixture = await setup(page, () => quote(Date.now()), heldUsdcWallet);
    const { wallet, estimate } = await openHome(page, { estimateLine: false });
    await expect(estimate).toHaveText("≈ 2,500.50");
    await expect(wallet.locator("[data-native-stroops]")).toBeVisible();
    await expect(wallet.locator("[data-home-usdc]")).toHaveText("Also 100.00 USDC");
    await expectCardFits(page, wallet);
    expect(fixture.calls.forbidden).toEqual([]);
    expect(fixture.errors).toEqual([]);
  });
});

test.describe("Guest wallet card under the USDC rollout ([C25]), isolated browser QA", () => {
  test.beforeEach(({ baseURL }) => localOnly(baseURL));

  // The dev/CI harness stands in for the two server settings: the rollout phase and, for what the guest card says only,
  // the grant mode (lib/server/e2eHarness.ts). Neither cookie starts or builds a grant.
  const PHASE = { name: "salapi_e2e_phase", value: "default" };
  const GRANT = { name: "salapi_e2e_grant", value: "signup" };
  const OFFER: Record<string, string> = { en: "Sign in to get 100 Testnet USDC", tl: "Mag-sign in: 100 Testnet USDC", vi: "Đăng nhập: 100 USDC Testnet" };

  /** Home as a guest. The root layout decides the pill's words on the server, so they are already right here. */
  async function guestCard(page: Page) {
    await mockHomeCauses(page, []);
    await page.goto("/", { waitUntil: "domcontentloaded" });
    const wallet = page.getByRole("region", { name: "Your Testnet wallet", exact: true });
    await expect(wallet).toBeVisible();
    // A guest card, or a signed-in card (a figure, its loading state or an unavailable state): a guest card only here.
    await expect(wallet.getByText("Guest account", { exact: true }).or(wallet.locator("[data-home-balance], [role='status']")).first()).toBeVisible();
    if (await wallet.getByText("Guest account", { exact: true }).count() === 0) test.skip(true, "A signed-in browser has no guest card.");
    return wallet;
  }

  /** The pill's words sit on one line inside it, and the pill inside the card: no wrap, no clipping, no spill. */
  async function expectOneLinePill(pill: Locator) {
    const fit = await pill.evaluate(element => {
      const label = element.querySelector("span") ?? element;
      const range = document.createRange();
      range.selectNodeContents(label);
      const lines = new Set([...range.getClientRects()].filter(rect => rect.width > 0).map(rect => Math.round(rect.top))).size;
      const card = element.closest("section")!.getBoundingClientRect(), box = element.getBoundingClientRect();
      return { lines, labelClipped: label.scrollWidth > label.clientWidth + 1, pillClipped: element.scrollWidth > element.clientWidth + 1,
        height: box.height, inside: box.left >= card.left - 1 && box.right <= card.right + 1 && box.bottom <= card.bottom + 1 };
    });
    expect(fit).toEqual({ lines: 1, labelClipped: false, pillClipped: false, height: fit.height, inside: true });
    expect(fit.height).toBeLessThanOrEqual(36.5);
  }

  test("off: the guest card offers Sign in with Google and shows no USDC figure", async ({ page }) => {
    await page.setViewportSize({ width: 393, height: 852 });
    const wallet = await guestCard(page);
    await expect(wallet.getByRole("link", { name: "Sign in with Google", exact: true })).toHaveAttribute("href", "/signin?next=%2Fapp");
    await expect(wallet).not.toContainText("100 Testnet USDC");
    await expect(wallet.locator("[data-home-balance], [data-usdc-units], [data-home-usdc], [data-home-fee-line], [data-usdc-grant]")).toHaveCount(0);
  });

  test("preview with grants off promises nothing: the plain Sign in with Google", async ({ page, context, baseURL }) => {
    await page.setViewportSize({ width: 393, height: 852 });
    await context.addCookies([{ ...PHASE, url: baseURL! }]);
    const wallet = await guestCard(page);
    await expect(wallet.getByRole("link", { name: "Sign in with Google", exact: true })).toBeVisible();
    await expect(wallet).not.toContainText("100 Testnet USDC");
    await expect(wallet.locator("[data-usdc-grant]")).toHaveCount(0);
  });

  test("while USDC rolls out with grants on, the same pill offers 100 Testnet USDC from its first paint, one line, same card height", async ({ page, context, baseURL }) => {
    for (const viewport of [{ width: 393, height: 852 }, { width: 360, height: 640 }, { width: 320, height: 568 }]) {
      await page.setViewportSize(viewport);
      await context.clearCookies({ name: PHASE.name });
      await context.clearCookies({ name: GRANT.name });
      const off = await guestCard(page);
      await expect(off.getByRole("link", { name: "Sign in with Google", exact: true })).toBeVisible();
      const offHeight = await expectCardFits(page, off);
      await context.addCookies([{ ...PHASE, url: baseURL! }, { ...GRANT, url: baseURL! }]);
      // The server's first HTML already carries the offer: nothing on the page swaps the words later.
      const html = await (await page.request.get("/")).text();
      expect(html).toContain(">Sign in to get 100 Testnet USDC</span>");
      const rolling = await guestCard(page);
      const pill = rolling.getByRole("link", { name: OFFER.en, exact: true });
      await expect(pill).toHaveAttribute("href", "/signin?next=%2Fapp");
      await expect(pill).toHaveAttribute("data-usdc-grant", "true");
      await expect(rolling.getByText("Guest account", { exact: true })).toBeVisible();
      await expect(rolling.locator("[data-home-balance], [data-usdc-units], [data-home-usdc], [data-home-fee-line]")).toHaveCount(0);
      await expectOneLinePill(pill);
      expect(await expectCardFits(page, rolling)).toBeCloseTo(offHeight, 0);
    }
  });

  for (const locale of ["tl", "vi"] as const) for (const viewport of [{ width: 360, height: 640 }, { width: 320, height: 568 }]) {
    test(`the ${locale} offer stays one line inside its pill at ${viewport.width}x${viewport.height}`, async ({ page, context, baseURL }) => {
      await page.setViewportSize(viewport);
      await context.addCookies([{ ...PHASE, url: baseURL! }, { ...GRANT, url: baseURL! }, { name: "salapi_locale", value: locale, url: baseURL! }]);
      await mockHomeCauses(page, []);
      await page.goto("/", { waitUntil: "domcontentloaded" });
      // The wallet card in this locale's words; a guest's card is the one with Salapi's own sign-in pill.
      const card = page.getByTestId("home-dashboard").locator("section").first();
      await expect(card.locator("a[href='/signin?next=%2Fapp']").or(card.locator("[data-home-balance], [role='status']")).first()).toBeVisible();
      if (await card.locator("a[href='/signin?next=%2Fapp']").count() === 0) test.skip(true, "A signed-in browser has no guest card.");
      const pill = card.locator("[data-usdc-grant]");
      await expect(pill).toHaveText(OFFER[locale]);
      await expectOneLinePill(pill);
      await expectCardFits(page, card);
    });
  }
});
