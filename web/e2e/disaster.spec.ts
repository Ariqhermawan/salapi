import { existsSync, readFileSync } from "node:fs";
import { test, expect, type Page } from "@playwright/test";
import { readyBar } from "./helpers";
import { DISASTER_V4_TESTNET_CONTRACT } from "../lib/disaster-v4-contract";

// UI fixtures mock only HTTP responses in isolated test browsers. They do not
// bypass production authentication and are NOT on-chain acceptance evidence.
type ActionInfo = { exportedName: string };
function actionNames() {
  const paths = [".next/server/server-reference-manifest.json", ".next/dev/server/server-reference-manifest.json"]
    .filter(existsSync);
  const names = new Map<string, string>();
  for (const path of paths) {
    const manifest = JSON.parse(readFileSync(path, "utf8"));
    for (const [id, info] of Object.entries(manifest.node as Record<string, ActionInfo>)) {
      const prior = names.get(id);
      if (prior && prior !== info.exportedName) throw new Error(`Conflicting Server Action manifest entry for ${id}`);
      names.set(id, info.exportedName);
    }
  }
  if (!names.size) throw new Error("No Next.js Server Action manifest is available");
  return names;
}
const signers = [
  "GBYKBA4V3TN3L6LOAM5KWXHAWUGZD6C2NVOJC7NKGSZDOGJT46FUMOTT",
  "GAQFNAT4GDSYMSO56C45QPHUTB6SSLIA7YZVI2ARKBKGOJM5BI4F7FR3",
  "GCI3WTODXAKGEQV56IO4VBPWHCFWSSDTAM6QKLJYJ7LN36ZRLNY73TDK",
];
const contractId = DISASTER_V4_TESTNET_CONTRACT;
const recipient = "GA2WEDD3KE6MNXNMP4EZFUDFX727WPH57OSO4YX6LYVEKKS4VLKZXIBQ";
const secondRecipient = "GCI3WTODXAKGEQV56IO4VBPWHCFWSSDTAM6QKLJYJ7LN36ZRLNY73TDK";
const state = {
  ok: true, contractId, active: true, pesos: 0, pesoLabel: "₱0",
  config: { signers, cap_bps: 2000, timelock_ledgers: 20 },
  status: { balance: "0", cap: "0", allowance: "0", spent_24h: "0",
    paused: true, epoch: "0", ledger: 100, next_id: "1" },
};
type Proposal = { id: string; kind: string; amount: string | null; recipient: string | null;
  releaseId?: string | null; first?: string | null; second?: string | null; firstAmount?: string | null; secondAmount?: string | null;
  approvals: string[]; readyLedger: number | null; epoch: string; executed: boolean };
type EventFixture = { id: string; ledger: number; hash: string; link: string; action: string;
  kind: "contribution" | "payout" | "other"; counterparty: string | null; amount: string | null; time: string;
  causeId?: string; stageIndex?: number;
  recipients?: { wallet: string; amount: string }[] };
type DisasterFixture = { id: string; title: string; summary: string; story: string; location: string;
  coverSrc: string; media: Array<{ url: string; cover: boolean }>; goal: string; raised: string; createdAt: string; state: string;
  fundingDeadline?: string; organizer?: string | null; donors?: number | null };
type FeaturedFixture = { ok: true; featured: DisasterFixture | null; disasters?: DisasterFixture[] } | { ok: false; error: string };

async function fixture(page: Page, options: { viewer?: string; unavailable?: boolean; proposals?: Proposal[];
  funded?: boolean; allowance?: string; events?: EventFixture[]; featured?: FeaturedFixture;
  assignment?: { first: string; second: string; first_accepted: boolean; second_accepted: boolean } | null } = {}, path = "/vault?tab=vault") {
  const names = actionNames();
  const writes: { name: string; args: unknown[] }[] = [];
  await page.addInitScript(() => localStorage.setItem("salapi_currency", "tl"));
  await page.route("**/*", async route => {
    const request = route.request();
    // The running disaster is a public GET (beside the pool's Server Action), not an action.
    if (new URL(request.url()).pathname === "/api/public/cause-campaign-v2/featured-disaster")
      return route.fulfill({ json: options.featured ?? { ok: true, featured: null } });
    // The running response's partners are a GET too, read beside the pool (DisasterPartnersV4 keeps the Server Action).
    if (new URL(request.url()).pathname === "/api/vault/partner-assignment")
      return route.fulfill({ json: { ok: true, assignment: options.assignment ?? null, viewer: options.viewer ?? null, released: false } });
    // The vault feed is a public GET too, started beside the pool (perf round 3).
    if (new URL(request.url()).pathname === "/api/public/disaster-vault/events") {
      const events = options.events ?? [];
      return route.fulfill({ json: { ok: true, events: events.filter(event => event.kind !== "other"), complete: true, windowDays: 7,
        counts: { contributions: events.filter(event => event.kind === "contribution").length, payouts: events.filter(event => event.kind === "payout").length } } });
    }
    const name = names.get(request.headers()["next-action"]);
    if (!name?.startsWith("disaster")) return route.continue();
    let value: unknown;
    if (name === "disasterV4State") value = options.unavailable
      ? { ok: false, error: "Configured contract does not match the Disaster Vault v4 Testnet controls" }
      : options.funded ? { ...state, viewer: options.viewer ?? null, status: { ...state.status, balance: "80307692", cap: "16061538", allowance: options.allowance ?? "16061538" } } : { ...state, viewer: options.viewer ?? null };
    else if (name === "disasterV4FeaturedResponse") value = options.featured ?? { ok: true, featured: null };
    else if (name === "disasterV4Proposals") value = { ok: true, viewer: options.viewer ?? null, proposals: options.proposals ?? [] };
    else if (name === "disasterV4Events") {
      const events = options.events ?? [];
      value = { ok: true, events: events.filter(event => event.kind !== "other"), complete: true, windowDays: 7,
        counts: { contributions: events.filter(event => event.kind === "contribution").length, payouts: events.filter(event => event.kind === "payout").length } };
    }
    else if (name === "disasterV4PartnerAssignment") value = { ok: true, assignment: options.assignment ?? null, viewer: options.viewer ?? null, released: false };
    else {
      writes.push({ name, args: JSON.parse(request.postData() ?? "[]") });
      value = { ok: true, link: "https://stellar.expert/explorer/testnet/tx/ui-fixture-only" };
    }
    await route.fulfill({ contentType: "text/x-component",
      body: `0:{"a":"$@1","f":"","i":false}\n1:${JSON.stringify(value)}\n` });
  });
  await page.goto(path);
  return writes;
}

test.describe("verified disaster response card", () => {
  test.beforeEach(({ baseURL }) => {
    test.skip(!["localhost", "127.0.0.1", "[::1]"].includes(new URL(baseURL!).hostname),
      "Local build action IDs and fixture interception must not target a remote deployment");
  });

  test("row H: Vault shows the first running disaster, Disasters lists each, Progress shows its partners, no preview facts", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    const cause = (id: string, title: string, organizer: string | null, donors: number): DisasterFixture => ({
      id, title, summary: "Verified campaign summary", story: "Verified campaign story",
      location: "Cebu, PH", coverSrc: "/prototype-causes/campaign-bantayan.jpg",
      media: [{ url: "/prototype-causes/campaign-bantayan.jpg", cover: true }],
      goal: "100000000", raised: "25000000", createdAt: "1796066755", state: "Funding",
      fundingDeadline: "1797854400", organizer, donors, // 21 Dec 2026, 12:00 UTC
    });
    const first = cause("42", "Cebu flood shelters", "mei_tan", 12);
    const writes = await fixture(page, {
      funded: true,
      featured: { ok: true, featured: first, disasters: [first, cause("41", "Leyte landslide kitchen", null, 1)] },
      assignment: { first: recipient, second: secondRecipient, first_accepted: true, second_accepted: false },
    });
    const now = page.getByRole("region", { name: "Happening now · 2" });
    const card = now.getByRole("link", { name: /Cebu flood shelters/ });
    await expect(card).toHaveAttribute("href", "/cause/v2-42");
    await expect(card.getByRole("heading", { name: "Cebu flood shelters", exact: true })).toBeVisible();
    await expect(card).toContainText("Cebu, PH");
    await expect(card).toContainText("By @mei_tan");
    await expect(card).toContainText("Closes 21 Dec");
    // Browse card, two XLM decimals. Row H: no goal, no progress bar, no gallery.
    await expect(card.getByText("2.50 XLM raised", { exact: true })).toBeVisible();
    await expect(card.getByText("12 donors", { exact: true })).toBeVisible();
    await expect(card).not.toContainText("raised of");
    await expect(card.getByRole("progressbar")).toHaveCount(0);
    await expect(now.getByRole("link", { name: /Leyte landslide kitchen/ })).toHaveCount(0);
    // Board H1 (owner, 13 Dec 2026): the Vault tab is one screen at 390 x 844, pool and running disaster together.
    await expect(page.getByRole("region", { name: "Shared pool balance" })).toContainText("≈ 8.03 XLM");
    await expect.poll(() => page.locator("#app-content").evaluate(main => main.scrollHeight - main.clientHeight)).toBeLessThanOrEqual(0);
    if (process.env.DISASTER_QA_SCREENSHOTS) {
      await page.screenshot({ path: `${process.env.DISASTER_QA_SCREENSHOTS}/vault-featured-response-390x844.png` });
    }

    await page.getByRole("tab", { name: "Disasters", exact: true }).click();
    await expect(page).toHaveURL(/\/vault\?tab=disasters$/);
    const list = page.getByRole("tabpanel", { name: "Disasters", exact: true });
    await expect(list.getByRole("link", { name: /Cebu flood shelters/ })).toHaveAttribute("href", "/cause/v2-42");
    // A cause whose organizer has no username shows no "By" line: never a team name in its place.
    const second = list.getByRole("link", { name: /Leyte landslide kitchen/ });
    await expect(second).toHaveAttribute("href", "/cause/v2-41");
    await expect(second).not.toContainText("By ");
    await expect(second.getByText("1 donor", { exact: true })).toBeVisible();

    await page.getByRole("tab", { name: "Progress", exact: true }).click();
    const progress = page.getByRole("tabpanel", { name: "Progress", exact: true });
    // Owner (13 Dec 2026): a running disaster's share has not gone out, so it sits under Not sent yet, as no link.
    await expect(progress.getByRole("heading", { name: "Not sent yet", exact: true })).toBeVisible();
    await expect(progress.getByRole("heading", { name: "Money sent", exact: true })).toBeVisible();
    await expect(progress.getByText("Two aid groups get 20% of the vault for this disaster. Its proof will show under Money sent.")).toHaveCount(2);
    await expect(progress.getByRole("link", { name: /Cebu flood shelters/ })).toHaveCount(0);
    await expect(progress.getByText("After 21 Dec", { exact: true })).toHaveCount(2);
    await expect(progress.getByRole("region", { name: "Assigned disaster response partners" }).first().getByText("Accepted")).toBeVisible();
    await expect(progress.getByRole("heading", { name: "Updates from aid groups", exact: true })).toBeVisible();
    await expect(progress.getByText(/^No updates yet\./)).toBeVisible();
    // Board H3 (owner, 13 Dec 2026): for a viewer who is not a guardian, Progress is one screen too.
    await expect(progress.getByRole("heading", { name: "How the vault pays out" })).toHaveCount(0);
    await expect(page.getByRole("region", { name: "All NGOs" })).toHaveCount(0);
    await expect.poll(() => page.locator("#app-content").evaluate(main => main.scrollHeight - main.clientHeight)).toBeLessThanOrEqual(0);
    expect(writes).toHaveLength(0);
  });
});

test.describe("v4 local UI and HTTP authorization", () => {
  test.beforeEach(({ baseURL }) => {
    test.skip(!["localhost", "127.0.0.1", "[::1]"].includes(new URL(baseURL!).hostname),
      "Local build action IDs and fixture interception must not target a remote deployment");
  });

  test("anonymous viewers see no ops field or guardian controls", async ({ page }) => {
    await fixture(page, {}, "/vault?tab=progress");
    await expect(page.getByRole("heading", { name: "Money sent", exact: true })).toBeVisible();
    await expect(page.locator("#disaster-reference-v4")).toHaveCount(0);
    await expect(page.getByText("On-chain approvals and guardian controls", { exact: true })).toHaveCount(0);
    await page.getByRole("tab", { name: "Vault", exact: true }).click();
    await expect(page.getByRole("button", { name: "Contribute", exact: true })).toBeEnabled();
  });

  test("verified zero balance is valid and a guardian sees the signer controls", async ({ page }) => {
    await fixture(page, { viewer: signers[0] }, "/vault?tab=progress");
    await page.getByText("On-chain approvals and guardian controls", { exact: true }).click();
    const controls = page.getByRole("region", { name: "Disaster Vault controls" });
    await expect(controls.getByText("Vault balance", { exact: true })).toBeVisible();
    await expect(controls.getByText("0 XLM", { exact: true })).toHaveCount(4);
    await expect(controls.getByText(/Your wallet is a configured guardian/)).toBeVisible();
    await expect(controls.getByRole("button", { name: /Approve #|Execute #|Review payout/ })).toHaveCount(0);
    await controls.getByText("The three signer wallets and custody details", { exact: true }).click();
    for (const signer of signers) await expect(controls.getByRole("link", { name: signer, exact: true })).toBeVisible();
    await page.getByRole("tab", { name: "Vault", exact: true }).click();
    await expect(page.getByRole("button", { name: "Contribute", exact: true })).toBeEnabled();
  });

  test("unverified deployment fails closed in the UI", async ({ page }) => {
    await fixture(page, { unavailable: true });
    const vault = page.getByRole("tabpanel", { name: "Vault", exact: true });
    await expect(vault.getByText("Testnet balance unavailable", { exact: true })).toBeVisible();
    await expect(vault.getByRole("button", { name: "Contribute", exact: true })).toBeDisabled();
    await page.getByRole("tab", { name: "Progress", exact: true }).click();
    await expect(page.getByText("The Vault could not be read right now. Try again in a moment.")).toBeVisible();
    await expect(page.getByText(/Configured contract does not match/)).toHaveCount(0);
    await expect(page.getByText("On-chain approvals and guardian controls", { exact: true })).toHaveCount(0);
    await expect(page.getByRole("button", { name: /Approve #|Execute #|Review payout/ })).toHaveCount(0);
  });

  test("the original D3 balance and settlement route stays separate and reachable", async ({ page }) => {
    await fixture(page, {}, "/vault?tab=activity");
    await page.getByText("On-chain records and technical documentation", { exact: true }).click();
    await page.getByRole("link", { name: /Review original D3 balance, history and guardian controls/ }).click();
    await expect(page.getByRole("heading", { name: "Original Disaster Vault (D3)", exact: true })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Original pool balance", exact: true })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Unsettled D3 proposals", exact: true })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Existing D3 guardian settlement", exact: true })).toBeVisible();
    await expect(page.getByText(/This path never writes to v4/)).toBeVisible();
    await expect(page.getByRole("link", { name: /Back to the v4 Disaster Vault/ })).toHaveAttribute("href", "/vault");
  });

  test("funded vault keeps its animated banknotes after image loading", async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "no-preference" });
    await fixture(page, { funded: true }, "/vault?tab=vault");

    const activity = page.getByRole("tabpanel", { name: "Vault", exact: true });
    const art = activity.locator('[class*="vaultArt"]');
    await expect.poll(() => art.evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth > 0)).toBe(true);

    const banknotes = activity.locator('[class*="vaultBanknote"]');
    await expect(banknotes).toHaveCount(16);
    await expect.poll(() => banknotes.first().evaluate(element => getComputedStyle(element).animationName)).not.toBe("none");
    await expect.poll(() => banknotes.first().evaluate(element => element.getAnimations().some(animation => animation.playState === "running"))).toBe(true);
  });

  for (const viewport of [{ width: 320, height: 740 }, { width: 390, height: 844 }, { width: 430, height: 900 }, { width: 1280, height: 900 }]) {
    test(`compact Disaster Vault explains the fund and bounds trailing scroll at ${viewport.width}px`, async ({ page }) => {
      await page.setViewportSize(viewport);
      const appErrors: string[] = [];
      page.on("pageerror", error => appErrors.push(error.message));
      const writes = await fixture(page, { funded: true, viewer: signers[0] }, "/vault?tab=vault");
      await expect(page.getByRole("heading", { name: "Disaster Vault", exact: true })).toBeVisible();
      const vaultPanel = page.getByRole("tabpanel", { name: "Vault", exact: true });
      const poolSummary = vaultPanel.getByRole("region", { name: "Shared pool balance" });
      await expect(poolSummary).toContainText("≈ 8.03 XLM");
      await expect(poolSummary).not.toContainText("8.0307692");
      const art = vaultPanel.locator('[class*="vaultArt"]');
      await expect.poll(() => art.evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth > 0)).toBe(true);
      expect(await art.evaluate((img: HTMLImageElement) => img.getBoundingClientRect().width)).toBeGreaterThan(80);
      if (process.env.DISASTER_QA_SCREENSHOTS) {
        await page.screenshot({ path: `${process.env.DISASTER_QA_SCREENSHOTS}/disaster-${viewport.width}-vault.png` });
      }
      await page.getByRole("tab", { name: "Progress", exact: true }).click();
      await page.getByText("On-chain approvals and guardian controls", { exact: true }).click();
      const controls = page.getByRole("region", { name: "Disaster Vault controls" });
      await expect(page.getByRole("heading", { name: "Disaster Vault", exact: true })).toBeVisible();
      await expect(controls.getByText("Vault balance", { exact: true })).toBeVisible();
      await expect(controls.getByText("8.0307692 XLM", { exact: true })).toBeVisible();
      await expect(controls.getByRole("heading", { name: "How this vault works", exact: true })).toBeVisible();
      await expect(controls.getByText(/Two of the three different signer wallets/)).toBeVisible();
      await expect(controls.getByText(/wait 20 ledgers/)).toBeVisible();
      if (process.env.DISASTER_QA_SCREENSHOTS) {
        await page.locator("#app-content").evaluate(main => { main.scrollTo({ top: 0, behavior: "instant" }); });
        await page.screenshot({ path: `${process.env.DISASTER_QA_SCREENSHOTS}/disaster-${viewport.width}-controls.png` });
      }

      // Row H: four page tabs, no inner activity filter.
      await expect(page.getByRole("tab", { name: "Test payouts", exact: true })).toHaveCount(0);
      for (const tab of ["Vault", "Disasters", "Progress", "Activity"]) {
        await page.getByRole("tab", { name: tab, exact: true }).click();
        await expect(page.getByRole("tab", { name: tab, exact: true })).toHaveAttribute("aria-selected", "true");
        if (process.env.DISASTER_QA_SCREENSHOTS) {
          await page.screenshot({ path: `${process.env.DISASTER_QA_SCREENSHOTS}/disaster-${viewport.width}-${tab.toLowerCase()}-tab.png` });
        }
        const geometry = await page.locator("#app-content").evaluate(main => {
          // Only Activity draws the credit footer (boards H1-H3): Vault, Disasters and Progress are one screen each.
          const footer = main.querySelector("footer");
          const rect = main.getBoundingClientRect();
          const footerBottom = footer ? footer.getBoundingClientRect().bottom - rect.top + main.scrollTop : main.scrollHeight;
          return { trailing: main.scrollHeight - footerBottom, scrolling: main.scrollHeight > main.clientHeight,
            horizontal: main.scrollWidth - main.clientWidth };
        });
        if ((tab === "Vault" || tab === "Disasters") && viewport.width >= 390) expect(geometry.scrolling).toBe(false);
        if (geometry.scrolling) expect(geometry.trailing).toBeLessThanOrEqual(viewport.width >= 1024 ? 132 : 112);
        expect(geometry.horizontal).toBeLessThanOrEqual(1);
      }
      await page.getByRole("tab", { name: "Vault", exact: true }).click();
      await page.getByRole("button", { name: "Contribute", exact: true }).click();
      // Without auth configured nobody can sign in: the source amount step shows, with a sign-in link and no submit.
      await expect(page.getByRole("heading", { name: "Contribute", exact: true })).toBeVisible();
      await expect(page.getByLabel("Amount · USD")).toHaveValue("");
      await expect(page.getByRole("group", { name: "Contribution destination" })).toContainText("Disaster Vault");
      await expect(page.getByRole("link", { name: "Sign in to contribute", exact: true })).toHaveAttribute("href", "/signin?next=%2Fvault%2Fcontribute");
      await expect(page.getByRole("button", { name: "Review contribution", exact: true })).toBeDisabled();
      await page.getByRole("button", { name: "Back", exact: true }).click();
      await expect(page.getByRole("heading", { name: "Disaster Vault", exact: true })).toBeVisible();
      expect(writes).toHaveLength(0);
      expect(appErrors).toEqual([]);
    });
  }

  test("guardian reviews an exact two-wallet assignment before proposing it (mocked responses)", async ({ page }) => {
    const writes = await fixture(page, { viewer: signers[0] }, "/vault?tab=progress");
    await page.locator("#disaster-reference-v4").fill("bantayan-qa-2026");
    await page.getByRole("button", { name: "Check", exact: true }).click();
    await expect(page.getByText("No wallet assignment exists for this reference.", { exact: true })).toBeVisible();
    const staging = page.locator("#disaster-partner-staging");
    await page.locator("#disaster-partner-staging-toggle").click();
    await expect(staging).toHaveAttribute("open", "");
    await expect(staging.locator("#disaster-partner-first")).toBeVisible();
    await expect(staging.locator("#disaster-partner-second")).toBeVisible();
    await staging.locator("#disaster-partner-first").fill(recipient);
    await staging.locator("#disaster-partner-second").fill(secondRecipient);
    await page.getByRole("button", { name: "Review partner assignment", exact: true }).click();
    const review = page.getByRole("group", { name: "Review partner action" });
    await expect(review.getByText("Both wallets will be stored on-chain after two guardians approve this assignment.", { exact: true })).toBeVisible();
    await expect(review.getByRole("link", { name: recipient, exact: true })).toBeVisible();
    await expect(review.getByRole("link", { name: secondRecipient, exact: true })).toBeVisible();
    expect(writes).toHaveLength(0);
    if (process.env.DISASTER_QA_SCREENSHOTS) {
      await review.evaluate(element => element.scrollIntoView({ block: "center", behavior: "instant" }));
      await page.screenshot({ path: `${process.env.DISASTER_QA_SCREENSHOTS}/disaster-partner-assignment-review.png` });
    }
    await readyBar(page).getByRole("button", { name: "Confirm on Testnet", exact: true }).click();
    await expect(page.getByText("Transaction confirmed.", { exact: false })).toBeVisible();
    expect(writes).toEqual([{ name: "disasterV4ProposeAssignment", args: ["bantayan-qa-2026", recipient, secondRecipient, "legacy-v4"] }]);
  });

  test("initially paused vault exposes a reviewed guardian unpause proposal", async ({ page }) => {
    const writes = await fixture(page, { viewer: signers[0] }, "/vault?tab=progress");
    await page.getByText("On-chain approvals and guardian controls", { exact: true }).click();
    await expect(page.getByRole("button", { name: "Propose unpause", exact: true })).toBeVisible();
    await page.getByRole("button", { name: "Propose unpause", exact: true }).click();
    await expect(page.getByText("Unpause payouts. Contributions remain available.", { exact: true })).toBeVisible();
    await readyBar(page).getByRole("button", { name: "Confirm control", exact: true }).click();
    await expect(page.getByText("Transaction confirmed.", { exact: false })).toBeVisible();
    expect(writes).toEqual([{ name: "disasterV4Control", args: ["Unpause", "legacy-v4"] }]);
  });

  test("guardian proposal controls reopen after switching away from and back to Progress", async ({ page }) => {
    const writes = await fixture(page, { viewer: signers[0], proposals: [{ id: "1", kind: "Unpause", amount: null, recipient: null,
      approvals: signers.slice(0, 2), readyLedger: 80, epoch: "0", executed: false }] }, "/vault?tab=progress");
    await page.getByRole("tab", { name: "Activity", exact: true }).click();
    await page.getByRole("tab", { name: "Progress", exact: true }).click();
    await page.getByText("On-chain approvals and guardian controls", { exact: true }).click();
    const controls = page.getByRole("region", { name: "Disaster Vault controls" });
    await expect(controls.getByRole("region", { name: "Payout requests" })).toBeVisible();
    await expect(controls.getByRole("button", { name: "Execute #1", exact: true })).toBeEnabled();
    await expect(writes).toHaveLength(0);
  });

  test("signer UI respects duplicate approvals, timelock, pause and stale controls (mocked responses)", async ({ page }) => {
    const payout = { kind: "Release", amount: "10000000", recipient: null, releaseId: "storm-2026",
      first: recipient, second: secondRecipient, firstAmount: "5000000", secondAmount: "5000000",
      approvals: signers.slice(0, 2), readyLedger: 120, epoch: "0", executed: false };
    await fixture(page, { viewer: signers[0], proposals: [
      { ...payout, id: "4" }, { ...payout, id: "3", readyLedger: 100 },
      { ...payout, id: "2", kind: "Unpause", amount: null, recipient: null, epoch: "1" },
      { ...payout, id: "1", executed: true },
    ] }, "/vault?tab=progress");
    await page.getByText("On-chain approvals and guardian controls", { exact: true }).click();
    await page.getByRole("region", { name: "Payout requests" }).waitFor({ state: "visible" });
    await expect(page.getByRole("button", { name: "Approve #4", exact: true })).toBeDisabled();
    await expect(page.getByRole("button", { name: "Execute #4", exact: true })).toBeDisabled();
    await expect(page.getByText(/Wait 20 ledgers/).first()).toBeVisible();
    await expect(page.getByRole("button", { name: "Execute #3", exact: true })).toBeDisabled();
    await expect(page.getByText(/Blocked: payouts paused/).first()).toBeVisible();
    await expect(page.getByText(/Stale control request/).first()).toBeVisible();
    await expect(page.getByRole("button", { name: /Approve #2|Execute #2|Approve #1|Execute #1/ })).toHaveCount(0);
  });

  test("the exact assigned partner wallet can review and accept its assignment", async ({ page }) => {
    const writes = await fixture(page, { viewer: recipient, assignment: { first: recipient, second: secondRecipient, first_accepted: false, second_accepted: true } }, "/vault?partner=bantayan-qa-2026");
    await expect(page.getByRole("link", { name: recipient, exact: true })).toBeVisible();
    await page.getByRole("button", { name: "Accept this assignment", exact: true }).click();
    const review = page.getByRole("group", { name: "Review partner action" });
    await expect(review.getByText("Your authenticated Testnet wallet will accept the assignment for")).toBeVisible();
    if (process.env.DISASTER_QA_SCREENSHOTS) {
      await review.evaluate(element => element.scrollIntoView({ block: "center", behavior: "instant" }));
      await page.screenshot({ path: `${process.env.DISASTER_QA_SCREENSHOTS}/disaster-partner-acceptance-review.png` });
    }
    await readyBar(page).getByRole("button", { name: "Confirm on Testnet", exact: true }).click();
    await expect(page.getByText("Transaction confirmed.", { exact: false })).toBeVisible();
    expect(writes).toEqual([{ name: "disasterV4AcceptPartner", args: ["bantayan-qa-2026", "legacy-v4"] }]);
  });

  test("partner acceptance invite restores its reference through sign-in", async ({ page }) => {
    await fixture(page, { assignment: { first: recipient, second: secondRecipient, first_accepted: false, second_accepted: false } }, "/vault?partner=bantayan-qa-2026");
    await expect(page.locator("#disaster-reference-v4")).toHaveValue("bantayan-qa-2026");
    await expect(page.locator("#disaster-reference-v4")).toHaveAttribute("readonly", "");
    await expect(page.getByRole("link", { name: "Sign in for partner access", exact: true }))
      .toHaveAttribute("href", `/signin?next=${encodeURIComponent("/vault?partner=bantayan-qa-2026")}`);
    await expect(page.getByRole("button", { name: "Accept this assignment", exact: true })).toHaveCount(0);
    // Only a guardian copies the acceptance link; a partner link shows the one reference read-only.
    await expect(page.getByRole("button", { name: "Copy partner acceptance link", exact: true })).toHaveCount(0);
    if (process.env.DISASTER_QA_SCREENSHOTS) {
      await page.screenshot({ path: `${process.env.DISASTER_QA_SCREENSHOTS}/disaster-partner-invite-signed-out.png` });
    }
  });

  test("partner acceptance invite loads the assigned wallet and accepts the exact reference", async ({ page }) => {
    const writes = await fixture(page, { viewer: recipient, assignment: { first: recipient, second: secondRecipient, first_accepted: false, second_accepted: true } }, "/vault?partner=bantayan-qa-2026");
    await expect(page.locator("#disaster-reference-v4")).toHaveValue("bantayan-qa-2026");
    await expect(page.getByRole("link", { name: recipient, exact: true })).toBeVisible();
    if (process.env.DISASTER_QA_SCREENSHOTS) {
      await page.screenshot({ path: `${process.env.DISASTER_QA_SCREENSHOTS}/disaster-partner-invite-assigned-wallet.png` });
    }
    await page.getByRole("button", { name: "Accept this assignment", exact: true }).click();
    const review = page.getByRole("group", { name: "Review partner action" });
    await expect(review.getByText("Your authenticated Testnet wallet will accept the assignment for")).toBeVisible();
    if (process.env.DISASTER_QA_SCREENSHOTS) {
      await review.evaluate(element => element.scrollIntoView({ block: "center", behavior: "instant" }));
      await page.screenshot({ path: `${process.env.DISASTER_QA_SCREENSHOTS}/disaster-partner-invite-acceptance-review.png` });
    }
    await readyBar(page).getByRole("button", { name: "Confirm on Testnet", exact: true }).click();
    await expect(page.getByText("Transaction confirmed.", { exact: false })).toBeVisible();
    expect(writes).toEqual([{ name: "disasterV4AcceptPartner", args: ["bantayan-qa-2026", "legacy-v4"] }]);
  });

  test("guardian creates a payout proposal only after both exact partner wallets accepted", async ({ page }) => {
    const writes = await fixture(page, { viewer: signers[0], funded: true, assignment: { first: recipient, second: secondRecipient, first_accepted: true, second_accepted: true } }, "/vault?tab=progress");
    await page.locator("#disaster-reference-v4").fill("bantayan-qa-2026");
    await page.getByRole("button", { name: "Check", exact: true }).click();
    await expect(page.getByText(/Sign in with one of the assigned partner wallets to accept/)).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Copy partner acceptance link", exact: true })).toHaveCount(0);
    await page.getByRole("button", { name: "Create the 20% payout proposal", exact: true }).click();
    const review = page.getByRole("group", { name: "Review partner action" });
    await expect(review.getByText(/Latest pool estimate at ledger 100: total 1\.6061538 XLM \(20%\)/)).toBeVisible();
    await expect(review.getByText(/First wallet:.*0\.8030769 XLM/)).toBeVisible();
    await expect(review.getByText(/Second wallet:.*0\.8030769 XLM.*odd stroop goes to the second wallet/)).toBeVisible();
    if (process.env.DISASTER_QA_SCREENSHOTS) {
      await review.evaluate(element => element.scrollIntoView({ block: "center", behavior: "instant" }));
      await page.screenshot({ path: `${process.env.DISASTER_QA_SCREENSHOTS}/disaster-pair-payout-review.png` });
    }
    await readyBar(page).getByRole("button", { name: "Confirm on Testnet", exact: true }).click();
    await expect(page.getByText("Transaction confirmed.", { exact: false })).toBeVisible();
    expect(writes).toEqual([{ name: "disasterV4ProposeRelease", args: ["bantayan-qa-2026", "legacy-v4"] }]);
  });

  test("guardian cannot propose the full pair payout when the rolling cap allowance is short", async ({ page }) => {
    const writes = await fixture(page, { viewer: signers[0], funded: true, allowance: "0",
      assignment: { first: recipient, second: secondRecipient, first_accepted: true, second_accepted: true } }, "/vault?tab=progress");
    await page.locator("#disaster-reference-v4").fill("bantayan-qa-2026");
    await page.getByRole("button", { name: "Check", exact: true }).click();
    await expect(page.getByRole("status").filter({ hasText: "The full 20% payout is not available under the rolling 24-hour cap yet." })).toBeVisible();
    await expect(page.getByRole("button", { name: "Create the 20% payout proposal", exact: true })).toHaveCount(0);
    expect(writes).toHaveLength(0);
  });

  // Every vault action also names its vault (`legacy-v4` here, [C3]); these calls omit it and are refused at sign-in first.
  for (const name of ["disasterV4ProposeAssignment", "disasterV4ProposeRelease", "disasterV4Control", "disasterV4Approve", "disasterV4Execute", "disasterV4AcceptPartner"]) {
    test(`${name} rejects direct unauthenticated HTTP calls (real server, no mocks)`, async ({ request, baseURL }) => {
      const id = [...actionNames()].find(([, exported]) => exported === name)?.[0];
      expect(id).toBeTruthy();
      const response = await request.post("/vault", {
        headers: { "Next-Action": id!, "Content-Type": "text/plain;charset=UTF-8", Origin: baseURL! },
        data: JSON.stringify(name === "disasterV4ProposeAssignment" ? ["storm-2026", recipient, secondRecipient]
          : name === "disasterV4ProposeRelease" || name === "disasterV4AcceptPartner" ? ["storm-2026"]
            : name === "disasterV4Control" ? ["Unpause"] : ["1"]),
      });
      const body = await response.text();
      expect(response.ok(), `Expected a serialized denial, got HTTP ${response.status()}: ${body.slice(0, 300)}`).toBeTruthy();
      expect(body).toContain('"ok":false');
      expect(body).toContain("Sign in to prepare your personal Testnet wallet.");
      expect(body).not.toContain('"ok":true');
    });
  }

  test("Vault Activity lists contributions under its summary; the Vault tab animates a funded Testnet piggy bank", async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "no-preference" });
    const events: EventFixture[] = [{ id: "activity-contribution", ledger: 99, hash: "0123456789abcdef", link: "https://stellar.expert/explorer/testnet/tx/0123456789abcdef", action: "Contribution", kind: "contribution", counterparty: signers[0], amount: "500000", time: "2026-11-27T00:00:00Z" }];
    // An old filter link still opens Activity; row H has no filter, so the parameter is ignored.
    const writes = await fixture(page, { funded: true, events }, "/vault?tab=activity&filter=in");
    const panel = page.getByRole("tabpanel", { name: "Activity", exact: true });
    await expect(page.getByRole("tab", { name: "Activity", exact: true })).toHaveAttribute("aria-selected", "true");
    await expect(panel.getByRole("tab")).toHaveCount(0);
    // Board H4: the gifts' count, "Latest gifts", and each row's day and time.
    await expect(panel.getByText("1 gift so far", { exact: true })).toBeVisible();
    await expect(panel.getByText("Direct gifts and 1% Cause v2 fees", { exact: true })).toBeVisible();
    await expect(panel.getByRole("heading", { name: "Latest gifts", exact: true })).toBeVisible();
    await expect(panel.getByText("Newest first", { exact: true })).toBeVisible();
    await expect(panel.getByRole("link", { name: /Contribution from/ })).toContainText(/2[67] Nov, \d{2}:\d{2}/);
    await page.getByRole("tab", { name: "Vault", exact: true }).click();
    const vault = page.getByRole("tabpanel", { name: "Vault", exact: true });
    await expect(vault.locator('[class*="vaultBanknote"]')).toHaveCount(16);
    const animation = await vault.locator('[class*="vaultBanknote"]').first().evaluate(element => getComputedStyle(element).animationName);
    expect(animation).not.toBe("none");
    await page.getByRole("tab", { name: "Progress", exact: true }).click();
    await expect(page.getByRole("region", { name: "Money sent" }).getByText("No payouts yet", { exact: true })).toBeVisible();
    await expect(page.getByText("1 gift so far", { exact: true })).toHaveCount(0);
    await expect(writes).toEqual([]);
  });

  test("Cause v2 activity is linked to its cause only after its fee reaches the Vault", async ({ page }) => {
    const events: EventFixture[] = [{ id: "cause-fee", ledger: 100, hash: "abcdef0123456789",
      link: "https://stellar.expert/explorer/testnet/tx/abcdef0123456789", action: "Cause donation fee",
      kind: "contribution", counterparty: null, amount: "100000", time: "2026-11-27T00:00:00Z",
      causeId: "42", stageIndex: 1 }];
    await fixture(page, { funded: true, events }, "/vault?tab=activity");
    const panel = page.getByRole("tabpanel", { name: "Activity", exact: true });
    const row = panel.getByRole("link", { name: /Cause v2 #42/ });
    await expect(row).toHaveAttribute("href", "/cause/v2-42");
    await expect(row).toContainText(/1% cause fee · 2[67] Nov, \d{2}:\d{2}/);
    await expect(row).toContainText("+0.01 XLM");
  });

  test("an empty pool and no running disaster each offer a disaster relief cause with the category preselected", async ({ page }) => {
    await fixture(page, {}, "/vault?tab=disasters");
    const disasters = page.getByRole("tabpanel", { name: "Disasters", exact: true });
    await expect(disasters.getByText("No disaster is running right now.", { exact: true })).toBeVisible();
    await expect(disasters.getByRole("link", { name: "Create an urgent cause" })).toHaveAttribute("href", "/create?category=Disaster%20relief");
    await page.getByRole("tab", { name: "Vault", exact: true }).click();
    const panel = page.getByRole("tabpanel", { name: "Vault", exact: true });
    await expect(page.getByRole("region", { name: /^Happening now/ })).toHaveCount(0);
    await expect(panel.getByText("Unfortunately, the vault is empty right now.")).toBeVisible();
    await panel.getByRole("link", { name: "Create an urgent cause" }).click();
    await expect(page).toHaveURL(/\/create\?category=Disaster(?:%20|\+)relief$/);
    await expect(page.locator("#create-category")).toContainText("Disaster relief");
  });
});

test("v4 tabs separate contributions (Activity) from pair payouts (Progress)", async ({ page, baseURL }) => {
  test.skip(!["localhost", "127.0.0.1", "[::1]"].includes(new URL(baseURL!).hostname),
    "Action fixtures and local Server Action manifest must not target a remote deployment");
  const events: EventFixture[] = [
    { id: "contribution-1", ledger: 100, hash: "a".repeat(64),
      link: "https://stellar.expert/explorer/testnet/tx/" + "a".repeat(64), action: "Contribution",
      kind: "contribution", counterparty: signers[2], amount: "10000000", time: "2026-11-27T00:00:00Z" },
    { id: "payout-1", ledger: 101, hash: "b".repeat(64),
      link: "https://stellar.expert/explorer/testnet/tx/" + "b".repeat(64), action: "Pair payout",
      kind: "payout", counterparty: null, amount: "8923077", time: "2026-11-27T00:01:00Z",
      recipients: [{ wallet: recipient, amount: "4461538" }, { wallet: secondRecipient, amount: "4461539" }] },
    { id: "approval-1", ledger: 102, hash: "c".repeat(64),
      link: "https://stellar.expert/explorer/testnet/tx/" + "c".repeat(64), action: "Approval",
      kind: "other", counterparty: null, amount: null, time: "2026-11-27T00:02:00Z" },
  ];
  await fixture(page, { funded: true, events });
  await page.getByRole("tab", { name: "Activity", exact: true }).click();
  await expect(page).toHaveURL(/\/vault\?tab=activity$/);
  const activity = page.getByRole("tabpanel", { name: "Activity", exact: true });
  // List rows read like money: two decimals, the exact figure only on hover and Stellar Expert.
  await expect(activity.getByRole("link", { name: /Contribution from/ })).toContainText("+1.00 XLM");
  await expect(activity.getByText(/Test payout/)).toHaveCount(0);
  await expect(activity.getByRole("link", { name: /Approval/ })).toHaveCount(0);

  await page.getByRole("tab", { name: "Progress", exact: true }).click();
  await expect(page).toHaveURL(/\/vault\?tab=progress$/);
  const progress = page.getByRole("tabpanel", { name: "Progress", exact: true });
  // Board H3: one row in the Money sent card, its proof on Stellar; never a test wallet shown as a partner.
  const payout = progress.getByRole("region", { name: "Money sent" }).getByRole("listitem").filter({ hasText: /Test payout · 2[67] Nov/ });
  await expect(payout).toContainText("0.89 XLM");
  await expect(payout).not.toContainText("−");
  await expect(payout).not.toContainText("0.8923077");
  await expect(payout).toContainText("To 2 test wallets, not aid groups.");
  await expect(payout.getByRole("link", { name: "See it on Stellar", exact: true })).toHaveAttribute("href", "https://stellar.expert/explorer/testnet/tx/" + "b".repeat(64));
  await expect(progress.getByRole("link", { name: /Test wallet/ })).toHaveCount(0);
  await expect(progress.getByRole("link", { name: /Contribution/ })).toHaveCount(0);
  await expect(progress.getByRole("link", { name: /Approval/ })).toHaveCount(0);

  await page.getByRole("tab", { name: "Vault", exact: true }).click();
  await expect(page).toHaveURL(/\/vault\?tab=vault$/);
});

test("v4 public UI reads the expected live Testnet deployment (opt-in, no mocks)", async ({ page }) => {
  const expected = process.env.DISASTER_V4_E2E_CONTRACT;
  test.skip(!expected, "Set DISASTER_V4_E2E_CONTRACT to require real Testnet configuration and reads");
  // Row H: a guest sees Money sent on Progress (guardian controls only show to guardians) and the records on Activity.
  await page.goto("/vault?tab=progress");
  await expect(page.getByRole("heading", { name: "Money sent", exact: true })).toBeVisible({ timeout: 30000 });
  await expect(page.getByText("On-chain approvals and guardian controls", { exact: true })).toHaveCount(0);
  await page.getByRole("tab", { name: "Activity", exact: true }).click();
  const activity = page.getByRole("tabpanel", { name: "Activity", exact: true });
  await activity.getByText("On-chain records and technical documentation", { exact: true }).click();
  await expect(activity.getByRole("link", { name: /Review original D3 balance, history and guardian controls/ })).toHaveAttribute("href", "/vault/legacy-d3");
  await expect(activity.getByRole("link", { name: /Active v4 pair-payout contract/ })).toHaveAttribute("href", `https://stellar.expert/explorer/testnet/contract/${expected}`, { timeout: 30000 });
  await expect(activity.getByRole("alert")).toHaveCount(0);
});
