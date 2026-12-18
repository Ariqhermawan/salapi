import { expect, test, type Page } from "@playwright/test";

// The guest welcome, Welcome A v2 (Ariq, 18 Dec 2026; components/welcome): shown once to a guest at Home's door, over
// Home. The CI server has no Supabase, so a spec asks for it with the harness cookie (lib/server/e2eHarness.ts
// harnessWelcome); every other spec opens Home as before. Public reads are fixed answers in Production's USDC phase.

test.beforeEach(({ baseURL }) => {
  test.skip(!["localhost", "127.0.0.1", "[::1]"].includes(new URL(baseURL!).hostname),
    "The welcome harness and its fixed public answers run only on development and CI servers");
});

const contractId = "CBXKHSDDOZPMPXSKVQ6IYWGZFJK44PGOY6MEGAL7Y7NQTZHSMC7CC2WD";
const wallet = "GAKZLTZFGSSM372XUKW2ZIJ5GSHVVIW5BYZIKIXRW2BW4MM6TUI5536Y";
const PHOTO = "/illustrations/page-pattern.webp";

function cause(id: string, title: string, now: number, { recentDonorCount = 5, photos = [PHOTO] }: { recentDonorCount?: number; photos?: string[] } = {}) {
  return { id, title, category: "Community", summary: `${title}.`, creatorWallet: wallet, creatorUsername: "adityapratama",
    location: "Central Lombok, West Nusa Tenggara, Indonesia", coverSrc: photos[0] ?? null,
    media: photos.map((url, index) => ({ url, type: "image", sha256: String(index).repeat(64), cover: index === 0 })),
    createdAt: String(now - 86_400), fundingDeadline: String(now + 19 * 86_400), goal: "14500000000", goalUsdCents: 145_000,
    total: "7026600000", netTotal: "7026600000", donorCount: 44, recentDonorCount, ratings: { count: 0, sum: 0 }, state: "Funding",
    paused: false, recurring: false };
}

async function welcomeHome(page: Page, base: string, { web = false, causes }: { web?: boolean; causes?: (now: number) => unknown[] } = {}) {
  const now = Math.floor(Date.now() / 1000);
  await page.context().addCookies([
    { name: "salapi_e2e_welcome", value: "1", url: base },
    { name: "salapi_e2e_phase", value: "default", url: base },
    ...(web ? [{ name: "salapi_view", value: "web", url: base }] : []),
  ]);
  await page.route("**/api/market-prices*", route => route.fulfill({ json: { status: "unavailable", source: "CoinGecko", reason: "provider-unavailable" } }));
  await page.route("**/api/public/cause-campaign-v3/catalog*", route => route.fulfill({ json: {
    ok: true, role: "current", listed: true, page: { contractId, now: String(now), nextOffset: null, causes: causes ? causes(now) : [
      cause("14", "Solar lamps for a dark village lane in Central Lombok", now),
      cause("21", "Gloves, nets and a boat for our Saturday river clean-up", now, { recentDonorCount: 4 }),
    ] } } }));
  await page.route("**/api/public/cause-campaign-v3/recent-donations*", route => route.fulfill({ json: {
    ok: true, page: { now: String(now), causes: [
      { id: "14", recentDonors: [{ id: "1", amountStroops: "100000000", createdAt: String(now - 3000), display: { kind: "public_handle", handle: "reginadevitaarini" } }] },
    ] } } }));
  await page.route("**/api/public/disaster-vault", route => route.fulfill({ json: { ok: true, balance: "325200000", asset: "USDC" } }));
}

/** Nothing on the page scrolls, and the welcome's last line is on screen. */
async function fits(page: Page) {
  return page.evaluate(() => {
    const root = document.querySelector<HTMLElement>('[data-testid="welcome"]')!.getBoundingClientRect();
    const last = document.querySelector<HTMLElement>('[data-testid="welcome"] p:last-of-type')!.getBoundingClientRect();
    const scroller = document.scrollingElement!;
    return { page: scroller.scrollHeight - innerHeight, main: (() => { const m = document.querySelector<HTMLElement>("#app-content")!; return m.scrollHeight > m.clientHeight && getComputedStyle(m).overflowY !== "hidden"; })(),
      root: [Math.round(root.width), Math.round(root.height)], lastBottom: Math.round(last.bottom), height: innerHeight };
  });
}

test.describe("phone", () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test("a guest gets the welcome once at Home's door, and Continue as guest opens Home", async ({ page, baseURL }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await welcomeHome(page, baseURL!);
    await page.goto("/");
    const welcome = page.getByTestId("welcome");
    await expect(welcome).toBeVisible();
    await expect(page.getByRole("heading", { name: "Community giving, traced on-chain." })).toBeVisible();
    await expect(page.getByTestId("welcome-cause")).toContainText("Solar lamps for a dark village lane in Central Lombok", { timeout: 15_000 });
    await expect(page.getByTestId("welcome-cause")).toContainText("@adityapratama");
    // Figures roll (MoneyFlow): each reads out whole as its label.
    await expect(page.getByTestId("welcome-cause").getByRole("img", { name: "$702.66" })).toBeVisible();
    await expect(page.getByTestId("welcome-cause")).toContainText("raised of $1,450");
    await expect(page.getByTestId("welcome-cause").getByRole("img", { name: "44", exact: true })).toBeVisible();
    await expect(page.getByTestId("welcome-cause")).toContainText("donors");
    // The app hides the eyebrow pill (the mockup's phone), and nothing says QA.
    await expect(welcome.getByText("Live on Stellar Testnet")).toBeHidden();
    await expect(welcome).not.toContainText(/\bQA\b/);
    const size = await fits(page);
    expect(size.page).toBe(0);
    expect(size.root).toEqual([390, 844]);
    expect(size.lastBottom).toBeLessThanOrEqual(size.height);
    // Home's tab bar is out of sight under it.
    await expect(page.getByRole("navigation").first()).toBeHidden();

    await page.getByTestId("welcome-guest").click();
    await expect(welcome).toBeHidden();
    await expect(page.getByTestId("home-dashboard")).toBeVisible();
    const cookies = await page.context().cookies();
    expect(cookies.find(item => item.name === "salapi_welcome")?.value).toBe("1");
    await page.reload();
    await expect(page.getByTestId("home-dashboard")).toBeVisible();
    await expect(page.getByTestId("welcome")).toHaveCount(0);
  });

  test("Continue with Google opens Sign in with Home as where to come back to", async ({ page, baseURL }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await welcomeHome(page, baseURL!);
    await page.goto("/app");
    // Home must never show between the welcome and Sign in (Farrel, 18 Dec 2026).
    await page.evaluate(() => {
      const flags = window as unknown as { homeShown?: boolean };
      flags.homeShown = false;
      const check = () => { if (location.pathname === "/app" && !document.querySelector('[data-testid="welcome"]')) flags.homeShown = true; };
      new MutationObserver(check).observe(document.body, { childList: true, subtree: true });
    });
    await page.getByTestId("welcome-google").click();
    await expect(page).toHaveURL(/\/signin\?next=%2Fapp$/);
    expect(await page.evaluate(() => (window as unknown as { homeShown?: boolean }).homeShown)).toBe(false);
    // Nothing is marked seen: a guest who leaves Sign in without signing in gets the welcome again, not Home (Farrel,
    // 18 Dec 2026: "kalo di web version belom login, kadang bisa kebuka halaman /app nya").
    expect((await page.context().cookies()).find(item => item.name === "salapi_welcome")).toBeUndefined();
    await page.goto("/app");
    await expect(page.getByTestId("welcome")).toBeVisible();
    await expect(page.getByTestId("home-dashboard")).toBeHidden();
  });

  test("a direct link never shows it, Home's tab does, and a guest who chose Continue as guest goes straight to Home", async ({ page, baseURL }) => {
    await welcomeHome(page, baseURL!);
    await page.goto("/causes");
    await expect(page.getByTestId("welcome")).toHaveCount(0);
    // A guest who came in by a link and taps Home is at Home's door too (Farrel, 18 Dec 2026).
    await page.getByRole("navigation", { name: "Main navigation", exact: true }).getByRole("button", { name: "Home", exact: true }).click();
    await expect(page).toHaveURL(/\/app$/);
    await expect(page.getByTestId("welcome")).toBeVisible();
    await page.context().addCookies([{ name: "salapi_welcome", value: "1", url: baseURL! }]);
    await page.goto("/app");
    await expect(page.getByTestId("home-dashboard")).toBeVisible();
    await expect(page.getByTestId("welcome")).toHaveCount(0);
  });

  test("UP NEXT on a cause's last photo moves the story to the next cause", async ({ page, baseURL }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await welcomeHome(page, baseURL!);
    await page.goto("/app");
    const upNext = page.getByTestId("welcome-up-next");
    await expect(upNext).toBeVisible({ timeout: 15_000 });
    await expect(upNext).toHaveAccessibleName("Next campaign: Gloves, nets and a boat for our Saturday river clean-up");
    await upNext.click();
    await expect(page.getByTestId("welcome-cause")).toContainText("Gloves, nets and a boat for our Saturday river clean-up");
  });

  test("a cause's title opens Quick donate on its photos; the amount leads to the sign-in gate, and nothing is sent", async ({ page, baseURL }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await welcomeHome(page, baseURL!);
    await page.goto("/app");
    await page.waitForLoadState("networkidle");
    // From here on nothing is posted: no Server Action, so no prepared or sent donation.
    const posts: string[] = [];
    page.on("request", request => { if (request.method() === "POST") posts.push(request.url()); });
    await page.getByTestId("welcome-cause-title").click();
    const sheet = page.getByTestId("welcome-sheet");
    await expect(sheet).toBeVisible();
    await expect(sheet.getByTestId("web-quick-recent")).toContainText("@reginadevitaarini");
    await expect(sheet.getByTestId("guest-donate")).toContainText("Salapi balance · after sign-in");
    const review = sheet.getByRole("button", { name: "Review donation" });
    await expect(review).toHaveAttribute("aria-disabled", "true");
    await sheet.getByRole("button", { name: "$5", exact: true }).click();
    await expect(review).toHaveAttribute("aria-disabled", "false");
    await review.click();
    const gate = sheet.getByTestId("guest-donate-gate");
    await expect(gate.getByRole("heading", { name: "Sign in to donate $5" })).toBeVisible();
    await gate.getByRole("button", { name: "Back" }).click();
    await expect(sheet.getByTestId("guest-donate")).toBeVisible();
    await sheet.getByRole("button", { name: "Review donation" }).click();
    await gate.getByRole("button", { name: "Continue with Google" }).click();
    await expect(page).toHaveURL(/\/signin\?next=%2Fdonate%2F[^&]*14%3Famount%3D5$/);
    expect(posts, "no Server Action, no money write").toEqual([]);
  });

  test("Read full story opens the story with Recent donations under its figures", async ({ page, baseURL }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await welcomeHome(page, baseURL!);
    await page.goto("/app");
    await page.getByTestId("welcome-read-story").click();
    const story = page.getByTestId("welcome-sheet-story");
    await expect(story).toBeVisible();
    await expect(story.getByTestId("web-quick-recent")).toContainText("@reginadevitaarini");
    await page.keyboard.press("Escape");
    await expect(page.getByTestId("welcome-sheet")).toHaveCount(0);
    await expect(page.getByTestId("welcome")).toBeVisible();
  });
});

test.describe("small phone", () => {
  test.use({ viewport: { width: 360, height: 740 } });
  test("fits 360 x 740 without scrolling", async ({ page, baseURL }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await welcomeHome(page, baseURL!);
    await page.goto("/app");
    await expect(page.getByTestId("welcome-cause")).toBeVisible({ timeout: 15_000 });
    const size = await fits(page);
    expect(size.page).toBe(0);
    expect(size.root).toEqual([360, 740]);
    expect(size.lastBottom).toBeLessThanOrEqual(size.height);
  });
});

test.describe("computer", () => {
  test.use({ viewport: { width: 1536, height: 709 }, isMobile: false, hasTouch: false });
  test("the web version draws the welcome across the window and opens Quick donate in its popup", async ({ page, baseURL }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await welcomeHome(page, baseURL!, { web: true });
    await page.goto("/app");
    const welcome = page.getByTestId("welcome");
    await expect(welcome.getByText("Live on Stellar Testnet")).toBeVisible();
    const size = await fits(page);
    expect(size.page).toBe(0);
    expect(size.root).toEqual([1536, 709]);
    await page.getByTestId("welcome-read-story").click();
    const quick = page.getByTestId("web-quick-donate");
    await expect(quick).toBeVisible();
    await expect(quick.getByTestId("web-quick-story")).toContainText("Solar lamps for a dark village lane in Central Lombok");
    await expect(quick.getByTestId("guest-donate")).toBeVisible();
    await quick.getByRole("button", { name: "$10", exact: true }).click();
    await quick.getByRole("button", { name: "Review donation" }).click();
    await expect(quick.getByRole("heading", { name: "Sign in to donate $10" })).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(quick).toBeHidden();
    await expect(welcome).toBeVisible();
  });
});
