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
/** A page opened by its address, from when all of it is in place. What streams in behind a loading frame can still wait beside that
 *  frame just after `load`, hidden and without a size: a count then finds both, and a measure finds the wrong one or 0. */
export const streamedIn = (page: Page) => page.waitForFunction(() => !document.querySelector("[hidden][id^=\"S:\"]"));
/** Opens Donate by its address, until React has it. Its code is a download of its own, so after `load` the form can be drawn by the
 *  server and not live yet: a tap on it then does nothing. */
export async function openDonate(page: Page, path: string) {
  await page.goto(path);
  await streamedIn(page);
  await page.waitForFunction(() => !document.querySelector("[data-testid=donate-loading]")
    && Object.keys([...document.querySelectorAll("#app-content button")].at(-1) ?? {}).some(key => key.startsWith("__reactProps")));
}
/** An iPhone's Back with a sheet open (lib/ui/useBackCloses.ts), from when the sheet stands on its history entry: just after the page
 *  has loaded that is a moment after it is seen, sooner than a person can press. */
export async function sheetBack(page: Page) {
  await page.waitForFunction(() => (history.state as { __salapiNavigation?: { sheets?: number } } | null)?.__salapiNavigation?.sheets);
  await page.evaluate(() => history.back());
}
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
