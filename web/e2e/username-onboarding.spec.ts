import { test, expect, type Page } from "@playwright/test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { screenModules } from "./screen-modules";

// The actual optional `/username` screen (source `Username06.tsx`) + React effects in an isolated browser.
// Auth/server boundaries are fixtures, not Gmail signup or on-chain evidence.
// No credential, network, registration, wallet or database mutation is used.
const owner = "00000000-0000-4000-8000-000000000001";
const other = "00000000-0000-4000-8000-000000000002";
const address = "GCUBT6T7SMQKJE5L2TJLUQQPSBBU5GVHALGLWWECEJUIV2YFFCSXGHY7";
/** Everything else the screen imports is the real module (screen-modules.ts). */
const modules = screenModules(["components/UsernameOnboarding"], {
  "next/navigation": "{ usePathname: () => fixture.path, useSearchParams: () => new URLSearchParams(), useRouter: () => ({ replace(path) { fixture.replacements.push(path); } }) }",
  "app/username-onboarding-actions": "{ completeUsername() { throw Error('No registration in a read-only fixture'); } }",
  "app/username/actions": "{ async checkUsernameAvailability() { return 'available'; } }",
  "app/actions": "{ checkSubmittedTransaction() { throw Error('No transaction in this fixture'); } }",
  "lib/supabase/env": "{ supabaseConfigured: () => true }",
  "lib/supabase/client": `{ createSupabaseBrowser: () => ({auth: { onAuthStateChange(cb) {
    fixture.mounts++;
    auth = cb;
    queueMicrotask(() => cb('INITIAL_SESSION', {user: {id: fixture.owner, is_anonymous: false}}));
    return {data: {subscription: {unsubscribe() {}}}};
  } }}) }`,
  "lib/entry-toast": "{ showToast(text) { fixture.toasts.push(text); } }",
  "lib/ui/useGoBack": "{ useGoBack: () => () => { fixture.backs++; } }",
  "lib/ui/username-ask": "{ noteUsernameAsked() { fixture.asked = (fixture.asked ?? 0) + 1; } }",
  "lib/analytics": "{ track(event) { fixture.tracked.push(event); } }",
  "components/I18nProvider": "{ useT: () => ({ locale: 'en' }) }",
  // The web version (only with its cookie on a computer) is never drawn here.
  "components/WebView": "{ useWebLayoutShown: () => false }",
  "components/web/WebEntryCard": "{ __esModule: true, default: () => null }",
});
const styles = readFileSync(join(process.cwd(), "components/screens/EntryFlow.module.css"), "utf8");

async function mount(page: Page, width = 390) {
  await page.setViewportSize({ width, height: 844 });
  await page.setContent(`<style>${styles}</style><main><h1>Salapi account</h1><p>Home and Vaults remain visible while verifying.</p></main><div id="fixture-root"></div><div id="phone-layer"></div>`);
  await page.addScriptTag({ content: `${modules}
    const fixture = window.fixture = { path: '/username', owner: '${owner}', reads: [], flashes: 0, mounts: 0, replacements: [], toasts: [], backs: 0, tracked: [] };
    let auth;
    window.fetch = (url, options) => new Promise(resolve => fixture.reads.push({
      owner: options.headers['X-Salapi-Owner'],
      resolve: value => resolve({ok: true, json: async () => value}),
    }));
    const React = require('react');
    const Component = require('@/components/UsernameOnboarding').default;
    const root = require('react-dom/client').createRoot(document.getElementById('fixture-root'));
    fixture.render = () => require('react-dom').flushSync(() => root.render(React.createElement(Component)));
    fixture.navigate = path => {fixture.path = path; fixture.render();};
    fixture.auth = owner => {fixture.owner = owner; auth(owner ? 'SIGNED_IN' : 'SIGNED_OUT', owner ? {user: {id: owner, is_anonymous: false}} : null);};
    fixture.remount = () => {require('react-dom').flushSync(() => root.render(null)); setTimeout(fixture.render, 0);};
    // A flash is the editable claim field showing before the registry has confirmed the name is missing.
    new MutationObserver(() => {const field = document.querySelector('#username'); if (field && !field.readOnly) fixture.flashes++;}).observe(document.body, {childList: true, subtree: true, attributes: true});
    fixture.render();
  ` });
  await expect.poll(() => page.evaluate(() => (window as unknown as { fixture: { reads: unknown[] } }).fixture.reads.length)).toBe(1);
}

async function resolveRead(page: Page, index: number, status: "ready" | "required" | "unavailable", ownerId = owner) {
  await page.evaluate(({ index, status, ownerId, address }) => {
    const fixture = (window as unknown as { fixture: { reads: { resolve(value: unknown): void }[] } }).fixture;
    fixture.reads[index].resolve(status === "unavailable" ? { status } : { status, ownerId, address, ...(status === "ready" ? { handle: "fixture_user" } : {}) });
  }, { index, status, ownerId, address });
}

test("slow verification and remounts never flash the claim field for an existing user", async ({ page }) => {
  const errors: string[] = []; page.on("pageerror", error => errors.push(error.message));
  await mount(page);
  await expect(page.getByRole("heading", { name: "Salapi account" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Choose a username" })).toBeVisible();
  await expect(page.getByText("Checking your account…")).toBeVisible();
  await expect(page.getByLabel("Username", { exact: true })).toHaveCount(0);
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await resolveRead(page, 0, "ready");
  await expect(page.getByLabel("Username", { exact: true })).toHaveValue("fixture_user");
  await expect(page.getByLabel("Username", { exact: true })).toHaveAttribute("readonly", "");
  await expect(page.getByText("@fixture_user is your username.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Claim" })).toBeDisabled();
  await page.evaluate(() => (window as unknown as { fixture: { remount(): void } }).fixture.remount());
  await expect.poll(() => page.evaluate(() => (window as unknown as { fixture: { mounts: number } }).fixture.mounts)).toBe(2);
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect.poll(() => page.evaluate(() => {
    const f = (window as unknown as { fixture: { reads: unknown[]; flashes: number; toasts: string[]; replacements: string[] } }).fixture;
    return { reads: f.reads.length, flashes: f.flashes, toasts: f.toasts, replacements: f.replacements };
  })).toEqual({ reads: 1, flashes: 0, toasts: [], replacements: [] });
  // An existing username is not a new sign-up: no conversion is sent.
  expect(await page.evaluate(() => (window as unknown as { fixture: { tracked: string[] } }).fixture.tracked)).toEqual([]);
  expect(errors).toEqual([]);
});

test("remounting during a slow owner read deduplicates the request without flashing the claim field", async ({ page }) => {
  await mount(page);
  await page.evaluate(() => (window as unknown as { fixture: { remount(): void } }).fixture.remount());
  await expect.poll(() => page.evaluate(() => (window as unknown as { fixture: { mounts: number } }).fixture.mounts)).toBe(2);
  await expect(page.getByLabel("Username", { exact: true })).toHaveCount(0);
  await resolveRead(page, 0, "ready");
  await expect.poll(() => page.evaluate(() => {
    const f = (window as unknown as { fixture: { reads: unknown[]; flashes: number } }).fixture;
    return { reads: f.reads.length, flashes: f.flashes };
  })).toEqual({ reads: 1, flashes: 0 });
});

test("a confirmed missing username offers the optional claim screen, never a blocking dialog", async ({ page }) => {
  await mount(page, 320); await expect(page.getByLabel("Username", { exact: true })).toHaveCount(0);
  await resolveRead(page, 0, "required");
  const field = page.getByLabel("Username", { exact: true });
  await expect(field).toBeEditable();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(page.getByText("People send you money by this name. You can't change your username after you claim it.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Back" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Claim" })).toBeDisabled();
  // Nothing traps the person: Escape leaves the page as it is, and the rest of the app stays reachable.
  await page.keyboard.press("Escape"); await expect(page.getByRole("heading", { name: "Salapi account" })).toBeVisible();
  await page.getByRole("button", { name: "Back" }).click();
  await expect.poll(() => page.evaluate(() => (window as unknown as { fixture: { backs: number } }).fixture.backs)).toBe(1);
  // At 320 px the pinned Claim button and the field both fit the width.
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);
});

test("a typed name is checked on the registry before Claim is offered", async ({ page }) => {
  await mount(page); await resolveRead(page, 0, "required");
  const field = page.getByLabel("Username", { exact: true });
  await field.fill("ab");
  await expect(page.getByText("3 to 32 letters, numbers or underscores.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Claim" })).toBeDisabled();
  await field.fill("Fixture-Name");
  await expect(page.getByText("Use 3–32 letters, numbers or underscores.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Claim" })).toBeDisabled();
  await field.fill("@New_Name");
  await expect(page.getByText("@new_name is available")).toBeVisible();
  await expect(page.getByRole("button", { name: "Claim" })).toBeEnabled();
});

test("an unavailable verification shows neutral recovery instead of a false claim", async ({ page }) => {
  await mount(page); await resolveRead(page, 0, "unavailable");
  await expect(page.getByText("We could not verify your username. Your existing name has not been changed.")).toBeVisible();
  await expect(page.getByLabel("Username", { exact: true })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Check again" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Claim" })).toBeDisabled();
});

test("an account switch cannot reuse the previous owner's verified ready state", async ({ page }) => {
  await mount(page); await resolveRead(page, 0, "ready");
  await expect(page.getByLabel("Username", { exact: true })).toHaveValue("fixture_user");
  await page.evaluate(other => (window as unknown as { fixture: { auth(id: string): void } }).fixture.auth(other), other);
  await expect.poll(() => page.evaluate(() => (window as unknown as { fixture: { reads: unknown[] } }).fixture.reads.length)).toBe(2);
  await expect(page.getByLabel("Username", { exact: true })).toHaveCount(0);
  await expect(page.getByText("@fixture_user is your username.")).toHaveCount(0);
  await resolveRead(page, 1, "required", other);
  await expect(page.getByLabel("Username", { exact: true })).toBeEditable();
  await expect(page.getByLabel("Username", { exact: true })).toHaveValue("");
});

// Home's popup (components/UsernameHomeSheet.tsx with UsernameAtWork.tsx), in the same isolated browser.
const popupModules = screenModules(["components/UsernameHomeSheet"], {
  "app/username-onboarding-actions": "{ completeUsername: (owner, name) => new Promise(resolve => fixture.claims.push({ owner, name, resolve })) }",
  "app/username/actions": "{ async checkUsernameAvailability(name) { return name === 'maria' ? 'taken' : 'available'; } }",
  "app/actions": "{ checkSubmittedTransaction() { throw Error('No transaction in this fixture'); } }",
  "lib/supabase/env": "{ supabaseConfigured: () => true }",
  "lib/supabase/client": `{ createSupabaseBrowser: () => ({auth: { onAuthStateChange(cb) {
    queueMicrotask(() => cb('INITIAL_SESSION', {user: {id: '${owner}', is_anonymous: false}})); return {data: {subscription: {unsubscribe() {}}}};
  } }}) }`,
  "lib/entry-toast": "{ showToast(text) { fixture.toasts.push(text); } }",
  "lib/ui/useGoBack": "{ useGoBack: () => () => {} }",
  "lib/ui/private-cache": "{ PRIVATE_KEYS: {}, writeCached(owner, key, value) { fixture.kept.push(value); }, invalidateCached() {}, invalidateMoneyReads() {} }",
  "lib/analytics": "{ track() {} }",
  "components/I18nProvider": "{ useT: () => ({ locale: 'en' }) }",
  "components/WebView": "{ useWebLayoutShown: () => false }",
  "components/web/WebEntryCard": "{ __esModule: true, default: () => null }",
});
const popupStyles = ["screens/EntryFlow", "cause/CauseSource", "UsernameAtWork"].map(name => readFileSync(join(process.cwd(), `components/${name}.module.css`), "utf8")).join("\n");
type PopupFixture = { claims: { owner: string; name: string; resolve(value: unknown): void }[]; toasts: string[]; kept: unknown[]; closed: number };
const fixtureOf = (page: Page) => page.evaluate(() => { const f = (window as unknown as { fixture: PopupFixture }).fixture;
  return { claims: f.claims.map(claim => claim.name), toasts: f.toasts, kept: f.kept, closed: f.closed }; });

for (const reducedMotion of ["no-preference", "reduce"] as const) test(`Home's popup says the name is yours only once it is, with the claim's own transaction (motion: ${reducedMotion})`, async ({ page }) => {
  const errors: string[] = []; page.on("pageerror", error => errors.push(error.message));
  await page.emulateMedia({ reducedMotion }); await page.setViewportSize({ width: 360, height: 740 });
  await page.setContent(`<style>${popupStyles}</style><div id="fixture-root"></div><div id="phone-layer" style="position:fixed;inset:0"></div>`);
  await page.addScriptTag({ content: `${popupModules}
    const fixture = window.fixture = { claims: [], toasts: [], kept: [], closed: 0 };
    const React = require('react'); const Sheet = require('@/components/UsernameHomeSheet').default;
    function Home() { const [open, setOpen] = React.useState(true); return React.createElement(Sheet, { open, owner: '${owner}', onClose() { fixture.closed++; setOpen(false); } }); }
    require('react-dom/client').createRoot(document.getElementById('fixture-root')).render(React.createElement(Home));` });
  const dialog = page.getByRole("dialog", { name: "Choose your username" }), field = page.getByLabel("Username", { exact: true }), claim = page.getByRole("button", { name: "Claim" });
  await expect(field).toBeEditable(); await expect(claim).toBeDisabled();
  await expect(dialog.getByText("You can't change it after you claim it.")).toBeVisible();
  // The three places are an example, and follow the field.
  const example = page.getByRole("region", { name: "Example" });
  await expect(example.getByText("To @yourname")).toBeVisible();
  await field.fill("maria"); await expect(dialog.getByText("Taken. Try another.")).toBeVisible(); await expect(claim).toBeDisabled();
  await field.fill("Juan_1"); await expect(dialog.getByText("Available")).toBeVisible();
  await expect(example.getByText("To @juan_1")).toBeVisible(); await expect(example.getByText("salapi.app/organizer/juan_1")).toBeVisible();
  await field.press("Enter");
  // While it is sent: no success, no link, and no way to close over the answer.
  await expect(page.getByRole("button", { name: "Claiming…" })).toBeVisible(); await expect(page.getByRole("button", { name: "Not now" })).toBeDisabled();
  await page.keyboard.press("Escape"); await expect(dialog.getByRole("link")).toHaveCount(0); await expect(dialog.getByText("is yours")).toHaveCount(0);
  const hash = "0123456789abcdef".repeat(4);
  await page.evaluate(({ owner, hash }) => (window as unknown as { fixture: PopupFixture }).fixture.claims[0].resolve({ ok: true, ownerId: owner, handle: "juan_1", hash }), { owner, hash });
  await expect(dialog.getByRole("heading", { name: "@juan_1 is yours" })).toBeFocused();
  for (const words of ["No wallet address to copy or share.", "Show your name, or stay anonymous.", "One link to your profile and your causes."]) await expect(example.getByText(words)).toBeVisible();
  const link = dialog.getByRole("link", { name: "View on Stellar Expert" });
  await expect(link).toHaveAttribute("href", `https://stellar.expert/explorer/testnet/tx/${hash}`); await expect(link).toHaveAttribute("target", "_blank");
  // Neither way does Tab leave the popup from the result.
  await page.keyboard.press("Shift+Tab"); await expect(page.getByRole("button", { name: "Done" })).toBeFocused();
  await page.keyboard.press("Shift+Tab"); await expect(link).toBeFocused(); await page.keyboard.press("Tab");
  await expect(page.getByRole("button", { name: "Done" })).toBeFocused();
  // Nothing moves with reduced motion: every step is there at once.
  if (reducedMotion === "reduce") expect(await dialog.evaluate(element => element.getAnimations({ subtree: true }).filter(animation => /up|open|lit|stamp|run|pay|ring|draw/.test((animation as CSSAnimation).animationName ?? "") && !/sheet/.test((animation as CSSAnimation).animationName ?? "")).length)).toBe(0);
  expect(await fixtureOf(page)).toEqual({ claims: ["juan_1"], toasts: [], kept: [{ ownerId: owner, handle: "juan_1" }], closed: 0 });
  await page.keyboard.press("Enter"); await expect(dialog).toHaveCount(0); expect((await fixtureOf(page)).closed).toBe(1);
  expect(errors).toEqual([]);
});
