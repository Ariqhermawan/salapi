"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { myHandle, walletState } from "@/app/actions";
import { disasterV4State } from "@/app/disaster-v4-actions";
import { requireWalletState } from "@/lib/wallet-state";
import { readPublicHomeCauses, type HomeCauseCatalog } from "@/lib/home-campaigns";
import { isLocalPreview } from "@/lib/local-preview";
import { useAccountPhoto } from "@/components/useAccountPhoto";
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
  const [walletError, setWalletError] = useState("");
  const [vaultBalanceStroops, setVaultBalanceStroops] = useState<string | null>(null);
  const [vaultLoading, setVaultLoading] = useState(true);
  const [catalog, setCatalog] = useState<HomeCauseCatalog & { status: "loading" | "ready" | "unavailable" }>({
    status: "loading", causes: [], now: "0",
  });
  const walletRequest = useRef(0);
  const vaultRequest = useRef(0);
  const catalogRequest = useRef<AbortController | null>(null);

  const loadWallet = useCallback(async () => {
    const request = ++walletRequest.current;
    setWalletError("");
    const balance = async () => {
      try {
        const state = requireWalletState(await walletState());
        if (request === walletRequest.current) setWallet(state);
      } catch {
        if (request === walletRequest.current) setWalletError("Your wallet balance is unavailable.");
      }
    };
    const identity = async () => {
      try {
        const name = await myHandle();
        if (request === walletRequest.current) setHandle(name);
      } catch {
        if (request === walletRequest.current) setHandle(null);
      }
    };
    await Promise.all([balance(), identity()]);
  }, []);

  const loadCatalog = useCallback(async () => {
    catalogRequest.current?.abort();
    const request = new AbortController();
    catalogRequest.current = request;
    setCatalog({ status: "loading", causes: [], now: "0" });
    try {
      const result = await readPublicHomeCauses(request.signal);
      if (!request.signal.aborted) setCatalog({ status: "ready", ...result });
    } catch {
      if (!request.signal.aborted) setCatalog({ status: "unavailable", causes: [], now: "0" });
    }
  }, []);

  const loadVault = useCallback(async () => {
    const request = ++vaultRequest.current;
    setVaultLoading(true);
    try {
      const state = await disasterV4State();
      if (request === vaultRequest.current) setVaultBalanceStroops(state.ok ? state.status.balance : null);
    } catch {
      if (request === vaultRequest.current) setVaultBalanceStroops(null);
    } finally {
      if (request === vaultRequest.current) setVaultLoading(false);
    }
  }, []);

  useEffect(() => {
    const task = setTimeout(() => { void loadWallet(); void loadCatalog(); void loadVault(); }, 0);
    return () => {
      clearTimeout(task);
      walletRequest.current++;
      vaultRequest.current++;
      catalogRequest.current?.abort();
    };
  }, [loadWallet, loadCatalog, loadVault]);

  return <PrototypeHomeScreen liveData={{
    guest,
    handle,
    wallet,
    walletLoading: wallet === null && !walletError,
    walletError,
    vaultBalanceStroops,
    vaultLoading,
    catalog,
    onRetryWallet: () => { void loadWallet(); },
    onRetryCatalog: () => { void loadCatalog(); },
  }} />;
}
