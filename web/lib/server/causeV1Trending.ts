import "server-only";

import { Address, FeeBumpTransaction, Networks, StrKey, TransactionBuilder, nativeToScVal, rpc, scValToNative, xdr } from "@stellar/stellar-sdk";
import { HORIZON, RPC_URL } from "@/lib/server/stellar";
import { TRENDING_WINDOW_SECONDS, type TrendDonations } from "@/lib/cause-trending";

const WINDOW_SECONDS = TRENDING_WINDOW_SECONDS;
const EVENT_PAGE_SIZE = 100;
const MAX_PAGES = 20;
const MAX_RECEIPTS = 100;
const MAX_READ_MS = 8_000;
const CATALOG_CACHE_MS = 30_000;
const MAX_LEDGER = 0xffff_ffff;
const HASH = /^[a-f0-9]{64}$/;
const TOKEN = /^([0-9]{19})-([0-9]{10})$/;
const DONATED = nativeToScVal("donated", { type: "symbol" }).toXDR("base64");

type Provider = Pick<rpc.Server, "getNetwork" | "getHealth" | "getEvents" | "getTransaction">;
type DonationEvent = { campaignId: string; donor: string; gross: bigint; ledger: number; closedAt: number; fingerprint: string };
/** `counts`: distinct donors per campaign in the window; `donations`: each donor's latest gift and what they gave there, so
 *  the catalog can leave out the creator and weigh recent donors (lib/cause-trending.ts). */
type DonationWindow = { asOf: string; counts: ReadonlyMap<string, number>; donations: ReadonlyMap<string, TrendDonations> };

function ledgerNumber(value: number) {
  return Number.isSafeInteger(value) && value > 0 && value <= MAX_LEDGER;
}

function epochSeconds(value: unknown): number {
  if (typeof value !== "number" && (typeof value !== "string" || !/^[1-9]\d{0,14}$/.test(value)))
    throw new Error("Missing Cause ledger time.");
  const seconds = Number(value);
  if (!Number.isSafeInteger(seconds) || seconds <= 0) throw new Error("Invalid Cause ledger time.");
  return seconds;
}

function endOfLedger(ledger: number) {
  const toid = (BigInt(ledger) << 32n) | 0xffff_ffffn;
  return `${toid.toString().padStart(19, "0")}-4294967295`;
}

function tokenLedger(token: string) {
  const match = TOKEN.exec(token);
  if (!match || Number(match[2]) > MAX_LEDGER) throw new Error("Invalid Stellar event cursor.");
  const ledger = Number(BigInt(match[1]) >> 32n);
  if (!ledgerNumber(ledger)) throw new Error("Invalid Stellar event ledger.");
  return ledger;
}

function fingerprint(topics: xdr.ScVal[], value: xdr.ScVal) {
  return [...topics, value].map(item => item.toXDR("base64")).join(":");
}

async function precedingCloseTime(ledger: number) {
  const response = await fetch(`${HORIZON}/ledgers/${ledger}`, { cache: "no-store", redirect: "error", signal: AbortSignal.timeout(4_000) });
  if (!response.ok) throw new Error("The first missing Cause ledger could not be checked.");
  const previous = await response.json() as { sequence?: number; closed_at?: string; hash?: string };
  if (previous.sequence !== ledger || typeof previous.hash !== "string" || !HASH.test(previous.hash)
    || typeof previous.closed_at !== "string") throw new Error("Invalid Cause ledger boundary.");
  return epochSeconds(Date.parse(previous.closed_at) / 1_000);
}

function validatedDonation(event: rpc.Api.EventResponse, contractId: string, closedAt: number): DonationEvent {
  const [kind, id, from] = event.topic;
  const parts = event.value.type === "scvVec" ? event.value.vec : null;
  if (event.type !== "contract" || event.contractId?.contractId() !== contractId || !HASH.test(event.txHash)
    || event.topic.length !== 3 || kind.toXdr("base64") !== DONATED || id.type !== "scvU64"
    || from.type !== "scvAddress" || !parts || parts.length !== 5
    || parts.some(part => part.type !== "scvI128")) throw new Error("Invalid Cause donation event.");
  const campaignId = id.u64.toString();
  const donor = Address.fromScVal(from).toString();
  const [gross, net, vault, salapi, organizer] = parts.map(part => scValToNative(part) as bigint);
  if (campaignId === "0" || donor === contractId || (!StrKey.isValidEd25519PublicKey(donor) && !StrKey.isValidContract(donor))
    || gross > 9_223_372_036_854_775_807n || net <= 0n || vault < 0n || salapi < 0n || organizer < 0n
    || gross !== net + vault + salapi + organizer) throw new Error("Invalid Cause donation amounts or source.");
  return { campaignId, donor, gross, ledger: event.ledger, closedAt, fingerprint: fingerprint(event.topic, event.value) };
}

function verifyReceipt(receipt: rpc.Api.GetTransactionResponse, hash: string, rows: DonationEvent[], contractId: string) {
  if (receipt.status !== "SUCCESS" || receipt.txHash !== hash
    || rows.some(row => row.ledger !== receipt.ledger || row.closedAt !== epochSeconds(receipt.createdAt)))
    throw new Error("Cause donation receipt is unconfirmed.");
  const envelope = TransactionBuilder.fromXDR(receipt.envelopeXdr.toXdr("base64"), Networks.TESTNET);
  const result = receipt.resultXdr.result;
  if (Buffer.from(envelope.hash()).toString("hex") !== hash || receipt.feeBump !== (envelope instanceof FeeBumpTransaction))
    throw new Error("Cause donation receipt envelope changed.");
  if (envelope instanceof FeeBumpTransaction) {
    if (result.type !== "txFeeBumpInnerSuccess"
      || result.innerResultPair.result.result.type !== "txSuccess"
      || !Buffer.from(result.innerResultPair.transactionHash.toBytes()).equals(Buffer.from(envelope.innerTransaction.hash())))
      throw new Error("Cause donation inner transaction failed.");
  } else if (result.type !== "txSuccess") throw new Error("Cause donation transaction failed.");

  const meta = receipt.resultMetaXdr;
  const events = meta.type === "v4" ? meta.v4.operations.flatMap(operation => operation.events)
    : meta.type === "v3" ? meta.v3.sorobanMeta?.events ?? [] : [];
  const committed = new Set(events.flatMap(event => {
    const bytes = event.contractId;
    if (event.type.name !== "contract" || !bytes || event.body.type !== "v0"
      || StrKey.encodeContract(bytes.toBytes()) !== contractId) return [];
    const body = event.body.v0;
    return [fingerprint(body.topics, body.data)];
  }));
  if (rows.some(row => !committed.has(row.fingerprint))) throw new Error("Cause event is absent from the committed receipt.");
}

/** Replay a bounded closed-ledger window. Empty/short RPC pages can still have unscanned ledgers. */
export async function scanCauseV1DonationWindow(provider: Provider, contractId: string,
  previousCloseTime = precedingCloseTime): Promise<DonationWindow> {
  const aborted = AbortSignal.timeout(MAX_READ_MS);
  if ((await provider.getNetwork()).passphrase !== Networks.TESTNET) throw new Error("Cause donation history requires Stellar Testnet.");
  const filters = [{ type: "contract" as const, contractIds: [contractId], topics: [[DONATED, "*", "*"]] }];
  async function openRange() {
    aborted.throwIfAborted();
    const health = await provider.getHealth();
    const { oldestLedger, latestLedger } = health;
    if (health.status !== "healthy" || !ledgerNumber(oldestLedger) || !ledgerNumber(latestLedger)
      || oldestLedger > latestLedger || latestLedger === MAX_LEDGER) throw new Error("Cause event range is unavailable.");
    const latestTime = epochSeconds("latestLedgerCloseTime" in health ? health.latestLedgerCloseTime : undefined);
    const first = await provider.getEvents({ startLedger: oldestLedger, endLedger: latestLedger + 1, filters, limit: EVENT_PAGE_SIZE });
    if (first.oldestLedger !== oldestLedger) throw new Error("Cause event retention shifted before the scan.");
    return { oldestLedger, latestLedger, latestTime, first };
  }
  // The oldest ledger can expire between getHealth and getEvents as the tip advances.
  const { oldestLedger, latestLedger, latestTime, first } = await openRange().catch(openRange);
  let response = first;
  const oldestTime = epochSeconds(response.oldestLedgerCloseTime);
  const cutoff = latestTime - WINDOW_SECONDS;
  if (cutoff <= 0 || oldestTime > latestTime) throw new Error("Invalid Cause history timestamps.");
  // Retention is measured in ledgers. Confirm the cutoff boundary while the remaining pages are scanned.
  const covered = oldestTime <= cutoff ? Promise.resolve(true) : oldestLedger > 1
    ? previousCloseTime(oldestLedger - 1).then(time => epochSeconds(time) <= cutoff).catch(() => false)
    : Promise.resolve(false);

  const byTransaction = new Map<string, DonationEvent[]>();
  const seen = new Set<string>();
  let cursor = endOfLedger(oldestLedger - 1);
  let firstRequiredLedger = oldestLedger;
  const end = endOfLedger(latestLedger);
  for (let page = 0; page < MAX_PAGES; page++) {
    aborted.throwIfAborted();
    const next = response.cursor;
    const frontier = tokenLedger(next);
    if (!ledgerNumber(response.oldestLedger) || !ledgerNumber(response.latestLedger)
      || response.oldestLedger > firstRequiredLedger || response.latestLedger < latestLedger
      || frontier > response.latestLedger || next <= cursor || response.events.length > EVENT_PAGE_SIZE)
      throw new Error("Cause event pagination failed to advance across a continuous range.");

    for (const event of response.events) {
      if (tokenLedger(event.id) !== event.ledger || event.id > next) throw new Error("Invalid Cause event position.");
      if (seen.has(event.id)) continue;
      if (event.id <= cursor) throw new Error("Cause event precedes its scan cursor.");
      seen.add(event.id);
      if (event.ledger > latestLedger || event.inSuccessfulContractCall === false) continue;
      const closedAt = Date.parse(event.ledgerClosedAt) / 1_000;
      if (!Number.isSafeInteger(closedAt) || closedAt < oldestTime || closedAt > latestTime)
        throw new Error("Invalid Cause event timestamp.");
      if (closedAt <= cutoff) continue;
      const donation = validatedDonation(event, contractId, closedAt);
      const rows = byTransaction.get(event.txHash) ?? [];
      rows.push(donation);
      byTransaction.set(event.txHash, rows);
      if (byTransaction.size > MAX_RECEIPTS) throw new Error("Cause history exceeds the bounded receipt read.");
    }

    cursor = next;
    firstRequiredLedger = frontier + Number(cursor === endOfLedger(frontier));
    if (cursor >= end) break;
    if (page + 1 === MAX_PAGES) throw new Error("Cause event scan did not reach the pinned ledger.");
    response = await provider.getEvents({ cursor, filters, limit: EVENT_PAGE_SIZE });
  }

  if (!(await covered)) throw new Error("The RPC does not cover a seven-day Cause history.");
  const donors = new Map<string, Map<string, { latest: number; gross: bigint }>>();
  const receipts = [...byTransaction];
  for (let index = 0; index < receipts.length; index += 8) {
    aborted.throwIfAborted();
    await Promise.all(receipts.slice(index, index + 8).map(async ([hash, rows]) => {
      verifyReceipt(await provider.getTransaction(hash), hash, rows, contractId);
      for (const row of rows) {
        const unique = donors.get(row.campaignId) ?? new Map<string, { latest: number; gross: bigint }>();
        const gift = unique.get(row.donor);
        unique.set(row.donor, { latest: Math.max(gift?.latest ?? 0, row.closedAt), gross: (gift?.gross ?? 0n) + row.gross });
        donors.set(row.campaignId, unique);
      }
    }));
  }
  aborted.throwIfAborted();
  return { asOf: String(latestTime), counts: new Map([...donors].map(([id, unique]) => [id, unique.size])), donations: donors };
}

const recent = new Map<string, { expiresAt: number; result: Promise<DonationWindow | null> }>();
/** The last window that was read in full, per contract: answered at once while a newer one is read. */
const lastGood = new Map<string, { asOfMs: number; window: DonationWindow }>();
const STALE_LIMIT_MS = 10 * 60_000;

// shortcut: bounded RPC replay for Testnet volume. Use a durable event index if history/traffic outgrows the scan budget.
export function readCauseV1Trending(contractId: string): Promise<DonationWindow | null> {
  const now = Date.now();
  const cached = recent.get(contractId);
  if (cached && cached.expiresAt > now) return cached.result;
  const result = scanCauseV1DonationWindow(new rpc.Server(RPC_URL, { timeout: 1_500 }), contractId).then(window => {
    lastGood.set(contractId, { asOfMs: Date.now(), window });
    return window;
  }, () => null);
  recent.set(contractId, { expiresAt: now + CATALOG_CACHE_MS, result });
  // Stale-while-revalidate: a window read in the last ten minutes answers now (its own `asOf` keeps the figures exact
  // for that moment), and the newer read replaces it for the next caller. Only a first read, or one after a long gap,
  // waits on the scan.
  const previous = lastGood.get(contractId);
  return previous && now - previous.asOfMs < STALE_LIMIT_MS ? Promise.resolve(previous.window) : result;
}

