import { existsSync, readFileSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";

// Owner, 20 Dec 2026 ("kalau yg tampilan dekstop ya harus di adjust juga jangan seperti tampilan hp"): on a computer with
// the web version on, Notifications, Your causes and Saved causes draw their own web layout (title row, wide content)
// instead of the 480 px phone column; the phone screen stays mounted underneath, out of sight. A narrow window, and a
// computer without the web version, keep the phone screens.

test.use({ isMobile: false, hasTouch: false });

test.beforeEach(({ baseURL }) => {
  test.skip(!["localhost", "127.0.0.1", "[::1]"].includes(new URL(baseURL!).hostname), "The web version harness runs only on development and CI servers");
});

const webOn = (page: Page, baseURL: string) => page.context().addCookies([{ name: "salapi_view", value: "web", url: baseURL }]);

test("Notifications on a computer is the web layout, with the guest state in its main column", async ({ page, baseURL }) => {
  await webOn(page, baseURL!);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/notifications");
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
  await page.goto("/notifications");
  await expect(page.getByRole("heading", { name: "Sign in to see notifications" }).first()).toBeVisible({ timeout: 30_000 });
  await expect(page.locator("[data-web-notifications]")).toBeHidden();

  await page.context().clearCookies();
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/notifications");
  await expect(page.getByRole("heading", { name: "Sign in to see notifications" })).toBeVisible({ timeout: 30_000 });
  await expect(page.locator("[data-web-notifications]")).toHaveCount(0);
});

function actionNames() {
  const path = process.env.E2E_SERVER_ACTION_MANIFEST
    ?? [".next/server/server-reference-manifest.json", ".next/dev/server/server-reference-manifest.json"].find(file => existsSync(file))!;
  const manifest = JSON.parse(readFileSync(path, "utf8"));
  return new Map(Object.entries(manifest.node as Record<string, { exportedName: string }>).map(([id, value]) => [id, value.exportedName]));
}

const cause = (id: number, title: string, category: string, state: string, netTotal: string, goal: string, donorCount: number, extra = {}) => ({
  id: String(id), title, category, summary: "", metadataUri: "", metadataHash: "", photoCount: 3, createdAt: String(1_796_000_000 + id * 1000), state,
  total: netTotal, netTotal, donorCount, goal, escrow: "0", stages: [], currentStage: 0, fundingClosedAt: null, lastReleaseAt: null, reviewDeadline: "0",
  proofHash: null, proofUri: "", ratingsCount: 0, ratingsSum: 0, paused: false, unlisted: false, refundStarted: false,
  config: { creator: "G", beneficiary: "G", token: "C", organizerFeeBps: 0, fundingDeadline: "0", recurring: false }, ...extra,
});
// Cause v5 rows as lib/server/causeV5Lists.ts answers them: every cause at once, beside the pages of the earlier kinds.
const v5 = (id: number, title: string, state: string, donated: string, extra = {}) => ({ routeId: `v5-${id}`, title, photoUrl: null, state, organizerFeeBps: 300, category: "Education",
  createdAt: (1_796_100_000 + id * 1000) * 1000, donorCount: 4, unlisted: false, donatedUnits: donated, goalUnits: "5000000000", withdrawableUnits: "0", withdrawnUnits: "0", poolUnits: "0", ...extra });
const OWNED = {
  v1: { ok: true, ownerId: "11111111-1111-4111-8111-111111111111", walletAddress: "G", causes: [], nextBefore: null },
  v2: { ok: true, causes: [], nextBefore: null },
  v3: { ok: true, causes: [cause(7, "School shoes for 40 kids", "Education", "AwaitingProof", "3000000000", "3000000000", 31),
    cause(5, "Rice for flood families", "Disaster relief", "Funding", "0", "2000000000", 0, { paused: true })], nextBefore: "5" },
  v4: { ok: true, causes: [cause(30, "Clean water for San Roque", "Clean water", "Funding", "1234500000", "5000000000", 14)], nextBefore: null },
  v5: { ok: true, rows: [] },
};
const FIVE = { ...OWNED, v5: { ok: true, rows: [v5(5, "Reading lamps for Tarlac", "Open", "250000000"), v5(4, "Uniforms for forty kids", "Ended", "400000000"),
  v5(3, "Roof for the barangay school", "Refunding", "100000000", { poolUnits: "100000000" }), v5(2, "Chairs for the clinic", "Frozen", "100000000"), v5(1, "Books for San Roque", "Closed", "100000000")] } };
const GUEST = { v1: { ok: false, error: "Sign in to see your causes.", guest: true }, v2: { ok: false, error: "Sign in to see your causes.", guest: true },
  v3: { ok: false, error: "Sign in to see your causes.", guest: true }, v4: { ok: false, error: "Sign in to see your causes.", guest: true }, v5: { ok: false, code: "signed_out" } };

const NONE = { ok: true, causes: [], nextBefore: null }, NOTHING = { v1: NONE, v2: NONE, v3: NONE, v4: NONE };

/** Answers Your causes' one read (readOwnedCausePages) with `value`; the page has no session on these servers. */
async function answerOwnedCauses(page: Page, value: unknown | (() => unknown)) {
  const names = actionNames();
  await page.route("**/*", route => {
    const request = route.request();
    if (request.method() !== "POST" || names.get(request.headers()["next-action"] ?? "") !== "readOwnedCausePages") return route.fallback();
    return route.fulfill({ contentType: "text/x-component", body: `0:{"a":"$@1","f":"","i":false}\n1:${JSON.stringify(typeof value === "function" ? value() : value)}\n` });
  });
}

test("Your causes on a computer is a grid of cards, three a row, each opening its Manage page", async ({ page, baseURL }) => {
  await webOn(page, baseURL!);
  await answerOwnedCauses(page, OWNED);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/manage");
  const web = page.locator("[data-web-manage]");
  await expect(web).toBeVisible({ timeout: 30_000 });
  await expect(web.getByRole("heading", { level: 1, name: "Your causes" })).toBeVisible();
  await expect(web.getByRole("link", { name: "Create cause" })).toHaveAttribute("href", "/create");
  const cards = web.getByRole("region", { name: "Your causes" }).getByRole("link");
  await expect(cards).toHaveCount(3);
  // Newest first, as the phone list orders them, with the status the chain gives each.
  await expect(cards.nth(0)).toContainText("Clean water for San Roque");
  await expect(cards.nth(0)).toContainText("123.45 USDC");
  await expect(cards.nth(0)).toContainText("Live");
  await expect(cards.nth(0)).toHaveAttribute("href", "/manage/v4-30");
  await expect(cards.nth(1)).toContainText("Awaiting proof");
  await expect(cards.nth(2)).toContainText("Paused");
  const tops = await cards.evaluateAll(links => links.map(link => Math.round(link.getBoundingClientRect().top)));
  expect(new Set(tops).size, "three cards side by side").toBe(1);
  await expect(web.getByRole("button", { name: "Load older causes" })).toBeVisible();
  await expect(web.locator("~ *").first()).toBeHidden();

  // Two a row below 1280 px.
  await page.setViewportSize({ width: 1180, height: 800 });
  await expect.poll(() => cards.evaluateAll(links => new Set(links.map(link => Math.round(link.getBoundingClientRect().top))).size)).toBe(2);

  await cards.nth(0).click();
  await expect(page).toHaveURL(/\/manage\/v4-30$/);
});

test("Your causes lists every Cause v5 on a phone and a computer, and says so when they could not be read", async ({ page, baseURL }) => {
  let answer: unknown = FIVE;
  await answerOwnedCauses(page, () => answer);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/manage");
  const rows = page.getByRole("region", { name: "Your causes" }).getByRole("button");
  await expect(rows).toHaveCount(8, { timeout: 30_000 });
  for (const [index, words] of [["Reading lamps for Tarlac", "25.00 USDC raised", "Live"], ["Uniforms for forty kids", "Ended"], ["Roof for the barangay school", "Refunds open"],
    ["Chairs for the clinic", "Stopped"], ["Books for San Roque", "Closed"]].entries()) for (const word of words) await expect(rows.nth(index)).toContainText(word);
  await rows.nth(1).click();
  await expect(page).toHaveURL(/\/manage\/v5-4$/);

  await webOn(page, baseURL!);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/manage");
  const web = page.locator("[data-web-manage]"), cards = web.getByRole("region", { name: "Your causes" }).getByRole("link");
  await expect(cards).toHaveCount(8, { timeout: 30_000 });
  await expect(cards.nth(0)).toHaveAttribute("href", "/manage/v5-5");
  await expect(cards.nth(3)).toContainText("Stopped");

  // There may be money in what could not be read: never "No causes yet". Try again asks once more.
  answer = { ...NOTHING, v5: { ok: false, code: "unavailable" } };
  await page.goto("/manage");
  await expect(web.getByRole("heading", { name: "Couldn't load your causes" })).toBeVisible({ timeout: 30_000 });
  await expect(web.getByText("No causes yet")).toHaveCount(0);
  answer = { v1: null, v2: null, v3: null, v4: null, v5: FIVE.v5 };
  await web.getByRole("button", { name: "Try again" }).click();
  await expect(cards).toHaveCount(5);
});

test("Your causes signed out keeps the phone's sign-in state, in the web layout", async ({ page, baseURL }) => {
  await webOn(page, baseURL!);
  await answerOwnedCauses(page, GUEST);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/manage");
  const web = page.locator("[data-web-manage]");
  await expect(web.getByRole("heading", { name: "Sign in to see your causes" })).toBeVisible({ timeout: 30_000 });
  await expect(web.getByRole("link", { name: "Sign in" })).toHaveAttribute("href", "/signin?next=%2Fmanage");
  await expect(web.getByRole("link", { name: "Create cause" })).toHaveCount(0);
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
