import { existsSync, readFileSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";

// Donor comments (owner, 17 Dec 2026): a donor writes on the gift's Done step (optional, for that very gift) or behind
// Add a comment on the cause page; nobody else sees a composer or a line about who can comment. The USDC harness cause
// (`/donate/v3-90001`, lib/server/e2eHarness.ts) with its Server Actions answered here: nothing is signed or stored.

const hash = "c".repeat(64);
const receipt = { campaignId: "90001", action: "donate", transactionHash: hash, amountUsd: "10.00", asset: "USDC", grossStroops: "100000000",
  vaultFeeStroops: "1000000", salapiFeeStroops: "1000000", organizerFeeStroops: "0", netStroops: "98000000" };
const comment = { id: "00000000-0000-4000-9000-000000000001", by: "@ana_reyes", photoUrl: null, text: "Proud to help the lane get its lamps.",
  createdAt: new Date(Date.now() - 3_600_000).toISOString() };
const unavailable = { ok: false, code: "unavailable", error: "Your comment could not be saved right now. Try again." };

test.beforeEach(async ({ page, baseURL }) => {
  test.skip(!["localhost", "127.0.0.1", "[::1]"].includes(new URL(baseURL!).hostname), "The donate harness runs only on development and CI servers");
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.route("**/api/market-prices", route => route.fulfill({ json: { status: "unavailable", source: "CoinGecko", reason: "provider-unavailable" } }));
});

/** Answers the named Server Actions and records each call. An answer may be a list (used in turn, its last repeating)
 *  or a function of the calls so far (a development server mounts each effect twice, so reads come in pairs). */
async function mockActions(page: Page, answers: Record<string, unknown>) {
  const calls: Array<{ name: string; args: unknown }> = [];
  await page.route("**/*", async route => {
    const request = route.request();
    if (request.method() !== "POST" || !request.headers()["next-action"]) return route.fallback();
    // Read per request: a development server adds each action to the manifest when its route first compiles.
    const manifest = process.env.E2E_SERVER_ACTION_MANIFEST
      ?? [".next/server/server-reference-manifest.json", ".next/dev/server/server-reference-manifest.json"].find(file => existsSync(file))!;
    const name = (JSON.parse(readFileSync(manifest, "utf8")).node as Record<string, { exportedName: string }>)[request.headers()["next-action"]]?.exportedName ?? "unknown";
    let args: unknown = null;
    try { args = JSON.parse(request.postData() ?? "null"); } catch { args = request.postData(); }
    calls.push({ name, args });
    const answer = answers[name];
    const result = typeof answer === "function" ? answer(calls) : Array.isArray(answer) ? answer.length > 1 ? answer.shift() : answer[0]
      : Object.hasOwn(answers, name) ? answer : { ok: false, error: `Unexpected Server Action ${name}` };
    return route.fulfill({ contentType: "text/x-component", body: `0:{"a":"$@1","f":"","i":false}\n1:${JSON.stringify(result)}\n` });
  });
  return calls;
}

const gift = {
  causeV1SignedInState: { ok: true, available: true, signedIn: true },
  causeV2ReadPendingOperation: { ok: true, pending: null },
  myHandle: "rina_p",
  causeV2CheckOperation: { ok: true, routeId: "v3-90001", hash, link: "", receipt },
};

test("Done: an optional comment on this gift; a failed save keeps the gift confirmed and is tried again there", async ({ page, baseURL }) => {
  await page.context().addCookies([{ name: "salapi_e2e_balance", value: "1000000000", url: baseURL! }, { name: "salapi_e2e_usdc", value: "500000000", url: baseURL! }]);
  const calls = await mockActions(page, { ...gift, causeDonorCommentState: { ok: true, status: "open", own: [] },
    causeDonorCommentSave: [unavailable, { ok: true, id: comment.id }] });
  await page.goto(`/donate/v3-90001/success?tx=${hash}`);
  await expect(page.getByRole("heading", { name: "Thank you, @rina_p" })).toBeVisible({ timeout: 30_000 });
  const input = page.getByTestId("cause-donor-comment-input");
  await expect(input).toHaveAttribute("placeholder", "Add a comment (optional)");
  expect(calls.find(call => call.name === "causeDonorCommentState")?.args).toEqual(["v3-90001", hash]);
  // Skippable: Done is there and enabled with nothing written.
  await expect(page.getByTestId("cause-v2-donation-done")).toBeEnabled();
  await expect(page.getByTestId("cause-donor-comment-post")).toBeDisabled();

  // A link is refused on Post with a plain reason, and nothing is sent.
  await input.fill("Thanks! See www.example.com");
  await page.getByTestId("cause-donor-comment-post").click();
  await expect(page.getByTestId("cause-donor-comment-form").getByRole("alert")).toHaveText("Comments can't include links.");
  expect(calls.filter(call => call.name === "causeDonorCommentSave")).toEqual([]);

  await input.fill("For the lamps, from Cebu.");
  await page.getByTestId("cause-donor-comment-post").click();
  await expect(page.getByTestId("cause-donor-comment-form").getByRole("alert")).toHaveText(unavailable.error);
  await expect(page.getByRole("heading", { name: "Thank you, @rina_p" })).toBeVisible();
  await expect(input).toHaveValue("For the lamps, from Cebu.");

  await page.getByTestId("cause-donor-comment-post").click();
  await expect(page.getByTestId("cause-donor-comment-posted")).toHaveText("Comment posted.");
  await expect(input).toHaveCount(0);
  const saves = calls.filter(call => call.name === "causeDonorCommentSave");
  expect(saves.map(call => call.args)).toEqual([["v3-90001", "For the lamps, from Cebu.", hash], ["v3-90001", "For the lamps, from Cebu.", hash]]);
  // Commenting never sends or prepares a donation.
  expect(calls.filter(call => /Prepare|Confirm|Donate/.test(call.name))).toEqual([]);
  await expect(page.getByRole("heading", { name: "Thank you, @rina_p" })).toBeVisible();
});

// A gift that already has a comment, or one under 1 USDC (Ariq, 17 Dec 2026: "Minimal 1 USDC"), shows no composer.
for (const status of ["used", "small"]) {
  test(`Done: no composer for a gift the server reads as ${status}`, async ({ page }) => {
    await mockActions(page, { ...gift, causeDonorCommentState: { ok: true, status, own: status === "used" ? [comment.id] : [] } });
    await page.goto(`/donate/v3-90001/success?tx=${hash}`);
    await expect(page.getByRole("heading", { name: "Thank you, @rina_p" })).toBeVisible({ timeout: 30_000 });
    await expect(page.getByTestId("cause-v2-donation-done")).toBeVisible();
    await expect(page.getByTestId("cause-donor-comment-form")).toHaveCount(0);
  });
}

test("cause page: a guest reads comments with no composer and no line about who can comment", async ({ page }) => {
  await mockActions(page, { causeDonorComments: { ok: true, comments: [comment], more: false }, causeDonorCommentState: { ok: true, status: "guest", own: [] } });
  await page.goto("/cause/v3-90001?tab=comments");
  const feed = page.locator(`[data-testid="cause-donor-comments"]:visible`);
  await expect(feed.getByTestId("cause-donor-comment")).toContainText(comment.text, { timeout: 30_000 });
  await expect(feed.getByTestId("cause-donor-comment-add")).toHaveCount(0);
  await expect(feed.getByTestId("cause-donor-comment-form")).toHaveCount(0);
  await expect(feed).not.toContainText("can comment");
});

test("cause page: a donor with a gift still uncommented opens the same composer from Add a comment", async ({ page }) => {
  const calls = await mockActions(page, { causeDonorComments: { ok: true, comments: [comment], more: false },
    causeDonorCommentState: (made: Array<{ name: string }>) => made.some(call => call.name === "causeDonorCommentSave")
      ? { ok: true, status: "used", own: [comment.id] } : { ok: true, status: "open", own: [] },
    causeDonorCommentSave: { ok: true, id: comment.id } });
  await page.goto("/cause/v3-90001?tab=comments");
  const feed = page.locator(`[data-testid="cause-donor-comments"]:visible`);
  await feed.getByTestId("cause-donor-comment-add").click({ timeout: 30_000 });
  const input = feed.getByTestId("cause-donor-comment-input");
  await expect(input).toBeFocused();
  await expect(input).toHaveAttribute("placeholder", "Write a comment");
  await input.fill("Kids can study after dark now.");
  await feed.getByTestId("cause-donor-comment-post").click();
  await expect(feed.getByTestId("cause-donor-comment-form")).toHaveCount(0);
  await expect(feed.getByTestId("cause-donor-comment-add")).toHaveCount(0);
  expect(calls.filter(call => call.name === "causeDonorCommentSave").map(call => call.args)).toEqual([["v3-90001", "Kids can study after dark now.", null]]);
});

// Done's doodle takes the room the comment leaves: drawn at three quarters of its 112 px or more, or not at all, never a
// sliver between the comment and the bar (Orchestrator's Production check, 17 Dec 2026, a computer's handset). Measured
// with a photo and a title as long as Production's, which the harness cause lacks.
async function doodleOnDone(page: Page) {
  await mockActions(page, { ...gift, causeDonorCommentState: { ok: true, status: "open", own: [] } });
  await page.goto(`/donate/v3-90001/success?tx=${hash}`);
  await expect(page.getByTestId("cause-donor-comment-input")).toBeVisible({ timeout: 30_000 });
  await page.locator("#app-content [data-bare]:visible").evaluate(photo => photo.removeAttribute("data-bare"));
  await page.getByText("to Harness cause for flow navigation").locator("visible=true")
    .evaluate(line => { line.textContent = "to Solar lamps for a dark village lane in Central Lombok"; });
  await page.evaluate(() => document.fonts.ready);
  const art = () => page.locator("#app-content [data-give]").evaluateAll(rooms => rooms.filter(room => (room as HTMLElement).offsetParent)
    .flatMap(room => [...room.querySelectorAll("img")].filter(img => getComputedStyle(img).display !== "none")
      .map(img => ({ shown: getComputedStyle(img).visibility !== "hidden", height: Math.round(img.getBoundingClientRect().height) }))));
  await expect.poll(art).toHaveLength(1);
  const [doodle] = await art();
  if (doodle.shown) expect(doodle.height, "a drawn doodle is at least 84 px tall").toBeGreaterThanOrEqual(84);
}

for (const size of [{ width: 390, height: 844 }, { width: 375, height: 667 }, { width: 360, height: 800 }, { width: 430, height: 932 }]) {
  test(`Done on a ${size.width}x${size.height} phone: the doodle is drawn large enough or left out`, async ({ page }) => {
    await page.setViewportSize(size);
    await doodleOnDone(page);
  });
}

test.describe("Done on a computer", () => {
  test.use({ isMobile: false, hasTouch: false, viewport: { width: 1280, height: 960 } });
  test("in the app's handset: the doodle is drawn large enough or left out", async ({ page }) => {
    await doodleOnDone(page);
  });
  test("in the web version: the doodle is drawn large enough or left out", async ({ page, baseURL }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.context().addCookies([{ name: "salapi_view", value: "web", url: baseURL! }]);
    await doodleOnDone(page);
  });
});
