/**
 * Loads the real USDC rollout switch and deployment registries (lib/server/usdcRollout.ts, causeDeployments.ts,
 * vaultDeployments.ts, lib/vault-key.ts) in an isolated context, with the Stellar layer stubbed and a mutable
 * environment. `pin` simulates PR-06 by replacing the `contractId: null` of the v3 / usdc-v4 entries in the source,
 * so the tests also prove those entries exist unpinned today.
 */
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import ts from "typescript";
import * as sdk from "@stellar/stellar-sdk";

export const source = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");
const compile = (code: string) => ts.transpileModule(code, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText;

const contract = (byte: number) => sdk.StrKey.encodeContract(Buffer.alloc(32, byte));
export const IDS = {
  v1: "CBXKHSDDOZPMPXSKVQ6IYWGZFJK44PGOY6MEGAL7Y7NQTZHSMC7CC2WD",
  v2: "CABBME6VEIDBDUKDBRFIUMN7F2SP53LUR5MC5YALRVZVAMZTCEH2RD6Z",
  legacyVault: "CB76BBGXPLCIFI2B6A5CTP2RHXARQY3YY77Q3K3OHXTR77UYDI4ZC4VK",
  v3: contract(31),
  usdcVault: contract(32),
  xlmSac: "CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC",
  usdcSac: "CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA",
} as const;

const V3_UNPINNED = `{ key: "v3", contractId: null,`;
const USDC_VAULT_UNPINNED = `{ key: "usdc-v4", contractId: null,`;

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
  causes: typeof import("../lib/server/causeDeployments.ts");
  vaults: typeof import("../lib/server/vaultDeployments.ts");
  vaultKey: typeof import("../lib/vault-key.ts");
};

/**
 * `v1`/`v2`/`legacyVault` stand for what causeCampaignV1Id(), causeCampaignV2Id() and disasterV4Id() return (null =
 * unset or disabled, as CI's DISASTER_V4_CONTRACT=not-a-contract does).
 */
export function loadRegistry(options: { env?: Record<string, string | undefined>; pin?: { v3?: string; usdcVault?: string };
  v1?: string | null; v2?: string | null; legacyVault?: string | null } = {}): Registry {
  const env: Record<string, string | undefined> = { ...options.env };
  let causeSource = source("../lib/server/causeDeployments.ts");
  let vaultSource = source("../lib/server/vaultDeployments.ts");
  if (!causeSource.includes(V3_UNPINNED) || !vaultSource.includes(USDC_VAULT_UNPINNED))
    throw new Error("The v3 and usdc-v4 registry entries must exist with contractId: null until PR-06 pins them.");
  if (options.pin?.v3) causeSource = causeSource.replace(V3_UNPINNED, `{ key: "v3", contractId: ${JSON.stringify(options.pin.v3)},`);
  if (options.pin?.usdcVault)
    vaultSource = vaultSource.replace(USDC_VAULT_UNPINNED, `{ key: "usdc-v4", contractId: ${JSON.stringify(options.pin.usdcVault)},`);
  const stellar = {
    CONTRACTS: { tokenXlmSac: IDS.xlmSac, tokenUsdcSac: IDS.usdcSac },
    causeCampaignV1Id: () => options.v1 === undefined ? IDS.v1 : options.v1,
    causeCampaignV2Id: () => options.v2 === undefined ? IDS.v2 : options.v2,
    disasterV4Id: () => options.legacyVault === undefined ? IDS.legacyVault : options.legacyVault,
  };
  const vaultKey = run<Registry["vaultKey"]>(compile(source("../lib/vault-key.ts")), {}, env);
  const rollout = run<Registry["rollout"]>(compile(source("../lib/server/usdcRollout.ts")), {}, env);
  const causes = run<Registry["causes"]>(compile(causeSource), {
    "@/lib/server/stellar": stellar, "@/lib/server/usdcRollout": rollout, "@/lib/vault-key": vaultKey,
  }, env);
  const vaults = run<Registry["vaults"]>(compile(vaultSource), {
    "@/lib/server/stellar": stellar, "@/lib/server/usdcRollout": rollout, "@/lib/vault-key": vaultKey,
  }, env);
  return { env, stellar, rollout, causes, vaults, vaultKey };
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
  return compile(source(path));
}
