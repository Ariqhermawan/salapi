import { existsSync, readFileSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";

// Board farreledwin/salapi#23 (found with PR #549, 17 Dec 2026): in the web version's Contribute popup over the Vault, the
// popup's Close (X) sat on the top right corner of Thank you's blue card. Close sits over the frame's top right, on the
// header row of Amount and Review; Thank you has no header, so the receipt keeps that row empty (VaultParts.module.css,
// `html[data-web-popup="contribute"]`). From the Vault's own Contribute, on the laptop sizes of the owner's QA: Close
// never meets the blue card, stays clickable, and the receipt still fits the popup without scrolling, at 80% or larger.

const SIZES = [[1366, 657], [1536, 709], [1389, 868], [1707, 960], [1536, 650]] as const;
const HASH = "c".repeat(64);
const LINK = `https://stellar.expert/explorer/testnet/tx/${HASH}`;

test.use({ isMobile: false, hasTouch: false });

test.beforeEach(({ baseURL }) => {
  test.skip(!["localhost", "127.0.0.1", "[::1]"].includes(new URL(baseURL!).hostname), "Local build action IDs and fixture interception must not target a remote deployment");
});

function actionNames() {
  const names = new Map<string, string>();
  for (const path of [process.env.E2E_SERVER_ACTION_MANIFEST, ".next/server/server-reference-manifest.json", ".next/dev/server/server-reference-manifest.json"]) {
    if (!path || !existsSync(path)) continue;
    const manifest = JSON.parse(readFileSync(path, "utf8"));
    for (const [id, value] of Object.entries(manifest.node as Record<string, { exportedName: string }>)) names.set(id, value.exportedName);
  }
  if (!names.size) throw new Error("No Next.js Server Action manifest is available");
  return names;
}

/** The Vault's reads and its Contribute answered here (nothing reaches Testnet), with a fresh quote. */
async function vaultFixture(page: Page) {
  await page.route("**/api/market-prices*", route => {
    const now = Math.floor(Date.now() / 1000);
    return route.fulfill({ json: { status: "fresh", source: "CoinGecko", fetchedAt: now, assets: {
      xlm: { prices: { usd: 0.25, php: 14.5, idr: 4000, vnd: 6375 }, updatedAt: now },
      usdc: { prices: { usd: 1, php: 58, idr: 16000, vnd: 25500 }, updatedAt: now } } } });
  });
  const pool = { ok: true, contractId: "CD6BAEMDNX7DMIGPSVMQTRXB6UHP45JG7BIICBK73P75QESBW6D5TPIA", active: true, viewer: null,
    config: { signers: [], cap_bps: 2000, timelock_ledgers: 20 },
    status: { balance: "80307692", cap: "16061538", allowance: "16061538", spent_24h: "0", paused: false, epoch: "0", ledger: 100, next_id: "1" } };
  const names = actionNames();
  const writes: string[] = [];
  await page.route("**/*", route => {
    const request = route.request();
    if (new URL(request.url()).pathname === "/api/public/disaster-vault/events")
      return route.fulfill({ json: { ok: true, events: [], complete: true, windowDays: 7, counts: { contributions: 0, payouts: 0 } } });
    if (request.method() !== "POST" || !request.headers()["next-action"]) return route.fallback();
    const name = names.get(request.headers()["next-action"]) ?? "unknown";
    let value: unknown;
    if (name === "disasterV4State") value = pool;
    else if (name === "disasterV4FeaturedResponse") value = { ok: true, featured: null };
    else if (name === "disasterV4Proposals") value = { ok: true, viewer: null, proposals: [] };
    else if (name === "disasterV4Events") value = { ok: true, events: [], complete: true, windowDays: 7, counts: { contributions: 0, payouts: 0 } };
    else if (name === "disasterV4PartnerAssignment") value = { ok: true, assignment: null, viewer: null, released: false };
    else if (name === "disasterV4Contribute") { writes.push(name); value = { ok: true, hash: HASH, link: LINK, amountStroops: "20000000", amountUsd: "5" }; }
    else return route.fallback();
    return route.fulfill({ contentType: "text/x-component", body: `0:{"a":"$@1","f":"","i":false}\n1:${JSON.stringify(value)}\n` });
  });
  return writes;
}

/** Close's box, the blue card's box (both on the page), whether Close is what a click at its centre hits, and the frame's
 *  scroller and the receipt's zoom. */
async function measure(page: Page) {
  const popup = page.getByTestId("web-contribute");
  const done = page.frameLocator('[data-testid="web-contribute"] iframe').getByTestId("vault-contribute-done");
  const close = (await popup.getByRole("button", { name: "Close", exact: true }).boundingBox())!;
  const card = (await done.locator("div:has(> h1)").boundingBox())!;
  const hit = await page.evaluate(({ x, y }) => document.elementFromPoint(x, y)?.closest("button")?.getAttribute("aria-label") ?? null,
    { x: close.x + close.width / 2, y: close.y + close.height / 2 });
  const frame = await done.evaluate(host => {
    const main = host.ownerDocument.querySelector("main.sl-main")!;
    const zoom = Number((host.querySelector<HTMLElement>(":scope > div:has(h1)")?.style.zoom) || 1);
    return { scroll: main.scrollHeight, client: main.clientHeight, zoom };
  });
  const apart = close.x >= card.x + card.width || close.x + close.width <= card.x || close.y >= card.y + card.height || close.y + close.height <= card.y;
  return { close, card, apart, hit, ...frame };
}

test("Contribute's Thank you keeps the popup's Close off the blue card on every laptop size", async ({ page, baseURL }) => {
  test.setTimeout(180_000);
  const [[width, height]] = SIZES;
  await page.setViewportSize({ width, height });
  await page.context().addCookies([["salapi_view", "web"], ["salapi_e2e_balance", "1000000000"]].map(([name, value]) => ({ name, value, url: baseURL! })));
  const writes = await vaultFixture(page);
  await page.goto("/vault");
  await page.waitForLoadState("load");

  // The Vault's own Contribute opens the popup once the page has hydrated: click until it opens.
  const popup = page.getByTestId("web-contribute");
  await expect(async () => {
    await page.getByRole("button", { name: "Contribute", exact: true }).first().click();
    await expect(popup).toBeVisible({ timeout: 2_000 });
  }).toPass({ timeout: 60_000 });
  const flow = page.frameLocator('[data-testid="web-contribute"] iframe');
  // Amount and Review: their header's right end is where Close sits.
  const review = flow.getByRole("button", { name: "Review contribution", exact: true });
  await expect(async () => {
    await flow.getByLabel("Amount · USD", { exact: true }).fill("5");
    await expect(review).toBeEnabled({ timeout: 2_000 });
  }).toPass({ timeout: 60_000 });
  await review.click();
  await flow.getByRole("button", { name: "Confirm contribution", exact: true }).click();
  await expect(flow.getByTestId("vault-contribute-done")).toBeVisible({ timeout: 30_000 });
  await expect(flow.getByRole("heading", { name: "Thank you!", exact: true })).toBeVisible();
  expect(writes).toEqual(["disasterV4Contribute"]);

  for (const [w, h] of SIZES) {
    await page.setViewportSize({ width: w, height: h });
    // The receipt rises in and refits to the new size: read it once it has settled.
    await expect.poll(async () => (await measure(page)).apart, { message: `${w} × ${h}: Close covers the blue card`, timeout: 10_000 }).toBe(true);
    await page.waitForTimeout(500);
    const at = await measure(page);
    expect(at.apart, `${w} × ${h}: Close ${JSON.stringify(at.close)} meets the blue card ${JSON.stringify(at.card)}`).toBe(true);
    expect(at.hit, `${w} × ${h}: Close is not what a click there hits`).toBe("Close");
    expect(at.scroll, `${w} × ${h}: the receipt scrolls (${at.scroll} px in ${at.client})`).toBeLessThanOrEqual(at.client);
    expect(at.zoom, `${w} × ${h}: the receipt is drawn under 80%`).toBeGreaterThanOrEqual(0.8);
  }

  // Done still closes the popup back onto the Vault.
  await flow.getByRole("button", { name: "Done", exact: true }).click();
  await expect(popup).toHaveCount(0);
  await expect(page).toHaveURL(/\/vault(\?|$)/);
});
