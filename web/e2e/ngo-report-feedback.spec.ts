import { existsSync, readFileSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";

// Report this NGO opens Send feedback about that NGO: the note carries its address. Server Actions are answered here;
// nothing is saved.
const ngo = "GADQOBYHA4DQOBYHA4DQOBYHA4DQOBYHA4DQOBYHA4DQOBYHA4DQOZPI";
const owner = "11111111-1111-4111-8111-111111111111";

function actionNames() {
  const path = process.env.E2E_SERVER_ACTION_MANIFEST
    ?? [".next/server/server-reference-manifest.json", ".next/dev/server/server-reference-manifest.json"].find(file => existsSync(file))!;
  const manifest = JSON.parse(readFileSync(path, "utf8"));
  return new Map(Object.entries(manifest.node as Record<string, { exportedName: string }>).map(([id, value]) => [id, value.exportedName]));
}

/** Signed in as `owner`; every submitFeedback is kept and answered as saved, any other action gets an error result. */
async function answerFeedback(page: Page) {
  const names = actionNames();
  const sent: Array<Record<string, unknown>> = [];
  await page.route("**/*", async route => {
    const request = route.request();
    if (request.method() !== "POST" || !request.headers()["next-action"]) return route.fallback();
    const name = names.get(request.headers()["next-action"]) ?? "unknown";
    let value: unknown = { ok: false, error: `Unexpected Server Action ${name}` };
    if (name === "feedbackIdentity") value = { ok: true, signedIn: true, ownerId: owner };
    else if (name === "submitFeedback") { sent.push(JSON.parse(request.postData() ?? "[]")[0]); value = { ok: true }; }
    return route.fulfill({ contentType: "text/x-component", body: `0:{"a":"$@1","f":"","i":false}\n1:${JSON.stringify(value)}\n` });
  });
  return sent;
}

test("Report this NGO sends the NGO's address with the feedback, then returns to the NGO", async ({ page, baseURL }) => {
  test.skip(!["localhost", "127.0.0.1", "[::1]"].includes(new URL(baseURL!).hostname), "The flow harness runs only on a local dev or CI server");
  await page.setViewportSize({ width: 390, height: 844 });
  const sent = await answerFeedback(page);

  await page.goto(`/ngo/${ngo}`);
  await page.getByRole("button", { name: "Report this NGO" }).click();
  await expect(page).toHaveURL(new RegExp(`/you/feedback\\?about=ngo%3A${ngo}$`));
  await page.getByRole("button", { name: /Report a bug/ }).click();
  await page.getByLabel("What went wrong?").fill("This wallet does not look like the NGO it claims.");
  await page.getByText("Technical info is sent along, so we can find the problem").click();
  await expect(page.getByText(`/ngo/${ngo}`, { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Send", exact: true }).click();

  await expect(page).toHaveURL(new RegExp(`/ngo/${ngo}$`));
  expect(sent).toHaveLength(1);
  expect(sent[0]).toMatchObject({ expectedOwnerId: owner, kind: "app_feedback", category: "bug" });
  expect(sent[0].campaignId).toBeUndefined();
  const message = String(sent[0].message);
  expect(message).toContain(`Screen: /ngo/${ngo}`);
  expect(message.endsWith(` · About: NGO ${ngo}`)).toBe(true);
});

test("Send feedback drops an about that is not an NGO address", async ({ page, baseURL }) => {
  test.skip(!["localhost", "127.0.0.1", "[::1]"].includes(new URL(baseURL!).hostname), "The flow harness runs only on a local dev or CI server");
  const sent = await answerFeedback(page);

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
