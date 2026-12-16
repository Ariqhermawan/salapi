import type { Locator, Page } from "@playwright/test";

/**
 * A balance line whose figure rolls (MoneyLine, components/ui/MoneyFlow.tsx), read as it is heard: its words, with the
 * figure's accessible name in its place. The figure's shadow DOM holds 0-9 for every digit that can roll, so the text
 * Playwright gathers is not the line. `figure` is that accessible name ("$25.00").
 */
export function moneyLine(scope: Page | Locator, figure: string) {
  const line = scope.getByRole("img", { name: figure, exact: true }).locator("..");
  return () => line.evaluate(node => [...node.childNodes].map(child =>
    child instanceof Element && child.localName === "number-flow-react" ? child.getAttribute("aria-label") ?? "" : child.textContent ?? "").join(""));
}
