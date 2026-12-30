import { existsSync, readFileSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";

// Donor comments (Ariq, 17 Dec 2026, option C): Add a comment opens a bottom sheet, on the gift's Done step (optional, for
// that very gift) or on the donor's own row in Donor activity, where every comment sits under its donation (no Comments
// tab); nobody else sees a composer or a line about who can comment. The USDC harness cause
// (`/donate/v3-90001`, lib/server/e2eHarness.ts) with its Server Actions answered here: nothing is signed or stored.

const hash = "c".repeat(64);
const receipt = { campaignId: "90001", action: "donate", transactionHash: hash, amountUsd: "10.00", asset: "USDC", grossStroops: "100000000",
  vaultFeeStroops: "1000000", salapiFeeStroops: "1000000", organizerFeeStroops: "0", netStroops: "98000000" };
const comment = { id: "00000000-0000-4000-9000-000000000001", by: "@ana_reyes", photoUrl: null, text: "Proud to help the lane get its lamps.",
  createdAt: new Date(Date.now() - 3_600_000).toISOString(), transactionHash: hash };
const anonymousComment = { id: "00000000-0000-4000-9000-000000000002", by: null, photoUrl: null, text: "Keep going, everyone.",
  createdAt: new Date(Date.now() - 7_200_000).toISOString(), transactionHash: "d".repeat(64) };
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

test("Done: Add a comment opens a sheet; a failed save keeps the gift confirmed and is tried again there", async ({ page, baseURL }) => {
  await page.context().addCookies([{ name: "salapi_e2e_balance", value: "1000000000", url: baseURL! }, { name: "salapi_e2e_usdc", value: "500000000", url: baseURL! }]);
  const calls = await mockActions(page, { ...gift, causeDonorCommentState: { ok: true, status: "open", own: [] },
    causeDonorCommentSave: [unavailable, { ok: true, id: comment.id }] });
  await page.goto(`/donate/v3-90001/success?tx=${hash}`);
  await expect(page.getByRole("heading", { name: "Thank you, @rina_p" })).toBeVisible({ timeout: 30_000 });
  expect(calls.find(call => call.name === "causeDonorCommentState")?.args).toEqual(["v3-90001", hash]);
  // Skippable: Done is there and enabled, and the sheet opens only from Add a comment.
  await expect(page.getByTestId("cause-v2-donation-done")).toBeEnabled();
  await expect(page.getByTestId("cause-donor-comment-input")).toHaveCount(0);
  await page.getByTestId("cause-donor-comment-add").locator("visible=true").click();
  const sheet = page.getByTestId("cause-donor-comment-form");
  const input = sheet.getByTestId("cause-donor-comment-input");
  await expect(input).toHaveAttribute("placeholder", "Say something to the organizer and donors");
  await expect(sheet.getByTestId("cause-donor-comment-post")).toBeDisabled();

  // A link is refused on Post with a plain reason, and nothing is sent.
  await input.fill("Thanks! See www.example.com");
  await sheet.getByTestId("cause-donor-comment-post").click();
  await expect(sheet.getByRole("alert")).toHaveText("Comments can't include links.");
  expect(calls.filter(call => call.name === "causeDonorCommentSave")).toEqual([]);

  await input.fill("For the lamps, from Cebu.");
  await expect(sheet.locator("number-flow-react")).toBeAttached();
  await expect(sheet).toContainText("/280");
  await sheet.getByTestId("cause-donor-comment-post").click();
  await expect(sheet.getByRole("alert")).toHaveText(unavailable.error);
  await expect(input).toHaveValue("For the lamps, from Cebu.");

  await sheet.getByTestId("cause-donor-comment-post").click();
  await expect(sheet).toHaveCount(0);
  await expect(page.getByRole("status").filter({ hasText: "Comment posted." }).first()).toBeAttached();
  await expect(page.getByTestId("cause-donor-comment-posted").locator("visible=true")).toContainText("For the lamps, from Cebu.");
  await expect(page.getByTestId("cause-donor-comment-add").locator("visible=true")).toHaveCount(0);
  const saves = calls.filter(call => call.name === "causeDonorCommentSave");
  expect(saves.map(call => call.args)).toEqual([["v3-90001", "For the lamps, from Cebu.", hash], ["v3-90001", "For the lamps, from Cebu.", hash]]);
  // Commenting never sends or prepares a donation.
  expect(calls.filter(call => /Prepare|Confirm|Donate/.test(call.name))).toEqual([]);
  await expect(page.getByRole("heading", { name: "Thank you, @rina_p" })).toBeVisible();
});

// A gift that already has a comment, or one under 1 USDC (Ariq, 17 Dec 2026: "Minimal 1 USDC"), offers no comment.
for (const status of ["used", "small"]) {
  test(`Done: no Add a comment for a gift the server reads as ${status}`, async ({ page }) => {
    await mockActions(page, { ...gift, causeDonorCommentState: { ok: true, status, own: status === "used" ? [comment.id] : [] } });
    await page.goto(`/donate/v3-90001/success?tx=${hash}`);
    await expect(page.getByRole("heading", { name: "Thank you, @rina_p" })).toBeVisible({ timeout: 30_000 });
    await expect(page.getByTestId("cause-v2-donation-done")).toBeVisible();
    await expect(page.getByTestId("cause-donor-comment-add")).toHaveCount(0);
    // A comment already written has its place say so; a gift too small for one keeps no place.
    await expect(page.getByTestId("cause-donor-comment-used")).toHaveCount(status === "used" ? 1 : 0);
  });
}

/** The harness cause's Activity with its fixture donations (hashes c…, d…, e…), its first row named, its second Anonymous. */
async function openActivity(page: Page) {
  await page.goto("/cause/v3-90001?tab=activity");
  const rows = page.locator(`[data-testid="cause-activity-donation"]:visible`);
  await expect(rows).toHaveCount(3, { timeout: 30_000 });
  return rows;
}

// Regression (option C): the Comments tab is gone, and each comment shows under its own donation, Anonymous ones included.
test("cause page: no Comments tab; a guest reads each comment under its donation, with no composer", async ({ page, baseURL }) => {
  await page.context().addCookies([{ name: "salapi_e2e_activity", value: "1", url: baseURL! }]);
  await mockActions(page, { causeDonorComments: { ok: true, comments: [comment, anonymousComment], more: false },
    causeDonorCommentState: { ok: true, status: "guest", own: [] } });
  const rows = await openActivity(page);
  await expect(page.getByRole("tab", { name: "Comments" })).toHaveCount(0);
  await expect(rows.nth(0).getByTestId("cause-donor-comment")).toHaveText(comment.text);
  await expect(rows.nth(1)).toContainText("Anonymous");
  await expect(rows.nth(1).getByTestId("cause-donor-comment")).toHaveText(anonymousComment.text);
  await expect(rows.nth(2).getByTestId("cause-donor-comment")).toHaveCount(0);
  await expect(page.getByTestId("cause-donor-comment-add")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Remove" })).toHaveCount(0);
  await expect(page.getByText(/can comment/)).toHaveCount(0);
});

// The comments card came in only after the reader's place was put back, so Back landed one card (439 px) too low.
test("cause page: Back lands where the reader left, with the comments card already in", async ({ page, baseURL }) => {
  await page.context().addCookies([{ name: "salapi_e2e_activity", value: "1", url: baseURL! }]);
  let hold = Promise.resolve();
  await mockActions(page, { causeDonorComments: { ok: true, comments: [comment, anonymousComment], more: false },
    causeDonorCommentState: { ok: true, status: "guest", own: [] } });
  await page.route("**/*", async route => { if (route.request().headers()["next-action"]) await hold; return route.fallback(); });
  await page.goto("/cause/v3-90001");
  const card = page.locator(`[data-testid="cause-donor-comments-preview"]:visible`);
  const row = page.locator(`[data-testid="cause-activity-donation"]:visible`).nth(1);
  await expect(card).toHaveCount(1, { timeout: 30_000 });
  await expect(row.getByTestId("cause-donor-comment")).toHaveText(anonymousComment.text);
  await row.evaluate(element => element.scrollIntoView({ block: "center", behavior: "instant" }));
  const top = async () => Math.round((await row.boundingBox())!.y);
  const left = await top();
  await page.evaluate(() => { const link = [...document.querySelectorAll<HTMLAnchorElement>('#app-content a[href^="/"]')].find(item => !item.href.includes("/cause/"))!; link.dataset.leave = ""; });
  const leave = page.locator("a[data-leave]");
  const href = await leave.getAttribute("href");
  await leave.dispatchEvent("click");
  await expect(page).toHaveURL(url => url.pathname + url.search === href);
  // The comments answer slowly this time: the page must not wait for them to put the reader back.
  let answer = () => {};
  hold = new Promise(resolve => { answer = resolve; });
  await page.goBack();
  await expect(row).toBeVisible();
  await expect.poll(top).toBe(left);
  await expect(card).toHaveCount(1);
  answer();
  await expect(row.getByTestId("cause-donor-comment")).toHaveText(anonymousComment.text);
  await page.waitForTimeout(600);
  expect(await top()).toBe(left);
});

// A link to a tab used to scroll once: the shared reset put the page back at the top, and the comments card pushed the
// tabs down when it came in. The tabs now stay in place until the reader scrolls.
test("cause page: a link to a tab stays at the tabs while the comments come in, and lets go once the reader scrolls", async ({ page, baseURL }) => {
  // The scroll area glides unless the reader asks for less motion: the link must land at once either way.
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.context().addCookies([{ name: "salapi_e2e_activity", value: "1", url: baseURL! }]);
  await mockActions(page, { causeDonorComments: { ok: true, comments: [comment, anonymousComment], more: false },
    causeDonorCommentState: { ok: true, status: "guest", own: [] } });
  await openActivity(page);
  await expect(page.locator(`[data-testid="cause-donor-comments-preview"]:visible`)).toHaveCount(1);
  const tabs = page.getByRole("tablist", { name: "Cause details" });
  const top = async () => Math.round((await tabs.boundingBox())!.y);
  await expect.poll(top).toBeLessThan(130);
  // Whatever still comes in above them (a photo, a late card) does not move them, also in Safari, which has no scroll
  // anchoring of its own.
  await page.getByTestId("cause-donor-comments-preview").evaluate(async card => {
    document.getElementById("app-content")!.style.overflowAnchor = "none";
    card.style.paddingBottom = "300px";
    for (let frame = 0; frame < 3; frame++) await new Promise(requestAnimationFrame);
  });
  expect(await top()).toBeLessThan(130);
  await page.mouse.move(195, 400);
  await page.mouse.wheel(0, -300);
  await expect.poll(top).toBeGreaterThan(300);
  // The reader's own place wins after a reload.
  await page.waitForTimeout(700);
  const place = await top();
  await page.reload();
  await expect.poll(top).toBeGreaterThan(place - 60);
});

// A notice such as "New photos of what … bought" opens the cause at Proof; the gift and its comment are made from there.
test("Thank you: View your comment leads to the donor's own words, also on a cause opened at its Proof tab", async ({ page, baseURL }) => {
  await page.context().addCookies([{ name: "salapi_e2e_balance", value: "1000000000", url: baseURL! }, { name: "salapi_e2e_usdc", value: "500000000", url: baseURL! },
    { name: "salapi_e2e_activity", value: "1", url: baseURL! }]);
  const words = "Kids can study after dark now.";
  await mockActions(page, { ...gift, causeDonorCommentState: { ok: true, status: "open", own: [] }, causeDonorCommentSave: { ok: true, id: comment.id },
    causeDonorComments: { ok: true, comments: [], more: false } });
  await page.goto("/cause/v3-90001?tab=proof");
  await expect(page.getByRole("tab", { name: "Proof" }).locator("visible=true")).toHaveAttribute("aria-selected", "true", { timeout: 30_000 });
  // The same page load all the way, as after a gift: only then does the cause know which gift was asked for.
  await page.evaluate(path => (window as unknown as { next: { router: { push(path: string): void } } }).next.router.push(path), `/donate/v3-90001/success?tx=${hash}`);
  await page.getByTestId("cause-donor-comment-add").locator("visible=true").click({ timeout: 30_000 });
  await page.getByTestId("cause-donor-comment-input").fill(words);
  await page.getByTestId("cause-donor-comment-post").click();
  // Twice, as an impatient thumb does: the words are listed once.
  await page.getByTestId("cause-donor-comment-view").evaluate((button: HTMLElement) => { button.click(); button.click(); });
  await expect(page).toHaveURL(/\/cause\/v3-90001/);
  await expect(page.getByRole("tab", { name: "Activity" }).locator("visible=true")).toHaveAttribute("aria-selected", "true");
});

test("cause page: a donor comments from Add a comment on their own uncommented row, and can remove their comment", async ({ page, baseURL }) => {
  await page.context().addCookies([{ name: "salapi_e2e_activity", value: "1", url: baseURL! }]);
  const posted = { ...comment, id: "00000000-0000-4000-9000-000000000003", by: "@rina_p", text: "Kids can study after dark now.", transactionHash: "e".repeat(64) };
  const saved = (made: Array<{ name: string }>) => made.some(call => call.name === "causeDonorCommentSave");
  const calls = await mockActions(page, {
    causeDonorComments: (made: Array<{ name: string }>) => ({ ok: true, comments: saved(made) ? [comment, posted] : [comment], more: false }),
    causeDonorCommentState: (made: Array<{ name: string }>) => saved(made) ? { ok: true, status: "used", own: [comment.id, posted.id], free: [] }
      : { ok: true, status: "open", own: [comment.id], free: ["e".repeat(64)] },
    causeDonorCommentSave: { ok: true, id: posted.id } });
  const rows = await openActivity(page);
  await expect(rows.nth(0).getByRole("button", { name: "Remove" })).toBeVisible();
  await expect(rows.nth(0).getByTestId("cause-donor-comment-add")).toHaveCount(0);
  await expect(rows.nth(1).getByTestId("cause-donor-comment-add")).toHaveCount(0);
  await rows.nth(2).getByTestId("cause-donor-comment-add").click();
  const sheet = page.getByTestId("cause-donor-comment-form");
  await expect(sheet).toContainText("@rina_p");
  await expect(sheet).toContainText("Public with your @username");
  await sheet.getByTestId("cause-donor-comment-input").fill(posted.text);
  await sheet.getByTestId("cause-donor-comment-post").click();
  await expect(sheet).toHaveCount(0);
  await expect(rows.nth(2).getByTestId("cause-donor-comment")).toContainText(posted.text);
  await expect(rows.nth(2).getByTestId("cause-donor-comment"), "the reading stays at the words just posted").toBeFocused();
  await expect(page.getByTestId("cause-donor-comment-add")).toHaveCount(0);
  expect(calls.filter(call => call.name === "causeDonorCommentSave").map(call => call.args)).toEqual([["v3-90001", posted.text, "e".repeat(64)]]);
  expect(calls.filter(call => /Prepare|Confirm|Donate/.test(call.name))).toEqual([]);
});

// Done's doodle takes the room the comment leaves: drawn at three quarters of its 112 px or more, or not at all, never a
// sliver between the comment and the bar (Orchestrator's Production check, 17 Dec 2026, a computer's handset). Measured
// with a photo and a title as long as Production's, which the harness cause lacks.
async function doodleOnDone(page: Page) {
  await mockActions(page, { ...gift, causeDonorCommentState: { ok: true, status: "open", own: [] } });
  await page.goto(`/donate/v3-90001/success?tx=${hash}`);
  await expect(page.getByTestId("cause-donor-comment-add").locator("visible=true")).toBeVisible({ timeout: 30_000 });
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

// Ariq, 17 Dec 2026 ("Ya, jadikan popup"): on the web version Add a comment opens a popup card under 600 px wide in the
// middle of the window (Esc, the backdrop and X close it, focus back on the button); a phone keeps the bottom sheet.
const commenter = { causeDonorComments: { ok: true, comments: [comment], more: false },
  causeDonorCommentState: { ok: true, status: "open", own: [], free: ["e".repeat(64)] } };

test("Add a comment on a phone stays a bottom sheet the width of the screen", async ({ page, baseURL }) => {
  await page.context().addCookies([{ name: "salapi_e2e_activity", value: "1", url: baseURL! }]);
  await mockActions(page, commenter);
  const rows = await openActivity(page);
  await rows.nth(2).getByTestId("cause-donor-comment-add").click();
  const box = await page.getByRole("dialog", { name: "Add a comment" }).boundingBox();
  expect(box!.width).toBeGreaterThanOrEqual(380);
  await expect(page.getByTestId("cause-donor-comment-input")).toBeFocused();
});

test.describe("Add a comment on a computer", () => {
  test.use({ isMobile: false, hasTouch: false, viewport: { width: 1707, height: 960 } });
  test("the web version opens a popup under 600 px that Esc, the backdrop and X close, focus back on the button", async ({ page, baseURL }) => {
    await page.setViewportSize({ width: 1707, height: 960 });
    await page.context().addCookies([{ name: "salapi_e2e_activity", value: "1", url: baseURL! }, { name: "salapi_view", value: "web", url: baseURL! }]);
    await mockActions(page, commenter);
    const rows = await openActivity(page);
    const add = rows.nth(2).getByTestId("cause-donor-comment-add");
    const dialog = page.getByRole("dialog", { name: "Add a comment" });
    for (const close of ["Escape", "backdrop", "X"]) {
      await add.click();
      await expect(page.getByTestId("cause-donor-comment-input")).toBeFocused();
      const box = (await dialog.boundingBox())!;
      expect(box.width, "a card, not a bar across the window").toBeLessThan(600);
      expect(Math.abs(box.x + box.width / 2 - 1707 / 2), "in the middle of the window").toBeLessThan(40);
      if (close === "Escape") await page.keyboard.press("Escape");
      else if (close === "backdrop") await page.mouse.click(40, 40);
      else await dialog.getByRole("button", { name: "Close" }).click();
      await expect(page.getByTestId("cause-donor-comment-form")).toHaveCount(0);
      await expect(add).toBeFocused();
    }
  });
});
