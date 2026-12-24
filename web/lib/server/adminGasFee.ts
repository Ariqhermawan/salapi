import "server-only";
import { StrKey } from "@stellar/stellar-sdk";
import { availableBalanceFromHorizon } from "@/lib/available-balance";
import { createSupabaseAdmin } from "@/lib/supabase/admin";
import { HORIZON, networkFeeSponsor } from "@/lib/server/stellar";
import { NEW_ACCOUNT_MIN_XLM, sponsorPolicy } from "@/lib/server/networkFeeSponsor";
import { gasFeeWindowStart, type GasFeeAccount, type GasFeeData, type GasFeeHandle, type GasFeeKind, type GasFeeTx } from "@/lib/admin-gas-fee";

// Loads the admin "Gas fee" section (lib/admin-gas-fee.ts): the fee-sponsor's balance from Horizon, every transaction
// whose fee it paid in the last 30 days from Horizon (fee_charged is what the ledger really took), and the app's own
// record of each envelope (network_fee_sponsorships) for its kind and wallet. Read-only: nothing is signed or written.

const TIMEOUT_MS = 5_000;
const PAGE = 200;
// ponytail: at most 5 Horizon pages (1,000 sponsor transactions) a view, flagged as partial past that. Store a daily
// rollup (cron) once the sponsor pays for more than that in 30 days.
const MAX_PAGES = 5;
// PostgREST returns at most 1,000 rows a request; the app's records are read in pages of that, up to the same 5.
const RECORD_PAGE = 1_000;
// A recorded envelope younger than this may still be on its way to the ledger.
const LANDING_GRACE_MS = 5 * 60_000;
const HASH = /^[a-f0-9]{64}$/;
const KINDS = new Set<GasFeeKind>(["fee_bump", "account", "trustline"]);

/** null: Horizon answered 404 (the account does not exist). Any other failure throws. */
export async function horizon(pathOrUrl: string): Promise<unknown> {
  // Paging links come from Horizon's response: follow them only on Horizon itself.
  const url = pathOrUrl.startsWith(`${HORIZON}/`) ? pathOrUrl : `${HORIZON}/${pathOrUrl}`;
  const response = await fetch(url, { cache: "no-store", redirect: "error", signal: AbortSignal.timeout(TIMEOUT_MS) });
  if (response.status === 404) return null;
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

type HorizonTx = { hash?: unknown; created_at?: unknown; successful?: unknown; fee_account?: unknown; fee_charged?: unknown; source_account?: unknown; inner_transaction?: unknown };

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

type Recorded = { outer_hash: string; wallet_address: string; kind: string; created_at: string };

/** The app's record of every envelope since `since`, newest first; null when it cannot be read. */
async function readRecorded(since: number): Promise<{ rows: Recorded[]; truncated: boolean } | null> {
  const admin = createSupabaseAdmin();
  const rows: Recorded[] = [];
  try {
    for (let page = 0; page < MAX_PAGES; page++) {
      const { data, error } = await admin.from("network_fee_sponsorships").select("outer_hash, wallet_address, kind, created_at")
        .gte("created_at", new Date(since).toISOString()).order("created_at", { ascending: false }).order("outer_hash")
        .range(page * RECORD_PAGE, (page + 1) * RECORD_PAGE - 1).abortSignal(AbortSignal.timeout(TIMEOUT_MS));
      if (error || !data) return null;
      rows.push(...(data as Recorded[]));
      if (data.length < RECORD_PAGE) return { rows, truncated: false };
    }
    return { rows, truncated: true };
  } catch { return null; }
}

export async function loadGasFeeData(offset: number, now = new Date()): Promise<GasFeeData> {
  const { mode, sponsor, capStroops } = sponsorConfig();
  const policy = sponsorPolicy();
  const base = { mode, sponsor, capStroops, dailyLimit: policy.dailyLimit, floorStroops: policy.minXlmStroops,
    signupFloorStroops: NEW_ACCOUNT_MIN_XLM * 10_000_000n, now, offset };
  // No address: nothing was read, so nothing is claimed (not even "0 fees paid").
  if (!sponsor) return { ...base, account: null, history: null, handles: new Map(), recordedRead: true, unlanded: null };

  // The same window the summary buckets cover, so the history and the 30-day totals count the same transactions.
  const since = gasFeeWindowStart(now);
  const [account, read, recorded] = await Promise.all([readAccount(sponsor), readTransactions(sponsor, since), readRecorded(since)]);

  const byHash = new Map((recorded?.rows ?? []).map(row => [row.outer_hash, row]));
  const txs: GasFeeTx[] = [];
  for (const record of read?.records ?? []) {
    // Only what the sponsor paid for: a Friendbot top-up or an incoming payment has another fee account.
    if (record.fee_account !== sponsor || typeof record.hash !== "string" || !HASH.test(record.hash)
      || typeof record.fee_charged !== "string" || !/^\d{1,12}$/.test(record.fee_charged)) continue;
    const row = byHash.get(record.hash);
    const source = typeof record.source_account === "string" && record.source_account !== sponsor ? record.source_account : null;
    txs.push({
      hash: record.hash,
      at: record.created_at as string,
      ok: record.successful === true,
      feeStroops: BigInt(record.fee_charged),
      wallet: row?.wallet_address ?? source,
      kind: row && KINDS.has(row.kind as GasFeeKind) ? row.kind as GasFeeKind : record.inner_transaction ? "fee_bump" : "other",
    });
  }

  // Envelopes recorded before submission that never reached the ledger. Only knowable when the whole window was read.
  const onLedger = new Set((read?.records ?? []).map(record => record.hash));
  // A missing account (Testnet reset, or never funded) has no history to compare against. byHash de-duplicates a row
  // that offset paging read twice while new envelopes were being recorded.
  const unlanded = recorded && !recorded.truncated && read && !read.truncated && account !== "missing"
    ? [...byHash.values()].filter(row => !onLedger.has(row.outer_hash) && now.getTime() - Date.parse(row.created_at) > LANDING_GRACE_MS).length
    : null;

  const handles = new Map<string, GasFeeHandle>();
  const wallets = [...new Set(txs.map(tx => tx.wallet).filter((wallet): wallet is string => Boolean(wallet)))];
  const admin = createSupabaseAdmin();
  // At most 1,000 transactions are read, so at most 10 lookups of 100: they run together, within one 5 s timeout.
  const lookups = await Promise.all(Array.from({ length: Math.ceil(wallets.length / 100) }, (_, i) =>
    // Public keys and usernames only: secret_cipher never leaves the database here.
    admin.from("wallets").select("user_id, public_key, username").in("public_key", wallets.slice(i * 100, i * 100 + 100))
      .abortSignal(AbortSignal.timeout(TIMEOUT_MS)).then(({ data, error }) => (error ? [] : data ?? []), () => [])));
  for (const row of lookups.flat()) handles.set(row.public_key as string, {
    userId: row.user_id as string, username: typeof row.username === "string" && row.username ? row.username : null,
  });

  return { ...base, account, history: read ? { txs, truncated: read.truncated } : null, handles, recordedRead: recorded !== null, unlanded };
}
