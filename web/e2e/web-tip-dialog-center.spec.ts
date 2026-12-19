import { readFileSync } from "node:fs";
import { expect, test } from "@playwright/test";

// K1 on the web (R9 web board): Quick donate's extra tip opens as a 440 px dialog in the middle of the window. On
// salapi.app (20 Dec 2026, 01:45 WIB) it opened in the top-left corner: Tailwind's preflight sets margin: 0 on every
// element, which takes a modal dialog's own centring margin. The CI server has no Supabase, so the popup draws its guest
// box and never the frame that asks for the tip: this runs the dialog's own CSS over the preflight in a real browser.

const preflight = readFileSync("node_modules/tailwindcss/preflight.css", "utf8");
const sheet = readFileSync("components/cause/DonateTipSheet.module.css", "utf8");

test.use({ isMobile: false, hasTouch: false });

for (const [width, height] of [[1600, 1000], [1366, 768]] as const) {
  test(`the web tip dialog sits in the middle of a ${width} × ${height} window`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await page.setContent(`<style>${preflight}</style><style>${sheet}</style><dialog class="dialog"><p style="height:360px">Tip</p></dialog>`);
    await page.evaluate(() => document.querySelector("dialog")!.showModal());
    const box = (await page.locator("dialog").boundingBox())!;
    expect(Math.round(box.width)).toBe(440);
    expect(Math.abs(box.x + box.width / 2 - width / 2), "centred across").toBeLessThanOrEqual(1);
    expect(Math.abs(box.y + box.height / 2 - height / 2), "centred down").toBeLessThanOrEqual(1);
  });
}
