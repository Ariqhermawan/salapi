import { defineConfig } from "@playwright/test";

// E2E target:
//   - E2E_BASE_URL set  → test that URL (e.g. https://salapi.app for prod/preview)
//   - unset             → http://localhost:4747 (run `npm run build` then start
//                          `next start -p 4747` first; chosen port avoids the
//                          3000/3100 conflicts common on this machine)
const baseURL = process.env.E2E_BASE_URL ?? "http://localhost:4747";
const { hostname } = new URL(baseURL);
// The Disaster Vault is hidden (VAULT_HIDDEN, lib/vault-key.ts). On a local server its specs still open its screens, which
// must keep working for the day it is shown again; vault-hidden.spec.ts runs without this cookie. Production ignores it.
const vaultOpener = { name: "salapi_e2e_vault", value: "1", domain: hostname, path: "/", expires: -1, httpOnly: false, secure: false, sameSite: "Lax" as const };

export default defineConfig({
  testDir: "./e2e",
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: [["list"]],
  use: {
    baseURL,
    storageState: { cookies: ["localhost", "127.0.0.1"].includes(hostname) ? [vaultOpener] : [], origins: [] },
    viewport: { width: 430, height: 900 },
    isMobile: true,
    hasTouch: true,
    trace: "retain-on-failure",
  },
});
