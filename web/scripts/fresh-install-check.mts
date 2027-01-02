// The last step of .github/workflows/fresh-install.yml: on an app and a Supabase set up as the README says, a new person signs
// in, saves two things, and finds them again on another device. Their wallet is a new Testnet account, as for anyone who signs up.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import nextEnv from "@next/env";
import { chromium } from "@playwright/test";
import { createClient } from "@supabase/supabase-js";

nextEnv.loadEnvConfig(process.cwd(), true, { info() {}, error() {} });
const url = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "";
// It makes an account, so never on a project that people use.
assert.equal(new URL(url).hostname, "127.0.0.1", "This check is only for a Supabase on this machine.");
const email = `${randomUUID()}@example.com`, password = randomUUID(), instagram = `fresh.${Date.now()}`;

// The app itself has no form for a new email account (people use Google), so Supabase makes it, as its dashboard does.
const signedUp = await createClient(url, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? "").auth.signUp({ email, password });
assert.ifError(signedUp.error);

const browser = await chromium.launch({ channel: "chrome" });
/** Signs in on a device that has never seen the app and opens Account details. */
async function newDevice() {
  const page = await (await browser.newContext({ baseURL: "http://localhost:3000", locale: "en-US", viewport: { width: 430, height: 900 }, isMobile: true, hasTouch: true })).newPage();
  page.setDefaultTimeout(90_000); // the development server builds each page when it is first opened
  page.on("console", message => { if (message.type() === "error") console.log("browser:", message.text().replace(/(eyJ|sb_)[\w.-]+/g, "[key]").slice(0, 300)); });
  await page.goto("/signin?email=1");
  await page.locator("input[name=email]").fill(email);
  await page.locator("input[name=password]").fill(password);
  await page.locator("form button[type=submit]").click();
  await page.waitForURL(to => to.pathname !== "/signin");
  assert.doesNotMatch(page.url(), /wallet\/setup/, "the wallet was not ready after signing in");
  await page.goto("/settings/account");
  const address = await page.getByRole("button", { name: "Copy wallet address" }).innerText();
  return { page, address: address.match(/G[A-Z2-7]{3}…[A-Z2-7]{4}/)?.[0] };
}

const first = await newDevice();
assert.ok(first.address, "Account details shows no wallet address");
// The answer to the sign-up question goes to a table that a migration made; the link goes to Supabase Auth.
await first.page.goto("/you/heard");
const next = first.page.getByRole("button", { name: "Continue" });
await next.waitFor();
await first.page.getByRole("radio", { name: /^Community/ }).click();
await next.click();
await first.page.waitForURL(to => to.pathname !== "/you/heard");
await first.page.goto("/settings/account");
await first.page.getByLabel("Instagram").fill(instagram);
await first.page.getByRole("button", { name: "Save" }).click();
await first.page.getByText("Saved.").waitFor();

// A new install has no causes: its list says so, which is not the same as a list that could not load.
await first.page.goto("/causes");
const failed = first.page.getByText("Causes could not load");
await first.page.getByText("No causes yet").or(failed).first().waitFor();
assert.equal(await failed.count(), 0, "the Causes list could not load");

const second = await newDevice();
assert.equal(second.address, first.address);
await second.page.waitForFunction(value => [...document.querySelectorAll("input")].some(input => input.value === value), instagram);
await second.page.getByText("Joined via").waitFor();
await second.page.getByText("Community", { exact: true }).waitFor();
await browser.close();
console.log("Signed up, signed in on two devices, opened the empty Causes list, and found the same wallet, link and sign-up answer on the second.");
