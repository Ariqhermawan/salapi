import type { FrameLocator, Locator, Page } from "@playwright/test";

/** A sheet (WalletSheet) from when a press in it counts: one that was on its way while the sheet opened approves nothing. */
export const readySheet = (page: Page) => page.locator("dialog[data-ready]");
/** The same for a bar whose button approves something (usePressGuard). */
export const readyBar = (page: Page) => page.locator("[data-ready]:not(dialog)");
/** One tap too many: the last button of a sheet, then at once the one under it, before the sheet is even gone. */
export const tapThrough = (last: Locator, under: string) => last.evaluate(async (button: HTMLElement, name) => {
  button.click();
  await new Promise(requestAnimationFrame);
  [...document.querySelectorAll<HTMLElement>("button")].filter(each => each.textContent === name && each !== button).at(-1)!.click();
}, under);
/** Donate, from when a press on it counts. */
export const readyDonate = (scope: Page | Locator | FrameLocator) => scope.locator("[data-ready] > [data-testid$='-confirm-donation']");

// Collect any console / page error that looks like a Content-Security-Policy
// violation. With the app's CSP (script/style 'unsafe-inline'), there should be
// ZERO — a non-empty list means the CSP is blocking a real asset/connection and
// the policy needs a missing origin added.
export function collectCspViolations(page: Page): string[] {
  const hits: string[] = [];
  const rx = /content security policy|refused to (load|execute|apply|connect|frame)/i;
  page.on("console", (m) => {
    if (m.type() === "error" && rx.test(m.text())) hits.push(m.text());
  });
  page.on("pageerror", (e) => {
    const s = String(e);
    if (rx.test(s)) hits.push(s);
  });
  return hits;
}
