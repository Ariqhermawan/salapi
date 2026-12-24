import { readFileSync } from "node:fs";
import { test, expect, type Page, type TestInfo } from "@playwright/test";
import { QUOTE_FRESH_AGE_MS } from "../lib/market-prices";
import { readyBar } from "./helpers";

// Actual /send rendering, isolated HTTP fixtures. All Server Actions are
// intercepted, including unexpected writes. Never confirm a real transfer.
const address = "GCGZVDFYMFKJFPDKMJDNZXU7ZFIPSOZ22367XHIQ32VOH56ELN5ISZND";
const photo = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aE1cAAAAASUVORK5CYII=";
const receiptHash = "ab".repeat(32);
const explorer = `https://stellar.expert/explorer/testnet/tx/${receiptHash}`;
const intentId = "11111111-1111-4111-8111-111111111111";
const sender = "GAKZLTZFGSSM372XUKW2ZIJ5GSHVVIW5BYZIKIXRW2BW4MM6TUI5536Y";
function actionNames() {
  const manifestPath = process.env.E2E_SERVER_ACTION_MANIFEST ?? ".next/server/server-reference-manifest.json";
  const manifest = JSON.parse(readFileSync(manifestPath, "utf8"));
  return new Map(Object.entries(manifest.node as Record<string, { exportedName: string }>).map(([id, value]) => [id, value.exportedName]));
}

async function fixture(page: Page, options: {
  result?: object;
  slowLookup?: boolean;
  slowPhoto?: boolean;
  photo?: string | null;
  canonical?: string;
  changed?: boolean;
  usdPrice?: number | null;
  staleQuote?: boolean;
  mockSuccess?: boolean;
  suggestions?: { username: string; wallet: string }[];
  suggestionsUnavailable?: boolean;
  prepare?: object;
  confirm?: object;
} = {}) {
  let releaseLookup!: () => void, releasePhoto!: () => void;
  const lookupGate = new Promise<void>(resolve => { releaseLookup = resolve; });
  // The mount effect asks for the sender's handle: once it does, the form is hydrated and typing sticks.
  let hydrated!: () => void;
  const hydration = new Promise<void>(resolve => { hydrated = resolve; });
  const photoGate = new Promise<void>(resolve => { releasePhoto = resolve; });
  const calls = { lookups: 0, photos: 0, suggestions: 0, writes: 0 };
  const quoteRequests: Array<number | null> = [];
  const submitted: unknown[][] = [];
  const preparations: unknown[][] = [];
  let preparedAmount = "";
  const names = actionNames();
  let usdPrice = options.usdPrice === undefined ? 0.125 : options.usdPrice;
  let staleQuote = options.staleQuote ?? false;
  await page.route("**/*", async route => {
    const request = route.request();
    const url = new URL(request.url());
    if (url.pathname === "/api/market-prices") {
      quoteRequests.push(usdPrice);
      if (usdPrice === null) {
        return route.fulfill({ json: { status: "unavailable", source: "CoinGecko", reason: "provider-unavailable" } });
      }
      const fetchedAt = Math.floor(Date.now() / 1000);
      const updatedAt = fetchedAt - (staleQuote ? 180 : 0);
      return route.fulfill({ json: { status: "fresh", source: "CoinGecko", fetchedAt, assets: {
        xlm: { prices: { usd: usdPrice, php: usdPrice * 58, idr: usdPrice * 16000, vnd: usdPrice * 25500 }, updatedAt },
        usdc: { prices: { usd: 1, php: 58, idr: 16000, vnd: 25500 }, updatedAt },
      } } });
    }
    if (url.pathname === "/api/transfers/recipient-identity") {
      calls.photos++; if (options.slowPhoto) await photoGate;
      const username = url.searchParams.get("username");
      return route.fulfill({ json: options.changed ? { ok: false, code: "changed" }
        : { ok: true, username, address, handle: options.canonical ?? username, photoUrl: options.photo ?? null } });
    }
    if (url.pathname === "/api/transfers/recipient-suggestions") {
      calls.suggestions++;
      if (options.suggestionsUnavailable) return route.fulfill({ status: 503, json: { ok: false, code: "unavailable" } });
      const prefix = url.searchParams.get("prefix") ?? "";
      // By default the verified prefix list knows the typed username exactly, as Review needs (Send46.tsx: a known person).
      const suggestions = (options.suggestions ?? (prefix.length >= 3 ? [{ username: prefix, wallet: address }] : [])).filter(item => item.username.startsWith(prefix)).slice(0, 8);
      return route.fulfill({ json: { ok: true, suggestions } });
    }
    if (request.method() !== "POST" || !request.headers()["next-action"]) return route.continue();
    const name = names.get(request.headers()["next-action"]);
    const args = JSON.parse(request.postData() ?? "[]");
    let result: unknown = null;
    if (name === "myHandle") { result = "ariqhermawan"; hydrated(); }
    // D4: Send asks on mount for an unresolved server receipt; none in these fixtures.
    else if (name === "unresolvedSendReceipt") result = null;
    else if (name === "lookupRecipient") {
      calls.lookups++; if (options.slowLookup) await lookupGate;
      result = options.result ?? { ok: true, username: args[0], address };
    } else if (name === "prepareUsernameSend") {
      preparations.push(args); preparedAmount = args[1];
      result = options.prepare ?? { ok: true, intentId, sender, username: args[0], recipient: args[2], amountStroops: args[1],
        feeStroops: "100", expiresAt: "2099-01-01T00:00:00.000Z" };
    } else if (name === "confirmUsernameSend") {
      calls.writes++;
      submitted.push(args);
      result = options.confirm ?? (options.mockSuccess && args.length === 1 && args[0] === intentId
        ? { ok: true, to: address, hash: receiptHash, link: explorer, amountStroops: preparedAmount }
        : { ok: false, error: "Financial writes are blocked in this fixture" });
    } else if (name === "cancelUsernameSend") result = { ok: true };
    else {
      calls.writes++;
      submitted.push(args);
      result = { ok: false, error: `Unexpected Server Action ${name ?? "unknown"}` };
    }
    return route.fulfill({ contentType: "text/x-component", body: `0:{"a":"$@1","f":"","i":false}\n1:${JSON.stringify(result)}\n` });
  });
  await page.goto("/send", { waitUntil: "domcontentloaded" });
  const main = page.locator("#app-content");
  await expect(main.getByRole("heading", { name: "Send money", exact: true })).toBeVisible();
  await hydration;
  await expect(main.getByLabel("Choose your username", { exact: true })).toHaveCount(0);
  await page.evaluate(() => document.fonts.ready); // assert layout after font metrics settle, not fallback-only
  await main.getByLabel("Amount · USD", { exact: true }).fill("5");
  if (options.usdPrice === null) await expect(main).toContainText("A fresh CoinGecko quote is unavailable.");
  else if (options.staleQuote) await expect(main).toContainText("The CoinGecko quote is stale.");
  else {
    await expect.poll(() => quoteRequests.length).toBeGreaterThan(0);
    await expect(main).not.toContainText("The CoinGecko quote is stale.");
    await expect(main).not.toContainText("A fresh CoinGecko quote is unavailable.");
  }
  return { main, calls, quoteRequests, submitted, preparations, releaseLookup, releasePhoto,
    setUsdPrice: (price: number) => { usdPrice = price; },
    setStaleQuote: (stale: boolean) => { staleQuote = stale; } };
}

test("a refreshed USD quote keeps reviewed XLM and its receipt exact", async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const f = await fixture(page, { mockSuccess: true, usdPrice: 0.13 });
  await f.main.getByLabel("Amount · USD", { exact: true }).fill("1.00");
  await f.main.getByLabel("To", { exact: true }).fill("imam");
  await page.getByRole("button", { name: "Review transfer", exact: true }).click();
  const review = f.main.getByRole("article", { name: "Transfer review details" });
  await expect(review.locator('[class*="summaryNative"]')).toHaveCount(0);
  await expect(review.locator('[class*="summaryAmount"]')).toContainText("$1.00");
  await expect(review).toContainText("Test money only. It has no real value.");
  // The From row names the sender with their photo (or initials), and the balance on the line under it.
  const from = review.getByTestId("send-review-from");
  await expect(from.locator("[data-account-avatar]")).toBeVisible();
  await expect(review).not.toContainText("Salapi balance");
  await expect(review).toContainText("Free");
  await expect(review.getByText("Maximum network fee", { exact: true })).toBeHidden();
  await page.screenshot({ path: testInfo.outputPath("send-review-390.png") });
  await review.getByText("Transfer details", { exact: true }).click();
  await expect(review).toContainText(/7\.6923077\s*Testnet XLM/);
  await expect(review).toContainText("Maximum network fee");
  await review.getByText("Show full wallet address", { exact: true }).click();
  await expect(review.getByText(address, { exact: true })).toBeVisible();

  f.setUsdPrice(0.25);
  const refreshed = page.waitForResponse(response => new URL(response.url()).pathname === "/api/market-prices");
  await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
  await refreshed;
  expect(f.quoteRequests).toEqual([0.13, 0.25]);
  await expect(review).toContainText(/7\.6923077\s*Testnet XLM/);
  await readyBar(page).getByRole("button", { name: "Send", exact: true }).click();

  expect(f.preparations).toEqual([["imam", "76923077", address]]);
  expect(f.submitted).toEqual([[intentId]]);
  const receipt = f.main.getByRole("article", { name: "Transfer receipt details" });
  await expect(f.main.getByRole("status")).toContainText("You sent $1 to @imam");
  await expect(receipt).toContainText("Date");
  await expect(receipt).toContainText("Recipient wallet");
  await expect(receipt).toContainText("Receipt ID");
  await page.screenshot({ path: testInfo.outputPath("send-receipt-390.png") });
  await receipt.getByText("Transfer details", { exact: true }).click();
  await expect(receipt).toContainText(/7\.6923077\s*Testnet XLM/);
  await expect(receipt).toContainText("USD estimate at review");
  await expect(receipt).toContainText("$1.00");
  await expect(f.main.locator(`a[href="${explorer}"]`)).toBeVisible();
});

test("quick taps on Review transfer send nothing, one on the review that was read does", async ({ page }) => {
  await page.clock.install({ time: new Date() });
  const f = await fixture(page);
  await f.main.getByLabel("To", { exact: true }).fill("imam");
  const next = page.getByRole("button", { name: "Review transfer", exact: true });
  await expect(next).toBeEnabled();
  // The time stands still, so a slow computer taps as quickly as a finger.
  await page.clock.pauseAt(Date.now() + 5_000);
  await next.click();
  const send = f.main.getByRole("button", { name: "Send", exact: true });
  for (let tap = 0; tap < 3; tap++) await send.click();
  await page.clock.resume();
  await expect(readyBar(page)).toBeVisible();
  expect(f.submitted).toEqual([]);
  await readyBar(page).getByRole("button", { name: "Send", exact: true }).click();
  await expect.poll(() => f.submitted).toEqual([[intentId]]);
});

test("an expired reviewed USD quote returns to the amount form before sending", async ({ page }) => {
  const f = await fixture(page);
  await page.clock.install({ time: new Date() });
  await f.main.getByLabel("To", { exact: true }).fill("imam");
  await page.getByRole("button", { name: "Review transfer", exact: true }).click();
  const confirm = readyBar(page).getByRole("button", { name: "Send", exact: true });
  await expect(confirm).toBeEnabled();

  await page.clock.setSystemTime(Date.now() + QUOTE_FRESH_AGE_MS + 1_000);
  expect(f.quoteRequests).toEqual([0.125]);
  await confirm.click();

  await expect(f.main.getByRole("alert")).toContainText("The CoinGecko quote expired. Review the updated XLM amount before sending.");
  await expect(confirm).toHaveCount(0);
  await expect(f.main.getByLabel("Amount · USD", { exact: true })).toHaveValue("5");
  expect(f.submitted).toEqual([]);
});

test("USD sends start at $1 and remain an exact Testnet quote", async ({ page }) => {
  const f = await fixture(page);
  await f.main.getByLabel("To", { exact: true }).fill("imam");
  const amount = f.main.getByLabel("Amount · USD", { exact: true });
  const review = page.getByRole("button", { name: "Review transfer", exact: true });
  const minimumMessage = f.main.getByText("Enter $1 or more.", { exact: true });
  await amount.fill("0.99");
  await expect(minimumMessage).toBeVisible();
  await expect(review).toBeDisabled();
  await amount.fill("1.00");
  await expect(minimumMessage).toHaveCount(0);
  await expect(review).toBeEnabled();
  expect(f.preparations).toEqual([]);
  expect(f.submitted).toEqual([]);
});

test("verified prefix suggestions show only public username and wallet, then exact lookup still gates review", async ({ page }) => {
  const f = await fixture(page, { suggestions: [
    { username: "imam", wallet: sender },
    { username: "imran_01", wallet: address },
  ] });
  const input = f.main.getByLabel("To", { exact: true });
  const response = page.waitForResponse(item => new URL(item.url()).pathname === "/api/transfers/recipient-suggestions");
  await input.fill("im");
  await response;

  const list = f.main.getByRole("group", { name: "Username suggestions" });
  const suggestion = list.getByRole("button", { name: "@imam", exact: true });
  await expect(suggestion).toBeVisible();
  await expect(list.getByRole("button", { name: "@imran_01", exact: true })).toBeVisible();
  await expect(suggestion).not.toContainText("photo");
  expect(f.calls.suggestions).toBe(1);
  expect(f.calls.lookups).toBe(0);

  await suggestion.click();
  await expect(input).toHaveValue("imam");
  // Send46.tsx row(): the chosen person is bold, with their wallet under the name and a check after it.
  const chosen = f.main.getByRole("button", { name: "@imam", exact: true });
  await expect(chosen).toHaveAttribute("aria-pressed", "true");
  await expect(chosen).toContainText("gakz…536y");
  expect(f.calls.lookups).toBe(0);
  await page.getByRole("button", { name: "Review transfer", exact: true }).click();
  await expect(f.main.getByRole("article", { name: "Transfer review details" })).toBeVisible();
  expect(f.calls.lookups).toBe(1);
  expect(f.preparations).toEqual([["imam", "400000000", address]]);
  expect(f.submitted).toEqual([]);
});

test("unavailable suggestions leave exact recipient review available", async ({ page }) => {
  const f = await fixture(page, { suggestionsUnavailable: true });
  const input = f.main.getByLabel("To", { exact: true });
  const response = page.waitForResponse(item => new URL(item.url()).pathname === "/api/transfers/recipient-suggestions");
  await input.fill("im");
  await response;
  await expect(f.main.getByText("Suggestions are unavailable. Exact username entry still works at review.")).toBeVisible();

  await input.fill("imam");
  await page.getByRole("button", { name: "Review transfer", exact: true }).click();
  await expect(f.main.getByRole("article", { name: "Transfer review details" })).toBeVisible();
  expect(f.calls.lookups).toBe(1);
  expect(f.preparations).toEqual([["imam", "400000000", address]]);
  expect(f.submitted).toEqual([]);
});

test("an unavailable market rate prevents USD review without a demo fallback", async ({ page }) => {
  const f = await fixture(page, { usdPrice: null });
  await f.main.getByLabel("Amount · USD", { exact: true }).fill("50");
  await f.main.getByLabel("To", { exact: true }).fill("imam");
  await expect.poll(() => f.quoteRequests).toEqual([null]);
  await expect(page.getByRole("button", { name: "Review transfer", exact: true })).toBeDisabled();
  await expect(f.main).toContainText("A fresh CoinGecko quote is unavailable.");
  await expect(f.main.getByRole("button", { name: "Enter XLM", exact: true })).toHaveCount(0);
  await expect(f.main.getByRole("article", { name: "Transfer review details" })).toHaveCount(0);
  await expect(f.main).not.toContainText("446.1538462");
  expect(f.calls.lookups).toBe(0);
  expect(f.submitted).toEqual([]);
});

test("prototype Send exposes USD entry without a native XLM control", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const f = await fixture(page, { usdPrice: 0.13 });
  const main = f.main;
  await expect(main.getByLabel("Amount · USD", { exact: true })).toBeVisible();
  await expect(main.getByLabel("Amount · XLM", { exact: true })).toHaveCount(0);
  await expect(main.getByRole("button", { name: "Enter XLM", exact: true })).toHaveCount(0);
  expect(f.submitted).toEqual([]);
});

test("clicking the empty amount row focuses the USD input outside its one-character hit area", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const f = await fixture(page, { usdPrice: 0.13 });
  const amount = f.main.getByLabel("Amount · USD", { exact: true });
  await amount.fill("");
  await amount.blur();

  const tapTarget = await amount.evaluate(input => {
    const row = input.closest("[data-amount-row]")!.getBoundingClientRect();
    const field = input.getBoundingClientRect();
    return { x: row.right - 2, y: row.y + row.height / 2, fieldRight: field.right };
  });
  expect(tapTarget.x).toBeGreaterThan(tapTarget.fieldRight);
  await page.mouse.click(tapTarget.x, tapTarget.y);
  await expect(amount).toBeFocused();
  await page.keyboard.type("20");

  await expect(amount).toHaveValue("20");
  expect(f.submitted).toEqual([]);
});

for (const [width, height] of [[320, 568], [390, 844], [511, 1000]] as const) {
  test(`Send form follows the prototype at ${width}px without weakening transfer gates`, async ({ page }, testInfo: TestInfo) => {
    await page.setViewportSize({ width, height });
    const f = await fixture(page, { staleQuote: true });
    const main = f.main;
    const form = main.getByRole("region", { name: "Transfer details" });
    const amount = form.getByLabel("Amount · USD", { exact: true });
    const review = page.getByRole("button", { name: "Review transfer", exact: true }); // the pinned bar sits on the phone layer
    const refresh = form.getByRole("button", { name: "Refresh quote", exact: true });
    const firstPreset = form.getByRole("button", { name: "$2", exact: true });
    await expect(form.getByText("Recent", { exact: true })).toBeVisible();
    await expect(form.getByText("No one yet. People you send to show up here.", { exact: true })).toBeVisible();
    await form.getByLabel("To", { exact: true }).fill("imam");
    await amount.fill("20");
    await amount.blur();

    await expect(main.locator("header h1")).toHaveText("Send money");
    await expect(main.getByRole("button", { name: "Receive" })).toHaveCount(0);
    await expect(main.getByRole("heading", { name: "Send money", exact: true })).toBeVisible();
    await expect(main.locator('img[src="/illustrations/send.png"]')).toHaveCount(0);
    await expect(form.getByLabel("To", { exact: true })).toBeVisible();
    await expect(form.locator("section[aria-label='Recipient']")).toBeVisible();
    await expect(form.locator("section[aria-label='Amount']")).toBeVisible();
    await expect(amount).toHaveValue("20");
    await expect(amount).toHaveCSS("text-align", "left");
    await expect(form.getByRole("button", { name: "Enter XLM", exact: true })).toHaveCount(0);
    await expect(form.getByText("Recent", { exact: true })).toHaveCount(0);
    await expect(form.getByRole("status")).toContainText("The CoinGecko quote is stale.");
    await expect(refresh).toBeEnabled();
    await expect(review).toBeDisabled();

    const layout = await amount.evaluate(input => {
      const main = input.closest("main")!;
      const style = getComputedStyle(input);
      return {
        clientWidth: main.clientWidth,
        scrollWidth: main.scrollWidth,
        fontFamily: style.fontFamily,
        amountFontSize: style.fontSize,
        amountAlignment: style.textAlign,
        amountWidth: input.getBoundingClientRect().width,
        amountRowWidth: input.parentElement!.getBoundingClientRect().width,
      };
    });
    expect(layout.scrollWidth).toBeLessThanOrEqual(layout.clientWidth + 1);
    expect(layout.fontFamily.toLowerCase()).toContain("outfit");
    expect(Number.parseFloat(layout.amountFontSize)).toBeGreaterThanOrEqual(30);
    expect(layout.amountAlignment).toBe("left");
    expect(layout.amountWidth).toBeGreaterThan(0);
    const staleReview = await review.boundingBox();
    expect(staleReview!.y + staleReview!.height).toBeLessThanOrEqual(height);
    await firstPreset.scrollIntoViewIfNeeded();
    await expect(firstPreset).toBeInViewport();
    await expect(review).toBeInViewport();
    if (width === 390) {
      await expect(form).toContainText("The CoinGecko quote is stale.");
      await expect(main.getByText("Powered by Stellar", { exact: true })).toBeHidden();
      const framePattern = await page.locator(".sl-app-frame").evaluate(frame => {
        const style = getComputedStyle(frame, "::before");
        return { content: style.content, drawing: style.backgroundImage };
      });
      expect(framePattern.content).not.toBe("none");
      // The page's mesh, top to bottom: the shell's pattern over its mirror image (lossless WebP, media-performance test).
      expect(framePattern.drawing).toContain("page-pattern-light.webp");
      await expect(main.locator('img[src="/illustrations/send.png"]')).toHaveCount(0);
      await expect(main.locator('img[src="/prototype-ui/doodle-coins.png"]')).toHaveCount(0);
    }
    await page.screenshot({ path: testInfo.outputPath(`send-form-${width}.png`) });

    f.setStaleQuote(false);
    const refreshed = page.waitForRequest(request => new URL(request.url()).searchParams.get("refresh") === "1");
    await refresh.click();
    await refreshed;
    await expect(amount).toHaveValue("20");
    await expect(review).toBeEnabled();
    await expect(form).not.toContainText("The CoinGecko quote is stale.");
    await expect(form).not.toContainText("A fresh CoinGecko quote is unavailable.");
    await page.screenshot({ path: testInfo.outputPath(`send-form-${width}-fresh.png`) });
    const freshReview = await review.boundingBox();
    expect(freshReview!.y + freshReview!.height).toBeLessThanOrEqual(height);
    expect(f.calls.writes).toBe(0);
  });
}

for (const width of [390, 1280]) test(`review shows the recipient's profile photo and exact destination at ${width}px without waiting for photos`, async ({ page }, testInfo) => {
  await page.setViewportSize({ width, height: 844 });
  const errors: string[] = []; page.on("pageerror", error => errors.push(error.message));
  const f = await fixture(page, { photo, slowPhoto: true });
  await f.main.getByLabel("To", { exact: true }).fill("@IMAM");
  await page.getByRole("button", { name: "Review transfer", exact: true }).click();
  const review = f.main.getByRole("article", { name: "Transfer review details" });
  await expect(review).toContainText("@imam");
  await review.getByText("Transfer details", { exact: true }).click();
  await review.getByText("Show full wallet address", { exact: true }).click();
  await expect(review).toContainText(address);
  await expect(review).toContainText("Username registered on Stellar Testnet");
  await expect(f.main.getByRole("button", { name: "Send", exact: true })).toBeEnabled();
  f.releasePhoto();
  await expect(review.getByRole("img", { name: "@imam", exact: true })).toBeVisible();
  await expect(review.getByRole("img", { name: "@imam", exact: true })).toHaveAttribute("src", photo);
  await expect(review).toContainText("could still be the wrong person");
  const dialog = page.locator("dialog[open]");
  await expect(dialog).toBeVisible();
  expect(await dialog.evaluate(node => node.matches(":modal"))).toBe(true);
  const bounds = await dialog.boundingBox(); const frame = await page.locator(".sl-app-frame").boundingBox();
  const confirm = await dialog.getByRole("button", { name: "Send", exact: true }).boundingBox();
  const navigationLocator = page.locator(".sl-tabbar");
  const navigation = await navigationLocator.isVisible() ? await navigationLocator.boundingBox() : null;
  expect(bounds!.x).toBeGreaterThanOrEqual(frame!.x);
  expect(bounds!.x + bounds!.width).toBeLessThanOrEqual(frame!.x + frame!.width);
  expect(Math.abs(bounds!.y + bounds!.height - (frame!.y + frame!.height))).toBeLessThanOrEqual(1);
  expect(confirm!.y).toBeGreaterThanOrEqual(bounds!.y);
  expect(confirm!.y + confirm!.height).toBeLessThanOrEqual(bounds!.y + bounds!.height);
  if (navigation) expect(bounds!.y + bounds!.height).toBeGreaterThanOrEqual(navigation.y); // modal overlay safely covers tab navigation when present
  expect(await dialog.getByTestId("transfer-review-actions").evaluate(node => {
    const button = node.querySelector("button"); if (!button) return false;
    const rect = button.getBoundingClientRect();
    const hit = document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2);
    return !!hit && button.contains(hit);
  })).toBe(true);
  await page.screenshot({ path: testInfo.outputPath(`recipient-review-${width}.png`), fullPage: false });
  expect(errors).toEqual([]); expect(f.calls).toEqual({ lookups: 1, photos: 1, suggestions: 1, writes: 0 });
});

for (const width of [320, 375, 390]) test(`a long recipient username keeps one reachable confirmation in the review sheet at ${width}px`, async ({ page }) => {
  await page.setViewportSize({ width, height: 812 });
  const f = await fixture(page, { photo });
  await f.main.getByLabel("To", { exact: true }).fill("nonimaharani");
  await page.getByRole("button", { name: "Review transfer", exact: true }).click();
  const dock = f.main.getByTestId("transfer-review-actions");
  const confirm = dock.getByRole("button", { name: "Send", exact: true });
  await expect(confirm).toBeVisible(); await expect(confirm).toBeEnabled();
  await expect(f.main.getByRole("button", { name: "Send", exact: true })).toHaveCount(1);
  const dialog = page.locator("dialog[open]");
  await expect(dialog).toBeVisible();
  expect(await dialog.evaluate(node => node.matches(":modal"))).toBe(true);
  const sheetBounds = await dialog.boundingBox(); const rect = await confirm.boundingBox();
  expect(rect!.y).toBeGreaterThanOrEqual(sheetBounds!.y);
  expect(rect!.y + rect!.height).toBeLessThanOrEqual(sheetBounds!.y + sheetBounds!.height);
  expect(await dock.evaluate(node => node.scrollWidth <= node.clientWidth + 1)).toBe(true);
  expect(await f.main.evaluate(el => el.scrollTop)).toBe(0);
  expect(f.calls.writes).toBe(0);
});

test("invalid characters are preserved and cannot silently become a registered recipient", async ({ page }) => {
  const f = await fixture(page);
  const input = f.main.getByLabel("To", { exact: true }); await input.fill("i-mam");
  await expect(input).toHaveValue("i-mam"); await expect(input).toHaveAttribute("aria-invalid", "true");
  await expect(f.main.getByRole("alert")).toContainText("No one matches “i-mam”.");
  await expect(page.getByRole("button", { name: "Review transfer", exact: true })).toBeDisabled();
  expect(f.calls.lookups).toBe(0); expect(f.calls.writes).toBe(0);
});

for (const code of ["not_found", "unavailable"]) test(`${code} has distinct recovery copy and cannot advance to confirmation`, async ({ page }) => {
  const f = await fixture(page, { result: { ok: false, code, error: "Fixture failure" } });
  await f.main.getByLabel("To", { exact: true }).fill("imma");
  await page.getByRole("button", { name: "Review transfer", exact: true }).click();
  await expect(f.main.getByRole("alert")).toContainText(code === "not_found" ? "@imma is not registered. Check the spelling" : "This does not mean it is unregistered");
  await expect(f.main.getByRole("button", { name: "Send", exact: true })).toHaveCount(0);
  expect(f.calls.writes).toBe(0);
});

test("editing while lookup is pending discards the old recipient instead of reviewing a stale destination", async ({ page }) => {
  const f = await fixture(page, { slowLookup: true });
  const input = f.main.getByLabel("To", { exact: true }); await input.fill("imam");
  await page.getByRole("button", { name: "Review transfer", exact: true }).click();
  await expect.poll(() => f.calls.lookups).toBe(1); await input.fill("nonimaharani"); f.releaseLookup();
  await expect(page.getByRole("button", { name: "Review transfer", exact: true })).toBeEnabled();
  await expect(f.main.getByRole("button", { name: "Send", exact: true })).toHaveCount(0);
  await expect(input).toHaveValue("nonimaharani"); expect(f.calls.photos).toBe(0); expect(f.calls.writes).toBe(0);
});

test("missing photo uses initials and an old registered alias clearly shows the current verified username", async ({ page }) => {
  const f = await fixture(page, { canonical: "imam_current" });
  await f.main.getByLabel("To", { exact: true }).fill("imam_old");
  await page.getByRole("button", { name: "Review transfer", exact: true }).click();
  const review = f.main.getByRole("article", { name: "Transfer review details" });
  await expect(review).toContainText("@imam_current"); await expect(review).toContainText("Via alias @imam_old");
  await expect(review.getByRole("img", { name: "@imam_current", exact: true })).toHaveCount(0);
  expect(f.calls.writes).toBe(0);
});

test("a rebound optional identity invalidates the review before any transfer can be submitted", async ({ page }) => {
  const f = await fixture(page, { changed: true });
  await f.main.getByLabel("To", { exact: true }).fill("imam");
  await page.getByRole("button", { name: "Review transfer", exact: true }).click();
  await expect(f.main.getByRole("alert")).toContainText("recipient changed");
  await expect(f.main.getByRole("button", { name: "Send", exact: true })).toHaveCount(0);
  expect(f.calls.writes).toBe(0);
});

test("the server's balance answer (amount plus network fee) lands under the amount with its limit, not under the username", async ({ page }) => {
  // The server rereads the wallet and adds the network fee: 2 XLM spendable at $0.125 is $0.25, less than the $1.00 reviewed.
  const f = await fixture(page, { prepare: { ok: false, code: "insufficient_balance", reason: "balance", spendableStroops: "20000000",
    limitStroops: "19999900", reserveStroops: "10000000", feeStroops: "100",
    error: "Your balance is too low for this amount and the Stellar network fee. Nothing was submitted." } });
  await f.main.getByLabel("Amount · USD", { exact: true }).fill("1.00");
  await f.main.getByLabel("To", { exact: true }).fill("imam");
  const review = page.getByRole("button", { name: "Review transfer", exact: true });
  await review.click();
  const line = f.main.locator("[data-shortfall]");
  await expect(line).toHaveAttribute("data-shortfall", "balance");
  // The limit is spendable less the fee, floored: 1.999990 XLM at $0.125 is $0.2499.
  await expect(line).toHaveText("More than your balance of $0.24 (≈ 1.99 XLM).");
  await expect(review).toBeDisabled();
  await expect(f.main.getByRole("article", { name: "Transfer review details" })).toHaveCount(0);
  await expect(f.main).not.toContainText("Nothing was submitted");
  expect(f.submitted).toEqual([]);
  // A new amount clears the server's answer for the old one.
  await f.main.getByLabel("Amount · USD", { exact: true }).fill("1.50");
  await expect(line).toHaveCount(0);
});

test("a Send rejected for its balance at submit returns to the form with the reserve named, never a network code", async ({ page }) => {
  const f = await fixture(page, { confirm: { ok: false, code: "insufficient_balance", reason: "reserve", spendableStroops: "5000000",
    limitStroops: "4999900", reserveStroops: "15000000", feeStroops: "100", error: "Your balance was too low when this was submitted. Nothing was moved." } });
  await f.main.getByLabel("Amount · USD", { exact: true }).fill("5");
  await f.main.getByLabel("To", { exact: true }).fill("imam");
  await page.getByRole("button", { name: "Review transfer", exact: true }).click();
  await readyBar(page).getByRole("button", { name: "Send", exact: true }).click();
  const line = f.main.locator("[data-shortfall]");
  await expect(line).toHaveAttribute("data-shortfall", "reserve");
  await expect(line).toHaveText("Stellar keeps 1.50 XLM in your wallet as a minimum reserve, so you can use up to $0.06 (≈ 0.49 XLM).");
  await expect(f.main).not.toContainText(/tx_|op_|resultXdr|txInsufficient/);
});

test("an unreadable balance at Review shows under the amount with a retry, not as a username error", async ({ page }) => {
  const f = await fixture(page, { prepare: { ok: false, code: "balance_unavailable", error: "Your available balance could not be confirmed. No transfer was prepared." } });
  await f.main.getByLabel("Amount · USD", { exact: true }).fill("1.00");
  await f.main.getByLabel("To", { exact: true }).fill("imam");
  await page.getByRole("button", { name: "Review transfer", exact: true }).click();
  const note = f.main.locator("[data-balance-unconfirmed]");
  await expect(note).toContainText("Your available balance could not be confirmed. No transfer was prepared.");
  await expect(note.getByRole("button", { name: "Try again", exact: true })).toBeVisible();
  await expect(f.main.getByLabel("To", { exact: true })).not.toHaveAttribute("aria-invalid", "true");
  expect(f.preparations).toHaveLength(1);
  await note.getByRole("button", { name: "Try again", exact: true }).click();
  await expect.poll(() => f.preparations.length).toBe(2);
});
