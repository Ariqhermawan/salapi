import { test, expect, type Page } from "@playwright/test";
import { passkeyAppCopy } from "../lib/i18n/passkey-app";
import { passkeyCopy } from "../lib/i18n/passkey-wallet";
import { screenModules } from "./screen-modules";

// Moving a wallet to a passkey (components/passkey-wallet/MoveWallet.tsx), approving with it (ApprovePayment.tsx) and its
// row in Security, alone in an empty page: the server's answers and the passkey are stand-ins, so no account, wallet or Turnkey is reached. What the server
// itself refuses is in scripts/passkey-wallet.test.mts.
type Stage = "none" | "started" | "linked" | "signer_added" | "done";
type World = { stage: Stage; allowed: boolean; answers: Record<string, unknown>; steps: string[]; signed: string[]; master: unknown; next: Record<string, Stage> };
const WALLET = "GDKUEB62DFEXPXHUNLN75QV4FZ23KLK2RJBBQT7N7XAAAJHQ4PUNUPKW", t = passkeyCopy("en");
const move = screenModules(["components/passkey-wallet/MoveWallet"], {
  "@stellar/stellar-sdk/base": "{ Networks: { TESTNET: 'testnet' }, hash: text => { window.hashed = text; return new Uint8Array(32); }, TransactionBuilder: { fromXDR: () => window.world.master } }",
  "lib/passkey-sign": `{ PasskeyProblem: window.Problem ??= class extends Error { constructor(issue) { super(issue); this.issue = issue; } },
    hexOf: bytes => Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join(''), signWithPasskey: async input => { window.world.signed.push(input.key); return 'signature'; } }`,
  // Turnkey's kit, as the page meets it: one button that makes a passkey.
  "components/passkey-wallet/PasskeyKey": "{}",
  "next/dynamic": `{ __esModule: true, default: () => props => require('react').createElement('button', { onClick: () => props.onKey({ key: 'K', subOrgId: 'org' }) }, props.name) }`,
});
async function open(page: Page, world: Partial<World>) {
  page.on("pageerror", error => { throw error; });
  await page.route("http://wallet.test/**", route => route.fulfill({ contentType: "text/html", body: "<div id='root'></div>" }));
  await page.goto("http://wallet.test/");
  await mount(page, world);
}
async function mount(page: Page, world: Partial<World>) {
  await page.addScriptTag({ content: `window.world = ${JSON.stringify({ stage: "none", allowed: true, answers: {}, steps: [], signed: [], next: {}, master: null, ...world })};
    if (world.master) world.master.hash = () => new Uint8Array(32);
    ${move}
    window.fetch = async url => { const step = new URL(url).searchParams.get('step'), w = window.world; w.steps.push(step);
      const said = w.answers[step] ?? {};
      if (w.next[step] && said.ok !== false) w.stage = w.next[step];
      return { json: async () => step === 'status' ? { ok: true, allowed: w.allowed, custody: w.stage === 'done' ? 'turnkey' : 'server', walletAddress: '${WALLET}', stage: w.stage }
        : { ok: true, stage: w.stage, userId: 'owner', walletAddress: '${WALLET}', nonce: 'n', expiresAt: new Date(Date.now() + 9e5).toISOString(), handle: 'maria.b', transactionXdr: 'xdr', signer: 'K', subOrgId: 'org', ...said } }; };
    require('react-dom/client').createRoot(document.getElementById('root')).render(require('react').createElement(require('@/components/passkey-wallet/MoveWallet').default,
      { locale: 'en', organizationId: 'org', authProxyConfigId: 'proxy' }));` });
}
const world = (page: Page) => page.evaluate(() => { const { steps, signed, stage } = (window as unknown as { world: World }).world; return { steps, signed, stage }; });
const current = (page: Page) => page.locator("[aria-current=step]");
const master = (more: object = {}) => ({ source: WALLET, operations: [{ type: "setOptions", masterWeight: 0, ...more }] });

test("three steps, one passkey prompt each, and focus follows to the next one", async ({ page }) => {
  await open(page, { next: { link: "linked", signer: "signer_added", "master-submit": "done" }, master: master() });
  await expect(current(page)).toContainText(t("step1"));
  // Turnkey refuses a passkey name with "@" or a dot before any prompt.
  await page.getByRole("button", { name: "Salapi mariab" }).click();
  await expect(current(page)).toContainText(t("step2"));
  await expect(page.getByText(t("step2"), { exact: true })).toBeFocused();
  // The page was closed here: it still knows the passkey made on this device, and asks for no second one.
  await page.reload(); await mount(page, { stage: "started", next: { link: "linked", signer: "signer_added", "master-submit": "done" }, master: master() });
  await expect(current(page)).toContainText(t("step2"));
  await page.getByRole("button", { name: t("link"), exact: true }).click();
  await expect(current(page)).toContainText(t("step3"));
  const finish = page.getByRole("button", { name: t("finish") });
  await expect(finish).toBeDisabled();
  await page.getByRole("checkbox", { name: t("understand") }).check();
  await finish.click();
  await expect(page.getByRole("heading", { name: t("movedTitle") })).toBeVisible();
  expect((await world(page)).signed).toEqual(["K", "K"]);
});

test("every step up to the last says what does not work yet, and money left behind stops the move with its reason", async ({ page }) => {
  for (const stage of ["none", "linked", "signer_added"] as const) {
    await open(page, { stage });
    await expect(page.getByText(t("notYetText"))).toBeVisible();
  }
  for (const issue of ["savings", "arisan", "old_campaign"] as const) {
    await open(page, { stage: "signer_added", master: master(), answers: { "master-prepare": { ok: false, issue } } });
    await page.getByRole("checkbox").check();
    await expect(page.getByRole("alert")).toHaveText(t(issue));
    await expect(page.getByRole("button", { name: t("finish") })).toBeDisabled();
    expect((await world(page)).signed).toEqual([]);
  }
  // An order in a local currency is over in a moment, so trying again stays possible.
  await open(page, { stage: "signer_added", master: master(), answers: { "master-prepare": { ok: false, issue: "local_order" } } });
  await page.getByRole("checkbox").check();
  await expect(page.getByRole("alert")).toHaveText(t("local_order"));
  await expect(page.getByRole("button", { name: t("finish") })).toBeEnabled();
});

test("a linked passkey whose next step was lost goes on without a second prompt", async ({ page }) => {
  await open(page, { stage: "linked", next: { signer: "signer_added" } });
  await page.getByRole("button", { name: t("linkContinue") }).click();
  await expect(current(page)).toContainText(t("step3"));
  expect((await world(page)).signed).toEqual([]);
});

test("the last step signs nothing but Salapi's key off on this wallet", async ({ page }) => {
  for (const wrong of [master({ homeDomain: "x.test" }), master({ masterWeight: 1 }), { ...master(), source: "GOTHER" }, { ...master(), operations: [...master().operations, ...master().operations] }]) {
    await open(page, { stage: "signer_added", master: wrong });
    await page.getByRole("checkbox").check();
    await page.getByRole("button", { name: t("finish") }).click();
    await expect(page.getByRole("alert")).toHaveText(t("mismatch"));
    expect((await world(page)).signed).toEqual([]);
  }
});

test("before the last step the move can be stopped, also by an account no longer on the list", async ({ page }) => {
  await open(page, { stage: "signer_added", allowed: false, next: { undo: "none" } });
  await expect(page.getByRole("alert")).toHaveText(t("not_allowed"));
  await page.getByRole("button", { name: t("undo") }).click();
  await expect(page.getByRole("button", { name: t("undo") })).toHaveCount(0);
  await open(page, { stage: "linked", next: { undo: "none" } });
  await page.getByRole("button", { name: t("undo") }).click();
  await expect(current(page)).toContainText(t("step1"));
  await expect(page.getByRole("status")).toHaveText(t("undone"));
});

const approvePage = screenModules(["components/passkey-wallet/ApprovePayment"], {
  "@stellar/stellar-sdk/base": `{ Networks: { TESTNET: 'testnet' }, TransactionBuilder: { fromXDR: xdr => ({ source: '${WALLET}', xdr, hash: () => new Uint8Array(32) }) } }`,
  "lib/passkey-review": "{ shortAddress: text => text, describeTransaction: transaction => ({ title: { key: 'doSend', vars: { amount: transaction.xdr } }, rows: [] }) }",
  "lib/passkey-sign": `{ PasskeyProblem: window.Problem ??= class extends Error { constructor(issue) { super(issue); this.issue = issue; } },
    hexOf: () => 'hash', signWithPasskey: async () => 'signature' }`,
});
test("the approval window that is still open always shows the newest review, and approves that one", async ({ page, context }) => {
  const approved: string[] = [];
  await context.route("**/*", route => route.abort());
  await context.route("http://app.test/", route => route.fulfill({ contentType: "text/html", body: "<title>Salapi</title>" }));
  await context.route("http://wallet.test/**", route => {
    const { pathname, searchParams } = new URL(route.request().url()), id = searchParams.get("id");
    if (pathname === "/page.js") return route.fulfill({ contentType: "text/javascript", body: `window.ask = window.fetch;
      ${approvePage}
      window.fetch = (url, init) => window.ask('/api' + new URL(url).search, init);
      require('react-dom/client').createRoot(document.getElementById('root')).render(require('react').createElement(require('@/components/passkey-wallet/ApprovePayment').default, { locale: 'en', contracts: {} }));` });
    if (pathname !== "/api") return route.fulfill({ contentType: "text/html", body: "<div id='root'></div><script src='/page.js'></script>" });
    if (route.request().method() === "POST") { approved.push((route.request().postDataJSON() as { id: string }).id); return route.fulfill({ json: { ok: true } }); }
    return route.fulfill({ json: id === "expired" ? { ok: false, issue: "review_gone" } : { ok: true, review: { id, walletAddress: WALLET, transactionXdr: `for ${id}`, secondsLeft: 100, signer: "K", subOrgId: "org", signed: false } } });
  });
  await page.goto("http://app.test/");
  // As lib/passkey-approval.ts opens it: one named window, sent on to the next review by its #id alone.
  const tap = (id: string) => page.evaluate(id => { window.open(`http://wallet.test/sign#${id}`, "salapi-passkey", "popup=yes,width=440,height=760"); }, id);
  const [popup] = await Promise.all([page.waitForEvent("popup"), tap("expired")]);
  await expect(popup.getByRole("alert")).toHaveText(t("review_gone"));
  await tap("first");
  await expect(popup.getByText(t("doSend", { amount: "for first" }))).toBeVisible();
  await tap("second");
  await expect(popup.getByText(t("doSend", { amount: "for second" }))).toBeVisible();
  await expect(popup.getByText(t("doSend", { amount: "for first" }))).toHaveCount(0);
  expect(context.pages()).toHaveLength(2);
  await popup.getByRole("button", { name: t("approve"), exact: true }).click();
  await expect.poll(() => approved).toEqual(["second"]);
});

const security = screenModules(["components/screens/SecurityScreen"], {
  "components/I18nProvider": "{ useT: () => ({ locale: 'en', t: key => key }) }", "components/WebView": "{ useWebView: () => false }",
  "components/web/WebSettings": "{ __esModule: true, default: () => null, webSettingsStyles: {} }",
  "components/useAccountPhoto": "{ useAccountPhoto: () => ({ status: 'ready', profile: { ownerId: 'owner' } }) }",
  "lib/local-preview": "{ isLocalPreview: false }", "lib/supabase/env": "{ supabaseConfigured: () => true }", "lib/ui/useGoBack": "{ useGoBack: () => () => {} }",
  "lib/passkey-wallet": "{ passkeyWalletsConfigured: () => true }", "lib/passkey-approval": "{ passkeyPageHref: () => '#wallet' }",
});
test("Security offers the move only while its page answers, and says so when one is underway", async ({ page }) => {
  const k = passkeyAppCopy("en"), away = k("rowAway");
  for (const [status, sub, opens] of [
    [{ allowed: true, custody: "server", stage: "none", reachable: true }, k("rowMove"), true],
    [{ allowed: true, custody: "server", stage: "none", reachable: false }, null, false],
    [{ allowed: false, custody: "server", stage: "none", reachable: true }, null, false],
    [{ allowed: true, custody: "server", stage: "signer_added", reachable: true }, k("rowFinish"), true],
    [{ allowed: true, custody: "server", stage: "signer_added", reachable: false }, away, false],
    [{ allowed: true, custody: "turnkey", stage: "done", reachable: true }, k("rowDone"), true],
  ] as const) {
    await page.route("http://security.test/**", route => route.fulfill({ contentType: "text/html", body: "<div id='root'></div>" }));
    await page.goto("http://security.test/");
    await page.addScriptTag({ content: `${security}
      window.fetch = async () => { window.answered = true; return { ok: true, json: async () => (${JSON.stringify({ ok: true, ...status })}) }; };
      require('react-dom/client').createRoot(document.getElementById('root')).render(require('react').createElement(require('@/components/screens/SecurityScreen').default));` });
    await page.waitForFunction(() => (window as unknown as { answered?: boolean }).answered);
    await expect(page.getByText(k("rowTitle"))).toHaveCount(sub ? 1 : 0);
    if (sub) await expect(page.getByText(sub)).toBeVisible();
    await expect(page.getByRole("button", { name: k("rowTitle") })).toHaveCount(opens ? 1 : 0);
  }
});
