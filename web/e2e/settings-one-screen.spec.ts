import { expect, test, type Page } from "@playwright/test";
import { LOCALE_COOKIE, LOCALES, type Locale } from "../lib/i18n/config";
import { REFERRAL_HIDDEN } from "../lib/referral";
import { awake } from "./helpers";
import { signedInYou } from "./helpers/you-session";

// Owner, 27 Dec 2026, on his 360 px phone: Settings took two screens; "itu 1 layar tanpa orang perlu scroll". Every setting is
// a tile, two a line, and the lines share the height the phone has. The browser here offers Install Salapi, which an installed
// app does not, so this is the fullest the panel gets.

/** 728 px is what the owner's phone leaves the app, 640 px a shorter one with its browser's bars. */
const SIZES = [{ width: 360, height: 728 }, { width: 360, height: 640 }, { width: 390, height: 844 }, { width: 412, height: 811 }];
const TILES = REFERRAL_HIDDEN ? 17 : 18;

test.beforeEach(({ baseURL }) => {
  test.skip(!["localhost", "127.0.0.1", "[::1]"].includes(new URL(baseURL!).hostname), "The signed-in answer is set here, which needs the server's own files");
});

async function openPanel(page: Page, baseURL: string, locale: Locale) {
  await page.context().addCookies([{ name: LOCALE_COOKIE, value: locale, url: baseURL }]);
  await page.goto("/you", { waitUntil: "domcontentloaded", timeout: 45_000 });
  const menu = page.getByTestId("you-menu");
  await awake(menu);
  await menu.click();
  const panel = page.getByTestId("settings-panel");
  await expect(panel.locator("[data-profile-state=ready]")).toBeVisible({ timeout: 20_000 });
  await page.evaluate(() => document.fonts.ready);
  return panel;
}

/** What is wrong with the panel as it stands: a scroll, words that are cut or stick out of their tile, a target too low, letters too small. */
const wrong = (panel: ReturnType<Page["getByTestId"]>) => panel.evaluate(root => {
  const list = root.lastElementChild!, bad: string[] = [], box = root.getBoundingClientRect();
  if (list.scrollHeight > list.clientHeight) bad.push(`scrolls ${list.scrollHeight - list.clientHeight} px`);
  if (list.scrollWidth > list.clientWidth) bad.push(`${list.scrollWidth - list.clientWidth} px too wide`);
  const targets = [...root.querySelectorAll<HTMLElement>("button")];
  for (const target of targets) {
    const { top, bottom, height } = target.getBoundingClientRect(), name = target.getAttribute("aria-label") ?? target.textContent;
    // The address is a line of text with a taller area around it.
    const reach = height + Math.max(0, -2 * parseFloat(getComputedStyle(target, "::after").top || "0"));
    if (Math.max(height, reach) < 43.5) bad.push(`${name}: ${height} px high`);
    if (top < box.top || bottom > box.bottom) bad.push(`${name}: outside the panel`);
  }
  const text = document.createTreeWalker(list, NodeFilter.SHOW_TEXT);
  while (text.nextNode()) {
    const node = text.currentNode, own = node.parentElement!, range = document.createRange();
    range.selectNodeContents(node);
    const line = range.getBoundingClientRect();
    // Words for screen readers only stand in a box of 1 px.
    let hidden = !node.textContent!.trim() || !line.width;
    for (let each: Element | null = own; each && each !== list; each = each.parentElement) hidden ||= each.clientWidth === 1 && each.clientHeight === 1;
    if (hidden) continue;
    if (parseFloat(getComputedStyle(own).fontSize) < 12) bad.push(`${node.textContent}: small letters`);
    const tile = (own.closest("section > div > *, section") ?? own).getBoundingClientRect();
    if (line.left < tile.left || line.right > tile.right + .5 || line.top < tile.top - 1 || line.bottom > tile.bottom + 1) bad.push(`${node.textContent}: sticks out`);
    const clamp = own.closest<HTMLElement>("[class*=rowSub], [class*=preferenceValue]");
    if (clamp && clamp.scrollHeight > clamp.clientHeight + 1) bad.push(`${node.textContent}: cut`);
  }
  return bad;
});

for (const locale of LOCALES) test(`${locale}: all of Settings stands on one phone screen, signed in and as a guest`, async ({ page, baseURL }) => {
  test.setTimeout(90_000);
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.setViewportSize(SIZES[0]);
  const guest = await openPanel(page, baseURL!, locale);
  for (const size of SIZES) {
    await page.setViewportSize(size);
    await expect.poll(() => wrong(guest), { message: `guest at ${size.width}x${size.height}` }).toEqual([]);
  }

  // The same settings as a page of their own, over the tab bar (13 px too tall for a guest on salapi.app, 28 Dec 2026).
  await page.goto("/settings", { waitUntil: "domcontentloaded", timeout: 45_000 });
  const view = page.locator("#app-content");
  await expect(view.locator("section[aria-labelledby] > div > *").first()).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
  for (const size of SIZES) {
    await page.setViewportSize(size);
    await expect.poll(() => view.evaluate(node => node.scrollHeight - node.clientHeight), { message: `the guest's page at ${size.width}x${size.height}` }).toBe(0);
  }

  await signedInYou(page, "nanay_lorna_store");
  const panel = await openPanel(page, baseURL!, locale);
  const tiles = panel.locator("section[aria-labelledby] > div > *");
  await expect(tiles).toHaveCount(TILES);
  await expect(panel.getByText("@nanay_lorna_store", { exact: true })).toHaveCount(2);
  // No account is signed in here, so the email is written in as the app writes one, and the month of joining.
  const email = tiles.filter({ has: page.locator('img[src$="account-details.png"]') }).locator("[class*=rowSub]");
  await email.evaluate(line => { line.innerHTML = "nanaylorna.store<wbr>@example.com"; });
  for (const size of SIZES) {
    await page.setViewportSize(size);
    await expect.poll(() => wrong(panel), { message: `signed in at ${size.width}x${size.height}` }).toEqual([]);
  }
});

test("a username of 32 letters still fits, and every setting keeps its whole name for a screen reader", async ({ page, baseURL }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.setViewportSize({ width: 360, height: 640 });
  await signedInYou(page, "a_very_long_username_of_32_chars");
  const panel = await openPanel(page, baseURL!, "en");
  await expect.poll(() => panel.evaluate(root => root.lastElementChild!.scrollHeight - root.lastElementChild!.clientHeight)).toBe(0);
  for (const name of [/^Install Salapi\s*Open from home screen/, /^Send feedback/, /^Check for updates\s*v4\.2\.\d+ · Up to date/, /^What's new\s*See recent changes/, /^Account details/, /^Saved causes/,
    /^Download receipts\s*Saved receipts/, /^Language\s*English/, /^Currency\s*USD/, /^Appearance\s*Light/, /^Notifications/, /^Security/, /^Help center/, /^Contact support\s*hallo@salapi\.app/, /^Privacy/, /^Terms/,
    /^Sign out$/, /^Delete account$/]) await expect(panel.getByRole("button", { name })).toHaveCount(1);
  for (const name of ["Salapi app", "Account", "Preferences", "Help & legal"]) await expect(panel.getByRole("region", { name, exact: true })).toHaveCount(1);
  // The order a keyboard or a screen reader takes is the one read: the card, then the tiles line by line, then leaving.
  const order = await panel.getByRole("button").evaluateAll(buttons => buttons.map(button => { const { top, left } = button.getBoundingClientRect(); return [Math.round(top), left]; }));
  expect(order.slice(1)).toEqual(order.slice(1).toSorted((a, b) => a[0] - b[0] || a[1] - b[1]));
  await panel.getByRole("button", { name: "Sign out", exact: true }).click();
  await expect(page.getByRole("dialog", { name: "Sign out?" }).or(page.getByRole("dialog").filter({ hasText: "Cancel" })).first()).toBeVisible();
});

test("the panel's cards settle in within a quarter of a second, by transform and opacity only", async ({ page, baseURL }) => {
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.setViewportSize({ width: 360, height: 728 });
  const panel = await openPanel(page, baseURL!, "en");
  const motion = () => panel.evaluate(root => [...root.lastElementChild!.firstElementChild!.children].map(card => { const { animationName, animationDuration, animationDelay } = getComputedStyle(card);
    return animationName === "none" ? 0 : parseFloat(animationDuration) + parseFloat(animationDelay); }));
  const times = await motion();
  expect(Math.max(...times)).toBeGreaterThan(0);
  expect(Math.max(...times)).toBeLessThanOrEqual(.25);
  await page.emulateMedia({ reducedMotion: "reduce" });
  expect(Math.max(...await motion())).toBe(0);
});
