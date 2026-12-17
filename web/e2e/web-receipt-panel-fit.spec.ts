import { readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "@playwright/test";

// Owner's QA, 16 Dec 2026 (Loom, a 1536 × 709 window): on the web version's Activity, a Sent receipt opened in the right
// panel had its "Confirmed · Today, 15:05" pill half under the From card. The panel is a scrolling flex column, and the
// blue card (overflow: hidden) was the one part allowed to shrink, so a short panel took its room from the card.
//
// The panel needs a signed-in wallet with movements, which the CI server cannot give, so this draws the receipt panel's
// markup (fixtures/web-receipt-panel.html: a Sent USDC receipt as TransferActivityDetail draws it from a row, its class
// names prefixed by module) with the two real stylesheets, at the panel's size on each window (567 px tall at 709,
// 515 px at 657, 320 px wide).

const css = (path: string, prefix: string) => readFileSync(join(process.cwd(), path), "utf8")
  .replace(/:global\(([^)]*)\)/g, "$1").replace(/\.([a-zA-Z][\w-]*)/g, (_, name: string) => `.${prefix}${name}`);
const styles = `${css("components/screens/PrototypeDonationScreen.module.css", "d-")}\n${css("components/screens/TransferActivityDetail.module.css", "t-")}`;
const panel = readFileSync(join(process.cwd(), "e2e/fixtures/web-receipt-panel.html"), "utf8");

test.use({ isMobile: false, hasTouch: false });

for (const [width, height, room] of [[1536, 709, 567], [1366, 657, 515], [1707, 960, 818]] as const) {
  test(`web Activity receipt panel keeps the blue card whole above From at ${width} × ${height}`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.setContent(`<!doctype html><html data-view="web" data-theme="light"><head><style>body{margin:0;font:16px Arial}*{box-sizing:border-box}
      .sr-only{position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0)}${styles}</style></head>
      <body><aside style="display:flex;width:320px;height:${room}px">${panel}</aside></body></html>`);
    const at = await page.evaluate(() => {
      const box = (selector: string) => document.querySelector(selector)!.getBoundingClientRect();
      const hero = document.querySelector<HTMLElement>(".t-hero")!;
      return { heroRoom: hero.clientHeight, heroNeeds: hero.scrollHeight, hero: box(".t-hero").bottom, status: box(".t-status").bottom, from: box(".t-route").top };
    });
    expect(at.heroRoom, "the blue card is squeezed").toBeGreaterThanOrEqual(at.heroNeeds);
    expect(at.status, "the status pill runs past the blue card").toBeLessThanOrEqual(at.hero);
    expect(at.hero, "the blue card runs under From").toBeLessThanOrEqual(at.from);
  });
}
