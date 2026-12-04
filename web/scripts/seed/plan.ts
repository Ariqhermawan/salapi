// Pure planning for the Cause v2 seed runner: which organizer creates which cause, the seed log (v2 schema,
// with the v1 single-organizer log migrated in place), which causes a run skips, and which of the first run's
// campaigns an unlist pass changes. No I/O here, so every rule has a unit test (scripts/cause-seed-plan.test.mts).
import { createHash } from "node:crypto";

/** The run id given to every entry of a schema-1 log: the first run, in which @imam created v2-6..v2-29. */
export const FIRST_RUN_ID = "first";

// ── Organizer assignment ───────────────────────────────────────────────────────────────────────────────
export type AssignableCause = { slug: string; title: string; category: string };
export type Assignment = { slug: string; title: string; category: string; organizer: string; packIndex: number };

/** Each organizer's share in listed order, as even as possible with the larger shares first
 *  (24 / 5 → 5,5,5,5,4; 12 / 5 → 3,3,2,2,2). */
export function assignmentCounts(causeCount: number, organizerCount: number): number[] {
  if (!Number.isSafeInteger(organizerCount) || organizerCount < 1) throw new Error("At least one organizer is needed");
  const base = Math.floor(causeCount / organizerCount), extra = causeCount % organizerCount;
  return Array.from({ length: organizerCount }, (_, index) => base + (index < extra ? 1 : 0));
}

/**
 * Deterministic organizer for every cause in the pack. The pack lists categories in pairs, so causes are first
 * ordered by their occurrence within their category (every category's first cause, then every second cause, each in
 * pack order) and then cut into the listed organizers' shares. If a share still holds two causes of one category,
 * the first swap with a later share that removes the duplicate without creating one is applied. The result is in
 * pack order.
 */
export function assignOrganizers(causes: readonly AssignableCause[], organizers: readonly string[]): Assignment[] {
  if (new Set(organizers).size !== organizers.length) throw new Error("Each organizer can be listed only once");
  const counts = assignmentCounts(causes.length, organizers.length);
  const seen = new Map<string, number>();
  const ranked = causes.map((cause, packIndex) => {
    const rank = seen.get(cause.category) ?? 0;
    seen.set(cause.category, rank + 1);
    return { cause, packIndex, rank };
  }).sort((a, b) => a.rank - b.rank || a.packIndex - b.packIndex);
  const shares: Array<typeof ranked> = [];
  let start = 0;
  for (const count of counts) { shares.push(ranked.slice(start, start + count)); start += count; }

  const duplicateIn = (share: typeof ranked) => share.findIndex((item, index) =>
    share.findIndex(other => other.cause.category === item.cause.category) !== index);
  const categoriesWithout = (share: typeof ranked, index: number) => new Set(share.filter((_, i) => i !== index).map(item => item.cause.category));
  for (let guard = 0; guard < causes.length * causes.length; guard++) {
    const shareIndex = shares.findIndex(share => duplicateIn(share) >= 0);
    if (shareIndex < 0) break;
    const share = shares[shareIndex];
    const itemIndex = duplicateIn(share);
    let swapped = false;
    for (let other = 0; other < shares.length && !swapped; other++) {
      if (other === shareIndex) continue;
      for (let candidate = 0; candidate < shares[other].length && !swapped; candidate++) {
        const mine = categoriesWithout(share, itemIndex), theirs = categoriesWithout(shares[other], candidate);
        if (!mine.has(shares[other][candidate].cause.category) && !theirs.has(share[itemIndex].cause.category)) {
          [share[itemIndex], shares[other][candidate]] = [shares[other][candidate], share[itemIndex]];
          swapped = true;
        }
      }
    }
    if (!swapped) break; // unavoidable (too few categories for the share size); keep the deterministic order
  }
  return shares.flatMap((share, index) => share.map(item => ({ slug: item.cause.slug, title: item.cause.title,
    category: item.cause.category, organizer: organizers[index], packIndex: item.packIndex })))
    .sort((a, b) => a.packIndex - b.packIndex);
}

/** Categories that appear more than once in one organizer's share (empty when the mix worked). */
export function repeatedCategories(assignments: readonly Assignment[]) {
  const repeats: Array<{ organizer: string; category: string }> = [];
  const byOrganizer = new Map<string, string[]>();
  for (const item of assignments) byOrganizer.set(item.organizer, [...byOrganizer.get(item.organizer) ?? [], item.category]);
  for (const [organizer, categories] of byOrganizer)
    for (const category of new Set(categories)) if (categories.filter(value => value === category).length > 1) repeats.push({ organizer, category });
  return repeats;
}

// ── Run ids ────────────────────────────────────────────────────────────────────────────────────────────
/** Every run id: FIRST_RUN_ID, a derived spread-xxxxxxxx id, or a --run-id. */
export const RUN_ID_PATTERN = /^[a-z0-9][a-z0-9-]{1,47}$/;

/** A --fresh run's id: given explicitly, or derived from the organizer list and the run's cause slugs, so rerunning
 *  the same command resumes the same run instead of creating every cause again. */
export function freshRunId(organizers: readonly string[], explicit: string | null = null, slugs: readonly string[] = []) {
  if (explicit !== null) {
    if (!RUN_ID_PATTERN.test(explicit) || explicit === FIRST_RUN_ID) throw new Error(`--run-id must be 2-48 lowercase letters, digits or dashes, and not "${FIRST_RUN_ID}"`);
    return explicit;
  }
  return `spread-${createHash("sha256").update(slugs.length ? `${organizers.join(",")}|${slugs.join(",")}` : organizers.join(",")).digest("hex").slice(0, 8)}`;
}

// ── Seed log ───────────────────────────────────────────────────────────────────────────────────────────
export type SeedLogStatus = "draft" | "submitted" | "published" | "skipped" | "failed";
export type SeedLogEntry = { runId: string; organizer: string; organizerWallet: string; slug: string; title: string; status: SeedLogStatus;
  draftId?: string; campaignId?: string; transactionHash?: string; transactionLink?: string; metadataHash?: string; note?: string; updatedAt: string };
export type UnlistStatus = "unlisted" | "already-unlisted" | "submitted" | "failed";
export type UnlistEntry = { campaignId: string; organizer: string; organizerWallet: string; fromRunId: string; slug: string; title: string;
  status: UnlistStatus; transactionHash?: string; transactionLink?: string; note?: string; updatedAt: string };
export type SeedRun = { runId: string; organizers: string[]; startedAt: string };
export type SeedLog = { schemaVersion: 2; network: "testnet"; contractId: string; siteOrigin: string; runs: SeedRun[]; entries: SeedLogEntry[]; unlists: UnlistEntry[] };

type SeedLogV1 = { schemaVersion: 1; network: "testnet"; contractId: string; organizer: string; organizerWallet: string; siteOrigin: string;
  entries: Array<Omit<SeedLogEntry, "runId" | "organizer" | "organizerWallet">> };

export function emptyLog(contractId: string, siteOrigin: string): SeedLog {
  return { schemaVersion: 2, network: "testnet", contractId, siteOrigin, runs: [], entries: [], unlists: [] };
}

/** Parse a log file's JSON. A schema-1 log (one organizer, no run ids) becomes the FIRST_RUN_ID run. */
export function migrateLog(raw: unknown, contractId: string): SeedLog {
  const log = raw as Partial<SeedLog> & Partial<SeedLogV1>;
  if (!log || typeof log !== "object" || log.network !== "testnet" || log.contractId !== contractId)
    throw new Error("The seed log belongs to a different network or contract. Move it aside before seeding.");
  if (log.schemaVersion === 2) {
    if (!Array.isArray(log.runs) || !Array.isArray(log.entries) || !Array.isArray(log.unlists)) throw new Error("The seed log is malformed.");
    return log as SeedLog;
  }
  if (log.schemaVersion !== 1 || typeof log.organizer !== "string" || typeof log.organizerWallet !== "string" || !Array.isArray(log.entries))
    throw new Error("The seed log has an unknown schema.");
  const v1 = log as SeedLogV1;
  const startedAt = v1.entries.map(entry => entry.updatedAt).filter(Boolean).sort()[0] ?? new Date(0).toISOString();
  return { schemaVersion: 2, network: "testnet", contractId, siteOrigin: v1.siteOrigin,
    runs: [{ runId: FIRST_RUN_ID, organizers: [v1.organizer], startedAt }],
    entries: v1.entries.map(entry => ({ runId: FIRST_RUN_ID, organizer: v1.organizer, organizerWallet: v1.organizerWallet, ...entry })),
    unlists: [] };
}

/** Refuse a log whose entries put a username on a different wallet than the registry resolves today. */
export function assertLogWallets(log: SeedLog, wallets: ReadonlyMap<string, string>) {
  for (const entry of [...log.entries, ...log.unlists]) {
    const wallet = wallets.get(entry.organizer);
    if (wallet && entry.organizerWallet !== wallet)
      throw new Error(`The seed log records @${entry.organizer} as ${entry.organizerWallet}, but the registry resolves ${wallet}. Nothing was done.`);
  }
}

export function upsertEntry(log: SeedLog, entry: Omit<SeedLogEntry, "updatedAt">, now = new Date()) {
  const next = { ...entry, updatedAt: now.toISOString() };
  const index = log.entries.findIndex(item => item.runId === entry.runId && item.organizer === entry.organizer && item.slug === entry.slug);
  if (index >= 0) log.entries[index] = { ...log.entries[index], ...next }; else log.entries.push(next);
}

export function upsertUnlist(log: SeedLog, entry: Omit<UnlistEntry, "updatedAt">, now = new Date()) {
  const next = { ...entry, updatedAt: now.toISOString() };
  const index = log.unlists.findIndex(item => item.campaignId === entry.campaignId);
  if (index >= 0) log.unlists[index] = { ...log.unlists[index], ...next }; else log.unlists.push(next);
}

export function ensureRun(log: SeedLog, runId: string, organizers: readonly string[], now = new Date()) {
  const run = log.runs.find(item => item.runId === runId);
  if (run) { for (const organizer of organizers) if (!run.organizers.includes(organizer)) run.organizers.push(organizer); return run; }
  const created = { runId, organizers: [...organizers], startedAt: now.toISOString() };
  log.runs.push(created);
  return created;
}

/** Draft ids this run has logged for this organizer: the only draft rows a --fresh run may skip, reconcile or resume. */
export function runDraftIds(log: SeedLog, runId: string, organizer: string) {
  return new Set(log.entries.filter(entry => entry.runId === runId && entry.organizer === organizer && entry.draftId).map(entry => entry.draftId!));
}

/** The causes a --fresh run already finished for this organizer (published in this run, by slug). */
export function finishedInRun(log: SeedLog, runId: string, organizer: string) {
  return new Set(log.entries.filter(entry => entry.runId === runId && entry.organizer === organizer && entry.campaignId
    && (entry.status === "published" || entry.status === "skipped")).map(entry => entry.slug));
}

// ── Unlist planning ────────────────────────────────────────────────────────────────────────────────────
/** An unlist pass reads its campaign ids from one logged run (--from-run); refuse a run the log does not hold. */
export function assertLoggedRun(log: SeedLog, runId: string) {
  if (!log.runs.some(run => run.runId === runId))
    throw new Error(`--from-run ${runId} is not a run in the seed log (logged runs: ${log.runs.map(run => run.runId).join(", ") || "none"}). Nothing was done.`);
}

export type ChainState = { creator: string; unlisted: boolean; state: string };
export type UnlistPlanRow = { campaignId: string; slug: string; title: string; action: "unlist" | "skip"; reason: string };

/**
 * The campaigns an unlist pass changes: every campaign the given run (default: the first) logged as created by
 * this organizer, once per campaign id, in campaign id order. Already unlisted on chain → skip. Another creator on
 * chain, or a state the contract no longer lets change (Released, Closed), or unreadable → skip with the reason.
 */
export function planUnlist(log: SeedLog, organizer: string, wallet: string, chain: ReadonlyMap<string, ChainState | null>,
  fromRunId = FIRST_RUN_ID): UnlistPlanRow[] {
  const byId = new Map<string, SeedLogEntry>();
  for (const entry of log.entries)
    if (entry.runId === fromRunId && entry.organizer === organizer && entry.campaignId && /^\d+$/.test(entry.campaignId)
      && (entry.status === "published" || entry.status === "skipped") && !byId.has(entry.campaignId)) byId.set(entry.campaignId, entry);
  return [...byId.values()].sort((a, b) => Number(BigInt(a.campaignId!) - BigInt(b.campaignId!))).map(entry => {
    const base = { campaignId: entry.campaignId!, slug: entry.slug, title: entry.title };
    if (entry.organizerWallet !== wallet) return { ...base, action: "skip" as const, reason: `logged for wallet ${entry.organizerWallet}, not ${wallet}` };
    const state = chain.get(entry.campaignId!);
    if (!state) return { ...base, action: "skip" as const, reason: "campaign could not be read on chain" };
    if (state.creator !== wallet) return { ...base, action: "skip" as const, reason: `created on chain by ${state.creator}, not @${organizer}` };
    if (state.unlisted) return { ...base, action: "skip" as const, reason: "already unlisted" };
    if (state.state === "Released" || state.state === "Closed") return { ...base, action: "skip" as const, reason: `state ${state.state}: visibility can no longer change` };
    return { ...base, action: "unlist" as const, reason: `state ${state.state}, listed` };
  });
}
