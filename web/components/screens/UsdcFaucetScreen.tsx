"use client";

// Top up · USDC · Faucet (src/screens/TopUp51.tsx, the Faucet method). The source credits a sample balance; Salapi
// cannot, so this step opens Circle's public Testnet faucet for the person's own wallet and reads the balance only
// after Horizon confirms it. Nothing is marked complete before that read.
import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { RiCheckLine, RiExternalLinkLine, RiFileCopyLine } from "@remixicon/react";
import { claimUsdcGrant, enableWalletUsdc, walletUsdcState } from "@/app/usdc-wallet-actions";
import { useT } from "@/components/I18nProvider";
import { walletCopy, walletMessage } from "@/lib/i18n/wallet-parity";
import { useGoBack } from "@/lib/ui/useGoBack";
import { Card, FieldHint, MethodCard, SwapIcon, WalletButton, WalletHeader, walletStyles as kit } from "@/components/wallet/WalletKit";
import { WebUsdcCover, useWebSides } from "@/components/web/WebMoneyPanel";
import styles from "./PrototypeTopUpScreen.module.css";
import { invalidateMoneyReads } from "@/lib/ui/private-cache";

type WalletState = Awaited<ReturnType<typeof walletUsdcState>>;

export default function UsdcFaucetScreen({ localPreview = false }: { localPreview?: boolean }) {
  return localPreview ? <LocalPreviewFaucetScreen /> : <LiveUsdcFaucetScreen />;
}

function LocalPreviewFaucetScreen() {
  const goBack = useGoBack("/");
  const { locale } = useT();
  const w = walletCopy(locale);
  return <div className={kit.screen}>
    <WalletHeader title={w("Add money")} backLabel={w("Back")} onBack={goBack} />
    <Card>
      <h2 className={kit.labelMd}>{w("Testnet USDC faucet")}</h2>
      <p className={styles.faucetNote}>{w("Local preview only. This preview has no Testnet wallet connection and does not create or change a USDC balance.")}</p>
      <p className={styles.faucetNote}>{w("Use a signed-in account to open your personal wallet and the Circle Testnet faucet.")}</p>
    </Card>
  </div>;
}

function LiveUsdcFaucetScreen() {
  const goBack = useGoBack("/");
  const { locale } = useT();
  const w = walletCopy(locale), { web, root } = useWebSides();
  const [wallet, setWallet] = useState<WalletState | null>(null);
  const [loading, setLoading] = useState(true);
  const [settingUp, setSettingUp] = useState(false);
  const [checkingGrant, setCheckingGrant] = useState(false);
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
    catch { setError(w("Could not copy the wallet address. Select it and copy it manually.")); }
  }

  async function enable() {
    setSettingUp(true); setError(""); setCopied(false);
    try {
      const result = await enableWalletUsdc().finally(invalidateMoneyReads);
      if (!result.ok) setError(result.error);
      await refresh();
    } catch { setError("USDC setup could not be confirmed. Refresh the wallet state before trying again."); }
    finally { setSettingUp(false); }
  }

  // The 100 Testnet USDC grant. Nothing shows unless the server reports one for this wallet (never while grants are off).
  async function checkGrant() {
    setCheckingGrant(true); setError("");
    try { await claimUsdcGrant().finally(invalidateMoneyReads); await refresh(); }
    catch { await refresh(); }
    finally { setCheckingGrant(false); }
  }
  const grant = wallet?.ok ? wallet.grant?.status : undefined;

  return <div {...root} data-faucet-screen="true">
    {web ? <WebUsdcCover /> : null}
    <WalletHeader title={w("Add money")} backLabel={w("Back")} onBack={goBack} />
    <Card>
      <h2 className={kit.labelMd}>{w("Get Testnet USDC")}</h2>
      <p className={styles.faucetNote}>{w("Circle’s public faucet sends 20 USDC to a Stellar Testnet wallet every 2 hours. This is a real Testnet claim; your balance changes only after Horizon confirms the transfer.")}</p>
    </Card>
    {loading ? <p role="status" className={styles.faucetStatus}>{w("Checking your USDC wallet…")}</p> : null}
    {wallet && !wallet.ok ? <Card className={styles.faucetCard}>
      <p role="status" className={styles.faucetNote}>{walletMessage(locale, wallet.error)}</p>
      {wallet.code === "guest" ? <Link className={kit.link} href="/signin?next=%2Ftopup%3Fmethod%3Dusdc-faucet%26cur%3Dusdc">{w("Sign in")}</Link>
        : <button className={kit.link} type="button" onClick={() => void refresh()}>{w("Refresh wallet status")}</button>}
    </Card> : null}
    {grant === "pending" || grant === "paid" || grant === "failed" || grant === "skipped" ? <Card className={styles.faucetCard}>
      <h2 className={kit.labelMd}>{w("100 Testnet USDC from Salapi")}</h2>
      <p role="status" className={styles.faucetNote}>{grant === "paid" ? w("Salapi added 100 Testnet USDC to your wallet. Testnet USDC has no real-world value.")
        : grant === "skipped" ? w("This account does not get the 100 Testnet USDC from Salapi. It is given once per Google account. You can still use the Circle faucet.")
        : grant === "failed" ? w("Salapi could not add the 100 Testnet USDC to this wallet. You can still use the Circle faucet.")
          : w("Salapi is adding 100 Testnet USDC to your wallet. It shows here once Stellar Testnet confirms it.")}</p>
      {grant === "pending" ? <WalletButton kind="secondary" disabled={loading} busy={checkingGrant} onClick={checkGrant}>{w("Check again")}</WalletButton> : null}
    </Card> : null}
    {wallet?.ok ? <Card className={styles.faucetCard}>
      <span className={styles.faucetHead}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img width="32" height="32" src="/prototype-money/usdc.svg" alt="" />
        <h2 className={kit.labelMd}>{wallet.trustlineAuthorizationBlocked ? w("USDC unavailable for this wallet") : wallet.trustlineEnabled ? w("{amount} USDC available", { amount: wallet.balance }) : w("Enable USDC for this wallet")}</h2>
      </span>
      <p className={styles.faucetNote}>{wallet.trustlineAuthorizationBlocked ? w("Circle has not authorized this wallet’s USDC trustline. Use another wallet or contact support.") : wallet.trustlineEnabled ? w("Circle-issued USDC · Stellar Testnet") : w("Your wallet needs a Circle USDC trustline before it can receive USDC. Enabling it makes no transfer.")}</p>
      <div className={styles.faucetAddress}>
        <code>{wallet.address.toLowerCase()}</code>
        <button type="button" className={styles.faucetCopy} aria-label={copied ? w("Address copied") : w("Copy wallet address")} onClick={copyAddress}>
          <SwapIcon on={copied} from={<RiFileCopyLine size={18} />} to={<RiCheckLine size={18} />} />
        </button>
      </div>
      {wallet.trustlineAuthorizationBlocked ? <button className={kit.link} disabled={loading} type="button" onClick={() => void refresh()}>{w("Refresh wallet status")}</button>
        : !wallet.trustlineEnabled ? <>
          {!wallet.trustlineSetupReady ? <FieldHint>{w("More Testnet balance is required to cover Stellar’s reserve for this trustline and its network fee.")}</FieldHint> : null}
          <WalletButton kind="secondary" disabled={!wallet.trustlineSetupReady} busy={settingUp} onClick={enable}>{w("Enable USDC")}</WalletButton>
        </> : <>
          <MethodCard href="https://faucet.circle.com/" badge={<RiExternalLinkLine size={18} aria-hidden />} name={w("Open Circle Testnet faucet")} note={w("Choose Stellar Testnet and paste the copied wallet address")} />
          <button className={kit.link} disabled={loading} type="button" onClick={() => void refresh()}>{w("Refresh USDC balance")}</button>
          <FieldHint>{w("After the faucet confirms, refresh here to read the on-chain balance. Salapi does not mark a claim complete or add a balance before that read.")}</FieldHint>
        </>}
    </Card> : null}
    {error ? <FieldHint tone="error">{walletMessage(locale, error)}</FieldHint> : null}
  </div>;
}
