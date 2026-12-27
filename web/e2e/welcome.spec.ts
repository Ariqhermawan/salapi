import { expect, test, type Page } from "@playwright/test";
import { awake, sheetBack, untilSettled } from "./helpers";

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

const PHOTOS = [PHOTO, "/circles/generated/barangay-library.png", "/circles/generated/bohol-clinic-day.png"];
const twoCausesOfThreePhotos = (now: number) => [
  cause("14", "Solar lamps for a dark village lane in Central Lombok", now, { photos: PHOTOS }),
  cause("21", "Gloves, nets and a boat for our Saturday river clean-up", now, { photos: [...PHOTOS].reverse() }),
];

/** Welcome B (Ariq, 20 Dec 2026): one Trending cause no longer loops on itself; the open cause that is not Trending
 *  follows it, so UP NEXT shows on its last photo. */
async function upNextAfterOneTrending(page: Page, base: string, web: boolean) {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await welcomeHome(page, base, { web, causes: now => [
    cause("14", "Solar lamps for a dark village lane in Central Lombok", now, { photos: PHOTOS }),
    cause("21", "Gloves, nets and a boat for our Saturday river clean-up", now, { recentDonorCount: 0 }),
  ] });
  await page.goto("/app");
  await expect(page.getByTestId("welcome-cause")).toContainText("Solar lamps", { timeout: 15_000 });
  await expect(page.getByTestId("welcome-up-next")).toHaveCount(0);
  for (let photo = 1; photo < PHOTOS.length; photo += 1) await page.getByRole("button", { name: "Next photo", exact: true }).click();
  const upNext = page.getByTestId("welcome-up-next");
  await expect(upNext).toBeVisible();
  await expect(upNext).toHaveAccessibleName("Next campaign: Gloves, nets and a boat for our Saturday river clean-up");
  await upNext.click();
  await expect(page.getByTestId("welcome-cause")).toContainText("Gloves, nets and a boat");
}

/** Over `ms`, how long the cause card showed its title with its other lines unseen, and showed no line at all (19 Dec
 *  2026: the card held its title alone for seconds, its title being out of the blur-in). */
async function cardEntrance(page: Page, ms = 1500) {
  return page.evaluate(span => new Promise<{ titleAlone: number; empty: number; frames: number }>(done => {
    const shown = (node: Element | null) => Boolean(node) && Number(getComputedStyle(node!).opacity) > 0.5;
    let titleAlone = 0, empty = 0, frames = 0, last = performance.now();
    const end = last + span;
    const tick = (now: number) => {
      const card = document.querySelector('[data-testid="welcome-cause"]');
      const gap = now - last;
      last = now;
      if (card) {
        frames += 1;
        const title = card.querySelector('[data-testid="welcome-cause-title"]');
        const seen = [...card.children].filter(row => row !== title && shown(row)).length;
        if (!seen) { if (shown(title)) titleAlone += gap; else empty += gap; }
      }
      if (now < end) requestAnimationFrame(tick); else done({ titleAlone, empty, frames });
    };
    requestAnimationFrame(tick);
  }), ms);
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

// Ariq, 25 Dec 2026: Try the App on the landing opened Home without Sign in. Its frame starts at the welcome like the app
// itself, and only Continue as guest opens Home there. A popup of the web version (data-web-popup) never shows it.
test.describe("the landing's Try the App", () => {
  test.use({ isMobile: false, hasTouch: false });

  for (const [name, viewport] of [["a computer's drawn phone", { width: 1440, height: 950 }], ["a narrow window", { width: 684, height: 1000 }]] as const) {
    test(`${name}: a guest meets the welcome, and Home only after Continue as guest`, async ({ page, baseURL }) => {
      await page.setViewportSize(viewport);
      await page.emulateMedia({ reducedMotion: "reduce" });
      await welcomeHome(page, baseURL!);
      await page.goto("/landing?view=app", { waitUntil: "domcontentloaded" });
      const app = page.frameLocator("iframe.live-app");
      await expect(app.getByTestId("welcome")).toBeVisible({ timeout: 20_000 });
      await expect(app.getByTestId("home-dashboard")).toBeHidden();
      // Both buttons are on screen, whole, in the frame (0.99: the drawn phone is scaled).
      for (const button of ["welcome-google", "welcome-guest"]) await expect(app.getByTestId(button)).toBeInViewport({ ratio: 0.99 });
      // The causes come from the browser's own read, so the app is awake before the tap.
      await expect(app.getByTestId("welcome-cause")).toContainText("Solar lamps", { timeout: 20_000 });
      await app.getByTestId("welcome-guest").click();
      await expect(app.getByTestId("home-dashboard")).toBeVisible();
      await expect(app.getByTestId("welcome")).toHaveCount(0);
    });
  }

  test("a money popup of the web version never shows it", async ({ page, baseURL }) => {
    await welcomeHome(page, baseURL!, { web: true });
    await page.goto("/causes");
    await page.evaluate(() => {
      const frame = document.createElement("iframe");
      frame.dataset.webPopup = "money";
      frame.src = "/app";
      document.body.append(frame);
    });
    const popup = page.frameLocator("iframe[data-web-popup=money]");
    await expect(popup.getByTestId("home-dashboard")).toBeAttached({ timeout: 20_000 });
    await expect(popup.getByTestId("welcome")).toHaveCount(0);
  });
});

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
    await page.getByRole("navigation", { name: "Main navigation", exact: true }).getByRole("link", { name: "Home", exact: true }).click();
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

  test("with one Trending cause, UP NEXT on its last photo names the next open cause", async ({ page, baseURL }) => {
    await upNextAfterOneTrending(page, baseURL!, false);
  });

  // An iPhone, whose Back is a step in the history (lib/ui/useBackCloses.ts; e2e/back-closes-sheet.spec.ts has both phones).
  test("Back closes the amount first, then the cause, and only then leaves the welcome", async ({ page, baseURL }) => {
    await page.addInitScript(() => { delete (window as { CloseWatcher?: unknown }).CloseWatcher; });
    await welcomeHome(page, baseURL!);
    await page.goto("/learn");
    await page.goto("/app");
    await awake(page.getByTestId("welcome-cause-title"));
    await page.getByTestId("welcome-cause-title").click();
    const sheet = page.getByTestId("welcome-sheet"), amount = page.getByTestId("welcome-sheet-amount");
    await sheet.getByTestId("welcome-sheet-donate").click();
    await amount.getByTestId("guest-donate-amount").fill("25");
    await sheetBack(page);
    await expect(amount).toHaveCount(0);
    await expect(sheet).toBeVisible();
    await sheetBack(page);
    await expect(sheet).toHaveCount(0);
    await expect(page).toHaveURL(/\/app$/);
    await expect(page.getByTestId("welcome-cause-title")).toBeVisible();
    await page.evaluate(() => history.back());
    await expect(page).toHaveURL(/\/learn$/);
  });

  // Usulan C, Opsi 2 (Ariq, 20 Dec 2026): Share and Donate float at the popup's foot; Donate raises the amount as its own sheet.
  test("a cause's title opens Quick donate on its photos; Donate raises the amount, which leads to the sign-in gate, and nothing is sent", async ({ page, baseURL }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await welcomeHome(page, baseURL!);
    const settled = untilSettled(page);
    await page.goto("/app");
    await settled();
    // From here on nothing is posted: no Server Action, so no prepared or sent donation.
    const posts: string[] = [];
    page.on("request", request => { if (request.method() === "POST") posts.push(request.url()); });
    await page.getByTestId("welcome-cause-title").click();
    const sheet = page.getByTestId("welcome-sheet");
    await expect(sheet).toBeVisible();
    await expect(sheet.getByTestId("web-quick-recent")).toContainText("@reginadevitaarini");
    await expect(page.getByTestId("guest-donate")).toHaveCount(0);
    await expect(sheet.getByRole("button", { name: "Share" })).toBeVisible();
    const donate = sheet.getByTestId("welcome-sheet-donate");
    // Escape closes the amount's sheet and hands focus back to Donate.
    await donate.click();
    await expect(page.getByTestId("welcome-sheet-amount")).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.getByTestId("welcome-sheet-amount")).toHaveCount(0);
    await expect(donate).toBeFocused();
    await donate.click();
    const amount = page.getByTestId("welcome-sheet-amount");
    // One Donate screen takes the amount and sends it (K2), so two steps, as in the web popup.
    await expect(amount.getByRole("list", { name: "Steps" }).getByRole("listitem")).toHaveText(["1Donate", "2Done"]);
    await expect(amount.getByTestId("guest-donate")).toContainText("Salapi balance · after sign-in");
    // C09 (19 Dec 2026): the button reads Donate, as the signed-in Donate's since K2, and any amount can be typed.
    const go = amount.getByTestId("guest-donate").getByRole("button", { name: "Donate", exact: true });
    await expect(go).toHaveAttribute("aria-disabled", "true");
    await amount.getByRole("button", { name: "$5", exact: true }).click();
    await expect(go).toHaveAttribute("aria-disabled", "false");
    await go.click();
    const gate = amount.getByTestId("guest-donate-gate");
    await expect(gate.getByRole("heading", { name: "Sign in to donate $5" })).toBeVisible();
    await gate.getByRole("button", { name: "Back" }).click();
    await expect(amount.getByTestId("guest-donate")).toBeVisible();
    // Under $1 is held, as on the signed-in Donate; a typed amount goes through to the gate and the sign-in link.
    const field = amount.getByTestId("guest-donate-amount");
    await field.fill("0.5");
    await expect(amount.getByText("Enter $1 or more.")).toBeVisible();
    await expect(go).toHaveAttribute("aria-disabled", "true");
    await expect(amount.getByRole("button", { name: "$5", exact: true })).toHaveAttribute("aria-pressed", "false");
    await field.fill("7.5");
    await expect(amount.getByText("Enter $1 or more.")).toHaveCount(0);
    await go.click();
    await expect(gate.getByRole("heading", { name: "Sign in to donate $7.50" })).toBeVisible();
    await gate.getByRole("button", { name: "Continue with Google" }).click();
    await expect(page).toHaveURL(/\/signin\?next=%2Fdonate%2F[^&]*14%3Famount%3D7\.5$/);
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

test.describe("phone, in motion", () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test("a cause's card comes in whole, its title with its lines, and is as tall as they are", async ({ page, baseURL }) => {
    await welcomeHome(page, baseURL!);
    await page.goto("/app");
    await expect(page.getByTestId("welcome-cause")).toBeVisible({ timeout: 15_000 });
    // The title comes in with its lines: one blur-in for every row (19 Dec 2026: .ctb's all:unset took it out).
    const entrances = await page.getByTestId("welcome-cause").evaluate(card => [...card.children].map(row => getComputedStyle(row).animationName));
    expect(new Set(entrances).size).toBe(1);
    expect(entrances[0]).not.toBe("none");
    const arrival = await cardEntrance(page);
    expect(arrival.frames).toBeGreaterThan(10);
    expect(arrival.titleAlone, "the title never shows alone").toBe(0);
    expect(arrival.empty, "the card is never empty for long").toBeLessThan(700);
    // Another cause: a new card, coming in the same way.
    await page.getByTestId("welcome-up-next").click();
    const next = await cardEntrance(page);
    expect(next.titleAlone).toBe(0);
    expect(next.empty).toBeLessThan(700);
    await expect(page.getByTestId("welcome-cause")).toContainText("Gloves, nets and a boat");
    // The glass card is as tall as its lines (mockup: padding 12px 14px), and the organizer's ring is a 36 px circle.
    await expect.poll(() => page.getByTestId("welcome-cause").evaluate(card => {
      const style = getComputedStyle(card);
      const rows = [...card.children].map(row => row.getBoundingClientRect());
      const inner = Math.max(...rows.map(row => row.bottom)) - Math.min(...rows.map(row => row.top)) + parseFloat(style.paddingTop)
        + parseFloat(style.paddingBottom) + parseFloat(style.borderTopWidth) + parseFloat(style.borderBottomWidth);
      return Math.abs(card.getBoundingClientRect().height - inner);
    })).toBeLessThanOrEqual(2);
    const face = await page.getByTestId("welcome-cause").locator('[class*="_face"]').boundingBox();
    expect([Math.round(face!.width), Math.round(face!.height)]).toEqual([36, 36]);
  });

  test("a card put on screen while the page is hidden shows its lines at once, and the story holds", async ({ page, baseURL }) => {
    // The desktop app's browser pane, hidden: the page draws no frame, so nothing animates (19 Dec 2026).
    await page.addInitScript(() => {
      Object.defineProperty(Document.prototype, "hidden", { configurable: true, get: () => true });
      Object.defineProperty(Document.prototype, "visibilityState", { configurable: true, get: () => "hidden" });
    });
    const cdp = await page.context().newCDPSession(page);
    await cdp.send("Animation.enable");
    await cdp.send("Animation.setPlaybackRate", { playbackRate: 0 });
    await welcomeHome(page, baseURL!, { causes: twoCausesOfThreePhotos });
    await page.goto("/app");
    const card = page.getByTestId("welcome-cause");
    await expect(card).toBeVisible({ timeout: 15_000 });
    expect(await card.evaluate(node => [...node.children].map(row => getComputedStyle(row).opacity))).toEqual(["1", "1", "1", "1", "1"]);
    await expect(page.locator('[data-testid="welcome"] [class*="_bars"] i[class*="_now"]')).toHaveCount(0);
  });
});

test.describe("phone, Quick donate", () => {
  test.use({ viewport: { width: 390, height: 844 } });
  test("opens on the photo the story shows", async ({ page, baseURL }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await welcomeHome(page, baseURL!, { causes: twoCausesOfThreePhotos });
    await page.goto("/app");
    await expect(page.getByTestId("welcome-cause")).toBeVisible({ timeout: 15_000 });
    await page.getByRole("button", { name: "Next photo" }).click();
    await page.getByRole("button", { name: "Next photo" }).click();
    await page.getByTestId("welcome-cause-title").click();
    await expect(page.getByTestId("welcome-sheet").getByRole("region", { name: "Photo 3 of 3" })).toBeVisible();
  });

  // 25 Dec 2026: only the name gives way in a gift's row, and Tagalog's long dates left it 0 px at 360 with the amount
  // printed over the date. A date with no room beside the sentence goes under it, over the photos and in the story.
  for (const width of [360, 390]) test(`a gift's name, amount and date are readable in every language at ${width} px`, async ({ page, baseURL }) => {
    test.setTimeout(90_000);
    await page.setViewportSize({ width, height: 844 });
    await page.emulateMedia({ reducedMotion: "reduce" });
    await welcomeHome(page, baseURL!);
    await page.route("**/api/public/cause-campaign-v3/recent-donations*", route => {
      const now = Math.floor(Date.now() / 1000);
      const row = (id: string, amountStroops: string, ago: number, handle?: string) => ({ id, amountStroops, createdAt: String(now - ago),
        display: handle ? { kind: "public_handle", handle } : { kind: "anonymous" } });
      // The strip's two rows of one cause: the short name first in one, the longest a username can be in the other.
      return route.fulfill({ json: { ok: true, page: { now: String(now), causes: [
        { id: "14", recentDonors: [row("1", "250000000", 50 * 60, "jimmyansyah"), row("2", "1250000000", 9 * 3600)] },
        { id: "21", recentDonors: [row("1", "12345600000", 50 * 60, "a_very_long_username_for_a_donor"), row("2", "250000000", 26 * 3600, "rina")] }] } } });
    });
    for (const locale of ["en", "id", "tl", "vi"]) for (const id of ["14", "21"]) {
      await page.context().addCookies([{ name: "salapi_locale", value: locale, url: baseURL! }]);
      await page.goto("/app");
      const title = page.getByTestId("welcome-cause-title");
      await expect(title).toBeVisible({ timeout: 15_000 });
      if (id === "21") await expect(async () => {
        if (!/Gloves/.test(await title.innerText())) await page.getByTestId("welcome-up-next").click({ timeout: 2_000 });
        await expect(title).toContainText("Gloves", { timeout: 2_000 });
      }).toPass({ timeout: 15_000 });
      await title.click();
      for (const where of ["photos", "story"]) {
        if (where === "story") await page.getByTestId("welcome-sheet-read-story").click();
        const box = page.getByTestId("welcome-sheet").getByTestId("web-quick-recent");
        await expect(box.locator("li")).toHaveCount(2);
        const rows = await box.evaluate(node => [...node.querySelectorAll("li")].map(li => {
          const rect = (element: Element) => element.getBoundingClientRect();
          const [name, sum, time] = ["b", "em", "time"].map(tag => rect(li.querySelector(tag)!));
          return { text: li.innerText, name: name.width, face: rect(li.children[0]).right, line: rect(li.children[1]).left, sum: sum.right, sumFoot: sum.bottom,
            time: time.left, timeTop: time.top, timeRight: time.right, timeFoot: time.bottom, foot: rect(li).bottom, edge: rect(node).right };
        }));
        for (const row of rows) {
          const at = `${locale}, ${where}: ${row.text}`;
          expect(row.name, `${at}: the name is gone`).toBeGreaterThan(24);
          expect(row.line, `${at}: the face covers the name`).toBeGreaterThanOrEqual(row.face);
          expect(row.sum, `${at}: the amount is cut`).toBeLessThanOrEqual(row.edge);
          expect(row.sum <= row.time || row.sumFoot <= row.timeTop + 1, `${at}: the date covers the amount`).toBe(true);
          expect(row.timeRight, `${at}: the date is cut`).toBeLessThanOrEqual(row.edge);
          expect(row.timeFoot, `${at}: the date runs into the next row`).toBeLessThanOrEqual(row.foot);
        }
      }
    }
  });
});

// Welcome A v2 mockup (Ariq, 19 Dec 2026): under reduced motion the story stands still with its pill reading Play, and a
// tap on Play steps it on, its photos changing without a slide.
test.describe("phone, reduced motion", () => {
  test.use({ viewport: { width: 390, height: 844 } });
  test("the story holds with a Play pill, and Play steps it on", async ({ page, baseURL }) => {
    test.setTimeout(60_000);
    await page.emulateMedia({ reducedMotion: "reduce" });
    await welcomeHome(page, baseURL!, { causes: twoCausesOfThreePhotos });
    await page.goto("/app");
    await expect(page.getByTestId("welcome-cause")).toBeVisible({ timeout: 15_000 });
    const welcome = page.getByTestId("welcome");
    const photo = () => welcome.evaluate(root => [...root.querySelectorAll('[class*="_track"] img')].findIndex(img => img.hasAttribute("data-on")));
    const play = welcome.getByRole("button", { name: "Play", exact: true });
    const filling = welcome.locator('[class*="_bars"] i[class*="_now"]');
    await expect(play).toHaveAttribute("aria-pressed", "false");
    await expect(filling).toHaveCount(0);
    await page.waitForTimeout(6_000);
    expect(await photo()).toBe(0);
    await play.click();
    await expect(welcome.getByRole("button", { name: "Pause", exact: true })).toHaveAttribute("aria-pressed", "true");
    await expect(filling).toHaveCount(1);
    await expect.poll(photo, { timeout: 8_000 }).toBe(1);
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
    // Continue as guest takes a finger, and never one meant for Google above it.
    const targets = await page.getByTestId("welcome-guest").evaluate(guest => {
      const hit = (name: string) => { let height = 0; for (let y = 0; y < innerHeight; y += 1) if (document.elementFromPoint(innerWidth / 2, y)?.closest("button")?.dataset.testid === name) height += 1; return height; };
      return { guest: hit("welcome-guest"), google: hit("welcome-google"), drawn: guest.getBoundingClientRect().height, googleDrawn: document.querySelector('[data-testid="welcome-google"]')!.getBoundingClientRect().height };
    });
    expect(targets.guest).toBeGreaterThanOrEqual(47);
    expect(targets.google, "all of Google's button is still its own").toBeGreaterThanOrEqual(42);
    expect(targets, "nothing drawn grew").toMatchObject({ drawn: 34, googleDrawn: 42 });
  });
});

test.describe("computer", () => {
  test.use({ viewport: { width: 1536, height: 709 }, isMobile: false, hasTouch: false });
  test("with one Trending cause, UP NEXT on its last photo names the next open cause", async ({ page, baseURL }) => {
    await page.setViewportSize({ width: 1600, height: 1000 });
    await upNextAfterOneTrending(page, baseURL!, true);
  });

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
    // The guest column fills its box: Donate at the foot, the gate in the middle, as the mockup (19 Dec 2026: both hung
    // under the organizer).
    const fills = (testId: string) => quick.getByTestId("web-quick-guest").evaluate((box, id) =>
      box.querySelector<HTMLElement>(`[data-testid="${id}"]`)!.offsetHeight - box.clientHeight, testId);
    expect(await fills("guest-donate")).toBe(0);
    await quick.getByRole("button", { name: "$10", exact: true }).click();
    await quick.getByTestId("guest-donate").getByRole("button", { name: "Donate", exact: true }).click();
    await expect(quick.getByRole("heading", { name: "Sign in to donate $10" })).toBeVisible();
    expect(await fills("guest-donate-gate")).toBe(0);
    await page.keyboard.press("Escape");
    await expect(quick).toBeHidden();
    await expect(welcome).toBeVisible();
    // The cause's title is its page's link there too: the popup and the welcome give way to it (Ariq, 25 Dec 2026).
    await page.getByTestId("welcome-cause-title").click();
    await quick.getByTestId("web-quick-title").click();
    await expect(page).toHaveURL(/\/cause\/v3-14$/);
    await expect(quick).toHaveCount(0);
    await expect(welcome).toHaveCount(0);
  });

  test("the next photos peek from behind the story, never inside it, and Quick donate opens on the photo shown", async ({ page, baseURL }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await welcomeHome(page, baseURL!, { web: true, causes: twoCausesOfThreePhotos });
    await page.goto("/app");
    await expect(page.getByTestId("welcome-cause")).toBeVisible({ timeout: 15_000 });
    await page.getByRole("button", { name: "Next photo" }).click();
    const layout = await page.getByTestId("welcome").evaluate(root => {
      const stage = root.querySelector<HTMLElement>('section[aria-label]')!;
      const box = stage.getBoundingClientRect();
      const inside = [...stage.querySelectorAll('[class*="_track"] img')].filter(img => {
        const photo = img.getBoundingClientRect();
        return Math.min(photo.right, box.right) - Math.max(photo.left, box.left) > 1;
      }).length;
      const ghosts = [...root.querySelectorAll<HTMLElement>('[class*="_ghosts"] img')].slice(1).map(img => img.getBoundingClientRect());
      const top = document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2);
      return { left: Math.round(box.left), clip: getComputedStyle(stage).overflow, inside, ghosts: ghosts.length,
        peekRight: ghosts.every(ghost => ghost.right > box.right), peekLeft: ghosts.some(ghost => ghost.left < box.left - 1),
        storyOnTop: stage.contains(top) };
    });
    expect(layout).toEqual({ left: 80, clip: "hidden", inside: 1, ghosts: 2, peekRight: true, peekLeft: false, storyOnTop: true });
    await page.getByTestId("welcome-cause-title").click();
    await expect(page.getByTestId("web-quick-donate").getByRole("region", { name: "Photo 2 of 3" })).toBeVisible();
    // The Donate column's small card shows that photo too, and a whole goal without its cents, as the mockup.
    const mini = page.getByTestId("guest-donate");
    await expect(mini.locator("img").first()).toHaveAttribute("src", /barangay-library/);
    await expect(mini).toContainText("raised of $1,450");
    await expect(mini).not.toContainText("$1,450.00");
  });

  // No open cause to tell (Ariq, 19 Dec 2026): no empty dark story box, the words and buttons in the middle.
  test("with no open cause the story box is gone and the words stand in the middle", async ({ page, baseURL }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await welcomeHome(page, baseURL!, { web: true, causes: () => [] });
    await page.goto("/app");
    const welcome = page.getByTestId("welcome");
    await expect(welcome).toHaveAttribute("data-empty", "");
    await expect(welcome.getByRole("region", { name: "Trending causes" })).toBeHidden();
    await expect(welcome.getByTestId("welcome-google")).toBeVisible();
    const offCentre = await welcome.evaluate(root => {
      const panel = root.querySelector("h1")!.closest('[class*="_panel"]')!.getBoundingClientRect();
      return Math.round(panel.left + panel.width / 2 - root.getBoundingClientRect().width / 2);
    });
    expect(Math.abs(offCentre)).toBeLessThanOrEqual(2);
  });

  test("Light and Dark both show the blue Silk with white words, as Sign in does; Dark has the lighter Google button", async ({ page, baseURL }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await welcomeHome(page, baseURL!, { web: true });
    const colours = () => page.getByTestId("welcome").evaluate(root => ({
      title: getComputedStyle(root.querySelector("h1")!).color,
      google: getComputedStyle(root.querySelector('[data-testid="welcome-google"]')!).backgroundColor,
      guest: getComputedStyle(root.querySelector('[data-testid="welcome-guest"]')!).color,
    }));
    await page.goto("/app");
    await expect(page.getByTestId("welcome")).toBeVisible();
    expect(await colours()).toEqual({ title: "rgb(255, 255, 255)", google: "rgb(51, 92, 255)", guest: "rgb(255, 255, 255)" });
    await page.context().addCookies([{ name: "salapi-theme", value: "dark", url: baseURL! }]);
    await page.goto("/app");
    await expect(page.getByTestId("welcome")).toBeVisible();
    expect(await colours()).toEqual({ title: "rgb(255, 255, 255)", google: "rgb(77, 130, 255)", guest: "rgb(255, 255, 255)" });
  });

  test("a guest's Sign in on the profile opens the welcome again over Home, not the Sign in page", async ({ page, baseURL }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await welcomeHome(page, baseURL!, { web: true });
    await page.goto("/app");
    const welcome = page.getByTestId("welcome");
    await welcome.getByTestId("welcome-guest").click();
    await expect(welcome).toBeHidden();
    await page.getByRole("button", { name: "Profile and settings" }).click();
    const panel = page.getByTestId("settings-panel");
    await panel.getByRole("button", { name: "Sign in", exact: true }).click();
    await expect(page).toHaveURL(/\/app$/);
    await expect(page.getByTestId("welcome")).toBeVisible();
    await expect(panel).toHaveCount(0);
    // From the profile page it goes to Home's door first.
    await page.getByTestId("welcome-guest").click();
    await page.goto("/you");
    await page.getByRole("button", { name: "Sign in", exact: true }).click();
    await expect(page).toHaveURL(/\/app$/);
    await expect(page.getByTestId("welcome")).toBeVisible();
  });

  test("when the welcome's own file cannot be fetched, Home loads again and Sign in works, never the error page", async ({ page, baseURL }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await welcomeHome(page, baseURL!, { web: true });
    const scripts = async () => {
      const html = await (await page.context().request.get("/app", { headers: { accept: "text/html" } })).text();
      return [...html.matchAll(/\/_next\/static\/[^"?\\]+\.js/g)].map(match => match[0]);
    };
    const withWelcome = await scripts();
    // A guest who chose Continue as guest: Home without the welcome's file, which a newer version has since replaced.
    await page.context().clearCookies({ name: "salapi_e2e_welcome" });
    const home = new Set(await scripts());
    const welcomeOnly = new Set(withWelcome.filter(path => !home.has(path)));
    expect(welcomeOnly.size, "the welcome comes in its own file").toBeGreaterThan(0);
    let gone = true;
    await page.route("**/_next/static/**/*.js*", route => gone && welcomeOnly.has(new URL(route.request().url()).pathname) ? route.abort() : route.continue());
    await page.goto("/app");
    const signIn = async () => {
      await page.getByRole("button", { name: "Profile and settings" }).click();
      await page.getByTestId("settings-panel").getByRole("button", { name: "Sign in", exact: true }).click();
    };
    const again = page.waitForEvent("load");
    await signIn();
    await again;
    gone = false;
    await signIn();
    await expect(page.getByTestId("welcome")).toBeVisible();
  });
});
