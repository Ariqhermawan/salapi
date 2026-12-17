"use client";

import { createContext, startTransition, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { isLocalPreview } from "@/lib/local-preview";
import { QUOTE_REFRESH_MS, isSupersededQuote, quoteRenewInMs, validateMarketPrices, type MarketPriceResult } from "@/lib/market-prices";

type MarketPricesContextValue = {
  prices: MarketPriceResult;
  loading: boolean;
  refresh: (forceRefresh?: boolean) => Promise<void>;
};
const MarketPricesContext = createContext<MarketPricesContextValue | null>(null);
const unavailable = (): MarketPriceResult => ({ status: "unavailable", source: "CoinGecko", reason: isLocalPreview ? "preview" : "provider-unavailable" });
/** A quote due for renewal, or already stale, is asked for again no more often than this while it stays that way. */
const RENEW_RETRY_MS = 10_000;

/** One public quote request and one visibility listener for all wallet widgets. */
export function MarketPricesProvider({ children }: { children: React.ReactNode }) {
  const [prices, setPricesNow] = useState<MarketPriceResult>(unavailable);
  const [loading, setLoadingNow] = useState(!isLocalPreview);
  // A quote is a transition: this context sits above every page, and an urgent change reaching a part of a page whose
  // code is still loading makes React drop that part's server HTML and show its loading frame again until the code
  // comes (17 Dec 2026: a cause page's skeleton came back over the drawn page on a hard load). A transition waits.
  const setPrices = useCallback((next: MarketPriceResult) => startTransition(() => setPricesNow(next)), []);
  const setLoading = useCallback((next: boolean) => startTransition(() => setLoadingNow(next)), []);
  const currentPrices = useRef(prices);
  const inFlight = useRef<Promise<void> | null>(null);
  const request = useRef<AbortController | null>(null);
  const mounted = useRef(false);
  const refreshFailed = useRef(false);
  const inFlightForced = useRef(false);
  const lastRequestAt = useRef(0);

  const requestQuote = useCallback((forceRefresh: boolean): Promise<void> => {
    if (isLocalPreview || !mounted.current) return Promise.resolve();
    if (inFlight.current) return inFlight.current;
    const controller = new AbortController();
    request.current = controller;
    inFlightForced.current = forceRefresh;
    lastRequestAt.current = Date.now();
    setLoading(true);
    const timeout = setTimeout(() => controller.abort(), 8000);
    const task = (async () => {
      try {
        // Keep Preview protection cookies on this same-origin app route. The
        // CoinGecko key and upstream provider request remain server-only.
        const response = await fetch(forceRefresh ? "/api/market-prices?refresh=1" : "/api/market-prices", { signal: controller.signal, cache: "no-store", credentials: "same-origin" });
        if (!response.ok) throw new Error("Market quote unavailable");
        const incoming = validateMarketPrices(await response.json(), Date.now());
        if (incoming.status === "unavailable") {
          // The last verified quote may remain usable briefly, never indefinitely.
          const previous = validateMarketPrices(currentPrices.current, Date.now());
          refreshFailed.current = true;
          const next = previous.status === "unavailable" ? incoming : { ...previous, status: "stale" as const };
          if (mounted.current && request.current === controller) {
            currentPrices.current = next;
            setPrices(next);
          }
          return;
        }
        if (mounted.current && request.current === controller) {
          // Another server instance or the edge can answer with an older copy: keep the newer quote held here.
          if (isSupersededQuote(incoming, currentPrices.current, Date.now())) return;
          refreshFailed.current = incoming.status === "stale";
          currentPrices.current = incoming;
          setPrices(incoming);
        }
      } catch {
        if (mounted.current && request.current === controller) {
          refreshFailed.current = true;
          const previous = validateMarketPrices(currentPrices.current, Date.now());
          const next = previous.status === "unavailable" ? unavailable() : { ...previous, status: "stale" as const };
          currentPrices.current = next;
          setPrices(next);
        }
      } finally {
        clearTimeout(timeout);
        if (request.current === controller) {
          request.current = null;
          inFlight.current = null;
          if (mounted.current) setLoading(false);
        }
      }
    })();
    inFlight.current = task;
    return task;
  }, [setLoading, setPrices]);

  const refresh = useCallback((forceRefresh = false): Promise<void> => {
    const pending = inFlight.current;
    // A manual refresh never settles for an automatic answer that left the quote short of fresh.
    if (pending && forceRefresh && !inFlightForced.current) {
      return pending.then(() => validateMarketPrices(currentPrices.current, Date.now()).status === "fresh"
        ? undefined : requestQuote(true));
    }
    return requestQuote(forceRefresh);
  }, [requestQuote]);

  const updateAge = useCallback(() => {
    const now = Date.now();
    let aged = validateMarketPrices(currentPrices.current, now);
    if (refreshFailed.current && aged.status !== "unavailable") aged = { ...aged, status: "stale" };
    if (aged.status !== currentPrices.current.status) {
      currentPrices.current = aged;
      setPrices(aged);
    }
    // Ask again shortly before a fresh quote would be labelled stale, and keep asking while it is stale, instead of
    // waiting for the next minute's poll. This spends no provider credit of its own: the server rereads its data cache
    // no more often than every 10 s, makes at most one uncached read a minute and backs off a minute after a failure.
    const due = aged.status === "stale" || (aged.status === "fresh" && quoteRenewInMs(aged, now) <= 0);
    if (due && !document.hidden && now - lastRequestAt.current >= RENEW_RETRY_MS) void refresh();
  }, [refresh, setPrices]);

  useEffect(() => {
    mounted.current = true;
    if (isLocalPreview) return () => { mounted.current = false; };
    const initial = setTimeout(() => { void refresh(); }, 0);
    const polling = setInterval(() => { if (!document.hidden) void refresh(); }, QUOTE_REFRESH_MS);
    // Age independently of fetching, so hidden tabs or failures cannot keep an
    // expired price labelled fresh. Resume validates immediately before fetching.
    const aging = setInterval(updateAge, 1000);
    const resume = () => { updateAge(); if (!document.hidden) void refresh(); };
    document.addEventListener("visibilitychange", resume);
    return () => {
      mounted.current = false;
      clearTimeout(initial);
      clearInterval(polling);
      clearInterval(aging);
      document.removeEventListener("visibilitychange", resume);
      request.current?.abort();
      request.current = null;
      inFlight.current = null;
    };
  }, [refresh, updateAge]);

  const value = useMemo(() => ({ prices, loading, refresh }), [prices, loading, refresh]);
  return <MarketPricesContext value={value}>{children}</MarketPricesContext>;
}

export function useMarketPrices() {
  const context = useContext(MarketPricesContext);
  if (!context) throw new Error("useMarketPrices must be used within MarketPricesProvider");
  return context;
}
