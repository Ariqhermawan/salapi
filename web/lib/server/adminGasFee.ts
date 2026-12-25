import "server-only";
import { StrKey } from "@stellar/stellar-sdk";
import { availableBalanceFromHorizon } from "@/lib/available-balance";
import { createSupabaseAdmin } from "@/lib/supabase/admin";
import { HORIZON, networkFeeSponsor } from "@/lib/server/stellar";
import { NEW_ACCOUNT_MIN_XLM, sponsorPolicy } from "@/lib/server/networkFeeSponsor";
import { gasFeeWindowStart, type GasFeeAccount, type GasFeeData, type SponsorLimits } from "@/lib/admin-gas-fee";
import type { FeeLedger } from "@/lib/admin-money";

// The network-fee sponsor's setting and balance, and how many envelopes the app recorded (network_fee_sponsorships) that
// never reached Stellar: for the admin's Gas fee page beside the stored ledger, and for the daily digest, which reads what
// the sponsor paid from Horizon itself. Read-only: nothing is signed or written.

const TIMEOUT_MS = 5_000;
const PAGE = 200;
// ponytail: at most 5 Horizon pages (1,000 sponsor transactions) a digest, which reads a day of them. Read the fee ledger
// there too once a day has more.
const MAX_PAGES = 5;
// PostgREST returns at most 1,000 rows a request; the app's records are read in pages of that, up to the same 5.
const RECORD_PAGE = 1_000;
// A recorded envelope younger than this may still be on its way to the ledger.
const LANDING_GRACE_MS = 5 * 60_000;

/** null: Horizon's own "not found" (there is no such account or transaction). Any other failure throws, also a 404 from
 *  anything in front of Horizon, which says nothing about the record. */
export async function horizon(pathOrUrl: string): Promise<unknown> {
  // Paging links come from Horizon's response: follow them only on Horizon itself.
  const url = pathOrUrl.startsWith(`${HORIZON}/`) ? pathOrUrl : `${HORIZON}/${pathOrUrl}`;
  const response = await fetch(url, { cache: "no-store", redirect: "error", signal: AbortSignal.timeout(TIMEOUT_MS) });
  if (response.status === 404 && String((await response.json() as { type?: unknown }).type).endsWith("/not_found")) return null;
  if (!response.ok) throw new Error("Horizon read failed");
  return response.json();
}

/** The sponsor's address: the derived key while it can be used, else NETWORK_FEE_SPONSOR_PUBLIC when that is valid. */
export function sponsorConfig() {
  const live = networkFeeSponsor();
  // Read the key and cap even with the mode off, so the panel still shows the account after a rollback.
  const probe = live.state === "on" ? live : networkFeeSponsor({ ...process.env, NETWORK_FEE_SPONSOR_MODE: "on" });
  const declared = (process.env.NETWORK_FEE_SPONSOR_PUBLIC ?? "").trim();
  const sponsor = probe.state === "on" ? probe.publicKey : StrKey.isValidEd25519PublicKey(declared) ? declared : null;
  // The cap is only known through a usable key: shown as unknown rather than as a default the env may override.
  return { mode: live.state, sponsor, capStroops: probe.state === "on" ? probe.maxFeeStroops : null };
}

async function readAccount(sponsor: string): Promise<GasFeeAccount | "missing" | null> {
  try {
    const [account, ledgers] = await Promise.all([horizon(`accounts/${sponsor}`), horizon("ledgers?order=desc&limit=1")]);
    if (account === null) return "missing";
    const ledger = (ledgers as { _embedded?: { records?: unknown[] } })?._embedded?.records?.[0];
    const balance = availableBalanceFromHorizon(account, ledger, sponsor);
    if (!balance) return null;
    return {
      nativeStroops: BigInt(balance.nativeStroops),
      availableStroops: BigInt(balance.availableStroops),
      sponsoring: (account as { num_sponsoring: number }).num_sponsoring,
      baseReserveStroops: BigInt((ledger as { base_reserve_in_stroops: number }).base_reserve_in_stroops),
    };
  } catch { return null; }
}

type HorizonTx = { hash?: unknown; created_at?: unknown; fee_account?: unknown; fee_charged?: unknown };

/** Every transaction the sponsor took part in since `since`, newest first; null when Horizon cannot be read. */
async function readTransactions(sponsor: string, since: number): Promise<{ records: HorizonTx[]; truncated: boolean } | null> {
  const records: HorizonTx[] = [];
  let next = `accounts/${sponsor}/transactions?order=desc&limit=${PAGE}&include_failed=true`;
  try {
    for (let page = 0; page < MAX_PAGES; page++) {
      const body = await horizon(next) as { _embedded?: { records?: HorizonTx[] }; _links?: { next?: { href?: unknown } } } | null;
      // An account Horizon does not know has no transactions (readAccount reports it as missing).
      if (body === null && page === 0) return { records, truncated: false };
      const batch = body?._embedded?.records;
      if (!Array.isArray(batch)) return null;
      for (const record of batch) {
        if (typeof record?.created_at !== "string" || Date.parse(record.created_at) < since) return { records, truncated: false };
        records.push(record);
      }
      const href = body?._links?.next?.href;
      if (batch.length < PAGE || typeof href !== "string") return { records, truncated: false };
      next = href;
    }
    return { records, truncated: true };
  } catch { return null; }
}

type Recorded = { outer_hash: string; created_at: string };

/** The app's record of every envelope since `since`, newest first; null when it cannot be read. */
async function readRecorded(since: number): Promise<{ rows: Recorded[]; truncated: boolean } | null> {
  const admin = createSupabaseAdmin();
  const rows: Recorded[] = [];
  try {
    for (let page = 0; page < MAX_PAGES; page++) {
      const { data, error } = await admin.from("network_fee_sponsorships").select("outer_hash, created_at")
        .gte("created_at", new Date(since).toISOString()).order("created_at", { ascending: false }).order("outer_hash")
        .range(page * RECORD_PAGE, (page + 1) * RECORD_PAGE - 1).abortSignal(AbortSignal.timeout(TIMEOUT_MS));
      if (error || !data) return null;
      rows.push(...(data as Recorded[]));
      if (data.length < RECORD_PAGE) return { rows, truncated: false };
    }
    return { rows, truncated: true };
  } catch { return null; }
}

/** Envelopes recorded before submission that never reached the ledger. Null unless both were read whole. By hash, because
 *  offset paging can read a row twice while new envelopes are being recorded. */
function neverLanded(recorded: { rows: Recorded[]; truncated: boolean } | null, landed: ReadonlySet<unknown> | null, now: Date): number | null {
  return recorded && !recorded.truncated && landed ? new Set(recorded.rows.filter(row => !landed.has(row.outer_hash)
    && now.getTime() - Date.parse(row.created_at) > LANDING_GRACE_MS).map(row => row.outer_hash)).size : null;
}

function sponsorSetting() {
  const { mode, sponsor, capStroops } = sponsorConfig(), policy = sponsorPolicy();
  return { sponsor, setting: { mode, capStroops, dailyLimit: policy.dailyLimit, floorStroops: policy.minXlmStroops, signupFloorStroops: NEW_ACCOUNT_MIN_XLM * 10_000_000n } };
}

/** The limits as they were last read with a balance, for a page that opens from what is stored and does not wait for Horizon. */
const KEPT_MS = 5 * 60_000;
let kept: { at: string; limits: SponsorLimits } | null = null;
export const lastSponsorLimits = () => kept && Date.now() - Date.parse(kept.at) < KEPT_MS ? kept : null;

/** The limits without asking Stellar: the server's setting, with the balance when that was read a moment ago. */
export const knownSponsorLimits = (): SponsorLimits => lastSponsorLimits()?.limits ?? { ...sponsorSetting().setting, account: null, unlanded: null };

/** The Gas fee page's: `ledger` is the one the page is reading at the same moment, and says which envelopes landed. */
export async function loadSponsorLimits(ledger: Promise<FeeLedger | null>, now = new Date()): Promise<SponsorLimits> {
  const { sponsor, setting } = sponsorSetting();
  // No address: nothing was read, so nothing is claimed.
  if (!sponsor) return { ...setting, account: null, unlanded: null };
  const [account, recorded, stored] = await Promise.all([readAccount(sponsor), readRecorded(gasFeeWindowStart(now)), ledger]);
  const limits = { ...setting, account, unlanded: neverLanded(recorded, stored?.caughtUp ? new Set(stored.rows.map(row => row.hash)) : null, now) };
  if (account) kept = { at: new Date().toISOString(), limits };
  return limits;
}

export async function loadGasFeeData(now = new Date()): Promise<GasFeeData> {
  const { sponsor, setting } = sponsorSetting();
  if (!sponsor) return { ...setting, account: null, history: null, unlanded: null };
  const since = gasFeeWindowStart(now);
  const [account, read, recorded] = await Promise.all([readAccount(sponsor), readTransactions(sponsor, since), readRecorded(since)]);
  const history = read && read.records.flatMap(record =>
    // Only what the sponsor paid for: a Friendbot top-up or an incoming payment has another fee account.
    record.fee_account === sponsor && typeof record.fee_charged === "string" && /^\d{1,12}$/.test(record.fee_charged)
      ? [{ at: record.created_at as string, feeStroops: BigInt(record.fee_charged) }] : []);
  // A missing account (Testnet reset, or never funded) has no history to compare against.
  const landed = read && !read.truncated && account !== "missing" ? new Set(read.records.map(record => record.hash)) : null;
  return { ...setting, account, history, unlanded: neverLanded(recorded, landed, now) };
}
