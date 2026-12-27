import { existsSync, readFileSync } from "node:fs";
import { expect, test, type Locator, type Page } from "@playwright/test";
import { causeOrganizerCopy } from "../lib/i18n/cause-organizer";
import { readyBar, streamedIn } from "./helpers";
import { screenModules } from "./screen-modules";

// Owner, 20 Dec 2026 ("kalau yg tampilan dekstop ya harus di adjust juga jangan seperti tampilan hp"): on a computer with
// the web version on, Notifications and Saved causes draw their own web layout (title row, wide content) instead of the
// 480 px phone column; the phone screen stays mounted underneath, out of sight. A narrow window, and a computer without
// the web version, keep the phone screens. Your causes is a tab of the profile (owner, 24 Dec 2026).

test.use({ isMobile: false, hasTouch: false });

test.beforeEach(({ baseURL }) => {
  test.skip(!["localhost", "127.0.0.1", "[::1]"].includes(new URL(baseURL!).hostname), "The web version harness runs only on development and CI servers");
});

const webOn = (page: Page, baseURL: string) => page.context().addCookies([{ name: "salapi_view", value: "web", url: baseURL }]);

/** The texts and buttons of Your causes that do not fit their own box. */
const cutIn = (page: Page) => page.getByTestId("you-tabs").evaluate(node => [...node.querySelectorAll("div, article, h3, p, a, button, b, small")]
  .filter(item => item.scrollWidth > item.clientWidth + 1 && getComputedStyle(item).display !== "inline").map(item => item.textContent));

test("Notifications on a computer is the web layout, with the guest state in its main column", async ({ page, baseURL }) => {
  await webOn(page, baseURL!);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/notifications"); await streamedIn(page);
  const web = page.locator("[data-web-notifications]");
  await expect(web).toBeVisible({ timeout: 30_000 });
  await expect(web.getByRole("heading", { level: 1, name: "Notifications" })).toBeVisible();
  // No session on these servers: the phone screen's sign-in state, in the web column, coming back here after sign-in.
  await expect(web.getByRole("heading", { name: "Sign in to see notifications" })).toBeVisible();
  await expect(web.getByRole("link", { name: "Sign in" })).toHaveAttribute("href", "/signin?next=%2Fnotifications");
  // The title starts at the shared web column, not inside a 480 px phone frame.
  const title = await web.getByRole("heading", { level: 1 }).boundingBox();
  expect(title!.x).toBeCloseTo(72, 0);
  await expect(web.locator("~ *").first()).toBeHidden();
});

test("a narrower window keeps the phone Notifications, and without the web version nothing changes", async ({ page, baseURL }) => {
  await webOn(page, baseURL!);
  await page.setViewportSize({ width: 900, height: 800 });
  await page.goto("/notifications"); await streamedIn(page);
  await expect(page.getByRole("heading", { name: "Sign in to see notifications" }).first()).toBeVisible({ timeout: 30_000 });
  await expect(page.locator("[data-web-notifications]")).toBeHidden();

  await page.context().clearCookies();
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/notifications");
  await expect(page.getByRole("heading", { name: "Sign in to see notifications" })).toBeVisible({ timeout: 30_000 });
  await expect(page.locator("[data-web-notifications]")).toHaveCount(0);
});

test("the old address of Your causes opens the profile on that tab", async ({ page }) => {
  await page.goto("/manage");
  await expect(page).toHaveURL(/\/you\?tab=causes$/, { timeout: 30_000 });
});

test("Your causes fits a phone in every language: whole titles, both balances, and what waits first", async ({ page, baseURL }) => {
  test.setTimeout(120_000);
  await page.setViewportSize({ width: 360, height: 740 });
  for (const locale of ["en", "tl", "id", "vi"]) {
    await page.context().addCookies([{ name: "salapi_locale", value: locale, url: baseURL! }]);
    for (const [causes, shown] of [["many", 4], ["money", 3], ["old", 3], ["xlm", 1]] as const) {
      await page.goto(`/qa-your-causes?causes=${causes}`);
      const cards = page.getByTestId("you-tabs").locator("[data-cause]");
      await expect(cards).toHaveCount(shown, { timeout: 30_000 });
      if (causes === "many" || causes === "money") await expect(cards.first()).toHaveAttribute("data-cause", "v5-3");
      expect(await cutIn(page), `${locale} ${causes}`).toEqual([]);
      expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), `${locale} ${causes}`).toBe(0);
    }
  }
});

test("Your causes fits every computer width in every language, with nothing over its neighbour", async ({ page, baseURL }) => {
  test.setTimeout(180_000);
  await webOn(page, baseURL!);
  for (const locale of ["en", "tl", "id", "vi"]) {
    await page.context().addCookies([{ name: "salapi_locale", value: locale, url: baseURL! }]);
    for (const causes of ["one", "act", "money", "many", "old", "xlm"]) {
      await page.setViewportSize({ width: 1440, height: 900 });
      await page.goto(`/qa-your-causes?causes=${causes}`);
      const rows = page.getByTestId("you-tabs").locator("[data-cause]");
      await expect(rows).toHaveCount({ one: 1, act: 3, money: 3, many: 5, old: 3, xlm: 1 }[causes]!, { timeout: 30_000 });
      for (const width of [1024, 1180, 1280, 1440]) {
        await page.setViewportSize({ width, height: 900 });
        const where = `${locale} ${causes} ${width}`;
        expect(await cutIn(page), where).toEqual([]);
        // Every part stands inside its row, and the row inside the window.
        expect(await rows.evaluateAll(items => items.flatMap(item => { const row = item.getBoundingClientRect();
          return [...item.querySelectorAll("h3, p, a, button, small, b, span")].filter(part => { const box = part.getBoundingClientRect(); return box.width > 0 && (box.right > row.right + 1 || box.bottom > row.bottom + 1); }).map(part => part.textContent); })), where).toEqual([]);
        expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), where).toBeLessThanOrEqual(0);
        // The status and the number of donors stay on one line each, and a button on at most two.
        expect(await rows.locator("a, button").evaluateAll(items => items.filter(item => item.getBoundingClientRect().height > 72).map(item => item.textContent)), where).toEqual([]);
      }
    }
  }
});

test("the Ongoing and Done switch keeps the keyboard's focus, and Show more hands it to the first cause it brings", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/qa-your-causes?causes=many");
  const tabs = page.getByTestId("you-tabs"), cards = tabs.locator("[data-cause]"), done = tabs.getByRole("button", { name: /^Done/ });
  await expect(cards).toHaveCount(4, { timeout: 30_000 });
  await done.focus();
  await page.keyboard.press("Enter");
  await expect(done).toHaveAttribute("aria-pressed", "true");
  await expect(cards).toHaveCount(3);
  await expect(done).toBeFocused();
  await tabs.getByRole("button", { name: /^Ongoing/ }).click();
  const more = tabs.getByRole("button", { name: "Show 3 more" });
  await more.focus();
  await page.keyboard.press("Enter");
  await expect(cards).toHaveCount(7);
  await expect(cards.nth(4)).toBeFocused();
});

/** Answers the organizer's own history of a cause (readOwnedCauseHistory), which needs their account. */
async function answerHistory(page: Page, rows: (routeId: string) => unknown[] | Promise<unknown[]>) {
  const manifest = [".next/server/server-reference-manifest.json", ".next/dev/server/server-reference-manifest.json"].find(existsSync)!;
  const names = new Map(Object.entries(JSON.parse(readFileSync(manifest, "utf8")).node as Record<string, { exportedName: string }>).map(([id, value]) => [id, value.exportedName]));
  await page.route("**/*", async route => {
    if (names.get(route.request().headers()["next-action"] ?? "") !== "readOwnedCauseHistory") return route.fallback();
    const items = await rows(/v\d-\d+/.exec(route.request().postData() ?? "")?.[0] ?? "");
    return route.fulfill({ contentType: "text/x-component", body: `0:{"a":"$@1","f":"","i":false}\n1:${JSON.stringify(items)}\n` });
  });
}

test("Money and history does not move its buttons when the history arrives", async ({ page, baseURL }) => {
  const history = Array.from({ length: 6 }, (_, index) => ({ id: `out:${index}`, kind: "out", at: Date.UTC(2026, 11, 20 - index, 8), units: "150000000", fees: { salapi: "3157894", organizer: "4736842" }, note: "Tents and rope for 30 families", hash: "a".repeat(64) }));
  for (const web of [false, true]) {
    if (web) await webOn(page, baseURL!);
    let answer = () => {};
    const asked = new Promise<void>(resolve => { answer = resolve; });
    await answerHistory(page, async () => { await asked; return history; });
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.setViewportSize(web ? { width: 1440, height: 900 } : { width: 390, height: 844 });
    await page.goto("/qa-your-causes?causes=act");
    await page.locator('[data-cause="v5-3"]').getByTestId("cause-balances").click();
    const sheet = page.getByRole("dialog", { name: "Money and history" }), withdraw = sheet.getByRole("link", { name: "Withdraw to your exchange" });
    await expect(sheet.getByRole("status", { name: "Loading…" })).toBeVisible();
    await expect.poll(async () => { const [a, b] = [await withdraw.boundingBox(), (await page.waitForTimeout(100), await withdraw.boundingBox())]; return a!.y - b!.y; }).toBe(0);
    const before = (await withdraw.boundingBox())!.y;
    answer();
    await expect(sheet.getByTestId("cause-history").getByRole("listitem")).toHaveCount(4);
    expect((await withdraw.boundingBox())!.y, web ? "computer" : "phone").toBe(before);
    await page.unrouteAll({ behavior: "ignoreErrors" });
  }
});

// Owner, 26 Dec 2026: donors and the organizer see the fees cut from each withdrawal.
test("the fees of a withdrawal take one line on a small phone in every language, stand under the row's own text where there is room, and a large one never breaks inside a figure", async ({ page, baseURL }) => {
  test.setTimeout(120_000);
  const row = { kind: "out", at: Date.UTC(2026, 11, 20, 8), note: "Tents and rope", hash: "a".repeat(64) }, usual = { units: "14000000000", fees: { salapi: "297900000", organizer: "595700000" } };
  await answerHistory(page, () => [{ ...row, id: "out:3", ...usual }, { ...row, id: "out:2", ...usual, returned: true, fees: { ...usual.fees, returned: true } }, { ...row, id: "out:1", units: usual.units },
    { ...row, id: "out:0", units: "1234567890000", fees: { salapi: "26266340000", organizer: "52532680000" } }]);
  // `card`: the list's width inside the card of a cause's own page (286px), less 10px: letters are a little wider on Linux and phones than on Windows. `inset`: from the row's text to the fees.
  for (const { width, card, inset, web } of [{ width: 360, inset: -48 }, { width: 360, card: 276, inset: -48 }, { width: 390, inset: 0 }, { width: 1366, inset: 0, web: true }]) {
    if (web) await webOn(page, baseURL!);
    await page.setViewportSize({ width, height: 768 });
    for (const locale of ["en", "tl", "id", "vi"]) {
      const at = `${width}${card ? `, a ${card}px card` : ""}, ${locale}`;
      await page.context().addCookies([{ name: "salapi_locale", value: locale, url: baseURL! }]);
      await page.goto("/qa-your-causes?causes=act");
      await page.locator('[data-cause="v5-3"]').getByTestId("cause-balances").click();
      const list = page.getByTestId("cause-history"), lines = list.getByTestId("withdrawal-fees");
      await expect(lines).toHaveCount(4);
      await expect(lines.first()).toContainText(/\$29\.79.*\$59\.57/);
      if (card) await list.evaluate((node, px) => { node.style.width = `${px}px`; }, card);
      const drawn = await lines.evaluateAll(nodes => nodes.map(node => {
        const text = document.createRange(), box = node.getBoundingClientRect(); text.selectNodeContents(node);
        return { lines: Math.round(box.height / parseFloat(getComputedStyle(node).lineHeight)),
          inset: Math.round(text.getBoundingClientRect().left - node.closest("li")!.querySelector("b")!.getBoundingClientRect().left),
          whole: [...node.querySelectorAll("span")].every(part => part.getClientRects().length === 1 && part.getBoundingClientRect().right <= box.right + .5) };
      }));
      expect(drawn.slice(0, 3), at).toEqual(Array(3).fill({ lines: 1, inset, whole: true }));
      expect(drawn[3], `${at}, a large withdrawal`).toMatchObject({ inset, whole: true });
      expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), at).toBe(0);
    }
  }
});

test("an earlier cause has the same History button, with what it raised, its own fee, and its own money", async ({ page, baseURL }) => {
  test.setTimeout(120_000);
  const hash = "a".repeat(64), at = Date.UTC(2026, 11, 20, 8);
  await answerHistory(page, routeId => routeId === "v4-1" ? [{ id: "fee:0", kind: "moved", fee: true, at, units: "25100000", hash }, { id: "out:0", kind: "out", at, units: "477100000", fees: { salapi: "10260214", organizer: "25100000" }, hash }]
    : routeId === "v2-61" ? [{ id: "out:0", kind: "out", at, units: "4541500000", fees: { salapi: "95610526", organizer: "143415789" }, hash, stage: 1 }] : []);
  for (const web of [false, true]) {
    if (web) await webOn(page, baseURL!);
    await page.setViewportSize(web ? { width: 1440, height: 900 } : { width: 390, height: 844 });
    const sheet = page.getByRole("dialog", { name: "Money and history" }), rows = sheet.getByTestId("cause-history").getByRole("listitem");
    await page.goto("/qa-your-causes?causes=old");
    const cards = page.getByTestId("you-tabs").locator("[data-cause]");
    await expect(cards).toHaveCount(3, { timeout: 30_000 });
    await expect(cards.getByRole("button", { name: /^History of / })).toHaveCount(3);
    await expect(cards.getByTestId("cause-balances")).toHaveCount(0);
    // The next step keeps its own place above the card, so the footer is the history and the page.
    await expect(page.locator('[data-cause="v4-3"]')).toContainText("Share your cause");
    await page.locator('[data-cause="v4-1"]').getByRole("button", { name: /^History of / }).click();
    await expect(sheet).toContainText("This cause's donations");
    await expect(sheet).toContainText("$50.22");
    await expect(rows.first()).toContainText("$2.51 fee paid to you");
    await expect(rows.nth(1)).toContainText("$47.71 withdrawn");
    await expect(sheet.getByTestId("withdrawal-fees")).toHaveText("Fees: Salapi 2% $1.02 · organizer $2.51");
    await expect(sheet).not.toContainText(/To withdraw|Fee and tips|exchange/);
    await sheet.getByRole("button", { name: "Close" }).click();
    await expect(sheet).toHaveCount(0);
    await page.locator('[data-cause="v4-3"]').getByRole("button", { name: /^History of / }).click();
    await expect(sheet).toContainText("No withdrawals yet.");

    // Causes that held Testnet XLM say XLM, in the sheet too, and one cause alone has the button beside its step.
    await page.goto("/qa-your-causes?causes=xlm");
    await expect(cards).toHaveCount(1, { timeout: 30_000 });
    await cards.getByRole("button", { name: /^History of / }).click();
    await expect(sheet).toContainText("936.40 XLM");
    await expect(rows.filter({ hasText: "withdrawn" })).toContainText("454.15 XLM withdrawn");
    await expect(sheet.getByTestId("withdrawal-fees")).toHaveText("Fees: Salapi 2% 9.56 XLM · organizer 14.34 XLM");
    await expect(sheet).not.toContainText("$");
  }
});

test("Your causes on a computer: rows with the balances beside them, their sheet, and a profile card the menu never covers", async ({ page, baseURL }) => {
  await webOn(page, baseURL!);
  const hash = "a".repeat(64), at = Date.UTC(2026, 11, 20, 8);
  await answerHistory(page, routeId => routeId === "v5-4" ? [{ id: "moved:a", kind: "moved", at, units: "1481000000", hash }] : [{ id: "out:1", kind: "out", at, units: "1900000000", fees: { salapi: "40000000", organizer: "60000000" }, note: "Tents and rope", hash }]);
  await page.setViewportSize({ width: 1440, height: 700 });
  await page.goto("/qa-your-causes?causes=many");
  const rows = page.getByTestId("you-tabs").locator("[data-cause]");
  await expect(rows).toHaveCount(5, { timeout: 30_000 });
  await rows.first().getByTestId("cause-balances").click();
  const sheet = page.getByRole("dialog", { name: "Money and history" });
  await expect(sheet.getByRole("link", { name: "Withdraw to your exchange" })).toHaveAttribute("href", "/manage/v5-3/withdraw");
  await expect(sheet.getByTestId("cause-history")).toContainText("$190.00 withdrawn");
  await sheet.getByRole("button", { name: "Close" }).click();
  await expect(sheet).toHaveCount(0);
  // The same list tells the organizer what of their fee and tips already moved.
  await page.getByRole("button", { name: /^Done/ }).click();
  await page.locator('[data-cause="v5-4"]').getByTestId("cause-balances").click();
  await expect(sheet.getByTestId("cause-history").getByRole("listitem").first()).toContainText("$148.10 moved to Personal");
  await expect(sheet).toContainText("Already moved out of this cause.");
  await sheet.getByRole("button", { name: "Close" }).click();
  await expect(sheet).toHaveCount(0);

  // The ongoing ones make the page long enough to scroll.
  await page.getByRole("button", { name: /^Ongoing/ }).click();
  await page.mouse.move(900, 400);
  await page.mouse.wheel(0, 600);
  const card = page.locator("[data-profile-state]").first(), menu = page.locator("nav.sl-tabbar");
  await expect.poll(async () => Math.round((await card.boundingBox())!.y)).toBe(76);
  await expect.poll(async () => { const bar = (await menu.boundingBox())!; return bar.y + bar.height; }).toBeLessThan(76);
});

test("Saved causes on a computer shows Donate's cards, and a bookmark takes one off", async ({ page, baseURL }) => {
  test.skip(process.env.NEXT_PUBLIC_LOCAL_PREVIEW !== "1", "Saved causes without an account reads the local preview's list only");
  await webOn(page, baseURL!);
  await page.addInitScript(() => localStorage.setItem("salapi.local-preview.prototype-causes.v1", JSON.stringify(["mei", "bantayan", "water-point"])));
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/saved");
  const web = page.locator("[data-web-saved]");
  await expect(web).toBeVisible({ timeout: 30_000 });
  await expect(web.getByRole("heading", { level: 1, name: "Saved causes" })).toBeVisible();
  await expect(web.locator("article")).toHaveCount(3);
  await expect(web.getByRole("link", { name: "Donate" })).toHaveCount(3);
  await expect(web.locator("~ *").first()).toBeHidden();
  await web.getByRole("button", { name: /^Remove .+ from saved causes$/ }).first().click();
  await expect(web.locator("article")).toHaveCount(2);
});

// ── Claim and refund of an earlier cause (v2 to v4): the real screen alone, its server actions answered here ─────────

const manageEdges = {
  "app/cause-v2-actions": "window.actions",
  "components/I18nProvider": "{ useT: () => ({ locale: window.locale, t: key => key }) }",
  "components/MarketPricesProvider": "{ useMarketPrices: () => ({ prices: null }) }",
  "components/XlmDisplayProvider": "{ useXlmDollarsOnly: () => false }",
  "components/WebView": "{ useWebView: () => false, useWebLayoutShown: () => false, WebColumn: props => props.children }",
  "lib/passkey-approval": "{ usePasskeyCustody(){}, startPasskeyApproval: () => window.approve?.() ?? null, passkeyApprovalMessage: outcome => 'approval ' + outcome }",
  "lib/ui/private-cache": "{ invalidateMoneyReads(){} }",
  "lib/ui/useGoBack": "{ useGoBack: () => () => {} }",
  "lib/ui/useExitFlow": "{ useExitFlow: () => () => {} }",
  "next/navigation": "{ useRouter: () => router, usePathname: () => location.pathname }",
  "@stellar/stellar-sdk": "{ StrKey: {} }",
};
const manageModules = screenModules(["components/screens/CauseV2ManageScreen"], { ...manageEdges,
  "components/screens/CauseV2EditScreen": "{ CauseV2EditTabs: () => null, causeV2EditStatus: () => '', useCauseV2EditLeft: () => ({ left: null }) }" });
type Section = "payout" | "refund" | "settings";
/** `answers`: what each server action does, as page code; every call is kept in `window.asked`. */
async function openManage(page: Page, section: Section, answers: string, locale = "en") {
  page.on("pageerror", error => { throw error; });
  await page.route("http://manage.test/**", route => route.fulfill({ contentType: "text/html", body: "<div class='sl-app-frame'><div id='root'></div><div id='phone-layer'></div></div>" }));
  await page.goto(`http://manage.test/manage/v4-1/${section}`);
  const wallet = "G".padEnd(56, "A"), released = section === "payout", hash = "ab12cd34".repeat(8);
  const campaign = { id: "1", title: "Clean water for Leyte", category: "Community", summary: "Clean water after the storm.",
    config: { creator: wallet, beneficiary: wallet, token: "", organizerFeeBps: 400, fundingDeadline: "4102444800", recurring: false }, metadataUri: "", metadataHash: "0".repeat(64), photoCount: 0, createdAt: "1796079291",
    state: { payout: "Released", refund: "Refundable", settings: "Funding" }[section], total: "1000000000", netTotal: "940000000", donorCount: 4, goal: "1000000000", escrow: "1000000000",
    stages: [{ amount: "1000000000", dueDate: "0", title: "One-time goal", funded: "940000000", grossFunded: "1000000000", vaultFee: "10000000", salapiFee: "10000000", organizerFee: "40000000", proofHash: "0".repeat(63) + "1",
      proofUri: "", reviewDeadline: "1797000000", ratingsCount: 3, ratingsSum: 15, approved: released, released, approvedAt: released ? "1797000000" : null }],
    currentStage: 0, fundingClosedAt: null, lastReleaseAt: null, paused: false, unlisted: false, refundStarted: false, feeClaims: [null] };
  await page.addScriptTag({ content: `window.locale = ${JSON.stringify(locale)}; window.asked = []; const router = { push(){}, replace(){}, refresh(){}, prefetch(){} };
    const review = { ok: true, intentId: "33333333-3333-4333-8333-333333333333", campaignId: "1", stageIndex: 0, stageTitle: "One-time goal", amountStroops: "40000000", feeStroops: "100000" }, campaign = ${JSON.stringify(campaign)};
    const hash = "${hash}", link = "https://stellar.expert/explorer/testnet/tx/" + hash, lost = async () => { throw new TypeError("Failed to fetch"); };
    const base = { causeV2ReadPayout: async () => ({ ok: true, owner: ${section !== "refund"}, campaign, kycApproved: true, testnetKycWaivedAt: null, testnetKycWaiverEnabled: false, claimHold: null, feeHold: null, now: "1798000000" }),
      causeV2ReadPendingOperation: async () => ({ ok: true, pending: null }), causeV2PendingManageAction: async () => ({ ok: true, pending: null, link: "" }),
      causeV2PrepareRefund: async () => review, causeV2PrepareClaimFee: async () => review, causeV2PrepareManageAction: async () => review, ${answers} };
    window.actions = new Proxy({}, { get: (_, name) => async (...args) => { window.asked.push(name); if (!base[name]) throw Error("Not answered: " + name); return base[name](...args); } });
    ${manageModules}
    require('react-dom/client').createRoot(document.getElementById('root')).render(require('react').createElement(require('@/components/screens/CauseV2ManageScreen').default,
      { routeId: 'v4-1', campaign, section: '${section}', asset: 'USDC' }));` });
}
const askedFor = (page: Page, name: string) => page.evaluate(wanted => (window as unknown as { asked: string[] }).asked.filter(each => each === wanted).length, name);
const CONFIRM = "Confirm Testnet transaction";

for (const [section, first, sheetButton, write] of [["payout", /^Claim \$/, CONFIRM, "causeV2ConfirmClaimFee"], ["refund", "Review refund", CONFIRM, "causeV2ConfirmRefund"],
  ["settings", "End this cause", "End cause", "causeV2ConfirmManageAction"]] as const) test(`a tap that lands as the review opens approves nothing (${section})`, async ({ page }) => {
  await openManage(page, section, `${write}: async () => ({ ok: true, hash, link }),`);
  await page.getByRole("button", { name: first }).click();
  const approve = page.getByRole("dialog").getByRole("button", { name: sheetButton });
  // The rest of a hurried row of taps, on the button that came under the finger.
  await approve.click(); await approve.click();
  expect(await askedFor(page, write)).toBe(0);
  await readyBar(page).getByRole("button", { name: sheetButton }).click();
  await expect.poll(() => askedFor(page, write)).toBe(1);
});

for (const locale of ["en", "tl", "id", "vi"] as const) test(`a refund whose answer never comes says so and can be tried again or left (${locale})`, async ({ page }) => {
  const c = causeOrganizerCopy(locale), sheet = page.getByRole("dialog");
  // Nothing can be read back either: the connection is gone.
  await openManage(page, "refund", "causeV2ConfirmRefund: lost, causeV2CheckReview: lost,", locale);
  await page.getByRole("button", { name: c("Review refund") }).click();
  await readyBar(page).getByRole("button", { name: c(CONFIRM) }).click();
  await expect(sheet.getByRole("alert")).toHaveText(c("The answer didn't arrive. Try again, it won't be sent twice."));
  await expect(sheet.getByRole("button", { name: c(CONFIRM) })).toBeEnabled();
  await sheet.getByRole("button", { name: c("Cancel") }).click();
  await expect(sheet).toHaveCount(0);
});

test("a lost answer is read back from what the review did: confirmed, still confirming, or not sent", async ({ page }) => {
  const sheet = page.getByRole("dialog"), approve = async () => { await page.getByRole("button", { name: "Review refund" }).click(); await readyBar(page).getByRole("button", { name: CONFIRM }).click(); };
  await openManage(page, "refund", "causeV2ConfirmRefund: lost, causeV2CheckReview: async (id, action) => ({ ok: id === review.intentId && action === 'refund', operation: { ok: true, hash, link } }),");
  await approve();
  await expect(sheet).toHaveCount(0);
  // What Payout says once it opens, where a confirmed refund goes.
  expect(await page.evaluate(() => Object.values(sessionStorage))).toEqual(["Refund confirmed"]);

  await openManage(page, "refund", "causeV2ConfirmRefund: lost, causeV2CheckReview: async () => ({ ok: true, operation: { ok: false, pending: true, hash, link, error: 'x' } }), causeV2CheckOperation: lost,");
  await approve();
  const check = sheet.getByRole("button", { name: "Check transaction status" });
  await expect(check).toBeEnabled();
  await expect(sheet.getByRole("button", { name: CONFIRM })).toHaveCount(0);
  // The check's own answer is lost too: the transaction is still there to check.
  await check.click();
  await expect(sheet).toContainText("Check your connection and try again.");
  await expect(check).toBeEnabled();
  expect(await askedFor(page, "causeV2ConfirmRefund")).toBe(1);

  await openManage(page, "refund", "causeV2ConfirmRefund: lost, causeV2CheckReview: async () => ({ ok: true, operation: null }),");
  await approve();
  await expect(sheet.getByRole("alert")).toHaveText("The answer didn't arrive. Try again, it won't be sent twice.");
  await expect(sheet.getByRole("button", { name: CONFIRM })).toBeEnabled();
});

test("a passkey approves a refund once: asked again after a lost answer, the server says what it did", async ({ page }) => {
  // The window approves the review the first time; opened for one already used, it could only say "expired".
  await openManage(page, "refund", `causeV2CheckReview: lost, causeV2ConfirmRefund: () => window.asked.filter(name => name === "causeV2ConfirmRefund").length === 1 ? lost() : { ok: true, hash, link },`);
  await page.evaluate(() => { let approvals = 0; Object.assign(window, { approve: () => ({ wait: async () => approvals++ ? "expired" : "signed" }) }); });
  await page.getByRole("button", { name: "Review refund" }).click();
  const sheet = page.getByRole("dialog"), confirm = readyBar(page).getByRole("button", { name: CONFIRM });
  await confirm.click();
  await expect(sheet.getByRole("alert")).toHaveText("The answer didn't arrive. Try again, it won't be sent twice.");
  await confirm.click();
  await expect(sheet).toHaveCount(0);
  expect(await page.evaluate(() => Object.values(sessionStorage))).toEqual(["Refund confirmed"]);
});

test("a refused review that is confirmed again asks for a new one, not to try again", async ({ page }) => {
  await openManage(page, "refund", `causeV2ConfirmRefund: async () => window.asked.filter(name => name === "causeV2ConfirmRefund").length === 1
    ? { ok: false, error: "The refund changed." } : { ok: false, pending: true, hash: null, link: null, error: "x" },`);
  await page.getByRole("button", { name: "Review refund" }).click();
  const sheet = page.getByRole("dialog"), confirm = readyBar(page).getByRole("button", { name: CONFIRM });
  await confirm.click();
  await expect(sheet).toContainText("The refund changed.");
  await confirm.click();
  await expect(sheet.getByRole("alert")).toHaveText("This confirmation expired or was already used. Review the action again.");
});

test("Review whose answer is lost frees its button and says so", async ({ page }) => {
  await openManage(page, "refund", "causeV2PrepareRefund: lost,");
  await page.getByRole("button", { name: "Review refund" }).click();
  await expect(page.getByRole("alert")).toHaveText("Check your connection and try again.");
  await expect(page.getByRole("button", { name: "Review refund" })).toBeEnabled();
});

// ── The same earlier causes on the web version: their computer layout (25 Dec 2026) ─────────────────────────────────

// Manage of a v2 to v4 cause opened a 480 px phone column in an empty window, where Cause v5's Manage fills it. No test
// account runs one, so the real screens are drawn into a served page (its shell, menu and styles), their own CSS beside them.
const olderCss = { manage: "components/screens/CauseV2ManageScreen.module.css", parts: "components/screens/CauseOrganizerParts.module.css", doodle: "components/screens/PrototypeDoodle.module.css" };
const olderScreens = screenModules(["CauseV2ManageScreen", "CauseV2EditScreen", "CauseV2ActivityManageScreen", "CauseCreateLiveScreen"].map(name => `components/screens/${name}`), { ...manageEdges,
  "app/cause-v2-edit-actions": "window.actions", "app/cause-v2-updates-actions": "window.actions", "app/xlm-value-actions": "window.actions", "lib/supabase/client": "{}",
  "components/WebView": "{ useWebView: () => true, useWebLayoutShown: () => true, WebColumn: ({ className, children }) => require('react').createElement('div', { className, 'data-web-column': '' }, children) }",
  ...Object.fromEntries(Object.entries(olderCss).map(([name, file]) => [file, `{__esModule:true,default:new Proxy({},{get:(_,key)=>'${name}-'+key})}`])),
});
const olderStyles = () => Object.entries(olderCss).map(([name, file]) => readFileSync(file, "utf8")
  .replace(/:global\(([^()]*)\)|\.([a-zA-Z][\w-]*)/g, (_, plain?: string, own?: string) => plain ?? `.${name}-${own}`)).join("\n");

const older = (state: string) => { const wallet = "G".padEnd(56, "A"), paid = state === "Released"; return { id: "1", title: "Clean water for Leyte", category: "Community", summary: "Clean water after the storm.",
  config: { creator: wallet, beneficiary: wallet, token: "", organizerFeeBps: 400, fundingDeadline: "4102444800", recurring: false }, metadataUri: "", metadataHash: "0".repeat(64), photoCount: 1, createdAt: "1796079291",
  state, total: "1000000000", netTotal: "940000000", donorCount: 4, goal: "2000000000", escrow: "1000000000", currentStage: 0, fundingClosedAt: null, lastReleaseAt: null, paused: false, unlisted: false, refundStarted: false, feeClaims: [null],
  stages: [{ amount: "2000000000", dueDate: "0", title: "One-time goal", funded: "940000000", grossFunded: "1000000000", vaultFee: "10000000", salapiFee: "10000000", organizerFee: "40000000", proofHash: paid ? "0".repeat(63) + "1" : "",
    proofUri: "", reviewDeadline: "0", ratingsCount: 0, ratingsSum: 0, approved: paid, released: paid, approvedAt: null }] }; };
const olderUpdates = ["The filters arrived", "Two wells are open"].map((title, index) => ({ id: `${index}`.repeat(8), title, body: "Volunteers carried them up on Saturday.", media: [], createdAt: "2026-12-20T02:00:00.000Z" }));
/** Each screen: its component, what the page hands it, and whether its address keeps the menu (lib/ui/app-tabs.ts). */
const OLDER = {
  hub: ["CauseV2ManageScreen", { section: "hub" }, true], payout: ["CauseV2ManageScreen", { section: "payout" }, true],
  updates: ["CauseV2ActivityManageScreen", { section: "updates", owner: true, updates: olderUpdates, updatesAvailable: true, editing: null, donations: [], donationsAvailable: true }, true],
  donations: ["CauseV2ActivityManageScreen", { section: "donations", owner: true, updates: [], updatesAvailable: true, editing: null, donationsAvailable: true,
    donations: [{ id: "1", donor: "@tester", confirmedAt: "2026-12-20T02:00:00.000Z", grossStroops: "50000000", amountUsd: "5" }] }, true],
  edit: ["CauseV2EditScreen", { section: "edit", goalUsdCents: 20000, payoutUsername: "tester", story: "Clean water after the storm.", owner: true }, false],
  goal: ["CauseV2EditScreen", { section: "goal", goalUsdCents: 20000, payoutUsername: "tester", story: null, owner: true }, false],
  settings: ["CauseV2ManageScreen", { section: "settings" }, false], proof: ["CauseV2ManageScreen", { section: "proof" }, false], claim: ["CauseV2ManageScreen", { section: "claim" }, false],
  "new update": ["CauseV2ActivityManageScreen", { section: "update-form", owner: true, updates: [], updatesAvailable: true, editing: null, donations: [], donationsAvailable: true }, false],
} as const;
const LIVE = ["CauseCreateLiveScreen", { causeHref: "/cause/v5-1", link: "https://salapi.app/cause/v5-1", title: "Clean water for Leyte", category: "Community", coverSrc: null,
  summary: "Clean water after the storm.", organizer: "@tester", goalCents: 20000, endsAt: "2100-01-01T00:00:00.000Z" }, false] as const;
async function openOlder(page: Page, name: keyof typeof OLDER | "live", locale = "en") {
  const [component, props, menu] = name === "live" ? LIVE : OLDER[name];
  await page.route("**/_next/static/**/*.js*", route => route.abort());
  await page.goto(menu ? "/privacy" : "/docs", { waitUntil: "domcontentloaded" });
  await page.addStyleTag({ content: olderStyles() });
  await page.evaluate(`(() => { document.documentElement.lang = "${locale}"; window.locale = "${locale}"; const router = { push(){}, replace(){}, refresh(){}, prefetch(){} };
    const campaign = ${JSON.stringify(older(name === "payout" ? "Released" : "Funding"))};
    const answers = { causeV2ReadPayout: async () => ({ ok: true, owner: true, campaign, kycApproved: true, testnetKycWaivedAt: null, testnetKycWaiverEnabled: false, claimHold: null, feeHold: null, now: "1798000000" }) };
    window.actions = new Proxy({}, { get: (_, name) => answers[name] ?? (async () => ({ ok: true, pending: null, link: "" })) });
    ${olderScreens}
    window.fetch = async () => new Response("{}");
    document.getElementById("app-content").innerHTML = "<div id='older'></div>";
    require("react-dom/client").createRoot(document.getElementById("older")).render(require("react").createElement(require("@/components/screens/${component}").default,
      { routeId: "v4-1", campaign, asset: "USDC", ...${JSON.stringify(props)} })); })()`);
  await expect(page.locator("#older h1")).toBeVisible();
}
const boxOf = async (at: Locator) => (await at.boundingBox())!;

for (const [width, height] of [[1440, 900], [1536, 709], [1024, 700]]) test(`Manage of an earlier cause fills a computer's window: ${width} x ${height}`, async ({ page, baseURL }) => {
  test.setTimeout(120_000);
  await webOn(page, baseURL!);
  await page.setViewportSize({ width, height });
  // Every language where the room beside the menu is the narrowest.
  for (const locale of width === 1024 ? ["tl", "id", "vi", "en"] : ["en"]) for (const name of Object.keys(OLDER) as (keyof typeof OLDER)[]) {
    await page.context().addCookies([{ name: "salapi_locale", value: locale, url: baseURL! }]);
    await openOlder(page, name, locale);
    expect(await page.locator("#older :is(h1, h2, strong, small, button)").evaluateAll(all => all.filter(at => at.textContent && at.scrollWidth > at.clientWidth + 1 && getComputedStyle(at).display !== "inline").map(at => at.textContent)), `${name} ${locale}: every word fits`).toEqual([]);
    const frame = await boxOf(page.locator(".sl-app-frame")), title = await boxOf(page.locator("#older h1"));
    expect(frame.width, `${name}: no phone column`).toBe(width);
    expect(await page.locator(".sl-main").evaluate(node => node.scrollWidth - node.clientWidth), `${name}: nothing runs off the side`).toBeLessThanOrEqual(0);
    if (OLDER[name][2]) expect(title.x + title.width, `${name}: the title stands beside the menu`).toBeLessThanOrEqual((await boxOf(page.locator("nav.sl-tabbar"))).x);
    if (name === "hub" || name === "payout") {
      const main = await boxOf(page.locator(".manage-webMain")), side = await boxOf(page.locator(".manage-webSide"));
      expect(side.x - (main.x + main.width), `${name}: the figures stand beside the actions`).toBe(32);
      expect(side.y, name).toBe(main.y);
      expect(main.width, name).toBeGreaterThan(side.width);
      expect(main.x, `${name}: the actions start where the title's row does`).toBe((await boxOf(page.locator("#older main"))).x);
    } else {
      const column = await page.locator("#older main > :not(header)").evaluateAll(parts => parts.map(part => part.getBoundingClientRect()).map(at => [at.width, at.x + at.width / 2]));
      expect(column.length, name).toBeGreaterThan(0);
      for (const [wide, middle] of column) { expect(wide, `${name}: one column`).toBe(560); expect(middle, `${name}: in the middle`).toBeCloseTo(width / 2, 0); }
    }
    const bar = page.locator(".manage-cta");
    expect(await bar.count(), `${name}: the pinned bar`).toBe(["goal", "proof", "claim", "new update"].includes(name) ? 1 : 0);
    if (await bar.count()) expect((await boxOf(bar)).width, `${name}: as wide as the form`).toBe(560);
  }
});

test("a question of an earlier cause's Manage is a card in the middle of a computer's window", async ({ page, baseURL }) => {
  await webOn(page, baseURL!);
  await page.setViewportSize({ width: 1440, height: 900 });
  await openOlder(page, "settings");
  await page.getByRole("button", { name: "End this cause" }).click();
  const sheet = page.getByRole("dialog", { name: "End this cause?" });
  await expect.poll(async () => { const at = await boxOf(sheet); return [at.width, Math.round(at.x + at.width / 2), Math.round(at.y + at.height / 2)]; }).toEqual([480, 720, 450]);
});

// The same card holds the poster of a cause just launched. In a laptop's window its buttons stood on the poster's foot.
test("the poster to share after a launch stands whole above its buttons, however low the window", async ({ page, baseURL }) => {
  await webOn(page, baseURL!);
  await page.setViewportSize({ width: 1366, height: 641 });
  await openOlder(page, "live");
  await page.getByRole("button", { name: "Share cause" }).click();
  const poster = page.getByRole("img", { name: "The poster to share" }), download = page.getByRole("button", { name: "Download" });
  await expect(download).toBeEnabled();
  for (const height of [641, 560, 700, 768, 900]) {
    await page.setViewportSize({ width: 1366, height });
    await expect.poll(async () => { const at = await boxOf(poster); return Math.round((await boxOf(download)).y - at.y - at.height); }, { message: `${height} px high` }).toBe(12);
  }
});
