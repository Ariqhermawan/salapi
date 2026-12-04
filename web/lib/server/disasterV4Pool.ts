import "server-only";
import { StrKey } from "@stellar/stellar-sdk";
import { readContract } from "@/lib/server/stellar";
import { isLocalPreview } from "@/lib/local-preview";
import { publicVaultKey, vaultDeployment, type VaultDeployment } from "@/lib/server/vaultDeployments";
import type { UsdcRolloutPhase } from "@/lib/server/usdcRollout";

export type DisasterV4Config = { signers: string[]; token: string; cap_bps: number; timelock_ledgers: number };
export type DisasterV4Status = { balance: bigint; spent_24h: bigint; cap: bigint; allowance: bigint; paused: boolean; epoch: bigint; ledger: number; next_id: bigint };

function address(value: unknown): value is string {
  return typeof value === "string" && StrKey.isValidEd25519PublicKey(value);
}

/**
 * A pinned Disaster Vault v4 (lib/server/vaultDeployments.ts), checked against its Testnet controls: version 4, three
 * distinct signers, that vault's own token, a 20% cap and a 20-ledger timelock.
 */
export async function disasterV4Deployment(vault: VaultDeployment | null) {
  const id = vault?.contractId;
  if (!vault || !id) throw new Error("Disaster Vault v4 is awaiting deployment configuration");
  const [version, raw] = await Promise.all([readContract(id, "version"), readContract(id, "config")]);
  const cfg = raw as DisasterV4Config;
  if (version !== 4 || !cfg || !Array.isArray(cfg.signers) || cfg.signers.length !== 3
    || !cfg.signers.every(address) || new Set(cfg.signers).size !== 3 || cfg.token !== vault.tokenSac
    || cfg.cap_bps !== 2000 || cfg.timelock_ledgers !== 20)
    throw new Error("Configured contract does not match the Disaster Vault v4 Testnet controls");
  return { id, cfg, vault };
}

export function validDisasterV4Status(raw: unknown): raw is DisasterV4Status {
  const value = raw as Partial<DisasterV4Status> | null;
  return !!value && typeof value.balance === "bigint" && value.balance >= 0n
    && typeof value.spent_24h === "bigint" && value.spent_24h >= 0n
    && typeof value.cap === "bigint" && value.cap >= 0n && typeof value.allowance === "bigint"
    && value.allowance >= 0n && typeof value.paused === "boolean" && typeof value.epoch === "bigint"
    && Number.isSafeInteger(value.ledger) && typeof value.next_id === "bigint";
}

/**
 * The pool's public balance (no viewer, no session): what Home's Disaster Vault tile shows, with the vault's asset so
 * the tile formats it ("≈ $" from XLM, or exact "$" for USDC). [C8] The vault is chosen by the phase only
 * (publicVaultKey), never per user, because the route is cached at the edge: CB76 until the USDC catalog is listed.
 */
export async function readDisasterV4PublicBalance(phase?: UsdcRolloutPhase): Promise<{ ok: true; balance: string; asset: VaultDeployment["asset"] } | { ok: false }> {
  if (isLocalPreview) return { ok: false };
  try {
    const { id, vault } = await disasterV4Deployment(vaultDeployment(publicVaultKey(phase)));
    const raw = await readContract(id, "status");
    if (!validDisasterV4Status(raw)) return { ok: false };
    return { ok: true, balance: raw.balance.toString(), asset: vault.asset };
  } catch {
    return { ok: false };
  }
}
