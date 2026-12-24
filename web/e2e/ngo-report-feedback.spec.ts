import { existsSync, readFileSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";

// Report this NGO opens the source v4.2 ReportSheet (subject "NGO") on the NGO page and sends the report against the
// NGO's wallet, with no cause; Send feedback keeps only a checked `about`. Server Actions and the report POST are
// answered here; nothing is saved.
const ngo = "GADQOBYHA4DQOBYHA4DQOBYHA4DQOBYHA4DQOBYHA4DQOBYHA4DQOZPI";
const owner = "11111111-1111-4111-8111-111111111111";
const reportId = "22222222-2222-4222-8222-222222222222";
const local = (baseURL?: string) => ["localhost", "127.0.0.1", "[::1]"].includes(new URL(baseURL!).hostname);
// A 1×1 PNG.
const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64");

function actionNames() {
  const path = process.env.E2E_SERVER_ACTION_MANIFEST
    ?? [".next/server/server-reference-manifest.json", ".next/dev/server/server-reference-manifest.json"].find(file => existsSync(file))!;
  const manifest = JSON.parse(readFileSync(path, "utf8"));
  return new Map(Object.entries(manifest.node as Record<string, { exportedName: string }>).map(([id, value]) => [id, value.exportedName]));
}

/** Answers the Server Actions: signed in as `owner` unless `guest`, an empty payout feed, and every submitFeedback kept. */
async function answerActions(page: Page, { guest = false } = {}) {
  const names = actionNames();
  const sent: Array<Record<string, unknown>> = [];
  await page.route("**/*", async route => {
    const request = route.request();
    if (request.method() !== "POST" || !request.headers()["next-action"]) return route.fallback();
    const name = names.get(request.headers()["next-action"]) ?? "unknown";
    let value: unknown = { ok: false, error: `Unexpected Server Action ${name}` };
    if (name === "feedbackIdentity") value = { ok: true, signedIn: true, ownerId: owner };
    else if (name === "causeV1SignedInState") value = { ok: true, signedIn: !guest, available: true };
    else if (name === "ngoVaultPayouts") value = { ok: true, payouts: [], complete: true, usdcLine: null, viewerIsWallet: false, vaults: [] };
    else if (name === "submitFeedback") { sent.push(JSON.parse(request.postData() ?? "[]")[0]); value = { ok: true }; }
    return route.fulfill({ contentType: "text/x-component", body: `0:{"a":"$@1","f":"","i":false}\n1:${JSON.stringify(value)}\n` });
  });
  return sent;
}

/** The report POST's multipart fields, read as text (the photo part is binary but its headers are plain). */
async function answerReports(page: Page) {
  const bodies: string[] = [];
  await page.route("**/api/cause-reports", async route => {
    if (route.request().method() !== "POST") return route.fallback();
    bodies.push(route.request().postDataBuffer()?.toString("latin1") ?? "");
    return route.fulfill({ status: 201, contentType: "application/json", body: JSON.stringify({ ok: true, reportId, status: "received" }) });
  });
  return bodies;
}

const field = (body: string, name: string) => body.match(new RegExp(`name="${name}"\\r\\n\\r\\n([^\\r]*)\\r\\n`))?.[1];

test("Report this NGO sends a report with a photo against the NGO wallet, then opens Notifications", async ({ page, baseURL }) => {
  test.skip(!local(baseURL), "The flow harness runs only on a local dev or CI server");
  await page.setViewportSize({ width: 390, height: 844 });
  await answerActions(page);
  const bodies = await answerReports(page);

  await page.goto(`/ngo/${ngo}`);
  await page.getByRole("button", { name: "Report this NGO" }).click();
  const sheet = page.getByRole("dialog", { name: "Report this NGO" });
  await expect(sheet).toBeVisible();
  await expect(sheet.getByText(`${ngo.slice(0, 6)}…${ngo.slice(-4)}`)).toBeVisible();
  await expect(sheet.getByText("All fields are required. Add at least one photo.")).toBeVisible();
  const send = sheet.getByRole("button", { name: "Send report" });
  await expect(send).toBeDisabled();
  await sheet.getByRole("radio", { name: "Money not used as promised" }).click();
  await sheet.getByLabel("What happened?").fill("The wallet keeps the aid instead of passing it on.");
  await sheet.locator("#cause-v1-report-files").setInputFiles({ name: "proof.png", mimeType: "image/png", buffer: png });
  await expect(sheet.getByText("Photos · 1 of 5")).toBeVisible();
  await send.click();

  const sent = page.getByRole("dialog", { name: "Report sent" });
  await expect(sent.getByText("We review every report. You can follow what happens to it in Notifications.")).toBeVisible();
  expect(bodies).toHaveLength(1);
  expect(field(bodies[0], "causeId")).toBe("vault");
  expect(field(bodies[0], "subjectType")).toBe("ngo");
  expect(field(bodies[0], "subjectId")).toBe(ngo);
  expect(field(bodies[0], "reason")).toBe("Money not used as promised");
  expect(field(bodies[0], "text")).toBe("The wallet keeps the aid instead of passing it on.");
  // The photo is shrunk on the device before it is sent: any size goes, as a still JPEG.
  expect(bodies[0]).toMatch(/name="evidence"; filename="proof\.jpg"\r\nContent-Type: image\/jpeg/);
  await sent.getByRole("button", { name: "Go to Notifications" }).click();
  await expect(page).toHaveURL(/\/notifications$/);
});

test("A guest who taps Report this NGO signs in first and comes back to the open sheet", async ({ page, baseURL }) => {
  test.skip(!local(baseURL), "The flow harness runs only on a local dev or CI server");
  await page.setViewportSize({ width: 390, height: 844 });
  await answerActions(page, { guest: true });

  await page.goto(`/ngo/${ngo}`);
  await page.getByRole("button", { name: "Report this NGO" }).click();
  await expect.poll(() => new URL(page.url()).searchParams.get("next")).toBe(`/ngo/${ngo}?report=1`);
  expect(new URL(page.url()).pathname).toBe("/signin");

  // Back from sign-in: the sheet opens again and the page's address drops ?report=1.
  await page.unrouteAll({ behavior: "ignoreErrors" });
  await answerActions(page);
  await page.goto(`/ngo/${ngo}?report=1`);
  await expect(page.getByRole("dialog", { name: "Report this NGO" })).toBeVisible();
  await expect(page).toHaveURL(new RegExp(`/ngo/${ngo}$`));
});

test("Send feedback drops an about that is not an NGO address", async ({ page, baseURL }) => {
  test.skip(!local(baseURL), "The flow harness runs only on a local dev or CI server");
  const sent = await answerActions(page);

  await page.goto(`/you/feedback?about=${encodeURIComponent("ngo:<b>not an address</b>")}`);
  await page.getByRole("button", { name: /Suggest an idea/ }).click();
  await page.getByLabel("What is your idea?").fill("Show more NGO details on the profile.");
  await page.getByRole("button", { name: "Send", exact: true }).click();
  await expect.poll(() => sent.length).toBe(1);
  const message = String(sent[0].message);
  expect(message).toContain("Screen: /you/feedback");
  expect(message).not.toContain("About:");
  expect(message).not.toContain("not an address");
});

test("Send feedback takes the keyboard when it opens, and keeps it", async ({ page, baseURL }) => {
  test.skip(!local(baseURL), "The flow harness runs only on a local dev or CI server");
  await answerActions(page);
  await page.goto("/you/feedback");
  const sheet = page.getByRole("dialog", { name: "Send feedback" });
  await expect.poll(() => sheet.evaluate(node => node.contains(document.activeElement))).toBe(true);
  for (let tab = 0; tab < 8; tab++) {
    await page.keyboard.press("Tab");
    expect(await sheet.evaluate(node => node.contains(document.activeElement)), `Tab ${tab + 1}`).toBe(true);
  }
});
