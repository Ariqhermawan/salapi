import { devices, expect, test, type Page } from "@playwright/test";
import { localTarget } from "./helpers/google-own-domain";

// The Sprint 2 settlement page (mockup approved by Ariq, 26 Dec 2026): anyone reads a campaign, only the pilot's accounts
// act. The screen is the real one over sample campaigns (app/qa-settlement); who may act is the server's own rule and is
// tested in scripts/sprint2-settlement.test.mts.
const { userAgent, viewport, isMobile, hasTouch, deviceScaleFactor } = devices["iPhone 13"];
test.use({ ...devices["Desktop Chrome"], serviceWorkers: "block" });
test.beforeEach(({ baseURL }) => { test.skip(!localTarget(baseURL), "the sample campaigns are only on a local dev or CI server"); });

async function open(page: Page, baseURL: string, query: string, view = "web") {
  await page.context().addCookies([{ name: "salapi_view", value: view, url: baseURL }]);
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto(`/qa-settlement?${query}`);
  await expect(page.getByRole("heading", { level: 1, name: "USDC settlement" })).toBeVisible();
}
const calls = (page: Page) => page.evaluate(() => (window as unknown as { calls?: [string, unknown][] }).calls ?? []);
const wide = (page: Page) => page.evaluate(() => { const main = document.querySelector("#app-content") ?? document.documentElement; return main.scrollWidth - main.clientWidth; });

test("a guest reads a finished campaign on a computer: two columns, five steps, every link, nothing to press but Sign in", async ({ page, baseURL }) => {
  await open(page, baseURL!, "state=released");
  await expect(page.getByText("Released · 25 Dec 2026, 20:40 WIB")).toBeVisible();
  await expect(page.getByText("1.86 USDC")).toBeVisible();
  await expect(page.getByText("You are reading as a guest")).toBeVisible();
  await expect(page.getByRole("link", { name: "Sign in" })).toHaveCount(2);
  for (const link of await page.getByRole("link", { name: "Sign in" }).all()) await expect(link).toHaveAttribute("href", "/signin?next=%2Fsprint-2%2Fsettlement%3Fid%3D1");
  await expect(page.getByRole("link", { name: /: view on Stellar$/ })).toHaveCount(5);
  await expect(page.getByRole("button", { name: /Review|Approve|Release|Donate/ })).toHaveCount(0);
  await expect(page.getByText("Your receipts")).toHaveCount(0);
  const [hero, next] = await Promise.all([page.getByRole("region", { name: "School kits for one classroom" }).boundingBox(), page.getByText("You are reading as a guest").boundingBox()]);
  expect(next!.x).toBeGreaterThan(hero!.x + hero!.width);
  expect(await wide(page)).toBeLessThanOrEqual(0);
});

test("an approver reviews in a card, and closing it cancels the review before anything is signed", async ({ page, baseURL }) => {
  await open(page, baseURL!, "state=approve&viewer=approver");
  await expect(page.getByText("Your turn")).toBeVisible();
  await page.getByRole("button", { name: "Review approval" }).click();
  const sheet = page.getByRole("dialog", { name: "Review approval" });
  await expect(sheet.getByText("Paid by Salapi")).toBeVisible();
  await expect(sheet.getByText(/^Expires in 1:5\d$/)).toBeVisible();
  await sheet.getByRole("button", { name: "Cancel" }).last().click();
  await expect(sheet).toBeHidden();
  expect((await calls(page)).map(([name]) => name)).toEqual(["prepare", "cancel"]);
  expect((await calls(page))[0][1]).toEqual({ kind: "approve", campaignId: "1" });
});

test("Approve sends once, however often it is pressed, and says what came back", async ({ page, baseURL }) => {
  await open(page, baseURL!, "state=approve&viewer=approver");
  await page.getByRole("button", { name: "Review approval" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Approve" }).dblclick();
  await expect(page.getByRole("status").getByText("Confirmed")).toBeVisible();
  await expect(page.getByRole("status").filter({ hasText: "Confirmed" })).toBeFocused();
  expect((await calls(page)).map(([name]) => name)).toEqual(["prepare", "confirm"]);
});

test("without an answer nobody is told to send it again: the receipts keep it, with Check status", async ({ page, baseURL }) => {
  await open(page, baseURL!, "state=approve&viewer=approver&answer=lost");
  await page.getByRole("button", { name: "Review approval" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Approve" }).click();
  await expect(page.getByText(/No answer arrived\. Open Your receipts/)).toBeVisible();
  await page.getByText("Your receipts", { exact: true }).click();
  await expect(page.getByText("No result yet")).toBeVisible();
  await page.getByRole("button", { name: "Check status" }).click();
  await expect.poll(async () => (await calls(page)).map(([name]) => name)).toEqual(["prepare", "confirm", "list", "check", "list"]);
});

test("receipts that are already open read again after an attempt, so they never say it was not sent", async ({ page, baseURL }) => {
  await open(page, baseURL!, "state=approve&viewer=approver&answer=lost");
  await page.getByText("Your receipts", { exact: true }).click();
  await expect(page.getByText("No result yet")).toBeVisible();
  await page.getByRole("button", { name: "Review approval" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Approve" }).click();
  await expect.poll(async () => (await calls(page)).map(([name]) => name)).toEqual(["list", "prepare", "confirm", "list"]);
});

test("a pending action asks to be checked, not repeated", async ({ page, baseURL }) => {
  await open(page, baseURL!, "state=release&viewer=donor&answer=pending");
  await page.getByRole("button", { name: "Review release" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Release" }).click();
  await expect(page.getByText(/Do not send it again/)).toBeVisible();
  await page.getByRole("button", { name: "Check status" }).click();
  await expect(page.getByRole("status").getByText("Confirmed")).toBeVisible();
});

test("a review that ran out cannot be signed", async ({ page, baseURL }) => {
  await open(page, baseURL!, "state=approve&viewer=approver&answer=expired");
  await page.getByRole("button", { name: "Review approval" }).click();
  await expect(page.getByText(/This review expired/)).toBeVisible();
  await page.getByRole("dialog").getByRole("button", { name: "Approve" }).click({ force: true });
  expect((await calls(page)).map(([name]) => name)).toEqual(["prepare"]);
});

test("each wallet is offered only what it can do now", async ({ page, baseURL }) => {
  for (const [query, title, button] of [["state=funding&viewer=donor", "Donate to this campaign", "Review donation"], ["state=proof&viewer=organizer", "Add your proof", "Review proof"],
    ["state=proof&viewer=donor", "Waiting for the organizer", null], ["state=approve&viewer=organizer", "You approved this proof", null], ["state=approve&viewer=donor", "Waiting for the approvers", null],
    ["state=refund&viewer=donor", "Claim a refund", "Review refund"], ["state=released&viewer=donor", "This campaign is finished", null], ["state=approve&viewer=reader", "You can read everything here", null]] as const) {
    await open(page, baseURL!, query);
    await expect(page.getByRole("heading", { name: title }), query).toBeVisible();
    await expect(page.getByRole("button", { name: /^Review / }), query).toHaveCount(button ? 1 : 0);
    if (button) await expect(page.getByRole("button", { name: button }), query).toBeVisible();
  }
});

test("refunds, an ended campaign, the list and what cannot be read each say so", async ({ page, baseURL }) => {
  await open(page, baseURL!, "state=refund");
  await expect(page.getByText("Where the money goes back")).toBeVisible();
  await expect(page.getByText("93%")).toHaveCount(0);
  await open(page, baseURL!, "state=ended"); await expect(page.getByText("Nothing was donated", { exact: true })).toBeVisible();
  await open(page, baseURL!, "state=released&history=none"); await expect(page.getByText(/times and links could not be read/)).toBeVisible();
  await expect(page.getByRole("link", { name: /view on Stellar$/ })).toHaveCount(0);
  await open(page, baseURL!, "state=list"); await expect(page.getByRole("link", { name: /School kits/ })).toHaveCount(3);
  await expect(page.getByText("You are reading as a guest")).toBeVisible(); await expect(page.getByRole("link", { name: "Make a new campaign" })).toHaveCount(0);
  await open(page, baseURL!, "state=list&viewer=donor"); await expect(page.getByRole("link", { name: "Make a new campaign" })).toHaveAttribute("href", "/sprint-2/settlement?new=1");
  await open(page, baseURL!, "state=missing"); await expect(page.getByRole("link", { name: "See all campaigns" })).toHaveAttribute("href", "/sprint-2/settlement");
  await open(page, baseURL!, "state=unreadable"); await expect(page.getByRole("link", { name: "Try again" })).toBeVisible();
});

test.describe("on a phone", () => {
  test.use({ userAgent, viewport, isMobile, hasTouch, deviceScaleFactor });
  test("one column without the tab bar, what this wallet has to do right under the blue card, nothing wider than the screen", async ({ page, baseURL }) => {
    for (const query of ["state=approve&viewer=approver", "state=proof&viewer=organizer", "state=refund", "state=new&viewer=organizer", "state=list"]) {
      await open(page, baseURL!, query, "app");
      expect(await wide(page), query).toBeLessThanOrEqual(0);
    }
    await open(page, baseURL!, "state=approve&viewer=approver", "app");
    const top = async (name: string) => (await page.getByRole("heading", { name, exact: true }).boundingBox())!.y;
    expect(await top("Your approval is needed")).toBeGreaterThan(await top("School kits for one classroom"));
    expect(await top("Your approval is needed")).toBeLessThan(await top("Where the money will go"));
    // The page's own order, not only what the eye sees: a keyboard or a screen reader comes to the review before the steps.
    expect(await page.evaluate(() => { const at = (text: string) => [...document.querySelectorAll("h2")].findIndex(title => title.textContent === text); return [at("School kits for one classroom"), at("Your approval is needed"), at("Where the money will go"), at("Step by step"), at("Proof")]; })).toEqual([0, 1, 2, 3, 4]);
    await expect(page.getByRole("navigation")).toHaveCount(0);
    await page.getByRole("button", { name: "Review approval" }).tap();
    await expect(page.getByRole("dialog", { name: "Review approval" })).toBeVisible();
  });
});
