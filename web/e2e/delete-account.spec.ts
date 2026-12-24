import { expect, test } from "@playwright/test";
import { readyBar } from "./helpers";
import { screenModules } from "./screen-modules";

// The real screen in an empty page: no server, account or wallet. Deleting sweeps the wallet and cannot be undone, and the
// sheet's red button can lie where the one that opened it was.
const modules = screenModules(["components/screens/DeleteAccountScreen"], {
  "next/navigation": "{ useRouter: () => ({ push(){}, replace(){} }), usePathname: () => '/delete-account', useSearchParams: () => new URLSearchParams() }",
  "app/account-delete-actions": "{ deleteMyAccount: async () => { window.asked++; return { ok: false, code: 'unavailable' }; } }",
  "components/I18nProvider": "{ useT: () => ({ locale: 'en', t: key => key }) }",
  "components/WebView": "{ useWebView: () => false, useWebLayoutShown: () => false }",
  "lib/supabase/client": "{}", "lib/ui/useGoBack": "{ useGoBack: () => () => {} }",
});

test("a double tap on Delete account deletes nothing, one on the question that was read does", async ({ page }) => {
  await page.setContent("<div id='root'></div><div id='phone-layer'></div>");
  await page.addScriptTag({ content: `window.asked = 0; ${modules}
    require('react-dom/client').createRoot(document.getElementById('root')).render(require('react').createElement(require('@/components/screens/DeleteAccountScreen').default, { signedIn: true }));` });
  const asked = () => page.evaluate(() => (window as unknown as { asked: number }).asked);
  await page.locator("[data-delete-account] button").last().click();
  const sheet = page.getByRole("dialog"), confirm = sheet.getByRole("button").first();
  // A script's click comes as early as a second tap can.
  await confirm.evaluate((button: HTMLElement) => button.click());
  expect(await asked()).toBe(0);
  await readyBar(page).getByRole("button").click();
  await expect.poll(asked).toBe(1);
});
