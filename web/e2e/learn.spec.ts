import { test, expect } from "@playwright/test";

const translations = [
  { locale: "en", link: "Read donation guide", quorum: "Two of three wallets must approve the same document" },
  { locale: "tl", link: "Basahin ang donation guide", quorum: "Dalawa sa tatlong wallet ang mag-aapruba sa parehong dokumento" },
  { locale: "id", link: "Baca panduan donasi", quorum: "Dua dari tiga wallet harus menyetujui dokumen yang sama" },
  { locale: "vi", link: "Đọc hướng dẫn quyên góp", quorum: "Hai trong ba ví phải duyệt cùng tài liệu" },
];

test.beforeEach(({ baseURL }) => {
  test.skip(!["localhost", "127.0.0.1", "[::1]"].includes(new URL(baseURL!).hostname),
    "Learn browser cases run against the isolated local build");
});

test("Learn keeps the prototype accordion and opens the current donation guide in all supported locales", async ({ page }) => {
  await page.goto("/learn");
  await expect(page.locator("details")).toHaveCount(5);
  const language = page.getByRole("combobox");

  for (const { locale, link, quorum } of translations) {
    await language.selectOption(locale);
    await expect.poll(() => page.locator("html").getAttribute("lang")).toBe(locale);
    await page.locator("details").first().getByRole("button", { name: link, exact: true }).click();
    await expect(page).toHaveURL(/\/learn\/fund$/);
    await expect(page.locator("p").filter({ hasText: quorum }).first()).toBeVisible();
    await page.goto("/learn");
  }

  await expect(page.getByText(/at least three/i)).toHaveCount(0);
  await expect(page.getByText(/up to 25%/i)).toHaveCount(0);
  await language.selectOption("en");
  await expect.poll(() => page.locator("html").getAttribute("lang")).toBe("en");
  await page.locator("details").nth(1).locator("summary").click();
  await expect(page.getByText(/New Cause v2 donations include 1% of the amount entered for the current v4 Testnet pool/i)).toBeVisible();
  await expect(page.getByText(/Salapi no longer prepares new donations for legacy Cause v1/i)).toBeVisible();
  await expect(page.getByText(/two of three guardians approve an immutable proposal/i)).toBeVisible();
});

test("unknown Learn topics return 404, and guest Terms explain legacy D3 and v4 rules", async ({ page }) => {
  const missing = await page.goto("/learn/not-a-real-topic");
  expect(missing?.status()).toBe(404);

  await page.goto("/terms");
  await expect(page.getByText(/New Cause v2 donations include a 1% Vault fee in the amount entered/i)).toBeVisible();
  await expect(page.getByText(/Salapi no longer prepares new donations for legacy Cause v1/i)).toBeVisible();
  await expect(page.getByText(/rolling 24-hour cap of 20% of the current balance/i)).toBeVisible();
  await expect(page.getByText(/The original D3 Disaster Vault keeps its balance and settlement history/i)).toBeVisible();
  await expect(page.getByText(/two distinct assigned partner wallets accept/i)).toBeVisible();
  await expect(page.getByText(/informational draft/i)).toBeVisible();
  await expect(page.getByText(/25%/i)).toHaveCount(0);

  await page.goto("/docs#rules");
  await expect(page.getByText(/New Cause v2 donations include a 1% Vault fee in the entered total/i)).toBeVisible();
  await expect(page.getByText(/Two assigned, distinct Testnet partner wallets must accept first/i)).toBeVisible();
  await expect(page.getByText(/rolling 24-hour cap of 20% of the current balance/i)).toBeVisible();
});

test("Smart Savings Learn CTA opens the guest savings screen", async ({ page }) => {
  await page.goto("/learn/grow");
  const cta = page.getByRole("link", { name: /See Smart Savings/ });
  await expect(cta).toHaveAttribute("href", "/savings");
  await cta.click();
  await expect(page).toHaveURL(/\/savings$/);
  await expect(page.locator("#app-content").getByText("Smart Savings", { exact: true }).first()).toBeVisible();
});
