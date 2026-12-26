import { readFileSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";
import { causeV5SettingsCopy } from "../lib/i18n/cause-v5-settings";
import { readySheet } from "./helpers";
import { screenModules } from "./screen-modules";

// The settings of a Cause v5 as the organizer meets them, in an empty document with sample money (lib/cause-v5-preview.ts):
// no server, wallet or network. `asked` is every action the page called.
const screens = ["components/cause-v5/ManageScreen", "components/I18nProvider", "lib/cause-v5-preview"], edges = {
  "@stellar/stellar-sdk": "{ StrKey: { isValidEd25519PublicKey: () => true } }", "qr/decode.js": "{}",
  "components/WebView": "{ useWebView: () => false, useWebLayoutShown: () => false }",
  "@remixicon/react": "new Proxy({}, { get: (_, name) => ({ size }) => require('react').createElement('svg', { 'data-icon': name, width: size, height: size }) })",
};
const modules = screenModules(screens, edges);

async function open(page: Page, state = "f0", change = "") {
  await page.setContent(`<div class="sl-app-frame"><div id="root"></div><div id="phone-layer"></div></div>`);
  await draw(page, state, change);
}
async function draw(page: Page, state: string, change: string, code = modules) {
  await page.addScriptTag({ content: `(() => { ${code}
    const { previewActions, previewView } = require('lib/cause-v5-preview');
    window.asked = [];
    const books = previewActions('${state}', 'testnet'), view = previewView('${state}', 'testnet');
    const actions = Object.fromEntries(Object.entries(books).map(([name, call]) => [name, (...input) => { asked.push(name); return call(...input); }]));
    ${change}
    const { createElement } = require('react');
    require('react-dom/client').createRoot(document.getElementById('root')).render(
      createElement(require('components/I18nProvider').I18nProvider, null, createElement(require('components/cause-v5/ManageScreen').default, { view, actions }))); })()` });
}
const asked = (page: Page) => page.evaluate(() => (window as unknown as { asked: string[] }).asked);
/** Opens the gear, from when a press in its sheet counts. */
async function settings(page: Page) {
  await page.getByRole("button", { name: "Settings", exact: true }).click();
  await expect(readySheet(page)).toBeVisible();
  return readySheet(page);
}
/** Opens Edit cause, and one row of it. */
async function editing(page: Page, row = "") {
  const sheet = await settings(page);
  await sheet.getByRole("button", { name: /^Edit cause/ }).click();
  if (row) await sheet.getByRole("button", { name: new RegExp(`^${row}`) }).click();
  return sheet;
}
/** Every action the page takes to change something, in order. */
const changes = async (page: Page) => (await asked(page)).filter(name => /^(?:prepare|confirm)/.test(name));

test("donations are turned off and on, and the cause is hidden and shown, by one tap each", async ({ page }) => {
  await open(page);
  const sheet = await settings(page), give = sheet.getByRole("switch", { name: "Accept donations" }), listed = sheet.getByRole("switch", { name: "Appear in search" });
  await expect(give).toBeChecked();
  await expect(listed).toBeChecked();
  for (const [toggle, on, line] of [[give, false, "Donations are off"], [listed, false, "Hidden from search"], [give, true, "Donations are on"], [listed, true, "Showing in search"]] as const) {
    await toggle.click();
    await expect(sheet.getByText("Saving. This takes a few seconds.")).toBeVisible();
    await expect(give).toBeDisabled();
    await expect(sheet.getByRole("status")).toHaveText(line);
    await expect(toggle).toBeChecked({ checked: on });
  }
  expect(await changes(page)).toEqual(Array(4).fill(["prepareSetting", "confirmSetting"]).flat());
});

test("ending the cause is asked first, and after it nothing can be edited or turned on", async ({ page }) => {
  await open(page);
  const sheet = await settings(page);
  await sheet.getByRole("button", { name: "End this cause" }).click();
  await expect(sheet.getByText("Refunds start 60 days from now.")).toBeVisible();
  await sheet.getByRole("button", { name: "Keep it live" }).click();
  await expect(sheet.getByRole("switch", { name: "Accept donations" })).toBeChecked();
  expect(await changes(page)).toEqual([]);
  await sheet.getByRole("button", { name: "End this cause" }).click();
  await expect(sheet.getByRole("button", { name: "End cause", exact: true })).toBeVisible();
  await expect(readySheet(page)).toBeVisible();
  await sheet.getByRole("button", { name: "End cause", exact: true }).click();
  await expect(sheet.getByText("This cause has ended.")).toBeVisible();
  await expect(sheet.getByRole("switch", { name: "Accept donations" })).toBeDisabled();
  await expect(sheet.getByRole("button", { name: /^(Edit cause|End)/ })).toHaveCount(0);
  expect(await changes(page)).toEqual(["prepareSetting", "confirmSetting"]);
});

test("the title, target and story are changed one at a time, and the page shows each at once", async ({ page }) => {
  await open(page);
  let sheet = await editing(page, "Title");
  await expect(sheet.getByRole("textbox", { name: "Title" })).toHaveValue("Solar lamps for Sitio Malinis");
  await expect(sheet.getByRole("button", { name: "Save" })).toBeDisabled();
  await sheet.getByRole("textbox", { name: "Title" }).fill("ab");
  await expect(sheet.getByText("Use at least 3 characters.")).toBeVisible();
  await sheet.getByRole("textbox", { name: "Title" }).fill("ế".repeat(31));
  await expect(sheet.getByText("This is a little too long.")).toBeVisible();
  await expect(sheet.getByRole("button", { name: "Save" })).toBeDisabled();
  await sheet.getByRole("textbox", { name: "Title" }).fill("Lamps and a radio for Sitio Malinis");
  await sheet.getByRole("button", { name: "Save" }).click();
  await expect(sheet.getByRole("status")).toHaveText("Title updated");
  await expect(sheet.getByRole("button", { name: /^Title/ })).toContainText("Lamps and a radio for Sitio Malinis");

  await sheet.getByRole("button", { name: /^Target/ }).click();
  await expect(sheet.getByText("Goal amount · USD"), "the currency is there to read").toBeVisible();
  const goal = sheet.getByRole("textbox", { name: "Goal amount · USD" });
  await expect(goal).toHaveValue("300.00");
  await expect(sheet.getByText("Donors see the new goal right away.")).toBeVisible();
  await goal.fill("119.99");
  await expect(sheet.getByText("Donors already gave $120.00. Set the goal at or above that.")).toBeVisible();
  await goal.fill("0.5");
  await expect(sheet.getByText("Enter a goal of at least $1.")).toBeVisible();
  await expect(sheet.getByRole("button", { name: "Save" })).toBeDisabled();
  await goal.fill("450.5");
  await sheet.getByRole("button", { name: "Save" }).click();
  await expect(sheet.getByRole("status")).toHaveText("Goal is now $450.50");

  await sheet.getByRole("button", { name: /^Story/ }).click();
  await sheet.getByRole("textbox", { name: "Story" }).fill("Too short.");
  await expect(sheet.getByText("Write at least 40 characters.")).toBeVisible();
  await sheet.getByRole("button", { name: "Cancel" }).click();
  await sheet.getByRole("button", { name: /^Story/ }).click();
  await expect(sheet.getByRole("textbox", { name: "Story" }), "Cancel keeps nothing of it").toHaveValue(/^Sitio Malinis has no power line yet/);
  await sheet.getByRole("textbox", { name: "Story" }).fill("The lamps arrived in Cebu, so the boat leaves next week with all of them.");
  await sheet.getByRole("button", { name: "Save" }).click();
  await expect(sheet.getByRole("status")).toHaveText("Story updated");
  expect(await changes(page)).toEqual(Array(3).fill(["prepareEdit", "confirmSetting"]).flat());

  await sheet.getByRole("button", { name: "Back", exact: true }).click();
  await expect(sheet.getByRole("switch", { name: "Accept donations" })).toBeVisible();
  await sheet.getByRole("button", { name: "Close" }).click();
  await expect(page.getByRole("heading", { name: "Lamps and a radio for Sitio Malinis" })).toBeVisible();
  sheet = await settings(page);
  await expect(sheet.getByRole("switch", { name: "Accept donations" }), "it opens on the settings again").toBeVisible();
});

test("a photo the phone cannot read is said, and nothing is asked of the server", async ({ page }) => {
  await open(page);
  const sheet = await editing(page);
  await sheet.locator("input[type=file]").setInputFiles({ name: "cover.jpg", mimeType: "image/jpeg", buffer: Buffer.from("not a photo") });
  await expect(sheet.getByRole("status")).toHaveText(/photo/i);
  await expect(sheet.getByRole("button", { name: /^Cover/ })).toBeEnabled();
  expect(await changes(page)).toEqual([]);
});

test("a new cover is made smaller on the device, then reviewed and confirmed as one change", async ({ page }) => {
  await open(page, "f0", `const cover = actions.prepareCover; actions.prepareCover = form => { window.sent = [form.get('routeId'), form.get('photo').type, form.get('photo').size]; return cover(form); };`);
  const sheet = await editing(page);
  await sheet.locator("input[type=file]").setInputFiles("e2e/fixtures/cause-v1-assets/gallery-2.jpg");
  await expect(sheet.getByRole("status")).toHaveText("Cover photo updated");
  const [routeId, type, size] = await page.evaluate(() => (window as unknown as { sent: [string, string, number] }).sent);
  expect([routeId, type]).toEqual(["v5-1", "image/jpeg"]);
  expect(size, "fits one Server Action").toBeLessThan(1_000_000);
  expect(await changes(page)).toEqual(["prepareCover", "confirmSetting"]);
});

test("a refused edit keeps what was typed and says why, with the cause as it is now", async ({ page }) => {
  await open(page, "f0", `actions.prepareEdit = async () => { asked.push('prepareEdit'); return { ok: false, code: 'invalid_edit', view: { ...view, donatedUnits: '4000000000' } }; };`);
  const sheet = await editing(page, "Target"), goal = sheet.getByRole("textbox", { name: "Goal amount · USD" });
  await goal.fill("350");
  await sheet.getByRole("button", { name: "Save" }).click();
  await expect(sheet.getByRole("alert")).toHaveText("This can't be saved as it is. Nothing was sent. Check it and try again.");
  await expect(goal).toHaveValue("350");
  await expect(sheet.getByText("Donors already gave $400.00. Set the goal at or above that.")).toBeVisible();
  expect(await changes(page)).toEqual(["prepareEdit"]);
});

test("an edit whose answer was lost is looked up, never sent again, and nothing else can change meanwhile", async ({ page }) => {
  await page.clock.install();
  await open(page, "lost");
  await page.getByRole("button", { name: "Settings", exact: true }).click();
  await page.clock.runFor(1_000);
  const sheet = readySheet(page);
  await sheet.getByRole("button", { name: /^Edit cause/ }).click();
  await sheet.getByRole("button", { name: /^Title/ }).click();
  await page.clock.runFor(1_000);
  await sheet.getByRole("textbox", { name: "Title" }).fill("Lamps and a radio for Sitio Malinis");
  await sheet.getByRole("button", { name: "Save" }).click();
  await page.clock.runFor(1_000);
  await expect(sheet.getByRole("status")).toHaveText(/^Still checking with Stellar/);
  for (const row of ["Title", "Target", "Story", "Cover"]) await expect(sheet.getByRole("button", { name: new RegExp(`^${row}`) })).toBeDisabled();
  await sheet.getByRole("button", { name: "Back", exact: true }).click();
  await page.clock.runFor(1_000);
  await expect(sheet.getByRole("switch", { name: "Accept donations" })).toBeDisabled();
  await page.clock.runFor(20_000);
  await expect(sheet.getByRole("status")).toHaveText("Title updated");
  await expect(sheet.getByRole("switch", { name: "Accept donations" })).toBeEnabled();
  expect(await changes(page)).toEqual(["prepareEdit", "confirmSetting"]);
});

test("the 15 minutes count down, and close every row while the sheet is open", async ({ page }) => {
  await page.clock.install();
  await open(page);
  await page.getByRole("button", { name: "Settings", exact: true }).click();
  await page.clock.runFor(1_000);
  const sheet = readySheet(page), edit = sheet.getByRole("button", { name: /^Edit cause/ });
  await expect(edit).toContainText(/Time left to edit: 14:5\d/);
  await edit.click();
  await expect(sheet.getByRole("timer")).toHaveText(/^Time left to edit: 14:/);
  await page.clock.runFor(15 * 60_000);
  await expect(sheet.getByRole("timer")).toHaveText("Closed 15 minutes after launch");
  for (const row of ["Title", "Target", "Story", "Cover"]) await expect(sheet.getByRole("button", { name: new RegExp(`^${row}`) })).toBeDisabled();
  await expect(sheet.locator("[data-icon=RiArrowRightSLine]"), "a row that opens nothing has no arrow").toHaveCount(0);
});

test("the 15 minutes that end while a story is written say so, and keep what was written", async ({ page }) => {
  await page.clock.install();
  await open(page);
  await page.getByRole("button", { name: "Settings", exact: true }).click();
  await page.clock.runFor(1_000);
  const sheet = readySheet(page), text = "The lamps arrived in Cebu, so the boat leaves next week with all of them.";
  await sheet.getByRole("button", { name: /^Edit cause/ }).click();
  await sheet.getByRole("button", { name: /^Story/ }).click();
  await page.clock.runFor(1_000);
  await sheet.getByRole("textbox", { name: "Story" }).fill(text);
  await expect(sheet.getByRole("timer")).toHaveText(/^Time left to edit: 14:/);
  await expect(sheet.getByRole("button", { name: "Save" })).toBeEnabled();
  await page.clock.runFor(15 * 60_000);
  await expect(sheet.getByRole("alert")).toHaveText("Closed 15 minutes after launch");
  await expect(sheet.getByRole("button", { name: "Save" })).toBeDisabled();
  await expect(sheet.getByRole("textbox", { name: "Story" })).toHaveValue(text);
});

test("while an earlier change is still open nothing is sent, and what was typed stays", async ({ page }) => {
  await open(page, "f0", `for (const name of ['prepareEdit', 'prepareSetting']) actions[name] = async () => { asked.push(name); return { ok: false, code: 'checking', view }; };`);
  const sheet = await editing(page, "Title"), title = sheet.getByRole("textbox", { name: "Title" }), said = "An earlier change is still being checked, so this one wasn't sent. Try again in a few minutes.";
  await title.fill("Lamps and a radio for Sitio Malinis");
  await sheet.getByRole("button", { name: "Save" }).click();
  await expect(sheet.getByRole("alert")).toHaveText(said);
  await expect(title).toHaveValue("Lamps and a radio for Sitio Malinis");
  await expect(sheet.getByRole("button", { name: "Save" })).toBeEnabled();
  await sheet.getByRole("button", { name: "Cancel" }).click();
  await sheet.getByRole("button", { name: "Back", exact: true }).click();
  const give = sheet.getByRole("switch", { name: "Accept donations" });
  await give.click();
  await expect(sheet.getByRole("status")).toHaveText(said);
  await expect(give).toBeChecked();
  await expect(give).toBeEnabled();
  expect(await changes(page)).toEqual(["prepareEdit", "prepareSetting"]);
});

test("a page that could not be read never says a lost edit did not go through", async ({ page }) => {
  await page.clock.install();
  // The edit landed, but the published text cannot be read: the look-up answers without a story and a photo.
  await open(page, "f0", `actions.confirmSetting = async () => { asked.push('confirmSetting'); throw new Error('lost'); };
    window.unread = true;
    actions.checkSetting = async () => { asked.push('checkSetting'); const { settings } = view;
      return { ok: true, view: { ...view, photoUrl: unread ? null : view.photoUrl, settings: { ...settings, edit: { ...settings.edit, story: unread ? null : window.written } } } }; };`);
  await page.getByRole("button", { name: "Settings", exact: true }).click();
  await page.clock.runFor(1_000);
  const sheet = readySheet(page), text = "The lamps arrived in Cebu, so the boat leaves next week with all of them.";
  await sheet.getByRole("button", { name: /^Edit cause/ }).click();
  await sheet.getByRole("button", { name: /^Story/ }).click();
  await page.clock.runFor(1_000);
  await sheet.getByRole("textbox", { name: "Story" }).fill(text);
  await sheet.getByRole("button", { name: "Save" }).click();
  await expect(sheet.getByRole("status")).toHaveText(/^Still checking with Stellar/);
  await page.clock.runFor(200_000);
  await expect.poll(async () => (await asked(page)).filter(name => name === "checkSetting").length).toBeGreaterThan(30);
  await expect(sheet.getByRole("status")).toHaveText(/^Still checking with Stellar/);
  await page.evaluate(written => Object.assign(window, { unread: false, written }), text);
  await page.clock.runFor(6_000);
  await expect(sheet.getByRole("status")).toHaveText("Story updated");
  expect(await changes(page)).toEqual(["prepareEdit", "confirmSetting"]);
});

test("by keyboard, every step goes on from its own title", async ({ page }) => {
  await open(page);
  const sheet = await settings(page), title = (name: string) => sheet.getByRole("heading", { name, exact: true, level: 2 });
  const press = async (name: string | RegExp) => { await expect(readySheet(page)).toBeVisible(); await sheet.getByRole("button", { name }).press("Enter"); };
  await expect(title("Settings")).toBeFocused();
  await press(/^Edit cause/);
  await expect(title("Edit cause")).toBeFocused();
  await press(/^Title/);
  await expect(title("Edit title")).toBeFocused();
  await page.keyboard.press("Tab");
  await page.keyboard.press("Tab");
  await expect(sheet.getByRole("textbox", { name: "Title" })).toBeFocused();
  await page.keyboard.type(" and Cebu");
  await press("Save");
  await expect(sheet.getByRole("status")).toHaveText("Title updated");
  await expect(title("Edit cause")).toBeFocused();
  await press("Back");
  await expect(title("Settings")).toBeFocused();
  await press("End this cause");
  await expect(sheet.getByRole("button", { name: "Keep it live" }), "the safe answer").toBeFocused();
});

test("a cause past its 15 minutes says so", async ({ page }) => {
  await open(page, "f2");
  const edit = (await settings(page)).getByRole("button", { name: /^Edit cause/ });
  await expect(edit).toContainText("Closed 15 minutes after launch");
  await expect(edit).toBeDisabled();
});

test("a cause that was stopped offers no edit", async ({ page }) => {
  await open(page, "frozen");
  await expect((await settings(page)).getByRole("button", { name: /^Edit cause/ })).toHaveCount(0);
});

test("a story nobody could read is said, not shown as empty, and looking repairs it", async ({ page }) => {
  await open(page, "no-records", `actions.checkSetting = async () => { asked.push('checkSetting'); await new Promise(done => { window.repair = done; });
    return { ok: true, view: { ...view, settings: { ...view.settings, edit: { ...view.settings.edit, story: 'x'.repeat(40) } } } }; };`);
  const sheet = await editing(page);
  await expect(sheet.getByRole("status")).toHaveText(/^The story can't be read right now/);
  for (const row of ["Title", "Story", "Cover"]) await expect(sheet.getByRole("button", { name: new RegExp(`^${row}`) })).toBeDisabled();
  await expect(sheet.getByRole("button", { name: /^Target/ })).toBeEnabled();
  await expect(sheet.locator("[data-icon=RiArrowRightSLine]"), "only the goal opens").toHaveCount(1);
  await page.evaluate(() => (window as unknown as { repair: () => void }).repair());
  await expect(sheet.getByRole("button", { name: /^Story/ })).toBeEnabled();
  expect(await asked(page), "once").toEqual(["checkSetting"]);
});

// In a served page, for its type and colours; the parts' own CSS beside them.
const css = { kit: "components/wallet/WalletKit.module.css", v5: "components/cause-v5/CauseV5.module.css", look: "components/screens/CauseV2ManageScreen.module.css" };
const drawn = screenModules(screens, { ...edges, ...Object.fromEntries(Object.entries(css).map(([name, file]) => [file, `{__esModule:true,default:new Proxy({},{get:(_,key)=>'${name}-'+key})}`])) });
const styles = () => Object.entries(css).map(([name, file]) => readFileSync(file, "utf8")
  .replace(/:global\(([^()]*)\)|\.([a-zA-Z][\w-]*)/g, (_, plain?: string, own?: string) => plain ?? `.${name}-${own}`)).join("\n");

test("on the smallest phone the settings and Edit cause need no scroll, whatever they have to say, in every language", async ({ page, baseURL }) => {
  test.setTimeout(120_000);
  await page.setViewportSize({ width: 360, height: 640 });
  await page.route("**/_next/static/**/*.js*", route => route.abort());
  for (const locale of ["en", "tl", "id", "vi"] as const) for (const code of ["expired", "checking", "network_fee", "too_many_reviews", "unavailable", "lost"]) {
    const t = causeV5SettingsCopy(locale), at = `${locale} ${code}`;
    await page.context().addCookies([{ name: "salapi_locale", value: locale, url: baseURL! }]);
    await page.goto("/docs", { waitUntil: "domcontentloaded" });
    await page.addStyleTag({ content: styles() });
    await page.evaluate(() => { document.getElementById("app-content")!.innerHTML = "<div id='root'></div>"; });
    await draw(page, "f0", code === "lost" ? "actions.confirmSetting = async () => { throw new Error('lost'); };" : `actions.prepareSetting = async () => ({ ok: false, code: '${code}', view });`, drawn);
    await page.getByRole("button", { name: t("Settings"), exact: true }).click();
    const sheet = readySheet(page), over = () => sheet.locator(".kit-sheetBody, .kit-sheetScroll").evaluateAll(all => all.map(box => box.scrollHeight - box.clientHeight));
    await sheet.getByRole("switch", { name: t("Accept donations") }).click();
    await expect(sheet.getByRole("status"), at).toHaveText(code === "lost" ? t("Still checking with Stellar. This can take up to 3 minutes. You don't need to do it again.") : /\S/);
    await expect(sheet.getByRole("status"), at).not.toHaveText(t("Saving. This takes a few seconds."));
    expect((await over()).filter(px => px > 0), at).toEqual([]);
    if (code !== "expired") continue;
    await sheet.locator(".v5-rowButton").click();
    const timer = sheet.getByRole("timer"), starts = [timer, sheet.locator(".look-editRow").first()];
    await expect(timer).toBeVisible();
    const [line, row] = await Promise.all(starts.map(async part => (await part.boundingBox())!.x));
    expect(line, `${at}: the time starts where the rows do`).toBe(row);
    expect((await over()).filter(px => px > 0), `${at}, edit`).toEqual([]);
    for (const at of [0, 1, 2]) {
      await expect(readySheet(page)).toBeVisible();
      await sheet.locator(".look-editRow").nth(at).click();
      await expect(sheet.locator(".look-sheetGrid")).toBeVisible();
      expect((await over()).filter(px => px > 0), `${locale}, field ${at}`).toEqual([]);
      await expect(readySheet(page)).toBeVisible();
      await sheet.locator(".look-sheetGrid button").first().click();
    }
  }
});
