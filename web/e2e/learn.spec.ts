import { test, expect } from "@playwright/test";
import { LOCALE_COOKIE } from "../lib/i18n/config";
import { legalUpdatedLine } from "../lib/i18n/legal";

const translations = [
  { locale: "en", title: "How Salapi works", link: "Browse causes", ratings: "three different donors rate it" },
  { locale: "tl", title: "Paano ito gumagana", link: "Tingnan ang mga cause", ratings: "tatlong magkakaibang donor" },
  { locale: "id", title: "Cara kerja Salapi", link: "Lihat galang dana", ratings: "tiga donatur berbeda" },
  { locale: "vi", title: "Cách Salapi hoạt động", link: "Xem các mục đích gây quỹ", ratings: "ba người quyên góp khác nhau" },
];

test.beforeEach(({ baseURL }) => {
  test.skip(!["localhost", "127.0.0.1", "[::1]"].includes(new URL(baseURL!).hostname),
    "Learn browser cases run against the isolated local build");
});

test("Learn follows the prototype accordion and teaches Cause v2 in all supported locales", async ({ page, context, baseURL }) => {
  for (const { locale, title, link, ratings } of translations) {
    await context.addCookies([{ name: LOCALE_COOKIE, value: locale, url: new URL(baseURL!).origin }]);
    await page.addInitScript(value => localStorage.setItem("salapi_locale", value), locale);
    await page.goto("/learn");
    const main = page.locator("#app-content");
    await expect(main.getByRole("heading", { level: 1, name: title, exact: true })).toBeVisible();
    // The Disaster Vault's own guide is left out while it is hidden (24 Dec 2026).
    await expect(main.locator("details")).toHaveCount(7);
    await expect(main.locator("details").first()).toHaveAttribute("open", "");
    await expect(main.locator("details").first()).toContainText(ratings);
    await main.locator("details").first().getByRole("link", { name: link, exact: true }).click();
    await expect(page).toHaveURL(/\/causes$/);
  }

  await context.addCookies([{ name: LOCALE_COOKIE, value: "en", url: new URL(baseURL!).origin }]);
  await page.addInitScript(() => localStorage.setItem("salapi_locale", "en"));
  await page.goto("/learn");
  const main = page.locator("#app-content");
  // The D4 approver model is gone from the help screen.
  await expect(main.getByText(/three approvers|creator share|Two of three wallets/i)).toHaveCount(0);
  await expect(main.locator("details").first()).toContainText("Salapi's fee of 2% and the organizer fee of 0–5%");
  await expect(main.getByText(/Vault/)).toHaveCount(0);
  await main.locator("details").nth(1).locator("summary").click();
  await expect(main.locator("details").nth(1)).toContainText("How will Smart Savings work?");
  await expect(main.locator("details").nth(1).getByRole("link")).toHaveCount(0);
  // Arisan is closed: Learn no longer teaches it (22 Dec 2026).
  await expect(main.getByText(/Arisan/)).toHaveCount(0);
  // Tester feedback 19 Dec 2026 (C38, C41): USDC, too few ratings, refunds and Organizer activity.
  await main.locator("details").nth(3).locator("summary").click();
  await expect(main.locator("details").nth(3)).toContainText("Circle's Testnet USDC and has no real value");
  await main.locator("details").nth(5).locator("summary").click();
  await expect(main.locator("details").nth(5)).toContainText("each donor claims their own");
  await expect(main.getByRole("link", { name: "Terms", exact: true })).toHaveAttribute("href", "/terms");
  await expect(main.getByRole("link", { name: "Privacy", exact: true })).toHaveAttribute("href", "/privacy");
});

// The USDC FAQ (draft of 20 Dec 2026, cleared for the Help center): nine questions in every locale, opened from What is USDC?
const usdcFaq = [
  { locale: "en", title: "USDC questions", fee: "Salapi's $0.25 fee comes out of that amount", risk: "Circle, the issuer of USDC, can freeze the USDC at a given address." },
  { locale: "tl", title: "Mga tanong sa USDC", fee: "Kinukuha sa halagang iyon ang $0.25 na fee ng Salapi", risk: "Puwedeng i-freeze ng Circle, ang issuer ng USDC, ang USDC sa isang partikular na address." },
  { locale: "id", title: "Tanya jawab USDC", fee: "Biaya Salapi $0.25 dipotong dari jumlah itu", risk: "Circle, penerbit USDC, bisa membekukan USDC di alamat tertentu." },
  { locale: "vi", title: "Câu hỏi về USDC", fee: "Phí $0,25 của Salapi trừ vào số tiền đó", risk: "Circle, đơn vị phát hành USDC, có thể đóng băng USDC tại một địa chỉ nhất định." },
];

test("What is USDC? opens the USDC FAQ, nine questions in all supported locales, Back returns to Learn", async ({ page, context, baseURL }) => {
  for (const { locale, title, fee, risk } of usdcFaq) {
    await context.addCookies([{ name: LOCALE_COOKIE, value: locale, url: new URL(baseURL!).origin }]);
    await page.addInitScript(value => localStorage.setItem("salapi_locale", value), locale);
    await page.goto("/learn/usdc");
    const main = page.locator("#app-content");
    await expect(main.getByRole("heading", { level: 1, name: title, exact: true })).toBeVisible();
    await expect(main.locator("details")).toHaveCount(9);
    await main.locator("details").nth(3).locator("summary").click();
    await expect(main.locator("details").nth(3)).toContainText(fee);
    await main.locator("details").nth(5).locator("summary").click();
    await expect(main.locator("details").nth(5).locator("li")).toHaveCount(4);
    await expect(main.locator("details").nth(5).locator("li").first()).toHaveText(risk);
  }

  await context.addCookies([{ name: LOCALE_COOKIE, value: "en", url: new URL(baseURL!).origin }]);
  await page.addInitScript(() => localStorage.setItem("salapi_locale", "en"));
  await page.goto("/learn");
  const main = page.locator("#app-content");
  await main.locator("details").nth(3).locator("summary").click();
  await main.locator("details").nth(3).getByRole("link", { name: "More USDC questions", exact: true }).click();
  await expect(page).toHaveURL(/\/learn\/usdc$/);
  await expect(main.getByRole("heading", { level: 1, name: "USDC questions", exact: true })).toBeVisible();
  await main.locator("details").nth(2).locator("summary").click();
  await expect(main.locator("details").nth(2).getByRole("link", { name: "Receive", exact: true })).toHaveAttribute("href", "/receive");
  await main.getByRole("button", { name: "Back", exact: true }).click();
  await expect(page).toHaveURL(/\/learn$/);
});

test("unknown Learn topics return 404, and Terms state today's cause rules with the older ones and the draft notice", async ({ page }) => {
  const missing = await page.goto("/learn/not-a-real-topic");
  expect(missing?.status()).toBe(404);

  await page.goto("/terms");
  const main = page.locator("#app-content");
  await expect(main.getByRole("heading", { level: 1, name: "Terms", exact: true })).toBeVisible();
  await expect(main.getByRole("button", { name: "Back", exact: true })).toBeVisible();
  await expect(main.getByText(legalUpdatedLine("en", "terms"), { exact: true })).toBeVisible();
  await expect(main.getByText(/New causes run on Salapi's current cause contract/)).toBeVisible();
  // The one-time 100 Testnet USDC grant (PR-14): a server-added Circle trustline, and Circle can freeze USDC.
  await expect(main.getByText(/Salapi can add the Circle Testnet USDC trustline to your wallet and send it 100 Testnet USDC once/)).toBeVisible();
  await expect(main.getByText(/Circle, its issuer, can freeze any USDC balance/)).toBeVisible();
  await expect(main.getByText(/On causes created before 24 December 2026, Salapi's fee is 2%: half of that goes to Salapi's disaster aid fund/)).toBeVisible();
  await expect(main.getByText(/1% platform fee|1% for disaster relief/i)).toHaveCount(0);
  await expect(main.getByText(/Salapi no longer prepares new donations for legacy Cause v1/i)).toBeVisible();
  await expect(main.getByText(/Causes started before Cause v2 settle under their own original rules/i)).toBeVisible();
  await expect(main.getByText(/rolling 24-hour cap of 20% of the current balance/i)).toBeVisible();
  await expect(main.getByText(/Direct contributions to the fund, the v4 contract, are closed for now/i)).toBeVisible();
  await expect(main.getByText(/two distinct assigned partner wallets accept/i)).toBeVisible();
  await expect(main.getByText(/informational draft/i)).toBeVisible();
  await expect(main.getByText(/Two configured wallets must approve|creator share/i)).toHaveCount(0);
  await expect(main.getByText(/25%/i)).toHaveCount(0);

  await page.goto("/privacy");
  await expect(main.getByRole("heading", { level: 1, name: "Privacy", exact: true })).toBeVisible();
  await expect(main.getByText(/Salapi runs on the Stellar Testnet\. This policy describes the current Testnet app/)).toBeVisible();
  await expect(main.getByText(/You can delete your account in Profile, under Delete account, or at salapi\.app\/delete-account, unless you have launched a cause/)).toBeVisible();
  await expect(main.getByText(/email hallo@salapi\.app from the address you sign in with/)).toBeVisible();
  await expect(main.getByText(legalUpdatedLine("en", "privacy"), { exact: true })).toBeVisible();
  // Owner, 30 Dec 2026: the device keeps the latest activity for a week.
  await expect(main.getByText(/this device also keeps a copy of your latest activity, shown for up to 7 days; signing out removes it/)).toBeVisible();
  await expect(main.getByText(/What you gave Didit for a check, and its result, stay at Didit/)).toBeVisible();
  // Donor comments (17 Dec 2026): public with how the donor gave, never edited, kept after removal until the account goes.
  await expect(main.getByText(/you can post one comment for each confirmed donation of at least 1 USDC, right after giving or later on that cause's page/)).toBeVisible();
  // For you on Causes (14 Dec 2026): worked out on the device from the account's own gifts and follows, nothing kept.
  await expect(main.getByText(/your own confirmed donations and the organizers you follow to your device, which works out the order\. The order is not stored or shown to anyone else/)).toBeVisible();
  await expect(main.getByText(/a server-only record links your user ID and wallet address to that transaction, so it is sent only once/)).toBeVisible();
  // Google Play's account-deletion link: public, so a guest learns how to sign in or email instead.
  await page.goto("/delete-account");
  await expect(main.getByRole("heading", { level: 1, name: "Delete account", exact: true })).toBeVisible();
  await expect(main.getByText(/Any Testnet USDC left in it goes back to Salapi first/)).toBeVisible();
  await expect(main.getByRole("link", { name: "hallo@salapi.app" }).first()).toHaveAttribute("href", "mailto:hallo@salapi.app");
  await expect(main.getByRole("button", { name: "Sign in", exact: true })).toBeVisible();
});

test("Smart Savings Learn CTA opens the guest savings screen", async ({ page }) => {
  await page.goto("/learn/grow");
  const cta = page.getByRole("link", { name: /See Smart Savings/ });
  await expect(cta).toHaveAttribute("href", "/savings");
  await cta.click();
  await expect(page).toHaveURL(/\/savings$/);
  await expect(page.locator("#app-content").getByText("Smart Savings", { exact: true }).first()).toBeVisible();
});
