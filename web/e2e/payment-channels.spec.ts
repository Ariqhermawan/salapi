import { existsSync, readFileSync } from "node:fs";
import { test, expect, type Locator, type Page } from "@playwright/test";
import type { RampOrder, RampResult } from "@/lib/ramp";
import { collectCspViolations, readySheet } from "./helpers";

// Add money and Withdraw in both cases of SALAPI_RAMP. Off, as these first tests run: the methods stay visible and disabled.
// On (the harness cookie `salapi_e2e_ramp=1`): local money through the test partner, with every answer mocked below.
test("top-up providers remain visible and disabled until checkout is connected", async ({ page }) => {
  const csp = collectCspViolations(page);
  const errors: string[] = [];
  page.on("pageerror", error => errors.push(error.message));

  await page.goto("/topup?method=provider&cur=idr", { waitUntil: "domcontentloaded" });
  await expect(page.getByRole("tab", { name: "IDR", exact: true })).toHaveAttribute("aria-selected", "true");
  for (const name of [/QRIS/, /Virtual account/, /Debit or credit card/]) {
    const method = page.getByRole("button", { name });
    await expect(method).toBeVisible();
    await expect(method).toBeDisabled();
    await expect(method).toContainText("Coming soon");
  }
  await expect(page.getByText("Payment provider not connected yet", { exact: true }).first()).toBeVisible();

  await page.goto("/topup?method=provider&cur=php", { waitUntil: "domcontentloaded" });
  await expect(page.getByRole("tab", { name: "PHP", exact: true })).toHaveAttribute("aria-selected", "true");
  const gcash = page.getByRole("button", { name: /GCash/ });
  await expect(gcash).toBeVisible();
  await expect(gcash).toBeDisabled();
  await expect(gcash).toContainText("Coming soon");
  await expect(page.locator('input[type="password"],input[type="email"],input[type="file"]')).toHaveCount(0);

  // Global (owner decision 10 Dec 2026): card networks on the row, then a greyed card method and no card fields.
  await page.goto("/topup", { waitUntil: "domcontentloaded" });
  await expect(page.getByRole("radio", { name: /Global · Other countries/ })).toBeVisible();
  await expect(page.getByRole("img", { name: "Card networks: Visa, Mastercard, Amex, JCB" })).toBeVisible();
  await page.goto("/topup?cur=global", { waitUntil: "domcontentloaded" });
  await expect(page.getByRole("tab", { name: "Global", exact: true })).toHaveAttribute("aria-selected", "true");
  const card = page.getByRole("button", { name: /Debit or credit card/ });
  await expect(card).toBeDisabled();
  await expect(card).toContainText("Coming soon");
  await expect(card).toContainText("Payment provider not connected yet");
  await expect(page.locator('input[autocomplete^="cc-"],input[type="password"],input[type="email"],input[type="file"]')).toHaveCount(0);
  expect(errors).toEqual([]);
  expect(csp).toEqual([]);
});

test("local preview preserves a valid top-up amount after returning to methods", async ({ page }) => {
  await page.goto("/topup?method=provider&channel=qris&via=qris&cur=idr", { waitUntil: "domcontentloaded" });
  const amount = page.getByLabel("Amount · USD");
  await amount.waitFor({ state: "visible", timeout: 5000 }).catch(() => undefined);
  if (!await amount.isVisible()) test.skip(true, "This build does not enable local preview payment flows");

  await amount.fill("20");
  await page.getByRole("button", { name: "Back", exact: true }).click();
  await expect(page.getByRole("tab", { name: "IDR", exact: true })).toHaveAttribute("aria-selected", "true");
  await page.getByRole("button", { name: /QRIS/ }).click();
  await expect(page.getByLabel("Amount · USD")).toHaveValue("20");
});

test("bank withdrawal discovery does not collect bank details or claim payout support", async ({ page }) => {
  const csp = collectCspViolations(page);
  const errors: string[] = [];
  page.on("pageerror", error => errors.push(error.message));

  for (const currency of ["idr", "php"]) {
    await page.goto(`/withdraw?cur=${currency}`, { waitUntil: "domcontentloaded" });
    await expect(page.getByRole("tab", { name: currency.toUpperCase(), exact: true })).toHaveAttribute("aria-selected", "true");
    // Withdraw52.tsx shows the bank method; payouts are not connected, so it is visible and disabled like top up's.
    const bank = page.getByRole("button", { name: /Bank account/ });
    await expect(bank).toBeVisible();
    await expect(bank).toBeDisabled();
    await expect(bank).toContainText("Coming soon");
    await expect(bank).toContainText("Payout provider not connected yet");
    await expect(page.getByRole("button", { name: "Continue", exact: true })).toBeDisabled();
    await expect(page.getByText("No bank details are collected or stored here.", { exact: false })).toBeVisible();
    await expect(page.getByLabel("Account number")).toHaveCount(0);
    await expect(page.getByLabel("Legal name")).toHaveCount(0);
    await expect(page.locator('input[type="password"],input[type="email"],input[type="file"]')).toHaveCount(0);
  }

  await page.goto("/withdraw?cur=global", { waitUntil: "domcontentloaded" });
  await expect(page.getByRole("tab", { name: "Global", exact: true })).toHaveAttribute("aria-selected", "true");
  const card = page.getByRole("button", { name: /Debit card/ });
  await expect(card).toBeDisabled();
  await expect(card).toContainText("Coming soon");
  await expect(card).toContainText("Payout provider not connected yet");
  await expect(page.getByRole("button", { name: "Continue", exact: true })).toBeDisabled();
  await expect(page.getByText("No card details are collected or stored here.", { exact: false })).toBeVisible();
  await expect(page.locator('input[autocomplete^="cc-"],input[type="password"],input[type="email"],input[type="file"]')).toHaveCount(0);

  expect(errors).toEqual([]);
  expect(csp).toEqual([]);
});

const id = "11111111-1111-4111-8111-111111111111", hash = "c".repeat(64);
const order = (kind: RampOrder["kind"], stage: RampOrder["stage"], more: Partial<RampOrder> = {}): RampOrder => ({ id, kind, stage, currency: "IDR",
  method: kind === "deposit" ? "qris" : "bank", payUnits: "28100000", feeUnits: "2800000", getUnits: "25300000", partnerOrderId: "9f3c21ab-7d04-4aaa-8bbb-0123456789ab",
  transactionHash: null, createdAt: new Date().toISOString(), completedAt: null, payBy: kind === "withdraw" ? new Date(Date.now() + 25 * 60_000).toISOString() : null, ...more });

const returned = { units: "28100000", transactionHash: "d".repeat(64) };

const uuid = expect.stringMatching(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
const middle = async (button: Locator) => { const box = (await button.boundingBox())!; return [box.x + box.width / 2, box.y + box.height / 2] as const; };

/** Local money open to this browser. `server.order` is what the server says now; `answer` answers the Server Actions. */
async function openRamp(page: Page, baseURL: string, answer: (name: string, input: Record<string, string>) => RampResult | "lost") {
  test.skip(!["localhost", "127.0.0.1", "[::1]"].includes(new URL(baseURL).hostname), "The flow harness runs only on a local dev or CI server");
  await page.setViewportSize({ width: 390, height: 844 });
  await page.context().addCookies([["salapi_e2e_ramp", "1"], ["salapi_e2e_balance", "500000000"], ["salapi_e2e_usdc", "84000000"]].map(([name, value]) => ({ name, value, url: baseURL })));
  const server = { order: null as RampOrder | null, lost: [] as RampOrder[], calls: [] as string[], looks: 0, down: false };
  await page.route("**/api/market-prices*", route => {
    const now = Math.floor(Date.now() / 1000);
    return route.fulfill({ json: { status: "fresh", source: "CoinGecko", fetchedAt: now, assets: {
      xlm: { prices: { usd: 0.2, php: 11, idr: 3200, vnd: 5200 }, updatedAt: now },
      usdc: { prices: { usd: 1, php: 61, idr: 17_820, vnd: 26_300, eur: 0.86, sgd: 1.29 }, updatedAt: now } } } });
  });
  const open = () => server.order && !["done", "cancelled", "expired", "failed"].includes(server.order.stage) ? [server.order] : [];
  await page.route("**/api/ramp/orders", route => route.fulfill({ json: { ok: true, open: open(), lost: server.lost } }));
  await page.route("**/api/ramp/orders/*", route => {
    server.looks++;
    if (server.down) return route.fulfill({ status: 503, json: { ok: false, code: "unavailable" } });
    const found = server.order?.id === new URL(route.request().url()).pathname.split("/").pop();
    return found ? route.fulfill({ json: { ok: true, order: server.order } }) : route.fulfill({ status: 404, json: { ok: false, code: "not_found" } });
  });
  const manifest = JSON.parse(readFileSync(process.env.E2E_SERVER_ACTION_MANIFEST
    ?? [".next/server/server-reference-manifest.json", ".next/dev/server/server-reference-manifest.json"].find(file => existsSync(file))!, "utf8")) as { node: Record<string, { exportedName: string }> };
  await page.route("**/*", route => {
    const request = route.request(), action = request.headers()["next-action"];
    if (request.method() !== "POST" || !action) return route.fallback();
    const name = manifest.node[action]?.exportedName ?? "unknown";
    // Withdraw only asks whether a USDC withdrawal is still open: none is, and nothing moves by asking.
    const asks = name === "checkWalletUsdcWithdrawal";
    if (!asks) server.calls.push(name);
    const result = asks ? null : /Ramp/.test(name) ? answer(name, (JSON.parse(request.postData() ?? "[]") as Record<string, string>[])[0]) : { ok: false, error: "Not in this test" };
    if (result === "lost") return route.abort();
    return route.fulfill({ contentType: "text/x-component", body: `0:{"a":"$@1","f":"","i":false}\n1:${JSON.stringify(result)}\n` });
  });
  return server;
}

test("local money on: an amount in rupiah becomes exact cents, and the order carries on by itself until the USDC is in", async ({ page, baseURL }) => {
  const errors: string[] = [], sent: unknown[] = [];
  page.on("pageerror", error => errors.push(error.message));
  const server = await openRamp(page, baseURL!, (_, input) => {
    sent.push(input);
    server.order = order("deposit", "started", { feeUnits: null, getUnits: null, partnerOrderId: null });
    return { ok: true, order: server.order };
  });
  await page.goto("/topup");
  await expect(page.getByRole("radio")).toHaveCount(7);
  await page.getByRole("radio", { name: /IDR · Indonesian rupiah/ }).click();
  await expect(page).toHaveURL(/\/topup\?cur=idr$/);
  await expect(page.getByLabel("Amount you pay", { exact: true }).last()).toHaveValue("50.000");

  // Out of 1 to 10 dollars: said in rupiah, and there is no way on.
  const next = page.getByRole("button", { name: "Continue", exact: true });
  await page.locator("#ramp-amount").fill("900000");
  await expect(page.getByRole("alert").filter({ hasText: "The most is" })).toContainText("Rp 178.200");
  await expect(next).toBeDisabled();
  await page.getByRole("button", { name: "Rp 50k" }).click();
  await next.click();

  const sheet = page.getByRole("dialog", { name: "Check it first" });
  await expect(sheet).toContainText("Stellar test anchor");
  await expect(sheet).toContainText("Testnet simulation");
  await expect(sheet).toContainText("$2.81");
  expect(sent).toEqual([]);
  await readySheet(page).getByRole("button", { name: "Confirm" }).click();
  await expect(page).toHaveURL(new RegExp(`/topup/order/${id}$`));
  expect(sent).toEqual([{ currency: "IDR", method: "qris", cents: "281", requestId: uuid }]);

  await expect(page.getByRole("heading", { name: "Your order is being processed" })).toBeVisible();
  server.order = order("deposit", "processing");
  await expect(page.getByText("The partner is sending USDC")).toBeVisible();
  server.order = order("deposit", "done", { transactionHash: hash, completedAt: new Date().toISOString() });
  await expect(page.getByRole("heading", { name: "The money is in your balance" })).toBeFocused();
  await expect(page.getByRole("link", { name: "Open" })).toHaveAttribute("href", `https://stellar.expert/explorer/testnet/tx/${hash}`);

  // Finished: nobody asks any more, and a reload opens the same order.
  const looks = server.looks;
  await page.waitForTimeout(2_500);
  expect(server.looks).toBe(looks);
  await page.reload();
  await expect(page.getByRole("heading", { name: "The money is in your balance" })).toBeVisible();
  await page.getByRole("button", { name: "See balance" }).click();
  await expect(page).toHaveURL(/\/app$/);
  expect(errors).toEqual([]);
});

test("local money on: a withdrawal is approved with the partner's exact figures, once, and a lost answer never sends again", async ({ page, baseURL }) => {
  const approved: unknown[] = [], asked: unknown[] = [];
  const server = await openRamp(page, baseURL!, (name, input) => {
    if (name === "prepareRampWithdraw") asked.push(input);
    if (name === "prepareRampWithdraw") return { ok: true, order: server.order = order("withdraw", "review", { payUnits: "50000000", feeUnits: "5000000", getUnits: "45000000" }) };
    if (name !== "confirmRampWithdraw") return { ok: false, problem: "unavailable" };
    approved.push(input);
    server.order = order("withdraw", "sending", { ...server.order, stage: "sending", transactionHash: hash });
    return "lost";
  });
  await page.goto("/withdraw?cur=idr");
  await expect(page.locator("#ramp-amount")).toHaveValue("");
  await page.locator("#ramp-amount").fill("9");
  await expect(page.getByRole("alert").filter({ hasText: "Your balance is $8.40." })).toBeVisible();
  await page.getByRole("button", { name: "$5", exact: true }).click();
  await page.getByRole("radio", { name: /Bank account/ }).press("ArrowDown");
  await expect(page.getByRole("radio", { name: /E-wallet/ })).toBeFocused();
  await page.getByRole("button", { name: "Continue", exact: true }).click();
  const sheet = page.getByRole("dialog", { name: "Check it first" });
  expect(asked).toEqual([{ currency: "IDR", method: "ewallet", cents: "500", requestId: uuid }]);
  await expect(sheet).toContainText("$4.50");
  // The order's own way to be paid, not what the form says now.
  await expect(sheet).toContainText("Bank account");
  await expect(sheet).toContainText("5.00 USDC leaves your balance and cannot be taken back.");
  await readySheet(page).getByRole("button", { name: "Approve and send" }).click();
  await expect(page).toHaveURL(new RegExp(`/withdraw/order/${id}$`));
  await expect(page.getByText("Waiting for Stellar")).toBeVisible();
  await expect(page.getByRole("button", { name: "Approve and send" })).toHaveCount(0);
  expect(approved).toEqual([{ orderId: id, payUnits: "50000000", getUnits: "45000000" }]);
  server.order = order("withdraw", "done", { ...server.order!, stage: "done" });
  await expect(page.getByRole("heading", { name: "Your withdrawal is done" })).toBeVisible();
  expect(server.calls.filter(name => name === "confirmRampWithdraw")).toHaveLength(1);
});

test("local money on: the open order leads to its status, every refusal says what to do, and USDC keeps its own way", async ({ page, baseURL }) => {
  let problem: RampResult = { ok: false, problem: "trustline" };
  const server = await openRamp(page, baseURL!, () => problem);
  await page.goto("/topup?cur=php&next=%2Fdonate%2Fv2-90001");
  const confirm = async () => {
    await page.getByRole("button", { name: "Continue", exact: true }).click();
    await readySheet(page).getByRole("button", { name: "Confirm" }).click();
  };
  await confirm();
  await expect(page.locator("[data-ramp-problem=trustline]")).toContainText("Turn on USDC");
  problem = { ok: false, problem: "open_order", order: order("deposit", "processing") };
  await confirm();
  await expect(page.locator("[data-ramp-problem=open_order]").getByRole("button", { name: "View status" })).toBeVisible();

  server.order = order("deposit", "processing");
  await page.goto("/topup?next=%2Fdonate%2Fv2-90001");
  await page.locator("[data-ramp-open]").getByRole("button", { name: "View status" }).click();
  await expect(page).toHaveURL(new RegExp(`/topup/order/${id}\\?next=%2Fdonate%2Fv2-90001$`));

  await page.goto("/topup");
  // The row and the button that are tapped go away: what stands there next has the focus.
  await page.getByRole("radio", { name: /^USDC/ }).click();
  await expect(page.getByRole("button", { name: /From another wallet/ })).toBeVisible();
  await expect(page.getByRole("button", { name: "Change" })).toBeFocused();
  await page.getByRole("button", { name: "Change" }).click();
  await expect(page.getByRole("radio")).toHaveCount(7);
  await expect(page.getByRole("radio").first()).toBeFocused();
  await page.goto("/topup?method=usdc-faucet&cur=usdc");
  await expect(page.getByRole("heading", { name: "Get Testnet USDC" })).toBeVisible();
});

const review = () => order("withdraw", "review", { payUnits: "50000000", feeUnits: "5000000", getUnits: "45000000" });
for (const kind of ["deposit", "withdraw"] as const) for (const taps of [2, 5]) test(`local money on: ${taps} quick taps on Continue approve no ${kind}, one on the sheet that was read does`, async ({ page, baseURL }) => {
  const server = await openRamp(page, baseURL!, name => ({ ok: true, order: server.order = name === "prepareRampWithdraw" ? review()
    : kind === "deposit" ? order("deposit", "processing") : { ...review(), stage: "sending", transactionHash: hash } }));
  const approve = kind === "deposit" ? "startRampDeposit" : "confirmRampWithdraw", approved = () => server.calls.filter(name => name === approve).length;
  await page.clock.install();
  await page.goto(kind === "deposit" ? "/topup?cur=idr" : "/withdraw?cur=idr");
  if (kind === "withdraw") await page.getByRole("button", { name: "$5", exact: true }).click();
  const next = page.getByRole("button", { name: "Continue", exact: true });
  await expect(next).toBeEnabled();
  const [x, y] = await middle(next);
  // The time stands still, so a slow computer taps as quickly as a finger.
  await page.clock.pauseAt(Date.now() + 5_000);
  await page.mouse.click(x, y);
  // The sheet's own button is under the finger now, and every tap lands on it.
  await expect.poll(() => page.evaluate(([x, y]) => !!document.elementFromPoint(x, y)?.closest("dialog button"), [x, y])).toBe(true);
  for (let tap = 1; tap < taps; tap++) await page.mouse.click(x, y);
  await expect(page.getByRole("dialog", { name: "Check it first" })).toBeVisible();
  await page.clock.resume();
  await expect(readySheet(page)).toBeVisible();
  expect(approved()).toBe(0);
  await readySheet(page).getByRole("button", { name: kind === "deposit" ? "Confirm" : "Approve and send" }).click();
  await expect(page).toHaveURL(new RegExp(`/order/${id}$`));
  expect(approved()).toBe(1);
});

test("local money on: Enter held down on Continue approves nothing, and pressed again on the ready sheet it does", async ({ page, baseURL }) => {
  const server = await openRamp(page, baseURL!, () => ({ ok: true, order: server.order = order("deposit", "processing") }));
  await page.goto("/topup?cur=idr");
  // Grey until the price is in: it can't be focused, and the key would go to the page.
  const next = page.getByRole("button", { name: "Continue", exact: true });
  await expect(next).toBeEnabled();
  await next.focus();
  await page.keyboard.down("Enter");
  const confirm = page.getByRole("dialog").getByRole("button", { name: "Confirm" });
  await confirm.focus();
  await page.keyboard.down("Enter");
  await expect(readySheet(page)).toBeVisible();
  // Still the same key: it goes on repeating.
  await page.keyboard.down("Enter");
  await page.keyboard.up("Enter");
  expect(server.calls).toEqual([]);
  await confirm.press("Enter");
  await expect(page).toHaveURL(new RegExp(`/topup/order/${id}$`));
  expect(server.calls).toEqual(["startRampDeposit"]);
});

test("local money on: after a lost answer the order is looked up by its number, and nothing starts twice", async ({ page, baseURL }) => {
  const asked: string[] = [];
  let lose = true;
  const server = await openRamp(page, baseURL!, (_, input) => {
    asked.push(input.requestId);
    if (lose) return "lost";
    return { ok: true, order: server.order = { ...order("deposit", "processing"), id: input.requestId } };
  });
  const next = page.getByRole("button", { name: "Continue", exact: true }), unknown = page.locator("[data-ramp-problem=unknown]");
  const confirm = async () => { await next.click(); await readySheet(page).getByRole("button", { name: "Confirm" }).click(); };
  // It is asked over some time, because a slow server saves the order late.
  const nothing = async (looks: number) => {
    await expect.poll(async () => { await page.clock.runFor(4_000); return page.locator("[data-ramp-problem=unavailable]").count(); }).toBe(1);
    expect(server.looks - looks).toBe(3);
  };
  await page.clock.install();
  await page.goto("/topup?cur=idr");
  // Nobody can say: no other order starts, not in another currency either.
  server.down = true;
  await confirm();
  await expect(unknown).toBeFocused();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(next).toBeDisabled();
  await page.getByRole("button", { name: "Change" }).click();
  await page.getByRole("radio", { name: /PHP/ }).click();
  await expect(unknown).toBeVisible();
  await expect(next).toBeDisabled();
  // A clear no, a good while later too: only then is it said that nothing was charged, and the same number is used again.
  server.down = false;
  let looks = server.looks;
  await unknown.getByRole("button", { name: "View status" }).click();
  await nothing(looks);
  await expect(page.locator("[data-ramp-problem=unavailable]")).toContainText("Nothing was charged.");
  looks = server.looks;
  await confirm();
  await nothing(looks);
  lose = false;
  await confirm();
  await expect(page).toHaveURL(/\/topup\/order\/[0-9a-f-]{36}$/);
  expect(asked).toHaveLength(3);
  expect(asked[2]).toBe(asked[1]);
  expect(page.url()).toContain(asked[2]);
});

test("local money on: a withdrawal found again after a lost answer is not approved by the taps that were waiting for it", async ({ page, baseURL }) => {
  const server = await openRamp(page, baseURL!, (name, input) => {
    if (name === "prepareRampWithdraw") { server.order = { ...review(), id: input.requestId }; return "lost"; }
    return { ok: true, order: server.order = { ...server.order!, stage: "sending", transactionHash: hash } };
  });
  await page.goto("/withdraw?cur=idr");
  await page.getByRole("button", { name: "$5", exact: true }).click();
  const next = page.getByRole("button", { name: "Continue", exact: true }), approve = page.getByRole("button", { name: "Approve and send" });
  await expect(next).toBeEnabled();
  // A right thumb: its own screen opens with the approval exactly there, and the finger is still going.
  const box = (await next.boundingBox())!, x = box.x + box.width * 0.75, y = box.y + box.height / 2;
  await next.click();
  await expect.poll(async () => { await page.mouse.click(x, y); return approve.isVisible(); }, { intervals: [100] }).toBe(true);
  expect(await page.evaluate(([x, y]) => document.elementFromPoint(x, y)?.closest("button")?.textContent, [x, y])).toBe("Approve and send");
  for (let tap = 0; tap < 4; tap++) await page.mouse.click(x, y);
  expect(server.calls).toEqual(["prepareRampWithdraw"]);
  // Read, and tapped once.
  await page.locator("[data-wallet-cta][data-ready]").waitFor();
  await approve.click();
  await expect(page.getByRole("heading", { name: "Your money is on its way" })).toBeVisible();
  expect(server.calls).toEqual(["prepareRampWithdraw", "confirmRampWithdraw"]);
});

test("local money on: an order page that does not come is loaded whole, so nobody stays on the busy form", async ({ page, baseURL }) => {
  const server = await openRamp(page, baseURL!, (_, input) => ({ ok: true, order: server.order = { ...order("deposit", "processing"), id: input.requestId } }));
  await page.route("**/topup/order/*", route => route.request().headers().rsc ? undefined : route.fallback());
  await page.clock.install();
  await page.goto("/topup?cur=idr");
  await page.getByRole("button", { name: "Continue", exact: true }).click();
  await readySheet(page).getByRole("button", { name: "Confirm" }).click();
  await expect.poll(() => server.calls).toEqual(["startRampDeposit"]);
  await expect(async () => { await page.clock.runFor(4_000); await expect(page).toHaveURL(/\/topup\/order\/[0-9a-f-]{36}$/, { timeout: 500 }); }).toPass();
  await expect(page.locator("[data-ramp-order=processing]")).toBeVisible();
  expect(server.calls).toEqual(["startRampDeposit"]);
});

test("local money on: approving without a connection stays on the page, and the order is asked about before anything else", async ({ page, baseURL }) => {
  const server = await openRamp(page, baseURL!, name => name === "prepareRampWithdraw" ? { ok: true, order: server.order = review() } : "lost");
  await page.goto("/withdraw?cur=idr");
  await page.getByRole("button", { name: "$5", exact: true }).click();
  const next = page.getByRole("button", { name: "Continue", exact: true }), unknown = page.locator("[data-ramp-problem=unknown]");
  await next.click();
  server.down = true;
  await readySheet(page).getByRole("button", { name: "Approve and send" }).click();
  await expect(unknown).toBeFocused();
  await expect(page).toHaveURL(/\/withdraw\?cur=idr$/);
  await expect(next).toBeDisabled();
  server.down = false; server.order = { ...review(), stage: "sending", transactionHash: hash };
  await unknown.getByRole("button", { name: "View status" }).click();
  await expect(page).toHaveURL(new RegExp(`/withdraw/order/${id}$`));
  await expect(page.getByRole("heading", { name: "Your money is on its way" })).toBeFocused();
  expect(server.calls.filter(name => name === "confirmRampWithdraw")).toHaveLength(1);
});

test("local money on: a status asked for before the approval does not bring the approval back", async ({ page, baseURL }) => {
  const server = await openRamp(page, baseURL!, () => ({ ok: true, order: server.order = { ...review(), stage: "sending", transactionHash: hash } }));
  server.order = review();
  await page.goto(`/withdraw/order/${id}`);
  const approve = page.getByRole("button", { name: "Approve and send" });
  await expect(approve).toBeVisible();
  let answer = () => {};
  const late = new Promise<void>(resolve => { answer = resolve; });
  await page.route("**/api/ramp/orders/*", async route => { await late; await route.fulfill({ json: { ok: true, order: review() } }); }, { times: 1 });
  await page.waitForRequest("**/api/ramp/orders/*");
  await approve.click();
  await expect(page.getByRole("heading", { name: "Your money is on its way" })).toBeFocused();
  // Every stage the screen shows from here on, also for a moment.
  const screen = page.locator("[data-ramp-order]"), looks = server.looks;
  await screen.evaluate(node => new MutationObserver(() => { node.setAttribute("data-seen", `${node.getAttribute("data-seen") ?? ""} ${node.getAttribute("data-ramp-order")}`); })
    .observe(node, { attributeFilter: ["data-ramp-order"] }));
  answer();
  await expect.poll(() => server.looks).toBeGreaterThan(looks + 1);
  await expect(screen).not.toHaveAttribute("data-seen");
});

test("local money on: an open order above four ways to pay still leaves the form on one page", async ({ page, baseURL }) => {
  const server = await openRamp(page, baseURL!, () => ({ ok: false, problem: "unavailable" }));
  server.order = order("deposit", "processing");
  for (const [width, height] of [[390, 844], [360, 740]]) for (const locale of ["en", "tl", "id", "vi"]) {
    await page.setViewportSize({ width, height });
    await page.context().addCookies([{ name: "salapi_locale", value: locale, url: baseURL! }]);
    await page.goto("/topup?cur=php");
    await expect(page.locator("[data-ramp-open]")).toBeVisible();
    await expect(page.locator("[data-wallet-cta]")).toBeVisible();
    await expect.poll(() => page.locator("#app-content").evaluate(scroller => {
      const line = [...scroller.querySelectorAll("p")].at(-1)!, bar = document.querySelector("[data-wallet-cta]")!;
      return { over: scroller.scrollHeight - scroller.clientHeight, simulation: /Testnet/.test(line.textContent!), covered: line.getBoundingClientRect().bottom > bar.getBoundingClientRect().top };
    }), `${width}x${height} ${locale}`).toEqual({ over: 0, simulation: true, covered: false });
  }
});

const SHORT_PHONES = [[360, 640], [375, 667], [390, 664]] as const;
/** Nothing scrolls and no label is cut, measured until the screen has settled. */
const wholePage = (page: Page) => page.locator("#app-content").evaluate(scroller => ({ over: scroller.scrollHeight - scroller.clientHeight,
  cut: [...scroller.querySelectorAll<HTMLElement>("[role=radio], [role=radio] *")].filter(node => node.checkVisibility() && node.scrollWidth > node.clientWidth + 1).map(node => node.textContent) }));

test("local money on: Add money opened from a gift that is short names what is missing and starts on an amount that brings it", async ({ page, baseURL }) => {
  await openRamp(page, baseURL!, () => ({ ok: false, problem: "unavailable" }));
  await page.goto("/topup?need=4.50&next=%2Fdonate%2Fv2-90001");
  await page.getByRole("radio", { name: /IDR · Indonesian rupiah/ }).click();
  await expect(page).toHaveURL(/\/topup\?cur=idr&next=.*&need=4\.50$/);
  // Rp 100k is $5.61, of which the partner keeps $0.56: the first of the four that brings $4.50.
  await expect(page.locator("#ramp-amount")).toHaveValue("100.000");
  await expect(page.locator("[data-ramp-need]")).toHaveText("You need about $4.50 more.");
  // The radios are not drawn beside a row of names, so nothing sparks: it did over Back, in the top left corner.
  const sparks = (width: number, height: number) => page.setViewportSize({ width, height }).then(() => page.getByRole("radio", { checked: false }).first().evaluate(way => {
    (way as HTMLElement).click();
    const radio = way.lastElementChild!.getBoundingClientRect();
    return [...document.querySelectorAll<HTMLElement>("body > canvas")].map(spark => { const box = spark.getBoundingClientRect(); return Math.abs(box.x + box.width / 2 - radio.x - radio.width / 2) < 2; });
  }));
  expect(await sparks(390, 844)).toEqual([true]);
  await expect(page.locator("body > canvas")).toHaveCount(0);
  expect(await sparks(360, 640)).toEqual([]);
  await page.setViewportSize({ width: 390, height: 844 });
  // What the person types stays theirs.
  await page.getByRole("button", { name: "Rp 50k" }).click();
  await expect(page.locator("#ramp-amount")).toHaveValue("50.000");
  // More than one order brings: it starts on the largest, and says that one order will not do.
  await page.goto("/topup?cur=idr&need=23.50");
  await expect(page.locator("#ramp-amount")).toHaveValue("150.000");
  await expect(page.locator("[data-ramp-need]")).toHaveText("You need about $23.50 more. One order brings up to about $9.00.");
  for (const [width, height] of [[360, 640], [375, 812], [390, 844]]) for (const locale of ["en", "tl", "id", "vi"]) {
    await page.setViewportSize({ width, height });
    await page.context().addCookies([{ name: "salapi_locale", value: locale, url: baseURL! }]);
    await page.goto("/topup?cur=php&need=23.50");
    await expect(page.locator("[data-ramp-need]")).toContainText("$9.00");
    await expect.poll(() => wholePage(page), `${width}x${height} ${locale}`).toEqual({ over: 0, cut: [] });
  }
  // An address that says something else says nothing here.
  await page.goto("/topup?cur=php&need=%3Cb%3E9");
  await expect(page.locator("#ramp-amount")).toBeVisible();
  await expect(page.locator("[data-ramp-need]")).toHaveCount(0);
});

test("local money on: with an open order or after a refusal, a phone still shows the whole form, also when short of an amount", async ({ page, baseURL }) => {
  test.setTimeout(240_000);
  let problem: "partner" | "trustline" | "open_order" = "partner";
  const server = await openRamp(page, baseURL!, () => ({ ok: false, problem, ...(problem === "open_order" ? { order: server.order! } : {}) }));
  const card = page.locator("[data-ramp-open]");
  for (const locale of ["en", "tl", "id", "vi"]) {
    await page.context().addCookies([{ name: "salapi_locale", value: locale, url: baseURL! }]);
    // A phone a little taller lists the ways as rows, until something stands above them: that ran 137 to 162 px over (25 Dec 2026).
    for (const [width, height] of [...SHORT_PHONES, [390, 763], [360, 780], [375, 812], [360, 822]]) for (const state of ["nothing", "an open order", "partner", "trustline", "open_order"] as const) {
      const tall = height > 700;
      if (tall && state !== "an open order" && state !== "trustline") continue;
      await page.setViewportSize({ width, height });
      server.order = state === "an open order" || state === "open_order" ? order("deposit", "processing") : null;
      await page.goto(`/topup?cur=php${tall ? "&need=23.50" : ""}`);
      await expect(page.locator("[data-ramp-need]")).toHaveCount(tall ? 1 : 0);
      if (server.order) await expect(card).toBeVisible();
      if (state !== "nothing" && state !== "an open order") {
        problem = state;
        await page.locator("[data-wallet-cta] button").last().click();
        await readySheet(page).locator("button").last().click();
        // The message has the focus, not the button under it. An order that is open already says so on its own card, once.
        await expect(state === "open_order" ? card : page.locator(`[data-ramp-problem=${state}]`)).toBeFocused();
        await expect(page.locator("[data-ramp-problem]")).toHaveCount(state === "open_order" ? 0 : 1);
      }
      await expect.poll(() => wholePage(page), `${width}x${height} ${locale} ${state}`).toEqual({ over: 0, cut: [] });
    }
  }
});

test.describe("local money on, on a computer", () => {
  test.use({ isMobile: false, hasTouch: false });
  test("Withdraw leads back to one that lost its USDC, on one page", async ({ page, baseURL }) => {
    const server = await openRamp(page, baseURL!, () => ({ ok: false, problem: "unavailable" }));
    server.order = order("withdraw", "failed", { transactionHash: hash, returned: "unknown" }); server.lost = [server.order];
    for (const [width, height] of [[1280, 720], [1366, 768], [1440, 830]]) for (const locale of ["en", "tl", "id", "vi"]) {
      await page.context().addCookies([["salapi_view", "web"], ["salapi_locale", locale]].map(([name, value]) => ({ name, value, url: baseURL! })));
      await page.setViewportSize({ width, height });
      await page.goto("/withdraw");
      await expect(page.locator("[data-ramp-open]")).toHaveCount(1);
      await expect.poll(() => wholePage(page), `${width}x${height} ${locale}`).toEqual({ over: 0, cut: [] });
    }
    await page.locator("[data-ramp-open] button").click();
    await expect(page.locator("[data-ramp-order=failed]")).toBeVisible();
  });
  for (const [width, height] of [[1280, 800], [1366, 768], [1440, 830]]) test(`Add money stays on one page in a ${width} x ${height} window, also when short of an amount or refused`, async ({ page, baseURL }) => {
    test.setTimeout(120_000);
    await openRamp(page, baseURL!, () => ({ ok: false, problem: "trustline" }));
    await page.context().addCookies([{ name: "salapi_view", value: "web", url: baseURL! }]);
    await page.setViewportSize({ width, height });
    for (const locale of ["en", "tl", "id", "vi"]) {
      await page.context().addCookies([{ name: "salapi_locale", value: locale, url: baseURL! }]);
      for (const path of ["/topup?cur=php", "/topup?cur=php&need=23.50"]) {
        await page.goto(path);
        await expect(page.locator("#ramp-amount")).toBeVisible();
        await expect.poll(() => wholePage(page), `${locale} ${path}`).toEqual({ over: 0, cut: [] });
      }
      await page.locator("[data-wallet-cta] button").last().click();
      await readySheet(page).locator("button").last().click();
      await expect(page.locator("[data-ramp-problem=trustline]")).toBeFocused();
      await expect.poll(() => wholePage(page), `${locale} refused`).toEqual({ over: 0, cut: [] });
    }
  });
});

test("local money on: while an order runs and after it ended, a short phone shows the order number without scrolling", async ({ page, baseURL }) => {
  test.setTimeout(180_000);
  const server = await openRamp(page, baseURL!, () => ({ ok: false, problem: "unavailable" }));
  const number = page.locator("[data-ramp-order] section button");
  for (const locale of ["en", "tl", "id", "vi"]) {
    await page.context().addCookies([{ name: "salapi_locale", value: locale, url: baseURL! }]);
    for (const [width, height] of SHORT_PHONES) for (const [kind, stage, transactionHash] of [["withdraw", "failed", hash], ["withdraw", "sending", hash], ["withdraw", "expired", null], ["deposit", "failed", null], ["withdraw", "returned", hash], ["withdraw", "part", hash], ["withdraw", "unknown", hash]] as const) {
      await page.setViewportSize({ width, height });
      const back = { returned, part: { ...returned, units: "27100000" }, unknown: "unknown" } as const;
      server.order = stage in back ? order(kind, "failed", { transactionHash, returned: back[stage as keyof typeof back] }) : order(kind, stage as RampOrder["stage"], { transactionHash });
      await page.goto(`/${kind === "deposit" ? "topup" : "withdraw"}/order/${id}`);
      await expect(number).toBeVisible();
      // One more pixel and back: measured again with every line there, whatever came first, the page or the prices.
      await page.setViewportSize({ width, height: height + 1 });
      await page.setViewportSize({ width, height });
      await expect.poll(async () => ({ ...await wholePage(page), above: (await number.boundingBox())!.y + (await number.boundingBox())!.height <= (await page.locator("[data-wallet-cta]").boundingBox())!.y }),
        `${width}x${height} ${locale} ${kind} ${stage}`).toEqual({ over: 0, cut: [], above: true });
    }
  }
});

test("local money on: a payout that failed after the USDC left is written to Salapi, not started again", async ({ page, baseURL }) => {
  const server = await openRamp(page, baseURL!, () => ({ ok: false, problem: "unavailable" }));
  server.order = order("withdraw", "failed", { transactionHash: hash });
  await page.setViewportSize({ width: 360, height: 740 });
  await page.goto(`/withdraw/order/${id}`);
  await expect(page.getByRole("link", { name: "Contact support" })).toHaveAttribute("href", `mailto:hallo@salapi.app?subject=${encodeURIComponent(`Order number: ${server.order.partnerOrderId}`)}`);
  await expect(page.getByRole("button", { name: "Start again" })).toHaveCount(0);
  // The tallest of the order's screens. One more pixel and back, so it is measured with every line there.
  await page.setViewportSize({ width: 360, height: 741 });
  await page.setViewportSize({ width: 360, height: 740 });
  await expect.poll(() => page.locator("#app-content").evaluate(scroller => scroller.scrollHeight - scroller.clientHeight)).toBe(0);
  await page.getByRole("button", { name: "Back to Home" }).click();
  await expect(page).toHaveURL(/\/app$/);
});

test("local money on: USDC that came back shows its own amount and transaction, and nobody has to write to Salapi", async ({ page, baseURL }) => {
  const server = await openRamp(page, baseURL!, () => ({ ok: false, problem: "unavailable" }));
  server.order = order("withdraw", "failed", { transactionHash: hash, returned });
  await page.setViewportSize({ width: 360, height: 740 });
  await page.goto(`/withdraw/order/${id}`);
  await expect(page.getByRole("heading", { name: "Your USDC came back" })).toBeVisible();
  await expect(page.getByRole("link", { name: "2.81 USDC" })).toHaveAttribute("href", `https://stellar.expert/explorer/testnet/tx/${returned.transactionHash}`);
  await expect(page.getByRole("link", { name: "Contact support" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Start again" })).toHaveCount(0);
  await page.getByRole("button", { name: "See balance" }).click();
  await expect(page).toHaveURL(/\/app$/);
});

test("local money on: only part of the USDC came back, so both amounts are said and Salapi can still be written to", async ({ page, baseURL }) => {
  const server = await openRamp(page, baseURL!, () => ({ ok: false, problem: "unavailable" }));
  server.order = order("withdraw", "failed", { transactionHash: hash, returned: { ...returned, units: "1000000" } });
  await page.goto(`/withdraw/order/${id}`);
  await expect(page.getByRole("heading", { name: "Only part of your USDC is back" })).toBeVisible();
  await expect(page.getByText("The partner sent back 0.10 of 2.81 USDC.")).toBeVisible();
  await expect(page.getByRole("link", { name: "Contact support" })).toBeVisible();
});

test("local money on: a withdrawal that lost its USDC is found again from Withdraw, and its page asks until it can tell", async ({ page, baseURL }) => {
  const server = await openRamp(page, baseURL!, () => ({ ok: false, problem: "unavailable" }));
  server.order = order("withdraw", "failed", { transactionHash: hash, returned: "unknown" });
  const card = page.locator("[data-ramp-open]");
  // Which one still counts is the server's to say (scripts/ramp-orders.test.mts); without one there is no card.
  await Promise.all([page.waitForResponse("**/api/ramp/orders"), page.goto("/withdraw")]);
  await expect(page.getByRole("radio").first()).toBeVisible(); await expect(card).toHaveCount(0);
  server.lost = [server.order];
  await page.goto("/withdraw");
  await expect(card).toContainText("Problem with a withdrawal");
  for (const locale of ["tl", "id", "vi", "en"]) for (const [width, height] of [...SHORT_PHONES, [390, 844]]) {
    await page.context().addCookies([{ name: "salapi_locale", value: locale, url: baseURL! }]);
    await page.setViewportSize({ width, height });
    await page.goto("/withdraw");
    await expect(card).toBeVisible();
    await expect.poll(() => wholePage(page), `${width}x${height} ${locale}`).toEqual({ over: 0, cut: [] });
  }
  await card.getByRole("button", { name: "View status" }).click();
  await expect(page.getByText("Did the USDC come back?")).toBeVisible();
  await expect(page.getByRole("link", { name: "Contact support" })).toBeVisible();
  server.order = { ...server.order, returned };
  await expect(page.getByRole("heading", { name: "Your USDC came back" })).toBeVisible({ timeout: 15_000 });
  // A partner is slow just when orders get lost: the card is there before it answers, and goes once it says all is settled.
  let answer!: () => void;
  const held = new Promise<void>(resolve => { answer = resolve; });
  await page.route("**/api/ramp/orders/*", async route => { await held; await route.fallback(); });
  await page.goto("/withdraw");
  await expect(card).toBeVisible();
  answer();
  await expect(card).toHaveCount(0);
  // With an older one that is not settled, that one is led back to.
  const older = "0b7c3f7e-52a4-4c1d-9a55-2f1f6f0f7a11";
  server.lost = [...server.lost, { ...server.lost[0], id: older }];
  const asked = page.waitForResponse(`**/api/ramp/orders/${older}`);
  await page.goto("/withdraw");
  await asked;
  await card.getByRole("button", { name: "View status" }).click();
  await expect(page).toHaveURL(new RegExp(`/withdraw/order/${older}`));
});

test("local money off: an order's address leads back to the screens of before", async ({ page, baseURL }) => {
  test.skip(!["localhost", "127.0.0.1", "[::1]"].includes(new URL(baseURL!).hostname), "A signed-in Production account may have it open");
  await page.goto(`/topup/order/${id}`);
  await expect(page).toHaveURL(/\/topup$/);
  await page.goto(`/withdraw/order/${id}`);
  await expect(page).toHaveURL(/\/withdraw$/);
});
