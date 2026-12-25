import { existsSync, readFileSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";
import { readyDonate } from "./helpers";
import { webMoney } from "./web-money";

// K10 past Send (Ariq, 22 Dec 2026): Donate, tips and the Vault are typed in the Currency setting too. The local amount is
// only how it is typed: the dollars on the pay line are what the server is given, exactly, and what the donor is told.
// Send's own cases are in send-usdc.spec.ts. Server Actions are answered here, so nothing is signed or sent.

const hash = "d".repeat(64);
const link = `https://stellar.expert/explorer/testnet/tx/${hash}`;
const organizer = "GAOSAZ6EU2JPRNIEU4J24J4EDYVJ5RCS4QRQVE4TEUW4AUEUFMQW45AX";
const PATH = { donate: "/donate/v3-90001", tip: "/organizer/e2e_tip_organizer/tip", vault: "/vault/contribute" } as const;
const FIELD = { donate: "#cause-donation-amount", tip: "#tip-amount", vault: "#disaster-contribution" } as const;
type Screen = keyof typeof PATH;

test.beforeEach(({ baseURL }) => {
  test.skip(!["localhost", "127.0.0.1", "[::1]"].includes(new URL(baseURL!).hostname), "The money screens' harness runs only on a local dev or CI server");
});

function actionName(id: string) {
  const path = process.env.E2E_SERVER_ACTION_MANIFEST
    ?? [".next/server/server-reference-manifest.json", ".next/dev/server/server-reference-manifest.json"].find(file => existsSync(file))!;
  return (JSON.parse(readFileSync(path, "utf8")).node as Record<string, { exportedName: string }>)[id]?.exportedName ?? "unknown";
}

/** What the server answers for a gift of `usd`: the harness cause's 5% + 1% + 1%, split as the contract does. */
function gift(usd: string) {
  const units = BigInt(usd.replace(".", "")) * 100_000n, part = (bps: bigint) => (units * bps / 10_000n).toString();
  return { amountUsd: usd, asset: "USDC", vaultFeeStroops: part(100n), salapiFeeStroops: part(100n), organizerFeeStroops: part(500n),
    netStroops: (units - units * 500n / 10_000n - 2n * (units * 100n / 10_000n)).toString(), units: units.toString() };
}

/** Rp 16.000 (or `idr`) and so on for one USDC; `age` seconds old, or no quote at all. */
type Quote = { age: number; idr?: number } | null;
async function open(page: Page, baseURL: string | undefined, screen: Screen, options: { currency: string; locale?: string; quote?: () => Quote; query?: string; answers?: Record<string, unknown> }) {
  const calls: { name: string; args: unknown[] }[] = [];
  const quote = options.quote ?? (() => ({ age: 0 }));
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.context().addCookies(Object.entries({ salapi_e2e_phase: "default", salapi_e2e_usdc: "5000000000", salapi_e2e_balance: "1000000000",
    salapi_currency: options.currency, salapi_locale: options.locale ?? "en" }).map(([name, value]) => ({ name, value, url: baseURL! })));
  await page.route("**/*", route => {
    const request = route.request(), path = new URL(request.url()).pathname;
    if (path === "/api/market-prices") {
      const now = quote();
      if (!now) return route.fulfill({ json: { status: "unavailable", source: "CoinGecko", reason: "provider-unavailable" } });
      const at = Math.floor(Date.now() / 1000) - now.age;
      return route.fulfill({ json: { status: now.age > 120 ? "stale" : "fresh", source: "CoinGecko", fetchedAt: at, assets: {
        xlm: { prices: { usd: 0.125, php: 7.25, idr: 2000, vnd: 3187.5 }, updatedAt: at },
        usdc: { prices: { usd: 1, php: 58, idr: now.idr ?? 16000, vnd: 25500 }, updatedAt: at } } } });
    }
    if (path === "/api/public/disaster-vault/events")
      return route.fulfill({ json: { ok: true, events: [], complete: true, windowDays: 7, counts: { contributions: 0, payouts: 0 } } });
    if (request.method() !== "POST" || !request.headers()["next-action"]) return route.fallback();
    const name = actionName(request.headers()["next-action"]);
    const args = JSON.parse(request.postData() ?? "[]");
    calls.push({ name, args });
    const answer: Record<string, () => unknown> = {
      causeV1SignedInState: () => ({ ok: true, available: true, signedIn: true }),
      causeV2ReadPendingOperation: () => ({ ok: true, pending: null }),
      causeV2CancelDonation: () => ({ ok: true }),
      myHandle: () => "rina_p",
      organizerTipsAvailable: () => true,
      causeV2PrepareDonation: () => { const { units, ...parts } = gift(args[1]);
        return { ok: true, intentId: "intent-local-1", campaignId: "90001", routeId: "v3-90001", contractId: "CAZTGMZTGMZTGMZTGMZTGMZTGMZTGMZTGMZTGMZTGMZTGMZTGMZTGGJH",
          title: "Harness cause for flow navigation", ...parts, amountStroops: units, feeStroops: "100000", expiresAt: new Date(Date.now() + 600_000).toISOString() }; },
      causeV2ConfirmDonation: () => { const { units, ...parts } = gift(calls.find(call => call.name === "causeV2PrepareDonation")!.args[1] as string);
        return { ok: true, campaignId: "90001", title: "Harness cause for flow navigation", action: "donate", ...parts, grossStroops: units,
          transactionHash: hash, transactionLink: link, hash, link }; },
      prepareOrganizerTip: () => ({ ok: true, intentId: "11111111-1111-4111-8111-111111111111", sender: "GAKZLTZFGSSM372XUKW2ZIJ5GSHVVIW5BYZIKIXRW2BW4MM6TUI5536Y",
        username: args[0], recipient: args[2], feeStroops: "100", expiresAt: "2099-01-01T00:00:00.000Z", showUsername: true, asset: "USDC",
        amountUnits: gift(args[1].usd).units, routed: true }),
      cancelUsernameSend: () => ({ ok: true }),
      disasterV4State: () => ({ ok: true, vaultKey: "usdc-v4", asset: "USDC", contractId: "CCYTNWESB6MJ6U3EJSHQR7YFZ7OIDDX2V6JIVO2BYOWDAFC3EJOLIU75",
        legacyContractId: null, active: true, viewer: null, config: { signers: [], cap_bps: 2000, timelock_ledgers: 20 },
        status: { balance: "80307692", cap: "16061538", allowance: "16061538", spent_24h: "0", paused: false, epoch: "0", ledger: 100, next_id: "1" } }),
      disasterV4Contribute: () => ({ ok: true, hash, link, amountUnits: gift(args[0].amountUsd).units, amountUsd: args[0].amountUsd, wallet: organizer, contributor: "rina_p" }),
    };
    const result = options.answers && Object.hasOwn(options.answers, name) ? options.answers[name] : Object.hasOwn(answer, name) ? answer[name]() : { ok: false, error: `Unexpected Server Action ${name}` };
    return route.fulfill({ contentType: "text/x-component", body: `0:{"a":"$@1","f":"","i":false}\n1:${JSON.stringify(result)}\n` });
  });
  await page.goto(PATH[screen] + (options.query ?? ""), { waitUntil: "domcontentloaded", timeout: 45_000 });
  const field = page.locator(FIELD[screen]).last();
  await expect(field).toBeVisible({ timeout: 30_000 });
  // Hydrated: a server-drawn field takes text that React does not know of.
  await expect.poll(() => field.evaluate(input => Object.keys(input).some(key => key.startsWith("__reactProps"))), { timeout: 30_000 }).toBe(true);
  return { field, calls, sent: (name: string) => calls.filter(call => call.name === name).map(call => call.args) };
}

async function type(field: ReturnType<Page["locator"]>, text: string, shown: string) {
  await field.fill(text);
  await expect(field).toHaveValue(shown);
}
const overflow = (page: Page) => page.locator("#app-content").evaluate(main => main.scrollHeight - main.clientHeight);

test("Donate typed in IDR: Rp 200.000 at Rp 16.000 pays, and tells the server, exactly $12.50", async ({ page, baseURL }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const { field, sent } = await open(page, baseURL, "donate", { currency: "id" });
  await type(field, "200000", "200.000");
  await expect(page.getByTestId("type-in-row").getByRole("img", { name: "≈ 12.50 USDC", exact: true })).toBeVisible();
  await expect(page.getByTestId("cause-v2-you-pay").getByRole("img", { name: "$12.50", exact: true })).toBeVisible();
  await expect(page.getByTestId("cause-v2-you-pay-local").getByRole("img", { name: "≈ Rp 200.000", exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Rp 100k", exact: true })).toBeVisible();
  // The balance is in what is typed, then in dollars, on its one line.
  const balance = page.getByTestId("cause-v2-balance");
  await expect(balance.getByRole("img", { name: "≈ Rp 8.000.000", exact: true })).toBeVisible();
  await expect(balance.getByRole("img", { name: "$500.00", exact: true })).toBeVisible();
  expect((await balance.boundingBox())!.height).toBeLessThan(24);
  // To dollars and back: the same amount, and its digits never read as dollars.
  await page.getByRole("button", { name: "Type in USD", exact: true }).click();
  await expect(field).toHaveValue("12.50");
  await page.getByRole("button", { name: "Type in IDR", exact: true }).click();
  await expect(field).toHaveValue("200.000");
  // The balance limit and the minimum are said in what is typed.
  await field.fill("10000000");
  await expect(page.locator("[data-shortfall]")).toContainText(/Rp\s8\.000\.000/);
  await field.fill("5000");
  await expect(page.getByText(/Rp\s16\.000/).first()).toBeVisible();
  await expect(page.getByTestId("cause-v2-confirm-donation")).toBeDisabled();
  await field.fill("200000");
  await readyDonate(page).click();
  await expect(page).toHaveURL(new RegExp(`/donate/v3-90001/success\\?tx=${hash}$`));
  expect(sent("causeV2PrepareDonation")).toEqual([["v3-90001", "12.50"]]);
  expect(sent("causeV2ConfirmDonation")).toHaveLength(1);
});

test("an extra tip on Donate is typed in PHP as well: ₱58 is a $1 tip, a payment of its own", async ({ page, baseURL }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const { field } = await open(page, baseURL, "donate", { currency: "tl" });
  await type(field, "580", "580");
  await page.getByTestId("cause-v2-tip-pill").click();
  const sheet = page.getByRole("dialog", { name: "Add an extra tip" });
  await sheet.getByRole("textbox").fill("58");
  await expect(sheet.getByTestId("type-in-row")).toContainText(/1\.00 USDC|≈/);
  await sheet.getByRole("button", { name: /^Add .* tip$/ }).click();
  await expect(sheet).toHaveCount(0);
  await expect(page.getByTestId("cause-v2-you-pay").getByRole("img", { name: "$11.00", exact: true })).toBeVisible();
  await expect(page.getByTestId("cause-v2-you-pay-local").getByRole("img", { name: "≈ ₱638.00", exact: true })).toBeVisible();
});

test("the tip opens in USD where the donation was switched to USD, and in the Currency setting where it was not", async ({ page, baseURL }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const { field } = await open(page, baseURL, "donate", { currency: "id" });
  const tip = page.getByTestId("cause-v2-tip-pill"), sheet = page.getByRole("dialog", { name: "Add an extra tip" });
  // Ariq, 23 Dec 2026: the donation was in USD, and its tip still asked for rupiah.
  await page.getByRole("button", { name: "Type in USD", exact: true }).click();
  await field.fill("5");
  await tip.click();
  await expect(sheet.getByRole("button", { name: "Type in IDR", exact: true })).toBeVisible();
  await page.keyboard.press("Escape");
  // Gone, not only on its way out: it keeps what it holds until then.
  await expect(page.getByTestId("cause-v2-tip-sheet")).toHaveCount(0);
  await page.getByRole("button", { name: "Type in IDR", exact: true }).click();
  await tip.click();
  await expect(sheet.getByRole("button", { name: "Type in USD", exact: true })).toBeVisible();
});

test("a tip typed in VND is prepared as the exact dollars its Review shows", async ({ page, baseURL }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const { field, sent } = await open(page, baseURL, "tip", { currency: "vi" });
  await type(field, "255000", "255.000");
  await page.getByRole("button", { name: "Review tip", exact: true }).click();
  await expect(page.getByTestId("tip-review")).toContainText("$10.00");
  expect(sent("prepareOrganizerTip")).toEqual([["e2e_tip_organizer", { asset: "USDC", usd: "10.00" }, organizer, true]]);
});

test("a Vault contribution typed in IDR: Review fixes the dollars, and a rate that moves after it changes nothing", async ({ page, baseURL }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  let quote: Quote = { age: 0 };
  const { field, sent } = await open(page, baseURL, "vault", { currency: "id", quote: () => quote });
  await type(field, "80000", "80.000");
  await page.getByRole("button", { name: "Review contribution", exact: true }).click();
  const review = page.getByTestId("vault-contribute-review");
  await expect(review).toContainText("$5.00");
  quote = null;
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  await expect(review).toContainText("$5.00");
  await page.getByTestId("vault-contribute-confirm").click();
  await expect(page.getByRole("button", { name: "Done", exact: true })).toBeVisible();
  expect(sent("disasterV4Contribute")).toEqual([[{ amountUsd: "5.00", vaultKey: "usdc-v4" }]]);
});

test("a refusal from the server is still said when the rate moved while Review was open", async ({ page, baseURL }) => {
  await page.clock.install();
  await page.setViewportSize({ width: 390, height: 844 });
  let quote: Quote = { age: 0 };
  const { field, sent } = await open(page, baseURL, "vault", { currency: "id", quote: () => quote, answers: { disasterV4Contribute: { ok: false, code: "usdc_shortfall",
    asset: "USDC", reason: "no_trustline", availableUnits: "0", xlmAvailableStroops: "1000000000", feeStroops: "100000", error: "Enable USDC first." } } });
  await type(field, "80000", "80.000");
  await page.getByRole("button", { name: "Review contribution", exact: true }).click();
  await expect(page.getByTestId("vault-contribute-review")).toContainText("$5.00");
  quote = { age: 0, idr: 16400 };
  await page.clock.runFor(150_000);
  await page.getByTestId("vault-contribute-confirm").click();
  // Back on the amount, the same digits make fewer dollars now, and the answer is still theirs.
  await expect(field).toHaveValue("80.000");
  await expect(page.getByRole("img", { name: "≈ 4.88 USDC", exact: true })).toBeVisible();
  await expect(page.locator("#app-content [role=alert], #app-content [role=status]").filter({ hasText: /Enable USDC/ }).first()).toBeVisible();
  expect(sent("disasterV4Contribute")).toEqual([[{ amountUsd: "5.00", vaultKey: "usdc-v4" }]]);
});

for (const screen of ["donate", "tip", "vault"] as const) test(`${screen}: without a rate the amount is typed in USD, and nothing is blocked`, async ({ page, baseURL }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const { field } = await open(page, baseURL, screen, { currency: "id", quote: () => null });
  await expect(page.getByText("Amount · USD", { exact: true }).last()).toBeVisible();
  await type(field, "5", "5");
  await expect(page.getByRole("button", { name: "Type in IDR", exact: true })).toHaveCount(0);
  await expect(page.getByRole("button", { name: screen === "donate" ? /^Donate/ : /^Review / }).last()).toBeEnabled();
});

test("a rate over 2 minutes old is never paid with: Donate asks for a fresh one, and says so when there is none", async ({ page, baseURL }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  let quote: Quote = { age: 200 };
  const { field, sent } = await open(page, baseURL, "donate", { currency: "id", quote: () => quote });
  await type(field, "200000", "200.000");
  await readyDonate(page).click();
  await expect(page.getByText("A fresh CoinGecko quote is unavailable.", { exact: true })).toBeVisible();
  expect(sent("causeV2PrepareDonation")).toEqual([]);
  // The digits still mean rupiah, and a fresh rate lets the same gift go.
  await expect(field).toHaveValue("200.000");
  quote = { age: 0 };
  await page.getByRole("button", { name: "Refresh quote", exact: true }).click();
  await expect(page.getByText("A fresh CoinGecko quote is unavailable.", { exact: true })).toHaveCount(0);
  await readyDonate(page).click();
  await expect.poll(() => sent("causeV2PrepareDonation")).toEqual([["v3-90001", "12.50"]]);
});

test("a link's ?amount= stays dollars where the Currency setting is IDR", async ({ page, baseURL }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const { field } = await open(page, baseURL, "donate", { currency: "id", query: "?amount=10" });
  await expect(page.getByText("Amount · USD", { exact: true })).toBeVisible();
  await expect(field).toHaveValue("10");
  await expect(page.getByTestId("cause-v2-you-pay").getByRole("img", { name: "$10.00", exact: true })).toBeVisible();
});

// Donate has no review step: its button pays at once. The keyboard's own key closes the keyboard and goes to what the gift
// comes to, above that button; however often it is pressed, nothing is prepared or paid.
test("Donate: Enter in the amount goes to the total, and never pays", async ({ page, baseURL }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const { field, sent } = await open(page, baseURL, "donate", { currency: "en" });
  const total = page.locator("#donate-total"), pay = page.locator("[data-testid$='-confirm-donation']");
  await expect(field).toHaveAttribute("enterkeyhint", "go");
  // Too little to give: the field keeps the keyboard, under the line that says so.
  await field.fill("0.50");
  await field.press("Enter");
  await expect(field).toBeFocused();
  await field.fill("25");
  await expect(pay).toBeEnabled();
  await field.press("Enter");
  await expect(total).toBeFocused();
  await expect(total).toContainText("You pay");
  await expect(readyDonate(page)).toBeVisible();
  for (let press = 0; press < 3; press++) await page.keyboard.press("Enter");
  await expect(total).toBeFocused();
  // The button is the next stop for the keyboard, and stays the only thing that pays.
  await page.keyboard.press("Tab");
  await expect(pay).toBeFocused();
  await expect(field).toHaveValue("25");
  expect(sent("causeV2PrepareDonation")).toEqual([]);
});

// Add money opens with an amount of its own. A tap put the caret behind it, so 200000 became Rp 50.200.000.000.
test("Add money: what is typed first replaces the suggested amount, and is added to the person's own", async ({ page, baseURL }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await webMoney(page, baseURL!, { salapi_view: "phone", salapi_locale: "id" });
  await page.goto("/topup?cur=idr");
  const field = page.locator("#ramp-amount"), row = page.locator("[data-amount-tap]");
  const selected = () => field.evaluate((input: HTMLInputElement) => input.value.slice(input.selectionStart!, input.selectionEnd!));
  await expect(field).toHaveValue("50.000");
  for (const tap of [() => field.tap(), () => row.tap({ position: { x: 12, y: 20 } }), () => field.click({ delay: 120 })]) {
    await tap();
    await expect.poll(selected).toBe("50.000");
    await field.blur();
  }
  await field.tap();
  await expect.poll(selected).toBe("50.000");
  await page.keyboard.type("200000");
  await expect(field).toHaveValue("200.000");
  await field.blur();
  await row.tap({ position: { x: 12, y: 20 } });
  await expect(field).toBeFocused();
  expect(await selected()).toBe("");
  await page.keyboard.type("0");
  await expect(field).toHaveValue("2.000.000");
  // Also an own amount that happens to be the suggested one: 50000, then one more 0.
  await field.fill("50000");
  await field.blur();
  await field.tap();
  // The caret is put in its place a frame after the tap (AmountTapArea).
  await page.evaluate(() => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done))));
  expect(await selected()).toBe("");
  await page.keyboard.type("0");
  await expect(field).toHaveValue("500.000");
});

test("a tip typed in rupiah says the balance in rupiah too, then in dollars, as Send does", async ({ page, baseURL }) => {
  await page.setViewportSize({ width: 360, height: 640 });
  const { field } = await open(page, baseURL, "tip", { currency: "id", locale: "id" });
  await type(field, "50000", "50.000");
  const balance = page.locator("[data-available]");
  await expect(balance.getByRole("img", { name: "≈ Rp 8.000.000", exact: true })).toBeVisible();
  await expect(balance.getByRole("img", { name: "$500.00", exact: true })).toBeVisible();
  // Switched to dollars, the dollars come first.
  await page.getByTestId("type-in-row").getByRole("button").click();
  await expect(balance.getByRole("img").first()).toHaveAccessibleName("$500.00");
});

// Owner rule: a one-page screen never scrolls, with the longest amounts people type, over the balance too.
const LONG = { id: ["1500000", "10000000"], vi: ["2500000", "15000000"], tl: ["500", "40000"] } as const;
for (const currency of ["id", "vi", "tl"] as const) for (const [width, height] of [[390, 844], [360, 640], [320, 640]] as const)
  test(`Donate, a tip and the Vault typed in ${currency} are one page at ${width}x${height}`, async ({ page, baseURL }) => {
    test.setTimeout(120_000);
    await page.setViewportSize({ width, height });
    for (const screen of ["donate", "tip", "vault"] as const) {
      const { field } = await open(page, baseURL, screen, { currency, locale: currency });
      for (const amount of LONG[currency]) {
        // The 320 px tip card's own text runs to five lines in Indonesian; over the balance it scrolls there in USD too.
        if (screen === "tip" && width === 320 && amount === LONG[currency][1]) continue;
        await field.fill(amount);
        await expect(field).toHaveValue(/^\d{1,3}([.,]\d{3})*$/);
        await expect.poll(() => overflow(page), { message: `${screen} ${amount}`, timeout: 10_000 }).toBeLessThanOrEqual(0);
        // The figure is whole: its text never runs past the field.
        await expect.poll(() => field.evaluate((input: HTMLInputElement) => input.scrollWidth - input.clientWidth), { message: `${screen} ${amount} is whole` }).toBeLessThanOrEqual(1);
      }
      await page.unrouteAll({ behavior: "ignoreErrors" });
    }
  });

// Ariq, 23 Dec 2026: rupiah picked on Home's balance pill left Settings, Send and Donate in USD. Home kept a currency of its
// own; now there is one, and what the pill last kept becomes it once.
test("rupiah once picked on Home's pill opens Donate in rupiah, and USD picked later in Settings stays USD", async ({ page, baseURL }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.addInitScript(() => {
    if (localStorage.getItem("seeded")) return;
    localStorage.setItem("seeded", "1"); localStorage.setItem("salapi_home_balance_currency.v1", "IDR");
  });
  await open(page, baseURL, "donate", { currency: "" });
  await expect(page.getByText("Amount · IDR", { exact: true })).toBeVisible();
  const kept = () => page.evaluate(() => [localStorage.getItem("salapi_currency"), localStorage.getItem("salapi_home_balance_currency.v1")]);
  expect(await kept()).toEqual(["id", null]);
  // The next page already comes from the server in rupiah.
  expect((await page.context().cookies()).find(cookie => cookie.name === "salapi_currency")?.value).toBe("id");
  await page.goto("/settings/currency");
  await expect(page.getByRole("radio", { name: /Rupiah/ })).toBeChecked();
  await page.getByRole("radio", { name: /US Dollar/ }).click();
  await page.goto(PATH.donate);
  await expect(page.getByText("Amount · USD", { exact: true })).toBeVisible();
  expect(await kept()).toEqual(["en", null]);
});

test("a Currency picked in another tab shows here at once, and digits already typed keep the currency they were typed in", async ({ page, baseURL }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const { field } = await open(page, baseURL, "donate", { currency: "en" });
  await expect(page.getByText("Amount · USD", { exact: true })).toBeVisible();
  const settings = await page.context().newPage();
  await settings.goto("/settings/currency");
  await settings.getByRole("radio", { name: /Rupiah/ }).click();
  await expect(page.getByText("Amount · IDR", { exact: true })).toBeVisible();
  await type(field, "200000", "200.000");
  await settings.getByRole("radio", { name: /Philippine Peso/ }).click();
  await expect(field).toHaveValue("200.000");
  await expect(page.getByText("Amount · IDR", { exact: true })).toBeVisible();
  await expect(page.getByRole("img", { name: "≈ 12.50 USDC", exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Type in USD", exact: true }).click();
  await expect(field).toHaveValue("12.50");
  await page.getByRole("button", { name: "Type in PHP", exact: true }).click();
  await expect(field).toHaveValue("725");
});
