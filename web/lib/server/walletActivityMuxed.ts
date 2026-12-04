import { StrKey } from "@stellar/stellar-sdk";

const MAX_MUXED_ID = 18_446_744_073_709_551_615n;
type RecordValue = Record<string, unknown>;
const object = (value: unknown): value is RecordValue => !!value && typeof value === "object" && !Array.isArray(value);

export type DecodedMuxedContract = { contractId: string; muxedId: string };

/** Decode a Protocol 30 W-address using the SDK's StrKey decoder and retain
 * the uint64 routing ID separately from the base contract address. */
export function decodeMuxedContractAddress(value: unknown): DecodedMuxedContract | null {
  if (typeof value !== "string" || !StrKey.isValidMuxedContract(value)) return null;
  const bytes = StrKey.decodeMuxedContract(value);
  if (bytes.length !== 40) return null;
  const baseAddress = StrKey.encodeContract(bytes.subarray(0, 32));
  const muxedId = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength).getBigUint64(32, false);
  return { contractId: baseAddress, muxedId: muxedId.toString() };
}

function normalizeMuxedId(value: unknown): string | null {
  let parsed: bigint;
  if (typeof value === "string" && /^\d{1,20}$/.test(value)) parsed = BigInt(value);
  else if (typeof value === "number" && Number.isSafeInteger(value) && value >= 0) parsed = BigInt(value);
  else return null;
  return parsed <= MAX_MUXED_ID ? parsed.toString() : null;
}

function matchesMuxedId(value: unknown, expected: string): boolean {
  const normalized = normalizeMuxedId(value);
  if (normalized !== null) return normalized === expected;
  // An imprecise JSON number must still agree with the rounded W address ID.
  return typeof value === "number" && value === Number(expected);
}

function normalizeEvent(event: RecordValue): RecordValue {
  const normalized = { ...event };
  for (const field of ["from", "to"] as const) {
    const address = normalized[field];
    if (typeof address === "string" && address.startsWith("W")) {
      const decoded = decodeMuxedContractAddress(address);
      if (!decoded) throw new Error("Invalid muxed contract address in Stellar activity");
      if (normalized[`${field}_muxed_id`] !== undefined
        && !matchesMuxedId(normalized[`${field}_muxed_id`], decoded.muxedId)) {
        throw new Error("Mismatched muxed contract ID in Stellar activity");
      }
      normalized[field] = decoded.contractId;
      normalized[`${field}_muxed_id`] = decoded.muxedId;
    } else if (typeof address === "string" && address.startsWith("C") && normalized[`${field}_muxed_id`] !== undefined) {
      const id = normalizeMuxedId(normalized[`${field}_muxed_id`]);
      if (id === null) throw new Error("Invalid muxed contract ID in Stellar activity");
      normalized[`${field}_muxed_id`] = id;
    }
  }

  // Horizon's Protocol 30 contract_credited effect supplies this pair even
  // when the balance-change destination is already represented as a C address.
  if (typeof normalized.contract_muxed === "string") {
    const muxed = normalized.contract_muxed;
    const decoded = decodeMuxedContractAddress(muxed);
    const hasReportedId = normalized.contract_muxed_id !== undefined;
    if (decoded && hasReportedId && !matchesMuxedId(normalized.contract_muxed_id, decoded.muxedId)) {
      throw new Error("Mismatched muxed contract ID in Stellar activity");
    }
    const id = decoded?.muxedId ?? normalizeMuxedId(normalized.contract_muxed_id);
    if (hasReportedId && id === null) throw new Error("Invalid muxed contract ID in Stellar activity");
    const contract = decoded?.contractId ?? muxed;
    if (id !== null && StrKey.isValidContract(contract) && (normalized.to === undefined || normalized.to === contract)) {
      if (normalized.to_muxed_id !== undefined && !matchesMuxedId(normalized.to_muxed_id, id)) {
        throw new Error("Mismatched muxed contract ID in Stellar activity");
      }
      normalized.to = contract;
      normalized.to_muxed_id = id;
    }
  }
  return normalized;
}

/** Normalize Horizon's W addresses before the browser-safe activity mapper
 * validates public account/contract addresses. */
export function normalizeMuxedContractActivity(records: unknown): unknown {
  if (!Array.isArray(records)) return records;
  return records.map(raw => {
    if (!object(raw) || !Array.isArray(raw.asset_balance_changes)) return raw;
    return {
      ...raw,
      asset_balance_changes: raw.asset_balance_changes.map(change => object(change) ? normalizeEvent(change) : change),
    };
  });
}
