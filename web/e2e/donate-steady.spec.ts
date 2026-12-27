import { existsSync, readFileSync } from "node:fs";
import { expect, test, type Frame, type Page, type Route } from "@playwright/test";

// Ariq, 22 Dec 2026 (Loom): in the web Donate popup the rows moved by themselves after it opened. The organizer row grew
// when "Add an extra tip" arrived and pushed every row under it, and the rating went from "No ratings yet" to "4.7 (3)".
// Each answer is held here until the rows have been measured, then let go: no row may move, and the browser may not
// report a single layout shift from the moment the form shows.

const POPUP = { width: 520, height: 640 };
const RATING = { figure: "4.7", count: 3 };

test.beforeEach(({ baseURL }) => {
  test.skip(!["localhost", "127.0.0.1", "[::1]"].includes(new URL(baseURL!).hostname), "The donate harness runs only on development and CI servers");
});

function actionNames() {
  const path = process.env.E2E_SERVER_ACTION_MANIFEST
    ?? [".next/server/server-reference-manifest.json", ".next/dev/server/server-reference-manifest.json"].find(file => existsSync(file))!;
  const manifest = JSON.parse(readFileSync(path, "utf8"));
  return new Map(Object.entries(manifest.node as Record<string, { exportedName: string }>).map(([id, value]) => [id, value.exportedName]));
}

/** A signed-in donor in the harness. The Server Actions named in `held`, and every rating read, wait for `release`. */
async function harness(page: Page, baseURL: string, { answers = {}, held = [], locale = "en", web = true, known }: {
  answers?: Record<string, unknown>; held?: string[]; locale?: string; web?: boolean; /** The username the route knows before the first paint ("none": the donor has none). */ known?: string } = {}) {
  let release = () => {};
  const gate = new Promise<void>(resolve => { release = resolve; });
  const waiting = new Set<string>();
  await page.context().addCookies([["salapi_view", web ? "web" : "app"], ["salapi_welcome", "1"], ["salapi_e2e_phase", "default"], ["salapi_e2e_balance", "1000000000"],
    ["salapi_e2e_usdc", "700000000"], ["salapi_locale", locale],
    ...known ? [["salapi_e2e_username", known]] : []].map(([name, value]) => ({ name, value, url: baseURL })));
  // Every frame counts its own layout shifts; a shift right after an input is the person's own and is not counted.
  await page.addInitScript(() => {
    const seen = window as unknown as { shifts: number };
    seen.shifts = 0;
    new PerformanceObserver(list => { for (const entry of list.getEntries() as unknown as { value: number; hadRecentInput: boolean }[]) if (!entry.hadRecentInput) seen.shifts += entry.value; })
      .observe({ type: "layout-shift", buffered: true });
  });
  const all: Record<string, unknown> = { causeV1SignedInState: { ok: true, available: true, signedIn: true },
    causeV2ReadPendingOperation: { ok: true, pending: null }, myHandle: "rina_p", organizerTipsAvailable: true, ...answers };
  const reply = async (route: Route, name: string, hold: boolean, send: () => Promise<void>) => { if (hold) { waiting.add(name); await gate; } await send().catch(() => {}); };
  await page.route("**/*", route => {
    const request = route.request(), url = new URL(request.url());
    if (/^\/api\/public\/cause-organizers\/G/.test(url.pathname) && url.searchParams.get("scope") === "peek")
      return reply(route, "rating", held.includes("rating"), () => route.fulfill({ json: { rating: RATING } }));
    if (url.pathname === "/api/public/cause-campaign-v3/90001") return reply(route, "story", held.includes("story"), () => route.fulfill({ json: { ok: true,
      campaign: { title: "Harness cause for flow navigation", metadataUri: "https://salapi.app/api/public/cause-campaign-v3/metadata/steady", config: { organizerFeeBps: 500 } } } }));
    if (url.pathname === "/api/public/cause-campaign-v3/metadata/steady") return route.fulfill({ json: { story: "Lamps for every home.\n\nTimeline: Done by June.",
      beneficiary: { kind: "Community", name: "Bantayan families", about: "120 homes without power." } } });
    if (url.pathname === "/api/public/cause-campaign-v3/recent-donations") return reply(route, "recent", held.includes("recent"), () => {
      const now = Math.floor(Date.now() / 1000);
      return route.fulfill({ json: { ok: true, page: { now: String(now), causes: [{ id: "90001", recentDonors: [
        { id: "1", amountStroops: "300000000", createdAt: String(now - 60), display: { kind: "anonymous" } }] }] } } });
    });
    if (request.method() !== "POST" || !request.headers()["next-action"]) return route.fallback();
    const name = actionNames().get(request.headers()["next-action"]) ?? "unknown";
    if (!Object.hasOwn(all, name)) return route.fallback();
    return reply(route, name, held.includes(name), () => route.fulfill({ contentType: "text/x-component", body: `0:{"a":"$@1","f":"","i":false}\n1:${JSON.stringify(all[name])}\n` }));
  });
  await page.route("**/api/market-prices*", route => route.fulfill({ json: { status: "unavailable", source: "CoinGecko", reason: "provider-unavailable" } }));
  return { release, waiting };
}

/** The top and height of every part of the form, its fee rows and its pay panel, to a tenth of a pixel. */
const parts = (frame: Frame) => frame.evaluate(() => {
  const at = (id: string) => document.querySelector(`[data-testid="${id}"]`);
  const pay = at("cause-v2-confirm-donation")?.parentElement;
  const found: Record<string, Element | null | undefined> = { amount: at("cause-v2-donation-amount"), balance: at("cause-v2-balance"), anonymous: at("cause-v2-show-username"), pay };
  [...at("cause-v2-donate-fees")!.children].forEach((row, index) => { found[`fee ${index + 1}`] = row; });
  found["cause receives"] = at("cause-v2-donate-fees")!.nextElementSibling;
  return Object.fromEntries(Object.entries(found).map(([name, node]) => {
    const box = node!.getBoundingClientRect();
    return [name, [box.top, name === "anonymous" ? 0 : box.height].map(value => Math.round(value * 10) / 10)];
  }));
});
const shifts = (frame: Frame) => frame.evaluate(() => (window as unknown as { shifts: number }).shifts);

async function donateIn(page: Page, view: "popup" | "sides" | "phone", path = "/donate/v3-90001?amount=5"): Promise<Frame> {
  if (view !== "popup") { await page.goto(path, { waitUntil: "domcontentloaded" }); return page.mainFrame(); }
  await page.goto("/learn", { waitUntil: "domcontentloaded" });
  await page.evaluate(({ width, height, src }) => {
    const element = document.createElement("iframe");
    // As WebQuickDonate names its frame: the Donate screen draws its popup layout.
    element.dataset.webPopup = "donate";
    element.name = "donate-steady";
    element.src = src;
    element.style.cssText = `position:fixed;z-index:2147483647;top:0;left:0;width:${width}px;height:${height}px;border:0`;
    document.body.append(element);
  }, { ...POPUP, src: path });
  await expect.poll(() => page.frame("donate-steady")?.url() ?? "").toContain("/donate/");
  return page.frame("donate-steady")!;
}

const ANSWERS: Array<{ label: string; answers: Record<string, unknown>; line: string; known?: string; locales?: string[] }> = [
  { label: "a tip can be offered", answers: {}, line: "Add an extra tip" },
  { label: "the name came with the page", answers: {}, line: "Add an extra tip", known: "rina_p" },
  { label: "tips are unavailable", answers: { organizerTipsAvailable: false }, line: "Tips unavailable right now" },
  { label: "the donor runs this cause", answers: { myHandle: "harness_org" }, line: "You run this cause" },
  // "You appear as Anonymous. Claim a username to show it." may take a second line in every language.
  { label: "the donor has no username, known with the page", answers: { myHandle: null }, line: "Add an extra tip", known: "none", locales: ["id"] },
  { label: "the donor has no username", answers: { myHandle: null }, line: "Add an extra tip", locales: ["en", "vi"] },
];

for (const [view, width, height] of [["popup", 1440, 900], ["sides", 1440, 900], ["sides", 1280, 600], ["phone", 390, 844]] as const) {
  test.describe(`Donate, ${view} at ${width}x${height}`, () => {
    test.use(view === "phone" ? { viewport: { width, height } } : { viewport: { width, height }, isMobile: false, hasTouch: false });
    for (const { label, answers, line, known, locales = ["en"] } of ANSWERS) for (const locale of locales) {
      test(`no row moves when the answers arrive: ${label} (${locale})`, async ({ page, baseURL }) => {
        const { release, waiting } = await harness(page, baseURL!, { answers, locale, known, web: view !== "phone", held: ["organizerTipsAvailable", "myHandle"] });
        const donate = await donateIn(page, view);
        await expect(donate.getByTestId("cause-v2-confirm-donation")).toBeVisible({ timeout: 45_000 });
        // The browser sends its Server Actions one after another: the first one held keeps the other waiting behind it.
        await expect.poll(() => waiting.size).toBeGreaterThan(0);
        await donate.evaluate(async () => { await document.fonts.ready; });
        // The streamed copy of the form stands hidden beside it for a moment, until React has taken it over.
        await expect(donate.getByTestId("cause-v2-tip-pill")).toHaveCount(1);
        await expect(donate.getByTestId("cause-v2-tip-pill"), "its place is there, off").toBeDisabled();
        await page.waitForTimeout(400);
        const before = await parts(donate), shifted = await shifts(donate);

        release();
        await expect(donate.getByTestId("cause-v2-donate-fees").getByText(locale === "en" ? line : /tip/i).first()).toBeVisible();
        if (line === "Add an extra tip") await expect(donate.getByTestId("cause-v2-tip-pill")).toBeEnabled();
        else await expect(donate.getByTestId("cause-v2-tip-pill")).toHaveCount(0);
        if (answers.myHandle === null) await expect(donate.getByTestId("cause-v2-claim-username")).toBeVisible();
        else await expect(donate.getByTestId("cause-v2-show-username").getByRole("checkbox")).toBeEnabled();
        await page.waitForTimeout(600);
        expect(await parts(donate)).toEqual(before);
        // A name that came late and is not there wraps its own line, the last one: nothing else has moved (above).
        if (!(answers.myHandle === null && !known)) expect(await shifts(donate) - shifted, "layout shift after the form shows").toBe(0);
      });
    }
  });
}

test.describe("figures", () => {
  test.use({ viewport: { width: 390, height: 844 } });
  test("a quick amount rolls the figures, typing answers at once, and neither moves a row", async ({ page, baseURL }) => {
    await harness(page, baseURL!, { web: false });
    const donate = await donateIn(page, "phone");
    const pay = donate.getByTestId("cause-v2-you-pay");
    const rolling = () => donate.evaluate(() => [...document.querySelectorAll<HTMLElement>("number-flow-react")]
      .filter(node => node.shadowRoot?.getAnimations().length).length);
    await expect(donate.getByTestId("cause-v2-confirm-donation")).toBeEnabled({ timeout: 45_000 });
    await expect(pay.getByRole("img", { name: "$5.00", exact: true })).toBeVisible();
    expect(await rolling(), "nothing rolls on first sight").toBe(0);
    const before = await parts(donate);
    await donate.getByRole("button", { name: "$20", exact: true }).click();
    await expect.poll(rolling).toBeGreaterThan(3);
    await expect(pay.getByRole("img", { name: "$20.00", exact: true })).toBeVisible();
    await expect.poll(rolling).toBe(0);
    expect(await parts(donate)).toEqual(before);
    const field = donate.getByTestId("cause-v2-donation-amount");
    await field.fill("7");
    await expect(pay.getByRole("img", { name: "$7.00", exact: true })).toBeVisible();
    expect(await rolling(), "typing answers at once").toBe(0);
    expect(await parts(donate)).toEqual(before);
  });
});

/** Quick donate over /causes; its click handler loads after the page, so an early click opens the cause page instead. */
async function openPopup(page: Page) {
  const link = page.locator('a[href="/cause/v3-90001"]:not([data-full-story])').filter({ hasText: "Harness cause" }).first();
  await expect(async () => {
    if (new URL(page.url()).pathname !== "/causes") await page.goto("/causes");
    await page.waitForLoadState("load");
    await page.waitForTimeout(1_500);
    await link.evaluate(anchor => (anchor as HTMLAnchorElement).click());
    await expect(page.getByTestId("web-quick-donate")).toBeVisible({ timeout: 3_000 });
  }).toPass({ timeout: 60_000 });
}

// The popup itself, over /causes: the organizer's rating is read after it opens.
test.describe("the popup's organizer", () => {
  test.use({ viewport: { width: 1440, height: 900 }, isMobile: false, hasTouch: false });
  test("never reads No ratings yet before the rating is here, and takes its place without moving", async ({ page, baseURL }) => {
    test.setTimeout(90_000);
    const { release, waiting } = await harness(page, baseURL!, { held: ["rating"] });
    await openPopup(page);
    const popup = page.getByTestId("web-quick-donate");
    const organizer = popup.getByTestId("web-quick-organizer");
    await expect.poll(() => waiting.has("rating")).toBe(true);
    await expect(organizer.getByText("No ratings yet")).toBeHidden();
    const box = () => organizer.evaluate(node => [...node.querySelectorAll("*"), node.nextElementSibling!].filter(part => part.matches("strong, small, b, [data-testid]"))
      .map(part => { const at = (part as HTMLElement); return [at.offsetTop, at.offsetHeight]; }));
    const before = await box();
    release();
    await expect(organizer.getByText("4.7", { exact: true })).toBeVisible();
    expect(await box()).toEqual(before);
  });

  test("Read full story keeps its photo, title and place while the rest is read, and then shows it all at once", async ({ page, baseURL }) => {
    test.setTimeout(90_000);
    const { release, waiting } = await harness(page, baseURL!, { held: ["story", "recent"] });
    await openPopup(page);
    const popup = page.getByTestId("web-quick-donate"), story = popup.locator("article, div").filter({ has: page.locator("h2") }).last();
    await popup.getByRole("button", { name: "Read full story" }).click();
    await expect.poll(() => [...waiting].sort()).toEqual(["recent", "story"]);
    await expect(popup.locator('[aria-busy="true"]').first()).toBeVisible();
    await expect(popup.getByText("Goes to", { exact: true })).toHaveCount(0);
    const title = () => story.locator("h2").evaluate(node => { const at = (node.parentElement as HTMLElement); return [at.offsetTop, at.offsetHeight]; });
    const before = await title();
    release();
    // The recipient, the figures, Recent donations and the story come in one step: none is there without the others.
    await expect(popup.getByText("Goes to", { exact: true })).toBeVisible();
    await expect(popup.getByRole("heading", { name: "Story", exact: true })).toBeAttached();
    await expect(popup.getByTestId("web-quick-recent").last()).toBeAttached();
    expect(await title()).toEqual(before);
  });
});

const hash = "a".repeat(64);
test.describe("Thank you", () => {
  test.use({ viewport: { width: 390, height: 844 } });
  const receipt = { campaignId: "90001", action: "donate", amountUsd: "20.00", grossStroops: "200000000", vaultFeeStroops: "2000000", salapiFeeStroops: "2000000",
    organizerFeeStroops: "10000000", netStroops: "186000000", transactionHash: hash };
  for (const status of ["open", "used"]) test(`the transaction link holds still while the comment card is read (${status}) and after a comment is posted`, async ({ page, baseURL }) => {
    const { release, waiting } = await harness(page, baseURL!, { web: false, held: ["causeDonorCommentState"], answers: {
      causeV2CheckOperation: { ok: true, routeId: "v3-90001", hash, link: "", receipt }, causeDonorCommentState: { ok: true, status, own: [] },
      causeDonorCommentSave: { ok: true, id: "3f0d3c3e-0000-4000-8000-000000000001" } } });
    await page.goto(`/donate/v3-90001/success?tx=${hash}`);
    const link = page.getByRole("link", { name: "View transaction on Stellar" });
    await expect(link).toBeVisible({ timeout: 45_000 });
    await expect.poll(() => waiting.has("causeDonorCommentState")).toBe(true);
    // Its place in the layout: the page itself rises in with a transform, which moves no row.
    const at = () => link.evaluate(node => { let top = 0; for (let part = node as HTMLElement | null; part; part = part.offsetParent as HTMLElement | null) top += part.offsetTop; return top; });
    const before = await at(), shifted = await shifts(page.mainFrame());
    release();
    if (status === "used") await expect(page.getByTestId("cause-donor-comment-used")).toBeVisible();
    else {
      await page.getByTestId("cause-donor-comment-add").click();
      expect(await at()).toBe(before);
      await page.getByTestId("cause-donor-comment-input").fill("Good luck with the lamps, from all of us in Cebu. We hope every home has light by June.");
      await page.getByTestId("cause-donor-comment-post").click();
      await expect(page.getByTestId("cause-donor-comment-posted")).toBeVisible();
      await expect(page.getByTestId("cause-donor-comment-form")).toHaveCount(0);
    }
    await page.waitForTimeout(400);
    expect(await at()).toBe(before);
    expect(await shifts(page.mainFrame()) - shifted).toBe(0);
  });
});
