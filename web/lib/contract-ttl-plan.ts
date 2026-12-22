// Contract TTL keeper policy (docs/operations/contract-ttl.md). Pure: no network, no keys.
//
// Every Salapi contract re-extends its instance AND code inside the caller's own transaction once fewer than
// CONTRACT_SELF_EXTEND_BELOW ledgers remain. For a code entry that rent is 16 to 51 Testnet XLM (measured
// 16 Dec 2026), far above the 2.5 XLM fee sponsor cap, so the user's write is refused: the Tip outage of
// 15–16 Dec 2026. The keeper keeps every tracked entry far above that line, so a user write never pays it.
// Ledgers, not days: Testnet closes a ledger every 5–6 s, so 17,280 ledgers is about one day.

/** The contracts' own `TTL_THRESHOLD` (contracts/*\/src/lib.rs). The test pins it to the Rust sources. */
export const CONTRACT_SELF_EXTEND_BELOW = 100_000;
/** The keeper extends an entry once fewer than this remain (about 4 months). */
export const TTL_EXTEND_BELOW = 2_000_000;
/** …to this many ledgers past the current one (about 6 months). The network maximum is 3,110,400. */
export const TTL_EXTEND_TO = 3_000_000;
/** Telegram once an entry has fewer than this left (about 2 months): the keeper is off or failing. */
export const TTL_ALERT_BELOW = 1_000_000;
export const LEDGERS_PER_DAY = 17_280;

/** One ledger entry the keeper watches. `key` is the base64 LedgerKey XDR; `liveUntil` is null when the RPC returned
 *  no entry and 0 (or anything at or below the latest ledger) when it is archived. `required` entries (instances and
 *  code) alert when archived or missing; data entries restore cheaply inside a user's own write, so they only extend. */
export type TtlEntry = { label: string; key: string; liveUntil: number | null; required: boolean };
export type TtlPlan = { restore: TtlEntry[]; extend: TtlEntry[]; alerts: string[] };
export type ContractTtlMode = "report" | "extend";

/** `extend` (the keeper pays rent from a fresh Friendbot account) only on Production with
 *  CONTRACT_TTL_KEEPER_MODE=extend, an owner decision; anything else only reads and alerts. */
export function contractTtlKeeperMode(env: Record<string, string | undefined>): ContractTtlMode {
  return env.VERCEL_ENV === "production" && env.CONTRACT_TTL_KEEPER_MODE?.trim().toLowerCase() === "extend" ? "extend" : "report";
}

/** Ledger keys per transaction, and transactions per run. */
const KEYS_PER_TX = 50;
/** ponytail: 150 keys per run; a run that needs more continues the next day. Raise it if the tracked set grows. */
const MAX_TRANSACTIONS = 3;
export type TtlStep = { entries: TtlEntry[]; restore: boolean };

/** One run's transactions. Instances and code come first, so campaign entries, which anyone can add, never use up the
 *  run before them; both share a transaction when they fit. */
export function contractTtlSteps(plan: TtlPlan): TtlStep[] {
  const batches = (entries: TtlEntry[], restore: boolean): TtlStep[] => Array.from({ length: Math.ceil(entries.length / KEYS_PER_TX) },
    (_, i) => ({ entries: entries.slice(i * KEYS_PER_TX, (i + 1) * KEYS_PER_TX), restore }));
  const all = [...batches(plan.restore, true), ...batches(plan.extend, false)];
  if (all.length <= MAX_TRANSACTIONS) return all;
  const pick = (required: boolean) => [...batches(plan.restore.filter(entry => entry.required === required), true),
    ...batches(plan.extend.filter(entry => entry.required === required), false)];
  return [...pick(true), ...pick(false)].slice(0, MAX_TRANSACTIONS);
}

export const ttlDays = (ledgers: number) => `${Math.max(0, Math.floor(ledgers / LEDGERS_PER_DAY))} d`;

export function planContractTtl(entries: readonly TtlEntry[], latestLedger: number): TtlPlan {
  const plan: TtlPlan = { restore: [], extend: [], alerts: [] };
  for (const entry of entries) {
    if (entry.liveUntil === null) {
      if (entry.required) plan.alerts.push(`${entry.label}: not found`);
      continue;
    }
    const left = entry.liveUntil - latestLedger;
    if (left <= 0) {
      plan.restore.push(entry);
      plan.extend.push(entry);
      if (entry.required) plan.alerts.push(`${entry.label}: archived, a user write now pays its restore`);
      continue;
    }
    if (left < TTL_EXTEND_BELOW) plan.extend.push(entry);
    if (entry.required && left < TTL_ALERT_BELOW) plan.alerts.push(`${entry.label}: ${ttlDays(left)} left`);
  }
  return plan;
}
