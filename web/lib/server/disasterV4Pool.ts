import "server-only";
import { StrKey } from "@stellar/stellar-sdk";
import { CONTRACTS, disasterV4Id, readContract } from "@/lib/server/stellar";
import { isLocalPreview } from "@/lib/local-preview";

export type DisasterV4Config = { signers: string[]; token: string; cap_bps: number; timelock_ledgers: number };
export type DisasterV4Status = { balance: bigint; spent_24h: bigint; cap: bigint; allowance: bigint; paused: boolean; epoch: bigint; ledger: number; next_id: bigint };

function address(value: unknown): value is string {
  return typeof value === "string" && StrKey.isValidEd25519PublicKey(value);
}

/** The configured Disaster Vault v4 contract, checked against its pinned Testnet controls. */
export async function disasterV4Deployment() {
  const id = disasterV4Id();
  if (!id) throw new Error("Disaster Vault v4 is awaiting deployment configuration");
  const [version, raw] = await Promise.all([readContract(id, "version"), readContract(id, "config")]);
  const cfg = raw as DisasterV4Config;
  if (version !== 4 || !cfg || !Array.isArray(cfg.signers) || cfg.signers.length !== 3
    || !cfg.signers.every(address) || new Set(cfg.signers).size !== 3 || cfg.token !== CONTRACTS.tokenXlmSac
    || cfg.cap_bps !== 2000 || cfg.timelock_ledgers !== 20)
    throw new Error("Configured contract does not match the Disaster Vault v4 Testnet controls");
  return { id, cfg };
}

export function validDisasterV4Status(raw: unknown): raw is DisasterV4Status {
  const value = raw as Partial<DisasterV4Status> | null;
  return !!value && typeof value.balance === "bigint" && value.balance >= 0n
    && typeof value.spent_24h === "bigint" && value.spent_24h >= 0n
    && typeof value.cap === "bigint" && value.cap >= 0n && typeof value.allowance === "bigint"
    && value.allowance >= 0n && typeof value.paused === "boolean" && typeof value.epoch === "bigint"
    && Number.isSafeInteger(value.ledger) && typeof value.next_id === "bigint";
}

/** The pool's public balance (no viewer, no session): what Home's Disaster Vault tile shows. */
export async function readDisasterV4PublicBalance(): Promise<{ ok: true; balance: string } | { ok: false }> {
  if (isLocalPreview) return { ok: false };
  try {
    const { id } = await disasterV4Deployment();
    const raw = await readContract(id, "status");
    if (!validDisasterV4Status(raw)) return { ok: false };
    return { ok: true, balance: raw.balance.toString() };
  } catch {
    return { ok: false };
  }
}
