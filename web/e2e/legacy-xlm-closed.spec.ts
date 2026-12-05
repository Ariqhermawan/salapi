import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { expect, test, type Page } from "@playwright/test";

// [C17] DESIGN.md PR-17b (owner Q10 "close"): once USDC is the default, the earlier Testnet XLM causes (D4, D5) take no
// new donation. The CI E2E server sets no rollout variable (`off`, Production's state today), so the harness-only
// `salapi_e2e_phase=default` cookie drives the flip [C21]. Server Actions are mocked; nothing is signed or sent.

test.beforeEach(({ baseURL }) => {
  test.skip(!["localhost", "127.0.0.1", "[::1]"].includes(new URL(baseURL!).hostname),
    "The rollout harness runs only on development and CI servers");
});

const wallets = [
  "GAKZLTZFGSSM372XUKW2ZIJ5GSHVVIW5BYZIKIXRW2BW4MM6TUI5536Y",
  "GAVWJIZ45MHV2KWBHNBBB7YHU5CPTIDD3YONC4ZNP7IGE6Z3C777OV4H",
  "GAXPCCZD3AKYIRCI5CCX2TRIMVGQ45XEUEZPF5RBUZHYFRRZGN64ZNO3",
];
const XLM_SAC = "CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC";
const d4 = { id: "1", title: "UI fixture cause", state: "Funding", total: "1000000001", escrow: "1000000001",
  config: { creator: wallets[0], beneficiary: wallets[1], token: XLM_SAC, creator_cut_bps: 500, funding_deadline: "1100",
    review_deadline: "1200", approvers: wallets },
  proofHash: null, proofUrl: "", approvals: [], contribution: { amount: "300000000", refunded: false } };
const d5 = { id: "1", title: "Relief by stages", state: "Funding", total: "5000000", escrow: "5000000", current_stage: 0,
  config: { creator: wallets[0], beneficiary: wallets[1], token: XLM_SAC, creator_cut_bps: 500, funding_deadline: "2000",
    review_deadline: "5000", approvers: wallets },
  proofHash: null, proofUrl: "", approvals: [],
  stages: [{ amount: "10000000", due_date: "2000", funded: "5000000", released: false }, { amount: "20000000", due_date: "3000", funded: "0", released: false }],
  contribution: { amount: "5000000", stages: ["5000000", "0"], refunded: false } };

function actionNames() {
  const path = process.env.E2E_SERVER_ACTION_MANIFEST
    ?? [".next/server/server-reference-manifest.json", ".next/dev/server/server-reference-manifest.json"].find(file => existsSync(file))!;
  const manifest = JSON.parse(readFileSync(path, "utf8"));
  return new Map(Object.entries(manifest.node as Record<string, { exportedName: string }>).map(([id, value]) => [id, value.exportedName]));
}

/** Answers the named Server Actions; any other action gets an error result, never a real write. */
async function mockActions(page: Page, answers: Record<string, unknown>) {
  const calls: string[] = [];
  await page.route("**/api/account/circles-identity", route => route.fulfill({ json: { status: "guest" } }));
  await page.route("**/*", async route => {
    const request = route.request();
    if (request.method() !== "POST" || !request.headers()["next-action"]) return route.continue();
    const name = actionNames().get(request.headers()["next-action"]) ?? "unknown";
    calls.push(name);
    const result = Object.hasOwn(answers, name) ? answers[name] : { ok: false, error: `Unexpected Server Action ${name}` };
    return route.fulfill({ contentType: "text/x-component", body: `0:{"a":"$@1","f":"","i":false}\n1:${JSON.stringify(result)}\n` });
  });
  return calls;
}

async function setPhase(page: Page, baseURL: string | undefined) {
  await page.context().addCookies([{ name: "salapi_e2e_phase", value: "default", url: baseURL! }]);
}

const d4Answers = (now: string) => ({
  campaignState: { ok: true, contractId: "CCN2O4Z6CSUVF74DWZBJJ526IMEXVRCYKY74PM5BDKA22WWTOW5WHZDY", viewer: wallets[2], now, campaigns: [d4] },
  campaignMedia: { ok: false, available: false, code: "not_configured", network: "testnet", contractId: null, campaignId: d4.id,
    creatorWallet: null, photos: [], updatedAt: null, ownerId: null, canManage: false, permissionCode: null },
});

test("rollout off: a D4 cause in funding still offers Donate, with no closed state", async ({ page }) => {
  await mockActions(page, d4Answers("1000"));
  await page.goto("/campaigns?id=1");
  await expect(page.getByTestId("campaign-lifecycle-status")).toContainText("Open for contributions");
  await expect(page.getByRole("button", { name: "Donate", exact: true })).toBeVisible();
  await expect(page.getByTestId("legacy-xlm-closed")).toHaveCount(0);
});

test("default: a D4 cause in funding shows the closed state instead of Donate", async ({ page, baseURL }, testInfo) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await setPhase(page, baseURL);
  const calls = await mockActions(page, d4Answers("1000"));
  await page.goto("/campaigns?id=1");
  const closed = page.getByTestId("legacy-xlm-closed");
  await expect(closed).toBeVisible();
  await expect(closed).toContainText("Legacy cause");
  await expect(closed).toContainText("This earlier cause ran on Testnet XLM and takes no new donations.");
  await expect(page.getByTestId("campaign-lifecycle-status")).toHaveText("Closed to new donations");
  // The Cause v1 legacy block: "Browse current Causes" is the primary button of the action bar, where Donate was.
  const actions = page.getByRole("group", { name: "Cause actions" });
  await expect(actions.getByRole("link", { name: "Browse current Causes" })).toHaveAttribute("href", "/causes");
  await expect(actions).not.toHaveAttribute("data-closed", "true");
  await expect(page.getByRole("button", { name: "Donate", exact: true })).toHaveCount(0);
  await expect(page.getByRole("link", { name: "Sign in to donate" })).toHaveCount(0);
  await page.screenshot({ path: testInfo.outputPath("d4-closed-390.png") });
  expect(calls).not.toContain("prepareCampaignConfirmation");
});

test("default: once review closes, the D4 donor's refund is still offered", async ({ page, baseURL }) => {
  await setPhase(page, baseURL);
  await mockActions(page, d4Answers("1300"));
  await page.goto("/campaigns?id=1");
  await expect(page.getByTestId("campaign-lifecycle-status")).toHaveText("Closed · refund available");
  await page.getByRole("tab", { name: "Proof", exact: true }).click();
  await expect(page.getByRole("button", { name: "Claim full refund", exact: true })).toBeVisible();
  await expect(page.getByTestId("legacy-xlm-closed")).toHaveCount(0);
});

test("default: a D5 cause in funding shows the closed state instead of the contribution form", async ({ page, baseURL }, testInfo) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await setPhase(page, baseURL);
  await mockActions(page, { recurringCampaignState: { ok: true, contractId: "CDI6V4XTDDDAVW5GLJE6JOZ4AZO3TWCUJ54ZWYOTQFUNX4HXIJVPKK24",
    viewer: wallets[2], now: "1000", campaigns: [d5] } });
  await page.goto("/campaigns?id=r1");
  const closed = page.getByTestId("legacy-xlm-closed");
  await expect(closed).toBeVisible();
  const browse = closed.getByRole("link", { name: "Browse current Causes" });
  await expect(browse).toHaveAttribute("href", "/causes");
  expect((await browse.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  await expect(page.getByLabel("Current stage status")).toHaveText("Closed to new donations");
  await expect(page.getByRole("button", { name: "Review contribution" })).toHaveCount(0);
  await expect(page.getByLabel("Contribution (Testnet XLM)")).toHaveCount(0);
  await page.screenshot({ path: testInfo.outputPath("d5-closed-390.png") });
});

test("default: /campaigns?create=1 offers the current Create flow instead of the earlier D4 form", async ({ page, baseURL }) => {
  await setPhase(page, baseURL);
  const calls = await mockActions(page, d4Answers("1000"));
  await page.goto("/campaigns?create=1");
  const closed = page.getByTestId("legacy-xlm-create-closed");
  await expect(closed).toBeVisible();
  await expect(closed).toContainText("Closed to new causes");
  await expect(closed).toContainText("New causes are created on Salapi Causes.");
  await expect(closed.getByRole("link", { name: "Create a cause" })).toHaveAttribute("href", "/create");
  await expect(page.locator("#campaign-create-step-title")).toHaveCount(0);
  await expect(page.getByText("These Testnet contract terms become fixed after creation.")).toHaveCount(0);
  expect(calls).not.toContain("prepareCampaignConfirmation");
});

async function quietReads(page: Page) {
  await page.route("**/api/market-prices", route => route.fulfill({ json: { status: "unavailable", source: "CoinGecko", reason: "provider-unavailable" } }));
  await page.route("https://salapi.invalid/**", route => route.fulfill({
    path: resolve("public/prototype-causes/cause-bohol-library.jpg"), contentType: "image/jpeg",
  }));
}

test("rollout off: the XLM Cause v2 page keeps Donate", async ({ page }) => {
  await quietReads(page);
  await page.goto("/cause/v2-90001");
  await expect(page.getByTestId("cause-v2-donate")).toHaveAttribute("href", "/donate/v2-90001");
  await expect(page.getByTestId("legacy-xlm-closed")).toHaveCount(0);
});

test("default: the XLM Cause v2 page shows the closed state instead of Donate; a v3 cause keeps Donate", async ({ page, baseURL }, testInfo) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await setPhase(page, baseURL);
  await quietReads(page);
  await page.goto("/cause/v2-90001");
  const closed = page.getByTestId("legacy-xlm-closed");
  await expect(closed).toBeVisible();
  await expect(closed).toContainText("Legacy cause");
  await expect(closed).toContainText("This earlier cause ran on Testnet XLM and takes no new donations.");
  await expect(page.getByTestId("legacy-xlm-browse")).toHaveAttribute("href", "/causes");
  await expect(page.getByTestId("legacy-xlm-browse")).toHaveText(/Browse current Causes/);
  await expect(page.getByTestId("cause-v2-donate")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Donate" })).toHaveCount(0);
  await closed.scrollIntoViewIfNeeded();
  await page.screenshot({ path: testInfo.outputPath("cause-v2-closed-390.png") });
  await page.goto("/cause/v3-90001");
  await expect(page.getByTestId("cause-v2-donate")).toHaveAttribute("href", "/donate/v3-90001");
  await expect(page.getByTestId("legacy-xlm-closed")).toHaveCount(0);
  await expect(page.getByTestId("legacy-xlm-browse")).toHaveCount(0);
});
