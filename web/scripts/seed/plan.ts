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

// ── USDC (Cause v3) re-seed, DESIGN.md PR-16 (owner decisions 2026-12-07) ───────────────────────────────
/**
 * The organizer of each photo cause on v3: the simulation account that organizes its v2-55..66 XLM copy, one cause
 * each. Fixed so a rerun never moves a cause to another organizer.
 */
export const USDC_ORGANIZERS: Readonly<Record<string, string>> = Object.freeze({
  "lombok-solar-lamps": "adityapratama",
  "tegal-cataract-surgery": "ayuanggraini",
  "garut-flood-cleanup": "sintamaharani",
  "kupang-school-kits": "bagassetiawan",
  "medan-twins-support": "dewikurnia",
  "penjaringan-elderly-meals": "laraspuspita",
  "cianjur-toddler-breakfast": "yogapratama",
  "iloilo-waiting-shed": "migueldominguez",
  "guiuan-storm-relief": "biancacruz",
  "benguet-reading-corner": "joaquinrivera",
  "quezon-sari-sari-restock": "sofiaramos",
  "hue-physiotherapy": "patriciaaquino",
});

/**
 * The XLM seed causes still listed on Cause v2 (v2-42..66, read on chain 2026-12-07) and the account that created each.
 * `--unlist-xlm-copies` hides them once the flip has been stable for 72 h; `--relist-xlm-copies` is its rollback.
 * v2-6..41 were already unlisted on 2026-12-04 and are not touched.
 */
export const XLM_COPIES: ReadonlyArray<{ campaignId: string; organizer: string }> = Object.freeze([
  ["42", "intanlestari"], ["43", "intanlestari"], ["44", "intanlestari"], ["45", "rizkymaulana"], ["46", "rizkymaulana"],
  ["47", "ekofirmanto"], ["48", "ekofirmanto"], ["49", "francissantiago"], ["50", "francissantiago"], ["51", "angelamercado"],
  ["52", "angelamercado"], ["53", "mikaelareyes"], ["54", "ekofirmanto"], ["55", "adityapratama"], ["56", "ayuanggraini"],
  ["57", "sintamaharani"], ["58", "bagassetiawan"], ["59", "dewikurnia"], ["60", "laraspuspita"], ["61", "yogapratama"],
  ["62", "migueldominguez"], ["63", "biancacruz"], ["64", "joaquinrivera"], ["65", "sofiaramos"], ["66", "patriciaaquino"],
].map(([campaignId, organizer]) => Object.freeze({ campaignId, organizer })));

/**
 * Stories listed only on Cause v2 that the fresh start (owner, 2026-12-07) puts on v3 with their drawn covers, the
 * same images their XLM copy uploaded. Each runs only when `--only` names it, so the 12-cause run (`usdc-9ab022f2`)
 * keeps its selection and run id. surabaya-river-cleanup: the organizer of its XLM copy v2-54 (OWNER TO CONFIRM).
 */
export const USDC_COVER_ORGANIZERS: Readonly<Record<string, string>> = Object.freeze({
  "surabaya-river-cleanup": "ekofirmanto",
});

/**
 * The v3 assignment over the selected causes, each to its fixed organizer, in pack order: the causes with photos, and
 * a cause without photos only when it is in `covers` (the caller passes only the ones `--only` names).
 */
export function assignUsdcOrganizers(causes: ReadonlyArray<AssignableCause & { photos?: unknown[] }>,
  organizers: Readonly<Record<string, string>> = USDC_ORGANIZERS, covers: Readonly<Record<string, string>> = {}): Assignment[] {
  return causes.flatMap((cause, packIndex) => {
    if (!cause.photos?.length) {
      const organizer = covers[cause.slug];
      return organizer ? [{ slug: cause.slug, title: cause.title, category: cause.category, organizer, packIndex }] : [];
    }
    const organizer = organizers[cause.slug];
    if (!organizer) throw new Error(`${cause.slug} has photos but no USDC organizer`);
    return [{ slug: cause.slug, title: cause.title, category: cause.category, organizer, packIndex }];
  });
}

/**
 * The v3 run id: `usdc-` and a hash of the cause → organizer list, so the same selection always resumes one run.
 * A --fresh run (new copies of causes already published on v3) is `usdc-fresh-<same hash>`, or `explicit` (--run-id).
 */
export function usdcRunId(assignments: readonly Pick<Assignment, "slug" | "organizer">[], fresh = false, explicit: string | null = null) {
  if (!assignments.length) throw new Error("No cause is selected for the USDC run");
  if (explicit !== null) {
    if (!fresh) throw new Error("--run-id needs --fresh");
    return freshRunId([], explicit);
  }
  const hash = createHash("sha256").update(assignments.map(item => `${item.slug}:${item.organizer}`).join(",")).digest("hex").slice(0, 8);
  return fresh ? `usdc-fresh-${hash}` : `usdc-${hash}`;
}

/**
 * `--unlist-v3 <ids>` / `--relist-v3 <ids>`: each v3 campaign id with the organizer the USDC seed log recorded for it.
 * Only campaigns a seed run published can be changed; an id the log does not hold (a real user's cause) is refused.
 */
export function v3CopiesFromLog(log: Pick<SeedLog, "entries">, ids: readonly string[]): Array<{ campaignId: string; organizer: string }> {
  const unknown: string[] = [];
  const copies = ids.map(campaignId => {
    const organizers = new Set(log.entries.filter(entry => entry.campaignId === campaignId
      && (entry.status === "published" || entry.status === "skipped")).map(entry => entry.organizer));
    if (organizers.size !== 1) { unknown.push(`v3-${campaignId}`); return null; }
    return { campaignId, organizer: [...organizers][0] };
  });
  if (unknown.length) throw new Error(`Not a campaign the USDC seed log published (or recorded for two organizers): ${unknown.join(", ")}. Nothing was done.`);
  return copies as Array<{ campaignId: string; organizer: string }>;
}

/** A USD goal in cents as USDC base units (7 decimals): $1,450.00 → 14,500,000,000. Exact, no quote. */
export function usdcGoalUnits(cents: number): bigint {
  if (!Number.isSafeInteger(cents) || cents <= 0) throw new Error("A goal must be a positive whole number of cents");
  return BigInt(cents) * 100_000n;
}

export type CopyPlanRow = { campaignId: string; organizer: string; action: "change" | "skip"; reason: string };

/**
 * What `--unlist-xlm-copies` (`unlisted` true) or `--relist-xlm-copies` (false) changes: each listed copy whose on-chain
 * creator is its organizer's registered wallet and whose visibility differs. A wallet that did not resolve, another
 * creator, an unreadable campaign, or Released/Closed (visibility can no longer change) is skipped with the reason.
 */
export function planXlmCopies(copies: ReadonlyArray<{ campaignId: string; organizer: string }>, wallets: ReadonlyMap<string, string>,
  chain: ReadonlyMap<string, ChainState | null>, unlisted: boolean): CopyPlanRow[] {
  return copies.map(({ campaignId, organizer }) => {
    const base = { campaignId, organizer };
    const wallet = wallets.get(organizer);
    if (!wallet) return { ...base, action: "skip" as const, reason: `@${organizer} did not resolve to a wallet` };
    const state = chain.get(campaignId);
    if (!state) return { ...base, action: "skip" as const, reason: "campaign could not be read on chain" };
    if (state.creator !== wallet) return { ...base, action: "skip" as const, reason: `created on chain by ${state.creator}, not @${organizer}` };
    if (state.unlisted === unlisted) return { ...base, action: "skip" as const, reason: unlisted ? "already unlisted" : "already listed" };
    if (state.state === "Released" || state.state === "Closed") return { ...base, action: "skip" as const, reason: `state ${state.state}: visibility can no longer change` };
    return { ...base, action: "change" as const, reason: `state ${state.state}, ${unlisted ? "listed" : "unlisted"}` };
  });
}

/** `--unlist-xlm-copies --execute` needs the flip time; it runs only once the flip has been stable for 72 h ([C10]). */
export const XLM_COPIES_STABLE_MS = 72 * 60 * 60 * 1000;
export function assertStableSinceFlip(flippedAt: string | null, now = new Date(), stableMs = XLM_COPIES_STABLE_MS) {
  const at = flippedAt === null ? NaN : Date.parse(flippedAt);
  if (!flippedAt || !/^\d{4}-\d{2}-\d{2}T/.test(flippedAt) || !Number.isFinite(at))
    throw new Error("--unlist-xlm-copies --execute needs --flipped-at <ISO time of the switch to default>");
  if (at > now.getTime()) throw new Error("--flipped-at is in the future");
  if (now.getTime() - at < stableMs)
    throw new Error(`The flip at ${new Date(at).toISOString()} has not been stable for 72 h yet (until ${new Date(at + stableMs).toISOString()}). Nothing was done.`);
}
