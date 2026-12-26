import { existsSync, readFileSync } from "node:fs";
import { test, expect, type Page } from "@playwright/test";
import { causeCopy } from "../lib/i18n/cause-v42";
import { feeStoryCopy } from "../lib/i18n/fee-stories";
import { organizerTipCopy } from "../lib/i18n/organizer-tip";
import { moneyMessage } from "../lib/i18n/revamp-money";
import type { Locale } from "../lib/i18n/config";
import { readyBar, tapThrough } from "./helpers";

// The organizer Tip flow on the real /organizer/<handle>/tip route, against the harness organizer
// (lib/server/e2eHarness.ts harnessTipOrganizer). Every Server Action is intercepted: nothing moves on Testnet.
const handle = "e2e_tip_organizer";
const organizer = "GAOSAZ6EU2JPRNIEU4J24J4EDYVJ5RCS4QRQVE4TEUW4AUEUFMQW45AX";
const tipper = "GAKZLTZFGSSM372XUKW2ZIJ5GSHVVIW5BYZIKIXRW2BW4MM6TUI5536Y";
const intentId = "11111111-1111-4111-8111-111111111111";
const hash = "cd".repeat(32);
const link = `https://stellar.expert/explorer/testnet/tx/${hash}`;
const base = process.env.E2E_BASE_URL ?? "http://localhost:4747";
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aE1cAAAAASUVORK5CYII=", "base64");

function actionNames() {
  const path = process.env.E2E_SERVER_ACTION_MANIFEST
    ?? [".next/server/server-reference-manifest.json", ".next/dev/server/server-reference-manifest.json"].find(existsSync)!;
  const manifest = JSON.parse(readFileSync(path, "utf8"));
  return new Map(Object.entries(manifest.node as Record<string, { exportedName: string }>).map(([id, value]) => [id, value.exportedName]));
}

async function fixture(page: Page, options: { mine?: string | null; locale?: string; theme?: string;
  /** $100 of USDC, or these units ("none": USDC is not turned on). */ usdc?: boolean | string;
  /** Each Review's own id, or null when it cannot be prepared (the 2 minute refresh). */
  prepareId?: () => string | null;
  /** What a Review that cannot be prepared says. */ refusal?: string;
  /** An earlier tip to this organizer whose result nobody knows. */ held?: { hash: string; receiptId: string };
  /** What Check submitted tip answers. */ check?: Record<string, unknown> } = {}) {
  const mine = options.mine === undefined ? "reader" : options.mine;
  const calls = { prepare: [] as unknown[][], confirm: [] as unknown[][], check: [] as unknown[][], cancel: 0, unexpected: [] as string[] };
  let hydrated!: () => void;
  const hydration = new Promise<void>(resolve => { hydrated = resolve; });
  await page.context().addCookies([
    { name: "salapi_e2e_balance", value: "5000000000", url: base },
    ...(options.locale ? [{ name: "salapi_locale", value: options.locale, url: base }] : []),
    ...(options.theme ? [{ name: "salapi-theme", value: options.theme, url: base }] : []),
    // USDC default (Production since 7 Dec 2026), with $100 of USDC: a tip then goes through the tip router.
    ...(options.usdc ? [{ name: "salapi_e2e_phase", value: "default", url: base }, { name: "salapi_e2e_usdc", value: options.usdc === true ? "1000000000" : options.usdc, url: base }] : []),
  ]);
  await page.route("**/*", async route => {
    const request = route.request();
    const url = new URL(request.url());
    if (url.pathname === "/api/market-prices") {
      const fetchedAt = Math.floor(Date.now() / 1000);
      return route.fulfill({ json: { status: "fresh", source: "CoinGecko", fetchedAt, assets: {
        xlm: { prices: { usd: 0.25, php: 14.5, idr: 4000, vnd: 6375 }, updatedAt: fetchedAt },
        usdc: { prices: { usd: 1, php: 58, idr: 16000, vnd: 25500 }, updatedAt: fetchedAt },
      } } });
    }
    if (url.pathname === "/api/account/photo") return route.fulfill({ json: { ok: true, profile: {
      ownerId: "22222222-2222-4222-8222-222222222222", email: "reader@example.com", photoUrl: "https://lh3.googleusercontent.com/a/me", googlePhotoUrl: null, source: "custom" } } });
    if (url.pathname === "/api/public/account-photos") {
      const wallets = (url.searchParams.get("wallets") ?? "").split(",");
      return route.fulfill({ json: { ok: true, photos: Object.fromEntries(wallets.map(wallet => [wallet, `/api/public/account-photo/${wallet}?v=AAAAAAAAAAAAAAAA`])) } });
    }
    if (url.pathname.startsWith("/api/public/account-photo/")) return route.fulfill({ contentType: "image/png", body: PNG });
    if (request.method() !== "POST" || !request.headers()["next-action"]) return route.continue();
    const name = actionNames().get(request.headers()["next-action"]);
    const args = JSON.parse(request.postData() ?? "[]");
    let result: unknown = null;
    if (name === "myHandle") { result = mine; hydrated(); }
    else if (name === "prepareOrganizerTip") {
      calls.prepare.push(args);
      const usdc = typeof args[1] === "object" && args[1]?.asset === "USDC";
      const id = options.prepareId ? options.prepareId() : intentId;
      result = options.held ? { ok: false, pending: true, ...options.held, error: "An earlier transfer is still being checked. Nothing new was sent." } : id === null ? { ok: false, error: options.refusal ?? "The network is busy. Try again." } : { ok: true, intentId: id, sender: tipper, username: args[0], recipient: args[2], feeStroops: "100",
        expiresAt: "2099-01-01T00:00:00.000Z", showUsername: args[3] === true && !!mine,
        ...(usdc ? { asset: "USDC", amountUnits: "50000000", routed: true } : { amountStroops: args[1] }) };
    } else if (name === "confirmOrganizerTip") {
      calls.confirm.push(args);
      result = args[1] === "USDC" ? { ok: true, asset: "USDC", to: organizer, hash, link, amountUnits: "50000000", tipId: intentId, routed: true }
        : { ok: true, to: organizer, hash, link, amountStroops: "200000000", tipId: intentId };
    } else if (name === "checkSubmittedOrganizerTip" && options.check) { calls.check.push(args); result = options.check; }
    else if (name === "cancelUsernameSend") { calls.cancel++; result = { ok: true }; }
    else { calls.unexpected.push(name ?? "unknown"); result = { ok: false, error: `Unexpected Server Action ${name}` }; }
    return route.fulfill({ contentType: "text/x-component", body: `0:{"a":"$@1","f":"","i":false}\n1:${JSON.stringify(result)}\n` });
  });
  return { calls, hydration };
}

/** Text that does not fit its box (a clipped header, a label wider than its button). */
const clipped = (page: Page) => page.evaluate(() => Array.from(document.querySelectorAll<HTMLElement>("h1, button, a"))
  // Text that runs past its box; an icon-only button (Review's i, its hit area drawn past it by ::after) has no text to clip.
  .filter(element => element.checkVisibility() && !!element.textContent?.trim() && element.scrollWidth > element.clientWidth + 1 && !element.closest("[data-copy-row], article"))
  .map(element => element.textContent?.trim()));
/** What the shell scrolls beyond the phone, in px (0 when the screen fits). */
/** Thank you's entrance has finished, so what is measured and pictured is the settled screen. The success mark repeats
 *  (owner request, 13 Dec 2026), so its endless animations are not waited for. */
const settled = (page: Page) => page.locator("[data-tip-screen=\"done\"]").evaluate(element =>
  Promise.all(element.getAnimations({ subtree: true }).filter(animation => animation.effect?.getComputedTiming().iterations !== Infinity)
    .map(animation => animation.finished.catch(() => undefined))));
/** Review is one page (owner rule): px between its last line and the top of the pinned Confirm bar. */
const roomAboveBar = (page: Page) => page.getByTestId("tip-review").evaluate(review => {
  const bar = document.querySelector("[data-wallet-cta]")!.getBoundingClientRect().top;
  const last = Math.max(...Array.from(review.children).map(child => child.getBoundingClientRect().bottom));
  return Math.round(bar - last);
});
const extraScroll = (page: Page) => page.locator("#app-content").evaluate(main => main.scrollHeight - main.clientHeight);

async function openTip(page: Page, options: Parameters<typeof fixture>[1] = {}) {
  await page.setViewportSize({ width: 393, height: 852 }); // iPhone 15
  const f = await fixture(page, options);
  await page.goto(`/organizer/${handle}/tip`, { waitUntil: "domcontentloaded" });
  await f.hydration;
  await page.evaluate(() => document.fonts.ready);
  return { ...f, main: page.locator("#app-content"), c: organizerTipCopy((options.locale ?? "en") as Locale) };
}

test("a tip runs amount, review, receipt and back to the profile with no tab bar behind its pinned buttons", async ({ page }, testInfo) => {
  const { main, calls, c } = await openTip(page);
  // Owner report (5 Dec 2026): the tab bar ("+ Cause" and a tab) showed around the pinned "Review tip".
  await expect(page.locator(".sl-tabbar")).toHaveCount(0);
  await expect(main.getByRole("heading", { level: 1, name: "Tip", exact: true })).toBeVisible();
  // Send's amount row (PR #214): a tap anywhere on "$ 0" focuses the field, with no focus box.
  const field = main.locator("#tip-amount");
  const row = page.locator("[data-amount-tap]").filter({ has: page.locator("#tip-amount") });
  const box = (await row.boundingBox())!, digits = (await field.boundingBox())!;
  const x = Math.min(box.x + box.width - 8, digits.x + digits.width + 60);
  expect(x).toBeGreaterThan(digits.x + digits.width);
  await page.mouse.click(x, box.y + box.height / 2);
  await expect(field).toBeFocused();
  expect(await field.evaluate(element => getComputedStyle(element).outlineStyle)).toBe("none");
  await page.keyboard.type("5");
  await expect(field).toHaveValue("5");
  expect(await extraScroll(page)).toBe(0);
  await page.screenshot({ path: testInfo.outputPath("tip-amount-393.png") });

  await page.getByRole("button", { name: "Review tip", exact: true }).click();
  const review = page.getByTestId("tip-review");
  await expect(review).toBeVisible();
  await expect(page.locator(".sl-tabbar")).toHaveCount(0);
  // Donate's Review split (owner check, 13 Dec 2026): From your Salapi balance; To the organizer, with their photo, who
  // gets an XLM tip whole; a free platform fee with no i; the XLM sent in the line under them.
  await expect(review.locator("[data-account-avatar]")).toHaveCount(1);
  await expect(review).toContainText("Salapi balance");
  await expect(review.locator('[data-tip-row="organizer"]')).toContainText(`@${handle}`);
  await expect(review.locator('[data-tip-row="organizer"]')).toContainText("100%");
  await expect(review.locator(`img[src*="/api/public/account-photo/${organizer}"]`)).toHaveCount(1);
  await expect(review.locator('[data-tip-row="platform"]')).toContainText("Free");
  await expect(review.locator('[data-tip-row="platform"] button')).toHaveCount(0);
  await expect(review).toContainText("You send 20.0000000 XLM on Stellar Testnet.");
  expect(await extraScroll(page)).toBe(0);
  expect(await roomAboveBar(page)).toBeGreaterThanOrEqual(8);
  // "Tip anonymously" starts unticked, so the tipper is named (owner decision, 7 Dec 2026).
  expect(calls.prepare).toEqual([[handle, "200000000", organizer, true]]);
  await expect(review.getByRole("checkbox", { name: "Tip anonymously" })).not.toBeChecked();
  await page.screenshot({ path: testInfo.outputPath("tip-review-393.png") });
  // Back out of the review (its header's Back): the saved review is cancelled and the amount kept.
  await review.getByRole("button", { name: "Back", exact: true }).click();
  await expect(review).toHaveCount(0);
  await expect.poll(() => calls.cancel).toBe(1);
  await expect(field).toHaveValue("5");

  await page.getByRole("button", { name: "Review tip", exact: true }).click();
  // Ticking "Tip anonymously" prepares the tip again without the name; unticking it, with the name again.
  await review.getByRole("checkbox").click(); // controlled by the new review, so not .check()
  await expect.poll(() => calls.prepare.at(-1)).toEqual([handle, "200000000", organizer, false]);
  await expect(review.getByRole("checkbox")).toBeChecked();
  await review.getByRole("checkbox").click();
  await expect.poll(() => calls.prepare.at(-1)).toEqual([handle, "200000000", organizer, true]);
  await expect(review.getByRole("checkbox")).not.toBeChecked();
  await readyBar(page).getByRole("button", { name: "Confirm tip", exact: true }).click();
  // Owner pick (POV 7 board G4, 13 Dec 2026): the donation's Thank you, worded for a tip, thanks the tipper by name.
  const thanks = main.getByTestId("tip-thanks");
  await expect(thanks.getByRole("heading", { level: 2 })).toHaveText("Thank you, @reader");
  await expect(thanks).toContainText("tipped $5");
  await expect(thanks).toContainText(`to @${handle} as a thank-you`);
  await expect(thanks).toContainText("Organizer · 100%");
  await expect(thanks.locator(`a[href="${link}"]`)).toBeVisible();
  expect(calls.confirm).toEqual([[intentId, "XLM", organizer, true]]);
  await expect(page.locator(".sl-tabbar")).toHaveCount(0);
  // Send's "Done", not a label naming the organizer that overflowed its half of the bar.
  const done = page.getByRole("button", { name: c("Done"), exact: true });
  await expect(done).toBeVisible();
  await settled(page);
  expect(await clipped(page)).toEqual([]);
  await page.screenshot({ path: testInfo.outputPath("tip-receipt-393.png") });
  await done.click();
  await expect(page).toHaveURL(new RegExp(`/organizer/${handle}$`));
  expect(calls.unexpected).toEqual([]);
});

test("the header Back leaves the tip for the organizer's profile", async ({ page }) => {
  const { main } = await openTip(page);
  await main.getByRole("button", { name: "Back", exact: true }).click();
  await expect(page).toHaveURL(new RegExp(`/organizer/${handle}$`));
});

test("tipping yourself is refused with clear copy and nothing is prepared", async ({ page }, testInfo) => {
  const { main, calls } = await openTip(page, { mine: handle });
  await expect(main.getByRole("alert")).toHaveText("You can't tip yourself.");
  await expect(main.locator("#tip-amount")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Review tip", exact: true })).toHaveCount(0);
  await expect(page.locator(".sl-tabbar")).toHaveCount(0);
  await page.screenshot({ path: testInfo.outputPath("tip-self-393.png") });
  expect(calls.prepare).toEqual([]);
});

for (const locale of ["en", "tl", "id", "vi"] as const) {
  test(`the tip fits an iPhone 15 in ${locale}, dark, from amount to receipt`, async ({ page }, testInfo) => {
    const { main, c } = await openTip(page, { locale, theme: "dark" });
    await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
    await main.locator("#tip-amount").fill("5");
    expect(await clipped(page)).toEqual([]);
    expect(await extraScroll(page)).toBe(0);
    await page.getByRole("button", { name: c("Review tip"), exact: true }).click();
    await expect(page.getByTestId("tip-review")).toBeVisible();
    await page.evaluate(() => document.fonts.ready);
    expect(await clipped(page)).toEqual([]);
    expect(await extraScroll(page)).toBe(0);
    expect(await roomAboveBar(page)).toBeGreaterThanOrEqual(8);
    await page.screenshot({ path: testInfo.outputPath(`tip-review-dark-${locale}.png`) });
    await readyBar(page).getByRole("button", { name: c("Confirm tip"), exact: true }).click();
    await expect(page.getByRole("button", { name: c("Done"), exact: true })).toBeVisible();
    await settled(page);
    expect(await clipped(page)).toEqual([]);
    // Thank you is one page (owner rule): the doodle gives way, nothing scrolls.
    expect(await extraScroll(page)).toBe(0);
    await page.screenshot({ path: testInfo.outputPath(`tip-receipt-dark-${locale}.png`) });
  });
}

for (const locale of ["en", "id"] as const) {
  test(`a USDC tip shows the tip router's split in ${locale}: 98% to the organizer and one Salapi fee of 2%`, async ({ page }, testInfo) => {
    // Owner decision, 13 Dec 2026: a USDC tip goes through the tip router (CONTRACTS.tipRouterUsdc).
    const { main, calls, c } = await openTip(page, { usdc: true, locale });
    await expect(main).toContainText(c("98% goes to @{handle}’s own wallet and 2% to Salapi. It is a thank-you to the organizer, not a donation to a cause.", { handle }));
    await main.locator("#tip-amount").fill("5");
    await page.getByRole("button", { name: c("Review tip"), exact: true }).click();
    const review = page.getByTestId("tip-review");
    await expect(review).toBeVisible();
    expect(calls.prepare.at(-1)).toEqual([handle, { asset: "USDC", usd: "5.00" }, organizer, true]);
    for (const [row, amount, share] of [["organizer", "$4.90", "98%"], ["platform", "$0.10", "2%"]]) {
      await expect(review.locator(`[data-tip-row="${row}"]`)).toContainText(amount);
      await expect(review.locator(`[data-tip-row="${row}"]`)).toContainText(share);
    }
    await expect(review).toContainText(causeCopy(locale)("You send {usdc} USDC on Stellar Testnet.", { usdc: "5.00" }));
    await expect(review.locator("[data-tip-row]")).toHaveCount(2);
    // Its i tells what the 2% pays for: all of it is Salapi's (Ariq, 25 Dec 2026), and nothing about a donation.
    const f = feeStoryCopy(locale);
    await review.locator('[data-tip-row="platform"] button').click();
    const sheet = page.getByRole("dialog", { name: f("Why a platform fee?") });
    await expect(sheet).toContainText(f("It pays the developers and the team who build Salapi, so they can look after their own families too, and keeps the servers running so every cause stays online."));
    await expect(sheet).not.toContainText(f("Nothing hidden"));
    await page.keyboard.press("Escape");
    await expect(sheet).toHaveCount(0);
    // One page on an iPhone 15, a 375 x 812 phone and Android Chrome's 360 x 640 (owner rule: one-page screens never scroll).
    for (const size of [{ width: 393, height: 852 }, { width: 375, height: 812 }, { width: 360, height: 640 }]) {
      await page.setViewportSize(size);
      await expect.poll(() => extraScroll(page), { message: `${size.width}x${size.height}` }).toBe(0);
      expect(await roomAboveBar(page), `${size.width}x${size.height}`).toBeGreaterThanOrEqual(8);
      expect(await clipped(page)).toEqual([]);
      await page.screenshot({ path: testInfo.outputPath(`tip-usdc-review-${locale}-${size.width}x${size.height}.png`) });
    }
    await page.setViewportSize({ width: 393, height: 852 });
    await readyBar(page).getByRole("button", { name: c("Confirm tip"), exact: true }).click();
    const thanks = main.getByTestId("tip-thanks");
    await expect(thanks).toContainText(c("Organizer · 98%"));
    await expect(thanks).toContainText(c("Gets {amount}", { amount: "$4.90" }));
    await expect(thanks).toContainText(c("Gets 2% of this tip"));
    if (locale === "en") await expect(page.getByText(/disaster/i)).toHaveCount(0);
    await expect(thanks).not.toContainText(c("Organizer · 100%"));
    // The green check keeps playing (owner request, 13 Dec 2026): its draw, rings and burst repeat without end.
    expect(await thanks.locator("[aria-hidden=true]").first().evaluate(badge => badge.getAnimations({ subtree: true })
      .filter(animation => animation.effect?.getComputedTiming().iterations === Infinity).length)).toBeGreaterThanOrEqual(3);
    expect(calls.confirm).toEqual([[intentId, "USDC", organizer, true]]);
    await settled(page);
    expect(await clipped(page)).toEqual([]);
    expect(await extraScroll(page)).toBe(0);
    await page.screenshot({ path: testInfo.outputPath(`tip-usdc-thanks-${locale}.png`) });
    expect(calls.unexpected).toEqual([]);
  });
}

for (const locale of ["tl", "vi"] as const) {
  test(`a USDC tip's Review without a username still fits 360x640 in ${locale}`, async ({ page }, testInfo) => {
    // The longest Review: no @username, so the anonymous card adds "Claim a username to show it." (Tagalog and
    // Vietnamese run longest), on Android Chrome's 360 x 640 (owner rule: one-page screens never scroll).
    const { main, c } = await openTip(page, { usdc: true, locale, mine: null });
    await main.locator("#tip-amount").fill("5");
    await page.getByRole("button", { name: c("Review tip"), exact: true }).click();
    const review = page.getByTestId("tip-review");
    await expect(review.getByRole("link", { name: c("Claim a username to show it."), exact: true })).toBeVisible();
    await expect(review.getByRole("checkbox")).toBeDisabled();
    await page.setViewportSize({ width: 360, height: 640 });
    await page.evaluate(() => document.fonts.ready);
    await expect.poll(() => extraScroll(page)).toBe(0);
    expect(await roomAboveBar(page)).toBeGreaterThanOrEqual(8);
    expect(await clipped(page)).toEqual([]);
    await page.screenshot({ path: testInfo.outputPath(`tip-usdc-review-anonymous-${locale}-360x640.png`) });
  });
}

test("one tap too many on the platform fee's story over Confirm tip sends nothing", async ({ page }) => {
  const { calls, main, c } = await openTip(page, { usdc: true });
  await main.locator("#tip-amount").fill("5");
  await page.getByRole("button", { name: c("Review tip"), exact: true }).click();
  const confirm = readyBar(page).getByRole("button", { name: c("Confirm tip"), exact: true });
  await expect(confirm).toBeEnabled();
  await page.getByTestId("tip-review").locator('[data-tip-row="platform"] button').click();
  const sheet = page.getByRole("dialog", { name: "Why a platform fee?" });
  await sheet.getByRole("button", { name: "Slide 2", exact: true }).click();
  await tapThrough(sheet.getByRole("button", { name: "Got it", exact: true }), c("Confirm tip"));
  await expect(confirm).toBeEnabled();
  expect(calls.confirm).toEqual([]);
  await confirm.click();
  await expect.poll(() => calls.confirm.length).toBe(1);
});

// 25 Dec 2026: an error with a wallet address in it made the Tip page 514 px wide on a 360 px phone.
test("a long word in an error never makes the Tip page wider than the phone", async ({ page }) => {
  await openTip(page, { usdc: true, prepareId: () => null, refusal: `Refused for ${tipper}` });
  await page.locator("#tip-amount").fill("5");
  await page.getByRole("button", { name: "Review tip", exact: true }).click();
  await expect(page.locator("#app-content").getByRole("alert")).toContainText(tipper);
  expect(await page.evaluate(() => Math.max(document.documentElement.scrollWidth, document.querySelector("#app-content")!.scrollWidth))).toBe(393);
});

// 26 Dec 2026: only this tab's own marker held a second tip, so another device or a new sign-in could pay the organizer twice.
test("an earlier tip whose result nobody knows is checked before another one is reviewed", async ({ page }, testInfo) => {
  const receiptId = "33333333-3333-4333-8333-333333333333", gone = "This transaction expired before it reached Testnet. Nothing was sent.";
  for (const locale of ["en", "tl", "id", "vi"] as const) {
    const { calls, main, c } = await openTip(page, { usdc: true, locale, held: { hash, receiptId }, check: { ok: false, expired: true, error: gone } });
    await page.setViewportSize({ width: 360, height: 640 });
    await main.locator("#tip-amount").fill("5");
    await page.getByRole("button", { name: c("Review tip"), exact: true }).click();
    await expect(main.getByRole("button", { name: c("Check submitted tip"), exact: true })).toBeVisible();
    await expect(main.locator("#tip-amount")).toHaveCount(0);
    await page.screenshot({ path: testInfo.outputPath(`tip-held-${locale}-360x640.png`) });
    // Every label stays inside its button.
    expect(await main.getByRole("button").evaluateAll(buttons => buttons.filter(button => button.scrollWidth > button.clientWidth).map(button => button.textContent))).toEqual([]);
    await expect.poll(() => extraScroll(page), locale).toBe(0);
    // It never reached Testnet: the notice goes, the screen says that nothing was sent, and a tip can be typed again.
    await main.getByRole("button", { name: c("Check submitted tip"), exact: true }).click();
    await expect(main.getByRole("alert")).toHaveText(moneyMessage(locale, gone));
    await expect(main.locator("#tip-amount")).toBeVisible();
    expect(calls.check).toEqual([[receiptId, hash]]);
    for (const size of [{ width: 360, height: 640 }, { width: 390, height: 844 }]) {
      await page.setViewportSize(size);
      await expect.poll(() => extraScroll(page), `${locale} ${size.width}x${size.height}`).toBe(0);
      expect(await clipped(page)).toEqual([]);
      await page.screenshot({ path: testInfo.outputPath(`tip-gone-${locale}-${size.width}x${size.height}.png`) });
    }
    expect(calls.confirm).toEqual([]);
    expect(await page.evaluate(() => Object.keys(sessionStorage).filter(key => /tip/i.test(key) && key.includes("unresolved")))).toEqual([]);
    await page.evaluate(() => sessionStorage.clear());
    await page.unrouteAll({ behavior: "ignoreErrors" });
  }
});

test("a tip over the balance offers Add money on one page, and comes back as it was typed", async ({ page }) => {
  for (const locale of ["en", "tl", "id", "vi"]) for (const usdc of ["15000000", "none"]) {
    const { main, c } = await openTip(page, { usdc, locale });
    await page.setViewportSize({ width: 360, height: 640 });
    await main.locator("#tip-amount").fill("5");
    const more = main.getByRole("button", { name: c("Add money"), exact: true });
    await expect(more).toBeVisible();
    await expect.poll(() => extraScroll(page), `${locale} ${usdc}`).toBe(0);
    await more.click();
    await expect(page).toHaveURL(new RegExp(`/topup\\?${usdc === "none" ? "need=5\\.00" : "need=3\\.50"}&next=%2Forganizer%2F${handle}%2Ftip$`));
    await page.goBack();
    await expect(main.locator("#tip-amount")).toHaveValue("5");
    await page.unrouteAll({ behavior: "ignoreErrors" });
  }
  // An empty wallet goes there from the bar, and comes back to the tip as well.
  await openTip(page, { usdc: "0", locale: "en" });
  await page.locator("[data-wallet-cta]").getByRole("button", { name: "Add money" }).click();
  await expect(page).toHaveURL(new RegExp(`/topup\\?next=%2Forganizer%2F${handle}%2Ftip$`));
});

test("quick taps on Review tip send nothing, one on the review that was read does", async ({ page }) => {
  await page.clock.install();
  const { calls, main, c } = await openTip(page, { usdc: true });
  await main.locator("#tip-amount").fill("5");
  const next = page.getByRole("button", { name: c("Review tip"), exact: true }), confirm = page.getByRole("button", { name: c("Confirm tip"), exact: true });
  await expect(next).toBeEnabled();
  // The time stands still, so a slow computer taps as quickly as a finger.
  await page.clock.pauseAt(Date.now() + 5_000);
  await next.click();
  await expect.poll(async () => { await page.clock.runFor(20); return confirm.isVisible(); }).toBe(true);
  for (let tap = 0; tap < 3; tap++) await confirm.click();
  await page.clock.resume();
  await expect(readyBar(page)).toBeVisible();
  expect(calls.confirm).toEqual([]);
  await confirm.click();
  await expect.poll(() => calls.confirm.length).toBe(1);
});

test("a tip's Review read for longer than its 2 minutes is prepared again, and a stale one is never confirmed", async ({ page }) => {
  await page.clock.install();
  let issued = 0, failing = false;
  const { calls, main, c } = await openTip(page, { usdc: true, locale: "id",
    prepareId: () => failing ? null : `11111111-1111-4111-8111-${String(++issued).padStart(12, "0")}` });
  await main.locator("#tip-amount").fill("5");
  await page.getByRole("button", { name: c("Review tip"), exact: true }).click();
  const review = page.getByTestId("tip-review");
  const confirm = readyBar(page).getByRole("button", { name: c("Confirm tip"), exact: true });
  await expect(review).toBeVisible();
  // Read for 1:50: the same tip is prepared again without a word.
  await page.clock.runFor(110_000);
  await expect.poll(() => issued).toBe(2);
  expect(calls.prepare[1]).toEqual(calls.prepare[0]);
  await expect(main.getByRole("alert")).toHaveCount(0);
  // The next refresh fails and Review keeps its tip; past its time, Confirm prepares a fresh one instead of sending it.
  failing = true;
  await page.clock.runFor(130_000);
  await expect.poll(() => calls.prepare.length).toBe(3);
  await expect(review).toBeVisible();
  failing = false;
  await confirm.click();
  await expect(main.getByRole("alert")).toHaveText("Ringkasan diperbarui. Cek jumlahnya lalu kirim lagi.");
  await expect(review).toBeVisible();
  expect(calls.confirm).toEqual([]);
  await confirm.click();
  await expect.poll(() => calls.confirm.map(args => args[0])).toEqual(["11111111-1111-4111-8111-000000000003"]);
  expect(calls.unexpected).toEqual([]);
});
