import { existsSync, readFileSync } from "node:fs";
import { test, expect, type Page } from "@playwright/test";
import { organizerTipCopy } from "../lib/i18n/organizer-tip";
import type { Locale } from "../lib/i18n/config";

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

async function fixture(page: Page, options: { mine?: string | null; locale?: string; theme?: string; usdc?: boolean } = {}) {
  const mine = options.mine === undefined ? "reader" : options.mine;
  const calls = { prepare: [] as unknown[][], confirm: [] as unknown[][], cancel: 0, unexpected: [] as string[] };
  let hydrated!: () => void;
  const hydration = new Promise<void>(resolve => { hydrated = resolve; });
  await page.context().addCookies([
    { name: "salapi_e2e_balance", value: "5000000000", url: base },
    ...(options.locale ? [{ name: "salapi_locale", value: options.locale, url: base }] : []),
    ...(options.theme ? [{ name: "salapi-theme", value: options.theme, url: base }] : []),
    // USDC default (Production since 7 Dec 2026), with $100 of USDC: a tip then goes through the tip router.
    ...(options.usdc ? [{ name: "salapi_e2e_phase", value: "default", url: base }, { name: "salapi_e2e_usdc", value: "1000000000", url: base }] : []),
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
      result = { ok: true, intentId, sender: tipper, username: args[0], recipient: args[2], feeStroops: "100",
        expiresAt: "2099-01-01T00:00:00.000Z", showUsername: args[3] === true && !!mine,
        ...(usdc ? { asset: "USDC", amountUnits: "50000000", routed: true } : { amountStroops: args[1] }) };
    } else if (name === "confirmOrganizerTip") {
      calls.confirm.push(args);
      result = args[1] === "USDC" ? { ok: true, asset: "USDC", to: organizer, hash, link, amountUnits: "50000000", tipId: intentId, routed: true }
        : { ok: true, to: organizer, hash, link, amountStroops: "200000000", tipId: intentId };
    } else if (name === "cancelUsernameSend") { calls.cancel++; result = { ok: true }; }
    else { calls.unexpected.push(name ?? "unknown"); result = { ok: false, error: `Unexpected Server Action ${name}` }; }
    return route.fulfill({ contentType: "text/x-component", body: `0:{"a":"$@1","f":"","i":false}\n1:${JSON.stringify(result)}\n` });
  });
  return { calls, hydration };
}

/** Text that does not fit its box (a clipped header, a label wider than its button). */
const clipped = (page: Page) => page.evaluate(() => Array.from(document.querySelectorAll<HTMLElement>("h1, button, a"))
  .filter(element => element.checkVisibility() && element.scrollWidth > element.clientWidth + 1 && !element.closest("[data-copy-row], article"))
  .map(element => element.textContent?.trim()));
/** What the shell scrolls beyond the phone, in px (0 when the screen fits). */
/** Thank you's entrance has finished, so what is measured and pictured is the settled screen. */
const settled = (page: Page) => page.locator("[data-tip-screen=\"done\"]").evaluate(element =>
  Promise.all(element.getAnimations({ subtree: true }).map(animation => animation.finished.catch(() => undefined))));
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
  // From you with your photo and the You chip; To the organizer with theirs.
  await expect(review.locator("[data-account-avatar]")).toHaveCount(2);
  await expect(review).toContainText("@reader You");
  await expect(review).toContainText(`@${handle}`);
  await expect(review.locator(`img[src*="/api/public/account-photo/${organizer}"]`)).toHaveCount(1);
  await expect(review).toContainText("20.0000000 XLM");
  // "Tip anonymously" starts unticked, so the tipper is named (owner decision, 7 Dec 2026).
  expect(calls.prepare).toEqual([[handle, "200000000", organizer, true]]);
  await expect(review.getByRole("checkbox", { name: "Tip anonymously" })).not.toBeChecked();
  await page.screenshot({ path: testInfo.outputPath("tip-review-393.png") });
  // Back out of the review (Escape, as the sheet's backdrop): the saved review is cancelled and the amount kept.
  await page.keyboard.press("Escape");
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
  await review.getByRole("button", { name: "Confirm tip", exact: true }).click();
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
    await page.getByTestId("tip-review").getByRole("button", { name: c("Confirm tip"), exact: true }).click();
    await expect(page.getByRole("button", { name: c("Done"), exact: true })).toBeVisible();
    await settled(page);
    expect(await clipped(page)).toEqual([]);
    // Thank you is one page (owner rule): the doodle gives way, nothing scrolls.
    expect(await extraScroll(page)).toBe(0);
    await page.screenshot({ path: testInfo.outputPath(`tip-receipt-dark-${locale}.png`) });
  });
}

for (const locale of ["en", "id"] as const) {
  test(`a USDC tip shows the tip router's split in ${locale}: 98% to the organizer, 1% to the Disaster Vault and 1% to Salapi`, async ({ page }, testInfo) => {
    // Owner decision, 13 Dec 2026: a USDC tip goes through the tip router (CONTRACTS.tipRouterUsdc).
    const { main, calls, c } = await openTip(page, { usdc: true, locale });
    await expect(main).toContainText(c("98% goes to @{handle}’s own wallet, 1% to the Disaster Vault and 1% to Salapi. It is a thank-you to the organizer, not a donation to a cause.", { handle }));
    await main.locator("#tip-amount").fill("5");
    await page.getByRole("button", { name: c("Review tip"), exact: true }).click();
    const review = page.getByTestId("tip-review");
    await expect(review).toBeVisible();
    expect(calls.prepare.at(-1)).toEqual([handle, { asset: "USDC", usd: "5.00" }, organizer, true]);
    for (const [label, amount, share] of [[c("Organizer"), "$4.90", "98%"], [c("Disaster Vault"), "$0.05", "1%"], [c("Salapi fee"), "$0.05", "1%"]]) {
      const row = review.locator("dl > div").filter({ has: page.getByText(label, { exact: true }) });
      await expect(row).toContainText(amount); await expect(row).toContainText(share);
    }
    expect(await clipped(page)).toEqual([]);
    await page.screenshot({ path: testInfo.outputPath(`tip-usdc-review-${locale}.png`) });
    await review.getByRole("button", { name: c("Confirm tip"), exact: true }).click();
    const thanks = main.getByTestId("tip-thanks");
    await expect(thanks).toContainText(c("Organizer · 98%"));
    await expect(thanks).toContainText(c("Gets {amount}", { amount: "$4.90" }));
    await expect(thanks).toContainText(c("Disaster Vault"));
    await expect(thanks).toContainText(c("Gets 1% of this tip"));
    await expect(thanks).not.toContainText(c("Organizer · 100%"));
    expect(calls.confirm).toEqual([[intentId, "USDC", organizer, true]]);
    await settled(page);
    expect(await clipped(page)).toEqual([]);
    expect(await extraScroll(page)).toBe(0);
    await page.screenshot({ path: testInfo.outputPath(`tip-usdc-thanks-${locale}.png`) });
    expect(calls.unexpected).toEqual([]);
  });
}
