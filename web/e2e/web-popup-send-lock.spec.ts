import { expect, test } from "@playwright/test";
import { FRAME_SENDING } from "../lib/web-view";

// The web popups (Quick donate, Vault Contribute) stay open while a gift is on its way, read from their donation frame
// with FRAME_SENDING. Two owner QA failures came from markup the rule did not expect, so this runs it in a real browser
// against each screen's shape, step by step (no server: the frames are written in place).
// - Cause (16 Dec 2026, 23:49 WIB): Confirm is unmounted in the same render that shows Sending (since K2 the Donate button).
// - Vault (16 Dec 2026, 22:42 WIB): Confirm sits in PinnedBar's portal, outside its Review screen.

const sending = (page: import("@playwright/test").Page) => page.evaluate(selector =>
  Boolean(document.querySelector("iframe")!.contentDocument!.querySelector(selector)), FRAME_SENDING);
const frame = (page: import("@playwright/test").Page, html: string) => page.evaluate(body => {
  document.querySelector("iframe")!.contentDocument!.body.innerHTML = body;
}, html);

test.beforeEach(async ({ page }) => {
  await page.setContent("<dialog open><iframe></iframe></dialog>");
});

test("Cause: Donate closes; the busy Donate, Sending and a tip on its way keep the popup open; Thank you closes", async ({ page }) => {
  const donate = (busy: boolean) => `<div data-solo="" data-pay=""><button type="button" data-testid="cause-v2-confirm-donation"${busy ? ' aria-busy="true"' : ""}>Donate</button></div>`;
  await frame(page, `<div data-testid="cause-v2-donate-amount"><h1>Donate</h1></div>${donate(false)}`);
  expect(await sending(page), "Donate, nothing sent").toBe(false);
  // K2: the one tap prepares and then confirms, so the popup stays from the press on (the passkey window included).
  await frame(page, `<div data-testid="cause-v2-donate-amount"></div>${donate(true)}`);
  expect(await sending(page), "the Donate press").toBe(true);
  await frame(page, '<div data-testid="cause-v2-donate-sending"><section role="status"><h1>Sending $2 to a cause</h1></section></div>');
  expect(await sending(page), "Sending, with Donate gone").toBe(true);
  // K1: the extra tip is its own payment after the donation; Thank you stays locked while it is on its way.
  await frame(page, '<div data-testid="cause-v2-donate-success"><h1>Thank you</h1><p data-testid="cause-v2-tip-status" data-state="sending" data-tip-sending="">Sending tip</p></div>');
  expect(await sending(page), "Thank you while the tip is on its way").toBe(true);
  await frame(page, '<div data-testid="cause-v2-donate-success"><h1>Thank you</h1><p data-testid="cause-v2-tip-status" data-state="sent">Tip sent</p></div>');
  expect(await sending(page), "Thank you").toBe(false);
  await frame(page, `<div data-testid="cause-v2-donate-amount"><p role="alert">Nothing was sent.</p></div>${donate(false)}`);
  expect(await sending(page), "an error back on Donate").toBe(false);
});

test("Vault: Review closes; the busy Confirm in PinnedBar's portal keeps it open; Thank you closes", async ({ page }) => {
  const review = '<main><div data-testid="vault-contribute-review"><h1>Review contribution</h1></div></main>';
  const dock = (busy: boolean) => `<div data-dock-layer=""><div data-dock=""><button type="button" data-testid="vault-contribute-confirm"${busy ? ' aria-busy="true"' : ""}>Confirm contribution</button></div></div>`;
  await frame(page, review + dock(false));
  expect(await sending(page), "Review, nothing sent").toBe(false);
  await frame(page, review + dock(true));
  expect(await sending(page), "busy Confirm outside the Review screen").toBe(true);
  await frame(page, '<main><div data-testid="vault-contribute-success"><h1>Thank you</h1></div></main>');
  expect(await sending(page), "Thank you").toBe(false);
});
