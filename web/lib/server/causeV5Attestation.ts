import "server-only";

import { createHash, randomBytes } from "node:crypto";
import { Keypair, Networks, type xdr } from "@stellar/stellar-sdk";
import { causeV2Struct } from "@/lib/cause-campaign-v2";
import { requireCauseDeployment } from "@/lib/server/causeDeployments";
import { readContract, sc } from "@/lib/server/stellar";

/*
 * The server's one-time permits for Cause v5, each good for at most five minutes. The contract pays out only with a
 * withdraw permit (one cause, one amount, one note, one index), so the server can stop withdrawals by not signing, and it
 * creates a cause only with a create permit (one organizer, one cause wallet, one metadata hash). This is the only module
 * that reads the permit key for Cause v5, and the key must be the one the contract was deployed with.
 */

const WITHDRAW_DOMAIN = "salapi:cause:v5:withdraw:1", CREATE_DOMAIN = "salapi:cause:v5:create:1";
/** The contract's `MAX_ATTESTATION_AGE_SECONDS`. */
const PERMIT_SECONDS = 300n;
const HEX = (length: number) => new RegExp(`^[a-f0-9]{${length}}$`);
const NONCE = HEX(64), SIGNATURE = HEX(128), SECONDS = /^[1-9]\d{0,19}$/;

export type WithdrawTerms = { contractId: string; campaignId: bigint; gross: bigint; index: number; note: string };
/** Everything the contract's `create` takes. Every text limit there is in bytes. */
export type CreateTerms = { contractId: string; creator: string; causeWallet: string; token: string; organizerFeeBps: number; goal: bigint; deadline: bigint;
  title: string; category: string; summary: string; metadataUri: string; metadataHash: string; photoCount: number;
  /** The organizer's identity was not checked: Testnet only, and the contract says so on the cause forever. */
  testnetWaiver: boolean };
/** What a review saves, so Confirm rebuilds the very same call. */
export type CauseV5Permit = { issuedAt: string; nonce: string; signature: string };

const sha256 = (value: string) => createHash("sha256").update(value, "utf8").digest();

type Message = (issuedAt: bigint, nonce: string) => xdr.ScVal;

const message = (domain: string, contractId: string, terms: Record<string, xdr.ScVal>): Message => (issuedAt, nonce) => causeV2Struct({
  domain: sc.str(domain), network_id: sc.bytes(sha256(Networks.TESTNET)), contract_id: sc.addr(contractId), ...terms,
  issued_at: sc.u64(issuedAt), expires_at: sc.u64(issuedAt + PERMIT_SECONDS), nonce: sc.bytes(Buffer.from(nonce, "hex")),
});

const withdrawMessage = ({ contractId, campaignId, gross, index, note }: WithdrawTerms): Message => message(WITHDRAW_DOMAIN, contractId, {
  campaign_id: sc.u64(campaignId), gross: sc.i128(gross), withdrawal_index: sc.u32(index), note_hash: sc.bytes(sha256(note)) });

const createMessage = ({ contractId, creator, causeWallet, metadataHash, testnetWaiver }: CreateTerms): Message => message(CREATE_DOMAIN, contractId, {
  creator: sc.addr(creator), cause_wallet: sc.addr(causeWallet), metadata_hash: sc.bytes(Buffer.from(metadataHash, "hex")), testnet_waiver: sc.bool(testnetWaiver) });

/** The reason goes to the server log only, and names a wrong key by its public address: never the secret. */
function permitKey(attestor: string): Keypair {
  const { attestorEnv } = requireCauseDeployment("v5");
  const secret = attestorEnv ? process.env[attestorEnv]?.trim() : undefined;
  const refused = (why: string) => new Error(`Cause v5 permits are not configured: ${attestorEnv} ${why}.`);
  if (!secret) throw refused("is missing");
  let key: Keypair;
  try { key = Keypair.fromSecret(secret); } catch { throw refused("is not a Stellar secret key"); }
  if (Buffer.from(key.rawPublicKey()).toString("hex") !== attestor) throw refused(`belongs to ${key.publicKey()}, not to the key in the contract`);
  return key;
}

/** Throws when this server cannot sign for the contract, so nothing is made for a launch that cannot go through. */
export const requirePermitKey = (attestor: string): void => { permitKey(attestor); };

/** The contract's own clock, in seconds. */
export async function contractClock(contractId: string): Promise<bigint> {
  const now = await readContract(contractId, "clock");
  if (typeof now !== "bigint" || now <= 0n) throw new Error("The Testnet clock is unavailable.");
  return now;
}

/** Signs a permit at `now`, the contract's own clock. `attestor` is the key read from the verified deployment. */
function sign(build: Message, attestor: string, now: bigint): CauseV5Permit {
  const nonce = randomBytes(32).toString("hex");
  return { issuedAt: now.toString(), nonce, signature: Buffer.from(permitKey(attestor).sign(build(now, nonce).toXDR())).toString("hex") };
}

/** The permit as the contract's last two arguments, the same bytes for the same terms and permit. */
function signed(build: Message, permit: CauseV5Permit): xdr.ScVal[] {
  if (!SECONDS.test(permit.issuedAt) || !NONCE.test(permit.nonce) || !SIGNATURE.test(permit.signature))
    throw new Error("The Cause v5 permit is invalid.");
  return [build(BigInt(permit.issuedAt), permit.nonce), sc.bytes(Buffer.from(permit.signature, "hex"))];
}

export const signWithdrawPermit = async (terms: WithdrawTerms, attestor: string): Promise<CauseV5Permit> =>
  sign(withdrawMessage(terms), attestor, await contractClock(terms.contractId));

/** The arguments of the contract's `withdraw`. */
export const withdrawArgs = (terms: WithdrawTerms, permit: CauseV5Permit): xdr.ScVal[] =>
  [sc.u64(terms.campaignId), sc.i128(terms.gross), sc.str(terms.note), ...signed(withdrawMessage(terms), permit)];

export const signCreatePermit = (terms: CreateTerms, attestor: string, now: bigint): CauseV5Permit => sign(createMessage(terms), attestor, now);

/** The arguments of the contract's `create`. */
export function createArgs(terms: CreateTerms, permit: CauseV5Permit): xdr.ScVal[] {
  const config = causeV2Struct({ creator: sc.addr(terms.creator), cause_wallet: sc.addr(terms.causeWallet), token: sc.addr(terms.token),
    organizer_fee_bps: sc.u32(terms.organizerFeeBps), goal: sc.i128(terms.goal), deadline: sc.u64(terms.deadline) });
  return [config, sc.str(terms.title), sc.str(terms.category), sc.str(terms.summary), sc.str(terms.metadataUri),
    sc.bytes(Buffer.from(terms.metadataHash, "hex")), sc.u32(terms.photoCount), ...signed(createMessage(terms), permit)];
}
