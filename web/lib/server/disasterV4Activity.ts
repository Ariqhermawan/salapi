import { Address, nativeToScVal, rpc, scValToNative } from "@stellar/stellar-sdk";
import { describeCauseVaultRelease, describeDisasterEvent, describeTipVaultFee } from "../disaster.ts";

// The Vault's public activity, read from the RPC's whole retention window
// (seven days on Testnet), not just the last hour. Short or empty pages can
// still leave ledgers unscanned, so each range is followed by cursor until it
// reaches the pinned latest ledger.
const PAGE_SIZE = 100;
const MAX_PAGES = 20;
const SEGMENTS = 4;
// The RPC's nodes stand a few ledgers apart, so the oldest ledger getHealth names can already be gone on the node that
// answers the scan, and asking for the same one again fails again. About 5 minutes of the 7 days.
const EDGE_LEDGERS = 60;
const MAX_FEE_CHECKS = 40;
const MAX_EVENTS = 100;
const CACHE_MS = 20_000;
const MAX_LEDGER = 0xffff_ffff;
const TOKEN = /^([0-9]{19})-([0-9]{10})$/;
const LEDGER_SECONDS = 5;

type Provider = Pick<rpc.Server, "getHealth" | "getEvents">;
type EventFilter = rpc.Api.EventFilter;
type Described = ReturnType<typeof describeDisasterEvent> & { causeId?: string; causeKey?: "v4"; stageIndex?: number; tipFee?: true };
export type DisasterV4ActivityEvent = Described & { id: string; ledger: number; hash: string; link: string; time: string };
export type DisasterV4Activity = {
  events: DisasterV4ActivityEvent[];
  /** Totals across the whole scanned window, before the list is capped. */
  counts: { contributions: number; payouts: number };
  /** True when the window reaches back to the vault's own `init` event, so
   * the list is the vault's full history rather than its recent part. */
  complete: boolean;
  /** How many days of history the RPC window covers. */
  windowDays: number;
};

const sym = (value: string) => nativeToScVal(value, { type: "symbol" }).toXDR("base64");
const addr = (value: string) => new Address(value).toScVal().toXDR("base64");
const txLink = (hash: string) => `https://stellar.expert/explorer/testnet/tx/${hash}`;

function ledgerNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value > 0 && value < MAX_LEDGER;
}

function cursorLedger(token: string) {
  const match = TOKEN.exec(token);
  if (!match) throw new Error("Invalid Stellar event cursor.");
  return Number(BigInt(match[1]) >> 32n);
}

function topicName(event: rpc.Api.EventResponse) {
  try { return event.topic.length ? String(scValToNative(event.topic[0])) : ""; } catch { return ""; }
}

/** The public RPC sheds load under bursts; one short retry keeps a busy moment from blanking the feed. */
async function readEvents(provider: Provider, request: rpc.Api.GetEventsRequest) {
  try { return await provider.getEvents(request); }
  catch {
    await new Promise(resolve => setTimeout(resolve, 400));
    return provider.getEvents(request);
  }
}

/** One segment, `start` through `end`, following the cursor until it reaches `end`. */
async function scanSegment(provider: Provider, filters: EventFilter[], start: number, end: number) {
  let response = await readEvents(provider, { startLedger: start, endLedger: end + 1, filters, limit: PAGE_SIZE });
  const firstPage = response;
  const events = [...response.events];
  let previous = "";
  for (let page = 1; cursorLedger(response.cursor) < end; page++) {
    if (page >= MAX_PAGES || response.cursor <= previous) throw new Error("Vault activity scan did not reach the latest ledger.");
    previous = response.cursor;
    // The RPC refuses a ledger range together with a cursor, so a continued page can run past `end`; the merge drops the overlap.
    response = await readEvents(provider, { cursor: response.cursor, filters, limit: PAGE_SIZE });
    events.push(...response.events);
  }
  return { events, firstPage };
}

/** Every event matching `filters` from `oldest` through `latest`, read as a few segments side by side. Also reads the
 * Cause donations whose 1% is on its way to the Vault (lib/server/vaultLedger.ts). */
export async function scanRange(provider: Provider, filters: EventFilter[], from: number, latest: number) {
  const oldest = Math.min(from + EDGE_LEDGERS, latest);
  const size = Math.ceil((latest - oldest + 1) / SEGMENTS);
  const ranges = Array.from({ length: SEGMENTS }, (_, index) => [oldest + index * size, Math.min(latest, oldest + (index + 1) * size - 1)])
    .filter(([start, end]) => start <= end);
  const segments = await Promise.all(ranges.map(([start, end]) => scanSegment(provider, filters, start, end)));
  const byId = new Map(segments.flatMap(segment => segment.events).map(event => [event.id, event]));
  const events = [...byId.values()].filter(event => event.type === "contract" && event.inSuccessfulContractCall !== false
    && event.ledger >= oldest && event.ledger <= latest);
  return { events, firstPage: segments[0].firstPage };
}

function windowDays(page: rpc.Api.GetEventsResponse, oldest: number, latest: number) {
  const from = Number(page.oldestLedgerCloseTime);
  const to = Number(page.latestLedgerCloseTime);
  const seconds = Number.isFinite(from) && Number.isFinite(to) && to > from ? to - from : (latest - oldest) * LEDGER_SECONDS;
  return Math.max(1, Math.round(seconds / 86_400));
}

export async function scanDisasterV4Activity(provider: Provider, { vaultId, causeV2Id, causeV4Id, sacId, tipRouterId }: {
  vaultId: string; causeV2Id: string; sacId: string;
  /** K14: the split-claims cause contract (route prefix v4) that pays this vault too; its fees link to `/cause/v4-<id>`. */
  causeV4Id?: string;
  /** The tip router that paid this vault 1% of every tip (CONTRACTS.tipRouterUsdcV1, the USDC vault only). */
  tipRouterId?: string;
}): Promise<DisasterV4Activity> {
  const health = await provider.getHealth();
  const { oldestLedger: oldest, latestLedger: latest } = health;
  if (!ledgerNumber(oldest) || !ledgerNumber(latest) || oldest > latest) throw new Error("Vault event range is unavailable.");

  const none = Promise.resolve({ events: [] as rpc.Api.EventResponse[] });
  const releasesOf = (id: string) => scanRange(provider, [{ type: "contract", contractIds: [id], topics: [[sym("released"), "*", "*"]] }], oldest, latest);
  const [own, releases, splitReleases, tips] = await Promise.all([
    scanRange(provider, [{ type: "contract", contractIds: [vaultId] }], oldest, latest),
    releasesOf(causeV2Id), causeV4Id ? releasesOf(causeV4Id) : none,
    tipRouterId ? scanRange(provider, [{ type: "contract", contractIds: [tipRouterId], topics: [[sym("tipped"), "*", "*"]] }], oldest, latest)
      : none,
  ]);

  const direct: DisasterV4ActivityEvent[] = own.events.map(event => {
    const action = topicName(event);
    const detail = describeDisasterEvent(action, scValToNative(event.value), event.topic[1] ? scValToNative(event.topic[1]) : null);
    return { id: event.id, ledger: event.ledger, hash: event.txHash, link: txLink(event.txHash), ...detail, time: event.ledgerClosedAt };
  });

  // A Cause v2 release, or a tip router tip, reports the Vault fee; it counts only when the same transaction really moved
  // that amount from the cause contract (or the tipper) to the Vault.
  // Each kind is checked newest first with its own budget: anyone can call the router, so a burst of dust tips must never
  // push a Cause fee out of the check (the reverse cannot happen: only real causes release).
  // ponytail: 40 of each per scan; a busier vault (over 40 tips between 6-hour ledger runs) needs paging here.
  const newest = <T extends { event: rpc.Api.EventResponse }>(list: T[]) =>
    list.sort((a, b) => b.event.ledger - a.event.ledger || b.event.id.localeCompare(a.event.id));
  const causeFees = (list: rpc.Api.EventResponse[], from: string, causeKey?: "v4") => list.flatMap(event => {
    if (event.topic.length < 3 || topicName(event) !== "released") return [];
    const description = describeCauseVaultRelease(scValToNative(event.topic[1]), scValToNative(event.topic[2]), scValToNative(event.value));
    return description ? [{ event, description: causeKey ? { ...description, causeKey } : description, from }] : [];
  });
  const releaseFees = newest([...causeFees(releases.events, causeV2Id), ...(causeV4Id ? causeFees(splitReleases.events, causeV4Id, "v4") : [])]);
  const tipFees = newest(
    tips.events.flatMap(event => {
      if (event.topic.length < 3 || topicName(event) !== "tipped") return [];
      const tip = describeTipVaultFee(scValToNative(event.topic[1]), scValToNative(event.value));
      if (!tip) return [];
      // The tipper's wallet is only used to check the transfer: an Anonymous tip must not be traceable from the vault.
      const { from, ...description } = tip;
      return [{ event, description, from }];
    }));
  const checked = [...releaseFees.slice(0, MAX_FEE_CHECKS), ...tipFees.slice(0, MAX_FEE_CHECKS)];
  const fees = (await Promise.all(checked.map(async ({ event, description, from }) => {
    const transferFilter: EventFilter[] = [{ type: "contract", contractIds: [sacId],
      topics: [[sym("transfer"), addr(from), addr(vaultId), "*"]] }];
    const transfers = await readEvents(provider, { startLedger: event.ledger, endLedger: event.ledger + 1, filters: transferFilter, limit: PAGE_SIZE });
    const moved = transfers.events.some(transfer => {
      if (transfer.txHash !== event.txHash || transfer.inSuccessfulContractCall === false) return false;
      const value = scValToNative(transfer.value);
      const amount = typeof value === "bigint" ? value : value && typeof value === "object" && typeof value.amount === "bigint" ? value.amount : null;
      return amount !== null && amount.toString() === description.amount;
    });
    // A tip fee carries no transaction: its hash would lead to the tipper's wallet, even for an Anonymous tip.
    const tipFee = "tipFee" in description;
    return moved ? [{ id: event.id, ledger: event.ledger, hash: tipFee ? "" : event.txHash, link: tipFee ? "" : txLink(event.txHash),
      ...description, time: event.ledgerClosedAt } as DisasterV4ActivityEvent] : [];
  }))).flat();

  const all = [...direct, ...fees].sort((a, b) => b.ledger - a.ledger || b.id.localeCompare(a.id));
  return {
    events: all.filter(event => event.kind !== "other").slice(0, MAX_EVENTS),
    counts: {
      contributions: all.filter(event => event.kind === "contribution").length,
      payouts: all.filter(event => event.kind === "payout").length,
    },
    complete: own.events.some(event => topicName(event) === "init") && releaseFees.length <= MAX_FEE_CHECKS && tipFees.length <= MAX_FEE_CHECKS,
    windowDays: windowDays(own.firstPage, oldest, latest),
  };
}

// ponytail: a scan forced by `since` is reused for FORCE_MS, so a stream of new `at` values on the public GETs can never
// turn every request into an RPC scan (at most one forced scan per FORCE_MS). Raise it if the RPC strains.
const FORCE_MS = 3_000;
const recent = new Map<string, { startedAt: number; expiresAt: number; forced: boolean; result: Promise<DisasterV4Activity> }>();

/**
 * Cached for a few seconds, so every open Activity tab does not rescan the window. `since` (ms) is the Vault's read
 * after a confirmed gift (the GETs' `at`): a scan that started before it may miss that gift, so it is never reused for
 * that read. On 16 Dec 2026 a scan from five seconds before a $1 gift answered the read just after it, and Vercel's
 * edge kept that answer for the next 30 s, so "collected in December" stayed $1 short while the gift was listed.
 */
export function readDisasterV4Activity(provider: Provider, ids: { vaultId: string; causeV2Id: string; causeV4Id?: string; sacId: string; tipRouterId?: string },
  since = 0) {
  const key = `${ids.vaultId}:${ids.causeV2Id}:${ids.causeV4Id ?? ""}:${ids.sacId}:${ids.tipRouterId ?? ""}`;
  const now = Date.now();
  const cached = recent.get(key);
  const fresh = !!cached && cached.expiresAt > now;
  if (fresh && (cached.startedAt >= since || (cached.forced && now - cached.startedAt < FORCE_MS))) return cached.result;
  const result = scanDisasterV4Activity(provider, ids);
  recent.set(key, { startedAt: now, expiresAt: now + CACHE_MS, forced: fresh, result });
  result.catch(() => { if (recent.get(key)?.result === result) recent.delete(key); });
  return result;
}
