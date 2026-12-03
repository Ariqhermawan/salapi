import { expect, test, type Page } from "@playwright/test";
import { basename, resolve } from "node:path";
import { readFileSync } from "node:fs";

const fixtureDir = resolve("e2e/fixtures/cause-v1-assets");
const fixtureAssets = new Set(["cover.jpg", "gallery-2.jpg", "gallery-3.jpg"]);

test.beforeEach(({ baseURL }) => {
  test.skip(!["localhost", "127.0.0.1", "[::1]"].includes(new URL(baseURL!).hostname),
    "The development-only Cause v1 visual harness never targets a live deployment");
});

async function openVisualHarness(page: Page) {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.route("**/cause-v1-qa-assets/*.jpg", async route => {
    const name = basename(new URL(route.request().url()).pathname);
    if (!fixtureAssets.has(name)) return route.fulfill({ status: 404 });
    return route.fulfill({ path: resolve(fixtureDir, name), contentType: "image/jpeg" });
  });
  await page.goto("/qa-cause-v1-detail");
  await expect(page.getByTestId("cause-v1-detail")).toBeVisible();
  await expect(page.getByRole("heading", { name: "Cause detail visual harness" })).toBeVisible();
}

test("Cause v1 source tabs and empty states fit a 390×844 viewport", async ({ page }, testInfo) => {
  await openVisualHarness(page);
  await page.screenshot({ path: testInfo.outputPath("cause-v1-story-390x844.png") });

  await page.getByRole("tab", { name: "Activity" }).click();
  await expect(page.getByText("No confirmed donations yet.")).toBeVisible();
  await page.getByRole("button", { name: "Organizer" }).click();
  await expect(page.getByText("Organizer updates aren’t published with this cause yet.")).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath("cause-v1-activity-390x844.png") });

  await page.getByRole("tab", { name: "Proof" }).click();
  await expect(page.getByText("No proof yet. The organizer sends it after the goal is reached or the deadline passes.")).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath("cause-v1-proof-390x844.png") });

  await page.getByRole("tab", { name: "Reviews" }).click();
  await expect(page.getByTestId("cause-v1-detail").getByRole("alert")).toContainText("Donor reviews are temporarily unavailable");
  await expect(page.getByText("0% of goal")).toHaveCount(0);
  await page.screenshot({ path: testInfo.outputPath("cause-v1-reviews-390x844.png") });
});

test("Cause v1 gallery, save, share and report auth unavailability preserve source interactions", async ({ page }) => {
  await openVisualHarness(page);
  // Bookmarks belong to the account (useSavedCauses); without an account service nothing is kept in the browser.
  await page.getByRole("button", { name: "Save this cause" }).click();
  await expect(page.getByRole("button", { name: "Save this cause" })).toHaveAttribute("aria-pressed", "false");

  await page.getByRole("button", { name: "Open photos, 3 in total" }).click();
  await expect(page.getByRole("dialog", { name: "Cause photos" })).toBeVisible();
  await expect(page.getByText("1 of 3")).toBeVisible();
  await page.getByRole("button", { name: "Next photo" }).click();
  await expect(page.getByText("2 of 3")).toBeVisible();
  await page.getByRole("button", { name: "Close photos" }).click();

  await page.getByRole("button", { name: "Share" }).first().click();
  await expect(page.getByRole("dialog", { name: "Share" })).toBeVisible();
  await page.getByRole("button", { name: "Close" }).last().click();

  await page.getByRole("button", { name: "Cause options" }).click();
  await page.getByRole("dialog", { name: "Cause options" }).getByRole("button", { name: "Report this cause" }).click();
  // The local server has no Supabase session configuration, so auth state is
  // unavailable. The screen must keep the private form closed and explain why.
  await expect(page.getByRole("dialog", { name: "Cause options" })).toBeVisible();
  await expect(page.getByText("Sign-in status could not be verified. Try again in a moment.")).toBeVisible();
});

test("Cause v1 rate deep link preserves its retry intent when auth cannot be checked", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/qa-cause-v1-detail?tab=proof&rate=1");
  // The detail screen canonicalizes the route but must retain the return intent
  // until the auth provider can distinguish a guest from an unavailable state.
  await expect(page).toHaveURL(/\/cause\/v1-90001\?tab=proof&rate=1$/);
  await expect(page.getByText("Rating confirmed on Stellar Testnet.")).toHaveCount(0);
});

test("Cause v1 organizer detail opens its owner controls", async ({ page }) => {
  const manifest = JSON.parse(readFileSync(process.env.E2E_SERVER_ACTION_MANIFEST ?? ".next/server/server-reference-manifest.json", "utf8"));
  const names = new Map(Object.entries(manifest.node as Record<string, { exportedName: string }>).map(([id, value]) => [id, value.exportedName]));
  await page.route("**/*", async route => {
    const request = route.request();
    if (request.method() !== "POST") return route.continue();
    const name = names.get(request.headers()["next-action"]);
    const value = name === "causeV1ViewerState"
      ? { ok: true, viewer: { address: "GACDLQK73IU467WJDG62L56OPU7G7MW5O6YFJDMKOX44GTSVEKI5BMCY", isOrganizer: true,
          grossDonatedStroops: "0", netDonatedStroops: "0", stageDonationsStroops: ["0"], refunded: false, currentStageRating: null, canRate: false } }
      : name === "causeV1SignedInState" ? { ok: true, signedIn: false, available: true } : null;
    if (value === null) return route.continue();
    return route.fulfill({ status: 200, contentType: "text/x-component", body: `0:{"a":"$@1","f":"","i":false}\n1:${JSON.stringify(value)}\n` });
  });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/qa-cause-v1-detail");
  const manage = page.getByRole("button", { name: /Manage cause/ }).first();
  await expect(manage).toBeEnabled();
  await manage.click();
  await expect(page).toHaveURL("/manage/v1-90001");
});
