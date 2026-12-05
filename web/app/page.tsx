"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { homeWalletOverview } from "@/app/home-read-actions";
import { readHomeVaultBalance, type HomeVaultFigure } from "@/lib/home-vault";
import { formatUsdcList } from "@/lib/usdc-money";
import { requireWalletState } from "@/lib/wallet-state";
import {
  openHomeCauses, readHomeListedCauses, readHomeRecentDonations, readPublicHomeCauses,
  type HomeCauseCatalog, type HomeListedCauses, type HomeRecentDonations,
} from "@/lib/home-campaigns";
import { isLocalPreview } from "@/lib/local-preview";
import { whenScreenSettled } from "@/lib/ui/screen-settled";
import { useAccountPhoto } from "@/components/useAccountPhoto";
import { useUsdcSignInOffer } from "@/components/UsdcSignInOffer";
import { supabaseConfigured } from "@/lib/supabase/env";
import PrototypeHomeScreen, { type PrototypeHomeLiveData } from "@/components/screens/PrototypeHomeScreen";

export default function Home() {
  if (isLocalPreview) return <PrototypeHomeScreen />;
  return <LiveHome />;
}

function LiveHome() {
  const photo = useAccountPhoto();
  const guest = photo.code === "unauthenticated" || (!supabaseConfigured() && photo.status === "ready" && !photo.profile);
  const [wallet, setWallet] = useState<PrototypeHomeLiveData["wallet"]>(null);
  const [handle, setHandle] = useState<string | null>(null);
  // [C25] Decided on the server by the root layout, so the guest pill's first render is already right.
  const usdcSignInGrant = useUsdcSignInOffer();
  const [walletError, setWalletError] = useState("");
  const [vaultFigure, setVaultFigure] = useState<HomeVaultFigure | null>(null);
  const [vaultLoading, setVaultLoading] = useState(true);
  const [catalog, setCatalog] = useState<HomeCauseCatalog & { status: "loading" | "ready" | "unavailable"; listed?: HomeListedCauses }>({
    status: "loading", causes: [], now: "0",
  });
  // The LIVE strip's donations, kept with the catalog they were read for, so a reloaded catalog never shows old ones.
  const [recent, setRecent] = useState<{ catalog: HomeCauseCatalog; donations: HomeRecentDonations } | null>(null);
  const walletRequest = useRef(0);
  const vaultRequest = useRef<AbortController | null>(null);
  const catalogRequest = useRef<AbortController | null>(null);

  // Each section reads on its own and fills when its read finishes: the wallet card (one Server Action for balance and
  // @username), the cause picks and the Vault tile (public GETs). None waits for another.
  const loadWallet = useCallback(async () => {
    const request = ++walletRequest.current;
    setWalletError("");
    try {
      const { wallet: state, handle: name } = await homeWalletOverview();
      if (request !== walletRequest.current) return;
      setHandle(name);
      try { setWallet(requireWalletState(state)); }
      catch { setWalletError("Your wallet balance is unavailable."); }
    } catch {
      if (request !== walletRequest.current) return;
      setHandle(null);
      setWalletError("Your wallet balance is unavailable.");
    }
  }, []);

  const loadCatalog = useCallback(async () => {
    catalogRequest.current?.abort();
    const request = new AbortController();
    catalogRequest.current = request;
    setCatalog({ status: "loading", causes: [], now: "0" });
    try {
      const result = await readPublicHomeCauses(request.signal);
      // No cause is open for donations: ask the Causes catalog whether any cause is listed at all, so Home says
      // "none open right now" rather than "no causes yet" while causes wait for proof or payout.
      const listed: HomeListedCauses = result.causes.length > 0 || openHomeCauses(result).length > 0 ? true
        : await readHomeListedCauses(request.signal).catch(() => null);
      if (!request.signal.aborted) setCatalog({ status: "ready", ...result, listed });
    } catch {
      if (!request.signal.aborted) setCatalog({ status: "unavailable", causes: [], now: "0" });
    }
  }, []);

  const loadVault = useCallback(async () => {
    vaultRequest.current?.abort();
    const request = new AbortController();
    vaultRequest.current = request;
    setVaultLoading(true);
    try {
      const figure = await readHomeVaultBalance(request.signal);
      if (!request.signal.aborted) setVaultFigure(figure);
    } catch {
      if (!request.signal.aborted) setVaultFigure(null);
    } finally {
      if (!request.signal.aborted) setVaultLoading(false);
    }
  }, []);

  useEffect(() => {
    const task = setTimeout(() => { void loadWallet(); void loadCatalog(); void loadVault(); }, 0);
    return () => {
      clearTimeout(task);
      walletRequest.current++;
      vaultRequest.current?.abort();
      catalogRequest.current?.abort();
    };
  }, [loadWallet, loadCatalog, loadVault]);

  // The LIVE strip is optional and reads last: only once the picks are drawn and the screen has settled (no section
  // loading, no response for a second, the browser idle), so it never delays Home's own data. A failed read leaves
  // the strip out, as the prototype does with no donations.
  useEffect(() => {
    if (catalog.status !== "ready") return;
    const open = openHomeCauses(catalog);
    if (!open.length) return;
    const request = new AbortController();
    const cancel = whenScreenSettled(() => {
      readHomeRecentDonations(open, request.signal)
        .then(donations => { if (!request.signal.aborted) setRecent({ catalog, donations }); })
        .catch(() => { /* No strip. */ });
    });
    return () => { cancel(); request.abort(); };
  }, [catalog]);

  return <PrototypeHomeScreen liveData={{
    guest,
    handle,
    wallet,
    walletLoading: wallet === null && !walletError,
    walletError,
    vaultBalanceStroops: vaultFigure?.balance ?? null,
    // The USDC vault is exact dollars on a list (rounded toward zero); the XLM vault stays a market estimate.
    vaultExactLabel: vaultFigure?.asset === "USDC" ? formatUsdcList(vaultFigure.balance) : null,
    vaultLoading,
    catalog,
    recentDonations: recent?.catalog === catalog ? recent.donations : null,
    usdcSignInGrant,
    onRetryWallet: () => { void loadWallet(); },
    onRetryCatalog: () => { void loadCatalog(); },
  }} />;
}
