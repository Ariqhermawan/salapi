import { StrKey } from "@stellar/stellar-sdk";
import { pool } from "./cause-v5-money.ts";
import type { CauseV5State } from "./cause-v5-view.ts";

// The strict reader of contracts/cause-campaign-v5 records. Amounts stay bigint; lib/cause-v5-view-model.ts turns them
// into digit strings for the screens. A record that breaks the contract's own rules is refused, never repaired.

const STATES: readonly CauseV5State[] = ["Open", "Paused", "Ended", "Refunding", "Closed", "Frozen"];
const MAX_U32 = 0xffff_ffff;
const MAX_U64 = (1n << 64n) - 1n;
const MAX_I128 = (1n << 127n) - 1n;

export type CauseV5Campaign = {
  id: bigint;
  creator: string;
  causeWallet: string;
  token: string;
  organizerFeeBps: number;
  goal: bigint;
  deadline: bigint;
  title: string;
  category: string;
  summary: string;
  metadataUri: string;
  metadataHash: string;
  photoCount: number;
  createdAt: bigint;
  /** Created under the Testnet waiver, not a real identity check. */
  kycWaived: boolean;
  state: CauseV5State;
  donated: bigint;
  donorCount: number;
  tips: bigint;
  withdrawn: bigint;
  withdrawalCount: number;
  refunded: bigint;
  forfeited: bigint;
  /** Never taken out, refunded, forfeited or swept to the Vault: what is still in the cause, gross. */
  pool: bigint;
  /** Organizer fees and net tips waiting for a proof. */
  incomeHeld: bigint;
  /** The organizer fees within `incomeHeld`. After a freeze or a sweep it may be more than `incomeHeld`:
   *  the contract then keeps it only as its cap on fee refunds. */
  feeHeld: bigint;
  /** Taken out since the latest proof: 0 right after one. */
  feeBase: bigint;
  incomeClaimable: bigint;
  incomeClaimed: bigint;
  proofCount: number;
  lastProofAt: bigint | null;
  frozenAt: bigint | null;
  unlisted: boolean;
};

const invalid = (field: string): never => { throw new Error(`Invalid Cause v5 ${field}.`); };

function record(value: unknown, field: string): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value) && !(value instanceof Uint8Array)
    ? value as Record<string, unknown> : invalid(field);
}

/** An i128 or u64. scValToNative answers bigint for both, so a number means this is not the ABI this file reads. */
function big(raw: Record<string, unknown>, field: string, max: bigint): bigint {
  const value = raw[field];
  return typeof value === "bigint" && value >= 0n && value <= max ? value : invalid(field);
}

function u32(raw: Record<string, unknown>, field: string): number {
  const value = raw[field];
  return typeof value === "number" && value >= 0 && value <= MAX_U32 && value % 1 === 0 ? value : invalid(field);
}

function flag(raw: Record<string, unknown>, field: string): boolean {
  const value = raw[field];
  return typeof value === "boolean" ? value : invalid(field);
}

/** The contract limits a text by its bytes and does not ask for UTF-8. Text that is not UTF-8 arrives here as bytes: it is
 *  read with replacement characters, because refusing it would hide a cause that holds money. */
function text(raw: Record<string, unknown>, field: string, min: number, max: number): string {
  const value = raw[field];
  const bytes = typeof value === "string" ? new TextEncoder().encode(value) : value;
  if (!(bytes instanceof Uint8Array) || bytes.length < min || bytes.length > max) return invalid(field);
  return typeof value === "string" ? value : new TextDecoder().decode(bytes);
}

function time(raw: Record<string, unknown>, field: string): bigint | null {
  return raw[field] === null || raw[field] === undefined ? null : big(raw, field, MAX_U64);
}

/** A unit enum variant arrives as `["Open"]`. */
function stateOf(value: unknown): CauseV5State {
  const name = Array.isArray(value) && value.length === 1 ? value[0] : value;
  return STATES.find(state => state === name) ?? invalid("state");
}

/** `campaign(id)`, checked field by field. Extra contract fields this app does not use are ignored. */
export function parseCauseV5Campaign(value: unknown): CauseV5Campaign {
  const raw = record(value, "campaign");
  const config = record(raw.config, "config");
  const creator = config.creator, causeWallet = config.cause_wallet, token = config.token, hash = raw.metadata_hash;
  if (typeof creator !== "string" || !StrKey.isValidEd25519PublicKey(creator) && !StrKey.isValidContract(creator)) return invalid("creator");
  if (typeof causeWallet !== "string" || !StrKey.isValidEd25519PublicKey(causeWallet)) return invalid("cause wallet");
  if (typeof token !== "string" || !StrKey.isValidContract(token)) return invalid("token");
  if (!(hash instanceof Uint8Array) || hash.length !== 32 || hash.every(byte => byte === 0)) return invalid("metadata hash");
  const organizerFeeBps = u32(config, "organizer_fee_bps");
  if (organizerFeeBps > 500 || organizerFeeBps % 50 !== 0) return invalid("organizer fee");
  const id = big(raw, "id", MAX_U64);
  if (id === 0n) return invalid("id");
  const money = { donated: big(raw, "donated", MAX_I128), withdrawn: big(raw, "withdrawn", MAX_I128),
    refunded: big(raw, "refunded", MAX_I128), forfeited: big(raw, "forfeited", MAX_I128) };
  if (pool(money) < 0n) return invalid("balance");
  // A sweep sends the rest to the Vault and leaves the contract's own counters as they were.
  const left = time(raw, "swept_at") === null ? pool(money) : 0n;
  return {
    ...money, id, creator, causeWallet, token, organizerFeeBps, pool: left,
    goal: big(config, "goal", MAX_I128), deadline: big(config, "deadline", MAX_U64),
    title: text(raw, "title", 3, 90), category: text(raw, "category", 1, 40), summary: text(raw, "summary", 40, 280),
    metadataUri: text(raw, "metadata_uri", 1, 512), metadataHash: Buffer.from(hash).toString("hex"),
    photoCount: u32(raw, "photo_count"), createdAt: big(raw, "created_at", MAX_U64), kycWaived: flag(raw, "kyc_waived"),
    state: stateOf(raw.state), donorCount: u32(raw, "donor_count"), tips: big(raw, "tips", MAX_I128),
    withdrawalCount: u32(raw, "withdrawal_count"), incomeHeld: big(raw, "income_held", MAX_I128),
    feeHeld: big(raw, "fee_held", MAX_I128), feeBase: big(raw, "fee_base", MAX_I128),
    incomeClaimable: big(raw, "income_claimable", MAX_I128), incomeClaimed: big(raw, "income_claimed", MAX_I128),
    proofCount: u32(raw, "proof_count"), lastProofAt: time(raw, "last_proof_at"), frozenAt: time(raw, "frozen_at"),
    unlisted: flag(raw, "unlisted"),
  };
}

/** The contract's `REFUND_DELAY_SECONDS`: withdrawals stay open for 60 days after the deadline, then refunds open. */
const REFUND_DELAY_SECONDS = 5_184_000n;

/** The second withdrawals close (contract `refund_open`): 60 days after the deadline, or at once on a freeze. */
export function withdrawClosesAt(campaign: Pick<CauseV5Campaign, "deadline" | "frozenAt">): bigint {
  return campaign.frozenAt ?? campaign.deadline + REFUND_DELAY_SECONDS;
}

/** The contract's `REFUND_WINDOW_SECONDS`: donors have 365 days, then anyone may sweep the rest to the Vault. */
const REFUND_WINDOW_SECONDS = 31_536_000n;

/** The second refunds close (contract `refund_close`). They open the moment withdrawals close. */
export function refundClosesAt(campaign: Pick<CauseV5Campaign, "deadline" | "frozenAt">): bigint {
  return withdrawClosesAt(campaign) + REFUND_WINDOW_SECONDS;
}
