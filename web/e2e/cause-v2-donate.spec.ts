import { readFileSync } from "node:fs";
import { expect, test } from "@playwright/test";
import { readyDonate } from "./helpers";

const local = (baseURL: string | undefined) => ["localhost", "127.0.0.1", "[::1]"].includes(new URL(baseURL!).hostname);

test("Cause v2 detail opens the donate flow from the pinned bar", async ({ page, baseURL }) => {
  test.skip(!local(baseURL), "The development-only Cause visual harness never targets a live deployment");
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/qa-cause-v1-detail?version=v2&donate=1");
  await expect(page.getByTestId("cause-v2-detail")).toBeVisible();
  await expect(page.getByTestId("cause-v2-donate")).toHaveAttribute("href", "/donate/v2-90001");
  await expect(page.getByRole("tab", { name: "Activity" })).toHaveAttribute("aria-selected", "true");
  await expect(page.getByText(/stroops/)).toHaveCount(0);
});

test("Cause v2 Donate validates the amount before anything is sent and keeps the field at 56px", async ({ page, baseURL }) => {
  test.skip(!local(baseURL), "The development-only Cause visual harness never targets a live deployment");
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/qa-cause-v1-detail?surface=donate&amount=0.5");
  const field = page.getByTestId("cause-v2-donation-amount");
  await expect(field).toHaveValue("0.5");
  await expect(field).toHaveAttribute("inputmode", "decimal");
  expect(await field.evaluate(element => getComputedStyle(element).fontSize)).toBe("56px");
  await expect(page.getByText("Enter $1 or more.")).toBeVisible();
  await expect(page.getByTestId("cause-v2-confirm-donation")).toBeDisabled();

  await page.getByRole("button", { name: "$5", exact: true }).click();
  await expect(field).toHaveValue("5");
  await expect(page.getByRole("button", { name: "$5", exact: true })).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByText("≈ 20.00 XLM")).toBeVisible();
  await expect(page).toHaveURL(/\/donate\/v2-90001\?amount=5$/);
});

// Owner, 5 Dec 2026: the amount only took a tap just left of its "0", and a blue box framed the digits on focus.
test("a tap anywhere on the amount row focuses it at 375px: typing 25 gives $25, with no focus box", async ({ page, baseURL }) => {
  test.skip(!local(baseURL), "The development-only Cause visual harness never targets a live deployment");
  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto("/qa-cause-v1-detail?surface=donate");
  const field = page.getByTestId("cause-v2-donation-amount");
  await expect(field).toHaveValue("");
  await expect(field).toHaveAttribute("placeholder", "0");
  await expect(field).toHaveAttribute("inputmode", "decimal");
  const row = page.locator("[data-amount-tap]").filter({ has: field });
  const box = (await row.boundingBox())!;
  const digits = (await field.boundingBox())!;
  // Well right of the "0", where the field itself is not.
  const x = Math.min(box.x + box.width - 8, digits.x + digits.width + 60);
  expect(x).toBeGreaterThan(digits.x + digits.width);
  await page.mouse.click(x, box.y + box.height / 2);
  await expect(field).toBeFocused();
  await page.keyboard.type("25");
  await expect(field).toHaveValue("25");
  await expect(page).toHaveURL(/\/donate\/v2-90001\?amount=25$/);
  expect(await field.evaluate(element => getComputedStyle(element).outlineStyle)).toBe("none");
  // A tap on the "$" also lands the caret at the end, so the next digit is appended.
  await field.blur();
  await page.getByText("$", { exact: true }).first().click();
  await expect(field).toBeFocused();
  await page.keyboard.type("0");
  await expect(field).toHaveValue("250");
  // The quick amounts still set the figure.
  await page.getByRole("button", { name: "$5", exact: true }).click();
  await expect(field).toHaveValue("5");
  // Typing over the whole amount replaces it, every time (the caret move never collapses a selection: "5" + "20" ≠ "520").
  for (let round = 0; round < 5; round++) {
    await field.fill("20");
    await expect(field).toHaveValue("20");
    await field.blur();
    await field.fill("5");
    await expect(field).toHaveValue("5");
    await field.blur();
  }
  // A tap shows no underline; a keyboard focus underlines the number (2px, primary), still with no box.
  await page.mouse.click(x, box.y + box.height / 2);
  await expect(field).toBeFocused();
  expect(await field.evaluate(element => getComputedStyle(element).boxShadow)).toBe("none");
  await field.blur();
  await page.keyboard.press("Shift");
  await field.focus();
  const keyboard = await field.evaluate(element => ({ shadow: getComputedStyle(element).boxShadow, outline: getComputedStyle(element).outlineStyle }));
  expect(keyboard.shadow).toMatch(/inset/);
  expect(keyboard.shadow).toMatch(/-2px/);
  expect(keyboard.outline).toBe("none");
});

test("a paused Cause v2 says why instead of showing a donation form", async ({ page, baseURL }) => {
  test.skip(!local(baseURL), "The development-only Cause visual harness never targets a live deployment");
  await page.goto("/qa-cause-v1-detail?surface=donate&paused=1");
  await expect(page.getByRole("heading", { name: "Donations are paused" })).toBeVisible();
  // View cause ends the flow on the cause (popping back to it when it is behind), so it is a button now.
  await expect(page.getByRole("button", { name: "View cause" })).toBeVisible();
  await expect(page.getByTestId("cause-v2-donation-amount")).toHaveCount(0);
});

test("a link to no cause, or to a sample cause in production, shows CauseMissing", async ({ page, baseURL }) => {
  test.skip(!local(baseURL), "Sample causes stay reachable in local preview builds");
  for (const path of ["/cause/v2-999999", "/donate/v2-999999", "/cause/not-a-cause", "/cause/mei", "/donate/mei"]) {
    await page.goto(path);
    await expect(page.getByTestId("cause-missing"), path).toBeVisible();
    await expect(page.getByRole("heading", { name: "This cause doesn't exist" })).toBeVisible();
    await expect(page.getByRole("link", { name: "Browse causes" })).toHaveAttribute("href", "/causes");
  }
});

test("Cause v2 Activity lists donors as Anonymous unless they opted in, and the organizer's updates", async ({ page, baseURL }) => {
  test.skip(!local(baseURL), "The development-only Cause visual harness never targets a live deployment");
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/qa-cause-v1-detail?version=v2&donate=1&activity=1");
  const feed = page.getByTestId("cause-activity-feed");
  await expect(feed.getByText("Donor activity")).toBeVisible();
  await expect(feed.getByText("2 records shown")).toBeVisible();
  const donations = feed.getByTestId("cause-activity-donation");
  await expect(donations).toHaveCount(2);
  await expect(donations.nth(0)).toContainText("@rina_p");
  await expect(donations.nth(0)).toContainText("40.00 XLM");
  await expect(donations.nth(1)).toContainText("Anonymous");
  // A donor shown by @username links to the Stellar receipt; an Anonymous donation has no receipt link (Privacy).
  await donations.nth(0).getByRole("button", { name: "Details" }).click();
  const shown = page.getByRole("dialog", { name: "Donation" });
  await expect(shown).toContainText("@rina_p");
  await expect(shown.getByRole("link", { name: "aaaaaa…aaaa" })).toHaveAttribute("href", `https://stellar.expert/explorer/testnet/tx/${"a".repeat(64)}`);
  await page.keyboard.press("Escape");
  await expect(shown).toHaveCount(0);
  await donations.nth(1).getByRole("button", { name: "Details" }).click();
  const sheet = page.getByRole("dialog", { name: "Donation" });
  await expect(sheet).toContainText("Anonymous");
  await expect(sheet.getByRole("link")).toHaveCount(0);
  await expect(sheet).not.toContainText("bbbbbb");
  await page.keyboard.press("Escape");
  // The organizer's updates are in Proof, with no second row of tabs (owner, 22 Dec 2026).
  await expect(page.getByRole("button", { name: "Donors", exact: true })).toHaveCount(0);
  await page.getByRole("tab", { name: "Proof" }).click();
  await expect(feed.getByTestId("cause-activity-update")).toContainText("First supplies delivered");
});

/** The prepared donation for $10 (at $0.25 per XLM), or the same split for $500 (`times` 50). */
const reviewPreview = (times = 1) => {
  const amount = (stroops: number) => String(stroops * times);
  return { ok: true, campaignId: "90001", intentId: "intent-1", amountUsd: (10 * times).toFixed(2), amountStroops: amount(400_000_000),
    netStroops: amount(372_000_000), vaultFeeStroops: amount(4_000_000), salapiFeeStroops: amount(4_000_000), organizerFeeStroops: amount(20_000_000),
    feeStroops: "100000", expiresAt: new Date(Date.now() + 600_000).toISOString() };
};

/** Answers Donate's Server Actions in the browser (a 100 XLM wallet); `confirms` collects what the Donate tap confirmed. */
async function mockReviewActions(page: import("@playwright/test").Page, handle: string | null, { handleDelayMs = 0 } = {}) {
  await page.context().addCookies([{ name: "salapi_e2e_balance", value: "1000000000", url: process.env.E2E_BASE_URL ?? "http://localhost:4747" }]);
  const manifestPath = process.env.E2E_SERVER_ACTION_MANIFEST ?? ".next/server/server-reference-manifest.json";
  const names = new Map(Object.entries(JSON.parse(readFileSync(manifestPath, "utf8")).node as Record<string, { exportedName: string }>)
    .map(([id, value]) => [id, value.exportedName]));
  const confirms: unknown[] = [];
  await page.route("**/*", async route => {
    const request = route.request();
    const name = request.method() === "POST" ? names.get(request.headers()["next-action"] ?? "") : undefined;
    if (!name) return route.continue();
    const results: Record<string, unknown> = {
      causeV1SignedInState: { ok: true, available: true, signedIn: true },
      causeV2ReadPendingOperation: { ok: true, pending: null },
      myHandle: handle,
      causeV2CancelDonation: { ok: true },
      causeV2PrepareDonation: reviewPreview(),
      // Rejected with nothing moved, so the page stays on Donate and the test reads what was asked.
      causeV2ConfirmDonation: { ok: false, pending: false, hash: "c".repeat(64), link: `https://stellar.expert/explorer/testnet/tx/${"c".repeat(64)}`,
        error: "The Stellar network fee was too low. Nothing was moved; review it again." },
    };
    if (name === "causeV2ConfirmDonation") confirms.push(JSON.parse(request.postData() ?? "[]"));
    if (name === "myHandle" && handleDelayMs) await new Promise(done => setTimeout(done, handleDelayMs));
    const result = name in results ? results[name] : { ok: false, error: `Unexpected Server Action ${name}` };
    return route.fulfill({ contentType: "text/x-component", body: `0:{"a":"$@1","f":"","i":false}\n1:${JSON.stringify(result)}\n` });
  });
  return confirms;
}

test("Donate: a donor without a @username stays Anonymous, with Claim a username", async ({ page, baseURL }) => {
  test.skip(!local(baseURL), "The development-only Cause visual harness never targets a live deployment");
  await mockReviewActions(page, null);
  await page.goto("/qa-cause-v1-detail?surface=donate&amount=10");
  await expect(page.getByText("You pay")).toBeVisible();
  await expect(page.getByRole("img", { name: "$9.30", exact: true })).toBeVisible();
  const optIn = page.getByTestId("cause-v2-show-username").getByRole("checkbox", { name: "Donate anonymously" });
  await expect(optIn).not.toBeChecked();
  // No signed-in username in the harness: the donor stays Anonymous and the box is disabled.
  await expect(optIn).toBeDisabled();
  await expect(page.getByTestId("cause-v2-show-username")).toContainText("You appear as Anonymous.");
  await expect(page.getByRole("button", { name: "Claim a username to show it." })).toBeVisible();
});

for (const show of [true, false]) test(`Donate names a donor with a @username by default; ${show ? "left unticked, Donate asks for the name" : "Donate anonymously ticked, Donate asks for Anonymous"}`, async ({ page, baseURL }) => {
  test.skip(!local(baseURL), "The development-only Cause visual harness never targets a live deployment");
  const confirms = await mockReviewActions(page, "rina_p");
  await page.goto("/qa-cause-v1-detail?surface=donate&amount=10");
  const row = page.getByTestId("cause-v2-show-username");
  const anonymous = row.getByRole("checkbox", { name: "Donate anonymously" });
  // Owner decision (7 Dec 2026): unticked, so the donor is named until they tick it.
  await expect(anonymous).not.toBeChecked();
  await expect(anonymous).toBeEnabled();
  await expect(row).toContainText("Hide my name and photo.");
  if (!show) {
    await anonymous.check();
    await expect(anonymous).toBeChecked();
    await expect(row).not.toContainText("rina_p");
  }
  await readyDonate(page).click();
  await expect(page.getByRole("alert").filter({ hasText: "The Stellar network fee was too low." })).toBeVisible();
  expect(confirms).toEqual([["intent-1", show]]);
});

test("while the username lookup answers, Donate says it is checking and waits; then Donate anonymously is offered, unticked", async ({ page, baseURL }) => {
  test.skip(!local(baseURL), "The development-only Cause visual harness never targets a live deployment");
  await mockReviewActions(page, "rina_p", { handleDelayMs: 2_500 });
  await page.goto("/qa-cause-v1-detail?surface=donate&amount=10");
  const row = page.getByTestId("cause-v2-show-username");
  await expect(row).toContainText("Checking your username…");
  await expect(row).not.toContainText("Anonymous");
  await expect(page.getByRole("button", { name: "Claim a username to show it." })).toHaveCount(0);
  await expect(row.getByRole("checkbox")).toBeDisabled();
  await expect(page.getByTestId("cause-v2-confirm-donation")).toBeDisabled();
  await expect(row.getByRole("checkbox", { name: "Donate anonymously" })).toBeEnabled({ timeout: 10_000 });
  await expect(row.getByRole("checkbox", { name: "Donate anonymously" })).not.toBeChecked();
  await expect(row).toContainText("Hide my name and photo.");
  await expect(page.getByTestId("cause-v2-confirm-donation")).toBeEnabled();
});

test("Claim a username opens the claim form in a sheet over Donate: focus stays in it, Escape and Cancel keep Donate and the donor Anonymous", async ({ page, baseURL }) => {
  test.skip(!local(baseURL), "The development-only Cause visual harness never targets a live deployment");
  const confirms = await mockReviewActions(page, null);
  await page.goto("/qa-cause-v1-detail?surface=donate&amount=10");
  const url = page.url();
  const claim = page.getByRole("button", { name: "Claim a username to show it." });
  await claim.focus();
  await page.keyboard.press("Enter");
  const sheet = page.getByRole("dialog", { name: "Choose a username" });
  await expect(sheet).toBeVisible();
  await expect(sheet.getByTestId("username-sheet")).toBeVisible();
  expect(page.url()).toBe(url);
  // Tab never leaves the sheet, so Donate behind it cannot be reached.
  for (let step = 0; step < 6; step++) {
    await page.keyboard.press(step % 3 === 2 ? "Shift+Tab" : "Tab");
    expect(await page.evaluate(() => !!document.activeElement?.closest("[role='dialog']")), `focus after key ${step + 1}`).toBe(true);
    await expect(page.getByTestId("cause-v2-confirm-donation")).not.toBeFocused();
  }
  // Escape closes it in place, and focus returns to Claim a username.
  await page.keyboard.press("Escape");
  await expect(sheet).toHaveCount(0);
  await expect(claim).toBeFocused();
  expect(page.url()).toBe(url);
  // The overlay closes it too; Cancel as well.
  await claim.click();
  await expect(sheet).toBeVisible();
  await page.locator("[data-cause-sheet] > button").first().click({ position: { x: 10, y: 10 } });
  await expect(sheet).toHaveCount(0);
  await claim.click();
  await sheet.getByRole("button", { name: "Cancel" }).click();
  await expect(sheet).toHaveCount(0);
  expect(page.url()).toBe(url);
  // Nothing was claimed: the amount is unchanged and Donate sends it, still Anonymous.
  await expect(page.getByRole("img", { name: "$9.30", exact: true })).toBeVisible();
  await expect(page.getByTestId("cause-v2-show-username").getByRole("checkbox")).not.toBeChecked();
  await readyDonate(page).click();
  await expect(page.getByRole("alert").filter({ hasText: "The Stellar network fee was too low." })).toBeVisible();
  expect(confirms).toEqual([["intent-1", false]]);
});

// Owner report (4 Dec 2026, iPhone, Indonesian): "Diterima galang dana" ran into "$490.00" and the "Tiba seketika." note sat
// on the row. Every row's label, sub-line, amount, share and info button must stay apart in long locales and larger text.
for (const locale of ["id", "tl"] as const) for (const theme of ["light", "dark"] as const)
  test(`Donate rows never overlap at 320-430 px (${locale}, ${theme}, text 100% and 120%)`, async ({ page, baseURL }) => {
    test.skip(!local(baseURL), "The development-only Cause visual harness never targets a live deployment");
    // Signed in, answered in the browser. A server without Supabase answers "unavailable", which removes the anonymity row, so
    // the test used to pass only when it looked before that answer arrived.
    await mockReviewActions(page, "rina_p");
    await page.context().addCookies([{ name: "salapi_locale", value: locale, url: new URL(baseURL!).origin },
      { name: "salapi_e2e_balance", value: "100000000000", url: new URL(baseURL!).origin }]);
    await page.addInitScript(({ locale: language, theme: mode }) => {
      localStorage.setItem("salapi_locale", language);
      localStorage.setItem("salapi-theme", mode);
    }, { locale, theme });
    for (const width of [320, 375, 393, 430]) for (const scale of [1, 1.2]) {
      await page.setViewportSize({ width, height: 844 });
      await page.goto("/qa-cause-v1-detail?surface=donate&amount=500");
      await expect(page.getByTestId("cause-v2-show-username")).toBeVisible();
      const issues = await page.evaluate(larger => {
        const has = (el: Element, name: string) => [...el.classList].some(token => token === name || token.split(/_+/).includes(name));
        if (larger > 1) {
          const sizes = [...document.querySelectorAll("[data-testid='cause-v2-donate-amount'] *")].map(el => [el, getComputedStyle(el)] as const)
            .map(([el, style]) => [el as HTMLElement, parseFloat(style.fontSize), style.lineHeight] as const);
          for (const [el, size, line] of sizes) { el.style.fontSize = `${size * larger}px`; if (line !== "normal") el.style.lineHeight = `${parseFloat(line) * larger}px`; }
        }
        const rect = (r: DOMRect) => ({ l: r.left, r: r.right, t: r.top, b: r.bottom });
        // The painted text: its range, clipped by its element when that element cuts it with an ellipsis.
        const painted = (node: Node) => {
          // A money figure (NumberFlow) draws in its shadow root, where a range finds nothing: its own box is what it paints.
          // Above and below, the box adds the room its digits fade out in, taken back by a negative margin.
          if (node instanceof Element && node.shadowRoot) {
            const box = rect(node.getBoundingClientRect()), style = getComputedStyle(node);
            return { ...box, t: box.t - parseFloat(style.marginTop), b: box.b + parseFloat(style.marginBottom) };
          }
          const range = document.createRange(); range.selectNodeContents(node);
          const box = rect(range.getBoundingClientRect());
          const el = node instanceof Element ? node : node.parentElement!;
          if (getComputedStyle(el).overflowX !== "visible") { const clip = el.getBoundingClientRect(); box.l = Math.max(box.l, clip.left); box.r = Math.min(box.r, clip.right); }
          return box;
        };
        const found: string[] = [];
        const rows = [...document.querySelectorAll("[data-testid='cause-v2-donate-amount'] *")].filter(el => has(el, "row"));
        // The organizer, Salapi's one fee and what the cause receives.
        if (rows.length < 3) found.push(`only ${rows.length} rows found`);
        for (const row of rows) {
          const parts: Array<[string, ReturnType<typeof rect>]> = [];
          const main = [...row.children].find(el => has(el, "rowMain"));
          const label = main?.querySelector("strong");
          if (label) parts.push(["label", painted(label)]);
          const sub = main?.querySelector("small");
          if (sub) parts.push(["sub-line", painted(sub)]);
          const value = [...row.children].find(el => has(el, "value"));
          if (value?.firstChild) parts.push(["amount", painted(value.firstChild)]);
          const share = value?.querySelector("small");
          if (share) parts.push(["share", painted(share)]);
          const slot = [...row.children].find(el => has(el, "slot"));
          if (slot) parts.push(["info", rect(slot.getBoundingClientRect())]);
          const bounds = row.getBoundingClientRect();
          const name = label?.textContent ?? "row";
          for (let i = 0; i < parts.length; i++) {
            const [a, A] = parts[i];
            if (A.l < bounds.left - 0.5 || A.r > bounds.right + 0.5) found.push(`${name}: ${a} runs out of the row`);
            for (let j = i + 1; j < parts.length; j++) {
              const [b, B] = parts[j];
              if (A.l < B.r - 0.5 && B.l < A.r - 0.5 && A.t < B.b - 0.5 && B.t < A.b - 0.5) found.push(`${name}: ${a} overlaps ${b}`);
            }
          }
        }
        // Nothing floats over the page above the Donate bar.
        const bar = document.querySelector("[data-testid='cause-v2-confirm-donation']")?.parentElement;
        if (bar && [...bar.children].some(el => el.tagName === "P")) found.push("a note floats above the Donate bar");
        return found;
      }, scale);
      expect(issues, `${locale} ${theme} ${width}px text ${scale * 100}%`).toEqual([]);
    }
  });

test("a confirm rejected with a hash but not pending (tx_insufficient_fee) stays on Donate with the reason, never Success", async ({ page, baseURL }) => {
  test.skip(!local(baseURL), "The development-only Cause visual harness never targets a live deployment");
  const manifestPath = process.env.E2E_SERVER_ACTION_MANIFEST ?? ".next/server/server-reference-manifest.json";
  const names = new Map(Object.entries(JSON.parse(readFileSync(manifestPath, "utf8")).node as Record<string, { exportedName: string }>)
    .map(([id, value]) => [id, value.exportedName]));
  const confirms: unknown[] = [];
  await page.route("**/*", async route => {
    const request = route.request();
    const name = request.method() === "POST" ? names.get(request.headers()["next-action"] ?? "") : undefined;
    if (!name) return route.continue();
    const results: Record<string, unknown> = {
      causeV1SignedInState: { ok: true, available: true, signedIn: true },
      causeV2ReadPendingOperation: { ok: true, pending: null },
      myHandle: null,
      causeV2CancelDonation: { ok: true },
      causeV2PrepareDonation: reviewPreview(),
      // What the server returns for a submission Stellar rejected with tx_insufficient_fee: a sentence, pending false, a hash.
      causeV2ConfirmDonation: { ok: false, pending: false, hash: "c".repeat(64), link: `https://stellar.expert/explorer/testnet/tx/${"c".repeat(64)}`,
        error: "The Stellar network fee was too low. Nothing was moved; review it again." },
    };
    if (name === "causeV2ConfirmDonation") confirms.push(JSON.parse(request.postData() ?? "[]"));
    const result = name in results ? results[name] : { ok: false, error: `Unexpected Server Action ${name}` };
    return route.fulfill({ contentType: "text/x-component", body: `0:{"a":"$@1","f":"","i":false}\n1:${JSON.stringify(result)}\n` });
  });
  await page.context().addCookies([{ name: "salapi_e2e_balance", value: "1000000000", url: new URL(baseURL!).origin }]);
  await page.goto("/qa-cause-v1-detail?surface=donate&amount=10");
  const confirm = page.getByTestId("cause-v2-confirm-donation");
  await expect(confirm).toBeEnabled();
  await readyDonate(page).click();
  await expect(page.getByRole("alert").filter({ hasText: "The Stellar network fee was too low. Nothing was moved; review it again." })).toBeVisible();
  expect(confirms).toHaveLength(1);
  await expect(page).not.toHaveURL(/\/success/);
  // Nothing moved: Donate stays, and the next tap prepares a new intent.
  await expect(page.getByTestId("cause-v2-confirm-donation")).toBeEnabled();
});
