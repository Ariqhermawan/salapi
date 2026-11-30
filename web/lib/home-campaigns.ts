/** The projection used by Home from the verified Cause v1 catalog. */
export type HomePublicDonation = {
  id: string;
  amountStroops: string;
  createdAt: string;
  display: { kind: "anonymous" } | { kind: "public_handle"; handle: string };
};

export type HomeCause = {
  id: string;
  title: string;
  category: string;
  coverSrc: string | null;
  createdAt: string;
  fundingDeadline: string;
  goal: string;
  netTotal: string;
  recentDonorCount: number | null;
  recentDonors?: HomePublicDonation[];
};

export type HomeCauseCatalog = { causes: HomeCause[]; now: string };
export type HomePickKind = "trending" | "new" | "almost";

const DAY = 86_400n;
const UNSIGNED = /^(?:0|[1-9]\d{0,19})$/;
const AMOUNT = /^(?:0|[1-9]\d{0,38})$/;
const CONTRACT = /^C[A-Z2-7]{55}$/;

function record(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

function unsigned(value: unknown): value is string {
  return typeof value === "string" && UNSIGNED.test(value) && BigInt(value) <= 18_446_744_073_709_551_615n;
}

function amount(value: unknown): value is string {
  return typeof value === "string" && AMOUNT.test(value);
}

function cover(value: unknown): value is string | null {
  if (value === null) return true;
  if (typeof value !== "string") return false;
  try {
    if (value.startsWith("/")) {
      const origin = "https://salapi.invalid";
      return new URL(value, origin).origin === origin;
    }
    const url = new URL(value);
    return url.protocol === "https:" && !url.username && !url.password;
  } catch { return false; }
}

function homeCause(value: unknown): value is HomeCause {
  return record(value) && unsigned(value.id) && value.id !== "0"
    && typeof value.title === "string" && value.title.trim().length > 0
    && typeof value.category === "string" && value.category.trim().length > 0
    && cover(value.coverSrc) && unsigned(value.createdAt) && unsigned(value.fundingDeadline)
    && amount(value.goal) && value.goal !== "0" && amount(value.netTotal)
    && (value.recentDonorCount === null || typeof value.recentDonorCount === "number"
      && Number.isSafeInteger(value.recentDonorCount) && value.recentDonorCount >= 0);
}

/** Only a server-projected donation with an explicit public display mode can be shown. */
function visibleDonation(value: unknown, now: string): value is HomePublicDonation {
  if (!record(value) || typeof value.id !== "string" || !/^[a-z0-9_-]{1,64}$/i.test(value.id)
    || !amount(value.amountStroops) || value.amountStroops === "0" || !unsigned(value.createdAt)
    || BigInt(value.createdAt) > BigInt(now) || !record(value.display)) return false;
  return value.display.kind === "anonymous" || (value.display.kind === "public_handle"
    && typeof value.display.handle === "string" && /^[a-z0-9_]{3,32}$/.test(value.display.handle));
}

/** Follow the explicit cursor, including verified pages with no discoverable causes. */
export async function readHomeCausePages(readPage: (before: string) => Promise<unknown>): Promise<HomeCauseCatalog> {
  const causes = new Map<string, HomeCause>();
  let contractId: string | null = null;
  let before = "0";
  for (;;) {
    const result = await readPage(before);
    const page = record(result) && result.ok === true ? result.page : null;
    if (!record(page) || typeof page.contractId !== "string" || !CONTRACT.test(page.contractId)
      || (contractId !== null && page.contractId !== contractId) || !unsigned(page.now)
      || !Array.isArray(page.causes) || !page.causes.every(homeCause)) {
      throw new Error("Cause catalog unavailable");
    }
    contractId = page.contractId;
    for (const cause of page.causes) {
      if (causes.has(cause.id)) continue;
      const { recentDonors, ...metadata } = cause;
      const added = new Set<string>();
      const publicDonations = Array.isArray(recentDonors) ? recentDonors
        .filter(item => visibleDonation(item, page.now as string))
        .sort((a, b) => descending(BigInt(a.createdAt), BigInt(b.createdAt)))
        .filter(item => !added.has(item.id) && added.add(item.id))
        .slice(0, 2) : [];
      causes.set(cause.id, publicDonations.length ? { ...metadata, recentDonors: publicDonations } : metadata);
    }
    if (page.nextBefore === null) return { causes: [...causes.values()], now: page.now };
    if (!unsigned(page.nextBefore) || page.nextBefore === "0" || (before !== "0" && BigInt(page.nextBefore) >= BigInt(before)))
      throw new Error("Cause catalog cursor did not advance");
    before = page.nextBefore;
  }
}

export function readPublicHomeCauses(abort: AbortSignal) {
  const signal = AbortSignal.any([abort, AbortSignal.timeout(20_000)]);
  return readHomeCausePages(async before => {
    const response = await fetch(`/api/public/cause-campaign-v1/catalog?before=${before}`, {
      credentials: "same-origin", cache: "no-store", redirect: "error", signal, headers: { Accept: "application/json" },
    });
    if (!response.ok) throw new Error("Cause catalog unavailable");
    return response.json();
  });
}

export function openHomeCauses({ causes, now }: HomeCauseCatalog): HomeCause[] {
  const time = BigInt(now);
  return causes.filter(cause => BigInt(cause.createdAt) <= time && BigInt(cause.fundingDeadline) > time
    && BigInt(cause.netTotal) < BigInt(cause.goal));
}

export function homePickCategories(causes: HomeCause[]): string[] {
  return [...new Set(["All", ...causes.map(cause => cause.category)])];
}

function descending(a: bigint, b: bigint): number {
  return a > b ? -1 : a < b ? 1 : 0;
}

export function homeCausePicks(causes: HomeCause[], category: string, now: string): { kind: HomePickKind; cause: HomeCause }[] {
  const time = BigInt(now);
  const pool = causes.filter(cause => category === "All" || cause.category === category);
  const picks: { kind: HomePickKind; cause: HomeCause }[] = [];
  const take = (kind: HomePickKind, ranked: HomeCause[]) => {
    const cause = ranked.find(candidate => !picks.some(pick => pick.cause.id === candidate.id));
    if (cause) picks.push({ kind, cause });
  };

  take("trending", pool.filter(cause => (cause.recentDonorCount ?? 0) > 0)
    .sort((a, b) => b.recentDonorCount! - a.recentDonorCount! || descending(BigInt(a.netTotal), BigInt(b.netTotal))));
  take("new", pool.filter(cause => (time - BigInt(cause.createdAt)) / DAY <= 14n)
    .sort((a, b) => descending(BigInt(a.createdAt), BigInt(b.createdAt))));
  take("almost", pool.filter(cause => BigInt(cause.netTotal) * 2n >= BigInt(cause.goal) && BigInt(cause.netTotal) < BigInt(cause.goal))
    .sort((a, b) => descending(BigInt(a.netTotal) * BigInt(b.goal), BigInt(b.netTotal) * BigInt(a.goal))));
  return picks;
}

export function homeCauseProgress(cause: HomeCause): number {
  const goal = BigInt(cause.goal);
  return Number((BigInt(cause.netTotal) * 10_000n + goal / 2n) / goal) / 100;
}
