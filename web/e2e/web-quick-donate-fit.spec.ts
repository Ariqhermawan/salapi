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

/**
 * Opens the harness cause's Quick donate from /causes and reads the slot its donation frame takes. The frame takes the
 * slot's whole column (the box's -16px margins) under its 1px top border; on Done the popup drops the organizer card, and
 * the frame takes its room and the gap under it. Layout sizes, not the on-screen box: the popup still scales in.
 */
async function openQuickDonate(page: Page) {
  const link = page.locator('a[href="/cause/v3-90001"]:not([data-full-story])').filter({ hasText: "Harness cause" }).first();
  // The popup's click handler loads after the page: a click before it opens the cause page, so go back and click again.
  await expect(async () => {
    if (new URL(page.url()).pathname !== "/causes") await page.goto("/causes");
    await page.waitForLoadState("load");
    await page.waitForTimeout(1_500);
    await link.evaluate(anchor => (anchor as HTMLAnchorElement).click());
    await expect(page.getByTestId("web-quick-donate")).toBeVisible({ timeout: 3_000 });
  }).toPass({ timeout: 60_000 });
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
    await expect(donate.getByTestId("type-in-row")).toBeVisible();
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
