import { test, expect, type Locator, type Page } from "@playwright/test";
import { causeCopy } from "../lib/i18n/cause-v42";
import { causeV5GiveCopy } from "../lib/i18n/cause-v5-give";
import { causeV5RefundCopy } from "../lib/i18n/cause-v5-refund";
import { screenModules } from "./screen-modules";
import { readyDonate, tapThrough } from "./helpers";

// Ariq, 24 Dec 2026: a Cause v5 takes one Salapi fee of 2%, and nothing of it goes to the Disaster Vault. The donors' own
// screens (Donate, Thank you, its poster, the refund) with the sample cause of the local preview: no server, account or wallet.
const HASH = "7b2e94c1d05f3a68e1c7b94d20f6a853b9e4d17c06a2f58be3d9147a5c0f8e61";
const OWNER = "5f0c6f0e-3a52-4a0e-9d5b-0a4b8f1d2c3e";
const LOCALES = ["en", "tl", "id", "vi"] as const;
const modules = screenModules(["components/cause-v5/DonateScreen", "components/cause-v5/RefundCard", "lib/cause-v5-give-preview"], {
  "next/navigation": "{ useRouter: () => ({ replace(path){ window.replaced = path; }, push(path){ window.pushed = path; }, prefetch(){}, refresh(){} }), usePathname: () => location.pathname, useSearchParams: () => new URLSearchParams(location.search) }",
  "components/I18nProvider": "{ useT: () => ({ locale: window.locale, currency: window.currency, t: key => key }) }",
  "components/MarketPricesProvider": "{ useMarketPrices: () => ({ prices: window.prices ?? { status: 'unavailable', source: 'CoinGecko', reason: 'preview' }, loading: false, refresh(){} }) }",
  "components/RouteMotion": "{ replaceInPlace: path => history.replaceState(null, '', path) }",
  "components/WebView": "{ useWebView: () => false, useWebLayoutShown: () => false }",
  "components/ui/MoneyFlow": "{ __esModule: true, default: ({ value }) => value, MONEY_SLOT: {}, MoneyLine: ({ value }) => value }",
  "components/UsernameOnboarding": "{ __esModule: true, default: () => null }",
  "components/cause/CauseDonorComments": "{ CauseDonorCommentButton: () => null }",
  "components/cause/CauseScreens": "{ loadCauseScreen(){} }",
  "lib/cause-gift-poster": "{ drawGiftPoster: async input => { window.poster = JSON.stringify(input); return null; } }",
  "lib/ui/private-read": "{ keepActivityAfterWrite: async () => {} }",
  "lib/ui/useOwnAccountPhoto": "{ useOwnAccountPhoto: () => null }",
  "lib/ui/usePublicCauseOrganizer": "{ usePublicCauseOrganizer: () => null }",
  "app/actions": "{ myHandle: async () => null }",
  "lib/ui/session-owner": `{ sessionCookieOwner: () => '${OWNER}' }`,
  "lib/supabase/client": "{}", "lib/supabase/env": "{ supabaseConfigured: () => false }", "@supabase/ssr": "{}",
  "@stellar/stellar-sdk": "{ StrKey: {} }",
});

const causePage = screenModules(["components/cause-v5/DonorScreen", "lib/cause-v5-give-preview"], {
  "next/navigation": "{ useRouter: (router => () => router)({ replace(){}, push(){}, prefetch(){}, refresh(){ window.reads++ } }), usePathname: () => location.pathname, useSearchParams: () => new URLSearchParams() }",
  "components/I18nProvider": "{ useT: () => ({ locale: window.locale, t: key => key }) }",
  "components/WebView": "{ useWebView: () => false, useWebLayoutShown: () => false, WebColumn: ({ children }) => children }",
  "components/cause/CauseDonorComments": "{ __esModule: true, default: () => null, CauseRowComment: () => null, useCauseRowComments: () => ({ byHash: new Map(), standing: { own: [], free: [] }, reload: async () => {} }) }",
  "app/cause-v1-actions": "{ causeV1SignedInState: async () => ({ signedIn: false }) }",
  "components/screens/CauseV1DetailScreen": "{ CauseV1ReportSheet: () => null, submitCauseV1Report(){} }",
  "components/ui/CauseOrganizerRow": "{ __esModule: true, default: () => null }", "components/cause/CausePartner": "{ __esModule: true, default: () => null }",
  "components/ui/MoneyFlow": "{ __esModule: true, default: ({ value }) => value, MONEY_SLOT: {}, MoneyLine: ({ value }) => value }",
  "components/cause-v5/RefundCard": "{ __esModule: true, default: () => null }",
  "components/cause/CauseScreens": "{ loadDonateScreen: id => { window.ahead = id } }",
  "lib/ui/useSavedCauses": "{ useSavedCauses: () => ({ status: 'ready', ids: [], pending: null, toggle(){}, retry(){} }) }",
  "lib/ui/session-owner": `{ sessionOwnerId: async () => '${OWNER}' }`, "@stellar/stellar-sdk": "{ StrKey: {} }",
});

/** `props`: the screen's own, last, so a test can answer for one action. */
async function open(page: Page, locale: string, path: string, screen: "Donate" | "Refund", props = "") {
  await page.route("http://cause-v5.test/**", route => route.fulfill({ contentType: "text/html", body: "<div class='sl-app-frame'><div id='root'></div><div id='phone-layer'></div></div>" }));
  await page.goto(`http://cause-v5.test${path}`);
  await page.addScriptTag({ content: `window.locale = ${JSON.stringify(locale)};
    ${modules}
    const { createElement } = require('react'), sample = require('@/lib/cause-v5-give-preview'), view = sample.giveView('');
    window.show = () => { window.mounted?.unmount(); (window.mounted = require('react-dom/client').createRoot(document.getElementById('root'))).render(${screen === "Donate"
      ? `createElement(require('@/components/cause-v5/DonateScreen').default, { actions: sample.giveActions(''), sample: sample.giveSample(''),
          cause: { routeId: view.routeId, title: view.title, photoUrl: view.photoUrl, creator: view.creator, organizer: view.page.organizer, organizerFeeBps: 500, taking: 'open' }, ${props} })`
      : `createElement(require('@/components/cause-v5/RefundCard').default, { routeId: view.routeId, stopped: false, quiet: false, status: sample.refundStatus('closed'), actions: sample.refundActions('closed'), onToast(){} })`}); };
    window.show();` });
}
const text = (page: Page) => page.evaluate(() => document.body.innerText + [...document.querySelectorAll("[aria-label], [alt]")].map(node => `${node.getAttribute("aria-label") ?? ""} ${node.getAttribute("alt") ?? ""}`).join("\n")
  + [...document.images].map(image => image.getAttribute("src")).join("\n"));

for (const locale of LOCALES) test(`one Salapi fee of 2% from Donate to the refund, never the Vault (${locale})`, async ({ page }) => {
  page.on("pageerror", error => { throw error; });
  // $1.50: the two parts are $0.015 each, so together 3 cents. Rounding each to a cent first would say 4.
  for (const [amount, fee, receives] of [["25", "$0.50", "$23.25"], ["1.50", "$0.03", "$1.39"]]) {
    await open(page, locale, `/donate/v5-1?amount=${amount}`, "Donate", `initialAmount: '${amount}',`);
    const rows = page.getByTestId("cause-v5-donate-fees").locator(":scope > div");
    await expect(rows).toHaveCount(2);
    await expect(rows.nth(1)).toContainText("Salapi");
    await expect(rows.nth(1)).toContainText(fee);
    await expect(rows.nth(1)).toContainText(/2\s?%/);
    await expect(page.locator(".causeReceives")).toContainText(receives);
    expect(await text(page)).not.toMatch(/vault/i);
  }

  await open(page, locale, `/donate/v5-1/success?tx=${HASH}`, "Donate", `transactionHash: '${HASH}',`);
  await expect(page.locator('[data-state="confirmed"]')).toBeVisible();
  await expect(page.locator(".giftFoot > div")).toHaveCount(1);
  expect(await text(page)).not.toMatch(/vault/i);
  await page.locator(".sl-app-frame > .ctaBar button").first().click();
  await expect.poll(() => page.evaluate(() => (window as unknown as { poster?: string }).poster ?? "")).toContain(causeV5GiveCopy(locale)("Gets 2% at withdrawal"));
  const poster = await page.evaluate(() => (window as unknown as { poster: string }).poster);
  expect(poster).not.toMatch(/Vault|disaster/);

  await open(page, locale, "/cause/v5-1", "Refund");
  const refund = causeV5RefundCopy(locale), card = page.getByTestId("cause-v5-refund");
  await expect(card).toContainText(refund("Your part of what was never withdrawn, after 2% to Salapi."));
  await expect(card).toContainText(refund("Take it by {date}. After that, it goes to Salapi.").split("{date}")[1]);
  await card.getByRole("button").click();
  const review = page.getByRole("dialog");
  // Their part is $12.3456789: 1% rounded down twice is $0.2469134, and 2% in one go would be $0.2469135.
  await expect(review.getByText("Salapi (2%)")).toHaveCount(1);
  await expect(review).toContainText("-$0.2469134");
  await expect(review).toContainText("$12.0987655");
  expect(await text(page)).not.toMatch(/vault/i);
});

test("typed in rupiah, the balance reads in rupiah and then in dollars", async ({ page }) => {
  const at = Math.floor(Date.now() / 1000);
  await page.addInitScript(quote => Object.assign(window, { currency: "id", prices: quote }), { status: "fresh", source: "CoinGecko", fetchedAt: at, assets: {
    xlm: { prices: { usd: 0.125, php: 7.25, idr: 2000, vnd: 3187.5 }, updatedAt: at }, usdc: { prices: { usd: 1, php: 58, idr: 16000, vnd: 25500 }, updatedAt: at } } });
  await open(page, "en", "/donate/v5-1", "Donate");
  await expect(page.getByTestId("cause-v5-balance")).toHaveText("Salapi balance≈ Rp 1.552.000· $97.00");
});

test("Enter in the amount goes to the total, and never pays", async ({ page }) => {
  await open(page, "en", "/donate/v5-1", "Donate", "actions: { ...sample.giveActions(''), prepareGift: async () => { window.asked = true; return { ok: false, code: 'invalid_tip' }; } },");
  const amount = page.getByTestId("cause-v5-donation-amount"), total = page.locator("#donate-total");
  await amount.fill("25");
  await expect(readyDonate(page)).toBeEnabled();
  await amount.press("Enter");
  await expect(total).toBeFocused();
  for (let press = 0; press < 3; press++) await page.keyboard.press("Enter");
  await expect(total).toBeFocused();
  await expect(total).toContainText("You pay");
  expect(await page.evaluate(() => (window as unknown as { asked?: boolean }).asked)).toBeUndefined();
});

for (const locale of LOCALES) test(`a tip that can't be sent says so, and that the donation can go without it (${locale})`, async ({ page }) => {
  await open(page, locale, "/donate/v5-1?amount=25", "Donate", "initialAmount: '25', actions: { ...sample.giveActions(''), prepareGift: async () => ({ ok: false, code: 'invalid_tip' }) },");
  await readyDonate(page).click();
  await expect(page.locator(".payPanel [role=alert]")).toHaveText(causeV5GiveCopy(locale)("The tip can't be sent right now, and nothing was sent. You can still donate without it."));
});

// 25 Dec 2026: Add money and Back lost the tip and turned an anonymous gift into a named one.
test("Add money from a gift over the balance names what is missing, and Back brings the gift as it was", async ({ page }) => {
  await open(page, "en", "/donate/v5-1", "Donate");
  const amount = page.getByTestId("cause-v5-donation-amount"), hidden = page.getByRole("checkbox", { name: "Donate anonymously" }), pill = page.getByTestId("cause-v5-tip-pill");
  await amount.fill("100");
  // Without the app's styles the figure pushes the rows down as the field loses focus.
  await amount.blur();
  await hidden.check();
  await pill.click();
  const sheet = page.getByRole("dialog");
  await sheet.getByRole("button", { name: "$1", exact: true }).click();
  await sheet.getByRole("button", { name: "Add $1 tip" }).click();
  await expect(pill).toHaveText("Extra tip $1");
  await page.getByRole("button", { name: "Add money", exact: true }).click();
  // $100 and the $1 tip, with $97 there.
  const back = "/donate/v5-1?amount=100&anon=1";
  expect(await page.evaluate(() => (window as unknown as { pushed: string }).pushed)).toBe(`/topup?need=4.00&next=${encodeURIComponent(back)}`);
  expect(new URL(page.url()).pathname + new URL(page.url()).search).toBe(back);
  const show = () => page.evaluate(() => (window as unknown as { show(): void }).show());
  await show();
  await expect(amount).toHaveValue("100");
  await expect(hidden).toBeChecked();
  await expect(pill).toHaveText("Extra tip $1");
  // Opened once more, as after a reload: the address alone still keeps the gift anonymous.
  await show();
  await expect(hidden).toBeChecked();
});

test("a session that ended before Donate was read signs in and comes back to the same gift, still anonymous", async ({ page }) => {
  await open(page, "en", "/donate/v5-1?amount=25&anon=1", "Donate", "initialAmount: '25', actions: { ...sample.giveActions(''), pendingGift: async () => ({ ok: false, code: 'signed_out' }) },");
  await expect.poll(() => page.evaluate(() => (window as unknown as { replaced?: string }).replaced)).toBe(`/signin?next=${encodeURIComponent("/donate/v5-1?amount=25&anon=1")}`);
});

test("one tap too many on the tip sheet over Donate sends nothing", async ({ page }) => {
  await open(page, "en", "/donate/v5-1?amount=25", "Donate", "initialAmount: '25', actions: { ...sample.giveActions(''), prepareGift: async () => { window.asked = (window.asked ?? 0) + 1; return { ok: false, code: 'invalid_tip' }; } },");
  const asked = () => page.evaluate(() => (window as unknown as { asked?: number }).asked ?? 0);
  await expect(readyDonate(page)).toBeEnabled();
  await page.getByTestId("cause-v5-tip-pill").click();
  await tapThrough(page.getByRole("dialog").getByRole("button", { name: "No tip" }), "Donate");
  await expect(readyDonate(page)).toBeEnabled();
  expect(await asked()).toBe(0);
  await readyDonate(page).click();
  await expect.poll(asked).toBe(1);
});

// The tab that gave shows its own gift at once: the lists read past their warm copies, and the cause page lists it as the
// donor chose to appear. Only once it is confirmed: a gift still being checked is not a donation yet.
for (const [sample, as, donor] of [["", "shown", "@sampleuser"], ["", "anonymous", null], ["checking", "still checked", "@sampleuser"]] as const)
  test(`a confirmed gift is remembered for this tab's lists and its cause page (${as})`, async ({ page }) => {
    await open(page, "en", "/donate/v5-1?amount=25", "Donate", `initialAmount: '25', actions: sample.giveActions('${sample}'),`);
    if (as === "anonymous") await page.locator("#cause-v5-anonymous").click();
    await readyDonate(page).click();
    await expect(page.locator(`[data-state="${sample || "confirmed"}"]`)).toBeVisible();
    const kept = await page.evaluate(() => ["salapi.cause-v2-just-donated.v1", "salapi.catalog-fresh.v1"].map(key => JSON.parse(sessionStorage.getItem(key) ?? "null")));
    expect(kept[0]).toEqual({ ownerId: OWNER, campaignId: "v5-1", transactionHash: HASH, donor, grossStroops: "250000000", amountUsd: null,
      confirmedAt: sample ? "" : expect.stringMatching(/^2\d{3}-/) });
    expect(kept[1]).toEqual(sample ? null : { tag: HASH.slice(0, 8), at: expect.any(Number) });
  });

test("the cause page opened after a gift lists it at once, one time, also from a copy made before it", async ({ page }) => {
  await page.route("http://cause-v5.test/**", route => route.fulfill({ contentType: "text/html", body: "<div class='sl-app-frame'><div id='root'></div><div id='phone-layer'></div></div>" }));
  await page.goto("http://cause-v5.test/cause/v5-1");
  await page.evaluate(([ownerId, transactionHash, confirmedAt]) => sessionStorage.setItem("salapi.cause-v2-just-donated.v1", JSON.stringify({ ownerId, campaignId: "v5-1", transactionHash,
    donor: "@rina_p", grossStroops: "250000000", amountUsd: null, confirmedAt })), [OWNER, HASH, new Date().toISOString()]);
  await page.addScriptTag({ content: `window.locale = "en"; window.reads = 0;
    ${causePage}
    const view = require('@/lib/cause-v5-give-preview').giveView('new');
    require('react-dom/client').createRoot(document.getElementById('root')).render(require('react').createElement(require('@/components/cause-v5/DonorScreen').default, { view, isOwner: false, now: Date.now(), refund: null }));` });
  const rows = page.getByTestId("cause-activity-donation");
  await expect(rows).toHaveCount(1);
  await expect(rows).toContainText("@rina_p");
  await expect(rows).toContainText("$25");
  expect(await page.evaluate(() => [(window as unknown as { reads: number }).reads, sessionStorage.getItem("salapi.cause-v2-just-donated.v1")])).toEqual([1, null]);
});

// 25 Dec 2026: Donate's screen is a download of its own, and a cover is a new download for the page a card opens.
test("a cause that takes gifts asks for Donate's code ahead of the tap, and keeps the tapped card's photo until its cover is in", async ({ page }) => {
  await page.addInitScript(() => Object.defineProperty(Navigator.prototype, "connection", { configurable: true, get: () => ({ saveData: false, effectiveType: "4g" }) }));
  await page.route("http://cause-v5.test/**", route => route.fulfill({ contentType: "text/html", body: "<div class='sl-app-frame'><div id='root'></div><div id='phone-layer'></div></div>" }));
  for (const [state, ahead] of [["", "v5-1"], ["ended", undefined]] as const) {
    await page.goto("http://cause-v5.test/cause/v5-1");
    await page.addScriptTag({ content: `window.locale = 'en'; window.reads = 0;
      ${causePage}
      const { giveView, GIVE_NOW } = require('@/lib/cause-v5-give-preview'), view = giveView('${state}');
      require('@/lib/ui/cause-card-handoff').keepCauseCard(view.routeId, { title: view.title, cover: view.photoUrl, organizer: '', shown: location.origin + '/card.webp' });
      require('react-dom/client').createRoot(document.getElementById('root')).render(require('react').createElement(require('@/components/cause-v5/DonorScreen').default, { view, isOwner: false, now: GIVE_NOW, refund: null }));` });
    await expect(page.locator("img.heroImage")).toHaveCSS("background-image", 'url("http://cause-v5.test/card.webp")');
    expect(await page.evaluate(() => (window as unknown as { ahead?: string }).ahead), state || "open").toBe(ahead);
  }
});

// Once it is over, the page says what is still possible: a chip for open refunds (the word of the cards and Your causes),
// and no promise of a withdrawal from a cause with nothing left.
for (const locale of LOCALES) test(`an ended cause says what can still be done with its money (${locale})`, async ({ page }) => {
  await page.route("http://cause-v5.test/**", route => route.fulfill({ contentType: "text/html", body: "<div class='sl-app-frame'><div id='root'></div><div id='phone-layer'></div></div>" }));
  const v = causeV5GiveCopy(locale), r = causeV5RefundCopy(locale), withdraw = v("Donations are closed. The organizer can still withdraw what was raised.");
  const over = v("Donations and withdrawals are closed.");
  for (const [state, pool, chip, line] of [["Ended", "1", "Closed", withdraw], ["Ended", "0", "Closed", v("Donations are closed, and nothing is left to withdraw.")],
    ["Refunding", "1", "Refunds open", r("Donations and withdrawals are closed. Donors can take back their part of what was never withdrawn.")],
    ["Refunding", "0", "Closed", over], ["Closed", "0", "Closed", over]] as const) {
    await page.goto("http://cause-v5.test/cause/v5-1");
    await page.addScriptTag({ content: `window.locale = ${JSON.stringify(locale)}; window.reads = 0;
      ${causePage}
      const view = { ...require('@/lib/cause-v5-give-preview').giveView('ended'), state: '${state}', poolUnits: '${pool}' };
      require('react-dom/client').createRoot(document.getElementById('root')).render(require('react').createElement(require('@/components/cause-v5/DonorScreen').default, { view, isOwner: false, now: Date.now(), refund: null }));` });
    const standing = page.locator(".standing");
    await expect(standing.locator(".chip"), `${state} with ${pool} left`).toHaveText(causeCopy(locale)(chip));
    await expect(standing.locator("p")).toHaveText(line);
    await expect(page.locator(".reach").first(), "the closing date stays").toContainText(causeCopy(locale)("Closed"));
  }
});

// The stories behind the i's (components/cause/DonorFeeInfo.tsx), which every cause version shares.
for (const locale of LOCALES) test(`the stories behind the fee rows tell of the same 2%, never 1% or the Vault (${locale})`, async ({ page }) => {
  await open(page, locale, "/donate/v5-1?amount=25", "Donate", "initialAmount: '25',");
  const stories: string[] = [];
  const fees = page.getByTestId("cause-v5-donate-fees").locator(":scope > div");
  for (const row of [fees.nth(0), fees.nth(1), page.locator(".causeReceives")]) {
    await row.locator("button.info").click();
    const story = page.getByRole("dialog");
    stories.push(...await story.locator("strong, p").allInnerTexts());
    // The first drawing of the split has a coin on its way to the disaster fund's safe.
    await expect(story.locator("img[src$='story-split.png'], img[src*=vault]")).toHaveCount(0);
    await page.keyboard.press("Escape");
    await expect(story).toHaveCount(0);
  }
  expect(stories.join("\n")).not.toMatch(/\b1\s?%|vault|disaster/i);
  // The tip, Salapi's part and the cause's: each story says it once.
  expect(stories.join("\n").match(/(?<!\d)2\s?%/g)?.length ?? 0).toBeGreaterThanOrEqual(3);
});

// Both parts of a v5 tip's 2% go to Salapi's own two wallets, so its sheet names no disaster aid (every other cause's i does).
const TIP_TOLD = { en: "98% goes to the organizer, 2% to Salapi.", tl: "98% sa organizer, 2% sa Salapi.", id: "98% untuk penggalang dana, 2% untuk Salapi.", vi: "98% cho người tổ chức, 2% cho Salapi." };
const OLD_TIP = /\b1\s?%|vault|disaster|sakuna|bencana|thiên tai/i;
/** Two rows since the owner's note of 26 Dec 2026, following the amount: the organizer's part, then Salapi's. */
async function tellsBoth(tip: Locator, locale: (typeof LOCALES)[number]) {
  const rows = tip.getByRole("group", { name: TIP_TOLD[locale] }).locator("p"), typed = tip.getByTestId("cause-v2-tip-amount");
  await expect(rows).toHaveText([/@.+\$0\.0098%$/, /Salapi.*\$0\.002%$/]);
  await typed.fill("2");
  await expect(rows).toHaveText([/\$1\.9698%$/, /\$0\.042%$/]);
  await typed.fill("");
}

for (const locale of LOCALES) test(`the tip sheet tells of the same 2% for Salapi (${locale})`, async ({ page }) => {
  await open(page, locale, "/donate/v5-1?amount=25", "Donate", "initialAmount: '25',");
  await page.locator(".tipLine button").first().click();
  const sheet = page.getByTestId("cause-v2-tip-sheet");
  await tellsBoth(sheet, locale);
  await sheet.locator("button.info").click();
  await expect(sheet).toContainText(causeV5GiveCopy(locale)("Your tip goes in the same payment as your donation. The organizer gets it after they post photos of what the money bought."));
  expect(await sheet.innerText()).not.toMatch(OLD_TIP);
});

// On a computer the same Donate screen runs in the popup's frame, and the page around it draws the tip's dialog.
const popup = screenModules(["components/web/WebQuickDonate"], {
  "next/navigation": "{ useRouter: (router => () => router)({ replace(){}, push(path){ window.pushed = path; }, prefetch(){}, refresh(){} }), usePathname: () => location.pathname, useSearchParams: () => new URLSearchParams() }",
  "components/I18nProvider": "{ useT: () => ({ locale: window.locale, t: key => key }) }",
  "components/MarketPricesProvider": "{ useMarketPrices: () => ({ prices: { status: 'unavailable', source: 'CoinGecko', reason: 'preview' }, loading: false, refresh(){} }) }",
  "components/ui/MoneyFlow": "{ __esModule: true, default: ({ value }) => value, MONEY_SLOT: {}, MoneyLine: ({ value }) => value }",
  "components/web/WebQuickStory": "{ QuickOrganizer: () => null, QuickRecent: () => null, QuickStoryArticle: () => null, useQuickGifts: () => ({ recent: null }) }",
  "components/web/GuestDonate": "{ __esModule: true, default: () => null }",
  "components/cause/CauseScreens": "{ loadCauseScreen(){} }",
  "components/useGoogleDirect": "{ useGoogleDirect: () => ({ start: () => false }) }",
  "lib/ui/useLiveGiftAt": "{ useLiveGiftAt: () => '' }",
  "lib/ui/usePublicAccountPhotos": "{ usePublicAccountPhotos: () => new Map() }",
  "lib/ui/usePublicOrganizerRatings": "{ usePublicOrganizerRatings: () => new Map() }",
  "lib/supabase/client": "{ hasAuthCookie: () => true }", "@stellar/stellar-sdk": "{ StrKey: {} }",
});

test.describe("on a computer", () => {
  test.use({ isMobile: false, hasTouch: false, viewport: { width: 1440, height: 900 } });
  /** The popup over /causes, the Donate screen in its frame. A page either opens is an empty one, a moment later as with the
   *  app's router: what the frame told the page before it left has arrived by then. */
  async function openPopup(page: Page, locale: string) {
    const donate = `for (const way of ['pushed', 'replaced']) Object.defineProperty(window, way, { set: path => setTimeout(() => location.assign(path), 50) });
      window.locale = ${JSON.stringify(locale)}; ${modules}
      const sample = require('@/lib/cause-v5-give-preview'), view = sample.giveView('');
      require('react-dom/client').createRoot(document.getElementById('root')).render(require('react').createElement(require('@/components/cause-v5/DonateScreen').default, { actions: sample.giveActions(''), sample: sample.giveSample(''),
        initialAmount: new URLSearchParams(location.search).get('amount') ?? '',
        cause: { routeId: view.routeId, title: view.title, photoUrl: view.photoUrl, creator: view.creator, organizer: view.page.organizer, organizerFeeBps: 500, taking: 'open' } }));`;
    await page.route("http://cause-v5.test/**", route => route.fulfill({ contentType: "text/html; charset=utf-8", body: "<div class='sl-app-frame'><div id='root'></div><div id='phone-layer'></div></div>"
      + (new URL(route.request().url()).pathname === "/donate/v5-1" ? `<script>${donate.replaceAll("</script", "<\\/script")}</script>` : "") }));
    await page.goto("http://cause-v5.test/causes");
    await page.addScriptTag({ content: `window.locale = ${JSON.stringify(locale)}; ${popup}
      const root = require('react-dom/client').createRoot(document.getElementById('root'));
      window.show = () => root.render(require('react').createElement(require('@/components/web/WebQuickDonate').default, { onClose(){ root.render(null); },
        cause: { id: 'v5-1', title: 'School books', category: 'Education', coverSrc: null, createdAt: '0', fundingDeadline: '0', goal: '10000000000', total: '0', netTotal: '0', recentDonorCount: 0 } }));
      window.show();` });
    return page.frameLocator("iframe[data-web-popup=donate]");
  }

  // 25 Dec 2026: after the browser's Back from Add money the popup opened empty, its anonymous gift a named one again.
  test("the Donate popup opened again after Add money holds the gift as it was left, once", async ({ page }) => {
    const frame = await openPopup(page, "en");
    const amount = frame.getByTestId("cause-v5-donation-amount"), hidden = frame.getByRole("checkbox", { name: "Donate anonymously" }), pill = frame.getByTestId("cause-v5-tip-pill");
    const pushed = () => page.evaluate(() => (window as unknown as { pushed?: string }).pushed), show = () => page.evaluate(() => (window as unknown as { show(): void }).show());
    await amount.fill("100");
    await amount.blur();
    await hidden.check();
    await pill.click();
    const dialog = page.getByTestId("web-quick-tip");
    await dialog.getByRole("button", { name: "$5", exact: true }).click();
    await dialog.getByTestId("cause-v2-tip-add").click();
    await expect(pill).toHaveText("Extra tip $5");
    await frame.getByRole("button", { name: "Add money", exact: true }).click();
    await expect.poll(pushed).toBe(`/topup?need=8.00&next=${encodeURIComponent("/donate/v5-1?amount=100&anon=1")}`);
    await expect(page.getByTestId("web-quick-donate")).toHaveCount(0);
    await show();
    await expect(amount).toHaveValue("100");
    await expect(hidden).toBeChecked();
    await expect(pill).toHaveText("Extra tip $5");
    // Closed and opened for a new gift, it starts empty.
    await page.getByTestId("web-quick-donate").getByRole("button", { name: "Close" }).click();
    await show();
    await expect(amount).toHaveValue("");
    await expect(hidden).not.toBeChecked();
    await expect(pill).not.toHaveText(/\$/);
  });

  test("a donor signed out in the Donate popup comes back to the same gift, still anonymous", async ({ page }) => {
    const frame = await openPopup(page, "en");
    await frame.getByTestId("cause-v5-donation-amount").fill("25");
    await frame.getByRole("checkbox", { name: "Donate anonymously" }).check();
    const signIn = `/signin?next=${encodeURIComponent("/donate/v5-1?amount=25&anon=1")}`;
    // Where Donate goes once the server says so (above).
    await page.frames().at(-1)!.evaluate(path => location.assign(path), signIn);
    await expect.poll(() => page.evaluate(() => (window as unknown as { pushed?: string }).pushed)).toBe(signIn);
  });

  for (const locale of LOCALES) test(`the Donate popup's tip dialog tells of the same 2% for Salapi (${locale})`, async ({ page }) => {
    const frame = await openPopup(page, locale);
    await frame.locator(".tipLine button").first().click();
    const dialog = page.getByTestId("web-quick-tip");
    await tellsBoth(dialog, locale);
    await dialog.locator("button.info").click();
    await expect(dialog).toContainText(causeV5GiveCopy(locale)("Your tip goes in the same payment as your donation. The organizer gets it after they post photos of what the money bought."));
    expect(await dialog.innerText()).not.toMatch(OLD_TIP);
    await dialog.getByRole("button", { name: "$5", exact: true }).click();
    await dialog.getByTestId("cause-v2-tip-add").click();
    await expect(dialog).toHaveCount(0);
    await expect(frame.locator(".tipLine")).toContainText("$5");
  });
});
