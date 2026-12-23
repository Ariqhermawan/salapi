/**
 * The real lib/server/legacyXlmDonations.ts [C17] over the real lib/server/usdcRollout.ts, loaded so that both
 * read `env` (unset = `off`). The D4, D5 and Circles action harnesses pass it as "@/lib/server/legacyXlmDonations", so
 * every action test runs the real gate: `{}` keeps today's behaviour, `{ SALAPI_USDC_ROLLOUT: "default" }` closes it.
 */
import { appRequire } from "./app-require.ts";

export type LegacyXlmModule = typeof import("../lib/server/legacyXlmDonations.ts");
type Env = Record<string, string | undefined>;

/** The real lib/server/usdcRollout.ts reading `env`, for a module that imports the switch itself (app/campaigns/page.tsx). */
export function usdcRolloutModule(env: Env = {}): typeof import("../lib/server/usdcRollout.ts") {
  return appRequire({ globals: { process: { env } } })("@/lib/server/usdcRollout");
}

/** The rollout's gate alone: the Vault's own switch is off here; scripts/vault-hidden.test.mts covers it on. */
export function legacyXlmModule(env: Env = {}): LegacyXlmModule {
  return appRequire({ globals: { process: { env } }, stubs: { "@/lib/vault-key": { VAULT_HIDDEN: false } } })("@/lib/server/legacyXlmDonations");
}
