"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { enableWalletUsdc, walletUsdcState } from "@/app/usdc-wallet-actions";
import { AppBar, Btn, Ico, IconButton } from "@/components/ui/kit";
import { useGoBack } from "@/lib/ui/useGoBack";
import styles from "./PrototypeTopUpScreen.module.css";

type WalletState = Awaited<ReturnType<typeof walletUsdcState>>;

export default function UsdcFaucetScreen({ localPreview = false }: { localPreview?: boolean }) {
  return localPreview ? <LocalPreviewFaucetScreen /> : <LiveUsdcFaucetScreen />;
}

function LocalPreviewFaucetScreen() {
  const goBack = useGoBack("/");
  return <div className={styles.screen}>
    <AppBar leading={<IconButton ariaLabel="Back" onClick={goBack}>{Ico.back({})}</IconButton>} title="Add money" />
    <section className={styles.currencyChooser}>
      <h1>Testnet USDC faucet</h1>
      <p className={styles.intro}>Local preview only. This preview has no Testnet wallet connection and does not create or change a USDC balance.</p>
      <p className={styles.instruction}>Use a signed-in account to open your personal wallet and the Circle Testnet faucet.</p>
    </section>
  </div>;
}

function LiveUsdcFaucetScreen() {
  const goBack = useGoBack("/");
  const [wallet, setWallet] = useState<WalletState | null>(null);
  const [loading, setLoading] = useState(true);
  const [settingUp, setSettingUp] = useState(false);
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState("");

  const refresh = useCallback(async () => {
    setLoading(true);
    const result = await walletUsdcState().catch(() => ({ ok: false as const, code: "unavailable" as const, error: "The Testnet USDC balance is unavailable." }));
    setWallet(result);
    setLoading(false);
  }, []);
  useEffect(() => { void refresh(); }, [refresh]);

  async function copyAddress() {
    if (!wallet?.ok) return;
    setError("");
    try { await navigator.clipboard.writeText(wallet.address); setCopied(true); }
    catch { setError("Could not copy the wallet address. Select it and copy it manually."); }
  }

  async function enable() {
    setSettingUp(true); setError(""); setCopied(false);
    try {
      const result = await enableWalletUsdc();
      if (!result.ok) setError(result.error);
      await refresh();
    } catch { setError("USDC setup could not be confirmed. Refresh the wallet state before trying again."); }
    finally { setSettingUp(false); }
  }

  return <div className={styles.screen}>
    <AppBar leading={<IconButton ariaLabel="Back" onClick={goBack}>{Ico.back({})}</IconButton>} title="Add money" />
    <section className={styles.currencyChooser}>
      <h1>Get Testnet USDC</h1>
      <p className={styles.intro}>Circle’s public faucet sends 20 USDC to a Stellar Testnet wallet every 2 hours. This is a real Testnet claim; the balance below changes only after Horizon confirms the transfer.</p>
      {loading ? <p role="status" className={styles.instruction}>Checking your USDC wallet…</p> : null}
      {wallet && !wallet.ok ? <section className={styles.stateCard} aria-label="USDC wallet unavailable">
        <p role="status">{wallet.error}</p>
        {wallet.code === "guest" ? <Link href="/signin?next=%2Ftopup%3Fmethod%3Dusdc-faucet%26cur%3Dusdc">Sign in</Link> : <button className={styles.refresh} type="button" onClick={() => void refresh()}>Refresh wallet</button>}
      </section> : null}
      {wallet?.ok ? <>
        <section className={styles.stateCard} aria-label="Testnet USDC wallet">
          <span className={styles.badge}><img width="30" height="30" src="/prototype-money/usdc.svg" alt="" /></span>
          <h2>{wallet.trustlineAuthorizationBlocked ? "USDC unavailable for this wallet" : wallet.trustlineEnabled ? `${wallet.balance} USDC available` : "Enable USDC for this wallet"}</h2>
          <p>{wallet.trustlineAuthorizationBlocked ? "Circle has not authorized this wallet’s USDC trustline. Use another wallet or contact support." : wallet.trustlineEnabled ? "Circle-issued USDC · Stellar Testnet" : "Your wallet needs a Circle USDC trustline before it can receive the asset."}</p>
          <code className={styles.address}>{wallet.address}</code>
          <button className={styles.copyAddress} type="button" onClick={copyAddress}>{copied ? "Address copied" : "Copy wallet address"}</button>
          {wallet.trustlineAuthorizationBlocked ? <button className={styles.refresh} disabled={loading} type="button" onClick={() => void refresh()}>Refresh wallet status</button>
            : !wallet.trustlineEnabled ? <>
            {!wallet.trustlineSetupReady ? <p className={styles.instruction}>More Testnet balance is required to cover Stellar’s reserve for this trustline and its network fee.</p> : null}
            <Btn disabled={!wallet.trustlineSetupReady} loading={settingUp} onClick={enable}>Enable USDC</Btn>
          </> : <a className={styles.method} href="https://faucet.circle.com/" target="_blank" rel="noopener noreferrer">
            <span className={styles.badge} aria-hidden="true">↗</span><span className={styles.copy}><span className={styles.name}>Open Circle Testnet faucet</span><span className={styles.note}>Choose Stellar Testnet and paste the copied wallet address</span></span>
          </a>}
          {wallet.trustlineEnabled ? <button className={styles.refresh} disabled={loading} type="button" onClick={() => void refresh()}>Refresh USDC balance</button> : null}
        </section>
        {wallet.trustlineEnabled ? <p className={styles.instruction}>After the faucet confirms, refresh here to read the on-chain balance. Salapi does not mark a claim complete or add a balance before that read.</p> : null}
      </> : null}
      {error ? <p className={styles.error} role="alert">{error}</p> : null}
    </section>
  </div>;
}
