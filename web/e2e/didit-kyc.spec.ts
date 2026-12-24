import { expect, test, type Page, type Route } from "@playwright/test";

// The identity check (Didit) in the browser, with Salapi's two routes and Didit's own page mocked: no key, no real check.
type Status = "not_started" | "pending" | "approved" | "retry" | "rejected";
type Fixture = { status: Status; saved?: Status; canContinue?: boolean; statusCode?: number; holdLive?: boolean; refuse?: string;
  /** The organization's own check; without it both kinds answer the same. */ company?: Pick<Fixture, "status" | "saved" | "canContinue">; until?: Promise<void>;
  sessions: Record<string, unknown>[]; saves: number; reads: number };
const fixtureOf = (over: Partial<Fixture> = {}): Fixture => ({ status: "not_started", sessions: [], saves: 0, reads: 0, ...over });

const draft = "/create?draft=123e4567-e89b-42d3-a456-426614174000&step=2";
const kyc = `/you/kyc-tier?returnTo=${encodeURIComponent(draft)}`;
const returned = `${kyc}&didit=return&applicantType=individual`;
const DIDIT_URL = "https://verify.didit.me/session/fixture-session";
const atDraft = new RegExp(`${draft.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`);

async function installApi(page: Page, fixture: Fixture) {
  await page.route("**/api/verification/didit/status?*", async (route: Route) => {
    const query = new URL(route.request().url()).searchParams;
    const saved = query.get("saved") === "1";
    if (saved) fixture.saves++; else fixture.reads++;
    if (!saved && fixture.holdLive) return; // Didit is slow: its answer never comes in this test
    if (fixture.statusCode) return route.fulfill({ status: fixture.statusCode, json: { ok: false, error: "fixture" } });
    const organization = query.get("applicantType") === "company";
    if (!saved && !organization) await fixture.until;
    const own = organization ? fixture.company ?? fixture : fixture;
    await route.fulfill({ json: { ok: true, status: saved ? own.saved ?? own.status : own.status, ...(own.canContinue ? { canContinue: true } : {}) } });
  });
  await page.route("**/api/verification/didit/session", async (route: Route) => {
    fixture.sessions.push(route.request().postDataJSON() as Record<string, unknown>);
    if (fixture.refuse) return route.fulfill({ status: 409, json: { ok: false, code: fixture.refuse, error: "Fixed English, never shown." } });
    await route.fulfill({ json: { ok: true, url: DIDIT_URL, sessionId: "fixture", applicantType: "individual" } });
  });
  // Didit's hosted page: finishing sends the browser back to the path this screen asked for.
  await page.route("https://verify.didit.me/**", route => route.fulfill({ contentType: "text/html", body: "<!doctype html><title>Didit</title><h1>Didit hosted flow</h1>" }));
}

async function toHandoff(page: Page) {
  const main = page.locator("#app-content"), checks = main.getByRole("checkbox"), go = main.getByRole("button", { name: "Continue", exact: true });
  await expect(go).toBeDisabled();
  for (const index of [0, 1]) { await checks.nth(index).click(); await expect(checks.nth(index)).toHaveAttribute("aria-checked", "true"); }
  await go.click();
  await expect(main.getByRole("heading", { name: "You continue on Didit" })).toBeVisible();
}

test("from a cause draft to Didit and back: the result comes by itself and leads to the draft", async ({ page, baseURL }) => {
  const fixture = fixtureOf();
  await installApi(page, fixture);
  await page.goto(kyc, { waitUntil: "domcontentloaded" });
  const main = page.locator("#app-content");
  await expect(main.getByRole("heading", { name: "Verify your identity" })).toBeVisible();
  await expect(page.getByRole("navigation", { name: "Main navigation" })).toHaveCount(0);
  // What is needed, before anything starts; then Didit's own terms, before its camera opens.
  await expect(main.getByText(/ID card and a selfie, taken with a phone camera\. It takes about 2 minutes/)).toBeVisible();
  await toHandoff(page);
  await expect(main.getByRole("link", { name: "Didit's privacy notice" })).toHaveAttribute("href", "https://didit.me/terms/verification-privacy-notice");
  await expect(main.getByRole("link", { name: "Didit's terms for users" })).toHaveAttribute("href", "https://didit.me/terms/identity-verification");
  // Said before anything is sent: the check outlives the account (owner, 25 Dec 2026).
  await expect(main.getByText(/Didit keeps the check even if you delete your account/)).toBeVisible();
  // Back is one step back, not out of the check.
  await main.getByRole("button", { name: "Back", exact: true }).last().click();
  await expect(main.getByText("Step 1 / 3", { exact: true })).toBeVisible();
  await main.getByRole("button", { name: "Continue", exact: true }).click();

  await main.getByRole("button", { name: "Continue with Didit" }).click();
  await expect(page).toHaveURL(DIDIT_URL);
  expect(fixture.sessions).toEqual([{ applicantType: "individual", language: "en", returnPath: kyc }]);

  // Didit's callback, while it still decides: a calm wait, never "not finished", and no button to tap.
  const callback = new URL(String(fixture.sessions[0].returnPath), baseURL);
  callback.searchParams.set("didit", "return");
  callback.searchParams.set("applicantType", "individual");
  await page.goto(callback.toString(), { waitUntil: "domcontentloaded" });
  await expect(main.getByRole("heading", { name: "Getting your result…" })).toBeVisible();
  fixture.status = "approved";
  await expect(main.getByRole("heading", { name: "Identity check passed" })).toBeVisible({ timeout: 20_000 });
  await main.getByRole("button", { name: "Continue your cause" }).click();
  await expect(page).toHaveURL(atDraft);
});

test("the last saved result shows at once, however slow Didit is", async ({ page }) => {
  const fixture = fixtureOf({ status: "pending", holdLive: true });
  await installApi(page, fixture);
  await page.goto(kyc, { waitUntil: "domcontentloaded" });
  await expect(page.getByRole("heading", { name: "Under review", exact: true })).toBeVisible();
  await expect.poll(() => fixture.reads).toBe(1);
  await page.goto("/you/tiers", { waitUntil: "domcontentloaded" });
  await expect(page.locator("#app-content").getByText("Under review", { exact: true })).toBeVisible();
});

test("a check still being decided is read again with a growing pause, and not while the page is hidden", async ({ page }) => {
  const fixture = fixtureOf({ status: "pending" });
  await installApi(page, fixture);
  await page.clock.install();
  await page.goto(kyc, { waitUntil: "domcontentloaded" });
  const main = page.locator("#app-content");
  await expect(main.getByRole("heading", { name: "Under review", exact: true })).toBeVisible();
  await expect.poll(() => fixture.reads).toBe(1);
  await page.clock.runFor(3_000);
  await expect.poll(() => fixture.reads).toBe(2);
  await page.clock.runFor(4_000);
  expect(fixture.reads, "the second pause is longer than the first").toBe(2);
  await page.clock.runFor(1_500);
  await expect.poll(() => fixture.reads).toBe(3);

  const show = (hidden: boolean) => page.evaluate(value => {
    Object.defineProperty(document, "hidden", { configurable: true, get: () => value });
    document.dispatchEvent(new Event("visibilitychange"));
  }, hidden);
  await show(true);
  await page.clock.runFor(300_000);
  expect(fixture.reads, "a hidden page reads nothing").toBe(3);
  fixture.status = "rejected";
  await show(false);
  await expect(main.getByRole("heading", { name: "Not approved", exact: true })).toBeVisible();
  const settled = fixture.reads;
  await page.clock.runFor(300_000);
  expect(fixture.reads, "a decided check is not read again").toBe(settled);
});

test("someone who began and stopped goes on at the hand-off", async ({ page }) => {
  const fixture = fixtureOf({ canContinue: true });
  await installApi(page, fixture);
  await page.goto(kyc, { waitUntil: "domcontentloaded" });
  const main = page.locator("#app-content");
  await expect(main.getByText("You have not finished yet. Continue where you stopped.")).toBeVisible();
  await main.getByRole("button", { name: "Continue with Didit" }).click();
  await expect(page).toHaveURL(DIDIT_URL);
});

test("each result says what to do next", async ({ page }) => {
  const fixture = fixtureOf({ status: "retry" });
  await installApi(page, fixture);
  await page.goto(kyc, { waitUntil: "domcontentloaded" });
  const main = page.locator("#app-content");
  await expect(main.getByRole("heading", { name: "One more try", exact: true })).toBeVisible();
  await main.getByRole("button", { name: "Try again", exact: true }).click();
  await expect(page).toHaveURL(DIDIT_URL);

  fixture.status = "rejected";
  await page.goto(kyc, { waitUntil: "domcontentloaded" });
  await expect(main.getByRole("heading", { name: "Not approved", exact: true })).toBeVisible();
  await expect(main.getByText(/You can still donate, send and receive/)).toBeVisible();
  await expect(main.getByRole("link", { name: "Write to us" })).toHaveAttribute("href", "mailto:hallo@salapi.app");
  await main.getByRole("button", { name: "Continue your cause" }).click();
  await expect(page).toHaveURL(atDraft);

  // An organization waits for its other people; its own part can be opened again. From Limits, the way back is Limits.
  Object.assign(fixture, { status: "pending", canContinue: true });
  await page.goto("/you/kyc-tier?applicantType=company", { waitUntil: "domcontentloaded" });
  await expect(main.getByText(/the result comes once everyone is done/)).toBeVisible();
  await expect(main.getByRole("button", { name: "Not finished? Open the check again" })).toBeVisible();
  Object.assign(fixture, { status: "approved", canContinue: false });
  await page.goto(`/you/kyc-tier?returnTo=${encodeURIComponent("/you/tiers")}`, { waitUntil: "domcontentloaded" });
  await main.getByRole("button", { name: "Back to Limits" }).click();
  await expect(page).toHaveURL(/\/you\/tiers$/);
});

test("opened without a kind, it starts on the check Limits shows, without waiting for Didit", async ({ page }) => {
  const fixture = fixtureOf({ holdLive: true });
  await installApi(page, fixture);
  const main = page.locator("#app-content");
  for (const [status, words] of [["pending", "Under review"], ["rejected", "Not approved"], ["approved", "Identity check passed"]] as const) {
    fixture.company = { status };
    await page.goto(kyc, { waitUntil: "domcontentloaded" });
    await expect(main.getByRole("heading", { name: words, exact: true })).toBeVisible();
    await expect(main.getByRole("button", { name: "Verify as an organization" }), "this is the organization's own check").toHaveCount(0);
  }
  // The furthest of the two, whichever it is; and trying again opens the organization's check, not a second one of the person's.
  Object.assign(fixture, { status: "pending", company: { status: "rejected" } });
  await page.goto(kyc, { waitUntil: "domcontentloaded" });
  await expect(main.getByRole("heading", { name: "Under review", exact: true })).toBeVisible();
  Object.assign(fixture, { status: "rejected", company: { status: "retry" } });
  await page.goto(kyc, { waitUntil: "domcontentloaded" });
  await main.getByRole("button", { name: "Try again", exact: true }).click();
  await expect(page).toHaveURL(DIDIT_URL);
  expect(fixture.sessions.map(session => session.applicantType)).toEqual(["company"]);
  // A link that names a check opens that one.
  await page.goto("/you/kyc-tier?applicantType=individual", { waitUntil: "domcontentloaded" });
  await expect(main.getByRole("heading", { name: "Not approved", exact: true })).toBeVisible();
});

test("a person who did not pass, or still waits, can verify their organization, and a late answer does not take them back", async ({ page }) => {
  const fixture = fixtureOf({ company: { status: "not_started" } });
  await installApi(page, fixture);
  await page.clock.install();
  const main = page.locator("#app-content"), organization = main.getByRole("button", { name: "Verify as an organization" });
  const onOrganization = async () => {
    await expect(main.getByText("Step 1 / 3", { exact: true })).toBeVisible();
    await expect(main.getByRole("button", { name: /^NGO/ })).toHaveAttribute("aria-pressed", "true");
    await expect(main.getByRole("checkbox", { name: /Organization document/ })).toBeVisible();
  };
  // From the result Didit just brought back, too: the organization's check was not the one that returned.
  for (const [status, path] of [["rejected", returned], ["retry", kyc]] as const) {
    fixture.status = status;
    await page.goto(path, { waitUntil: "domcontentloaded" });
    await organization.click();
    await onOrganization();
  }
  fixture.status = "approved";
  await page.goto(kyc, { waitUntil: "domcontentloaded" });
  await expect(main.getByRole("heading", { name: "Identity check passed" })).toBeVisible();
  await expect(organization).toHaveCount(0);

  // And the other way round: an organization's result, which is what opens without a kind, leads to the person's own check.
  const person = main.getByRole("button", { name: "Verify as a person" });
  fixture.status = "not_started";
  for (const [status, heading] of [["rejected", "Not approved"], ["retry", "One more try"], ["pending", "Under review"]] as const) {
    fixture.company = { status };
    await page.goto(kyc, { waitUntil: "domcontentloaded" });
    await expect(main.getByRole("heading", { name: heading, exact: true })).toBeVisible();
    await person.click();
    await expect(main.getByText("Step 1 / 3", { exact: true })).toBeVisible();
    await expect(main.getByRole("button", { name: /^Individual/ })).toHaveAttribute("aria-pressed", "true");
  }

  fixture.company = { status: "not_started" };
  fixture.status = "pending";
  const before = fixture.reads;
  await page.goto(kyc, { waitUntil: "domcontentloaded" });
  await expect(main.getByRole("heading", { name: "Under review", exact: true })).toBeVisible();
  await expect.poll(() => fixture.reads).toBe(before + 1);
  // The next read of the person's check is under way when they tap, and is answered only after.
  let answer!: () => void;
  fixture.until = new Promise(resolve => { answer = resolve; });
  const late = page.waitForResponse(response => /applicantType=individual$/.test(response.url()));
  await page.clock.runFor(3_000);
  await expect.poll(() => fixture.reads).toBe(before + 2);
  await organization.click();
  await onOrganization();
  fixture.status = "approved";
  answer();
  await (await late).finished();
  await page.clock.runFor(1_000);
  await onOrganization();
});

test("a refused start says why in Salapi's own words and stays here", async ({ page }) => {
  const fixture = fixtureOf();
  await installApi(page, fixture);
  await page.goto(kyc, { waitUntil: "domcontentloaded" });
  await toHandoff(page);
  const main = page.locator("#app-content");
  for (const [code, words] of [["not_configured", "Identity checks are not open here yet."], ["too_many", "Please try again tomorrow."],
    ["no_credit", "Identity checks are paused for now, on our side."], ["something new", "We couldn't reach Didit just now."]] as const) {
    fixture.refuse = code;
    await main.getByRole("button", { name: "Continue with Didit" }).click();
    await expect(main.getByRole("alert")).toContainText(words);
    await expect(main.getByText(/Fixed English/)).toHaveCount(0);
  }
  // Passed meanwhile in another tab: the result, not an error.
  Object.assign(fixture, { refuse: "approved", status: "approved" });
  await main.getByRole("button", { name: "Continue with Didit" }).click();
  await expect(main.getByRole("heading", { name: "Identity check passed" })).toBeVisible();
  await expect(page).toHaveURL(/\/you\/kyc-tier/);
});

test("without a session: sign-in keeps the way back, and the phone that finished is sent to the first device", async ({ page }) => {
  await installApi(page, fixtureOf({ statusCode: 401 }));
  await page.goto(kyc, { waitUntil: "domcontentloaded" });
  const main = page.locator("#app-content");
  await expect(main.getByRole("alert")).toContainText("Sign in with a verified Salapi account");
  await main.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page).toHaveURL(/\/signin\?/);
  expect(new URL(page.url()).searchParams.get("next")).toBe(kyc);

  await page.goto(returned, { waitUntil: "domcontentloaded" });
  await expect(main.getByRole("heading", { name: "Done on this device" })).toBeVisible();
  await expect(main.getByText("Go back to the device where you started. Your result shows there.")).toBeVisible();
  await expect(main.getByRole("alert")).toHaveCount(0);
});

// Limits offered a Verify button that led to a check no provider could run (owner decision 13 Dec 2026, #405: Verify stays
// off and says it opens soon, as on Create and Manage). This server has no Didit key.
test("without a Didit key, Limits keeps Verify off and the check says it is not connected", async ({ page }) => {
  await installApi(page, fixtureOf());
  await page.goto("/you/tiers");
  await expect(page.getByText("Identity checks open soon.", { exact: true })).toBeVisible();
  await expect(page.getByText("Not verified", { exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Verify your identity", exact: true })).toBeDisabled();
  await page.goto(kyc, { waitUntil: "domcontentloaded" });
  await expect(page.getByText("Didit · not connected", { exact: true })).toBeVisible();
});
