/**
 * Loads the real USDC rollout switch and deployment registries (lib/server/usdcRollout.ts, causeDeployments.ts,
 * vaultDeployments.ts, lib/vault-key.ts, lib/cause-deployment.ts) in an isolated context, with the Stellar layer stubbed
 * and a mutable environment. The v3 / usdc-v4 entries read CONTRACTS.causeCampaignV3Usdc / CONTRACTS.disasterV4Usdc
 * (pinned by PR-06): the stub leaves them unset unless `pin` gives them, so a test can still exercise an unpinned
 * USDC deployment, and `pinnedRegistry()` loads them with the ids pinned in lib/server/stellar.ts.
 */
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import ts from "typescript";
import * as sdk from "@stellar/stellar-sdk";

export const source = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");
const compile = (code: string, jsx = false) => ts.transpileModule(code, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, ...(jsx ? { jsx: ts.JsxEmit.ReactJSX } : {}) },
}).outputText;

const contract = (byte: number) => sdk.StrKey.encodeContract(Buffer.alloc(32, byte));
/** The ids PR-06 pins in lib/server/stellar.ts, read from its source (the module itself loads the whole Stellar layer). */
export function pinnedUsdcIds() {
  const stellar = source("../lib/server/stellar.ts");
  const read = (name: string) => {
    const match = new RegExp(`\\b${name}: "(C[A-Z2-7]{55})"`).exec(stellar);
    if (!match) throw new Error(`CONTRACTS.${name} is not pinned in lib/server/stellar.ts`);
    return match[1];
  };
  return { v3: read("causeCampaignV3Usdc"), v4: read("causeCampaignV4Usdc"), v5: read("causeCampaignV5Usdc"), usdcVault: read("disasterV4Usdc") };
}
export const IDS = {
  v1: "CBXKHSDDOZPMPXSKVQ6IYWGZFJK44PGOY6MEGAL7Y7NQTZHSMC7CC2WD",
  v2: "CABBME6VEIDBDUKDBRFIUMN7F2SP53LUR5MC5YALRVZVAMZTCEH2RD6Z",
  legacyVault: "CB76BBGXPLCIFI2B6A5CTP2RHXARQY3YY77Q3K3OHXTR77UYDI4ZC4VK",
  v3: contract(31),
  usdcVault: contract(32),
  /** K14's split-claims Cause contract (route prefix v4). */
  v4: contract(33),
  /** Cause v5, withdraw anytime (route prefix v5, its own ABI). */
  v5: contract(34),
  xlmSac: "CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC",
  usdcSac: "CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA",
} as const;

const V3_ENTRY = `{ key: "v3", contractId: CONTRACTS.causeCampaignV3Usdc,`;
const USDC_VAULT_ENTRY = `{ key: "usdc-v4", contractId: CONTRACTS.disasterV4Usdc,`;

function run<T>(code: string, modules: Record<string, unknown>, env: Record<string, string | undefined>): T {
  const exports = {} as T;
  // This realm's Error, so a caller's `error instanceof Error` keeps the registry's messages.
  runInNewContext(code, { exports, Buffer, Error, process: { env }, require(name: string) {
    if (name === "server-only") return {};
    if (name === "@stellar/stellar-sdk") return sdk;
    if (Object.hasOwn(modules, name)) return modules[name];
    throw new Error(`Unexpected registry dependency ${name}`);
  } });
  return exports;
}

export type Registry = {
  env: Record<string, string | undefined>;
  stellar: Record<string, unknown>;
  rollout: typeof import("../lib/server/usdcRollout.ts");
  causeV5Rollout: typeof import("../lib/server/causeV5Rollout.ts");
  causes: typeof import("../lib/server/causeDeployments.ts");
  vaults: typeof import("../lib/server/vaultDeployments.ts");
  vaultKey: typeof import("../lib/vault-key.ts");
  routes: typeof import("../lib/cause-deployment.ts");
};

/**
 * `v1`/`v2`/`legacyVault` stand for what causeCampaignV1Id(), causeCampaignV2Id() and disasterV4Id() return (null =
 * unset or disabled, as CI's DISASTER_V4_CONTRACT=not-a-contract does).
 */
/**
 * `bareIdGrace: false` simulates the release after the one-release grace [C2]: lib/cause-deployment.ts with
 * CAUSE_ACTION_BARE_ID_GRACE set to false, so the Cause v2 actions refuse a bare campaign id.
 */
export function loadRegistry(options: { env?: Record<string, string | undefined>; pin?: { v3?: string; v4?: string; v5?: string; usdcVault?: string }; bareIdGrace?: boolean;
  v1?: string | null; v2?: string | null; legacyVault?: string | null } = {}): Registry {
  const env: Record<string, string | undefined> = { ...options.env };
  const causeSource = source("../lib/server/causeDeployments.ts");
  const vaultSource = source("../lib/server/vaultDeployments.ts");
  if (!causeSource.includes(V3_ENTRY) || !vaultSource.includes(USDC_VAULT_ENTRY))
    throw new Error("The v3 and usdc-v4 registry entries must read CONTRACTS.causeCampaignV3Usdc and CONTRACTS.disasterV4Usdc.");
  const stellar = {
    CONTRACTS: { tokenXlmSac: IDS.xlmSac, tokenUsdcSac: IDS.usdcSac,
      ...(options.pin?.v3 ? { causeCampaignV3Usdc: options.pin.v3 } : {}),
      ...(options.pin?.v4 ? { causeCampaignV4Usdc: options.pin.v4 } : {}),
      ...(options.pin?.v5 ? { causeCampaignV5Usdc: options.pin.v5 } : {}),
      ...(options.pin?.usdcVault ? { disasterV4Usdc: options.pin.usdcVault } : {}) },
    causeCampaignV1Id: () => options.v1 === undefined ? IDS.v1 : options.v1,
    causeCampaignV2Id: () => options.v2 === undefined ? IDS.v2 : options.v2,
    disasterV4Id: () => options.legacyVault === undefined ? IDS.legacyVault : options.legacyVault,
  };
  const vaultKey = run<Registry["vaultKey"]>(compile(source("../lib/vault-key.ts")), {}, env);
  const GRACE = "export const CAUSE_ACTION_BARE_ID_GRACE = true;";
  const routeSource = source("../lib/cause-deployment.ts");
  if (!routeSource.includes(GRACE)) throw new Error("lib/cause-deployment.ts no longer declares the bare-id grace this fixture patches.");
  const routes = run<Registry["routes"]>(compile(options.bareIdGrace === false
    ? routeSource.replace(GRACE, "export const CAUSE_ACTION_BARE_ID_GRACE = false;") : routeSource), {}, env);
  const rollout = run<Registry["rollout"]>(compile(source("../lib/server/usdcRollout.ts")), {}, env);
  const causeV5Rollout = run<Registry["causeV5Rollout"]>(compile(source("../lib/server/causeV5Rollout.ts")), { "@/lib/server/usdcRollout": rollout }, env);
  const causes = run<Registry["causes"]>(compile(causeSource), {
    "@/lib/server/stellar": stellar, "@/lib/server/usdcRollout": rollout, "@/lib/server/causeV5Rollout": causeV5Rollout, "@/lib/vault-key": vaultKey, "@/lib/cause-deployment": routes,
  }, env);
  const vaults = run<Registry["vaults"]>(compile(vaultSource), {
    "@/lib/server/stellar": stellar, "@/lib/server/usdcRollout": rollout, "@/lib/vault-key": vaultKey,
  }, env);
  return { env, stellar, rollout, causeV5Rollout, causes, vaults, vaultKey, routes };
}

/** The registry exactly as production loads it after PR-06: the USDC ids pinned in lib/server/stellar.ts. */
export function pinnedRegistry(options: Omit<Parameters<typeof loadRegistry>[0] & object, "pin"> = {}): Registry {
  return loadRegistry({ ...options, pin: pinnedUsdcIds() });
}

/** A module whose every unlisted export throws when called, so a test notices any read it did not expect. */
export function strict<T extends Record<string, unknown>>(name: string, members: T): T {
  return new Proxy(members, {
    get(target, key) {
      if (typeof key === "symbol" || key === "__esModule" || key === "then") return Reflect.get(target, key);
      if (Object.hasOwn(target, key)) return target[key as keyof T];
      return () => { throw new Error(`Unexpected call ${name}.${key}`); };
    },
  });
}

export function transpiled(path: string) {
  return compile(source(path), path.endsWith(".tsx"));
}
