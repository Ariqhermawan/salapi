import "server-only";

import { createHash, randomBytes } from "node:crypto";
import { Keypair, Networks, type xdr } from "@stellar/stellar-sdk";
import { causeV2Struct } from "@/lib/cause-campaign-v2";
import { requireCauseDeployment } from "@/lib/server/causeDeployments";
import { readContract, sc } from "@/lib/server/stellar";

/*
 * The server's one-time permit for a Cause v5 withdrawal. The contract pays out only with it, so the server can stop
 * withdrawals by not signing. It fits one cause, one amount, one note and one index, for at most five minutes. This is
 * the only module that reads the permit key for Cause v5, and the key must be the one the contract was deployed with.
 */

const WITHDRAW_DOMAIN = "salapi:cause:v5:withdraw:1";
/** The contract's `MAX_ATTESTATION_AGE_SECONDS`. */
const PERMIT_SECONDS = 300n;
const HEX = (length: number) => new RegExp(`^[a-f0-9]{${length}}$`);
const NONCE = HEX(64), SIGNATURE = HEX(128), SECONDS = /^[1-9]\d{0,19}$/;

export type WithdrawTerms = { contractId: string; campaignId: bigint; gross: bigint; index: number; note: string };
/** What a review saves, so Confirm rebuilds the very same call. */
export type WithdrawPermit = { issuedAt: string; nonce: string; signature: string };

const sha256 = (value: string) => createHash("sha256").update(value, "utf8").digest();

function attestation({ contractId, campaignId, gross, index, note }: WithdrawTerms, issuedAt: bigint, nonce: string): xdr.ScVal {
  return causeV2Struct({
    domain: sc.str(WITHDRAW_DOMAIN), network_id: sc.bytes(sha256(Networks.TESTNET)), contract_id: sc.addr(contractId),
    campaign_id: sc.u64(campaignId), gross: sc.i128(gross), withdrawal_index: sc.u32(index), note_hash: sc.bytes(sha256(note)),
    issued_at: sc.u64(issuedAt), expires_at: sc.u64(issuedAt + PERMIT_SECONDS), nonce: sc.bytes(Buffer.from(nonce, "hex")),
  });
}

function permitKey(attestor: string): Keypair {
  const { attestorEnv } = requireCauseDeployment("v5");
  const secret = attestorEnv ? process.env[attestorEnv] : undefined;
  let key: Keypair | null = null;
  try { key = secret && secret === secret.trim() ? Keypair.fromSecret(secret) : null; } catch { /* the keyless error below */ }
  if (!key || Buffer.from(key.rawPublicKey()).toString("hex") !== attestor)
    throw new Error("Cause v5 withdrawal permits are not configured.");
  return key;
}

/** Signs a permit on the contract's own clock. `attestor` is the key read from the verified deployment. */
export async function signWithdrawPermit(terms: WithdrawTerms, attestor: string): Promise<WithdrawPermit> {
  const key = permitKey(attestor);
  const now = await readContract(terms.contractId, "clock");
  if (typeof now !== "bigint" || now <= 0n) throw new Error("The Testnet clock is unavailable.");
  const nonce = randomBytes(32).toString("hex");
  return { issuedAt: now.toString(), nonce, signature: Buffer.from(key.sign(attestation(terms, now, nonce).toXDR())).toString("hex") };
}

/** The arguments of the contract's `withdraw`, the same bytes for the same terms and permit. */
export function withdrawArgs(terms: WithdrawTerms, permit: WithdrawPermit): xdr.ScVal[] {
  if (!SECONDS.test(permit.issuedAt) || !NONCE.test(permit.nonce) || !SIGNATURE.test(permit.signature))
    throw new Error("The withdrawal permit is invalid.");
  return [sc.u64(terms.campaignId), sc.i128(terms.gross), sc.str(terms.note),
    attestation(terms, BigInt(permit.issuedAt), permit.nonce), sc.bytes(Buffer.from(permit.signature, "hex"))];
}
