import { existsSync, readFileSync } from "node:fs";
import { test, expect, type Page } from "@playwright/test";
import { readyBar } from "./helpers";

const wallets = [
  "GAKZLTZFGSSM372XUKW2ZIJ5GSHVVIW5BYZIKIXRW2BW4MM6TUI5536Y",
  "GAVWJIZ45MHV2KWBHNBBB7YHU5CPTIDD3YONC4ZNP7IGE6Z3C777OV4H",
  "GAXPCCZD3AKYIRCI5CCX2TRIMVGQ45XEUEZPF5RBUZHYFRRZGN64ZNO3",
];
const campaign = { id: "1", title: "UI fixture cause", state: "Funding", total: "1000000001", escrow: "1000000001",
  config: { creator: wallets[0], beneficiary: wallets[1], token: "CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC",
    creator_cut_bps: 500, funding_deadline: "1100", review_deadline: "1200", approvers: wallets },
  proofHash: null as string | null, proofUrl: "", approvals: [] as string[], contribution: { amount: "300000000", refunded: false } };
const fixtureHash = "c".repeat(64);
const fixtureOwnerId = "00000000-0000-4000-8000-000000000001";
function actions() {
  const devManifest = ".next/dev/server/server-reference-manifest.json";
  const buildManifest = ".next/server/server-reference-manifest.json";
  // The E2E server is `next start` in CI. Prefer its manifest when a local
  // developer also has a stale `.next/dev` tree from the preview server.
  const manifest = existsSync(buildManifest) ? buildManifest : devManifest;
  const m = JSON.parse(readFileSync(manifest, "utf8"));
  return new Map(Object.entries(m.node as Record<string, { exportedName: string }>).map(([id, v]) => [id, v.exportedName]));
}
function xlm(stroops: string) {
  const amount = BigInt(stroops); const whole = amount / 10_000_000n;
  const fractional = (amount % 10_000_000n).toString().padStart(7, "0").replace(/0+$/, "");
  return fractional ? `${whole}.${fractional}` : String(whole);
}
async function fixture(page: Page, options: { viewer?: string; now?: string; unavailable?: boolean; campaign?: typeof campaign; donationHash?: string } = {},
  entry = "/campaigns?id=1") {
  const names = actions(); const writes: { name: string; args: unknown[] }[] = [];
  const preparations: unknown[] = [];
  await page.route("**/api/account/circles-identity", route => route.fulfill({ json: { status: "guest" } }));
  await page.route("**/api/public/campaign-donors?*", route => route.fulfill({ json: {
    ok: true, campaignId: (options.campaign ?? campaign).id, entries: [], nextCursor: null,
    anonymityNotice: "Wallet transactions are public on Stellar Testnet.",
  } }));
  await page.route("**/campaigns*", async route => {
    const name = names.get(route.request().headers()["next-action"]);
    if (!name || !(name.startsWith("campaign") || name === "prepareCampaignConfirmation" || name === "cancelCampaignConfirmation")) return route.continue();
    let value: unknown;
    if (name === "campaignState") value = options.unavailable ? { ok: false, error: "Configured contract does not match D4" }
      : { ok: true, contractId: "CCN2O4Z6CSUVF74DWZBJJ526IMEXVRCYKY74PM5BDKA22WWTOW5WHZDY", viewer: options.viewer ?? null,
        now: options.now ?? "1000", campaigns: [options.campaign ?? campaign] };
    else if (name === "campaignRatingState") value = {
      ok: true,
      campaign: { id: "1", title: "UI fixture cause", state: "Funding", proofAvailable: false },
      viewer: { signedIn: Boolean(options.viewer), hasDonated: Boolean(options.viewer), canRate: false, rating: null, comment: "" },
      ratings: [], totalRatings: 0, average: 0,
    };
    else if (name === "campaignMedia") value = { ok: false, available: false, code: "not_configured", network: "testnet",
      contractId: null, campaignId: (options.campaign ?? campaign).id, creatorWallet: null, photos: [], updatedAt: null,
      ownerId: null, canManage: false, permissionCode: null };
    else if (name === "prepareCampaignConfirmation") {
      const request = (JSON.parse(route.request().postData() ?? "[]") as unknown[])[0] as {
        kind?: string; campaignId?: string; amountStroops?: string; hash?: string; url?: string;
        input?: { title?: string; beneficiary?: string; creatorCut?: string; approvers?: string[]; fundingDeadline?: string; reviewDeadline?: string };
      };
      preparations.push(request);
      const action = ({ create: "campaign_create", donate: "campaign_donate", submit_proof: "campaign_submit_proof",
        approve: "campaign_approve", release: "campaign_release", refund: "campaign_refund", close_empty: "campaign_close_empty" } as Record<string, string>)[request?.kind ?? ""];
      const current = options.campaign ?? campaign;
      const summary = request?.kind === "create"
        ? `Create “${request.input?.title}” on Stellar Testnet. Beneficiary: ${request.input?.beneficiary}. Creator share: ${request.input?.creatorCut}%. Funding deadline: ${request.input?.fundingDeadline}; review deadline: ${request.input?.reviewDeadline}. Approvers: ${request.input?.approvers?.join(", ")}. These terms cannot be changed.`
        : request?.kind === "donate"
          ? `Donate ${xlm(request.amountStroops ?? "0")} Testnet XLM to “${current.title}”, cause #${request.campaignId}. Funds remain in escrow pending proof review.`
          : request?.kind === "refund"
            ? `Return your full donation of ${xlm(current.contribution.amount)} Testnet XLM from “${current.title}”, cause #${request.campaignId}, to your wallet.`
            : request?.kind === "submit_proof"
              ? `Submit proof ${request.hash} and ${request.url} for “${current.title}”, cause #${request.campaignId}. It cannot be replaced.`
              : `Review the exact ${request?.kind} action for “${current.title}”, cause #${request?.campaignId}.`;
      value = { ok: true, intentId: "11111111-1111-4111-8111-111111111111", action,
        summary,
        feeStroops: "100", expiresAt: "2099-01-01T00:00:00.000Z" };
    }
    else if (name === "cancelCampaignConfirmation") value = { ok: true };
    else if (name === "campaignDonorRecord") value = { ok: true, campaignId: "1", hash: fixtureHash, ownerId: fixtureOwnerId };
    else { writes.push({ name, args: JSON.parse(route.request().postData() ?? "[]") }); value = {
      ok: true, hash: name === "campaignDonate" ? options.donationHash ?? fixtureHash : fixtureHash,
      link: `https://stellar.expert/explorer/testnet/tx/${fixtureHash}`, value: "2",
    }; }
    await route.fulfill({ contentType: "text/x-component", body: `0:{"a":"$@1","f":"","i":false}\n1:${JSON.stringify(value)}\n` });
  });
  await page.goto(entry); return { writes, preparations };
}
async function openDonationAmount(page: Page, amount?: string) {
  await page.getByRole("button", { name: "Donate", exact: true }).click();
  const input = page.getByLabel("Amount · USD", { exact: true });
  await expect(input).toBeVisible();
  if (amount !== undefined) await input.fill(amount);
  return input;
}
async function continueDonationReview(page: Page) {
  await page.getByRole("button", { name: "Continue to review", exact: true }).click();
}
test.describe("D4 isolated local UI and HTTP authorization", () => {
  test.beforeEach(({ baseURL }) => test.skip(!["localhost", "127.0.0.1", "[::1]"].includes(new URL(baseURL!).hostname),
    "Fixture interception and local action IDs never target a live deployment"));

  test("legacy Testnet campaign filters remain available for existing escrow", async ({ page }) => {
    const names = actions();
    await page.route("**/campaigns*", async route => {
      if (names.get(route.request().headers()["next-action"]) !== "campaignState") return route.continue();
      const value = { ok: true, contractId: "D4 UI fixture", viewer: null, now: "1000", campaigns: [campaign] };
      await route.fulfill({ contentType: "text/x-component", body: `0:{"a":"$@1","f":"","i":false}\n1:${JSON.stringify(value)}\n` });
    });
    await page.goto("/campaigns?mode=testnet");
    const filters = page.getByRole("group", { name: "Cause filters", exact: true });
    await expect(filters.locator('button[aria-pressed]')).toHaveCount(10);
    await expect(filters.getByRole("button", { name: /^Status:/ })).toBeVisible();
    for (const label of ["Disaster relief", "Medical", "Education", "Community", "Family", "Creator support", "Care & meals", "Volunteer action", "Animal care"]) {
      await expect(filters.getByRole("button", { name: label, exact: true })).toBeVisible();
    }
    await filters.getByRole("button", { name: "Family", exact: true }).click();
    await expect(page).toHaveURL(/\/campaigns\?mode=testnet&c=family$/);
    await expect(page.getByRole("heading", { name: "No causes match", exact: true })).toBeVisible();
  });

  test("open campaign cards and details show the contribution deadline explicitly", async ({ page }) => {
    await fixture(page, { viewer: wallets[2], now: "1000" }, "/campaigns?mode=testnet");
    const cardStatus = page.getByTestId("campaign-lifecycle-status").first();
    await expect(cardStatus).toContainText("Open for contributions");
    await expect(cardStatus).toContainText("Funding closes");
    await expect(cardStatus).toContainText("UTC");
    await page.getByRole("link", { name: /UI fixture cause/ }).click();
    await expect(page).toHaveURL(/\/campaigns\?id=1$/);
    const detailStatus = page.getByTestId("campaign-lifecycle-status");
    await expect(detailStatus).toContainText("Open for contributions");
    await expect(detailStatus).toContainText("Funding closes");
    await expect(page.getByRole("button", { name: "Donate", exact: true })).toBeVisible();
  });

  test("released campaigns read closed with funds released and cannot accept donations", async ({ page }) => {
    const released = { ...campaign, state: "Released", escrow: "0", proofHash: "a".repeat(64), approvals: wallets.slice(0, 2) };
    await fixture(page, { viewer: wallets[2], now: "1300", campaign: released }, "/campaigns?id=1");
    await expect(page.getByTestId("campaign-lifecycle-status")).toHaveText("Closed · funds released");
    await expect(page.getByRole("button", { name: "Donate · Review amount", exact: true })).toHaveCount(0);
  });

  test("expired review shows refund availability and replaces the donation action", async ({ page }) => {
    await fixture(page, { viewer: wallets[2], now: "1200" }, "/campaigns?id=1");
    await expect(page.getByTestId("campaign-lifecycle-status")).toHaveText("Closed · refund available");
    await expect(page.getByRole("button", { name: "Donate · Review amount", exact: true })).toHaveCount(0);
    await page.getByRole("tab", { name: "Proof", exact: true }).click();
    await expect(page.getByRole("button", { name: "Claim full refund", exact: true })).toBeVisible();
  });

  test("public read-only view exposes terms but no write controls", async ({ page }) => {
    await fixture(page);
    await expect(page.getByRole("link", { name: "Sign in to donate", exact: true })).toHaveAttribute("href", "/signin?next=%2Fcampaigns%3Fid%3D1");
    await expect(page.getByRole("button", { name: /Donate|Approve proof|Release funds|Claim full refund/ })).toHaveCount(0);
    await page.getByRole("tab", { name: "Proof", exact: true }).click();
    await page.getByText("Locked terms and recipients", { exact: true }).click();
    await expect(page.getByText("Approver 1: Not approved")).toBeVisible();
    await expect(page.locator('a[href="/signin?next=%2Fcampaigns%3Fid%3D1"]')).toBeVisible();
  });
  test("unverified deployment fails closed", async ({ page }) => {
    await fixture(page, { unavailable: true });
    await expect(page.getByRole("alert").filter({ hasText: "does not match D4" })).toBeVisible();
    await expect(page.getByRole("button", { name: /Confirm|Review|Approve|Release|Claim/ })).toHaveCount(0);
  });
  test("D4 review and receipt show only a confirmed transaction and verified donor state", async ({ page }, testInfo) => {
    await page.setViewportSize({ width: 390, height: 844 });
    const { writes, preparations } = await fixture(page, { viewer: wallets[2] });
    await openDonationAmount(page, "6.50");
    await continueDonationReview(page);
    const review = page.getByTestId("d4-donation-review");
    await expect(review).toBeVisible();
    await expect(review.getByRole("heading", { name: "Review before sending" })).toBeFocused();
    await expect.poll(() => page.locator("#app-content").evaluate(element => element.scrollTop)).toBe(0);
    await expect(review).toContainText("UI fixture cause");
    await expect(review).toContainText("≈ $6.50");
    await expect(review).toContainText("58 Testnet XLM");
    await expect(review).toContainText("Beneficiary");
    await expect(review).toContainText("Creator");
    await expect(review).toContainText(/two of the three configured wallets/i);
    await expect(review).toContainText(/does not add to the shared disaster relief fund/i);
    await expect(review.getByTestId("available-wallet-balance")).toHaveCount(0);
    await expect(review.getByRole("checkbox", { name: /Show my available/ })).toBeDisabled();
    await expect(review.getByRole("button", { name: "Confirm Testnet donation", exact: true })).toBeEnabled();
    expect(writes).toHaveLength(0);
    await readyBar(page).getByRole("button", { name: "Change amount", exact: true }).click();
    await expect(page.getByLabel("Amount · USD", { exact: true })).toBeFocused();
    await expect(page.getByLabel("Amount · USD", { exact: true })).toHaveValue("6.50");
    expect(writes).toHaveLength(0);
    await continueDonationReview(page);
    await readyBar(page).getByRole("button", { name: "Confirm Testnet donation", exact: true }).click();
    const receipt = page.getByTestId("d4-donation-receipt");
    await expect(receipt).toBeVisible();
    await expect(receipt.getByRole("heading", { name: "Test a donation" })).toBeFocused();
    await expect.poll(() => page.locator("#app-content").evaluate(element => element.scrollTop)).toBe(0);
    await expect(receipt).toContainText("Testnet donation confirmed");
    await expect(receipt).toContainText("6.50");
    await expect(receipt).toContainText("Testnet XLM sent");
    await expect(receipt.getByRole("link", { name: "View verified Stellar receipt" })).toHaveAttribute("href", `https://stellar.expert/explorer/testnet/tx/${fixtureHash}`);
    await expect(receipt.getByText(fixtureHash, { exact: true })).toBeVisible();
    await page.screenshot({ path: testInfo.outputPath("d4-receipt-390.png") });
    await receipt.getByText("Cause details", { exact: true }).click();
    await expect(receipt.getByText(fixtureHash, { exact: true })).toBeVisible();
    await expect(receipt).toContainText("Donor activity");
    await expect(receipt.getByRole("link", { name: "Done", exact: true })).toHaveAttribute("href", "/campaigns?id=1");
    await expect(receipt.getByRole("button", { name: "Back to cause", exact: true })).toBeVisible();
    await expect(receipt).toContainText(/donor activity record is not saved/i);
    await expect(receipt).not.toContainText("Donor record saved");
    expect(preparations).toHaveLength(2);
    expect(preparations[0]).toMatchObject({ kind: "donate", campaignId: "1" });
    expect((preparations[0] as { amountStroops: string }).amountStroops).toMatch(/^[1-9]\d+$/);
    expect(writes).toEqual([{ name: "campaignDonate", args: ["11111111-1111-4111-8111-111111111111"] }]);
  });
  test("D4 donation never shows a confirmed receipt without a valid transaction hash", async ({ page }) => {
    await fixture(page, { viewer: wallets[2], donationHash: "local-fixture-without-a-stellar-hash" });
    await openDonationAmount(page, "5");
    await continueDonationReview(page);
    await readyBar(page).getByRole("button", { name: "Confirm Testnet donation", exact: true }).click();
    await expect(page.getByTestId("d4-donation-receipt")).toHaveCount(0);
    await expect(page.getByTestId("d4-donation-amount").getByRole("alert")
      .filter({ hasText: "did not include a verifiable Stellar Testnet transaction hash" })).toBeVisible();
    await expect(page.getByText("Testnet donation confirmed", { exact: true })).toHaveCount(0);
  });
  test("local Preview donation uses a local receipt ID and never claims an on-chain transfer", async ({ page }) => {
    test.skip(process.env.NEXT_PUBLIC_LOCAL_PREVIEW !== "1", "Run against a local-preview build only");
    const names = actions();
    const now = Math.floor(Date.now() / 1000);
    const previewCampaign = { ...campaign, id: "local-qa-donation", title: "Local preview donation fixture", total: "0", escrow: "0",
      config: { ...campaign.config, funding_deadline: String(now + 3600), review_deadline: String(now + 7200) },
      contribution: { amount: "0", refunded: false } };
    const actionWrites: string[] = [];
    await page.addInitScript(({ previewCampaign }) => {
      sessionStorage.setItem("salapi.preview.campaigns", JSON.stringify([previewCampaign]));
    }, { previewCampaign });
    page.on("request", request => {
      const name = names.get(request.headers()["next-action"] ?? "");
      if (name === "campaignDonate" || name === "campaignDonorRecord") actionWrites.push(name);
    });
    await page.goto("/campaigns?id=local-qa-donation");
    await expect(page.getByRole("heading", { name: "Local preview donation fixture" })).toBeVisible();
    await openDonationAmount(page, "5");
    await continueDonationReview(page);
    await readyBar(page).getByRole("button", { name: "Confirm local example", exact: true }).click();
    const receipt = page.getByTestId("d4-donation-receipt");
    await expect(receipt).toBeVisible();
    await expect(receipt).toContainText("Local simulation only. No wallet was called, no tokens moved, and no on-chain transaction exists.");
    await expect(receipt).toContainText("Local donation preview complete");
    await expect(receipt).toContainText("Local receipt ID");
    await expect(receipt.locator("code")).toContainText(/^local-d4-/);
    await expect(receipt.getByText("Transaction hash", { exact: true })).toHaveCount(0);
    await expect(receipt.getByRole("link", { name: /Stellar receipt/i })).toHaveCount(0);
    await expect(receipt).toContainText("No donor record was written");
    await expect(receipt).toContainText("did not create an on-chain transaction or public donor activity");
    expect(actionWrites).toEqual([]);
  });
  for (const [width, height] of [[320, 568], [390, 844], [511, 1000]] as const) {
    test(`D4 full-screen review fits the mobile frame at ${width}px`, async ({ page }, testInfo) => {
      await page.setViewportSize({ width, height });
      const { writes } = await fixture(page, { viewer: wallets[2] });
      await openDonationAmount(page, "20");
      await continueDonationReview(page);
      const stage = page.getByTestId("d4-donation-review");
      const main = page.locator("#app-content");
      const card = stage.getByTestId("d4-donation-review-card");
      const actions = stage.getByTestId("d4-donation-review-actions");
      const confirm = actions.getByRole("button", { name: "Confirm Testnet donation", exact: true });
      const change = readyBar(page).getByRole("button", { name: "Change amount", exact: true });
      await expect(card.getByRole("heading", { name: "Review before sending" })).toBeInViewport();
      await expect(card).toContainText("UI fixture cause");
      await expect(card).toContainText("178.4615385 Testnet XLM");
      await expect(card).toContainText("Beneficiary share");
      await expect(card).toContainText("Creator share");
      await expect(card).toContainText("169.5384616 XLM · 95%");
      await expect(card).toContainText("8.9230769 XLM · 5%");
      await expect(card).toContainText("Maximum network fee: 0.00001 Testnet XLM");
      await expect(card).toContainText("Public donor display");
      await expect(card).toContainText("Valueless Testnet XLM only");
      await expect.poll(() => main.evaluate(element => element.scrollTop)).toBe(0);
      const geometry = await stage.evaluate(element => ({ width: element.clientWidth, scrollWidth: element.scrollWidth }));
      expect(geometry.scrollWidth).toBeLessThanOrEqual(geometry.width + 1);
      await expect(confirm).toBeInViewport({ ratio: 1 });
      await expect(change).toBeInViewport({ ratio: 1 });
      const [barBox, confirmBox, changeBox] = await Promise.all([
        actions.boundingBox(), confirm.boundingBox(), change.boundingBox(),
      ]);
      expect(confirmBox!.x + confirmBox!.width).toBeLessThan(changeBox!.x);
      expect(Math.abs(confirmBox!.y + confirmBox!.height / 2 - changeBox!.y - changeBox!.height / 2)).toBeLessThan(2);
      expect(barBox!.y + barBox!.height).toBeCloseTo(height, 0);
      await page.screenshot({ path: testInfo.outputPath(`d4-review-top-${width}.png`) });

      await main.evaluate(element => element.scrollTo({ top: element.scrollHeight, behavior: "instant" }));
      if (width === 320) await expect.poll(() => main.evaluate(element => element.scrollTop)).toBeGreaterThan(0);
      const terms = card.getByText(/refund rules apply/);
      await expect(terms).toBeInViewport({ ratio: 1 });
      const termsBox = (await terms.boundingBox())!;
      expect(termsBox.y + termsBox.height).toBeLessThan(barBox!.y);
      expect((await actions.boundingBox())!.y).toBeCloseTo(barBox!.y, 0);
      await change.click();
      await expect(page.getByLabel("Amount · USD", { exact: true })).toHaveValue("20");
      expect(writes).toHaveLength(0);
    });
  }
  for (const variant of [
    { name: "desktop instant-open", viewport: { width: 1280, height: 720 }, reduced: false, create: true },
    { name: "short mobile long review", viewport: { width: 390, height: 480 }, reduced: false, create: true },
    { name: "desktop reduced motion", viewport: { width: 1280, height: 720 }, reduced: true, create: true },
  ]) {
    test(`confirmation stays inside the visible frame and blocks navigation: ${variant.name}`, async ({ page }) => {
      await page.setViewportSize(variant.viewport);
      await page.emulateMedia({ reducedMotion: variant.reduced ? "reduce" : "no-preference" });
      const { writes, preparations } = await fixture(page, { viewer: wallets[0] }, variant.create ? "/campaigns?create=1" : "/campaigns?id=1");
      if (variant.create) {
        await page.getByLabel("1. Name your cause", { exact: true }).fill("Long cause terms for a careful review. ".repeat(40));
        await page.getByRole("button", { name: "Continue", exact: true }).click();
        await page.getByLabel("Beneficiary public wallet", { exact: true }).fill(wallets[1]);
        await page.getByRole("button", { name: "Continue", exact: true }).click();
        await page.getByLabel("3. Funding closes", { exact: true }).fill("2030-01-01T12:00");
        await page.getByLabel("Review closes", { exact: true }).fill("2030-01-02T12:00");
        await page.getByRole("button", { name: "Continue", exact: true }).click();
        for (let i = 0; i < 3; i++) await page.getByLabel(`${i === 0 ? "4. " : ""}Approver ${i + 1} public wallet`, { exact: true }).fill(wallets[i]);
      } else {
        await openDonationAmount(page, "6.50");
      }
      const review = page.getByRole("button", { name: variant.create ? "Review cause terms" : "Continue to review", exact: true });
      await review.scrollIntoViewIfNeeded();
      // Re-enter and pause the wrapper fade so opening during motion is tested,
      // not only after its animation has completed.
      await page.locator("main > .sl-state-enter").evaluate(node => {
        (node as HTMLElement).style.animation = "none";
        void (node as HTMLElement).offsetHeight;
        (node as HTMLElement).style.animation = "";
        const animation = node.getAnimations()[0];
        if (animation) { animation.currentTime = 80; animation.pause(); }
      });
      await review.click();
      const dialog = page.getByRole("dialog", { name: "Confirm cause transaction", exact: true });
      await expect(dialog).toBeVisible();
      await expect(dialog).toBeFocused();
      const geometry = await dialog.evaluate(node => {
        const frame = document.querySelector(".sl-app-frame")!.getBoundingClientRect();
        const overlay = node.getBoundingClientRect();
        const card = node.querySelector<HTMLElement>(".sl-card")!;
        const box = card.getBoundingClientRect();
        const wrapper = node.closest(".sl-state-enter")!;
        return { frame: { x: frame.x, y: frame.y, width: frame.width, height: frame.height },
          overlay: { x: overlay.x, y: overlay.y, width: overlay.width, height: overlay.height },
          card: { top: box.top, bottom: box.bottom, width: box.width, height: box.height, clientHeight: card.clientHeight, scrollHeight: card.scrollHeight },
          wrapperTransform: getComputedStyle(wrapper).transform, wrapperAnimation: getComputedStyle(wrapper).animationName,
          navBlocked: !!document.elementFromPoint(frame.left + 45, frame.bottom - 25)?.closest('[role="dialog"]') };
      });
      expect(geometry.wrapperTransform).toBe("none");
      expect(geometry.wrapperAnimation).toBe("none");
      for (const dimension of ["x", "y", "width", "height"] as const) expect(Math.abs(geometry.overlay[dimension] - geometry.frame[dimension])).toBeLessThanOrEqual(2);
      expect(geometry.card.top).toBeGreaterThanOrEqual(geometry.overlay.y + 12);
      expect(geometry.card.bottom).toBeLessThanOrEqual(geometry.overlay.y + geometry.overlay.height - 12);
      expect(geometry.card.width).toBeLessThanOrEqual(420);
      expect(geometry.navBlocked).toBe(true);
      if (variant.create) expect(geometry.card.scrollHeight).toBeGreaterThan(geometry.card.clientHeight);
      // Existing focus trap must still reach the scroll-contained controls.
      await page.keyboard.press("Shift+Tab");
      await expect(dialog.getByRole("button", { name: "Cancel", exact: true })).toBeFocused();
      await page.keyboard.press("Tab");
      await expect(dialog.getByRole("button", { name: "Confirm transaction", exact: true })).toBeFocused();
      await page.keyboard.press("Escape");
      await expect(dialog).toHaveCount(0);
      await expect(review).toBeFocused();
      expect(writes).toHaveLength(0); expect(preparations).toHaveLength(1);
    });
  }
  test("creator config is confirmed once with three fixed approvers", async ({ page }) => {
    const { writes, preparations } = await fixture(page, { viewer: wallets[0] }, "/campaigns?create=1");
    await page.getByLabel("1. Name your cause", { exact: true }).fill("Test release");
    await page.getByRole("button", { name: "Continue", exact: true }).click();
    await page.getByLabel("Beneficiary public wallet", { exact: true }).fill(wallets[1]);
    await page.getByLabel("Creator share, 0 to 10%", { exact: true }).fill("5.25");
    await page.getByRole("button", { name: "Continue", exact: true }).click();
    await page.getByLabel("3. Funding closes", { exact: true }).fill("2030-01-01T12:00");
    await page.getByLabel("Review closes", { exact: true }).fill("2030-01-02T12:00");
    await page.getByRole("button", { name: "Continue", exact: true }).click();
    for (let i = 0; i < 3; i++) await page.getByLabel(`${i === 0 ? "4. " : ""}Approver ${i + 1} public wallet`, { exact: true }).fill(wallets[i]);
    await page.getByRole("button", { name: "Review cause terms", exact: true }).click();
    await expect(page.getByRole("dialog")).toContainText("cannot be changed"); expect(writes).toHaveLength(0);
    expect(preparations).toHaveLength(1);
    expect(preparations[0]).toMatchObject({ kind: "create", input: { title: "Test release", creatorCut: "5.25", beneficiary: wallets[1], approvers: wallets } });
    await readyBar(page).getByRole("button", { name: "Confirm transaction", exact: true }).click();
    await expect(page.getByRole("link", { name: "Open created cause #2" })).toBeVisible();
    expect(writes).toEqual([{ name: "campaignCreate", args: ["11111111-1111-4111-8111-111111111111"] }]);
  });
  test("campaign wizard validates each step and keeps terms when going back", async ({ page }) => {
    const { writes, preparations } = await fixture(page, { viewer: wallets[0] }, "/campaigns?create=1");
    await page.getByRole("button", { name: "Continue", exact: true }).click();
    await expect(page.getByText("Enter a cause name.", { exact: true })).toBeVisible();
    expect(writes).toHaveLength(0); expect(preparations).toHaveLength(0);

    await page.getByLabel("1. Name your cause", { exact: true }).fill("Wizard cause");
    await page.getByRole("button", { name: "Continue", exact: true }).click();
    await page.getByLabel("Beneficiary public wallet", { exact: true }).fill(wallets[1]);
    await page.getByLabel("Creator share, 0 to 10%", { exact: true }).fill("11");
    await page.getByRole("button", { name: "Continue", exact: true }).click();
    await expect(page.getByText("Creator share cannot exceed 10%", { exact: true })).toBeVisible();
    await page.getByLabel("Creator share, 0 to 10%", { exact: true }).fill("5.25");
    await page.getByRole("button", { name: "Continue", exact: true }).click();
    await page.getByRole("button", { name: "Continue", exact: true }).click();
    await expect(page.getByText(/Funding must end in the future/)).toBeVisible();
    await page.getByLabel("3. Funding closes", { exact: true }).fill("2030-01-01T12:00");
    await page.getByLabel("Review closes", { exact: true }).fill("2030-01-02T12:00");
    await page.getByRole("button", { name: "Continue", exact: true }).click();
    await page.getByRole("button", { name: "Back", exact: true }).last().click();
    await expect(page.getByLabel("3. Funding closes", { exact: true })).toHaveValue("2030-01-01T12:00");
    await expect(page.getByLabel("Review closes", { exact: true })).toHaveValue("2030-01-02T12:00");
    await page.getByRole("button", { name: "Continue", exact: true }).click();
    await expect(page.getByLabel("4. Approver 1 public wallet", { exact: true })).toBeVisible();
    await page.getByRole("button", { name: "Review cause terms", exact: true }).click();
    await expect(page.getByText(/Enter complete Stellar public wallet addresses/)).toBeVisible();
    expect(writes).toHaveLength(0); expect(preparations).toHaveLength(0);
  });
  test("campaign navigation clears drafts and prior page state", async ({ page }) => {
    await fixture(page, { viewer: wallets[0] });
    await openDonationAmount(page, "6.50");
    await page.getByRole("button", { name: "Back", exact: true }).click();
    await page.getByRole("button", { name: "Back", exact: true }).click();
    await expect(page).toHaveURL(/\/campaigns\?mode=testnet$/);
    await page.getByRole("link", { name: /UI fixture cause/ }).click();
    await expect(page).toHaveURL(/\/campaigns\?id=1$/);
    const input = await openDonationAmount(page);
    await expect(input).toHaveValue("");
  });
  test("only configured reviewer sees proof approval and duplicate is disabled", async ({ page }) => {
    await fixture(page, { viewer: wallets[0], now: "1150", campaign: { ...campaign, state: "PendingProof", proofHash: "a".repeat(64), approvals: [wallets[0]] } });
    await page.getByRole("tab", { name: "Proof", exact: true }).click();
    await expect(page.getByRole("button", { name: "Approve proof" })).toBeDisabled();
    await expect(page.getByRole("button", { name: "Release funds" })).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Donate · Review amount", exact: true })).toHaveCount(0);
  });
  test("timely quorum stays releasable after deadline, without refund", async ({ page }) => {
    await fixture(page, { viewer: wallets[0], now: "1200", campaign: { ...campaign, state: "PendingProof", proofHash: "a".repeat(64), approvals: wallets.slice(0, 2) } });
    await page.getByRole("tab", { name: "Proof", exact: true }).click();
    await expect(page.getByRole("button", { name: "Release funds" })).toBeEnabled();
    await expect(page.getByRole("button", { name: "Claim full refund" })).toHaveCount(0);
  });
  test("expired incomplete review allows only the original donor refund", async ({ page }) => {
    const { writes, preparations } = await fixture(page, { viewer: wallets[0], now: "1200" });
    await page.getByRole("tab", { name: "Proof", exact: true }).click();
    await page.getByRole("button", { name: "Claim full refund" }).click();
    await expect(page.getByRole("dialog")).toContainText("30 Testnet XLM");
    await readyBar(page).getByRole("button", { name: "Confirm transaction", exact: true }).click();
    await expect(page.getByRole("status").filter({ hasText: "Testnet transaction confirmed" })).toBeVisible();
    expect(preparations).toMatchObject([{ kind: "refund", campaignId: "1" }]);
    expect(writes).toEqual([{ name: "campaignRefund", args: ["11111111-1111-4111-8111-111111111111"] }]);
  });
  for (const name of ["campaignCreate", "campaignDonate", "campaignSubmitProof", "campaignApprove", "campaignRelease", "campaignRefund", "campaignCloseEmpty"]) {
    test(`${name} rejects unauthenticated direct HTTP requests (no mocks)`, async ({ request, baseURL }) => {
      const id = [...actions()].find(([, n]) => n === name)?.[0]; expect(id).toBeTruthy();
      const response = await request.post("/campaigns", { headers: { "Next-Action": id!, "Content-Type": "text/plain;charset=UTF-8", Origin: baseURL! }, data: '["11111111-1111-4111-8111-111111111111"]' });
      expect(response.ok()).toBeTruthy(); const body = await response.text();
      expect(body).toContain('"ok":false'); expect(body).toMatch(/Sign in with your Salapi account|wallet could not be verified|unavailable|Local preview/i);
    });
  }
});
test("D4 is reachable from Circles without using preview cause data", async ({ page }) => {
  test.skip(process.env.NEXT_PUBLIC_LOCAL_PREVIEW !== "1", "The Circles examples render only in local preview");
  await page.goto("/circles");
  await expect(page.getByRole("link", { name: /^Open donation causes/ })).toHaveAttribute("href", "/campaigns?mode=testnet");
});
test("D4 stays reachable from the live catalog after the Circles examples closed", async ({ page, baseURL }) => {
  test.skip(process.env.NEXT_PUBLIC_LOCAL_PREVIEW === "1", "Local preview keeps the Circles examples");
  const contractId = "CBXKHSDDOZPMPXSKVQ6IYWGZFJK44PGOY6MEGAL7Y7NQTZHSMC7CC2WD";
  const wallet = "GAKZLTZFGSSM372XUKW2ZIJ5GSHVVIW5BYZIKIXRW2BW4MM6TUI5536Y";
  // A live, non-empty Cause v2 catalog: the archive link must not depend on the catalog being empty.
  const cause = { id: "12", title: "Community meals in Jakarta", category: "Care & meals", summary: "Meals.", creatorWallet: wallet,
    creatorUsername: "readers_club", location: "Jakarta, ID", coverSrc: "https://media.example/cause.jpg",
    media: [{ url: "https://media.example/cause.jpg", type: "image", sha256: "a".repeat(64), cover: true }],
    createdAt: "1799990000", fundingDeadline: "1800086400", goal: "100000000", goalUsdCents: 20_000, total: "25000000",
    netTotal: "25000000", donorCount: 3, recentDonorCount: 1, state: "Funding", paused: false, recurring: false };
  await page.route("**/api/public/cause-campaign-v1/catalog*", route => route.fulfill({ json: { ok: true, page: {
    contractId, now: "1800000000", nextBefore: null, trendingAsOf: null, causes: [] } } }));
  await page.route("**/api/public/cause-campaign-v2/catalog*", route => route.fulfill({ json: { ok: true, page: {
    contractId, now: "1800000000", nextOffset: null, causes: [cause] } } }));
  await page.route("**/api/market-prices", route => route.fulfill({ json: { status: "unavailable", source: "CoinGecko", reason: "provider-unavailable" } }));
  await page.route("https://media.example/**", route => route.fulfill({ status: 404, body: "" }));
  await page.goto("/circles");
  await expect(page).toHaveURL(/\/causes$/);
  await expect(page.getByRole("tabpanel").getByRole("link", { name: /Community meals in Jakarta/ })).toBeVisible();
  await expect(page.getByRole("link", { name: "View earlier Testnet campaigns", exact: true })).toHaveAttribute("href", "/campaigns?mode=testnet");
  // Translated, and still there in another language.
  await page.context().addCookies([{ name: "salapi_locale", value: "id", url: new URL(baseURL!).origin }]);
  await page.addInitScript(() => localStorage.setItem("salapi_locale", "id"));
  await page.goto("/causes");
  await expect(page.getByRole("tabpanel").getByRole("link", { name: /Community meals in Jakarta/ })).toBeVisible();
  await expect(page.getByRole("link", { name: "Lihat galang dana Testnet sebelumnya", exact: true })).toHaveAttribute("href", "/campaigns?mode=testnet");
  // A catalog that fails to load still offers the archive.
  await page.unroute("**/api/public/cause-campaign-v2/catalog*");
  await page.route("**/api/public/cause-campaign-v2/catalog*", route => route.fulfill({ status: 503, json: { ok: false, error: "The Causes catalog is unavailable. Refresh and try again." } }));
  await page.goto("/causes");
  await expect(page.locator("#app-content").getByRole("alert")).toContainText("Galang dana tidak dapat dimuat");
  await expect(page.getByRole("link", { name: "Lihat galang dana Testnet sebelumnya", exact: true })).toHaveAttribute("href", "/campaigns?mode=testnet");
});
test("D4 live deployment identity and real on-chain reads (opt-in, no mocks)", async ({ page }) => {
  const expected = process.env.D4_E2E_CONTRACT;
  test.skip(!expected, "Set D4_E2E_CONTRACT to verify real Testnet reads");
  await page.goto("/campaigns?mode=testnet");
  await page.getByText("View the D4 Testnet contract", { exact: true }).click({ timeout: 30000 });
  await expect(page.getByRole("link", { name: expected!, exact: true })).toBeVisible();
  // Next's route announcer is an empty accessibility alert outside the app.
  // Keep rejecting all campaign error alerts without treating it as an error.
  await expect(page.locator("#app-content").getByRole("alert")).toHaveCount(0);
});
