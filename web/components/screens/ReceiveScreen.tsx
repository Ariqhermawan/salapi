"use client";

// Receive C4 (owner decision 12 Dec 2026, docs/product/plan-v42.md), over Figma v4.2 · 49 Receive and 49c Before you
// send (src/screens/Receive49.tsx): testers new to crypto could not tell what the address and memo were for. A blue card
// says it receives USDC into a Salapi crypto wallet on Stellar, with an Address and a Memo tab, the full address and its
// copy; three steps say how to send from another wallet, and a warning keeps exchanges (real money) away. The QR still
// holds the plain address. USDC needs the Circle trustline first, so "Enable USDC" is a card of its own. Every account
// has its own wallet, so no memo is required: the Memo tab offers the @username for a sending app that insists on one.
import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import Image from "next/image";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { QRCodeCanvas, QRCodeSVG } from "qrcode.react";
import { RiAlertLine, RiCheckLine, RiDownloadLine, RiFileCopyLine, RiQuestionLine, RiShareLine } from "@remixicon/react";
import { enableWalletUsdc, walletUsdcState, type receiveWalletState } from "@/app/usdc-wallet-actions";
import { invalidateMoneyReads, PRIVATE_KEYS, readCached, rememberOwner, revalidateCached } from "@/lib/ui/private-cache";
import { readReceiveState } from "@/lib/ui/private-read";
import { createSupabaseBrowser } from "@/lib/supabase/client";
import { supabaseConfigured } from "@/lib/supabase/env";
import { receiveDestination } from "@/lib/receive";
import { drawReceivePoster } from "@/lib/receive-poster";
import { receiveCopy } from "@/lib/i18n/receive";
import { usdcDepositCopy } from "@/lib/i18n/usdc-deposit";
import { walletCopy, walletMessage } from "@/lib/i18n/wallet-parity";
import { useT } from "@/components/I18nProvider";
import { useXlmDollarsOnly } from "@/components/XlmDisplayProvider";
import { moneyCopy, moneyMessage } from "@/lib/i18n/revamp-money";
import { useGoBack } from "@/lib/ui/useGoBack";
import { isLocalPreview, localPreviewUsername, PREVIEW_WALLET } from "@/lib/local-preview";
import { Card, CtaBar, Doodle, StepsList, SwapIcon, WalletButton, WalletHeader, WalletSheet, walletStyles as kit } from "@/components/wallet/WalletKit";
import { useWebSides } from "@/components/web/WebMoneyPanel";
import styles from "./ReceiveScreen.module.css";

const SITE = "https://salapi.app";
// USDC's mark in the middle of the address code; level H keeps the code readable around it.
const USDC_MARK = { src: "/prototype-money/usdc.svg", width: 52, height: 52, excavate: true };
// A Stellar text memo holds 28 bytes; usernames are ASCII ([a-z0-9_]{3,32}), so a longer one offers no memo.
const MEMO_BYTES = 28;
type UsdcWalletState = Awaited<ReturnType<typeof walletUsdcState>>;
/** Whether this USDC state leaves the account's own address on screen: it was read for that wallet, the network does not know
 *  the wallet yet, or only the balance could not be read. The address is the account's, not this read's. */
const keepsAddress = (usdc: UsdcWalletState, address: string | null) =>
  usdc.ok ? usdc.address === address : usdc.code === "wallet-not-ready" || usdc.code === "unavailable";
const notShown = (usdc: UsdcWalletState) => usdc.ok ? "Your signed-in wallet changed. Try again before you share your address." : usdc.error;
type ReceiveRead = { ok: true; ownerId: string } & Awaited<ReturnType<typeof receiveWalletState>>;
const receiveRead = (owner: string) => (value: unknown): value is ReceiveRead => !!value && typeof value === "object"
  && (value as { ok?: unknown }).ok === true && (value as { ownerId?: unknown }).ownerId === owner
  && !!(value as { details?: unknown }).details && typeof (value as { details?: unknown }).details === "object";

export default function ReceiveScreen({ previewUsername }: { previewUsername?: string } = {}) {
  const { t, locale } = useT();
  const { root } = useWebSides();
  const m = moneyCopy(locale);
  const w = walletCopy(locale);
  // A viewer whose money is USDC sees no XLM (owner decision, 7 Dec 2026): Receive, its guidance and the poster name
  // only USDC. A viewer on XLM reads exactly as before.
  const usdcViewer = useXlmDollarsOnly();
  const c = receiveCopy(locale, usdcViewer);
  const deposit = usdcDepositCopy(locale, usdcViewer);
  const goBack = useGoBack("/");
  const router = useRouter();
  const [identity, setIdentity] = useState<{ address: string | null; username: string | null; identityUnavailable?: boolean }>(isLocalPreview
    ? { address: PREVIEW_WALLET.address, username: previewUsername ?? PREVIEW_WALLET.handle } : { address: null, username: null });
  const [walletState, setWalletState] = useState<UsdcWalletState | null>(isLocalPreview
    ? { ok: true, address: PREVIEW_WALLET.address, trustlineEnabled: true, trustlineAuthorizationBlocked: false, balance: "0", balanceUnits: "0", networkFeeReady: false, trustlineSetupReady: false, withdrawalAvailable: false, withdrawalUnavailable: "", withdrawalFeeUnits: "2500000" }
    : null);
  const [settingUpUsdc, setSettingUpUsdc] = useState(false);
  /** Try again on the balance alone (the address stays), and on everything (`attempt` starts the reads over). */
  const [checking, setChecking] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [status, setStatus] = useState<"loading" | "ready" | "guest" | "error">(isLocalPreview ? "ready" : "loading");
  const [copied, setCopied] = useState(false);
  // The switch over the code: the address, or the optional memo (the @username) for apps that ask for one.
  const [code, setCode] = useState<"address" | "memo">("address");
  const [guidanceOpen, setGuidanceOpen] = useState(false);
  const [posterOpen, setPosterOpen] = useState(false);
  const [base, setBase] = useState(SITE);
  const [shareError, setShareError] = useState("");
  const owner = useRef<string | null | undefined>(undefined);
  const revision = useRef(0);
  const active = useRef(false);
  const copyTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (!isLocalPreview) return;
    const username = localPreviewUsername() ?? previewUsername ?? PREVIEW_WALLET.handle;
    setIdentity(current => ({ ...current, username }));
  }, [previewUsername]);

  useEffect(() => {
    active.current = true;
    const sequence = revision;
    const timer = copyTimer;
    let alive = true;
    let authRevision = 0;
    let unsubscribe = () => {};
    function unavailable() {
      setStatus("error");
      setShareError("Your wallet could not be loaded. Try again before you share your address.");
    }
    function applyOwner(nextOwner: string | null) {
      if (!alive || !active.current) return;
      // The SDK reports one page load's session more than once (SIGNED_IN, INITIAL_SESSION, and getUser below). The same
      // owner keeps the read already running: a second one queued behind it (Server Actions run one at a time) and the
      // page waited for both.
      if (owner.current === nextOwner) return;
      owner.current = nextOwner;
      const request = ++revision.current;
      setIdentity({ address: null, username: null });
      setWalletState(null);
      setCode("address");
      setCopied(false);
      setPosterOpen(false);
      setGuidanceOpen(false);
      setShareError("");
      setStatus(nextOwner ? "loading" : "guest");
      if (timer.current !== null) clearTimeout(timer.current);
      if (!nextOwner) return;
      rememberOwner(nextOwner);
      // Auth callbacks stay synchronous; server reads run after the SDK lock.
      queueMicrotask(async () => {
        if (!alive || !active.current || revision.current !== request) return;
        const current = () => alive && active.current && request === revision.current && owner.current === nextOwner;
        const valid = receiveRead(nextOwner);
        // Stale-while-revalidate: what this tab last read for this account shows at once; the read below replaces it.
        const kept = readCached<unknown>(nextOwner, PRIVATE_KEYS.receive)?.value;
        const shown = valid(kept) && usable(kept) && apply(kept);
        try {
          // One GET reads the account and its USDC state side by side (app/api/account/receive), shared with Home's
          // warm-up when that read is still in flight. Only a usable answer is kept for the next visit.
          const read = await revalidateCached(nextOwner, PRIVATE_KEYS.receive, fresh => readReceiveState(nextOwner, fresh),
            (value): value is ReceiveRead => valid(value) && usable(value));
          if (!current()) return;
          // A failed refresh leaves the kept answer on screen; without one, the screen says what failed, as before.
          if (valid(read) && (usable(read) || !shown)) { if (!apply(read)) unavailable(); }
          else if (!shown) unavailable();
        } catch { if (current() && !shown) unavailable(); }
      });
      /** A read that names this account's wallet and its USDC state (or a wallet Horizon does not know yet). */
      function usable({ details: result, usdc }: ReceiveRead): boolean {
        if (!result.ok || result.account.ownerId !== nextOwner) return false;
        const { address, handle: username, identityUnavailable } = result.account;
        if (address && !receiveDestination(address, username, SITE) || !address && identityUnavailable) return false;
        if (!address) return true;
        // A wallet still without its @username is sent to claim one: never kept, so the way back reads again.
        if (!username && !identityUnavailable) return false;
        return !!usdc && (usdc.ok ? usdc.address === address : usdc.code === "wallet-not-ready");
      }
      /** Shows one verified read; false (nothing shown) when it does not name this account's wallet. */
      function apply({ details: result, usdc: usdcState }: ReceiveRead): boolean {
        if (!result.ok || result.account.ownerId !== nextOwner) return false;
        const { address, handle: username, identityUnavailable } = result.account;
        if (address && !receiveDestination(address, username, SITE) || !address && identityUnavailable) return false;
        if (!address) { setIdentity({ address: null, username }); setStatus("ready"); return true; }
        if (!usdcState) return false;
        setWalletState(usdcState);
        if (!keepsAddress(usdcState, address)) { setStatus("error"); setShareError(notShown(usdcState)); return true; }
        setIdentity({ address, username, identityUnavailable });
        setStatus("ready");
        return true;
      }
    }
    if (isLocalPreview) {
      Promise.resolve(window.location.origin).then(origin => { if (alive && active.current) setBase(origin); });
    } else if (!supabaseConfigured()) {
      queueMicrotask(() => applyOwner(null));
    } else {
      try {
        const supabase = createSupabaseBrowser();
        const { data: { subscription } } = supabase.auth.onAuthStateChange((event, session) => {
          ++authRevision;
          applyOwner(event === "SIGNED_OUT" ? null : session?.user.id ?? null);
        });
        unsubscribe = () => subscription.unsubscribe();
        const initialRevision = authRevision;
        void supabase.auth.getUser().then(({ data, error }) => {
          if (!alive || !active.current || authRevision !== initialRevision) return;
          if (error && error.name !== "AuthSessionMissingError") { unavailable(); return; }
          applyOwner(data.user?.id ?? null);
        }).catch(() => { if (alive && active.current && authRevision === initialRevision) unavailable(); });
      } catch { queueMicrotask(() => { if (alive && active.current) unavailable(); }); }
    }
    return () => {
      alive = false;
      active.current = false;
      owner.current = undefined;
      ++sequence.current;
      unsubscribe();
      if (timer.current !== null) clearTimeout(timer.current);
    };
  }, [attempt]);

  const usernameLink = status === "ready" && identity.username
    ? receiveDestination(identity.address, identity.username, base)
    : null;
  // A saved wallet Horizon has no account for yet: its address shows, but it is not shared until setup activates it.
  const inactive = !isLocalPreview && status === "ready" && walletState?.ok === false && walletState.code === "wallet-not-ready";
  // Only the balance could not be read: receiving needs the address alone, so it stays, with a way to read again. The same read
  // tells whether the wallet takes USDC, so the line says that this is not known.
  const unread = !isLocalPreview && status === "ready" && walletState?.ok === false && walletState.code === "unavailable";
  // The address is shown, coded and shared for every verified signed-in wallet, whatever its USDC state.
  const destination = status === "ready" ? receiveDestination(identity.address, null, base) : null;
  // Server and client messages, in the chosen language when either dictionary knows them.
  const message = (text: string) => {
    const wallet = walletMessage(locale, text);
    return wallet !== text ? wallet : moneyMessage(locale, text);
  };
  const qrValue = destination && identity.address ? identity.address : "";
  const handle = usernameLink?.kind === "username" ? identity.username : null;
  // A wallet needs its @username first (Figma 06): the claim opens and comes back here.
  const needsUsername = !isLocalPreview && status === "ready" && !!identity.address && !identity.username && !identity.identityUnavailable;
  useEffect(() => { if (needsUsername) router.replace("/username?next=/receive"); }, [needsUsername, router]);
  const usdcReady = isLocalPreview || unread || (walletState?.ok === true && walletState.trustlineEnabled);
  const usdcBlocked = !isLocalPreview && walletState?.ok === true && walletState.trustlineAuthorizationBlocked;
  const note = inactive ? w("This wallet is not active on Stellar Testnet yet. Finish wallet setup before sharing this address.")
    : usdcViewer ? usdcReady ? w("Send only USDC on Stellar Testnet to this address.")
      : usdcBlocked ? w("This wallet cannot receive USDC. Do not send funds to this address.")
        : w("Enable USDC below, then send only USDC on Stellar Testnet to this address.")
    : usdcReady ? w("Send only XLM or USDC on Stellar Testnet to this address.")
    : usdcBlocked ? w("Send only XLM on Stellar Testnet to this address.")
      : w("Send only XLM on Stellar Testnet to this address. Enable USDC below to receive USDC.");

  function showUsdc(next: UsdcWalletState) {
    setWalletState(next);
    if (!keepsAddress(next, identity.address)) { setStatus("error"); setShareError(notShown(next)); }
  }

  async function readBalance() {
    const request = revision.current;
    setChecking(true);
    // Without an answer (no connection) the line and its button stay.
    const next = await walletUsdcState().catch(() => null);
    if (!active.current) return;
    setChecking(false);
    if (next && revision.current === request) showUsdc(next);
  }

  function startOver() {
    setShareError("");
    setStatus("loading");
    setAttempt(current => current + 1);
  }

  async function setupUsdc() {
    if (isLocalPreview || !active.current) return;
    const request = revision.current;
    setSettingUpUsdc(true);
    setShareError("");
    try {
      // The trustline's reserve moves XLM: every kept balance (and this screen's kept read) is read again, whatever
      // the answer and whether or not this screen is still open.
      const result = await enableWalletUsdc().finally(invalidateMoneyReads);
      if (!active.current || revision.current !== request) return;
      if (!result.ok) { setShareError(result.error); return; }
      const refreshed = await walletUsdcState();
      if (!active.current || revision.current !== request) return;
      showUsdc(refreshed);
    } catch {
      if (active.current && revision.current === request) setShareError("USDC setup could not be confirmed. Refresh the wallet state before trying again.");
    } finally {
      if (active.current && revision.current === request) setSettingUpUsdc(false);
    }
  }

  async function copyValue(value: string | null) {
    if (!value || !active.current) return;
    const request = revision.current;
    const current = () => active.current && revision.current === request;
    setShareError("");
    try {
      await navigator.clipboard.writeText(value);
      if (!current()) return;
      setCopied(true);
      if (copyTimer.current !== null) clearTimeout(copyTimer.current);
      copyTimer.current = setTimeout(() => { if (current()) setCopied(false); }, 1600);
    } catch {
      // The copy failed, so the line says the copy failed (Receive49.tsx: "Couldn't copy the address").
      if (current()) setShareError("Couldn’t copy the address");
    }
  }


  function moveCode(event: KeyboardEvent<HTMLButtonElement>) {
    if (!["ArrowRight", "ArrowLeft", "Home", "End"].includes(event.key)) return;
    event.preventDefault();
    const next = event.key === "Home" ? "address" : event.key === "End" ? "memo"
      : code === "address" ? "memo" : "address";
    setCode(next);
    document.getElementById(`receive-tab-${next}`)?.focus();
  }

  const ready = !!destination && !!identity.address && !needsUsername;
  const address = identity.address ?? "";
  const memoValue = handle && handle.length <= MEMO_BYTES ? handle : null;
  const showMemo = code === "memo";
  const copyCurrent = () => copyValue(showMemo ? memoValue : identity.address);
  const copyIcon = <SwapIcon on={copied} from={<RiFileCopyLine size={18} />} to={<RiCheckLine size={18} />} />;
  return (
    <div {...(ready ? root : { className: kit.screen })} data-receive-screen={status === "loading" || needsUsername ? "loading" : "true"} data-one-page="">
      {/* The (?) opens "Before you send", the longer guidance. */}
      <WalletHeader title={t("receive.title")} backLabel={m("Back")} onBack={goBack} right={ready ? <button type="button"
        className={kit.iconBtn} aria-label={deposit.stepsTitle} title={deposit.stepsTitle} aria-haspopup="dialog"
        onClick={() => setGuidanceOpen(true)}><RiQuestionLine size={20} aria-hidden /></button> : null} />
      <div className={`${kit.shortBody} ${styles.body}`}>
        {ready ? <>
          <section className={styles.card} aria-labelledby="receive-card-title">
            <div className={styles.cardHead}>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img className={styles.mark} src="/salapi-mark-prototype.svg" alt="" width={40} height={40} />
              <span className={styles.cardTitle}>
                <strong id="receive-card-title">{deposit.deposit}</strong>
                <span>{deposit.walletSub}</span>
              </span>
              <span className={styles.pill}>{deposit.testnetPill}</span>
            </div>
            <div className={styles.tabs} role="tablist" aria-label={deposit.codeTitle}>
              <button id="receive-tab-address" type="button" role="tab" aria-selected={!showMemo}
                aria-controls="receive-code-panel" tabIndex={showMemo ? -1 : 0} onKeyDown={moveCode}
                onClick={() => setCode("address")}>{deposit.addressTab}</button>
              <button id="receive-tab-memo" type="button" role="tab" aria-selected={showMemo}
                aria-controls="receive-code-panel" tabIndex={showMemo ? 0 : -1} onKeyDown={moveCode}
                onClick={() => setCode("memo")}>{deposit.memoTab}</button>
            </div>
            <div id="receive-code-panel" className={styles.codePanel} role="tabpanel" aria-labelledby={`receive-tab-${code}`}>
              {showMemo && !memoValue ? <p className={styles.memoEmpty} role="status">{deposit.memoHint}</p>
                : <div className={styles.qr}>
                  <QRCodeSVG value={showMemo ? memoValue ?? "" : qrValue} size={232} level="H" marginSize={2} fgColor="#0e121b" bgColor="#ffffff"
                    imageSettings={showMemo ? undefined : USDC_MARK}
                    title={showMemo ? deposit.memoQr : handle ? w("QR code for @{username}", { username: handle }) : c.addressScan} />
                  {showMemo ? <span className={styles.memoBadge} aria-hidden>{deposit.memo}</span> : null}
                </div>}
              <div className={styles.value}>
                <span className={styles.valueText}>
                  <span className={styles.caption}>{showMemo ? deposit.memoCaption : deposit.addressCaption}</span>
                  {showMemo ? <span className={styles.memoValue}>{memoValue ?? deposit.memoNotRequired}</span>
                    /* 56 characters, as two lines of 28, so it never ends on a stray character. */
                    : <span className={styles.fullAddress} aria-label={address}>
                      <span aria-hidden>{address.slice(0, 28)}</span>
                      <span aria-hidden>{address.slice(28)}</span>
                    </span>}
                </span>
                {!showMemo || memoValue ? <button className={styles.copy} type="button" aria-label={showMemo ? deposit.copyMemo : deposit.copy}
                  title={showMemo ? deposit.copyMemo : deposit.copy} onClick={copyCurrent}>{copyIcon}</button> : null}
              </div>
            </div>
            <span className="sr-only" aria-live="polite">{copied ? t("receive.copied") : ""}</span>
          </section>
          <section className={styles.steps} aria-labelledby="receive-steps-title">
            <div className={styles.stepsHead}>
              <h2 id="receive-steps-title">{deposit.fromWallet}</h2>
              <span className={styles.chain}><span className={styles.stellar} role="img" aria-label="Stellar" />{deposit.blockchain}</span>
            </div>
            <ol>
              <li><span aria-hidden>1</span><span>{deposit.network}: <strong>Stellar</strong> · {deposit.coin}: <strong>USDC</strong></span></li>
              <li><span aria-hidden>2</span><span>{deposit.stepScan}</span></li>
              <li><span aria-hidden>3</span><span>{deposit.stepMemo}</span></li>
            </ol>
          </section>
          <div className={styles.warn} role={inactive ? "status" : "note"}>
            <RiAlertLine size={20} aria-hidden />
            <span><strong>{isLocalPreview ? deposit.previewTitle : note}</strong><span>{isLocalPreview ? deposit.previewBody : deposit.warnBody}</span></span>
          </div>
          {inactive ? <p className={styles.note}><Link href="/wallet/setup?next=%2Freceive">{w("Finish wallet setup")}</Link></p> : null}
          {unread ? <p className={styles.note} role="status">{c.usdcUnread} <button type="button" className={styles.again} disabled={checking} onClick={() => void readBalance()}>{w("Try again")}</button></p>
            : handle ? <p className={styles.onSalapi}>{deposit.onSalapi} <strong>@{handle}</strong>.</p>
            : !isLocalPreview ? <p className={styles.note}>{c.addressHint}</p> : null}
        </> : <Card center>
          <p className={styles.status} role="status">{status === "loading" || needsUsername ? m("Loading receive code…") : m("Receive code unavailable")}</p>
          {status === "guest" && <p className={styles.note}>{c.guest} <Link href="/signin?next=%2Freceive">{c.signIn}</Link></p>}
          {status === "ready" && !identity.address && <p className={styles.note}>{c.noWallet}</p>}
          {!isLocalPreview && <p className={styles.note}>{m("Testnet only · no real money")}</p>}
        </Card>}
        {shareError && <p className={styles.error} role="alert">{message(shareError)}</p>}
        {status === "error" ? <WalletButton kind="secondary" onClick={startOver}>{w("Try again")}</WalletButton> : null}
        {!isLocalPreview && destination && walletState?.ok && !walletState.trustlineEnabled ? <Card className={styles.usdcCard}>
          {walletState.trustlineAuthorizationBlocked ? <>
            <h2 className={kit.labelMd}>{w("USDC unavailable for this wallet")}</h2>
            <p className={styles.cardNote}>{deposit.authorizationBlocked}</p>
          </> : <>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <span className={styles.usdcHead}><img src="/prototype-money/usdc.svg" alt="" width={32} height={32} /><h2 className={kit.labelMd}>{deposit.enable}</h2></span>
            <p className={styles.cardNote}>{deposit.inactive}</p>
            <p className={styles.cardNote}>{walletState.trustlineSetupReady ? w("Your wallet has enough Testnet balance for Stellar’s reserve and trustline setup fee.")
              : w("More Testnet balance is required to cover Stellar’s reserve for this trustline and its network fee.")}</p>
            <WalletButton kind="secondary" disabled={!walletState.trustlineSetupReady} busy={settingUpUsdc} onClick={() => void setupUsdc()}>{settingUpUsdc ? deposit.enabling : deposit.enable}</WalletButton>
          </>}
        </Card> : null}
        <Doodle />
      </div>
      {/* Copy what the card shows, and Share: a poster to send or save. */}
      <CtaBar>
        <WalletButton kind="secondary" disabled={!ready || showMemo && !memoValue} onClick={copyCurrent} leading={copyIcon}>{showMemo ? deposit.copyMemo : deposit.copy}</WalletButton>
        <WalletButton disabled={!destination || needsUsername || inactive} onClick={() => setPosterOpen(true)} leading={<RiShareLine size={18} aria-hidden />}>{w("Share")}</WalletButton>
      </CtaBar>
      <WalletSheet open={guidanceOpen} title={deposit.stepsTitle} labelledBy="receive-guidance-title" onClose={() => setGuidanceOpen(false)}>
        <StepsList items={[deposit.step1, deposit.memoHint, deposit.step2, deposit.step3, deposit.inactive]} />
        <WalletButton onClick={() => setGuidanceOpen(false)}>{deposit.gotIt}</WalletButton>
      </WalletSheet>
      {posterOpen && destination && identity.address && <ReceivePosterSheet
        address={identity.address}
        qrValue={qrValue}
        username={handle}
        preview={isLocalPreview}
        memo={null}
        copy={c}
        copiedLabel={t("receive.copied")}
        onClose={() => setPosterOpen(false)}
      />}
    </div>
  );
}

function ReceivePosterSheet({ address, qrValue, username, preview, memo, copy, copiedLabel, onClose }: {
  address: string;
  qrValue: string;
  username: string | null;
  preview: boolean;
  memo: string | null;
  copy: ReturnType<typeof receiveCopy>;
  copiedLabel: string;
  onClose: () => void;
}) {
  const qr = useRef<HTMLCanvasElement>(null);
  const [posterUrl, setPosterUrl] = useState<string | null>(null);
  const [poster, setPoster] = useState<Blob | null>(null);
  const [status, setStatus] = useState<"making" | "ready" | "error" | "saved" | "fallback" | "copied" | "copyFailed">("making");
  const filename = username && /^[a-z0-9_]{3,32}$/.test(username) ? `salapi-${username}.png` : "salapi-receive.png";

  useEffect(() => {
    const source = qr.current;
    if (!source) return;
    let active = true;
    let objectUrl: string | null = null;
    void drawReceivePoster(source, address, username, preview, copy, memo).then(blob => {
      if (!active) return;
      if (!blob) { setStatus("error"); return; }
      objectUrl = URL.createObjectURL(blob);
      setPoster(blob);
      setPosterUrl(objectUrl);
      setStatus("ready");
    }).catch(() => { if (active) setStatus("error"); });
    return () => {
      active = false;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [address, copy, memo, preview, username]);

  function download() {
    if (!poster || !posterUrl) return;
    const link = document.createElement("a");
    link.href = posterUrl;
    link.download = filename;
    link.click();
    setStatus("saved");
  }

  async function share() {
    if (!poster) return;
    const file = new File([poster], filename, { type: "image/png" });
    // What goes with the picture is the address, as on the source's poster sheet.
    const shareData: ShareData = { files: [file], text: address };
    try {
      if (navigator.share && navigator.canShare?.({ files: [file] })) {
        await navigator.share(shareData);
        return;
      }
    } catch (error) {
      if (error instanceof DOMException && error.name === "AbortError") return;
    }
    download();
    setStatus("fallback");
  }

  async function copyValue(value: string) {
    try {
      await navigator.clipboard.writeText(value);
      setStatus("copied");
    } catch {
      setStatus("copyFailed");
    }
  }

  const statusText = status === "making" ? copy.makingPoster
    : status === "error" ? copy.posterUnavailable
      : status === "saved" ? copy.posterSaved
        : status === "fallback" ? copy.posterSavedFallback
          : status === "copied" ? copiedLabel
            : status === "copyFailed" ? copy.copyFailed : "";

  return <WalletSheet open title={copy.sharePoster} labelledBy="receive-poster-title" onClose={onClose}>
    <div className={styles.posterFrame}>
      {posterUrl ? <Image src={posterUrl} alt={`${copy.posterEyebrow} ${username ? `@${username}` : copy.addressPosterTitle}`} width={270} height={480} unoptimized />
        : <p role="status">{statusText}</p>}
    </div>
    {status === "error" ? <p className={styles.error} role="alert">{statusText}</p> : null}
    <p className={styles.posterStatus} role="status" aria-live="polite">{status !== "making" && status !== "ready" && status !== "error" ? statusText : ""}</p>
    <div className={styles.posterActions}>
      <WalletButton kind="secondary" disabled={!poster} onClick={download} leading={<RiDownloadLine size={18} aria-hidden />}>{copy.downloadPoster}</WalletButton>
      <WalletButton disabled={!poster} onClick={() => void share()} leading={<RiShareLine size={18} aria-hidden />}>{copy.sharePoster}</WalletButton>
    </div>
    {/* Buttons like their neighbours: the username and the address each copy from here. */}
    <div className={styles.posterActions}>
      {username ? <WalletButton kind="secondary" onClick={() => void copyValue(`@${username}`)} leading={<RiFileCopyLine size={18} aria-hidden />}>{copy.copyUsername}</WalletButton> : null}
      <WalletButton kind="secondary" onClick={() => void copyValue(address)} leading={<RiFileCopyLine size={18} aria-hidden />}>{copy.copyAddress}</WalletButton>
    </div>
    <div className={styles.qrSource} aria-hidden="true">
      <QRCodeCanvas ref={qr} value={qrValue} size={680} level="M" marginSize={4} />
    </div>
  </WalletSheet>;
}
