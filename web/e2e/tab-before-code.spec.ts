import { test, expect, type Page } from "@playwright/test";
import { mockHomeCauses } from "./helpers/home-campaigns";

// On a slow line the page is drawn seconds before its code arrives. The tabs are real links, so a tap in that gap opens the
// tab (the browser's own move) instead of doing nothing.
test("a tap on a tab works before the app's code has arrived", async ({ page }) => {
  await mockHomeCauses(page, []);
  let hold = true;
  await page.route("**/_next/static/**/*.js*", route => hold ? undefined : route.continue()); // never answered while held
  await page.goto("/app", { waitUntil: "commit" });
  const tabs = page.getByRole("navigation", { name: "Main navigation" });
  const donate = tabs.locator("a, button").filter({ hasText: "Donate" }), home = tabs.locator("a, button").filter({ hasText: "Home" });
  await expect(home).toHaveAttribute("aria-current", "page");

  // The open tab stays put, as it does once the app is awake.
  let documents = 0;
  page.on("request", request => { if (request.isNavigationRequest()) documents++; });
  await home.click();
  expect(await page.evaluate(() => location.pathname)).toBe("/app");
  expect(documents).toBe(0);

  // The tapped tab lights at once, then its page opens.
  await donate.click({ noWaitAfter: true });
  hold = false;
  await expect(page).toHaveURL(/\/causes$/);
  await expect(donate).toHaveAttribute("aria-current", "page");
  expect(documents).toBe(1);

  // Once awake, the app takes the tap itself: no page load.
  await expect.poll(() => page.evaluate(() => Boolean(history.state?.__salapiNavigation)), { timeout: 20_000 }).toBe(true);
  await home.click();
  await expect(page).toHaveURL(/\/app$/);
  expect(documents).toBe(1);
});

// The router's warm-up leaves out the tab on screen, so the first return to the tab a visit started on (nearly always Home)
// asked the server again while every other tab opened at once.
test("the tab a visit started on opens without asking the server on the first return", async ({ page }) => {
  await mockHomeCauses(page, []);
  await page.goto("/app");
  const tabs = page.getByRole("navigation", { name: "Main navigation" });
  await expect.poll(() => page.evaluate(() => Boolean(history.state?.__salapiNavigation)), { timeout: 20_000 }).toBe(true);
  const asked: string[] = [];
  page.on("request", request => { if (request.method() === "GET" && new URL(request.url()).pathname === "/app") asked.push(request.url()); });
  await tabs.getByRole("link", { name: "Donate", exact: true }).click();
  await expect(page).toHaveURL(/\/causes$/);
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await tabs.getByRole("link", { name: "Home", exact: true }).click();
  await expect(page).toHaveURL(/\/app$/);
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  expect(asked).toEqual([]);
});

/** Opens a page whose app code waits until `release`. No Server Action reaches the server: nothing is prepared, signed or sent. */
async function openBeforeCode(page: Page, baseURL: string, path: string, more: Record<string, string> = {}) {
  await page.context().addCookies(Object.entries({ salapi_e2e_balance: "5000000000", salapi_e2e_usdc: "1000000000", salapi_e2e_phase: "default", salapi_e2e_ramp: "1", ...more })
    .map(([name, value]) => ({ name, value, url: baseURL })));
  let release!: () => void;
  const released = new Promise<void>(resolve => { release = resolve; });
  await page.route("**/_next/static/**/*.js*", async route => { await released; await route.continue(); });
  await page.route("**/*", route => route.request().method() === "POST" ? route.abort() : route.fallback());
  await page.goto(path, { waitUntil: "commit" });
  return release;
}

// The amount is drawn by the server, so on a slow line it takes digits before its code arrives. React then drew it empty again
// (25 Dec 2026). What was typed is an amount like any other: the field's own rules read it, and the screen holds it.
for (const [screen, path, field, typed, kept] of [
  ["Donate", "/donate/v3-90001", "#cause-donation-amount", "12.345", "12.34"],
  ["Send", "/send?to=rina", "#send-amount", "25", "25"],
  ["Tip", "/organizer/e2e_tip_organizer/tip", "#tip-amount", "12.50", "12.50"],
  ["Add money", "/topup?cur=idr", "#ramp-amount", "75000", "75.000"],
  // Dollars are drawn as typed: they are the person's own, not the suggested amount that the next key replaces.
  ["Add money in dollars", "/topup?cur=usd", "#ramp-amount", "25", "25"],
] as const) test(`${screen}: an amount typed before the app's code has arrived is kept`, async ({ page, baseURL }) => {
  test.skip(!["localhost", "127.0.0.1", "[::1]"].includes(new URL(baseURL!).hostname), "The flow harness runs only on a local dev or CI server");
  const release = await openBeforeCode(page, baseURL!, path);
  const amount = page.locator(field);
  await amount.fill(typed);
  await expect(amount).toHaveValue(typed);
  release();
  await page.waitForFunction(id => Object.keys(document.querySelector(id) ?? {}).some(key => key.startsWith("__reactProps")), field);
  await expect(amount).toHaveValue(kept);
  await expect(amount).toBeFocused();
  await expect(amount).toHaveAttribute("value", kept); // what React drew: the screen's own amount, not only what is on the page
  await page.keyboard.press("Backspace");
  await expect(amount).toHaveValue(kept === "75.000" ? "7.500" : kept.slice(0, -1));
});

// The same for words (27 Dec 2026): the name to send to, a search, a cause's title and story. What they change on the screen
// changes too, and the caret stays inside the word, which a phone's keyboard is still writing and then finishes.
const DRAFT = "/create?draft=00000000-0000-4000-8000-00000000e2e1";
for (const [screen, path, field, shown, view] of [
  ["Send", "/send", "#send-recipient", "No one matches “wa.ter”."],
  ["Causes", "/causes", "input[type=search]", 'No results for "wa.ter"'],
  ["Causes on a computer", "/causes", "input[type=search]", "No causes match", "web"],
  ["Earlier campaigns", "/campaigns?mode=testnet", "input[type=search]", null],
  ["Create, the title", "/create", "#create-title", "6 / 90 characters"],
  ["Create, the story", "/create", "#create-story", "6 / 1,500 characters. Use at least 40."],
  // React writes a story it already has over the field itself, which ends the keyboard's word: the text and caret are kept.
  ["A draft opened again, the story", `${DRAFT}&step=1`, "#create-story", "101 / 1,500 characters. Use at least 40."],
  ["A draft opened again, who it is for", `${DRAFT}&step=2`, "#beneficiary-about", null],
] as const) test.describe(screen, () => {
  if (view) test.use({ viewport: { width: 1280, height: 720 }, isMobile: false, hasTouch: false });
  test("words typed before the app's code has arrived are kept", async ({ page, baseURL }) => {
    test.skip(!["localhost", "127.0.0.1", "[::1]"].includes(new URL(baseURL!).hostname), "The flow harness runs only on a local dev or CI server");
    const release = await openBeforeCode(page, baseURL!, path, { salapi_e2e_first_list: "1", salapi_view: view ?? "app" });
    const words = page.locator(field).filter({ visible: true });
    const drawn = await words.inputValue();
    await words.evaluate((node: HTMLInputElement) => { node.focus(); node.setSelectionRange(node.value.length, node.value.length); });
    const keyboard = await page.context().newCDPSession(page), kept = path.startsWith(DRAFT);
    await page.keyboard.type(kept ? "wa.ter" : "wa.");
    if (kept) for (let step = 0; step < 3; step++) await page.keyboard.press("ArrowLeft");
    else await keyboard.send("Input.imeSetComposition", { text: "ter", selectionStart: 0, selectionEnd: 0 });
    release();
    await expect.poll(() => words.evaluate(node => Object.keys(node).some(key => key.startsWith("__reactProps")))).toBe(true);
    if (shown) await expect(page.getByText(shown, { exact: true }).filter({ visible: true })).toBeVisible();
    await expect(words).toHaveValue(`${drawn}wa.ter`);
    await expect(words).toBeFocused();
    await keyboard.send("Input.insertText", { text: kept ? "l" : "lter" });
    await expect(words).toHaveValue(`${drawn}wa.lter`);
  });
});

test("Back to a draft shows its story as saved, not the words the browser kept from the last visit", async ({ page, baseURL }) => {
  test.skip(!["localhost", "127.0.0.1", "[::1]"].includes(new URL(baseURL!).hostname), "The flow harness runs only on a local dev or CI server");
  const release = await openBeforeCode(page, baseURL!, `${DRAFT}&step=1`);
  release();
  const story = page.locator("#create-story"), awake = () => expect.poll(() => story.evaluate(node => Object.keys(node).some(key => key.startsWith("__reactProps")))).toBe(true);
  await awake();
  const saved = await story.inputValue();
  await story.press("End");
  await page.keyboard.type(" Not saved.");
  await expect(story).not.toHaveValue(saved);
  await page.goto("/version.json");
  await page.goBack();
  await awake();
  await expect(story).toHaveValue(saved);
});
