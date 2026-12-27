import { expect, test } from "@playwright/test";
import { untilSettled } from "./helpers";

// 27 Dec 2026: two style rules of the shape `X:has(…) > *` made the browser restyle every element of the page for each element
// added anywhere, on every screen (a popup's first frame, a list's rows, a toast). A rule whose last part can match anything must
// not stand behind `:has`. See --sl-frame-parts in app/globals.css.
const SCREENS = [["phone", "/app"], ["phone", "/causes"], ["phone", "/learn"], ["web", "/app"], ["web", "/causes"]] as const;
for (const [view, path] of SCREENS) test(`${path} (${view}): an element added to the page restyles itself, not the page`, async ({ browser, baseURL }) => {
  const web = view === "web";
  const context = await browser.newContext({ baseURL, viewport: web ? { width: 1280, height: 800 } : { width: 390, height: 844 }, isMobile: !web, hasTouch: !web });
  await context.addCookies([["salapi_welcome", "1"], ...(web ? [["salapi_view", "web"]] : [])].map(([name, value]) => ({ name, value, url: baseURL! })));
  const page = await context.newPage();
  await page.goto(path);
  await untilSettled(page);
  const client = await context.newCDPSession(page), events: { name: string; ts: number; args?: { elementCount?: number } }[] = [];
  client.on("Tracing.dataCollected", ({ value }) => { events.push(...value as unknown as typeof events); });
  await client.send("Tracing.start", { categories: "devtools.timeline,blink.user_timing", transferMode: "ReportEvents" });
  const all = await page.evaluate(() => {
    const host = document.getElementById("phone-layer")!, node = document.createElement("div");
    void getComputedStyle(host).color;
    performance.mark("restyle-from");
    host.append(node);
    void getComputedStyle(node).color;
    performance.mark("restyle-to");
    node.remove();
    return document.body.querySelectorAll("*").length;
  });
  const over = new Promise(done => client.once("Tracing.tracingComplete", done));
  await client.send("Tracing.end");
  await over;
  const at = (name: string) => events.find(event => event.name === name)!.ts;
  const restyled = events.filter(event => event.name === "UpdateLayoutTree" && event.ts >= at("restyle-from") && event.ts <= at("restyle-to")).reduce((sum, event) => sum + (event.args?.elementCount ?? 0), 0);
  expect(restyled, `of the page's ${all} elements`).toBeLessThan(40);
  await context.close();
});
