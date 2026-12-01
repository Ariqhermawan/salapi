"use client";

import { useCallback, useEffect, useState } from "react";
import PrototypeCausesScreen from "@/components/screens/PrototypeCausesScreen";
import { estimateUsdc, validateMarketPrices, type MarketPriceResult } from "@/lib/market-prices";
import type { CauseV1CatalogCause, CauseV1CatalogResult } from "@/lib/cause-v1-catalog";
import type { CauseV2CatalogResult } from "@/lib/cause-v2-catalog";
import { CAUSE_V2_CATALOG_PAGE_SIZE } from "@/lib/cause-v2-catalog";
import { organizerRating, type RatingTotals } from "@/lib/organizer-rating";
import type { PrototypeCause } from "@/lib/prototype-causes";

const MAX_CATALOG_PAGES = 20;
const MAX_CAUSES = MAX_CATALOG_PAGES * 20 * 2;
const CAUSE_STATES = new Set(["Funding", "Scheduled", "AwaitingProof", "InReview", "Approved", "Refundable", "Released", "Closed"]);
type CatalogRow = { source: "v1" | "v2"; cause: CauseV1CatalogCause };

function object(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

function unsigned(value: unknown): value is string {
  return typeof value === "string" && /^(?:0|[1-9]\d{0,38})$/.test(value);
}

function validRatings(value: unknown): value is RatingTotals {
  if (!object(value) || typeof value.count !== "number" || typeof value.sum !== "number") return false;
  return Number.isSafeInteger(value.count) && Number.isSafeInteger(value.sum)
    && value.count >= 0 && value.sum >= value.count && value.sum <= value.count * 5;
}

function catalogCause(value: unknown): value is CauseV1CatalogCause {
  return object(value) && typeof value.id === "string" && /^[1-9]\d{0,19}$/.test(value.id)
    && typeof value.title === "string" && value.title.trim().length > 0 && value.title.length <= 90
    && typeof value.category === "string" && value.category.trim().length > 0
    && typeof value.summary === "string" && typeof value.creatorWallet === "string"
    && (value.creatorUsername === null || typeof value.creatorUsername === "string" && /^[a-z0-9_]{3,32}$/.test(value.creatorUsername))
    && typeof value.location === "string" && value.location.length <= 60
    && typeof value.coverSrc === "string" && value.coverSrc.startsWith("https:")
    && Array.isArray(value.media) && unsigned(value.createdAt) && unsigned(value.fundingDeadline)
    && unsigned(value.goal) && unsigned(value.total) && unsigned(value.netTotal)
    && typeof value.goalUsdCents === "number" && Number.isSafeInteger(value.goalUsdCents) && value.goalUsdCents >= 100
    && typeof value.donorCount === "number" && Number.isSafeInteger(value.donorCount) && value.donorCount >= 0
    && (value.recentDonorCount === null || typeof value.recentDonorCount === "number"
      && Number.isSafeInteger(value.recentDonorCount) && value.recentDonorCount >= 0)
    && (value.ratings === undefined || validRatings(value.ratings))
    && CAUSE_STATES.has(String(value.state)) && typeof value.paused === "boolean" && typeof value.recurring === "boolean";
}

function validPage(value: unknown): value is Extract<CauseV1CatalogResult, { ok: true }>["page"] {
  return object(value) && typeof value.contractId === "string" && /^C[A-Z2-7]{55}$/.test(value.contractId)
    && unsigned(value.now) && (value.nextBefore === null || unsigned(value.nextBefore))
    && (value.trendingAsOf === null || unsigned(value.trendingAsOf))
    && Array.isArray(value.causes) && value.causes.every(catalogCause);
}

function validV2Page(value: unknown): value is Extract<CauseV2CatalogResult, { ok: true }>["page"] {
  return object(value) && typeof value.contractId === "string" && /^C[A-Z2-7]{55}$/.test(value.contractId)
    && unsigned(value.now) && (value.nextOffset === null || unsigned(value.nextOffset))
    && Array.isArray(value.causes) && value.causes.every(catalogCause);
}

async function readV1Catalog(signal: AbortSignal) {
  const causes: CauseV1CatalogCause[] = [];
  const seen = new Set<string>();
  let contractId = "";
  let now = "0";
  let before = "0";
  for (let pageNumber = 0; pageNumber < MAX_CATALOG_PAGES; pageNumber++) {
    const response = await fetch(`/api/public/cause-campaign-v1/catalog?before=${before}&scope=browse`, {
      credentials: "same-origin", cache: "no-store", redirect: "error", signal,
      headers: { Accept: "application/json" },
    });
    if (!response.ok) throw new Error("The Causes catalog is unavailable. Refresh and try again.");
    const body: unknown = await response.json();
    if (!object(body) || body.ok !== true || !validPage(body.page))
      throw new Error(object(body) && body.ok === false && typeof body.error === "string"
        ? body.error : "The Causes catalog could not be verified. Refresh and try again.");
    const page = body.page;
    if (contractId && page.contractId !== contractId) throw new Error("The Causes catalog changed while loading. Refresh and try again.");
    contractId = page.contractId;
    now = page.now;
    for (const cause of page.causes) {
      if (seen.has(cause.id)) throw new Error("The Causes catalog contains a duplicate cause.");
      seen.add(cause.id);
      causes.push(cause);
    }
    if (causes.length > MAX_CAUSES) throw new Error("The Causes catalog is larger than the supported page window.");
    if (page.nextBefore === null) return { causes, now };
    if (page.nextBefore === "0" || (before !== "0" && BigInt(page.nextBefore) >= BigInt(before)))
      throw new Error("The Causes catalog cursor did not advance.");
    before = page.nextBefore;
  }
  throw new Error("The Causes catalog has more pages than can be loaded safely. Narrow your search and retry.");
}

async function readV2Catalog(signal: AbortSignal) {
  const causes: CauseV1CatalogCause[] = [];
  const seen = new Set<string>();
  let contractId = "";
  let now = "0";
  let offset = 0;
  for (let pageNumber = 0; pageNumber < MAX_CATALOG_PAGES; pageNumber++) {
    const response = await fetch(`/api/public/cause-campaign-v2/catalog?offset=${offset}&scope=browse`, {
      credentials: "same-origin", cache: "no-store", redirect: "error", signal,
      headers: { Accept: "application/json" },
    });
    if (!response.ok) throw new Error("The Causes catalog is unavailable. Refresh and try again.");
    const body: unknown = await response.json();
    if (!object(body) || body.ok !== true || !validV2Page(body.page))
      throw new Error(object(body) && body.ok === false && typeof body.error === "string"
        ? body.error : "The Cause v2 catalog could not be verified. Refresh and try again.");
    const page = body.page;
    if (contractId && page.contractId !== contractId) throw new Error("The Causes catalog changed while loading. Refresh and try again.");
    contractId = page.contractId;
    now = page.now;
    for (const cause of page.causes) {
      if (seen.has(cause.id)) throw new Error("The Cause v2 catalog contains a duplicate cause.");
      seen.add(cause.id);
      causes.push(cause);
    }
    if (causes.length > MAX_CAUSES) throw new Error("The Causes catalog is larger than the supported page window.");
    if (page.nextOffset === null) return { causes, now };
    const nextOffset = Number(page.nextOffset);
    if (!Number.isSafeInteger(nextOffset) || nextOffset <= offset || nextOffset % CAUSE_V2_CATALOG_PAGE_SIZE !== 0)
      throw new Error("The Cause v2 catalog cursor did not advance.");
    offset = nextOffset;
  }
  throw new Error("The Cause v2 catalog has more pages than can be loaded safely. Narrow your search and retry.");
}

async function readCatalog(signal: AbortSignal) {
  const [v1, v2] = await Promise.all([readV1Catalog(signal), readV2Catalog(signal)]);
  const causes: CatalogRow[] = [
    ...v1.causes.map(cause => ({ source: "v1" as const, cause })),
    ...v2.causes.map(cause => ({ source: "v2" as const, cause })),
  ];
  causes.sort((a, b) => BigInt(a.cause.createdAt) > BigInt(b.cause.createdAt) ? -1
    : BigInt(a.cause.createdAt) < BigInt(b.cause.createdAt) ? 1 : 0);
  return { causes, now: BigInt(v1.now) >= BigInt(v2.now) ? v1.now : v2.now };
}

function causeStatus(cause: CauseV1CatalogCause, now: string): PrototypeCause["status"] {
  switch (cause.state) {
    case "Funding":
      if (BigInt(cause.fundingDeadline) <= BigInt(now)) return "Awaiting proof";
      return cause.paused ? "Paused" : "Funding";
    case "AwaitingProof": return "Awaiting proof";
    case "InReview": return "In review";
    case "Approved": return "Proof approved";
    case "Refundable": return "Refund available";
    default: return cause.state;
  }
}

function formatUsdCents(cents: number) {
  return `$${(cents / 100).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

function shortWallet(wallet: string) { return `${wallet.slice(0, 6)}…${wallet.slice(-4)}`; }

function toCauseView(cause: CauseV1CatalogCause, now: string, prices: MarketPriceResult | null,
  source: CatalogRow["source"], rating: string | null): PrototypeCause {
  const estimate = prices ? estimateUsdc(cause.netTotal, prices) : null;
  const raisedCents = estimate !== null && Number.isFinite(estimate * 100) ? Math.round(estimate * 100) : 0;
  const goal = BigInt(cause.goal);
  const progress = goal > 0n ? Number(BigInt(cause.netTotal) * 10_000n / goal) / 100 : 0;
  const remainingSeconds = BigInt(cause.fundingDeadline) - BigInt(now);
  const daysLeft = Math.max(0, Number((remainingSeconds + 86_399n) / 86_400n));
  return {
    id: source === "v2" ? `v2-${cause.id}` : cause.id,
    title: cause.title,
    category: cause.category,
    image: cause.coverSrc,
    organizer: cause.creatorUsername ? `@${cause.creatorUsername}` : shortWallet(cause.creatorWallet),
    place: cause.location,
    organizerRating: rating,
    pick: { createdAt: cause.createdAt, now, goal: cause.goal, netTotal: cause.netTotal, recentDonorCount: cause.recentDonorCount },
    summary: cause.summary,
    raised: raisedCents,
    target: cause.goalUsdCents,
    raisedDisplay: estimate === null ? "Market estimate unavailable" : `≈ ${formatUsdCents(raisedCents)} USDC`,
    targetDisplay: formatUsdCents(cause.goalUsdCents),
    progressPercentOverride: Math.min(100, progress),
    donors: cause.donorCount,
    daysLeft,
    organizerFeeBps: 0,
    recurring: cause.recurring,
    status: causeStatus(cause, now),
  };
}

export default function CauseV1CausesScreen({ initialSavedOnly = false, categorySlugParam }: { initialSavedOnly?: boolean; categorySlugParam?: string }) {
  const [causes, setCauses] = useState<PrototypeCause[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);

  const refresh = useCallback(async (signal: AbortSignal) => {
    const [catalog, market] = await Promise.all([
      readCatalog(signal),
      fetch("/api/market-prices", { credentials: "same-origin", cache: "no-store", signal })
        .then(async response => response.ok ? validateMarketPrices(await response.json()) : null)
        .catch(() => null),
    ]);
    const prices = market?.status === "unavailable" ? null : market;
    if (signal.aborted) return;
    const ratings = new Map<string, RatingTotals[]>();
    for (const { cause } of catalog.causes) {
      if (!cause.ratings) continue;
      const previous = ratings.get(cause.creatorWallet) ?? [];
      previous.push(cause.ratings);
      ratings.set(cause.creatorWallet, previous);
    }
    const figures = new Map(Array.from(ratings, ([wallet, totals]) => [wallet, organizerRating(totals).figure]));
    setCauses(catalog.causes.map(({ cause, source }) => toCauseView(cause, catalog.now, prices, source, figures.get(cause.creatorWallet) ?? null)));
    setError(null);
    setLoading(false);
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(20_000)]);
    const timer = window.setTimeout(() => {
      void refresh(signal).catch(cause => {
        if (controller.signal.aborted) return;
        setError(cause instanceof Error ? cause.message : "The Causes catalog is unavailable. Refresh and try again.");
        setLoading(false);
      });
    }, 0);
    return () => { window.clearTimeout(timer); controller.abort(); };
  }, [attempt, refresh]);

  return <PrototypeCausesScreen live initialSavedOnly={initialSavedOnly} categorySlugParam={categorySlugParam} causes={causes}
    loading={loading} loadError={error} onRetry={() => { setLoading(true); setError(null); setAttempt(value => value + 1); }} />;
}
