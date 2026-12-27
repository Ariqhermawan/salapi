import { expect, test, type Page } from "@playwright/test";

const creator = "GACDLQK73IU467WJDG62L56OPU7G7MW5O6YFJDMKOX44GTSVEKI5BMCY";
const now = "1800000000";
const cover = "/cause-v1-qa-assets/cover.jpg";

test.beforeEach(async ({ page, baseURL }) => {
  test.skip(!["localhost", "127.0.0.1", "[::1]"].includes(new URL(baseURL!).hostname), "Fixture pages run locally.");
  await page.setViewportSize({ width: 320, height: 568 });
  await page.emulateMedia({ reducedMotion: "reduce" });
});

async function harness(page: Page, query = "") {
  const response = await page.goto(`/qa-cause-v1-detail${query}`);
  test.skip(response?.status() === 404, "The Cause fixture is disabled outside development or the CI harness.");
  await page.waitForFunction(() => Boolean(window.history.state?.__salapiNavigation));
  await page.evaluate(() => document.fonts.ready.then(() => undefined));
}

for (const version of ["v1", "v2"]) {
  test(`the ${version} cause hands the page title to the floating bar without moving the page`, async ({ page }) => {
    await harness(page, version === "v2" ? "?version=v2" : "");
    const title = page.locator("[data-page-title]");
    const bar = page.locator("[data-cause-floating-header]");
    const echo = bar.locator("[data-cause-bar-title]");
    const scroller = page.locator("#app-content");
    await expect(title).toBeInViewport();
    await expect(echo).toHaveCSS("opacity", "0");
    await expect(page.getByRole("button", { name: "Back", exact: true })).toBeInViewport();
    const height = await title.evaluate(node => node.offsetHeight);
    await scroller.evaluate(node => node.scrollTo({ top: 10, behavior: "instant" }));
    await expect(bar).toHaveAttribute("data-scrolled", "");
    await expect(echo).toHaveCSS("opacity", "0");
    await scroller.evaluate(node => node.scrollTo({ top: 800, behavior: "instant" }));
    await expect(bar).toHaveAttribute("data-title-in-bar", "");
    await expect(echo).toHaveText((await title.textContent())!);
    await expect(echo).toHaveCSS("font-size", "20px");
    await expect(echo).toHaveCSS("line-height", "28px");
    await expect(echo).toHaveCSS("white-space", "nowrap");
    await expect(title).toHaveCSS("opacity", "0");
    expect(await title.evaluate(node => node.offsetHeight)).toBe(height);
    await scroller.evaluate(node => node.scrollTo({ top: 0, behavior: "instant" }));
    await expect(title).toHaveCSS("opacity", "1");
    await expect(echo).toHaveCSS("opacity", "0");
  });
}

test("a Cause v2 Donate opens the donate flow, whose amount field fits the viewport", async ({ page }) => {
  await harness(page, "?version=v2&donate=1");
  await expect(page.getByTestId("cause-v2-donate")).toHaveAttribute("href", "/donate/v2-90001");
  await harness(page, "?surface=donate&amount=5");
  const amount = page.getByLabel("Amount · USD");
  await expect(amount).toHaveValue("5");
  await expect(amount).toBeInViewport();
  await expect(page.getByTestId("cause-v2-confirm-donation")).toBeVisible();
});

test("Organizer shows verified public history in the prototype layout", async ({ page }) => {
  const base = { category: "Education", location: "Jakarta, ID", coverSrc: cover, createdAt: "1799991000",
    paused: false, goal: "100000000", goalUsdCents: 2_500, fundingDeadline: "1800086400", donorCount: 5,
    proofDocumented: false, ratings: { count: 0, sum: 0 }, state: "Funding", total: "30000000", netTotal: "30000000" };
  // A cause reads in USDC on this profile exactly as it does in the catalog, so
  // the profile needs the same market quote the catalog uses. 1 XLM = $0.25 here.
  await page.route("**/api/market-prices", route => route.fulfill({ json: {
    status: "fresh", source: "CoinGecko", fetchedAt: Math.floor(Date.now() / 1000), assets: {
      xlm: { prices: { usd: .25, php: 14.5, idr: 4000, vnd: 6250 }, updatedAt: Math.floor(Date.now() / 1000) },
      usdc: { prices: { usd: 1, php: 58, idr: 16000, vnd: 25000 }, updatedAt: Math.floor(Date.now() / 1000) },
    },
  } }));
  await page.route("**/api/public/cause-organizers/*?scope=profile", route => route.fulfill({ json: {
    handle: "readers_club", rating: { count: 5, figure: "4.6" },
    // Social links (14 Dec 2026): a malformed served value is dropped, never linked.
    socials: { instagram: "readers.club", x: "readers_club", facebook: "javascript:alert(1)" },
    profile: { partial: false, now, causes: [
      { ...base, id: "9", version: "v2", title: "A library for new readers" },
      { ...base, id: "4", version: "v1", title: "A neighborhood learning center" },
      { ...base, id: "8", version: "v2", title: "School books delivered", state: "Released", total: "50000000", netTotal: "50000000",
        proofDocumented: true, ratings: { count: 3, sum: 14 } },
      { ...base, id: "5", version: "v1", title: "Earlier books donated", state: "Released", total: "70000000", netTotal: "70000000",
        proofDocumented: true, ratings: { count: 2, sum: 9 } },
    ], reviews: [
      { id: "001", causeId: "5", by: "Anonymous", stars: 5, text: "Clear receipts", stage: 1, createdAt: "2026-11-28T00:00:00Z" },
    ],
    // Activity · Organizer (lib/organizer-activity.ts): an update, then a payout confirmed on Stellar.
    activity: [
      { id: "update:u1", kind: "update", at: "2026-12-12T09:00:00.000Z", cause: { version: "v2", id: "9", title: "A library for new readers", asset: "XLM" },
        title: "Shelves are up", body: "Forty new readers signed up this week.", media: [] },
      { id: "release:bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb", kind: "release", at: "2026-12-10T09:00:00.000Z", cause: { version: "v2", id: "8", title: "School books delivered", asset: "XLM" },
        stage: 1, amountUnits: "40000000", transactionHash: "bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb" },
    ] },
  } }));
  await page.route(/\/api\/public\/campaigns\?creator=G[A-Z2-7]{55}$/, route => route.fulfill({ json: { ok: true, now,
    campaigns: [{ id: "12", title: "Older Testnet cause", state: "Closed", total: "20000000", approvals: [], proofHash: null,
      config: { creator, funding_deadline: "0", review_deadline: "0" } }],
  } }));
  // The public tip history: one named tip, one Anonymous tip, which carries no wallet or hash, and one given with a donation.
  await page.route(`**/api/public/organizer-tips/${creator}`, route => route.fulfill({ json: { ok: true, nextCursor: null,
    totals: { count: 3, xlmStroops: "200000000", usdcUnits: "75000000", partial: false },
    tips: [
      { id: "44444444-4444-4444-8444-444444444441", tipper: { username: "reader", wallet: "GBTIPPERTIPPERTIPPERTIPPERTIPPERTIPPERTIPPERTIPPERTIPPER" },
        asset: "USDC", amountUnits: "50000000", confirmedAt: new Date(Date.now() - 5 * 60_000).toISOString(), transactionHash: "a".repeat(64) },
      { id: "44444444-4444-4444-8444-444444444442", tipper: null, asset: "XLM", amountUnits: "200000000",
        confirmedAt: new Date(Date.now() - 2 * 86_400_000).toISOString(), transactionHash: null },
      { id: "44444444-4444-4444-8444-444444444443", tipper: null, asset: "USDC", amountUnits: "25000000", organizerUnits: null,
        confirmedAt: new Date(Date.now() - 3 * 86_400_000).toISOString(), transactionHash: null, cause: { routeId: "v5-7", title: "Books for Barangay Malaya" } },
    ],
  } }));
  await harness(page, "?surface=organizer");

  const panels = page.getByRole("tabpanel");
  const identity = page.getByRole("region", { name: "Organizer profile" });
  // 18 XLM across the four published causes plus 2 XLM of legacy D4 history, converted once from the summed
  // stroops and written as the prototype writes it ("$5.00"); the estimate is said to assistive technology.
  // Total raised rolls to a new sum (MoneyFlow, owner 13 Dec 2026): its shadow DOM holds 0-9 per digit, so it is read by its name.
  await expect(identity.getByTestId("organizer-figures").locator("dd").first().getByRole("img", { name: "$5.00", exact: true })).toBeVisible();
  await expect(identity.getByTestId("organizer-figures").locator("dd").first()).toContainText(", market estimate");
  // A featured card's raised figure rolls (MoneyFlow): its shadow DOM holds 0-9 for each digit, so it is read by its name.
  await expect(panels.getByRole("img", { name: "$0.75", exact: true }).first()).toBeVisible();
  await expect(panels.getByText(/raised of \$25\.00/).first()).toBeVisible();
  await expect(identity.getByText("Rated 4.6 by 5 donors", { exact: true })).toBeVisible();
  // The organizer's social links open the profile on that site in a new tab, on the blue card's own 28 px line (You's line).
  const socials = identity.getByRole("list", { name: "Social links" });
  await expect(socials.getByRole("link")).toHaveCount(2);
  const instagram = socials.getByRole("link", { name: "Instagram @readers.club", exact: true });
  await expect(instagram).toHaveAttribute("href", "https://www.instagram.com/readers.club/");
  await expect(instagram).toHaveAttribute("target", "_blank");
  await expect(instagram).toHaveAttribute("rel", "noopener noreferrer");
  await expect(socials.getByRole("link", { name: "X @readers_club", exact: true })).toHaveAttribute("href", "https://x.com/readers_club");
  const socialLine = socials.locator("..");
  expect(await socialLine.evaluate(node => node.getBoundingClientRect().height)).toBe(28);
  // Tip (owner request, 5 Dec 2026) sends to the organizer's own wallet: the tip flow, or sign-in first for a guest (back to the tip page),
  // never a cause's donate screen, whichever cause is in view.
  const tipLink = /^\/organizer\/readers_club\/tip$|^\/signin\?next=%2Forganizer%2Freaders_club%2Ftip$/;
  await expect(identity.getByRole("link", { name: "Tip", exact: true })).toHaveAttribute("href", tipLink);
  await expect(identity.getByRole("link", { name: "Donate" })).toHaveCount(0);
  await expect(panels.getByRole("link", { name: /A library for new readers/ })).toHaveAttribute("href", "/cause/v2-9");
  await panels.getByRole("button", { name: "Cause 2 of 2" }).click();
  await expect(identity.getByRole("link", { name: "Tip", exact: true })).toHaveAttribute("href", tipLink);

  // Tab bar B (owner pick, POV 7, 13 Dec 2026): Running, Activity, Trust, Completed.
  await expect(page.getByRole("tab")).toHaveText(["2Running", "Activity", "Trust", "3Completed"]);
  await expect(page.getByRole("region", { name: "Tips" })).toHaveCount(0);
  await page.getByRole("tab", { name: "Activity", exact: true }).click();
  await expect(page).toHaveURL(url => url.searchParams.get("tab") === "activity");

  // The transparent tip history, in the cause page's Activity template: totals per asset, newest first, @username or Anonymous.
  const tips = page.getByRole("region", { name: "Tips" });
  await expect(panels.getByRole("button", { name: "Tips", exact: true })).toHaveAttribute("aria-pressed", "true");
  await expect(tips.getByRole("heading", { name: "Tips · 3" })).toBeVisible();
  await expect(tips.getByTestId("organizer-tips-total")).toHaveText("3 records shown · Total $7.50 + 20 XLM");
  const rows = tips.getByRole("article");
  await expect(rows).toHaveCount(3);
  await expect(rows.nth(0)).toContainText("@reader");
  await expect(rows.nth(0)).toContainText("$5.00");
  await expect(rows.nth(1)).toContainText("Anonymous");
  await expect(rows.nth(1)).toContainText("20 XLM");
  await expect(rows.nth(1).locator("img")).toHaveCount(0);
  await rows.nth(0).getByRole("button", { name: "Details" }).click();
  const tipSheet = page.getByRole("dialog", { name: "Tip" });
  await expect(tipSheet).toContainText("From@reader");
  await expect(tipSheet.getByRole("link", { name: "aaaaaa…aaaa" })).toHaveAttribute("href", `https://stellar.expert/explorer/testnet/tx/${"a".repeat(64)}`);
  await page.keyboard.press("Escape");
  await expect(tipSheet).toHaveCount(0);
  // One given with a donation names its cause and says when the organizer gets it: the contract still holds it.
  const given = "gets 98% once photos of what the money bought are posted, and 2% goes to Salapi.";
  await expect(rows.nth(1)).not.toContainText("Books for Barangay Malaya");
  await expect(rows.nth(2)).toContainText("Books for Barangay Malaya");
  await expect(tips).toContainText(given);
  await expect(tips).toContainText("98% to them and 2% to Salapi.");
  await rows.nth(2).getByRole("button", { name: "Details" }).click();
  await expect(tipSheet).toContainText(given);
  await expect(tipSheet).not.toContainText("Organizer received");
  await expect(tipSheet.getByRole("link", { name: "Books for Barangay Malaya" })).toHaveAttribute("href", "/cause/v5-7");
  await page.keyboard.press("Escape");
  await expect(tipSheet).toHaveCount(0);
  // With no tip sent straight to the organizer, nothing is said about one.
  await page.route(`**/api/public/organizer-tips/${creator}`, route => route.fulfill({ json: { ok: true, nextCursor: null, totals: { count: 1, xlmStroops: "0", usdcUnits: "25000000", partial: false },
    tips: [{ id: "44444444-4444-4444-8444-444444444443", tipper: null, asset: "USDC", amountUnits: "25000000", organizerUnits: null, confirmedAt: new Date().toISOString(), transactionHash: null,
      cause: { routeId: "v5-7", title: "Books for Barangay Malaya" } }] } }));
  await tips.getByRole("button", { name: "Refresh activity" }).click();
  await expect(rows).toHaveCount(1);
  await expect(tips).toContainText(given);
  await expect(tips).not.toContainText("98% to them");

  // Activity · Organizer: what the organizer did, a green check only where Stellar confirms it.
  await panels.getByRole("button", { name: "Organizer", exact: true }).click();
  await expect(tips).toHaveCount(0);
  const feed = page.getByTestId("organizer-activity-feed");
  const done = feed.getByRole("article");
  await expect(done).toHaveCount(2);
  await expect(done.nth(0)).toContainText("Shelves are up");
  await expect(done.nth(0)).toContainText("Update · A library for new readers");
  await expect(done.nth(0).getByRole("link", { name: "Open cause" })).toHaveAttribute("href", "/cause/v2-9?tab=proof");
  // The payout reads the stage's on-chain funded amount, in this viewer's XLM.
  await expect(done.nth(1)).toContainText("Withdrew 4.00 XLM");
  await expect(done.nth(1)).toContainText("Confirmed Testnet");
  await expect(done.nth(1).getByRole("link", { name: "View transaction" })).toHaveAttribute("href", `https://stellar.expert/explorer/testnet/tx/${"b".repeat(64)}`);

  // Rating opens the written reviews.
  await identity.getByRole("button", { name: "Rating · Read reviews" }).click();
  await expect(page.getByRole("region", { name: "Reviews" }).getByRole("heading", { level: 2 })).toBeFocused();

  await identity.getByRole("button", { name: "How Total raised adds up" }).click();
  const sheet = page.getByRole("dialog", { name: "Total raised" });
  await expect(sheet.getByText("Total · 5 causes")).toBeVisible();
  await expect(sheet.getByText(/^\$5\.00/).first()).toBeVisible();
  await expect(sheet).not.toContainText("≈");
  await expect(sheet.locator("img")).toHaveCount(4);
  await sheet.getByRole("button", { name: "Got it" }).click();

  await page.getByRole("tab", { name: "Completed · 3" }).click();
  await expect(panels.getByRole("link", { name: /Older Testnet cause/ })).toHaveAttribute("href", "/campaigns?id=12");
  await panels.getByRole("button", { name: "List view" }).click();
  await expect(page).toHaveURL(url => url.searchParams.get("tab") === "completed" && url.searchParams.get("view") === "list");
  await expect(panels.locator("a[data-list]")).toHaveCount(3);

  await page.getByRole("tab", { name: "Trust", exact: true }).click();
  await expect(panels.getByRole("heading", { name: "Why this profile can be trusted" })).toBeVisible();
  await expect(panels.getByText("Rated 4.6 · 5 donor ratings")).toBeVisible();
  const reviews = page.getByRole("region", { name: "Reviews" });
  await expect(reviews.getByText("Clear receipts")).toBeVisible();
  await expect(reviews.getByRole("link", { name: "School books delivered" })).toHaveAttribute("href", "/cause/v2-8?tab=reviews");
});

// The computer version's check, 25 Dec 2026: a mouse has no swipe, so the second card was cut and the dots were the only way to it.
test.describe("on a computer", () => {
  test.use({ isMobile: false, hasTouch: false });
  const base = { category: "Education", location: "Jakarta, ID", coverSrc: cover, createdAt: "1799991000", paused: false, goal: "100000000", goalUsdCents: 2_500,
    fundingDeadline: "1800086400", donorCount: 5, proofDocumented: false, ratings: { count: 0, sum: 0 }, state: "Funding", total: "30000000", netTotal: "30000000", asset: "USDC", version: "v3" };
  const titles = ["A library for new readers", "School books for Garut", "A reading corner by the market"];
  async function open(page: Page, baseURL: string, count: number, size: { width: number; height: number }) {
    await page.unrouteAll();
    await page.route("**/api/public/cause-organizers/*?scope=profile", route => route.fulfill({ json: { handle: "readers_club", rating: null,
      profile: { partial: false, now, reviews: [], activity: [], causes: titles.slice(0, count).map((title, index) => ({ ...base, id: String(index + 1), title })) } } }));
    await page.route(/\/api\/public\/campaigns\?creator=/, route => route.fulfill({ json: { ok: true, now, campaigns: [] } }));
    await page.context().addCookies([{ name: "salapi_view", value: "web", url: baseURL }]);
    await page.setViewportSize(size);
    await harness(page, "?surface=organizer");
    await expect(page.getByRole("tabpanel").getByRole("link", { name: titles[0] })).toBeVisible();
  }

  test("running causes stand two across, whole and without dots, and one alone is a card, not a strip", async ({ page, baseURL }) => {
    for (const size of [{ width: 1280, height: 720 }, { width: 1920, height: 1080 }]) {
      await open(page, baseURL!, 3, size);
      const rail = page.getByRole("group", { name: "Running causes" });
      const [a, b, c] = await rail.locator(":scope > *").evaluateAll(slides => slides.map(node => node.getBoundingClientRect().toJSON() as DOMRect));
      expect(Math.abs(a.width - b.width)).toBeLessThan(1);
      expect([b.y, c.x]).toEqual([a.y, a.x]);
      expect(c.y).toBeGreaterThan(a.bottom);
      const box = (await page.getByRole("tabpanel").boundingBox())!;
      expect(b.right).toBeLessThanOrEqual(box.x + box.width + 1);
      expect(await rail.evaluate(node => node.scrollWidth - node.clientWidth)).toBe(0);
      await expect(page.getByRole("button", { name: "Cause 2 of 3" })).toBeHidden();

      await open(page, baseURL!, 1, size);
      const one = (await rail.locator(":scope > *").boundingBox())!;
      expect(one.width / one.height).toBeLessThan(2);
    }
  });

  test("a short tab leaves no hole above Reviews, and once scrolled the page still stays where it was", async ({ page, baseURL }) => {
    await open(page, baseURL!, 3, { width: 1280, height: 720 });
    const hole = () => page.getByRole("tabpanel").evaluate(panel => panel.getBoundingClientRect().bottom - Math.max(...[...panel.children].map(node => node.getBoundingClientRect().bottom)));
    const before = await hole();
    await page.getByRole("tab", { name: "Updates" }).click();
    await expect(page.getByRole("tab", { name: "Updates" })).toHaveAttribute("aria-selected", "true");
    await expect.poll(hole).toBeLessThanOrEqual(Math.max(before, 24));

    await page.getByRole("tab", { name: "Running" }).click();
    await expect(page.getByRole("tabpanel").getByRole("link", { name: titles[2] })).toBeVisible();
    const main = page.locator("#app-content"), top = () => main.evaluate(node => Math.round(node.scrollTop));
    await main.evaluate(node => node.scrollTo({ top: 60, behavior: "instant" }));
    await page.getByRole("tab", { name: "Updates" }).click();
    await expect(page.getByRole("tab", { name: "Updates" })).toHaveAttribute("aria-selected", "true");
    expect(await top()).toBe(60);
  });
});

test("Trust lists the money of each cause: withdrawals with their receipt, photos, and a failed read that can be tried again", async ({ page }) => {
  const cause = { category: "Community", location: "Garut", coverSrc: cover, createdAt: "1799991000", paused: false, goal: "2000000000", goalUsdCents: null, fundingDeadline: "1800086400",
    donorCount: 3, proofDocumented: true, ratings: { count: 0, sum: 0 }, state: "Funding", total: "467000000", netTotal: "467000000", asset: "USDC" };
  // The app gives no ratings on Cause v5: an organizer with only such causes is promised none.
  const profile = (causes: unknown[], rating: unknown = null) => ({ json: { handle: "readers_club", rating, profile: { partial: false, now, reviews: [], activity: [], causes } } });
  const seeds = { ...cause, id: "7", version: "v5", title: "Seed packets for a school garden" };
  for (const [causes, words] of [[[seeds], "These causes aren’t rated. Look for photos"], [[seeds, { ...cause, id: "2", version: "v4", title: "A roof for the reading room" }], "Donors can rate a cause once it is finished."]] as const) {
    await page.route("**/api/public/cause-organizers/*?scope=profile", route => route.fulfill(profile([...causes], { count: 0, figure: null })));
    await page.route(/\/api\/public\/campaigns\?creator=/, route => route.fulfill({ json: { ok: true, now, campaigns: [] } }));
    await harness(page, "?surface=organizer&tab=trust");
    await expect(page.getByRole("region", { name: "Reviews" })).toContainText(words);
    await expect(page.getByText("Eligible donors rate the proof")).toHaveCount(causes.length - 1);
    await page.unrouteAll();
  }
  await page.route("**/api/public/cause-organizers/*?scope=profile", route => route.fulfill({ json: { handle: "readers_club", rating: null, profile: { partial: false, now, reviews: [], activity: [], causes: [
    { ...cause, id: "7", version: "v5", title: "Seed packets for a school garden" }, { ...cause, id: "2", version: "v4", title: "A roof for the reading room", total: "0", netTotal: "0" },
    { ...cause, id: "4", version: "v1", title: "An earlier cause", asset: "XLM" }] } } }));
  await page.route(/\/api\/public\/campaigns\?creator=/, route => route.fulfill({ json: { ok: true, now, campaigns: [] } }));
  let down = true, answer = () => {};
  const asked = new Promise<void>(resolve => { answer = resolve; });
  await page.route("**/api/public/cause-history/*", async route => route.request().url().endsWith("/v4-2") ? route.fulfill({ json: { ok: true, history: [] } })
    : (await asked, down) ? route.fulfill({ status: 503, json: { ok: false, error: "down" } }) : route.fulfill({ json: { ok: true, history: [
      { id: "proof:0", kind: "proof", at: Date.UTC(2026, 11, 20, 9, 45), photos: [cover, `${cover}?2`] },
      { id: "out:1", kind: "out", at: Date.UTC(2026, 11, 18, 2, 12), units: "317000000", fees: { salapi: "6817204", organizer: "17043010" }, note: "Seeds and trays", hash: "c".repeat(64) },
      { id: "out:0", kind: "out", at: Date.UTC(2026, 11, 16, 2, 12), units: "150000000", fees: { salapi: "3225806", organizer: "8064516" }, note: "First small withdrawal to check the address", hash: "d".repeat(64) }] } }));
  await harness(page, "?surface=organizer&tab=trust");
  const money = page.getByTestId("organizer-money"), sheet = page.getByRole("dialog", { name: "Money and history" });
  await expect(money.getByRole("listitem")).toHaveCount(3);
  // An earlier cause shows its one payout on its own page.
  await expect(money.getByRole("link", { name: /An earlier cause/ })).toHaveAttribute("href", "/cause/v1-4?tab=proof");

  await money.getByRole("button", { name: /Seed packets/ }).click();
  // The buttons stand where they stay: not under a finger when the history fails or arrives.
  const done = sheet.getByRole("button", { name: "Got it" }), top = async () => (await done.boundingBox())!.y;
  await expect(sheet.getByRole("status", { name: "Loading…" })).toBeVisible();
  let before = NaN;
  await expect.poll(async () => { const last = before; before = await top(); return before === last; }).toBe(true);
  answer();
  await expect(sheet).toContainText("The history couldn't be loaded right now.");
  expect(await top()).toBe(before);
  await expect(sheet).not.toContainText("No money has reached the organizer yet.");
  down = false;
  await sheet.getByRole("button", { name: "Try again" }).click();
  const rows = sheet.getByTestId("cause-history").getByRole("listitem");
  await expect(rows).toHaveCount(3);
  expect(await top()).toBe(before);
  await expect(rows.nth(1)).toContainText("$31.70 withdrawn");
  await expect(rows.nth(1)).toContainText("Seeds and trays");
  await expect(rows.nth(1).getByTestId("withdrawal-fees")).toHaveText("Fees: Salapi 2% $0.68 · organizer $1.70");
  await expect(rows.nth(1).getByRole("link", { name: "Receipt: $31.70 withdrawn" })).toHaveAttribute("href", `https://stellar.expert/explorer/testnet/tx/${"c".repeat(64)}`);
  await expect(sheet.getByRole("link", { name: "Open cause" })).toHaveAttribute("href", "/cause/v5-7?tab=proof");
  // The photo opens over the sheet, and Escape closes one of them at a time.
  const thumb = rows.first().getByRole("button", { name: "Open photo 1 of 2" });
  await thumb.click();
  const gallery = page.getByRole("dialog", { name: "Photos added" }), shut = gallery.getByRole("button", { name: "Close photos" });
  // The keyboard goes with it, stays in it, and comes back to the photo that opened it.
  await expect(shut).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(gallery.getByRole("button", { name: "Next photo" })).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(shut).toBeFocused();
  await page.keyboard.press("Shift+Tab");
  await expect(gallery.getByRole("button", { name: "Next photo" })).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(gallery.getByText("2 of 2", { exact: true })).toBeVisible();
  await page.keyboard.press("Tab");
  await expect(shut).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(gallery).toHaveCount(0);
  await expect(thumb).toBeFocused();
  await expect(sheet).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(sheet).toHaveCount(0);

  await money.getByRole("button", { name: /reading room/ }).click();
  await expect(sheet).toContainText("No money has reached the organizer yet.");
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBe(0);
});

// The Giving card came with the profile's read, about two seconds in, above the tabs: they left the first screen, and a tap meant
// for one landed on the card. It stands under the tab's content on a phone.
test("the Giving card never moves an organizer's tabs, and stands under what they show", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.addInitScript(() => {
    const seen = { shift: 0 }; (window as unknown as { seen: typeof seen }).seen = seen;
    new PerformanceObserver(list => { for (const entry of list.getEntries() as (PerformanceEntry & { value: number })[]) seen.shift += entry.value; }).observe({ type: "layout-shift", buffered: true });
  });
  let answer = () => {};
  const asked = new Promise<void>(resolve => { answer = resolve; });
  await page.route(/\/api\/public\/campaigns\?creator=G[A-Z2-7]{55}$/, route => route.fulfill({ json: { ok: true, now, campaigns: [] } }));
  await page.route("**/api/public/cause-organizers/*?scope=profile", async route => { await asked; await route.fulfill({ json: {
    handle: "readers_club", rating: { count: 0, figure: null }, socials: { instagram: "readers.club" },
    profile: { partial: false, now, reviews: [], v2Reviews: [], activity: [], causes: [{ category: "Education", location: "Jakarta, ID", coverSrc: cover, createdAt: "1799991000",
      paused: false, goal: "250000000", goalUsdCents: 2_500, fundingDeadline: "1800086400", donorCount: 5, proofDocumented: false, ratings: { count: 0, sum: 0 },
      state: "Funding", total: "50000000", netTotal: "50000000", id: "9", version: "v3", asset: "USDC", title: "A library for new readers" }] },
    giving: { usdcUnits: "865000000", xlmStroops: "0", causes: 2, since: "2026-11-02T00:00:00.000Z", monthUsdcUnits: "120000000", tipsUsdcUnits: "30000000" },
  } }); });
  await harness(page, "?surface=organizer");
  const tabs = page.getByRole("tablist"), giving = page.getByTestId("public-giving");
  await expect(tabs).toBeVisible();
  const before = (await tabs.boundingBox())!.y;
  await page.evaluate(() => { (window as unknown as { seen: { shift: number } }).seen.shift = 0; });
  answer();
  await expect(giving).toBeVisible();
  await expect(page.getByRole("link", { name: /A library for new readers/ })).toBeVisible();
  const after = (await tabs.boundingBox())!.y, shift = await page.evaluate(() => new Promise<number>(resolve => requestAnimationFrame(() => requestAnimationFrame(() =>
    resolve((window as unknown as { seen: { shift: number } }).seen.shift)))));
  // The line of social links, which few organizers have, is all that may still arrive above them.
  expect(after - before).toBeLessThanOrEqual(36);
  expect(shift).toBeLessThan(0.1);
  expect((await giving.boundingBox())!.y).toBeGreaterThan((await page.getByRole("tabpanel").boundingBox())!.y);
});

// The blue card is the largest thing on the first screen, and only its stylesheet names its picture: on slow 4G it was asked for
// after every script, and the card was whole 1.5 s late.
test("the organizer page asks for its card's own picture with the first bytes", async ({ page }) => {
  const first = async (address: string) => ((await page.request.get(address)).headers().link ?? "").split(", ").find(link => /as="image".*fetchpriority="high"/.test(link));
  const path = /^<(\/illustrations\/[^>]+)>/.exec(await first("/organizer/readers_club") ?? "")?.[1];
  expect(path).toBeTruthy();
  expect(await first("/organizer/readers_club/tip"), "Tip has no such card").toBeUndefined();
  await harness(page, "?surface=organizer");
  await expect(page.locator('[class*="_profile "]').first()).toHaveCSS("background-image", new RegExp(path!));
});

test("an account that never made a cause opens as a donor profile: card, giving and supported causes, no organizer parts", async ({ page }) => {
  let legacyReads = 0;
  await page.route(/\/api\/public\/campaigns\?creator=G[A-Z2-7]{55}$/, route => { legacyReads++; return route.fulfill({ json: { ok: true, now: "1800000000", campaigns: [] } }); });
  await page.route("**/api/public/cause-organizers/*?scope=profile", route => route.fulfill({ json: {
    handle: "kind_reader", rating: null, photoUrl: null, socials: { instagram: "kind.reader" },
    profile: { partial: false, now: "1800000000", causes: [], reviews: [], activity: [] },
    giving: { usdcUnits: "865000000", xlmStroops: "0", causes: 2, since: "2026-11-02T00:00:00.000Z", monthUsdcUnits: "120000000", tipsUsdcUnits: "30000000" },
    supports: [{ month: "2026-12", cause: { route: "v3-7", title: "Morning porridge for toddlers", coverSrc: null, organizer: { wallet: "GORGANIZER", handle: "yoga" } } }],
  } }));
  await harness(page, "?surface=donor");

  await expect(page.getByRole("heading", { level: 1, name: "Profile", exact: true })).toBeVisible();
  const identity = page.getByRole("region", { name: "Profile", exact: true });
  await expect(identity.getByRole("heading", { name: "@kind_reader" })).toBeVisible();
  await expect(identity.getByRole("link", { name: "View wallet" })).toBeVisible();
  await expect(identity.getByRole("button", { name: "Follow", exact: true })).toBeVisible();
  await expect(page.getByTestId("public-giving")).toBeVisible();
  await expect(page.getByRole("heading", { name: "Causes @kind_reader supports" })).toBeVisible();
  await expect(page.getByRole("link", { name: /Morning porridge for toddlers/ })).toHaveAttribute("href", /\/cause\/v3-7/);
  // None of the organizer page: no Total raised, no tabs, no Reviews, no Tip, and no D4 history read.
  await expect(page.getByText("Total raised")).toHaveCount(0);
  await expect(page.getByRole("tablist")).toHaveCount(0);
  await expect(page.getByRole("region", { name: "Reviews" })).toHaveCount(0);
  await expect(page.getByRole("link", { name: "Tip", exact: true })).toHaveCount(0);
  expect(legacyReads).toBe(0);
});

// Ariq's screenshots, 28 Dec 2026: "dia belum jadi organizer karena gaada campaign yg dia buka", and the page still had Total raised,
// four tabs and "No live causes" over it, beside what they chose to show of their giving.
test("a person whose causes are not listed opens as a person too, even where the server called them an organizer", async ({ page }) => {
  await page.route(/\/api\/public\/campaigns\?creator=G[A-Z2-7]{55}$/, route => route.fulfill({ json: { ok: true, now: "1800000000", campaigns: [] } }));
  await page.route("**/api/public/cause-organizers/*?scope=profile", route => route.fulfill({ json: {
    handle: "readers_club", rating: null, photoUrl: null, socials: {},
    profile: { partial: false, now: "1800000000", causes: [], reviews: [], activity: [] },
    giving: { usdcUnits: "865000000", xlmStroops: "0", causes: 2, since: "2026-11-02T00:00:00.000Z", monthUsdcUnits: "120000000", tipsUsdcUnits: "30000000" },
    supports: [],
  } }));
  await harness(page, "?surface=organizer");
  await expect(page.getByRole("heading", { level: 1, name: "Profile", exact: true })).toBeVisible();
  const giving = page.getByTestId("public-giving");
  await expect(giving).toContainText("Across 2 causes");
  await expect(page.getByText("Total raised")).toHaveCount(0);
  await expect(page.getByRole("tablist")).toHaveCount(0);
  await expect(page.getByText("No live causes")).toHaveCount(0);
  await expect(page.getByText("Nothing shown yet"), "beside figures it would not be true").toHaveCount(0);
});

test("a v3 USDC cause joins the organizer's history, Total raised, and Reviews beside an XLM cause [C11]", async ({ page }) => {
  const base = { category: "Education", location: "Jakarta, ID", coverSrc: cover, createdAt: "1799991000", paused: false,
    goalUsdCents: 2_500, fundingDeadline: "1800086400", donorCount: 5, proofDocumented: false, state: "Funding" };
  const fetchedAt = Math.floor(Date.now() / 1000);
  await page.route("**/api/market-prices", route => route.fulfill({ json: { status: "fresh", source: "CoinGecko", fetchedAt, assets: {
    xlm: { prices: { usd: .25, php: 14.5, idr: 4000, vnd: 6250 }, updatedAt: fetchedAt },
    usdc: { prices: { usd: 1, php: 58, idr: 16000, vnd: 25000 }, updatedAt: fetchedAt },
  } } }));
  // The same id on both contracts: each keeps its own route (v3-16, v2-16), never the other's.
  await page.route("**/api/public/cause-organizers/*?scope=profile", route => route.fulfill({ json: {
    handle: "readers_club", rating: { count: 3, figure: "4.7" },
    profile: { partial: false, now, reviews: [], v2Reviews: [], causes: [
      { ...base, id: "16", version: "v3", asset: "USDC", title: "Solar lamps for night classes", createdAt: "1799992000",
        goal: "250000000", total: "50000000", netTotal: "50000000", ratings: { count: 2, sum: 9 } },
      { ...base, id: "16", version: "v2", title: "A library for new readers", goal: "100000000", total: "30000000", netTotal: "30000000",
        ratings: { count: 1, sum: 5 } },
    ] },
  } }));
  await page.route(/\/api\/public\/campaigns\?creator=G[A-Z2-7]{55}$/, route => route.fulfill({ json: { ok: true, now, campaigns: [] } }));
  await harness(page, "?surface=organizer");

  const identity = page.getByRole("region", { name: "Organizer profile" });
  // 5 USDC exactly plus 3 XLM at $0.25: one dollar sum, still an estimate because part of it is XLM.
  await expect(identity.getByTestId("organizer-figures").locator("dd").first().getByRole("img", { name: "$5.75", exact: true })).toBeVisible();
  await expect(identity.getByTestId("organizer-figures").locator("dd").first()).toContainText(", market estimate");
  await expect(page.getByRole("tabpanel").getByRole("link", { name: /Solar lamps for night classes/ })).toHaveAttribute("href", "/cause/v3-16");

  await identity.getByRole("button", { name: "How Total raised adds up" }).click();
  const sheet = page.getByRole("dialog", { name: "Total raised" });
  await expect(sheet.getByText("Total · 2 causes")).toBeVisible();
  await expect(sheet.getByRole("link", { name: /Solar lamps for night classes/ })).toContainText("$5.00");
  await expect(sheet.getByRole("link", { name: /A library for new readers/ })).toContainText("$0.75");
  await sheet.getByRole("button", { name: "Got it" }).click();

  await page.getByRole("tab", { name: "Trust", exact: true }).click();
  const reviews = page.getByRole("region", { name: "Reviews" });
  await expect(reviews.getByRole("link", { name: "Solar lamps for night classes" })).toHaveAttribute("href", "/cause/v3-16?tab=reviews");
  await expect(reviews.getByRole("link", { name: "A library for new readers" })).toHaveAttribute("href", "/cause/v2-16?tab=reviews");
  await expect(reviews.getByText("2 confirmed donor ratings")).toBeVisible();
});

test("Cause v2 shows the beneficiary proof under the story: photos open their own gallery, a video plays in place", async ({ page }) => {
  await page.route("**/cause-v1-qa-assets/proof.mp4", route => route.fulfill({ status: 200, contentType: "video/mp4", body: "" }));
  await harness(page, "?version=v2&proof=1");
  await expect(page.getByRole("heading", { name: "Proof for the beneficiary" })).toBeVisible();
  await expect(page.getByRole("button", { name: /^Open proof photo \d of 2$/ })).toHaveCount(2);
  const video = page.locator('video[aria-label="Proof video"]');
  await expect(video).toHaveAttribute("src", "/cause-v1-qa-assets/proof.mp4");
  await expect(video).toHaveAttribute("controls", "");
  await page.getByRole("button", { name: "Open proof photo 2 of 2" }).click();
  const gallery = page.getByRole("dialog", { name: "Proof for the beneficiary" });
  await expect(gallery.getByText("2 of 2", { exact: true })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(gallery).toHaveCount(0);
});

test("Cause v2 shows the cause video as the last thumbnail and plays it as the last gallery slide", async ({ page }) => {
  await page.route("**/cause-v1-qa-assets/cause.mp4*", route => route.fulfill({ status: 200, contentType: "video/mp4", body: "" }));
  await harness(page, "?version=v2&video=1");
  await expect(page.getByRole("button", { name: "Open photos and video, 4 in total" })).toBeVisible();
  // The photo names count the photos only; the video has its own name.
  await expect(page.getByRole("button", { name: /^Open photo \d of 3$/ })).toHaveCount(2);
  const tile = page.getByRole("button", { name: "Open the cause video" });
  await expect(tile.locator("video")).toHaveAttribute("src", "/cause-v1-qa-assets/cause.mp4#t=0.1");
  await tile.click();
  const gallery = page.getByRole("dialog", { name: "Photos and video" });
  await expect(gallery.getByText("4 of 4", { exact: true })).toBeVisible();
  const player = gallery.locator('video[aria-label="Cause video"]');
  await expect(player).toHaveAttribute("src", "/cause-v1-qa-assets/cause.mp4");
  await expect(player).toHaveAttribute("controls", "");
  // Opening on the video puts focus on its player, so a keyboard user can start it where they are.
  await expect(player).toBeFocused();
  await expect(gallery.getByRole("img", { name: "Photo 3 of 3" })).toHaveCount(1);
  await gallery.getByRole("button", { name: "Previous", exact: true }).click();
  await expect(gallery.getByText("3 of 4", { exact: true })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(gallery).toHaveCount(0);
  // Closing hands focus back to the tile that opened it.
  await expect(tile).toBeFocused();
});

test("Cause v2 keeps the full story and prototype share, save, and report actions", async ({ page }) => {
  await harness(page, "?version=v2");
  // A cause published without beneficiary proof shows no proof block, and one without a video shows no video tile.
  await expect(page.getByRole("heading", { name: "Proof for the beneficiary" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Open the cause video" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Open photos, 3 in total" })).toBeVisible();
  const fullStory = "This is the full V2 story. ".repeat(20).trim();
  const story = page.locator("p").filter({ hasText: "This is the full V2 story." }).first();
  await expect(page.getByRole("button", { name: "Read more" })).toBeVisible();
  await page.getByRole("button", { name: "Read more" }).click();
  await expect(story).toContainText(fullStory);

  // Bookmarks belong to the account (useSavedCauses). This harness has no account service: the tap is refused
  // honestly and nothing is kept in the browser.
  const save = page.getByRole("button", { name: "Save this cause" });
  await save.click();
  await expect(page.getByText("Saved causes could not be updated. Try again.", { exact: true })).toBeVisible();
  await expect(save).toHaveAttribute("aria-pressed", "false");
  await page.getByRole("button", { name: "Share", exact: true }).click();
  // Share opens the generated poster with Download, Share and Copy link (prototype PosterSheet).
  const share = page.getByRole("dialog", { name: "Share" });
  await expect(share.getByRole("button", { name: "Download" })).toBeVisible();
  await expect(share.getByRole("button", { name: "Copy link" })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(share).toHaveCount(0);

  await page.getByRole("button", { name: "Cause options" }).click();
  const options = page.getByRole("dialog", { name: "Cause options" });
  await expect(options.getByRole("button", { name: "Report this cause" })).toBeVisible();
  await expect(options.getByRole("button", { name: "Save this cause" })).toBeVisible();
});

test("a V2-only organizer profile keeps its report action", async ({ page }) => {
  const base = { category: "Education", location: "Jakarta, ID", coverSrc: cover, createdAt: "1799991000",
    paused: false, goal: "100000000", fundingDeadline: "1800086400", donorCount: 5, proofDocumented: false,
    ratings: { count: 0, sum: 0 }, state: "Funding", total: "30000000", netTotal: "30000000" };
  await page.route("**/api/public/cause-organizers/*?scope=profile", route => route.fulfill({ json: {
    handle: "readers_club", rating: null,
    profile: { partial: false, now, causes: [{ ...base, id: "9", version: "v2", title: "A library for new readers" }], reviews: [] },
  } }));
  await page.route(/\/api\/public\/campaigns\?creator=G[A-Z2-7]{55}$/, route => route.fulfill({ json: { ok: true, now, campaigns: [] } }));
  await harness(page, "?surface=organizer");
  const identity = page.getByRole("region", { name: "Organizer profile" });
  await expect(identity.getByRole("button", { name: "Report this organizer" })).toBeVisible();
});
