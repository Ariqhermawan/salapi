import { existsSync, readFileSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";
import { readyBar } from "./helpers";
import { DISASTER_SHOWCASES } from "../lib/disaster-showcase";
import { VAULT_HIDDEN } from "../lib/vault-key";

// DESIGN.md PR-10: the USDC Disaster Vault becomes current, CB76 the archive. The CI E2E server sets no rollout variable,
// so without the cookie these specs see Production (`off`): /vault and contribute are CB76 in XLM exactly as before.
// The harness-only `salapi_e2e_phase=default` cookie drives the flip [C21]. Server Actions are answered by fixtures
// (as in disaster.spec.ts); what a spec checks is which vault the server chose (the key every action names) and what
// the screen renders from it. Nothing here signs or reads Testnet.

test.beforeEach(({ baseURL }) => {
  test.skip(!["localhost", "127.0.0.1", "[::1]"].includes(new URL(baseURL!).hostname),
    "Local build action IDs, fixture interception and the rollout harness must not target a remote deployment");
});

type ActionInfo = { exportedName: string };
function actionNames() {
  const paths = [".next/server/server-reference-manifest.json", ".next/dev/server/server-reference-manifest.json"].filter(existsSync);
  const names = new Map<string, string>();
  for (const path of paths) {
    const manifest = JSON.parse(readFileSync(path, "utf8"));
    for (const [id, info] of Object.entries(manifest.node as Record<string, ActionInfo>)) names.set(id, info.exportedName);
  }
  if (!names.size) throw new Error("No Next.js Server Action manifest is available");
  return names;
}

const signers = [
  "GBYKBA4V3TN3L6LOAM5KWXHAWUGZD6C2NVOJC7NKGSZDOGJT46FUMOTT",
  "GAQFNAT4GDSYMSO56C45QPHUTB6SSLIA7YZVI2ARKBKGOJM5BI4F7FR3",
  "GCI3WTODXAKGEQV56IO4VBPWHCFWSSDTAM6QKLJYJ7LN36ZRLNY73TDK",
];
const CONTRACT = { "legacy-v4": "CB76BBGXPLCIFI2B6A5CTP2RHXARQY3YY77Q3K3OHXTR77UYDI4ZC4VK", "usdc-v4": "CCYTNWESB6MJ6U3EJSHQR7YFZ7OIDDX2V6JIVO2BYOWDAFC3EJOLIU75" } as const;
const causeFee = { id: "fee-42", ledger: 100, hash: "abcdef0123456789", link: "https://stellar.expert/explorer/testnet/tx/abcdef0123456789",
  action: "Cause donation fee", kind: "contribution", counterparty: null, amount: "100000", time: "2026-12-04T00:00:00Z", causeId: "42", stageIndex: 1 };

/** Answers every Disaster Vault action and the featured feeds; records each call with its arguments. */
async function fixture(page: Page, path: string, options: { viewer?: string; phase?: "default"; baseURL?: string; balance?: () => string; feed?: Record<string, unknown> } = {}) {
  const names = actionNames();
  const calls: { name: string; args: unknown[] }[] = [];
  const feeds: string[] = [];
  if (options.phase) await page.context().addCookies([{ name: "salapi_e2e_phase", value: options.phase, url: options.baseURL! }]);
  await page.route("**/api/market-prices", route => route.fulfill({ json: { status: "unavailable", source: "CoinGecko", reason: "provider-unavailable" } }));
  await page.route("**/*", async route => {
    const request = route.request();
    const pathname = new URL(request.url()).pathname;
    const feed = /^\/api\/public\/(cause-campaign-v[234])\/featured-disaster$/.exec(pathname);
    if (feed) { feeds.push(feed[1]); return route.fulfill({ json: options.feed?.[feed[1]] ?? { ok: true, featured: null } }); }
    // The vault feed is a public GET (perf round 3), recorded as the read it replaced, with its vault key.
    if (pathname === "/api/public/disaster-vault/events") {
      calls.push({ name: "disasterV4Events", args: [new URL(request.url()).searchParams.get("vault")] });
      return route.fulfill({ json: { ok: true, events: [causeFee], complete: true, windowDays: 7, counts: { contributions: 1, payouts: 0 } } });
    }
    const name = names.get(request.headers()["next-action"]);
    if (!name?.startsWith("disaster")) return route.continue();
    const args = JSON.parse(request.postData() ?? "[]") as unknown[];
    calls.push({ name, args });
    const vaultKey = (name === "disasterV4Proposals" || name === "disasterV4PartnerAssignment" ? args[1] : args.at(-1)) as keyof typeof CONTRACT;
    let value: unknown;
    if (name === "disasterV4State") value = { ok: true, vaultKey, asset: vaultKey === "usdc-v4" ? "USDC" : "XLM", contractId: CONTRACT[vaultKey] ?? CONTRACT["legacy-v4"],
      legacyContractId: null, active: false, viewer: options.viewer ?? null, config: { signers, cap_bps: 2000, timelock_ledgers: 20 },
      status: { balance: options.balance?.() ?? "80307692", cap: "16061538", allowance: "16061538", spent_24h: "0", paused: true, epoch: "0", ledger: 100, next_id: "1" } };
    else if (name === "disasterV4Proposals") value = { ok: true, viewer: options.viewer ?? null, proposals: [] };
    else if (name === "disasterV4Events") value = { ok: true, events: [causeFee], complete: true, windowDays: 7, counts: { contributions: 1, payouts: 0 } };
    else if (name === "disasterV4PartnerAssignment") value = { ok: true, assignment: null, viewer: options.viewer ?? null, released: false };
    else value = { ok: true, link: "https://stellar.expert/explorer/testnet/tx/ui-fixture-only" };
    await route.fulfill({ contentType: "text/x-component", body: `0:{"a":"$@1","f":"","i":false}\n1:${JSON.stringify(value)}\n` });
  });
  await page.goto(path);
  return { calls, feeds };
}

const keysOf = (calls: { name: string; args: unknown[] }[], name: string) =>
  calls.filter(call => call.name === name).map(call => name === "disasterV4Proposals" ? call.args[1] : call.args.at(-1));

// The longer languages missed the 80% the panel may shrink to on 360 x 740, so the whole tab scrolled 179 to 199 px.
for (const locale of ["en", "tl", "id", "vi"]) test(`the Vault tab with both news disasters is one screen on 360 x 740 (${locale})`, async ({ page, baseURL }) => {
  await page.setViewportSize({ width: 360, height: 740 });
  await page.context().addCookies([{ name: "salapi_locale", value: locale, url: baseURL! }]);
  const disasters = DISASTER_SHOWCASES.filter(item => item.routeId.startsWith("v4-")).map(item => ({ id: item.routeId.slice(3), title: item.chainTitle,
    summary: "Summary", story: "Story", location: "Cebu, PH", coverSrc: "/prototype-causes/campaign-bantayan.jpg",
    media: [{ url: "/prototype-causes/campaign-bantayan.jpg", cover: true }], goal: "100000000", raised: "25000000", createdAt: "1796066755",
    state: "Funding", fundingDeadline: "1797854400", organizer: null, donors: 1 }));
  await fixture(page, "/vault", { phase: "default", baseURL, balance: () => "9301100000",
    feed: { "cause-campaign-v4": { ok: true, featured: disasters[0], disasters } } });
  await expect(page.locator("#app-content article")).toHaveCount(2);
  const over = () => page.locator("#app-content").evaluate(main => main.scrollHeight - main.clientHeight);
  await expect.poll(over).toBeLessThanOrEqual(0);
  // Still so once every read and font is in.
  await page.waitForTimeout(500);
  expect(await over()).toBeLessThanOrEqual(0);
});

test("rollout off: /vault is CB76 in Testnet XLM exactly as before; every action names legacy-v4", async ({ page }) => {
  // Row H (12 Dec 2026): a bare /vault opens the Vault tab with the pool; the contributions are on Activity.
  const { calls, feeds } = await fixture(page, "/vault");
  const vault = page.getByRole("tabpanel", { name: "Vault", exact: true });
  const pool = vault.getByRole("region", { name: "Shared pool balance" });
  await expect(pool).toContainText("≈ 8.03 XLM");
  await expect(vault.getByRole("button", { name: "Contribute", exact: true })).toBeEnabled();
  await page.getByRole("tab", { name: "Activity", exact: true }).click();
  const panel = page.getByRole("tabpanel", { name: "Activity", exact: true });
  await expect(panel.getByText("Direct gifts and 1% Cause v2 fees", { exact: true })).toBeVisible();
  // #209 → PR-10: the cause fee row keeps "Cause v2 #N" while the rollout is off.
  const row = panel.getByRole("link", { name: /Cause v2 #42/ });
  await expect(row).toHaveAttribute("href", "/cause/v2-42");
  await expect(row).toContainText("+0.01 XLM");
  expect(new Set(keysOf(calls, "disasterV4State"))).toEqual(new Set(["legacy-v4"]));
  expect(new Set(keysOf(calls, "disasterV4Events"))).toEqual(new Set(["legacy-v4"]));
  expect(feeds.every(feed => feed === "cause-campaign-v2")).toBe(true);
  await page.getByText("On-chain records and technical documentation", { exact: true }).click();
  await expect(page.getByRole("link", { name: /Review the earlier vault/ })).toHaveCount(0);
});

test("rollout off: the archive route and the explicit USDC key leave a guest on CB76", async ({ page }) => {
  const legacy = await fixture(page, "/vault/legacy-v4?tab=activity");
  await expect(page).toHaveURL(/\/vault\?tab=activity$/);
  await expect(page.getByRole("heading", { name: "Disaster Vault", exact: true })).toBeVisible();
  await expect(page.getByTestId("vault-archive-note")).toHaveCount(0);
  await expect.poll(() => keysOf(legacy.calls, "disasterV4State").length).toBeGreaterThan(0);
  expect(new Set(keysOf(legacy.calls, "disasterV4State"))).toEqual(new Set(["legacy-v4"]));
  await page.unrouteAll({ behavior: "ignoreErrors" });
  // [C30] `?vault=usdc-v4` opens the USDC vault only to its guardians and its assigned partners (signed in); the CI
  // server has no sign-in, so a guest keeps CB76 (where sign-in exists a guest is sent to it first).
  const explicit = await fixture(page, "/vault?vault=usdc-v4&tab=vault");
  await expect(page.getByRole("tabpanel").getByRole("region", { name: "Shared pool balance" })).toContainText("≈ 8.03 XLM");
  expect(new Set(keysOf(explicit.calls, "disasterV4State"))).toEqual(new Set(["legacy-v4"]));
});

test("rollout off: a guest with `?vault=usdc-v4&partner=x` never sees the USDC vault; a tab switch keeps the key with its reference", async ({ page }) => {
  const { calls, feeds } = await fixture(page, "/vault?vault=usdc-v4&partner=x");
  // The partner reference's format alone opens nothing: CB76, in XLM, current (no "archived" panel), no partner panel.
  await expect(page.getByRole("heading", { name: "Disaster Vault", exact: true })).toBeVisible();
  // Row H: a partner link opens Progress, where the partner panel lives.
  await expect(page.getByRole("tab", { name: "Progress", exact: true })).toHaveAttribute("aria-selected", "true");
  await expect(page.getByRole("heading", { name: "Money sent", exact: true })).toBeVisible();
  await expect.poll(() => keysOf(calls, "disasterV4State").length).toBeGreaterThan(0);
  expect(new Set(keysOf(calls, "disasterV4State"))).toEqual(new Set(["legacy-v4"]));
  expect(calls.filter(call => call.args.includes("usdc-v4"))).toEqual([]);
  expect(feeds.every(feed => feed === "cause-campaign-v2")).toBe(true);
  await expect(page.getByTestId("vault-archive-note")).toHaveCount(0);
  await page.getByRole("tab", { name: "Activity", exact: true }).click();
  await expect(page).toHaveURL(/\/vault\?vault=usdc-v4&partner=x&tab=activity$/);
  const panel = page.getByRole("tabpanel", { name: "Activity", exact: true });
  await expect(panel.getByRole("link", { name: /Cause v2 #42/ })).toContainText("+0.01 XLM");
  await page.getByText("On-chain records and technical documentation", { exact: true }).click();
  await expect(page.getByRole("link", { name: /Review the earlier vault/ })).toHaveCount(0);
  expect(calls.filter(call => call.args.includes("usdc-v4"))).toEqual([]);
});

test("rollout off: contribute is the XLM amount step, unchanged (quote notice, signed in first)", async ({ page }) => {
  const { calls } = await fixture(page, "/vault/contribute");
  await expect(page.getByRole("heading", { name: "Contribute", exact: true })).toBeVisible();
  await expect(page.getByText("A current XLM/USD quote is unavailable. Try again shortly.", { exact: true })).toBeVisible();
  await expect(page.getByTestId("vault-usdc-fee-hint")).toHaveCount(0);
  await expect.poll(() => keysOf(calls, "disasterV4State").length).toBeGreaterThan(0);
  expect(new Set(keysOf(calls, "disasterV4State"))).toEqual(new Set(["legacy-v4"]));
});

test("phase `default` (harness cookie): /vault is the USDC vault in exact dollars, and CB76 is linked as the archive", async ({ page, baseURL }) => {
  const { calls, feeds } = await fixture(page, "/vault", { phase: "default", baseURL });
  const pool = page.getByRole("tabpanel", { name: "Vault", exact: true }).getByRole("region", { name: "Shared pool balance" });
  // The pool figure rolls (MoneyFlow): its shadow DOM holds 0-9 for each digit, so it is read whole by its name.
  await expect(pool.getByRole("img", { name: "$8.03", exact: true })).toBeVisible();
  // Row H: the USDC mark sits beside the figure.
  await expect(pool.locator('img[src="/home-money/usdc.svg"]')).toBeVisible();
  await expect(pool).toContainText("Testnet USDC");
  await expect(pool).not.toContainText("XLM");
  await page.getByRole("tab", { name: "Activity", exact: true }).click();
  const panel = page.getByRole("tabpanel", { name: "Activity", exact: true });
  await expect(panel.getByText("Direct gifts and 1% cause fees", { exact: true })).toBeVisible();
  const row = panel.getByRole("link", { name: /Cause #42/ });
  await expect(row).toHaveAttribute("href", "/cause/v3-42");
  await expect(row).toContainText("+$0.01");
  await expect(row).not.toContainText("≈");
  expect(new Set(keysOf(calls, "disasterV4State"))).toEqual(new Set(["usdc-v4"]));
  expect(new Set(keysOf(calls, "disasterV4Events"))).toEqual(new Set(["usdc-v4"]));
  // [C19] The USDC vault features only USDC disaster causes, from both cause contracts that pay it.
  await expect.poll(() => [...new Set(feeds)].sort()).toEqual(["cause-campaign-v3", "cause-campaign-v4"]);
  await page.getByText("On-chain records and technical documentation", { exact: true }).click();
  await expect(page.getByRole("link", { name: /Review the earlier vault, its proposals and guardian controls/ })).toHaveAttribute("href", "/vault/legacy-v4");
});

// Owner, 10 Dec 2026 ("only real changes"): the pool is drawn still, and rolls only when a re-read (the 30 s poll) moves
// it. Each figure's own shadow root holds its roll, so it is asked every frame.
test("phase `default`: the USDC pool is still on first paint and rolls when the 30 s re-read moves it", async ({ page, baseURL }) => {
  let balance = "80307692";
  await page.addInitScript(() => {
    const rolls: string[] = [];
    (window as unknown as { __rolls: string[] }).__rolls = rolls;
    const look = () => {
      for (const flow of document.querySelectorAll("number-flow-react"))
        if (flow.shadowRoot?.getAnimations().length) rolls.push(flow.getAttribute("aria-label") ?? "");
      requestAnimationFrame(look);
    };
    requestAnimationFrame(look);
  });
  const rolls = () => page.evaluate(() => [...new Set((window as unknown as { __rolls: string[] }).__rolls.splice(0))]);
  await page.clock.install();
  await fixture(page, "/vault?tab=vault", { phase: "default", baseURL, balance: () => balance });
  const pool = page.getByRole("tabpanel").getByRole("region", { name: "Shared pool balance" });
  await expect(pool.locator('number-flow-react[aria-label="$8.03"]')).toBeVisible();
  await page.waitForTimeout(800);
  expect(await rolls()).toEqual([]);

  balance = "92653370"; // + 1.2345678 USDC
  await page.clock.fastForward(30_000);
  await expect(pool.locator('number-flow-react[aria-label="$9.26"]')).toBeVisible();
  const seen = new Set<string>();
  await expect.poll(async () => { for (const roll of await rolls()) seen.add(roll); return [...seen]; }, { timeout: 3000 }).toEqual(["$9.26"]);
});

test("phase `default`: a guardian's control on /vault names usdc-v4", async ({ page, baseURL }) => {
  const { calls } = await fixture(page, "/vault?tab=progress", { phase: "default", viewer: signers[0], baseURL });
  await page.getByText("On-chain approvals and guardian controls", { exact: true }).click();
  const controls = page.getByRole("region", { name: "Disaster Vault controls" });
  await expect(controls.getByText("$8.0307692", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Propose unpause", exact: true }).click();
  await readyBar(page).getByRole("button", { name: "Confirm control", exact: true }).click();
  await expect(page.getByText("Transaction confirmed.", { exact: false })).toBeVisible();
  expect(calls.filter(call => call.name === "disasterV4Control").map(call => call.args)).toEqual([["Unpause", "usdc-v4"]]);
});

test("phase `default`: /vault/legacy-v4 is CB76's archive in dollars only, takes no contribution, and its guardians still act on it", async ({ page, baseURL }) => {
  const { calls, feeds } = await fixture(page, "/vault/legacy-v4", { phase: "default", viewer: signers[0], baseURL });
  await expect(page.getByRole("heading", { name: "Earlier Disaster Vault", exact: true })).toBeVisible();
  await expect(page.getByTestId("vault-archive-note")).toBeVisible();
  // Owner decision (7 Dec 2026): once USDC is the default no XLM amount shows here. With no quote the pool says so, and
  // a row with no price from its time reads "Value unavailable" (this server has no price history).
  const vault = page.getByRole("tabpanel", { name: "Vault", exact: true });
  const pool = vault.getByRole("region", { name: "Shared pool balance" });
  await expect(pool).toContainText("Market estimate unavailable");
  await expect(pool).not.toContainText("XLM");
  await expect(vault.getByRole("button", { name: "Contribute", exact: true })).toBeDisabled();
  // Tabs stay on the archive route.
  await page.getByRole("tab", { name: "Activity", exact: true }).click();
  await expect(page).toHaveURL(/\/vault\/legacy-v4\?tab=activity$/);
  const panel = page.getByRole("tabpanel", { name: "Activity", exact: true });
  // Under the rollout the archive's cause fee row reads "Cause #N" and still opens the Cause v2 (XLM) cause.
  const row = panel.getByRole("link", { name: /Cause #42/ });
  await expect(row).toHaveAttribute("href", "/cause/v2-42");
  await expect(row).toContainText("Value unavailable");
  await expect(panel).not.toContainText("XLM");
  expect(new Set(keysOf(calls, "disasterV4State"))).toEqual(new Set(["legacy-v4"]));
  expect(feeds.every(feed => feed === "cause-campaign-v2")).toBe(true);
  await page.getByRole("tab", { name: "Progress", exact: true }).click();
  await expect(page).toHaveURL(/\/vault\/legacy-v4\?tab=progress$/);
  await page.getByText("On-chain approvals and guardian controls", { exact: true }).click();
  await page.getByRole("button", { name: "Propose unpause", exact: true }).click();
  await readyBar(page).getByRole("button", { name: "Confirm control", exact: true }).click();
  await expect(page.getByText("Transaction confirmed.", { exact: false })).toBeVisible();
  expect(calls.filter(call => call.name === "disasterV4Control").map(call => call.args)).toEqual([["Unpause", "legacy-v4"]]);
});

test("phase `default`: a partner's link to CB76 keeps its reference when they switch tabs while the Vault is hidden", async ({ page, baseURL }) => {
  await fixture(page, "/vault/legacy-v4?partner=storm-2026", { phase: "default", baseURL });
  await expect(page.getByRole("tab", { name: "Progress", exact: true })).toHaveAttribute("aria-selected", "true");
  await page.getByRole("tab", { name: "Activity", exact: true }).click();
  // The reference is what opens this page for them, so a reload must still name it. With the Vault shown it is dropped, as before.
  await expect.poll(() => new URL(page.url()).search).toBe(VAULT_HIDDEN ? "?partner=storm-2026&tab=activity" : "?tab=activity");
  await page.reload();
  await expect(page.getByRole("heading", { name: "Earlier Disaster Vault", exact: true })).toBeVisible();
  await expect(page.getByRole("tab", { name: "Activity", exact: true })).toHaveAttribute("aria-selected", "true");
});

test("phase `default`: contribute is the USDC amount step: exact dollars, no quote notice, no XLM estimate, no XLM fee line", async ({ page, baseURL }) => {
  const { calls } = await fixture(page, "/vault/contribute", { phase: "default", baseURL });
  await expect(page.getByRole("heading", { name: "Contribute", exact: true })).toBeVisible();
  await page.getByLabel("Amount · USD").fill("5");
  // Owner decision (7 Dec 2026): a USDC contributor sees no XLM, so there is no network-fee hint.
  await expect(page.getByTestId("vault-usdc-fee-hint")).toHaveCount(0);
  await expect(page.getByRole("region", { name: "Contribution amount" })).not.toContainText("XLM");
  await expect(page.getByText("A current XLM/USD quote is unavailable. Try again shortly.", { exact: true })).toHaveCount(0);
  await expect(page.getByRole("region", { name: "Contribution amount" })).not.toContainText("≈");
  await expect.poll(() => keysOf(calls, "disasterV4State").length).toBeGreaterThan(0);
  expect(new Set(keysOf(calls, "disasterV4State"))).toEqual(new Set(["usdc-v4"]));
  expect(calls.filter(call => call.name === "disasterV4Contribute")).toHaveLength(0);
});
