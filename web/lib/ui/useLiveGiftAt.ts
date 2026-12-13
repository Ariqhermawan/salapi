"use client";

import { useEffect, useState } from "react";
import { supabaseConfigured } from "@/lib/supabase/env";
import { createSupabaseBrowser } from "@/lib/supabase/client";

/**
 * Owner (13 Dec 2026): the figures on every screen move as soon as money moves, as the landing's do. Every confirmed
 * gift moves the landing's one-row snapshot (lib/server/landingStats.ts); this follows it over Supabase Realtime, as Home's
 * LIVE strip and the Vault do, and answers the time of the latest one in ms ("" until one arrives). A read keyed on it
 * runs again at once, and sent as `at=` it misses the edge copy (Home's recent donations read does the same). An empty
 * `channelName` follows nothing (a loading frame or an example page).
 */
export function useLiveGiftAt(channelName: string): string {
  const [at, setAt] = useState("");
  useEffect(() => {
    if (!channelName || !supabaseConfigured()) return;
    const supabase = createSupabaseBrowser();
    const channel = supabase.channel(channelName)
      .on("postgres_changes", { event: "UPDATE", schema: "public", table: "landing_stats_snapshot" }, payload => {
        const ms = Date.parse(String((payload.new as { as_of?: unknown } | null)?.as_of ?? ""));
        if (Number.isFinite(ms) && ms > 0) setAt(String(ms));
      })
      .subscribe();
    return () => { void supabase.removeChannel(channel); };
  }, [channelName]);
  return at;
}
