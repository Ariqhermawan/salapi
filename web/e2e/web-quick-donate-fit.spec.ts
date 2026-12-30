import { existsSync, readFileSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";
import { readyDonate } from "./helpers";

// Owner's QA, 17 Dec 2026 (00:30 WIB, 1707 × 932): Quick donate's Amount step had a 457 px frame under the organizer and
// Recent donations, so its $2…$20 chips and Pay from sat under the pinned Review donation. Since K2 (19 Dec 2026) the
// popup's one Donate step holds the amount, the fees and the pay panel: on the web version's laptop sizes, in Light and
// Dark, the amount, the chips and the balance line must show whole above the pay panel, with no scrolling.
//
// The CI server has no Supabase, so the popup draws its guest box where the frame goes (the same slot). The test reads
// that slot, then opens the harness cause's Donate step in a same-origin frame of exactly that size on the same page,
// as the popup does, with an error line under the amount.

const SIZES = [[1366, 768], [1440, 900], [1600, 870], [1707, 932]] as const;

test.use({ isMobile: false, hasTouch: false });

test.beforeEach(({ baseURL }) => {
  test.skip(!["localhost", "127.0.0.1", "[::1]"].includes(new URL(baseURL!).hostname), "The donate harness runs only on development and CI servers");
});

function actionNames() {
  const path = process.env.E2E_SERVER_ACTION_MANIFEST
    ?? [".next/server/server-reference-manifest.json", ".next/dev/server/server-reference-manifest.json"].find(file => existsSync(file))!;
  const manifest = JSON.parse(readFileSync(path, "utf8"));
  return new Map(Object.entries(manifest.node as Record<string, { exportedName: string }>).map(([id, value]) => [id, value.exportedName]));
}

/** A signed-in donor in the harness (Server Actions answered here); the cause's last gifts at the per-cause cap of two. */
async function harness(page: Page, baseURL: string, theme: string, locale = "en", more: Record<string, unknown> = {}, currency?: "id" | "vi" | "tl") {
  const now = Math.floor(Date.now() / 1000);
  await page.context().addCookies([["salapi_view", "web"], ["salapi_e2e_phase", "default"], ["salapi_e2e_balance", "1000000000"],
    ["salapi_e2e_usdc", currency ? "2500000000" : "150000000"], ["salapi_locale", locale], ...(currency ? [["salapi_currency", currency]] : [])].map(([name, value]) => ({ name, value, url: baseURL })));
  await page.addInitScript(look => localStorage.setItem("salapi-theme", look), theme);
  const answers: Record<string, unknown> = { causeV1SignedInState: { ok: true, available: true, signedIn: true },
    causeV2ReadPendingOperation: { ok: true, pending: null }, myHandle: "rina_p", organizerTipsAvailable: true, ...more };
  await page.route("**/*", route => {
    const request = route.request();
    if (request.method() !== "POST" || !request.headers()["next-action"]) return route.fallback();
    const name = actionNames().get(request.headers()["next-action"]) ?? "unknown";
    if (!Object.hasOwn(answers, name)) return route.fallback();
    return route.fulfill({ contentType: "text/x-component", body: `0:{"a":"$@1","f":"","i":false}\n1:${JSON.stringify(answers[name])}\n` });
  });
  await page.route("**/api/market-prices*", route => route.fulfill({ json: currency ? { status: "fresh", source: "CoinGecko", fetchedAt: now, assets: {
    xlm: { prices: { usd: 0.125, php: 7.25, idr: 2000, vnd: 3187.5 }, updatedAt: now },
    usdc: { prices: { usd: 1, php: 58, idr: 16000, vnd: 25500 }, updatedAt: now } } } : { status: "unavailable", source: "CoinGecko", reason: "provider-unavailable" } }));
  await page.route("**/api/public/cause-campaign-v3/recent-donations*", route => route.fulfill({ json: { ok: true, page: { now: String(now), causes: [
    { id: "90001", recentDonors: [{ id: "1", amountStroops: "300000000", createdAt: String(now - 60), display: { kind: "anonymous" } },
      { id: "2", amountStroops: "70000000", createdAt: String(now - 3600), display: { kind: "anonymous" } }] }] } } }));
}

/** Opens the harness cause's Quick donate from /causes. */
async function openPopup(page: Page) {
  const link = page.locator('a[href="/cause/v3-90001"]:not([data-full-story])').filter({ hasText: "Harness cause" }).first();
  // The popup's click handler loads after the page: a click before it opens the cause page, so go back and click again.
  await expect(async () => {
    if (new URL(page.url()).pathname !== "/causes") await page.goto("/causes");
    await page.waitForLoadState("load");
    await page.waitForTimeout(1_500);
    await link.evaluate(anchor => (anchor as HTMLAnchorElement).click());
    await expect(page.getByTestId("web-quick-donate")).toBeVisible({ timeout: 3_000 });
  }).toPass({ timeout: 60_000 });
}

/**
 * Opens it and reads the slot its donation frame takes. The frame takes the
 * slot's whole column (the box's -16px margins) under its 1px top border; on Done the popup drops the organizer card, and
 * the frame takes its room and the gap under it. Layout sizes, not the on-screen box: the popup still scales in.
 */
async function openQuickDonate(page: Page) {
  await openPopup(page);
  const slot = page.getByTestId("web-quick-guest");
  await expect(slot).toBeVisible();
  await expect(page.getByTestId("web-quick-donate").getByTestId("web-quick-recent").first()).toBeVisible();
  return slot.evaluate(element => {
    const box = element as HTMLElement;
    const organizer = box.parentElement!.querySelector<HTMLElement>('[data-testid="web-quick-organizer"]');
    const gap = parseFloat(getComputedStyle(box.parentElement!).rowGap) || 0;
    return { frame: { width: box.offsetWidth + 32, height: box.offsetHeight - 1 }, organizer: organizer ? organizer.offsetHeight + gap : 0 };
  });
}

/** The donate route in a same-origin frame of the popup's frame size, on the same page, as the popup draws it. */
async function donateFrame(page: Page, { width, height }: { width: number; height: number }) {
  await page.evaluate(({ width: w, height: h }) => {
    const element = document.createElement("iframe");
    element.src = "/donate/v3-90001";
    element.className = "sl-quick-frame";
    // As WebQuickDonate names its frame: the Donate screen draws its popup layout (no header, one small anonymous line).
    element.dataset.webPopup = "donate";
    element.dataset.fit = "";
    element.style.cssText = `position:fixed;z-index:2147483647;top:0;left:0;width:${w}px;height:${h}px;border:0`;
    document.body.append(element);
  }, { width, height });
}

/** Where the Donate step's parts sit in the frame, and the top of the pinned pay panel. */
function measure(page: Page) {
  return page.evaluate(() => {
    const doc = document.querySelector<HTMLIFrameElement>("iframe[data-fit]")!.contentDocument!;
    const box = (element: Element | null | undefined) => { const rect = element!.getBoundingClientRect(); return { top: rect.top, bottom: rect.bottom }; };
    const presets = [...doc.querySelectorAll("button")].filter(button => /^\$(2|5|10|20)$/.test(button.textContent ?? ""));
    return {
      height: doc.documentElement.clientHeight,
      amount: box(doc.querySelector('[data-testid="cause-v2-donation-amount"]')),
      chips: { top: Math.min(...presets.map(button => box(button).top)), bottom: Math.max(...presets.map(button => box(button).bottom)) },
      balance: box(doc.querySelector('[data-testid="cause-v2-balance"]')),
      pay: box(doc.querySelector('[data-testid="cause-v2-confirm-donation"]')?.parentElement),
    };
  });
}

for (const theme of ["light", "dark"]) for (const [width, height] of SIZES) {
  test(`Quick donate shows the amount, chips and balance above the pay panel at ${width} × ${height} (${theme})`, async ({ page, baseURL }) => {
    test.setTimeout(120_000);
    await harness(page, baseURL!, theme);
    await page.setViewportSize({ width, height });
    const { frame } = await openQuickDonate(page);
    await page.keyboard.press("Escape");
    await expect(page.getByTestId("web-quick-donate")).toHaveCount(0);
    await donateFrame(page, frame);
    const donate = page.frameLocator("iframe[data-fit]");
    await expect(donate.getByTestId("cause-v2-donation-amount")).toBeVisible();
    await expect(donate.getByTestId("cause-v2-balance").getByRole("img", { name: "$15.00", exact: true }).first()).toBeVisible();
    await expect(donate.getByTestId("cause-v2-confirm-donation")).toBeVisible();

    const states: Array<[string, Awaited<ReturnType<typeof measure>>]> = [["Donate", await measure(page)]];
    await donate.getByTestId("cause-v2-donation-amount").fill("0.5");
    await expect(donate.getByText("Enter $1 or more.")).toBeVisible();
    states.push(["Enter $1 or more", await measure(page)]);
    for (const [state, at] of states) {
      expect(Math.abs(at.height - frame.height), `${state}: frame height ${at.height} for a ${frame.height} px slot`).toBeLessThanOrEqual(1);
      expect(at.amount.top, `${state}: amount`).toBeGreaterThanOrEqual(0);
      expect(at.chips.bottom, `${state}: chips above the pay panel`).toBeLessThanOrEqual(at.pay.top);
      expect(at.balance.bottom, `${state}: balance above the pay panel`).toBeLessThanOrEqual(at.pay.top);
    }
  });
}

// 25 Dec 2026: Add money opens in the page itself. The browser's Back returned to Causes with the popup closed, and opened
// again it had lost the amount, the tip and "Donate anonymously". The CI server has no Supabase: its empty address is given
// a name here, so the auth cookie is found (lib/supabase/client.ts) and the popup draws its real frame.
test("Quick donate opened again after Add money and the browser's Back holds the gift as it was left", async ({ page, baseURL }) => {
  test.setTimeout(120_000);
  await harness(page, baseURL!, "light");
  await page.context().addCookies([{ name: "sb-e2e-auth-token", value: "base64-x", url: baseURL! }]);
  await page.addInitScript(() => {
    if (window === window.top) window.URL = new Proxy(URL, { construct: (url, args) => new url(...(args[0] === "" ? ["https://e2e.supabase.co"] : args) as [string]) });
  });
  await page.setViewportSize({ width: 1366, height: 768 });
  await openPopup(page);
  const frame = page.frameLocator("iframe[data-web-popup=donate]"), pill = frame.getByTestId("cause-v2-tip-pill");
  const amount = frame.getByTestId("cause-v2-donation-amount"), hidden = frame.getByRole("checkbox", { name: "Donate anonymously" });
  await expect(hidden).toBeEnabled({ timeout: 30_000 });
  await amount.fill("50");
  await hidden.check();
  await pill.click();
  const tip = page.getByTestId("web-quick-tip");
  await tip.getByRole("button", { name: "$1", exact: true }).click();
  await tip.getByTestId("cause-v2-tip-add").click();
  await expect(pill).toHaveText("Extra tip $1");
  await frame.getByRole("button", { name: "Add money", exact: true }).first().click();
  await expect(page).toHaveURL(/\/topup\?.*need=36\.00/);
  await page.goBack();
  await expect(page).toHaveURL(/\/causes$/);
  await expect(page.getByTestId("web-quick-donate")).toHaveCount(0);
  await openPopup(page);
  await expect(amount).toHaveValue("50");
  await expect(hidden).toBeChecked();
  await expect(pill).toHaveText("Extra tip $1");
});

// Owner's QA, 16 Dec 2026 (Loom, Edge at 1920 × 1080 and 125%: a 1536 × 709 window): on a short laptop the popup's
// donation scrolled at every step: $0 cut at the top of Amount, and Review's rows and Donate anonymously under Confirm.
// From 650 to 760 px tall, Donate (its error line, the balance line with Add money, the fees and the pay panel) and
// Thank you (with the cover photo's room) each fit the frame whole: nothing scrolls, and nothing sits under the pinned bar.
// Tagalog, the longest language, at 650 px. Tester's feedback, 19 Dec 2026 (C34): a 1366 × 768 laptop with its taskbar
// and browser bars leaves 580-630 px, where the signed-in Review's rows sank under Confirm; so English goes down to the
// popup's 560 px floor (below it the frame scrolls under its pinned bar, and so does Tagalog's Review under 650 px).
const SHORT = [[1536, 709, "en"], [1366, 657, "en"], [1536, 650, "tl"], [1536, 760, "en"], [1366, 620, "en"], [1280, 600, "en"],
  [1366, 580, "en"], [1280, 560, "en"]] as const;
const HASH = "d".repeat(64);
const PREVIEW = { ok: true, intentId: "intent-fit-1", campaignId: "90001", routeId: "v3-90001",
  contractId: "CAZTGMZTGMZTGMZTGMZTGMZTGMZTGMZTGMZTGMZTGMZTGMZTGMZTGGJH", title: "Harness cause for flow navigation", asset: "USDC",
  amountUsd: "10.00", amountStroops: "100000000", netStroops: "93000000", vaultFeeStroops: "1000000", salapiFeeStroops: "1000000",
  organizerFeeStroops: "5000000", feeStroops: "100000", expiresAt: new Date(Date.now() + 3_600_000).toISOString() };
const SPLIT = { grossStroops: "100000000", vaultFeeStroops: "1000000", salapiFeeStroops: "1000000", organizerFeeStroops: "5000000", netStroops: "93000000" };
const GIFT = { causeV2PrepareDonation: PREVIEW, causeV2CancelDonation: { ok: true },
  causeV2ConfirmDonation: { ok: true, campaignId: "90001", title: PREVIEW.title, action: "donate", amountUsd: "10.00", asset: "USDC", ...SPLIT,
    transactionHash: HASH, transactionLink: `https://stellar.expert/explorer/testnet/tx/${HASH}`, hash: HASH, link: `https://stellar.expert/explorer/testnet/tx/${HASH}` },
  causeV2CheckOperation: { ok: true, routeId: "v3-90001", hash: HASH, link: `https://stellar.expert/explorer/testnet/tx/${HASH}`,
    receipt: { campaignId: "90001", action: "donate", transactionHash: HASH, amountUsd: "10.00", asset: "USDC", ...SPLIT } } };

/** The frame's scroller (the app's main), its pinned bar's top, and the lowest part of the step above that bar. */
function fit(page: Page) {
  return page.evaluate(() => {
    const doc = document.querySelector<HTMLIFrameElement>("iframe[data-fit]")!.contentDocument!;
    const main = doc.querySelector("main.sl-main")!;
    const button = doc.querySelector('[data-testid="cause-v2-confirm-donation"], [data-testid="cause-v2-donation-done"]')!;
    const screen = doc.querySelector('[data-testid^="cause-v2-donate-"]')!;
    const parts = [...screen.querySelectorAll(":scope > *, :scope > * > *")].filter(part => !part.closest("header") && part.getBoundingClientRect().height > 0);
    return { scroll: main.scrollHeight, client: main.clientHeight, top: main.scrollTop, bar: button.parentElement!.getBoundingClientRect().top,
      bottom: Math.max(...parts.map(part => part.getBoundingClientRect().bottom)) };
  });
}

for (const [width, height, locale] of SHORT) {
  test(`Quick donate fits a ${width} × ${height} laptop at every step, with nothing under the pinned bar (${locale})`, async ({ page, baseURL }) => {
    test.setTimeout(180_000);
    await harness(page, baseURL!, "light", locale, GIFT);
    await page.setViewportSize({ width, height });
    const { frame, organizer } = await openQuickDonate(page);
    // Recent donations stays inside its card: in Tagalog its lines pushed the time and Live past the card's right edge.
    const feed = await page.getByTestId("web-quick-donate").getByTestId("web-quick-recent").first().evaluate(card => {
      const edge = card.getBoundingClientRect().right;
      return [...card.querySelectorAll("header span, time")].map(part => edge - part.getBoundingClientRect().right);
    });
    for (const room of feed) expect(room, "Recent donations: a line runs past the card").toBeGreaterThanOrEqual(0);
    await page.keyboard.press("Escape");
    await expect(page.getByTestId("web-quick-donate")).toHaveCount(0);
    await donateFrame(page, frame);

    const donate = page.frameLocator("iframe[data-fit]");
    const amount = donate.getByTestId("cause-v2-donation-amount");
    await expect(amount).toBeVisible();
    await expect(donate.getByTestId("cause-v2-confirm-donation")).toBeVisible();
    await expect(donate.getByTestId("cause-v2-balance").getByRole("img", { name: "$15.00", exact: true }).first()).toBeVisible();
    const check = async (state: string) => {
      const at = await fit(page);
      expect(at.scroll, `${state}: the frame scrolls (${at.scroll} px in ${at.client})`).toBeLessThanOrEqual(at.client);
      expect(at.top, `${state}: scrolled`).toBe(0);
      expect(at.bottom, `${state}: a part sits under the pinned bar`).toBeLessThanOrEqual(at.bar);
    };
    await check("Donate");
    await amount.fill("0.5");
    await expect(donate.locator('[role="status"]').filter({ hasText: /\$1/ })).toBeVisible();
    await check("Donate with its error line");
    await amount.fill("60");
    await expect(donate.getByTestId("cause-v2-confirm-donation")).toBeDisabled();
    await check("Donate over the balance, with Add money");

    await amount.fill("10");
    await expect(donate.getByTestId("cause-v2-confirm-donation")).toBeEnabled();
    await expect(donate.getByTestId("cause-v2-show-username").getByRole("checkbox")).toBeEnabled();
    await check("Donate, $10 with a username");

    // Thank you: the popup drops the organizer card, so the frame grows by its room. The harness cause has no cover;
    // a real one has, so the gift card keeps the photo's room.
    await page.locator("iframe[data-fit]").evaluate((element, grow) => { (element as HTMLElement).style.height = `${(element as HTMLElement).offsetHeight + grow}px`; }, organizer);
    await readyDonate(donate).click();
    await expect(donate.getByTestId("cause-v2-donation-done")).toBeVisible({ timeout: 30_000 });
    await donate.locator('[data-testid="cause-v2-donation-status"] [data-bare]').evaluate(photo => photo.removeAttribute("data-bare"));
    // The photo gives back the room the comment card takes on the next frame (CauseV2DonationScreen's measured fit).
    await expect(() => check("Thank you")).toPass({ timeout: 5_000 });
  });
}

// K10 (Ariq, 22 Dec 2026): typed in rupiah or dong the popup has one row more, and still nothing scrolls or sinks: a guest's
// column, then the donor's Donate with a long amount, under the minimum and over the balance.
// As Production shows it (22 Dec 2026): a two-line title, and an organizer whose "Belum ada rating" takes a line more.
const TITLE = "Lampu surya untuk gang gelap di desa Lombok Tengah", ORGANIZER = "@adityapratama";
for (const [width, height, currency, long] of [[1440, 900, "id", "10000000"], [1440, 900, "tl", "40000"], [1440, 900, "vi", "15000000"], [1536, 760, "tl", "40000"],
  [1536, 709, "id", "1500000"], [1536, 709, "tl", "40000"], [1366, 620, "vi", "2500000"], [1280, 600, "id", "1500000"], [1280, 600, "tl", "40000"]] as const) {
  test(`Quick donate typed in ${{ id: "IDR", vi: "VND", tl: "PHP" }[currency]} fits a ${width} × ${height} laptop`, async ({ page, baseURL }) => {
    test.setTimeout(180_000);
    await harness(page, baseURL!, "light", currency, {}, currency);
    await page.setViewportSize({ width, height });
    const { frame } = await openQuickDonate(page);
    const guest = page.getByTestId("web-quick-guest");
    await page.getByTestId("web-quick-organizer").locator("strong").evaluate((name, text) => { name.textContent = text; }, ORGANIZER);
    await guest.locator("b").first().evaluate((title, text) => { title.textContent = text; }, TITLE);
    frame.height = await guest.evaluate(box => (box as HTMLElement).offsetHeight - 1);
    await expect(guest.getByTestId("type-in-row")).toBeVisible();
    await guest.getByTestId("guest-donate-amount").fill(long);
    const column = await guestFit(page);
    expect(column.scrolls, "the guest's column scrolls").toBe(false);
    expect(column.button.bottom, "the guest's Donate is under the popup's foot").toBeLessThanOrEqual(column.foot);
    await page.keyboard.press("Escape");
    await expect(page.getByTestId("web-quick-donate")).toHaveCount(0);
    await donateFrame(page, frame);
    const donate = page.frameLocator("iframe[data-fit]");
    const amount = donate.getByTestId("cause-v2-donation-amount");
    // In the form itself: its loading frame draws the same row, and goes as the form comes.
    await expect(donate.getByTestId("cause-v2-donate-amount").getByTestId("type-in-row")).toBeVisible();
    await expect(donate.getByTestId("cause-v2-confirm-donation")).toBeVisible();
    for (const [state, text] of [["a long amount", long], ["under the minimum", currency === "tl" ? "50" : "5000"], ["over the balance", "9000000"]] as const) {
      await amount.fill(text);
      const at = await fit(page);
      expect(at.scroll, `${state}: the frame scrolls (${at.scroll} px in ${at.client})`).toBeLessThanOrEqual(at.client);
      expect(at.bottom, `${state}: a part sits under the pinned bar`).toBeLessThanOrEqual(at.bar);
    }
  });
}

/** The guest's column in the slot: the popup's foot, the step's button, the column's lowest part, and whether it scrolls. */
function guestFit(page: Page) {
  return page.getByTestId("web-quick-guest").evaluate(slot => {
    const box = slot.getBoundingClientRect();
    const foot = Math.min(slot.closest("dialog")!.getBoundingClientRect().bottom, box.bottom);
    const column = slot.firstElementChild!;
    const button = column.querySelector('[data-testid="guest-donate"] button[aria-disabled], [data-testid="guest-donate-gate"] button')!.getBoundingClientRect();
    return { top: box.top, foot, button: { top: button.top, bottom: button.bottom },
      bottom: Math.max(...[...column.children].map(part => part.getBoundingClientRect().bottom)),
      scrolls: [slot, column].some(element => element.scrollHeight > element.clientHeight + 1) };
  });
}

// Tester's feedback, 19 Dec 2026 (C34): a guest's column (GuestDonate) in the same slot had one compact size, so at
// 1366 × 600 its Review donation (Donate since C09) sat under the popup's foot. Down to 560 px the amount and the sign-in gate fit whole and
// nothing scrolls, in Tagalog too; below that the column scrolls and its button stays whole in view.
for (const [width, height, locale] of [...SHORT, [1366, 580, "tl"], [1280, 560, "tl"], [1280, 520, "en"]] as const) {
  test(`Quick donate's guest column keeps its button in view at ${width} × ${height} (${locale})`, async ({ page, baseURL }) => {
    test.setTimeout(120_000);
    await harness(page, baseURL!, "light", locale);
    await page.setViewportSize({ width, height });
    await openQuickDonate(page);
    const slot = page.getByTestId("web-quick-guest");
    const check = async (state: string) => {
      const at = await guestFit(page);
      expect(at.button.top, `${state}: the button starts above the slot`).toBeGreaterThanOrEqual(at.top);
      expect(at.button.bottom, `${state}: the button runs past the popup's foot`).toBeLessThanOrEqual(at.foot);
      if (height < 560) return;
      expect(at.scrolls, `${state}: the column scrolls`).toBe(false);
      expect(at.bottom, `${state}: a part runs past the popup's foot`).toBeLessThanOrEqual(at.foot);
    };
    await expect(slot.getByTestId("guest-donate")).toBeVisible();
    await check("Amount");
    await slot.getByRole("button", { name: "$10", exact: true }).click();
    await slot.locator('[data-testid="guest-donate"] button[aria-disabled="false"]').click();
    await expect(slot.getByTestId("guest-donate-gate")).toBeVisible();
    await check("Sign-in gate");
  });
}

// Ariq, 25 Dec 2026: the popup's Recent donations show the four newest gifts, not the strip's two, each with its donor's
// comment; a long name gives way to the amount and the date; the title and Full page are links in both modes. With the
// longest title (90) and usernames (32) and in every language, nothing on the photo side overlaps or is cut: a low window
// shows fewer rows. Opened from the welcome, as a guest has it.
const LONG_TITLE = "Rebuild the reading corner and the leaking roof of our barangay school in Catbalogan Samar";
const gift = (n: number) => String(n).repeat(64);
const COMMENT = "Our family gave what we could this month, and we hope the children have their new reading corner before the rain comes back. ".repeat(2).trim();
const comment = (n: number, text: string, now: number) => ({ id: `00000000-0000-4000-8000-00000000000${n}`, transactionHash: gift(n), by: null, photoUrl: null, text,
  createdAt: new Date((now - n * 3600) * 1000).toISOString() });
/** Four gifts of cause `id` as its popup asks for them, with three comments, one on an older gift; `held` until released. */
async function gifts(page: Page, baseURL: string, theme: string, locale: string, id: string, comments = true) {
  const now = Math.floor(Date.now() / 1000), asked: string[] = [];
  let release = () => {};
  const held = new Promise<void>(done => { release = done; });
  await harness(page, baseURL, theme, locale, { causeDonorComments: { ok: true, more: false,
    comments: comments ? [comment(1, COMMENT, now), comment(3, "For my lola.", now), comment(9, "An older gift's comment.", now)] : [] } });
  await page.route("**/api/public/cause-campaign-v3/recent-donations*", async route => {
    const url = new URL(route.request().url());
    // Home's and the welcome's strips ask without `rows`, and keep their two.
    if (!url.searchParams.has("rows")) return route.fulfill({ json: { ok: true, page: { now: String(now), causes: [] } } });
    asked.push(url.searchParams.toString().replace(/&at=\d+/, ""));
    await held;
    await route.fulfill({ json: { ok: true, page: { now: String(now), causes: [{ id, recentDonors: [1, 2, 3, 4].map(n => ({ id: gift(n),
      amountStroops: n === 1 ? "12345670000000" : "100000000", createdAt: String(now - n * 3600 * 9),
      display: n === 2 ? { kind: "anonymous" } : { kind: "public_handle", handle: `a_very_long_username_for_a_donor`.slice(0, 31) + n } })) }] } } }).catch(() => {});
  });
  return { asked, release };
}

/** The popup as a guest opens it from the welcome, over a cause with the longest title and three photos; its gifts wait. */
async function popupFromWelcome(page: Page, baseURL: string, theme: string, locale: string) {
  const { asked, release } = await gifts(page, baseURL, theme, locale, "14");
  await page.context().addCookies([{ name: "salapi_e2e_welcome", value: "1", url: baseURL }]);
  const now = Math.floor(Date.now() / 1000), photos = ["barangay-library", "bohol-clinic-day", "arisan-banjir-jakarta"].map(name => `/circles/generated/${name}.png`);
  await page.route("**/api/public/cause-campaign-v3/catalog*", route => route.fulfill({ json: { ok: true, role: "current", listed: true, page: {
    contractId: "CBXKHSDDOZPMPXSKVQ6IYWGZFJK44PGOY6MEGAL7Y7NQTZHSMC7CC2WD", now: String(now), nextOffset: null, causes: [{ id: "14", title: LONG_TITLE, category: "Community",
      summary: "Books.", creatorWallet: "GAKZLTZFGSSM372XUKW2ZIJ5GSHVVIW5BYZIKIXRW2BW4MM6TUI5536Y", creatorUsername: "adityapratama", location: "Catbalogan, Samar, Philippines",
      coverSrc: photos[0], media: photos.map((url, index) => ({ url, type: "image", sha256: String(index).repeat(64), cover: index === 0 })),
      createdAt: String(now - 86_400), fundingDeadline: String(now + 19 * 86_400), goal: "14500000000", goalUsdCents: 145_000, total: "7026600000", netTotal: "7026600000", donorCount: 44,
      recentDonorCount: 5, ratings: { count: 0, sum: 0 }, state: "Funding", paused: false, recurring: false }] } } }));
  await page.goto("/app");
  const popup = page.getByTestId("web-quick-donate");
  await expect(page.getByTestId("welcome-cause-title")).toBeVisible({ timeout: 15_000 });
  expect(asked, "nothing is read before the popup is open").toEqual([]);
  await expect(async () => {
    if (!await popup.isVisible()) await page.getByTestId("welcome-cause-title").click({ timeout: 2_000 });
    await expect(popup).toBeVisible({ timeout: 2_000 });
  }).toPass({ timeout: 30_000 });
  return { asked, release, popup };
}

const POPUP_SIZES = [[1024, 768], [1280, 720], [1440, 900], [1920, 1080], [1366, 600]] as const;
for (const [index, [width, height]] of POPUP_SIZES.entries()) {
  test(`the photo side keeps its title, four gifts, their comments and both buttons whole at ${width} × ${height}`, async ({ page, baseURL }) => {
    test.setTimeout(150_000);
    await page.setViewportSize({ width, height });
    await page.emulateMedia({ reducedMotion: "reduce" });
    for (const [step, locale] of ["en", "id", "tl", "vi"].entries()) {
      const theme = (step + index) % 2 ? "dark" : "light";
      await page.context().clearCookies();
      await page.unrouteAll({ behavior: "ignoreErrors" });
      const { asked, release, popup } = await popupFromWelcome(page, baseURL!, theme, locale);
      const title = popup.getByTestId("web-quick-title"), at = () => title.evaluate(link => { const h2 = link.parentElement!;
        return [h2.offsetTop + h2.parentElement!.offsetTop, h2.offsetHeight]; });
      await expect.poll(() => asked).toEqual(["ids=14&rows=4"]);
      // The arriving box rises over the title: the title and what is under it hold still.
      const foot = () => title.evaluate(link => Math.round(link.closest("section")!.getBoundingClientRect().bottom - link.getBoundingClientRect().bottom));
      const before = [await foot(), (await at())[1]];
      release();
      const box = popup.getByTestId("web-quick-recent").first();
      await expect(box).toBeVisible();
      expect([await foot(), (await at())[1]], `${locale}: the title moved`).toEqual(before);
      const look = await box.evaluate(node => {
        const side = node.closest("section[data-mode]")!, rect = (element: Element) => element.getBoundingClientRect();
        const copy = node.parentElement!, chips = copy.previousElementSibling!;
        return { chips: rect(chips).bottom, copy: [rect(copy).top, rect(copy).bottom], side: [rect(side).top, rect(side).bottom, rect(side).right],
          parts: [...copy.children].map(part => [rect(part).top, rect(part).bottom, rect(part).right]),
          rows: [...node.querySelectorAll("li")].filter(row => !row.hidden).map(row => { const [name, sum, time] = ["b", "em", "time"].map(tag => rect(row.querySelector(tag)!));
            const said = row.querySelector("button");
            return { edge: rect(node).right, name: name.width, sum: [sum.left, sum.right], line: rect(row.children[1]).right, time: [time.left, time.right], said: said ? rect(said).height : 0 }; }) };
      });
      const where = `${locale}, ${theme}`;
      expect(look.copy[0], `${where}: the words run into the category`).toBeGreaterThanOrEqual(look.chips - 1);
      expect(look.copy[1], `${where}: the words run past the photo`).toBeLessThanOrEqual(look.side[1] + 1);
      look.parts.forEach(([top, , right], part) => {
        if (part) expect(top, `${where}: part ${part} covers the one above it`).toBeGreaterThanOrEqual(look.parts[part - 1][1] - 1);
        expect(right, `${where}: part ${part} is cut`).toBeLessThanOrEqual(look.side[2]);
      });
      expect(look.rows.length, `${where}: rows`).toBeGreaterThanOrEqual(height > 780 ? 4 : height > 700 ? 3 : 1);
      for (const row of look.rows) {
        expect(row.name, `${where}: the name is gone`).toBeGreaterThan(24);
        expect(row.sum[1], `${where}: the amount is cut`).toBeLessThanOrEqual(row.line + 1);
        expect(row.time[0], `${where}: the date covers the amount`).toBeGreaterThanOrEqual(row.line);
        expect(row.time[1], `${where}: the date is cut`).toBeLessThanOrEqual(row.edge);
        expect(row.said, `${where}: a comment takes one line`).toBeLessThanOrEqual(26);
      }
    }
  });
}

test("a tap on the gifts turns no photo; a swipe, from them too, and the arrow keys do", async ({ page, baseURL }) => {
  test.setTimeout(90_000);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  const { release, popup } = await popupFromWelcome(page, baseURL!, "light", "en");
  release();
  const box = popup.getByTestId("web-quick-recent").first(), photo = (n: number) => popup.getByRole("region", { name: `Photo ${n} of 3` });
  await expect(box).toBeVisible();
  // On the gift, beside its donor: the photo and the name open their profile (components/ui/PersonLink.tsx).
  for (const n of [0, 1, 3]) await box.locator("li").nth(n).locator("time").click();
  await box.locator("header").click();
  await expect(photo(1)).toBeVisible();
  // Beside the box a tap still steps on.
  const side = (await photo(1).boundingBox())!;
  await page.mouse.click(side.x + side.width - 40, side.y + 150);
  await expect(photo(2)).toBeVisible();
  const from = (await box.boundingBox())!;
  await page.mouse.move(from.x + 300, from.y + 52);
  await page.mouse.down();
  await page.mouse.move(from.x + 60, from.y + 52, { steps: 6 });
  await page.mouse.up();
  await expect(photo(3)).toBeVisible();
  await expect(popup).toBeVisible();
  // A swipe that starts and ends on a donor's name turns the photo too, and opens nobody.
  const person = (await box.locator("a[data-name]").first().boundingBox())!;
  await page.mouse.move(person.x + 20, person.y + 20);
  await page.mouse.down();
  await page.mouse.move(person.x + person.width - 20, person.y + 20, { steps: 6 });
  await page.mouse.up();
  await expect(photo(2)).toBeVisible();
  await expect(popup).toBeVisible();
  await expect(page).not.toHaveURL(/\/organizer\//);
  await photo(2).focus();
  await page.keyboard.press("ArrowLeft");
  await expect(photo(1)).toBeVisible();
  // A tap on the name opens them, and the popup is gone.
  await box.locator("a[data-name]").first().click();
  await expect(page).toHaveURL(/\/organizer\/a_very_long_username_for_a_dono1$/);
  await expect(popup).toHaveCount(0);
});

test("a comment opens the story at its gift, Comments at the comments, and See all comments closes the popup", async ({ page, baseURL }) => {
  test.setTimeout(120_000);
  const { asked, release } = await gifts(page, baseURL!, "light", "en", "90001");
  release();
  await page.setViewportSize({ width: 1440, height: 900 });
  await openQuickDonate(page);
  const popup = page.getByTestId("web-quick-donate"), story = popup.getByTestId("web-quick-story"), side = popup.locator("section[data-mode]");
  const box = popup.getByTestId("web-quick-recent").first();
  expect(new Set(asked)).toEqual(new Set(["ids=90001&rows=4"]));
  await expect(box.locator("li:visible")).toHaveCount(4);
  await expect(box.getByTestId("web-quick-comments")).toHaveText("Comments (3)");
  // The story waits 40 px below the side: focus could scroll the side to it, and it stayed there (CI, 26 Dec 2026).
  expect(await side.evaluate(node => { node.scrollTop = 40; return node.scrollTop; })).toBe(0);

  // Its gift, whole: the comment that had one line over the photos.
  const line = box.getByRole("button", { name: COMMENT });
  await expect(line).toHaveAttribute("title", COMMENT);
  await line.click();
  await expect(side).toHaveAttribute("data-mode", "story");
  const gave = story.locator(`li[data-gift="${gift(1)}"]`);
  await expect(gave).toBeFocused();
  await expect(gave.getByText(COMMENT)).toBeInViewport({ ratio: 1 });

  await popup.getByRole("button", { name: "Photos", exact: true }).click();
  await box.getByTestId("web-quick-comments").click();
  const all = story.getByRole("link", { name: "See all comments" });
  await expect(all).toBeInViewport({ ratio: 1 });
  await expect(story.getByText("An older gift's comment.")).toBeInViewport({ ratio: 1 });
  // Only the story scrolls, never the side it is in (its words, still on their way back, moved it by 2 px).
  expect(await side.evaluate(node => node.scrollTop)).toBe(0);

  // Read full story still opens at the top.
  await popup.getByRole("button", { name: "Photos", exact: true }).click();
  await popup.getByTestId("web-quick-read-story").click();
  await expect.poll(() => story.evaluate(node => node.scrollTop)).toBe(0);
  await story.getByRole("button", { name: "Comments (3)" }).click();
  await all.click();
  await expect(page).toHaveURL(/\/cause\/v3-90001\?tab=activity$/);
  await expect(popup).toHaveCount(0);

  // On that page itself only the query could change, so the popup has to close by itself.
  await expect(async () => {
    await page.locator("a[data-quick-donate]:visible").first().click();
    await expect(popup).toBeVisible({ timeout: 3_000 });
  }).toPass({ timeout: 30_000 });
  await popup.getByTestId("web-quick-comments").first().click();
  await all.click();
  await expect(popup).toHaveCount(0);
  await expect(page).toHaveURL(/\/cause\/v3-90001\?tab=activity$/);
});

/** The CI build has no Supabase, so every popup is a guest's: name a project and hold its session cookie. */
async function signedIn(page: Page, baseURL: string) {
  await page.context().addCookies([{ name: "sb-e2e-harness-auth-token", value: "held", url: baseURL }]);
  await page.addInitScript(() => {
    const Native = URL;
    window.URL = class extends Native { constructor(url: string | URL, base?: string | URL) { super(url === "" && base === undefined ? "https://e2e-harness.supabase.co" : url, base); } };
  });
}
type Own = Window & { salapiGo?: unknown; e2eSame?: boolean };
/** The donation frames on the page: where each is, whether it can be sent on, and whether a popup has it. */
const frames = (page: Page) => page.locator('iframe[data-web-popup="donate"]').evaluateAll(all => all.map(node => {
  const own = (node as HTMLIFrameElement).contentWindow as Own;
  return [own.location.pathname, typeof own.salapiGo, node.closest("dialog") ? "popup" : "waiting"].join(" ");
}));

// Ariq's recording, 30 Dec 2026: 1.9 s of grey after the click, of which the app starting anew in the popup's frame took most.
test("a cause opens in the frame that waits for it, already running, and gives it back empty", async ({ page, baseURL }) => {
  test.setTimeout(90_000);
  await harness(page, baseURL!, "light");
  await signedIn(page, baseURL!);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/causes");
  const parked = () => expect.poll(() => frames(page), { timeout: 30_000 }).toEqual(["/donate/ready function waiting"]);
  await parked();
  await page.locator('iframe[data-web-popup="donate"]').evaluate(node => { ((node as HTMLIFrameElement).contentWindow as Own).e2eSame = true; });
  const popup = page.getByTestId("web-quick-donate"), form = popup.frameLocator('iframe[data-web-popup="donate"]');
  const steps = await page.evaluate(() => history.length);
  for (const time of ["first", "second"]) {
    await page.locator('a[href="/cause/v3-90001"]:not([data-full-story])').filter({ hasText: "Harness cause" }).first().click();
    const amount = form.getByTestId("cause-v2-donation-amount");
    await expect(amount).toBeVisible({ timeout: 15_000 });
    await expect(amount, `${time}: nothing typed before is kept`).toHaveValue("");
    await expect(form.getByTestId("cause-v2-confirm-donation")).toBeVisible();
    expect(await popup.locator("iframe").evaluate(node => ((node as HTMLIFrameElement).contentWindow as Own).e2eSame), `${time}: the same frame`).toBe(true);
    await amount.fill("5");
    await page.keyboard.press("Escape");
    await expect(popup).toHaveCount(0);
    await parked();
  }
  expect(await page.evaluate(() => history.length), "Back has no step that does nothing").toBe(steps);
});

// Production, 30 Dec 2026: asked at the click, the server takes 0.7 s; fetched before it, the form is there in 0.1 s.
test("a cause on screen has its donation fetched before any pointer comes near, and the click asks for nothing more", async ({ page, baseURL }) => {
  test.setTimeout(90_000);
  await harness(page, baseURL!, "light");
  await signedIn(page, baseURL!);
  await page.setViewportSize({ width: 1440, height: 900 });
  // The page only: the open form reads its balance again by a POST to the same address.
  const asked: string[] = [];
  page.on("request", request => { if (request.method() === "GET" && new URL(request.url()).pathname === "/donate/v3-90001") asked.push(request.url()); });
  await page.goto("/causes");
  const link = page.locator('a[href="/cause/v3-90001"]:not([data-full-story])').filter({ hasText: "Harness cause" }).first();
  await expect.poll(() => frames(page), { timeout: 30_000 }).toEqual(["/donate/ready function waiting"]);
  // The end of a scroll is said out loud: with the card in view already the browser has none to report.
  const scrollTo = () => link.evaluate(node => { node.scrollIntoView({ block: "center" }); document.dispatchEvent(new Event("scrollend")); });
  await scrollTo();
  // The route's tree, then the page itself.
  await expect.poll(() => asked.length, { timeout: 15_000 }).toBe(2);
  await scrollTo();
  await scrollTo();
  await link.evaluate((node: HTMLElement) => node.click());
  await expect(page.getByTestId("web-quick-donate").frameLocator('iframe[data-web-popup="donate"]').getByTestId("cause-v2-donation-amount")).toBeVisible();
  expect(asked.length, "the popup opened from what was already here").toBe(2);
});

// The same recording: the comment row came 4 s after Thank you, a posted comment was a plain toast, and nothing led to it.
test("Thank you takes a comment at once, the donor's own words land under the gift, and View your comment turns to them", async ({ page, baseURL }) => {
  test.setTimeout(90_000);
  const hash = gift(1), at = { campaignId: "90001", title: "Harness cause for flow navigation", asset: "USDC", amountUsd: "10.00" };
  const units = { netStroops: "93000000", vaultFeeStroops: "1000000", salapiFeeStroops: "1000000", organizerFeeStroops: "5000000" };
  const receipt = { ...at, ...units, action: "donate", grossStroops: "100000000", transactionHash: hash };
  const link = `https://stellar.expert/explorer/testnet/tx/${hash}`, words = "For the children who still walk an hour to school. We are with you.";
  const answers: Record<string, unknown> = { causeV2CancelDonation: { ok: true },
    causeV2PrepareDonation: { ok: true, intentId: "intent-1", routeId: "v3-90001", contractId: "CAZTGMZTGMZTGMZTGMZTGMZTGMZTGMZTGMZTGMZTGMZTGMZTGMZTGGJH", ...at, ...units,
      amountStroops: "100000000", feeStroops: "100000", expiresAt: new Date(Date.now() + 600_000).toISOString() },
    causeV2ConfirmDonation: { ok: true, ...receipt, transactionLink: link, hash, link }, causeV2CheckOperation: { ok: true, routeId: "v3-90001", hash, link, receipt },
    causeDonorCommentSave: { ok: true, id: "00000000-0000-4000-8000-000000000001" } };
  const { release } = await gifts(page, baseURL!, "dark", "en", "90001", false);
  release();
  await signedIn(page, baseURL!);
  const asked: string[] = [];
  await page.route("**/*", route => {
    const request = route.request(), id = request.headers()["next-action"];
    if (request.method() !== "POST" || !id) return route.fallback();
    const name = actionNames().get(id) ?? "unknown";
    asked.push(name);
    return Object.hasOwn(answers, name) ? route.fulfill({ contentType: "text/x-component", body: `0:{"a":"$@1","f":"","i":false}\n1:${JSON.stringify(answers[name])}\n` }) : route.fallback();
  });
  await page.setViewportSize({ width: 1440, height: 900 });
  await openPopup(page);
  const popup = page.getByTestId("web-quick-donate"), side = popup.locator("section[data-mode]"), form = popup.frameLocator('iframe[data-web-popup="donate"]');
  await form.getByTestId("cause-v2-donation-amount").fill("10");
  await readyDonate(form).click();
  await form.getByTestId("cause-donor-comment-add").click();
  expect(asked, "Confirm on this page already says it can take one").not.toContain("causeDonorCommentState");
  await form.getByTestId("cause-donor-comment-input").fill(words);
  await form.getByTestId("cause-donor-comment-post").click();
  const said = form.getByTestId("cause-donor-comment-posted");
  await expect(said).toContainText(words);
  await expect(said).toBeFocused();
  // Only the popup's own frame may turn it.
  await page.evaluate(gave => window.postMessage({ type: "salapi:donate-comment", gift: gave, text: "Not from the frame" }, window.location.origin), hash);
  await expect(side).toHaveAttribute("data-mode", "photos");
  await said.getByRole("button", { name: "View your comment" }).click();
  await expect(side).toHaveAttribute("data-mode", "story");
  const row = popup.getByTestId("web-quick-story").locator(`li[data-gift="${hash}"]`);
  await expect(row).toBeFocused();
  await expect(row).toContainText(words);
  await expect(popup.getByText("Not from the frame")).toHaveCount(0);
});

// 25 Dec 2026: X, Esc and a click outside wait while a gift is on its way, but the popup's links opened their page and took
// the donation frame with them. Nothing is sent here: the frame only carries the mark its screen has while it sends.
test("while a gift is being sent the title, Full page and View profile leave the popup and its frame alone", async ({ page, baseURL }) => {
  test.setTimeout(90_000);
  await harness(page, baseURL!, "light");
  await signedIn(page, baseURL!);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/app");
  const popup = page.getByTestId("web-quick-donate"), frame = popup.locator('iframe[data-web-popup="donate"]');
  await expect(async () => {
    if (!await popup.isVisible()) await page.getByTestId("web-lead-donate").first().click({ timeout: 2_000 });
    await expect(frame).toBeAttached({ timeout: 2_000 });
  }).toPass({ timeout: 30_000 });
  await expect(popup.frameLocator('iframe[data-web-popup="donate"]').getByTestId("cause-v2-donation-amount")).toBeVisible({ timeout: 30_000 });
  const mark = (on: boolean) => frame.evaluate((node, sending) => {
    const { body } = (node as HTMLIFrameElement).contentDocument!;
    if (!sending) return body.querySelector("[data-e2e-sending]")!.remove();
    const sign = body.ownerDocument.createElement("i");
    sign.dataset.testid = "cause-v2-donate-sending";
    sign.dataset.e2eSending = "";
    body.append(sign);
  }, on);
  await mark(true);
  await expect(popup.getByRole("button", { name: "Close", exact: true })).toBeDisabled();
  for (const id of ["web-quick-title", "web-quick-full-page", "web-quick-organizer"]) await popup.getByTestId(id).click({ timeout: 5_000 });
  // A new tab takes nothing with it.
  const [tab] = await Promise.all([page.context().waitForEvent("page"), popup.getByTestId("web-quick-title").click({ modifiers: ["ControlOrMeta"] })]);
  await tab.close();
  await expect(page).toHaveURL(/\/app$/);
  await expect(popup).toBeVisible();
  // Still the same frame, never loaded again.
  await expect(popup.frameLocator('iframe[data-web-popup="donate"]').locator("[data-e2e-sending]")).toBeAttached();
  // The gift is through: the title opens the page again.
  await mark(false);
  await popup.getByTestId("web-quick-title").click();
  await expect(page).toHaveURL(/\/cause\/v3-90001$/);
  await expect(popup).toHaveCount(0);
});

test("a cause with no comments shows none, and says nothing about them", async ({ page, baseURL }) => {
  test.setTimeout(120_000);
  const { release } = await gifts(page, baseURL!, "dark", "en", "90001", false);
  release();
  await page.setViewportSize({ width: 1440, height: 900 });
  await openQuickDonate(page);
  const popup = page.getByTestId("web-quick-donate");
  await expect(popup.getByTestId("web-quick-recent").first().locator("li:visible")).toHaveCount(4);
  await expect(popup.getByTestId("web-quick-comments")).toHaveCount(0);
  await popup.getByTestId("web-quick-read-story").click();
  await expect(popup.getByTestId("web-quick-recent").last().locator("li")).toHaveCount(4);
  await expect(popup.getByText("See all comments")).toHaveCount(0);
});
