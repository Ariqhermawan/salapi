import { StrKey, nativeToScVal, type xdr } from "@stellar/stellar-sdk";

export const CAUSE_V1_STATES = [
  "Funding", "Scheduled", "AwaitingProof", "InReview", "Approved", "Refundable", "Released", "Closed",
] as const;

export type CauseV1State = typeof CAUSE_V1_STATES[number];
export type CauseV1Stage = {
  amount: string;
  dueDate: string;
  title: string;
  funded: string;
  grossFunded: string;
  vaultFee: string;
  salapiFee: string;
  organizerFee: string;
  proofHash: string | null;
  proofUri: string;
  reviewDeadline: string;
  ratingsCount: number;
  ratingsSum: number;
  approved: boolean;
  released: boolean;
};

export type CauseV1Campaign = {
  id: string;
  config: {
    creator: string;
    beneficiary: string;
    token: string;
    organizerFeeBps: number;
    fundingDeadline: string;
    recurring: boolean;
  };
  title: string;
  category: string;
  summary: string;
  metadataUri: string;
  metadataHash: string;
  photoCount: number;
  createdAt: string;
  state: CauseV1State;
  total: string;
  netTotal: string;
  donorCount: number;
  goal: string;
  escrow: string;
  stages: CauseV1Stage[];
  currentStage: number;
  fundingClosedAt: string | null;
  lastReleaseAt: string | null;
  reviewDeadline: string;
  proofHash: string | null;
  proofUri: string;
  ratingsCount: number;
  ratingsSum: number;
  paused: boolean;
  unlisted: boolean;
};

const U32_MAX = 0xffff_ffff;
const U64_MAX = (1n << 64n) - 1n;
const I128_MAX = (1n << 127n) - 1n;

function object(value: unknown, label: string): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error(`Invalid Cause v1 ${label}.`);
  return value as Record<string, unknown>;
}

function unsigned(value: unknown, max: bigint, label: string, allowZero = true): bigint {
  const parsed = typeof value === "bigint" ? value
    : typeof value === "number" && Number.isSafeInteger(value) ? BigInt(value) : null;
  if (parsed === null || parsed < (allowZero ? 0n : 1n) || parsed > max) throw new Error(`Invalid Cause v1 ${label}.`);
  return parsed;
}

function u32(value: unknown, label: string): number {
  return Number(unsigned(value, BigInt(U32_MAX), label));
}

function amount(value: unknown, label: string): bigint {
  return unsigned(value, I128_MAX, label);
}

function address(value: unknown, label: string): string {
  if (typeof value !== "string" || !StrKey.isValidEd25519PublicKey(value)) throw new Error(`Invalid Cause v1 ${label}.`);
  return value;
}

function contractAddress(value: unknown, label: string): string {
  if (typeof value !== "string" || !StrKey.isValidContract(value)) throw new Error(`Invalid Cause v1 ${label}.`);
  return value;
}

function text(value: unknown, label: string, minBytes: number, maxBytes: number): string {
  if (typeof value !== "string") throw new Error(`Invalid Cause v1 ${label}.`);
  const bytes = new TextEncoder().encode(value).length;
  if (bytes < minBytes || bytes > maxBytes || value.trim() !== value) throw new Error(`Invalid Cause v1 ${label}.`);
  return value;
}

function hash(value: unknown, label: string, optional = false): string | null {
  if (value === null && optional) return null;
  if (!(value instanceof Uint8Array) || value.length !== 32 || value.every(byte => byte === 0))
    throw new Error(`Invalid Cause v1 ${label}.`);
  return Buffer.from(value).toString("hex");
}

function unitState(value: unknown): CauseV1State {
  const variant = Array.isArray(value) && value.length === 1 ? value[0] : value;
  if (typeof variant !== "string" || !CAUSE_V1_STATES.includes(variant as CauseV1State))
    throw new Error("Invalid Cause v1 state.");
  return variant as CauseV1State;
}

function httpsUri(value: unknown, label: string): string {
  if (typeof value !== "string" || value.length > 512) throw new Error(`Invalid Cause v1 ${label}.`);
  let uri: URL;
  try { uri = new URL(value); } catch { throw new Error(`Invalid Cause v1 ${label}.`); }
  if (uri.protocol !== "https:" || uri.username || uri.password || uri.href.length > 512) throw new Error(`Invalid Cause v1 ${label}.`);
  return uri.href;
}

function optionalUri(value: unknown, label: string): string {
  if (value === "") return "";
  return httpsUri(value, label);
}

function nullableU64(value: unknown, label: string): string | null {
  if (value === null) return null;
  return unsigned(value, U64_MAX, label).toString();
}

function stage(value: unknown, index: number): CauseV1Stage {
  const raw = object(value, `stage ${index + 1}`);
  const result = {
    amount: amount(raw.amount, "stage amount").toString(),
    dueDate: unsigned(raw.due_date, U64_MAX, "stage due date").toString(),
    title: text(raw.title, "stage title", 2, 40),
    funded: amount(raw.funded, "stage funded amount").toString(),
    grossFunded: amount(raw.gross_funded, "stage gross funded amount").toString(),
    vaultFee: amount(raw.vault_fee, "stage Vault fee").toString(),
    salapiFee: amount(raw.salapi_fee, "stage Salapi fee").toString(),
    organizerFee: amount(raw.organizer_fee, "stage organizer fee").toString(),
    proofHash: hash(raw.proof_hash, "stage proof hash", true),
    proofUri: optionalUri(raw.proof_uri, "stage proof URI"),
    reviewDeadline: unsigned(raw.review_deadline, U64_MAX, "stage review deadline").toString(),
    ratingsCount: u32(raw.ratings_count, "stage rating count"),
    ratingsSum: u32(raw.ratings_sum, "stage rating total"),
    approved: raw.approved,
    released: raw.released,
  };
  const net = BigInt(result.funded);
  const gross = BigInt(result.grossFunded);
  const fees = BigInt(result.vaultFee) + BigInt(result.salapiFee) + BigInt(result.organizerFee);
  if (gross !== net + fees || result.ratingsCount > 3 || result.ratingsSum < result.ratingsCount
    || result.ratingsSum > result.ratingsCount * 5 || typeof result.approved !== "boolean" || typeof result.released !== "boolean"
    || (result.proofHash === null) !== (result.proofUri === "")) throw new Error(`Invalid Cause v1 stage ${index + 1}.`);
  return result as CauseV1Stage;
}

/** Convert Soroban's native struct into a bounded public DTO. Never pass raw RPC objects to UI code. */
export function parseCauseV1Campaign(value: unknown): CauseV1Campaign {
  const raw = object(value, "campaign");
  const config = object(raw.config, "configuration");
  const state = unitState(raw.state);
  const stages = Array.isArray(raw.stages) ? raw.stages.map(stage) : null;
  if (!stages || stages.length < 1 || stages.length > 6) throw new Error("Invalid Cause v1 stages.");
  const recurring = config.recurring;
  const organizerFeeBps = u32(config.organizer_fee_bps, "organizer fee");
  const result: CauseV1Campaign = {
    id: unsigned(raw.id, U64_MAX, "ID", false).toString(),
    config: {
      creator: address(config.creator, "organizer"),
      beneficiary: address(config.beneficiary, "beneficiary"),
      token: contractAddress(config.token, "token"),
      organizerFeeBps,
      fundingDeadline: unsigned(config.funding_deadline, U64_MAX, "funding deadline", false).toString(),
      recurring: recurring as boolean,
    },
    title: text(raw.title, "title", 3, 90),
    category: text(raw.category, "category", 1, 40),
    summary: text(raw.summary, "summary", 40, 280),
    metadataUri: httpsUri(raw.metadata_uri, "metadata URI"),
    metadataHash: hash(raw.metadata_hash, "metadata hash")!,
    photoCount: u32(raw.photo_count, "photo count"),
    createdAt: unsigned(raw.created_at, U64_MAX, "creation time", false).toString(),
    state,
    total: amount(raw.total, "total donations").toString(),
    netTotal: amount(raw.net_total, "net donations").toString(),
    donorCount: u32(raw.donor_count, "donor count"),
    goal: amount(raw.goal, "goal",).toString(),
    escrow: amount(raw.escrow, "escrow").toString(),
    stages,
    currentStage: u32(raw.current_stage, "current stage"),
    fundingClosedAt: nullableU64(raw.funding_closed_at, "funding close time"),
    lastReleaseAt: nullableU64(raw.last_release_at, "last release time"),
    reviewDeadline: unsigned(raw.review_deadline, U64_MAX, "review deadline").toString(),
    proofHash: hash(raw.proof_hash, "proof hash", true),
    proofUri: optionalUri(raw.proof_uri, "proof URI"),
    ratingsCount: u32(raw.ratings_count, "rating count"),
    ratingsSum: u32(raw.ratings_sum, "rating total"),
    paused: raw.paused as boolean,
    unlisted: raw.unlisted as boolean,
  };
  const goal = stages.reduce((total, item) => total + BigInt(item.amount), 0n);
  if (typeof recurring !== "boolean" || organizerFeeBps > 500 || organizerFeeBps % 50 !== 0
    || result.photoCount < 3 || result.photoCount > 7
    || (recurring ? stages.length < 2 : stages.length !== 1) || goal !== BigInt(result.goal)
    || stages.some(item => !recurring && BigInt(item.dueDate) !== 0n)
    || BigInt(result.netTotal) > BigInt(result.total) || BigInt(result.escrow) > BigInt(result.total)
    || result.currentStage > stages.length || result.donorCount > 1_000_000_000
    || result.ratingsCount > 3 || result.ratingsSum < result.ratingsCount || result.ratingsSum > result.ratingsCount * 5
    || typeof result.paused !== "boolean" || typeof result.unlisted !== "boolean"
    || (result.proofHash === null) !== (result.proofUri === "")) throw new Error("Invalid Cause v1 campaign state.");
  return result;
}

// Rust contract structs use Symbol keys; preserve their field names and order in the XDR map.
export function causeV1Struct(fields: Record<string, xdr.ScVal | xdr.ScVal[]>): xdr.ScVal {
  return nativeToScVal(fields, { type: Object.fromEntries(Object.keys(fields).map(key => [key, ["symbol", null]])) });
}
