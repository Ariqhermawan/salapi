import { test, expect, type FrameLocator, type Page } from "@playwright/test";

// The app scrolls in one place, #app-content. Scrolling it to the end must never reveal empty room past the screen's
// own end space: a screen that fits does not scroll, and a long one stops with its last line just above its pinned bar.
// The shell keeps a pinned bar's room once, and only while that bar is drawn (owner's report, 4 Dec 2026, Android
// Chrome at salapi.app/?view=app#/create: Create step 1 fit, yet scrolled about 50 px over the tab bar's 90 px, kept
// for a bar that was not there, on top of Create's own 112 px for its Continue bar).
// The sizes are the landing's app frame on the phones measured (the window less the landing's 48 px bar: 393x851 → 803,
// 412x859 → 811) and an iPhone 15 without the landing.
const sizes = [{ width: 393, height: 803 }, { width: 412, height: 811 }, { width: 393, height: 852 }];

type Scope = Page | FrameLocator;
type End = { overflow: number; room: number };

/** The most empty room a screen scrolled to its end may show under its last box: Create keeps 112 px for a bar whose
 *  top is 76 px up (36 px under "Powered by", 48 under a card with its 12 px margin), a tab screen 90 px for a 76 px
 *  bar plus its own end space (24 px), Sign in 20 px. The old second room (90 px more) is far past it. */
const END_ROOM = 64;

/**
 * Scrolls #app-content to its end. Returns how far it scrolls and the room between the bottom of the screen's last
 * painted box (text, a control, an image, a card) and the top of `bar` (the scroller's bottom edge with no bar).
 * Only the routed screen is read: a hidden copy elsewhere in the document (React's streamed segment, before it is
 * revealed) neither scrolls nor counts.
 */
async function scrollToEnd(scope: Scope, bar?: string): Promise<End> {
  return scope.locator("#app-content").evaluate((main, bar) => {
    main.scrollTo({ top: main.scrollHeight, behavior: "instant" });
    const box = main.getBoundingClientRect();
    // Where the routed screen's boxes end once scrolled to the end: the scroller's bottom less its own end space.
    const contentEnd = box.bottom - parseFloat(getComputedStyle(main).paddingBottom);
    const route = main.querySelector<HTMLElement>(":scope > .sl-route") ?? main;
    let last = box.top;
    for (const element of route.querySelectorAll<HTMLElement>("*")) {
      if (element.closest("svg") && element.tagName.toLowerCase() !== "svg") continue;
      const rect = element.getBoundingClientRect();
      if (rect.width < 1 || rect.height < 1) continue;
      const css = getComputedStyle(element);
      if (css.visibility === "hidden" || css.position === "fixed") continue;
      let paints = /^(img|svg|input|textarea|button|select|video|canvas)$/i.test(element.tagName)
        || [...element.childNodes].some(node => node.nodeType === Node.TEXT_NODE && node.textContent?.trim());
      // A box that paints (a card) counts whole, however tall; the screen's own wrappers, which run to the end of the
      // scroll with the screen's end space inside them, do not.
      if (!paints && rect.bottom < contentEnd - 1)
        paints = !/^(rgba\(0, 0, 0, 0\)|transparent)$/.test(css.backgroundColor) || css.backgroundImage !== "none"
          || css.boxShadow !== "none" || (parseFloat(css.borderBottomWidth) > 0 && css.borderBottomStyle !== "none");
      if (paints) last = Math.max(last, rect.bottom);
    }
    const edge = bar ? document.querySelector(bar)!.getBoundingClientRect().top : box.bottom;
    return { overflow: main.scrollHeight - main.clientHeight, room: Math.round(edge - last) };
  }, bar);
}

/** "ok" when scrolling reveals no room past END_ROOM (the screen fits, or its scroll ends on its content); else the
 *  measurement, so a failure shows it. */
async function noSpareRoom(scope: Scope, bar?: string) {
  const end = await scrollToEnd(scope, bar);
  return end.overflow <= 0 || end.room <= END_ROOM ? "ok" : JSON.stringify(end);
}

const createCta = ".sl-app-frame > [class*='cta']";
const stellar = '#app-content [data-brand-attribution="stellar"]';

/** Create has settled: its session read is done, so any notice it shows is on screen before it is measured. */
async function createSettled(scope: Scope) {
  await expect(scope.locator(createCta).getByRole("button", { name: /^(Continue|Save)$/ })).toBeVisible({ timeout: 20_000 });
  await expect(scope.getByText("Connecting your Salapi wallet…")).toHaveCount(0, { timeout: 20_000 });
}

type Unfinished = { draftId: string; title: string };
const UNFINISHED: Unfinished = { draftId: "6f1d2c3b-4a5e-4f60-8a7b-9c0d1e2f3a4b", title: "Rice and school fees for Nek Ijah's grandchildren in Bandung" };

/**
 * Create reads the session, its empty draft and the account's started draft in one Server Action. The CI server has no
 * Supabase, so that action answers that the wallet could not be verified. To measure what a signed-in organizer sees,
 * the action's result (row 1 of its flight response) is replaced with an open empty form, with or without a started
 * draft to offer.
 */
async function signedInCreate(page: Page, unfinished: Unfinished | null = null, hold?: Promise<void>) {
  await page.route(url => url.pathname === "/create", async route => {
    const request = route.request();
    if (request.method() !== "POST" || !request.headers()["next-action"]) return route.continue();
    await hold;
    const response = await route.fetch();
    const result = { session: { ok: true, ownerId: "e2e-owner", walletAddress: "GAOSAZ6EU2JPRNIEU4J24J4EDYVJ5RCS4QRQVE4TEUW4AUEUFMQW45AX",
      username: "e2e_organizer" }, latest: { ok: true, draft: null }, created: { ok: true, draftId: "e2e-empty-draft" }, unfinished };
    await route.fulfill({ response, body: (await response.text()).replace(/^1:\{"session":.*$/m, `1:${JSON.stringify(result)}`) });
  });
}

/**
 * Create step 1 is one page (owner decision 8, 10 Dec 2026): signed in, it does not scroll, with or without a draft to
 * continue (the offer sits in the title bar's row), and "Powered by" ends clear of Continue.
 */
async function expectCreateStepOneFits(scope: Scope) {
  await createSettled(scope);
  await expect(scope.locator(stellar)).toBeVisible();
  await expect(scope.locator('#app-content [role="alert"]'), "signed in, Create shows no notice").toHaveCount(0);
  await expect.poll(() => noSpareRoom(scope, createCta), { message: "/create step 1" }).toBe("ok");
  const end = await scrollToEnd(scope, createCta);
  console.log(`Create step 1: scrolls ${end.overflow} px, ends ${end.room} px above Continue`);
  expect(end.room, "Powered by ends above Continue").toBeGreaterThanOrEqual(8);
  expect(end.overflow, "step 1 is one page").toBeLessThanOrEqual(0);
}

/** The draft offer is a button in the 48 px title row, so it adds no height, and it opens the draft on step 1. */
async function expectDraftOffer(scope: Scope) {
  const header = scope.locator("#app-content header");
  const offer = header.getByRole("button", { name: `Continue draft: ${UNFINISHED.title}`, exact: true });
  await expect(offer).toBeVisible();
  expect(await header.evaluate(row => row.getBoundingClientRect().height)).toBe(48);
  expect((await offer.boundingBox())!.height, "a 44 px target").toBeGreaterThanOrEqual(44);
}

const shortScreens: { path: string; ready: (page: Page) => ReturnType<Page["getByRole"]>; tabBar: boolean }[] = [
  // Create step 1: title, story, category and "Powered by" fit above Continue.
  { path: "/create", ready: page => page.getByRole("heading", { name: "Create cause", exact: true }), tabBar: false },
  // Where a guest lands from Create, Send, Receive and the other signed-in screens.
  { path: "/signin?next=%2Fcreate", ready: page => page.getByRole("heading", { name: "Sign in", exact: true }), tabBar: false },
  { path: "/notifications", ready: page => page.getByRole("heading", { name: "Notifications", exact: true }), tabBar: true },
  { path: "/activity", ready: page => page.getByRole("heading", { name: "Activity", exact: true }), tabBar: true },
];

for (const size of sizes) {
  test(`screens that fit the phone do not scroll at ${size.width}x${size.height}`, async ({ page }) => {
    await page.setViewportSize(size);
    await page.emulateMedia({ reducedMotion: "reduce" });
    await signedInCreate(page);
    for (const screen of shortScreens) {
      await page.goto(screen.path, { waitUntil: "domcontentloaded", timeout: 45_000 });
      await expect(screen.ready(page)).toBeVisible({ timeout: 20_000 });
      await expect(page.locator(".sl-tabbar")).toHaveCount(screen.tabBar ? 1 : 0);
      if (screen.path === "/create") { await expectCreateStepOneFits(page); continue; }
      const bar = screen.tabBar ? ".sl-tabbar" : undefined;
      // Polled, so a late redirect or reload while the screen settles is retried rather than read mid-navigation.
      await expect.poll(() => noSpareRoom(page, bar), { message: screen.path }).toBe("ok");
      if (bar) expect((await scrollToEnd(page, bar)).room, `${screen.path} ends above the tab bar`).toBeGreaterThanOrEqual(8);
    }
  });
}

// A short Android phone with Chrome's bars (360x640) up to an iPhone 15 without the landing. Below 780 px the story box
// and the gaps give way, so step 1 still fits.
for (const size of [{ width: 360, height: 640 }, { width: 360, height: 800 }, { width: 390, height: 844 }]) {
  for (const unfinished of [null, UNFINISHED]) {
    test(`Create step 1 is one page at ${size.width}x${size.height} ${unfinished ? "with" : "without"} a draft to continue`, async ({ page }) => {
      await page.setViewportSize(size);
      await page.emulateMedia({ reducedMotion: "reduce" });
      await signedInCreate(page, unfinished);
      await page.goto("/create", { waitUntil: "domcontentloaded", timeout: 45_000 });
      await expect(page.getByRole("heading", { name: "Create cause", exact: true })).toBeVisible({ timeout: 20_000 });
      await expectCreateStepOneFits(page);
      if (!unfinished) {
        await expect(page.locator("#app-content header").getByRole("button", { name: /^Continue draft/ })).toHaveCount(0);
        return;
      }
      await expectDraftOffer(page);
      // It continues the draft as the card did: a full load of the draft's own step 1.
      await page.locator("#app-content header").getByRole("button", { name: /^Continue draft/ }).click();
      await page.waitForURL(`**/create?draft=${UNFINISHED.draftId}&step=1`);
    });
  }
}

// The owner's recording (10 Dec 2026, Android Chrome): "Connecting your Salapi wallet…" sat between the step bar and the
// card, and the card jumped up by its height once the wallet was ready. The status now rides on the Continue bar, so
// the form stands still from the connecting frame to the ready one.
test("Create's card does not move when the wallet becomes ready", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  let release!: () => void;
  await signedInCreate(page, null, new Promise<void>(resolve => { release = resolve; }));
  await page.goto("/create", { waitUntil: "domcontentloaded", timeout: 45_000 });
  const card = page.locator('#app-content section[data-step="1"]');
  await expect(card).toBeVisible({ timeout: 20_000 });
  await expect(page.locator(createCta).getByRole("button", { name: "Connecting your Salapi wallet…" })).toBeDisabled();
  await expect(page.getByRole("status").filter({ hasText: "Connecting your Salapi wallet…" })).toHaveCount(1);
  const connecting = (await card.boundingBox())!;
  release();
  await createSettled(page);
  const ready = (await card.boundingBox())!;
  expect(ready.y, "the card's top while connecting and once ready").toBe(connecting.y);
  expect(ready.height).toBe(connecting.height);
});

// A link that opens a started draft on a later step (Continue draft, or the way back from the identity check on step 2)
// filled the saved values, the photos and the identity check in only once the session action answered, so the fields
// moved after the screen showed (owner's report, 10 Dec 2026). The page now reads them on the server: every box in view
// stands still from the connecting frame to the ready one. The harness page serves this draft id as a signed-in
// organizer's page reads it (lib/server/e2eHarness.ts harnessCreateStart); the action answers with the same draft and
// the identity check answers "approved", both late, as a slow phone sees them.
const STARTED_DRAFT = "00000000-0000-4000-8000-00000000e2e1";
const STARTED_PHOTO = "/circles/generated/barangay-library.png";
for (const step of [2, 3, 4, 5]) {
  test(`a started draft opened on step ${step} does not move when the wallet becomes ready`, async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.emulateMedia({ reducedMotion: "reduce" });
    let release!: () => void;
    const hold = new Promise<void>(resolve => { release = resolve; });
    await page.route(url => url.pathname === "/create", async route => {
      const request = route.request();
      if (request.method() !== "POST" || !request.headers()["next-action"]) return route.continue();
      await hold;
      const response = await route.fetch();
      const requested = { ok: true, draftId: STARTED_DRAFT, status: "draft", campaignId: null, transactionHash: null, beneficiaryProofCount: 1,
        formData: { title: "A library for our barangay", category: "Education", story: "Our barangay kids need a quiet place to read after school.",
          beneficiaryKind: "Organization", beneficiaryName: "Barangay San Roque reading room", location: "Quezon City, PH",
          about: "Forty children use the hall after school.", links: "", goalCents: 86_207,
          fundingDeadline: new Date(Date.now() + 20 * 86_400_000).toISOString(), organizerFeeBps: 300, recurring: false, stages: [] },
        publicMedia: [{ url: STARTED_PHOTO, type: "image", cover: true }, { url: STARTED_PHOTO, type: "image" }, { url: STARTED_PHOTO, type: "image" }],
        beneficiaryProofs: [{ url: STARTED_PHOTO, mimeType: "image/png" }] };
      const result = { session: { ok: true, ownerId: "e2e-owner", walletAddress: "GAOSAZ6EU2JPRNIEU4J24J4EDYVJ5RCS4QRQVE4TEUW4AUEUFMQW45AX",
        username: "e2e_organizer" }, requested };
      await route.fulfill({ response, body: (await response.text()).replace(/^1:\{"session":.*$/m, `1:${JSON.stringify(result)}`) });
    });
    await page.route("**/api/verification/sumsub/status**", async route => {
      await hold;
      await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ ok: true, status: "approved" }) });
    });
    await page.goto(`/create?draft=${STARTED_DRAFT}&step=${step}`, { waitUntil: "domcontentloaded", timeout: 45_000 });
    await expect(page.locator(step === 5 ? "#app-content [data-review]" : `#app-content section[data-step="${step}"]`)).toBeVisible({ timeout: 20_000 });
    await expect(page.getByRole("status").filter({ hasText: "Connecting your Salapi wallet…" })).toHaveCount(1);
    await page.waitForLoadState("load");
    // Every painted box in view while connecting, measured again by the same element once the wallet is ready.
    const boxes = () => page.evaluate(() => {
      const kept = window as unknown as { startedBoxes?: Element[] };
      kept.startedBoxes ??= [...document.querySelectorAll("#app-content section *")].filter(element => {
        const box = element.getBoundingClientRect();
        return box.height > 0 && box.top < window.innerHeight;
      });
      return kept.startedBoxes.map(element => {
        const box = element.getBoundingClientRect();
        return element.isConnected ? `${element.tagName} ${Math.round(box.top)}+${Math.round(box.height)}` : `${element.tagName} gone`;
      });
    });
    const connecting = await boxes();
    expect(connecting.length).toBeGreaterThan(5);
    release();
    await expect(page.getByText("Connecting your Salapi wallet…")).toHaveCount(0, { timeout: 20_000 });
    await page.waitForTimeout(500);
    expect(await boxes(), `step ${step}: the boxes in view while connecting and once ready`).toEqual(connecting);
  });
}

test("long screens still scroll to their last line above the pinned bar", async ({ page }) => {
  await page.setViewportSize({ width: 393, height: 803 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  // Create steps 2 to 4 end just above Continue: their last line clears it, with no room past the screen's own.
  for (const step of [2, 3, 4]) {
    await page.goto(`/create?step=${step}`, { waitUntil: "domcontentloaded", timeout: 45_000 });
    await expect(page.locator(`#app-content section[data-step="${step}"]`)).toBeVisible({ timeout: 20_000 });
    await createSettled(page);
    await expect.poll(() => noSpareRoom(page, createCta), { message: `/create step ${step}` }).toBe("ok");
    const end = await scrollToEnd(page, createCta);
    // Step 2 (who it is for, payout, proof) is longer than the phone.
    if (step === 2) expect(end.overflow).toBeGreaterThan(0);
    expect(end.room, `step ${step} ends above Continue`).toBeGreaterThanOrEqual(8);
  }

  // A cause page (the E2E harness's cause): its last line ends above the Donate bar.
  await page.goto("/cause/v2-90001", { waitUntil: "domcontentloaded", timeout: 45_000 });
  const donate = '[data-cause][class*="ctaBar"]';
  await expect(page.locator(donate)).toBeVisible({ timeout: 30_000 });
  await expect(page.locator("#app-content .sl-powered-by")).toBeVisible();
  await expect.poll(async () => (await scrollToEnd(page, donate)).overflow).toBeGreaterThan(0);
  expect((await scrollToEnd(page, donate)).room, "the cause page ends above Donate").toBeGreaterThanOrEqual(8);

  // The donation amount step (the dev/CI harness) ends above its Review bar.
  await page.goto("/qa-cause-v1-donation", { waitUntil: "domcontentloaded", timeout: 45_000 });
  await expect(page.getByTestId("cause-v1-review-donation")).toBeVisible({ timeout: 20_000 });
  const review = '[class*="actionBar"]';
  expect((await scrollToEnd(page, review)).room, "the amount step ends above Review").toBeGreaterThanOrEqual(8);
});

test("the routed Create step is its only copy once React reveals it", async ({ page }) => {
  await page.setViewportSize({ width: 393, height: 803 });
  // Create streams in after the shell, so React holds its HTML in a hidden <div id="S:…"> at the end of <body> until it
  // reveals it (up to ~300 ms later) and may render the step itself first. That copy sits outside #app-content, takes no
  // room and must then go: where each copy lives is the failure message.
  await page.goto("/create?step=2", { waitUntil: "domcontentloaded", timeout: 45_000 });
  await expect(page.locator('#app-content section[data-step="2"]')).toBeVisible({ timeout: 20_000 });
  await expect.poll(() => page.locator('section[data-step="2"]').evaluateAll(copies => copies.map(copy =>
    copy.closest("#app-content") ? "#app-content" : `outside #app-content in ${copy.closest("[hidden]")?.outerHTML.slice(0, 40) ?? "a shown box"}`
  ).join(" | ")), { timeout: 5_000 }).toBe("#app-content");
});

test("tab screens keep their last line above the tab bar", async ({ page }) => {
  await page.setViewportSize({ width: 393, height: 803 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  for (const path of ["/", "/causes", "/activity", "/you"]) {
    await page.goto(path, { waitUntil: "domcontentloaded", timeout: 45_000 });
    await expect(page.locator(".sl-tabbar")).toBeVisible({ timeout: 20_000 });
    await expect(page.locator("#app-content .sl-route")).toBeVisible();
    // Polled: sections fill as their reads finish, and the end must clear the bar once they have.
    await expect.poll(async () => (await scrollToEnd(page, ".sl-tabbar")).room, { message: path }).toBeGreaterThanOrEqual(8);
  }
});

test.describe("the landing's phone page in a narrow computer window", () => {
  // The phone page and the drawn phone are for a computer; a touch screen opens the app itself (owner, 10 Dec 2026).
  test.use({ isMobile: false, hasTouch: false });

  test("Create step 1 fits the landing's phone page without scrolling", async ({ page }) => {
    await page.setViewportSize({ width: 393, height: 851 });
    await page.emulateMedia({ reducedMotion: "reduce" });
    await signedInCreate(page);
    await page.goto("/landing?view=app#/create", { waitUntil: "domcontentloaded" });
    const app = page.frameLocator('iframe[title="Interactive Salapi app preview"]');
    await expect(app.getByRole("heading", { name: "Create cause", exact: true })).toBeVisible({ timeout: 30_000 });
    // The app frame is the window less the landing's bar, and the landing itself does not scroll.
    expect(await page.locator("iframe.live-app").evaluate(frame => frame.clientHeight)).toBe(851 - 48);
    expect(await page.evaluate(() => document.scrollingElement!.scrollHeight - document.scrollingElement!.clientHeight)).toBeLessThanOrEqual(0);
    await expectCreateStepOneFits(app);
  });

  // The owner's report (10 Dec 2026): in the computer's drawn handset, an unfinished cause made Create scroll to
  // "Powered by Stellar". The handset's app is 788 px under its status bar.
  test("Create step 1 with a draft to continue fits the computer's drawn handset", async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 1000 });
    await page.emulateMedia({ reducedMotion: "reduce" });
    await signedInCreate(page, UNFINISHED);
    await page.goto("/landing?view=app#/create", { waitUntil: "domcontentloaded" });
    const app = page.frameLocator('iframe[title="Interactive Salapi app preview"]');
    await expect(app.getByRole("heading", { name: "Create cause", exact: true })).toBeVisible({ timeout: 30_000 });
    await expectCreateStepOneFits(app);
    await expectDraftOffer(app);
  });
});
