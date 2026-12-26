import { existsSync, readFileSync } from "node:fs";
import { test, expect, type FrameLocator, type Page } from "@playwright/test";
import { LOCALE_COOKIE, type Locale } from "../lib/i18n/config";
import { causeOrganizerCopy } from "../lib/i18n/cause-organizer";
import { createCta, signedInCreate, UNFINISHED } from "./helpers/create-session";
import { OWN_KEY_ONLY } from "../lib/passkey-wallet";
import { REFERRAL_HIDDEN } from "../lib/referral";
import { readyDonate } from "./helpers";

// A screen the source designs as one page never scrolls (owner decision, docs/product/plan-v42.md "Motion dan layar
// tampil utuh", 10 Dec 2026). Such a screen marks its root `data-one-page`, and its drawings give way first
// (`data-give`, app/globals.css). Here every marked screen, in English and in Tagalog (the longest of the app's
// languages), must not scroll #app-content, and its last painted box must end at least 8 px above its pinned bar (the
// tab bar, a wallet screen's bar on the phone layer, Create's or Donate's bar in the app frame) or above the scroller's
// end when it has none. Drawings under the bar (aria-hidden or data-give) fade there by design and do not count.

type Scope = Page | FrameLocator;
type Route = { path: string; signedInCreate?: boolean };

// The screens the CI server can draw (no Supabase: guest and E2E harness states) in their one-page state. A signed-in
// Receive (its code and address) needs a session and is measured in local preview instead (the PR's notes).
const ROUTES: Route[] = [
  { path: "/create", signedInCreate: true },
  { path: "/send" },
  { path: "/receive" },
  { path: "/withdraw" },
  { path: "/topup" },
  // "/you/invite" goes to You while inviting is hidden (lib/referral.ts).
  ...(REFERRAL_HIDDEN ? [] : [{ path: "/you/invite" }]),
  // A guest's Profile: the drawing gives way before the text (22 Dec 2026).
  { path: "/you" },
  { path: "/notifications" },
  // A guest's Activity (25 Dec 2026: it scrolled 34-58 px on a 360 x 640 phone); with transfers it is a list.
  { path: "/activity" },
  // 25 Dec 2026: the room for the menu was kept twice under these, 11 px (Tagalog) and 22 px too much on a short phone.
  { path: "/settings/currency" },
  { path: "/settings/security" },
  { path: "/signin?next=%2Fcreate" },
  { path: "/donate/v2-90001" },
  // An aid group (row I), the one with the longest text: its map tile gives way first.
  { path: "/vault/aid-groups/dompet-dhuafa" },
];
const LOCALES: Locale[] = ["en", "tl"];
// An iPhone 15, a Pixel 7, a common 360 px Android phone, and Android Chrome with its bars on a 360x640 phone.
const PHONES = [{ width: 390, height: 844 }, { width: 412, height: 915 }, { width: 360, height: 800 }, { width: 360, height: 640 }];
const SHORT = PHONES[3];
// Every phone in English and Tagalog, and the shortest phone in Indonesian and Vietnamese too (their card titles and
// hints take two lines there).
const CASES = [...LOCALES.flatMap(locale => PHONES.map(size => ({ locale, size }))),
  ...(["id", "vi"] as Locale[]).map(locale => ({ locale, size: SHORT }))];
// The landing's phone page in a narrow computer window: the app frame is the window less the landing's 48 px bar.
const LANDING = [{ width: 393, height: 851 }, { width: 412, height: 859 }];
const BARS = ".sl-tabbar, #phone-layer > *, .sl-app-frame > [class*='cta'], .sl-app-frame > [class*='Cta']";
const MIN_ROOM = 8;

/** "ok" when the routed screen is marked one page, does not scroll and ends clear of its bar; else the measurement. */
async function onePage(scope: Scope): Promise<string> {
  return scope.locator("#app-content").evaluate((main, { bars, minRoom }) => {
    const screen = main.querySelector<HTMLElement>(":scope > .sl-route > [data-one-page]");
    if (!screen) return "no [data-one-page] screen";
    const box = main.getBoundingClientRect();
    const contentEnd = box.bottom - parseFloat(getComputedStyle(main).paddingBottom);
    const drawn = [...document.querySelectorAll<HTMLElement>(bars)].filter(bar => {
      const rect = bar.getBoundingClientRect();
      return rect.height > 20 && rect.top < box.bottom && getComputedStyle(bar).visibility !== "hidden";
    });
    const edge = drawn.length ? Math.min(...drawn.map(bar => bar.getBoundingClientRect().top)) : box.bottom;
    let last = box.top, who = "";
    for (const element of screen.querySelectorAll<HTMLElement>("*")) {
      if (element.closest("svg") && element.tagName.toLowerCase() !== "svg") continue;
      if (element.closest('[aria-hidden="true"], [data-give]')) continue;
      const rect = element.getBoundingClientRect();
      if (rect.width <= 1 || rect.height <= 1) continue;
      const css = getComputedStyle(element);
      if (css.visibility === "hidden" || css.position === "fixed" || css.opacity === "0") continue;
      let paints = /^(img|svg|input|textarea|button|select|video|canvas)$/i.test(element.tagName)
        || [...element.childNodes].some(node => node.nodeType === Node.TEXT_NODE && node.textContent?.trim());
      // A card counts whole; the screen's own wrappers, which run to its end, do not.
      if (!paints && rect.bottom < contentEnd - 1)
        paints = !/^(rgba\(0, 0, 0, 0\)|transparent)$/.test(css.backgroundColor) || css.backgroundImage !== "none"
          || css.boxShadow !== "none" || (parseFloat(css.borderBottomWidth) > 0 && css.borderBottomStyle !== "none");
      if (paints && rect.bottom > last) { last = rect.bottom; who = `${element.tagName.toLowerCase()} "${(element.textContent ?? "").trim().slice(0, 30)}"`; }
    }
    const overflow = main.scrollHeight - main.clientHeight, room = Math.round(edge - last);
    return overflow <= 0 && room >= minRoom ? "ok" : JSON.stringify({ overflow, room, last: who });
  }, { bars: BARS, minRoom: MIN_ROOM });
}

/** Opens a screen and waits for it to settle: its data read (a guest's state, Create's session), fonts in. */
async function open(page: Page, scope: Scope, route: Route, locale: Locale, landing: boolean, draft = false) {
  if (landing) {
    // A new hash alone would keep the landing and the previous screen in its phone: load the landing afresh.
    await page.goto("about:blank");
    await page.goto(`/landing?view=app#${route.path}`, { waitUntil: "domcontentloaded", timeout: 45_000 });
  } else await page.goto(route.path, { waitUntil: "domcontentloaded", timeout: 45_000 });
  const pathname = new URL(route.path, "http://localhost").pathname;
  await expect.poll(() => scope.locator("body").evaluate(() => location.pathname).catch(() => ""), { timeout: 30_000 }).toBe(pathname);
  await expect(scope.locator("#app-content [data-one-page]"), route.path).toBeVisible({ timeout: 30_000 });
  if (route.signedInCreate) {
    const connecting = causeOrganizerCopy(locale)("Connecting your Salapi wallet…");
    await expect(scope.locator(createCta).getByRole("button", { name: connecting })).toHaveCount(0, { timeout: 20_000 });
    // The screen is drawn in the language under test (the landing sets the app's language from its own).
    await expect(scope.locator("#app-content header h1")).toHaveText(causeOrganizerCopy(locale)("Create cause"));
    await expect(scope.locator('#app-content [role="alert"]'), "signed in, Create shows no notice").toHaveCount(0);
    await expect(scope.locator('#app-content [data-brand-attribution="stellar"]'), "Powered by Stellar on step 1").toBeVisible();
    if (!draft) await expect(scope.locator("#app-content header").getByRole("button", { name: causeOrganizerCopy(locale)("Continue draft") }),
      "no started draft, no offer").toHaveCount(0);
  }
  await page.waitForLoadState("networkidle", { timeout: 10_000 }).catch(() => {});
  await expect.poll(() => scope.locator("body").evaluate(async () => { await document.fonts.ready; return true; }).catch(() => false)).toBe(true);
}

for (const { locale, size } of CASES) {
  test(`one-page screens do not scroll at ${size.width}x${size.height} in ${locale}`, async ({ page, baseURL }) => {
    await page.setViewportSize(size);
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.context().addCookies([{ name: LOCALE_COOKIE, value: locale, url: baseURL! }]);
    await signedInCreate(page);
    for (const route of ROUTES) {
      await open(page, page, route, locale, false);
      await expect.poll(() => onePage(page), { message: `${locale} ${route.path}`, timeout: 10_000 }).toBe("ok");
    }
  });
}

for (const locale of LOCALES) {
  test.describe(`the landing's phone page in ${locale}`, () => {
    // The phone page is for a computer; a touch screen opens the app itself (owner, 10 Dec 2026).
    test.use({ isMobile: false, hasTouch: false });
    for (const size of LANDING) {
      test(`one-page screens do not scroll in the landing's ${size.width}x${size.height} phone page`, async ({ page, baseURL }) => {
        await page.setViewportSize(size);
        await page.emulateMedia({ reducedMotion: "reduce" });
        await page.context().addCookies([{ name: LOCALE_COOKIE, value: locale, url: baseURL! }]);
        // The landing keeps the app in its own language (public/landing/landing.js), saved here or read from the browser.
        await page.addInitScript(language => localStorage.setItem("salapi-lp-language", language), locale);
        await signedInCreate(page);
        const app = page.frameLocator('iframe[title="Interactive Salapi app preview"]');
        for (const route of ROUTES) {
          await open(page, app, route, locale, true);
          expect(await page.locator("iframe.live-app").evaluate(frame => frame.clientHeight)).toBe(size.height - 48);
          expect(await page.evaluate(() => document.scrollingElement!.scrollHeight - document.scrollingElement!.clientHeight),
            "the landing itself does not scroll").toBeLessThanOrEqual(0);
          await expect.poll(() => onePage(app), { message: `${locale} ${route.path}`, timeout: 10_000 }).toBe("ok");
        }
      });
    }
  });
}

// 24 Dec 2026: Continue on an unfinished step names the field instead of staying gray: that field is focused, its own line
// says what it needs, and nothing on the page moves.
for (const locale of LOCALES) {
  test(`Continue on an empty Create step 1 opens the first missing field in ${locale}`, async ({ page, baseURL }) => {
    await page.setViewportSize(SHORT);
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.context().addCookies([{ name: LOCALE_COOKIE, value: locale, url: baseURL! }]);
    await signedInCreate(page);
    await open(page, page, ROUTES[0], locale, false);
    const c = causeOrganizerCopy(locale), title = page.locator("#create-title"), story = page.locator("#create-story");
    await title.fill("");
    await story.fill("");
    const card = page.locator('#app-content section[data-step="1"]');
    const height = await card.evaluate(box => box.getBoundingClientRect().height);
    await expect(page.locator('#app-content [aria-invalid="true"]'), "an empty field is no error before Continue").toHaveCount(0);

    await page.locator(createCta).getByRole("button", { name: c("Continue"), exact: true }).click();
    await expect(title).toBeFocused();
    await expect(title).toHaveAttribute("aria-invalid", "true");
    await expect(title).toHaveAccessibleDescription(c("Use at least 3 characters."));
    await expect(story).toHaveAttribute("aria-invalid", "true");
    expect(await card.evaluate(box => box.getBoundingClientRect().height), "nothing moves").toBe(height);
    await expect.poll(() => onePage(page), { message: `${locale} /create with its errors` }).toBe("ok");

    await title.fill("Books for our reading room");
    await expect(title).not.toHaveAttribute("aria-invalid", "true");
  });
}

/** Opens a later step of Create, which is not one page, once its Continue can be pressed and its text is drawn. */
async function openStep(page: Page, baseURL: string, step: number, locale: Locale) {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.context().addCookies([{ name: LOCALE_COOKIE, value: locale, url: baseURL }]);
  await signedInCreate(page);
  await page.goto(`/create?step=${step}`, { waitUntil: "domcontentloaded", timeout: 45_000 });
  const next = page.getByRole("button", { name: causeOrganizerCopy(locale)("Continue"), exact: true });
  await expect(next).toBeEnabled({ timeout: 30_000 });
  await page.waitForLoadState("networkidle", { timeout: 10_000 }).catch(() => {});
  await page.evaluate(() => document.fonts.ready.then(() => undefined));
  return next;
}

// The error of step 2 takes a hint's place, and is a line shorter in Tagalog at 360 px: the choices under it jumped 24 px.
for (const locale of [...LOCALES, "id", "vi"] as Locale[]) {
  test(`Continue on an empty Create step 2 moves nothing in ${locale}`, async ({ page, baseURL }) => {
    await page.setViewportSize(SHORT);
    const next = await openStep(page, baseURL!, 2, locale), c = causeOrganizerCopy(locale);
    const choices = page.locator("#beneficiary-kinds"), first = choices.getByRole("radio").first();
    const places = () => page.locator('#app-content section[data-step="2"]').evaluate(card =>
      [...card.querySelectorAll("p, label, input, textarea, button")].map(part => part.getBoundingClientRect().top - card.getBoundingClientRect().top));
    await expect(choices).toHaveAccessibleDescription(c("The one the help goes to. It can be a person, an organization or a community."));
    const before = await places();
    await next.click();
    await expect(first).toBeFocused();
    await expect(choices).toHaveAttribute("aria-invalid", "true");
    await expect(choices).toHaveAccessibleDescription(c("Pick who the help goes to: a person, an organization or a community."));
    expect(await places(), "nothing moves when the error appears").toEqual(before);
    await expect(page.locator("#beneficiary-kinds-hint"), "an ink that can be read on the white card, not the orange").toHaveCSS("color", "rgb(146, 64, 14)");
    await first.click();
    await expect(choices).not.toHaveAttribute("aria-invalid", "true");
    expect(await places(), "nor when it goes").toEqual(before);
  });
}

// Continue scrolls the form alone. On a computer it also moved the web layout's clipped window 7 px, with no way back.
for (const [width, height, web] of [[1440, 900, true], [1280, 720, true], [390, 844, false]] as const) {
  test.describe(`Create at ${width}x${height}`, () => {
    test.use({ isMobile: !web, hasTouch: !web, viewport: { width, height } });
    test("Continue opens the wrong link in the middle and moves nothing around the form", async ({ page, baseURL }) => {
      if (web) await page.context().addCookies([{ name: "salapi_view", value: "web", url: baseURL! }]);
      const next = await openStep(page, baseURL!, 2, "en"), link = page.locator("#beneficiary-links"), heading = page.locator("#app-content h1").first();
      await page.locator("#beneficiary-kinds").getByRole("radio").first().click();
      await page.locator("#beneficiary-name").fill("Aling Nena");
      await page.locator("#beneficiary-location").fill("Cebu, PH");
      await link.fill("example.com");
      const top = (await heading.boundingBox())!.y;
      await next.click();
      await expect(link).toBeFocused();
      expect((await heading.boundingBox())!.y, "the screen's title stays where it is").toBe(top);
      const box = (await link.boundingBox())!;
      expect(box.y, "clear of the bars above").toBeGreaterThan(130);
      expect(box.y + box.height, "clear of the bar below").toBeLessThan((await next.boundingBox())!.y - 40);
    });
  });
}

test("Create marks a budget that misses its goal at a price, and the photo tile while photos are missing", async ({ page, baseURL }) => {
  await page.setViewportSize(SHORT);
  let next = await openStep(page, baseURL!, 4, "en");
  const cells = page.locator("#cause-budget-lines input");
  if (!(await cells.count())) await page.getByRole("button", { name: "Add item", exact: true }).click();
  for (const cell of await cells.all()) await cell.fill("");
  await page.locator("#cause-goal").fill("300");
  for (const [index, value] of ["Books", "10", "5"].entries()) await cells.nth(index).fill(value);
  await next.click();
  const price = cells.nth(2);
  await expect(price).toBeFocused();
  await expect(price).toHaveAttribute("aria-invalid", "true");
  await expect(price).toHaveAccessibleDescription(/\$250\.00 short of the \$300\.00 goal/);
  await expect(page.locator('#cause-budget-lines [aria-invalid="true"]'), "the name and the quantity are right").toHaveCount(1);
  await price.fill("30");
  await expect(price).not.toHaveAttribute("aria-invalid", "true");

  next = await openStep(page, baseURL!, 3, "en");
  const tile = page.locator("#cause-photo-add"), remove = page.locator('section[data-step="3"]').getByRole("button", { name: /^Remove / });
  while (await remove.count()) await remove.first().click();
  await expect(tile).not.toHaveCSS("border-top-color", "rgb(250, 115, 25)");
  await next.click();
  await expect(tile).toBeFocused();
  await expect(tile).toHaveCSS("border-top-color", "rgb(250, 115, 25)");
});

// Create's step 1 with a started draft to continue: the offer is a button in the 48 px title row, so it adds no height
// (owner decision 8, 10 Dec 2026); the title beside it wraps to two whole lines rather than end in an ellipsis or grow
// the row; a polite status reads the offer out; and it opens the draft's own step 1. A 320 px phone (Indonesian and
// Tagalog, the longest titles) is held too: there the title took three lines and the row grew to 72 px.
const DRAFT_CASES = [...LOCALES.flatMap(locale => PHONES.map(size => ({ locale, size }))),
  ...(["id", "tl"] as Locale[]).map(locale => ({ locale, size: { width: 320, height: 640 } }))];
for (const { locale, size } of DRAFT_CASES) {
  test(`Create step 1 with a draft to continue is one page at ${size.width}x${size.height} in ${locale}`, async ({ page, baseURL }) => {
    await page.setViewportSize(size);
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.context().addCookies([{ name: LOCALE_COOKIE, value: locale, url: baseURL! }]);
    await signedInCreate(page, UNFINISHED);
    await open(page, page, ROUTES[0], locale, false, true);
    const c = causeOrganizerCopy(locale);
    const header = page.locator("#app-content header");
    const offer = header.getByRole("button", { name: `${c("Continue draft")}: ${UNFINISHED.title}`, exact: true });
    await expect(offer).toBeVisible();
    await expect.poll(() => onePage(page), { message: `${locale} /create with a draft` }).toBe("ok");
    expect(await header.evaluate(row => row.getBoundingClientRect().height), "the offer adds no height").toBe(48);
    expect((await offer.boundingBox())!.height, "a 44 px target").toBeGreaterThanOrEqual(44);
    const title = header.getByRole("heading", { level: 1 });
    // Whole: unclamped, it takes at most the row's two 24 px lines and is cut nowhere (the clamp only guards the row).
    const whole = await title.evaluate(h1 => {
      const kept = h1.style.cssText;
      h1.style.display = "block";
      h1.style.webkitLineClamp = "none";
      const result = { height: h1.getBoundingClientRect().height, cut: h1.scrollWidth > h1.clientWidth };
      h1.style.cssText = kept;
      return result;
    });
    expect(whole.height, "the screen title takes two lines at most").toBeLessThanOrEqual(48);
    expect(whole.cut, "the screen title is whole beside the offer").toBe(false);
    await expect(page.getByRole("status").filter({ hasText: UNFINISHED.title })).toHaveText(
      c("You have an unfinished cause, “{title}”.", { title: UNFINISHED.title }));
    // Read out once: typing withdraws the offer, and emptying the field brings the button back without reading it again.
    await page.locator("#create-title").fill("a");
    await expect(offer).toHaveCount(0);
    await page.locator("#create-title").fill("");
    await expect(offer).toBeVisible();
    await expect(page.getByRole("status").filter({ hasText: UNFINISHED.title })).toHaveCount(0);
    await offer.click();
    await page.waitForURL(`**/create?draft=${UNFINISHED.draftId}&step=1`);
  });
}

// A signed-in sender's recent people (up to 5 rows of 60 px, read after the first paint) grow past a short phone, as
// in the source (Send46 lists every recent), so Send's form drops the mark while it lists anyone, as Invite does once
// friends join: the mark promises no scroll only where this spec holds it. The CI server has no session, so the
// sender's username (a Server Action) is answered here; nothing else is mocked.
test("Send with recent people is not marked one page", async ({ page }) => {
  const manifest = process.env.E2E_SERVER_ACTION_MANIFEST
    ?? [".next/server/server-reference-manifest.json", ".next/dev/server/server-reference-manifest.json"].find(file => existsSync(file))!;
  const names = new Map(Object.entries(JSON.parse(readFileSync(manifest, "utf8")).node as Record<string, { exportedName: string }>)
    .map(([id, value]) => [id, value.exportedName]));
  await page.setViewportSize(SHORT);
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.addInitScript(() => localStorage.setItem("salapi:recent-send-recipients:v1:rina_p", JSON.stringify(["imam", "maria_s", "jamal_r"])));
  await page.route("**/*", route => {
    const request = route.request();
    if (request.method() !== "POST" || names.get(request.headers()["next-action"] ?? "") !== "myHandle") return route.fallback();
    return route.fulfill({ contentType: "text/x-component", body: `0:{"a":"$@1","f":"","i":false}\n1:"rina_p"\n` });
  });
  await page.goto("/send", { waitUntil: "domcontentloaded", timeout: 45_000 });
  await expect(page.getByRole("group", { name: "Recent recipients" }).getByRole("button", { name: "@imam", exact: true })).toBeVisible({ timeout: 30_000 });
  await expect(page.locator("#app-content [data-send-screen]")).not.toHaveAttribute("data-one-page");
});

// A gift's Donate and Thank you are one page too (owner decision 12 Dec 2026, after an Android Chrome at 412x780 scrolled
// both; since K2, 19 Dec 2026, Donate is the one screen before Thank you). They are reached on the USDC harness cause
// (`/donate/v3-90001`) with its Server Actions answered here, so nothing is signed or sent. The harness has no cover
// photo, so the card's photo on Thank you takes its full height.
const GIFT_PHONES = [...PHONES, { width: 375, height: 667 }, { width: 412, height: 780 }, { width: 412, height: 805 }];
const GIFT_CASES = [...LOCALES.flatMap(locale => GIFT_PHONES.map(size => ({ locale, size }))),
  ...(["id", "vi"] as Locale[]).flatMap(locale => [SHORT, { width: 360, height: 800 }, { width: 390, height: 844 }, { width: 412, height: 780 }].map(size => ({ locale, size })))];
const giftHash = "d".repeat(64);
const giftReceipt = { campaignId: "90001", action: "donate", transactionHash: giftHash, amountUsd: "70.00", asset: "USDC", grossStroops: "700000000",
  vaultFeeStroops: "7000000", salapiFeeStroops: "7000000", organizerFeeStroops: "35000000", netStroops: "651000000" };
const GIFT_ANSWERS: Record<string, unknown> = {
  causeV1SignedInState: { ok: true, available: true, signedIn: true },
  causeV2ReadPendingOperation: { ok: true, pending: null },
  causeV2CancelDonation: { ok: true },
  myHandle: "rina_p",
  organizerTipsAvailable: true,
  causeV2PrepareDonation: { ok: true, intentId: "intent-one-page", campaignId: "90001", routeId: "v3-90001",
    contractId: "CAZTGMZTGMZTGMZTGMZTGMZTGMZTGMZTGMZTGMZTGMZTGMZTGMZTGGJH", title: "Harness cause for flow navigation", asset: "USDC",
    // The harness cause's 5% organizer fee, split as the contract does (Donate refuses a prepared gift that differs).
    amountUsd: "70.00", amountStroops: "700000000", netStroops: "651000000", vaultFeeStroops: "7000000", salapiFeeStroops: "7000000",
    organizerFeeStroops: "35000000", feeStroops: "100000", expiresAt: new Date(Date.now() + 3_600_000).toISOString() },
  causeV2ConfirmDonation: { ok: true, ...giftReceipt, title: "Harness cause for flow navigation", transactionLink: "", hash: giftHash, link: "" },
  causeV2CheckOperation: { ok: true, routeId: "v3-90001", hash: giftHash, link: "", receipt: giftReceipt },
};

/** Answers the gift's Server Actions and the price read, in `locale`, with the harness wallet holding 70 USDC. */
async function answerGift(page: Page, baseURL: string, locale: Locale, answers: Record<string, unknown> = GIFT_ANSWERS) {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.context().addCookies([{ name: LOCALE_COOKIE, value: locale, url: baseURL },
    { name: "salapi_e2e_balance", value: "1000000000", url: baseURL }, { name: "salapi_e2e_usdc", value: "700000000", url: baseURL }]);
  await page.route("**/api/market-prices", route => route.fulfill({ json: { status: "unavailable", source: "CoinGecko", reason: "provider-unavailable" } }));
  await page.route("**/*", route => {
    const request = route.request();
    if (request.method() !== "POST" || !request.headers()["next-action"]) return route.fallback();
    // Read per request: a development server adds each action to the manifest when its route first compiles.
    const manifest = process.env.E2E_SERVER_ACTION_MANIFEST
      ?? [".next/server/server-reference-manifest.json", ".next/dev/server/server-reference-manifest.json"].find(file => existsSync(file))!;
    const name = (JSON.parse(readFileSync(manifest, "utf8")).node as Record<string, { exportedName: string }>)[request.headers()["next-action"]]?.exportedName ?? "";
    const result = Object.hasOwn(answers, name) ? answers[name] : { ok: false, error: `Unexpected Server Action ${name}` };
    return route.fulfill({ contentType: "text/x-component", body: `0:{"a":"$@1","f":"","i":false}\n1:${JSON.stringify(result)}\n` });
  });
}

/** Gives $70 on the opened Donate screen and holds Donate (named and anonymous) and Thank you to one page. */
async function giveOnePage(scope: Scope, locale: Locale) {
  // Typed again until the form has hydrated and read the harness wallet, which enables Donate.
  await expect(async () => {
    await scope.getByTestId("cause-v2-donation-amount").fill("70");
    await expect(scope.getByTestId("cause-v2-confirm-donation")).toBeEnabled({ timeout: 1_000 });
  }).toPass({ timeout: 30_000 });
  await expect(scope.getByTestId("cause-v2-show-username").getByRole("checkbox")).toBeEnabled({ timeout: 30_000 });
  await expect.poll(() => scope.locator("body").evaluate(async () => { await document.fonts.ready; return true; })).toBe(true);
  await expect.poll(() => onePage(scope), { message: `${locale} Donate`, timeout: 10_000 }).toBe("ok");
  await scope.getByTestId("cause-v2-show-username").getByRole("checkbox").check();
  await expect.poll(() => onePage(scope), { message: `${locale} Donate, anonymous`, timeout: 10_000 }).toBe("ok");

  await readyDonate(scope).click();
  await expect(scope.getByTestId("cause-v2-donation-done")).toBeVisible({ timeout: 30_000 });
  await scope.locator("#app-content [data-bare]").evaluate(photo => photo.removeAttribute("data-bare"));
  await expect.poll(() => onePage(scope), { message: `${locale} Thank you`, timeout: 10_000 }).toBe("ok");
}

for (const { locale, size } of GIFT_CASES) {
  test(`a gift's Donate and Thank you do not scroll at ${size.width}x${size.height} in ${locale}`, async ({ page, baseURL }) => {
    await page.setViewportSize(size);
    await answerGift(page, baseURL!, locale);
    await page.goto("/donate/v3-90001", { waitUntil: "domcontentloaded", timeout: 45_000 });
    await giveOnePage(page, locale);
  });
}

// Thank you with a tip on a short phone (25 Dec 2026): the reason a tip was refused scrolled it by up to 68 px with its end
// under the bar, and a 32-character name ran off both sides. Given anonymously there is one line more: up to 86 px.
const REFUSED = { ok: false, error: "Network fees were running low when this was submitted. Nothing was moved. Contact Salapi support." };
const EARLIER = { ok: false, pending: true, hash: "e".repeat(64), receiptId: "33333333-3333-4333-8333-333333333333", error: "An earlier transfer is still being checked. Nothing new was sent." };
const SENT = { ok: true, intentId: "tip-one-page", asset: "USDC", amountUnits: "10000000", recipient: "GACDLQK73IU467WJDG62L56OPU7G7MW5O6YFJDMKOX44GTSVEKI5BMCY", showUsername: true, sender: "GDONOR" };
for (const [what, handle, tip, anonymous = false] of [
  ["a refused tip's whole reason", "rina_prasetya", REFUSED],
  ["a 32-character name and a sent tip", "maria_clara_delacruz_santos_2026", SENT],
  ["an anonymous gift and a sent tip", "rina_prasetya", SENT, true],
  ["an anonymous gift, a 32-character name and a refused tip", "maria_clara_delacruz_santos_2026", REFUSED, true],
  ["an anonymous gift, a 32-character name and an earlier tip to check", "maria_clara_delacruz_santos_2026", EARLIER, true],
] as [string, string, typeof REFUSED | typeof SENT | typeof EARLIER, boolean?][]) test(`Thank you fits a short phone with ${what}`, async ({ page, baseURL }) => {
  test.setTimeout(120_000);
  for (const locale of [...LOCALES, "id", "vi"] as Locale[]) {
    await page.unrouteAll({ behavior: "ignoreErrors" });
    await answerGift(page, baseURL!, locale, { ...GIFT_ANSWERS, myHandle: handle, prepareOrganizerTip: tip,
      checkSubmittedOrganizerTip: { ok: false, expired: true, error: "This transaction expired before it reached Testnet. Nothing was sent." },
      confirmOrganizerTip: { ok: true, hash: "e".repeat(64), tipId: "tip-one-page", routed: true } });
    await page.context().addCookies([{ name: "salapi_e2e_usdc", value: "800000000", url: baseURL! }]);
    await page.setViewportSize(SHORT);
    await page.goto("/donate/v3-90001", { waitUntil: "domcontentloaded", timeout: 45_000 });
    // The tip first: its button works once the form is live, so the amount typed after it stays.
    await page.getByTestId("cause-v2-tip-pill").click();
    await page.getByTestId("cause-v2-tip-amount").fill("1");
    await page.getByTestId("cause-v2-tip-add").click();
    await expect(page.getByTestId("cause-v2-tip-add")).toHaveCount(0);
    await page.getByTestId("cause-v2-donation-amount").fill("70");
    if (anonymous) await page.getByTestId("cause-v2-show-username").getByRole("checkbox").check();
    await readyDonate(page).click();
    const line = page.getByTestId("cause-v2-tip-status");
    const states = tip.ok ? ["sent"] : "receiptId" in tip ? ["earlier", "failed"] : ["failed"];
    await expect(line).toHaveAttribute("data-state", states[0], { timeout: 30_000 });
    if (anonymous) await expect(page.getByTestId("cause-v2-anon-badge")).toBeVisible();
    // A cause with a photo is the taller case (the harness cause has none).
    await page.locator("#app-content [data-bare]").evaluate(photo => photo.removeAttribute("data-bare"));
    for (const state of states) for (const size of [SHORT, { width: 375, height: 667 }, { width: 360, height: 740 }, { width: 390, height: 844 }]) {
      // Once it is checked, the earlier tip says how it went, in the longest words.
      if (state !== await line.getAttribute("data-state")) await page.locator("[data-ready] > [data-testid=cause-v2-tip-check]").click();
      await expect(line).toHaveAttribute("data-state", state);
      await page.setViewportSize(size);
      await expect.poll(() => onePage(page), { message: `${locale} ${state} ${size.width}x${size.height}`, timeout: 10_000 }).toBe("ok");
      // Whole and unclipped: the reason ends inside its card, the name inside the screen.
      expect(await line.evaluate(card => Math.max(...[...card.querySelectorAll("strong, small, button")].map(part => part.getBoundingClientRect().bottom)) <= card.getBoundingClientRect().bottom)).toBe(true);
      expect(await page.locator("#app-content h2").evaluate(title => { const text = document.createRange(); text.selectNodeContents(title); const box = text.getBoundingClientRect(); return box.left >= 0 && box.right <= innerWidth; }), `${locale} name at ${size.width}`).toBe(true);
    }
    // An earlier tip still to be checked is remembered in this tab: the next language starts afresh.
    await page.evaluate(() => sessionStorage.clear());
  }
});

// Send says it under its amount as well, with Add money, and scrolled a 360 x 640 phone and a short computer window (25 Dec 2026).
for (const web of [false, true]) test.describe(web ? "on a computer" : "on a phone", () => {
  if (web) test.use({ isMobile: false, hasTouch: false });
  test("Send does not scroll over the balance", async ({ page, baseURL }) => {
    const sizes = web ? [{ width: 1280, height: 720 }, { width: 1366, height: 768 }, { width: 1280, height: 800 }] : [SHORT, { width: 360, height: 664 }, { width: 375, height: 667 }, { width: 390, height: 844 }];
    // Typed in rupiah there is one more line, what it makes in dollars.
    for (const rupiah of [false, true]) for (const locale of [...LOCALES, "id", "vi"] as Locale[]) {
      await page.unrouteAll({ behavior: "ignoreErrors" });
      await answerGift(page, baseURL!, locale, { myHandle: "rina_p", unresolvedSendReceipt: { ok: true, receipt: null } });
      const now = Math.floor(Date.now() / 1000);
      if (rupiah) await page.route("**/api/market-prices*", route => route.fulfill({ json: { status: "fresh", source: "CoinGecko", fetchedAt: now, assets: {
        xlm: { prices: { usd: 0.2, php: 11, idr: 3200, vnd: 5200 }, updatedAt: now }, usdc: { prices: { usd: 1, php: 61, idr: 17_820, vnd: 26_300 }, updatedAt: now } } } }));
      await page.context().addCookies([["salapi_e2e_phase", "default"], ["salapi_e2e_usdc", "15000000"], ["salapi_view", web ? "web" : "phone"], ["salapi_currency", rupiah ? "id" : "en"]].map(([name, value]) => ({ name, value, url: baseURL! })));
      await page.setViewportSize(sizes[0]);
      await page.goto("/send", { waitUntil: "domcontentloaded", timeout: 45_000 });
      const shortfall = page.locator('#app-content [data-shortfall="balance"]');
      await expect(async () => {
        await page.locator("#send-amount").fill(rupiah ? "90000" : "5");
        await expect(shortfall).toContainText(rupiah ? "Rp" : "$1.50", { timeout: 1_000 });
      }).toPass({ timeout: 30_000 });
      await expect(page.locator('#app-content [data-shortfall="balance"] + span button')).toBeVisible();
      for (const size of sizes) {
        await page.setViewportSize(size);
        await expect.poll(() => page.locator("#app-content").evaluate(main => main.scrollHeight - main.clientHeight), { message: `${locale} ${size.width}x${size.height}${rupiah ? " in rupiah" : ""}`, timeout: 10_000 }).toBe(0);
      }
    }
  });
});

// 25 Dec 2026: with no money to send, the card that says so scrolled Send 62 px on a 360 x 640 phone.
test("Send does not scroll with an empty wallet or under $1", async ({ page, baseURL }) => {
  test.setTimeout(90_000);
  for (const locale of [...LOCALES, "id", "vi"] as Locale[]) for (const units of ["0", "5000000"]) {
    await page.unrouteAll({ behavior: "ignoreErrors" });
    await answerGift(page, baseURL!, locale, { myHandle: "rina_p", unresolvedSendReceipt: { ok: true, receipt: null } });
    await page.context().addCookies([["salapi_e2e_phase", "default"], ["salapi_e2e_usdc", units]].map(([name, value]) => ({ name, value, url: baseURL! })));
    await page.setViewportSize(SHORT);
    await page.goto("/send", { waitUntil: "domcontentloaded", timeout: 45_000 });
    await expect(page.locator("#app-content [data-send-screen] section h2")).toBeVisible({ timeout: 20_000 });
    for (const size of [SHORT, { width: 375, height: 667 }, PHONES[2]]) {
      await page.setViewportSize(size);
      await expect.poll(() => onePage(page), { message: `${locale} ${units} at ${size.width}x${size.height}` }).toBe("ok");
    }
  }
});

// An amount that does not fit says so under the figure, and that line, "Add money" under it and all, is part of the page:
// "over your balance" takes two lines from $100.00 up, and scrolled a 360 x 640 phone (22 Dec 2026). A tall phone draws the
// roomier sizes and scrolled as well, most at the first height that does (360 x 788, 390 x 764). No username is the longer text.
const ROOMY = { width: 360, height: 740 };
const ERROR_SIZES = [...PHONES, { width: 390, height: 664 }, { width: 360, height: 704 }, { width: 320, height: 712 }, ROOMY, { width: 390, height: 764 }, { width: 360, height: 788 }];
for (const locale of [...LOCALES, "id", "vi"] as Locale[]) {
  test(`Donate does not scroll over the balance or under $1 in ${locale}`, async ({ page, baseURL }) => {
    await page.setViewportSize(SHORT);
    await answerGift(page, baseURL!, locale, { ...GIFT_ANSWERS, myHandle: null });
    await page.context().addCookies([{ name: "salapi_e2e_usdc", value: "50000000000", url: baseURL! }]);
    await page.goto("/donate/v3-90001", { waitUntil: "domcontentloaded", timeout: 45_000 });
    const amount = page.getByTestId("cause-v2-donation-amount"), shortfall = page.locator('[data-shortfall="balance"]');
    await expect(async () => {
      await amount.fill("8250.50");
      await expect(shortfall).toContainText("$5,000.00", { timeout: 1_000 });
    }).toPass({ timeout: 30_000 });
    await expect(page.getByTestId("cause-v2-claim-username")).toBeVisible({ timeout: 30_000 });
    await expect(page.getByTestId("cause-v2-tip-pill")).toBeEnabled({ timeout: 30_000 });
    await page.evaluate(() => document.fonts.ready.then(() => undefined));
    const addMoney = page.locator('[data-shortfall="balance"] + button');
    for (const size of ERROR_SIZES) {
      await page.setViewportSize(size);
      await expect.poll(() => onePage(page), { message: `${locale} over the balance at ${size.width}x${size.height}`, timeout: 10_000 }).toBe("ok");
      expect((await addMoney.boundingBox())!.height, "Add money is a 24 px target").toBeGreaterThanOrEqual(24);
      await expect(shortfall, "smaller only where it would scroll").toHaveCSS("font-size", size === ROOMY ? "14px" : "13px");
    }
    await amount.fill("0.5");
    await expect(shortfall).toHaveCount(0);
    for (const size of ERROR_SIZES) {
      await page.setViewportSize(size);
      await expect.poll(() => onePage(page), { message: `${locale} under $1 at ${size.width}x${size.height}`, timeout: 10_000 }).toBe("ok");
    }
  });
}

// A computer draws the app in a handset: its own at 640 px or wider (790 px under its status bar), and the landing's
// "Try the App" one, an iframe that is 390x844 to its media queries with the app's 56 px status bar inside (788 px).
for (const locale of LOCALES) {
  test.describe(`a gift on a computer in ${locale}`, () => {
    test.use({ isMobile: false, hasTouch: false, viewport: { width: 1280, height: 960 } });
    test("in the app's handset", async ({ page, baseURL }) => {
      await answerGift(page, baseURL!, locale);
      await page.goto("/donate/v3-90001", { waitUntil: "domcontentloaded", timeout: 45_000 });
      await giveOnePage(page, locale);
    });
    test("in the landing's handset", async ({ page, baseURL }) => {
      await answerGift(page, baseURL!, locale);
      await page.addInitScript(language => localStorage.setItem("salapi-lp-language", language), locale);
      await page.goto("/landing?view=app#/donate/v3-90001", { waitUntil: "domcontentloaded", timeout: 45_000 });
      const app = page.frameLocator('iframe[title="Interactive Salapi app preview"]');
      await expect.poll(() => app.locator("#app-content").evaluate(main => main.clientHeight).catch(() => 0), { timeout: 30_000 }).toBe(788);
      await giveOnePage(app, locale);
    });
  });
}

// The web version's Donate on a computer (Ariq, 22 Dec 2026, "Dua sisi dengan foto"): the cause on the left, the form on
// the right with its bar right under it, one page in every laptop's window. Sending and Thank you keep the phone column.
test.describe("a gift in the web version's two sides", () => {
  test.use({ isMobile: false, hasTouch: false });
  for (const [locale, width, height] of [["en", 1440, 900], ["en", 1280, 600], ["tl", 1024, 768], ["tl", 1280, 600], ["id", 1366, 650], ["vi", 1280, 600]] as const) {
    test(`Donate does not scroll at ${width}x${height} in ${locale}`, async ({ page, baseURL }) => {
      await page.setViewportSize({ width, height });
      await answerGift(page, baseURL!, locale);
      await page.context().addCookies([{ name: "salapi_view", value: "web", url: baseURL! }]);
      await page.goto("/donate/v3-90001?amount=5", { waitUntil: "domcontentloaded", timeout: 45_000 });
      const confirm = page.getByTestId("cause-v2-confirm-donation"), side = page.getByTestId("web-donate-cause");
      await expect(confirm).toBeEnabled({ timeout: 30_000 });
      await expect(side.getByRole("heading", { name: "Harness cause for flow navigation" })).toBeVisible();
      const [cause, bar, last] = await Promise.all([side, page.locator("[data-web-donate] [data-pay]"), page.getByTestId("cause-v2-show-username")].map(part => part.boundingBox()));
      expect(cause).toMatchObject({ x: 0, y: 0, height });
      expect(bar!.x, "the bar is in the form's column").toBeGreaterThan(cause!.width);
      expect(Math.round(bar!.y - (last!.y + last!.height)), "right under the form").toBeLessThanOrEqual(12);
      await expect.poll(() => onePage(page), { timeout: 10_000 }).toBe("ok");
      // Over the balance the card says so and offers Add money.
      await page.getByTestId("cause-v2-donation-amount").fill("90");
      await expect(page.locator("[data-shortfall]")).toBeVisible();
      await expect.poll(() => onePage(page), { message: "over the balance", timeout: 10_000 }).toBe("ok");
      // Under a dollar the card asks for more.
      await page.getByTestId("cause-v2-donation-amount").fill("0.5");
      await expect(page.getByText(/\$1/).first()).toBeAttached();
      await expect.poll(() => onePage(page), { message: "under a dollar", timeout: 10_000 }).toBe("ok");

      await page.getByTestId("cause-v2-donation-amount").fill("70");
      await readyDonate(page).click();
      await expect(page.getByTestId("cause-v2-donation-done")).toBeVisible({ timeout: 30_000 });
      await expect(side).toHaveCount(0);
      expect((await page.locator(".sl-app-frame").boundingBox())!.width, "Thank you is the phone column").toBe(480);
    });
  }
});

test("Create tells a wallet that cannot run a cause so, and leads to the causes instead of trying again", async ({ page, baseURL }) => {
  await page.setViewportSize(SHORT);
  await page.route(url => url.pathname === "/create", route => route.request().method() === "POST" && route.request().headers()["next-action"]
    ? route.fulfill({ contentType: "text/x-component", body: `0:{"a":"$@1","f":"","i":false}\n1:${JSON.stringify({ session: { ok: false, error: OWN_KEY_ONLY }, latest: null, created: null, unfinished: null })}\n` })
    : route.continue());
  for (const locale of [...LOCALES, "id", "vi"] as Locale[]) {
    const c = causeOrganizerCopy(locale);
    await page.context().addCookies([{ name: LOCALE_COOKIE, value: locale, url: baseURL! }]);
    await page.goto("/create", { waitUntil: "domcontentloaded", timeout: 45_000 });
    await expect(page.locator("#app-content").getByText(c(OWN_KEY_ONLY))).toBeVisible({ timeout: 30_000 });
    await expect(page.locator("#app-content").getByRole("button", { name: c("Try again") })).toHaveCount(0);
    await page.locator("#app-content").getByRole("button", { name: c("Browse causes") }).click();
    await expect(page).toHaveURL(/\/causes$/);
  }
});
