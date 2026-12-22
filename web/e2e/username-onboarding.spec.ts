import { test, expect, type Page } from "@playwright/test";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import ts from "typescript";

// The actual optional `/username` screen (source `Username06.tsx`) + React effects in an isolated browser.
// Auth/server boundaries are fixtures, not Gmail signup or on-chain evidence.
// No credential, network, registration, wallet or database mutation is used.
const fixtureRequire = createRequire(join(process.cwd(), "package.json"));
const owner = "00000000-0000-4000-8000-000000000001";
const other = "00000000-0000-4000-8000-000000000002";
const address = "GCUBT6T7SMQKJE5L2TJLUQQPSBBU5GVHALGLWWECEJUIV2YFFCSXGHY7";
const compile = (path: string) => ts.transpileModule(readFileSync(join(process.cwd(), "e2e", path), "utf8"), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true },
}).outputText;
const productionModule = (pkg: string, name: string) => readFileSync(join(dirname(fixtureRequire.resolve(`${pkg}/package.json`)), "cjs", name), "utf8");
const sources: Record<string, string> = {
  react: productionModule("react", "react.production.js"),
  "react/jsx-runtime": productionModule("react", "react-jsx-runtime.production.js"),
  "react-dom": productionModule("react-dom", "react-dom.production.js"),
  "react-dom/client": productionModule("react-dom", "react-dom-client.production.js"),
  scheduler: productionModule("scheduler", "scheduler.production.js"),
  "@/lib/username-onboarding": compile("../lib/username-onboarding.ts"),
  "@/lib/username-onboarding-client": compile("../lib/username-onboarding-client.ts"),
  "@/lib/i18n/username-onboarding": compile("../lib/i18n/username-onboarding.ts"),
  "@/lib/i18n/home-entry": compile("../lib/i18n/home-entry.ts"),
  "@/lib/ui/private-cache": compile("../lib/ui/private-cache.ts"),
  component: compile("../components/UsernameOnboarding.tsx"),
};
const styles = readFileSync(join(process.cwd(), "components/screens/EntryFlow.module.css"), "utf8");

async function mount(page: Page, width = 390) {
  await page.setViewportSize({ width, height: 844 });
  await page.setContent(`<style>${styles}</style><main><h1>Salapi account</h1><p>Home and Vaults remain visible while verifying.</p></main><div id="fixture-root"></div><div id="phone-layer"></div>`);
  await page.addScriptTag({ content: `
    const fixture = window.fixture = { path: '/username', owner: '${owner}', reads: [], flashes: 0, mounts: 0, replacements: [], toasts: [], backs: 0, tracked: [] };
    let auth;
    const cache = {};
    const modules = {${Object.entries(sources).map(([name, code]) => `${JSON.stringify(name)}: (module, exports, require) => { ${code}\n }`).join(",")}};
    const stubs = {
      'next/navigation': { usePathname: () => fixture.path, useSearchParams: () => new URLSearchParams(), useRouter: () => ({ replace(path) { fixture.replacements.push(path); } }) },
      '@remixicon/react': new Proxy({}, {get: () => () => null}),
      '@/app/username-onboarding-actions': { completeUsername() { throw Error('No registration in a read-only fixture'); } },
      '@/app/username/actions': { async checkUsernameAvailability() { return 'available'; } },
      '@/app/actions': { checkSubmittedTransaction() { throw Error('No transaction in this fixture'); } },
      '@/lib/supabase/env': { supabaseConfigured: () => true },
      '@/lib/local-preview': { isLocalPreview: false, PREVIEW_USERNAME_KEY: 'fixture-preview-username' },
      '@/lib/entry-toast': { showToast(text) { fixture.toasts.push(text); } },
      '@/lib/ui/useGoBack': { useGoBack: () => () => { fixture.backs++; } },
      '@/lib/ui/username-ask': { noteUsernameAsked() { fixture.asked = (fixture.asked ?? 0) + 1; } },
      '@/lib/analytics': { track(event) { fixture.tracked.push(event); } },
      '@/components/I18nProvider': { useT: () => ({ locale: 'en' }) },
      '@/components/WebView': { useWebLayoutShown: () => false },
      '@/components/web/WebEntryCard': { __esModule: true, default: () => null },
      './screens/EntryFlow.module.css': { __esModule: true, default: new Proxy({}, {get: (_, key) => key}) },
      '@/lib/supabase/client': { createSupabaseBrowser: () => ({auth: { onAuthStateChange(cb) {
        fixture.mounts++;
        auth = cb;
        queueMicrotask(() => cb('INITIAL_SESSION', {user: {id: fixture.owner, is_anonymous: false}}));
        return {data: {subscription: {unsubscribe() {}}}};
      } }}) },
    };
    function require(id) {
      if (id === './username-onboarding') id = '@/lib/username-onboarding';
      if (id in stubs) return stubs[id];
      if (cache[id]) return cache[id].exports;
      if (!modules[id]) throw Error('Unexpected fixture dependency: ' + id);
      const module = cache[id] = {exports: {}};
      modules[id](module, module.exports, require);
      return module.exports;
    }
    window.fetch = (url, options) => new Promise(resolve => fixture.reads.push({
      owner: options.headers['X-Salapi-Owner'],
      resolve: value => resolve({ok: true, json: async () => value}),
    }));
    const React = require('react');
    const Component = require('component').default;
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
