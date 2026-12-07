"use client";

// The last screen of Send, Withdraw and Top up when it is opened by its link: src/screens/Receipts.tsx
// FlowSuccess with the success mode of src/components/ReceiptView.tsx, or ReceiptMissing. The record is the
// signed-in wallet's own confirmed Stellar Testnet movement; nothing is shown for anyone else's.
import { useState } from "react";
import { useRouter } from "next/navigation";
import { RiWalletLine } from "@remixicon/react";
import { useT } from "@/components/I18nProvider";
import { useMarketPrices } from "@/components/MarketPricesProvider";
import { useXlmDollarsOnly } from "@/components/XlmDisplayProvider";
import { walletCopy } from "@/lib/i18n/wallet-parity";
import { useGoBack } from "@/lib/ui/useGoBack";
import { useReceiptPhotos } from "@/lib/ui/useOwnAccountPhoto";
import { comeBack } from "@/lib/ui/come-back";
import { activityAmountText, activityStroopsToXlm, activityUsdcEquivalent, activityValueAtTime, type WalletActivityIdentity, type WalletActivityItem } from "@/lib/wallet-activity";
import { receiptCopy, valueDate } from "@/lib/i18n/activity-receipts";
import { transferShareAmount } from "@/lib/transfer-share";
import WalletReceipt, { ReceiptRoute, type ReceiptEnd } from "@/components/wallet/WalletReceipt";
import TransferShareSheet from "@/components/wallet/TransferShareSheet";
import { CopyRow, CtaBar, EmptyState, ListRow, WalletButton, WalletHeader, shortAddress, walletStyles as kit } from "@/components/wallet/WalletKit";
import type { WalletSuccessKind } from "@/lib/server/walletSuccessReceipt";

type Props =
  | { kind: WalletSuccessKind; status: "ok"; receipt: WalletActivityItem; address: string | null; identities: WalletActivityIdentity[] }
  | { kind: WalletSuccessKind; status: "missing" | "unavailable" };

export default function WalletSuccessScreen(props: Props) {
  const router = useRouter();
  const goBack = useGoBack("/activity");
  const goHome = useGoBack("/");
  const { locale } = useT();
  const w = walletCopy(locale);
  const { prices } = useMarketPrices();
  const dollarsOnly = useXlmDollarsOnly();
  const [status, setStatus] = useState("");
  const [sharing, setSharing] = useState(false);
  const ok = props.status === "ok";
  const pictures = useReceiptPhotos(ok ? props.identities : [], ok ? props.address : null, ok ? props.receipt.counterparty : null, ok);

  if (props.status !== "ok") return <div className={kit.screen} data-wallet-receipt="missing" data-wallet-flow="">
    <WalletHeader title={w("Receipt")} backLabel={w("Back")} onBack={goBack} />
    {/* A link to a record that is not here says so; it does not jump to Home with no word. */}
    <EmptyState art="missing" title={props.status === "missing" ? w("This receipt doesn’t exist") : w("This receipt is temporarily unavailable.")}
      line={props.status === "missing" ? w("Check the link, or find it in your activity.") : w("Try again in a moment, or find it in your activity.")}>
      <WalletButton full={false} onClick={() => router.replace("/activity")}>{w("Open Activity")}</WalletButton>
    </EmptyState>
  </div>;

  const { kind, receipt, address, identities } = props;
  const self = identities.find(identity => identity.address === address);
  const other = identities.find(identity => identity.address === receipt.counterparty);
  const peer = other?.handle ? `@${other.handle}` : receipt.counterparty ? shortAddress(receipt.counterparty) : w("Stellar wallet");
  const exact = activityStroopsToXlm(receipt.amountStroops);
  // A dollar wallet shows dollars: USDC is its own figure, exact ("$12.50", every unit kept); XLM shows its current USD
  // estimate, or the exact XLM. The transfer poster uses the list figure for USDC ("$12.50", transferShareAmount).
  // PR-13 ([C16]): for a viewer whose money is USDC an XLM receipt shows its dollars at the transaction time, never
  // today's quote, and never its XLM (owner decision, 7 Dec 2026): "Value unavailable" when no price from that time is
  // known. For a viewer on XLM (no `usdAtTime`) it reads exactly as before.
  // The screen's own guard: a viewer whose money is USDC never sees an XLM receipt in XLM or at today's quote, even if
  // the read left its value out; it reads "Value unavailable" then. For a viewer on XLM `valued` is the receipt itself.
  const valued = dollarsOnly && receipt.asset.code === "XLM" && receipt.usdAtTime === undefined ? { ...receipt, usdAtTime: null } : receipt;
  const atTime = activityValueAtTime(valued);
  const noValue = receiptCopy(locale)("valueUnavailable");
  const estimate = receipt.asset.code === "XLM" && !atTime ? activityUsdcEquivalent(receipt.amountStroops, receipt.asset, prices) : null;
  const marketAmount = atTime ? atTime.usd
    : estimate?.status === "fresh" ? new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }).format(estimate.amount) : null;
  const amount = receipt.asset.code === "USDC" ? activityAmountText(receipt, "exact")
    : marketAmount ? marketAmount.startsWith("<") ? marketAmount : `≈ ${marketAmount}`
      : atTime ? noValue : `${exact} XLM`;
  const valueLine = atTime?.usd ? receiptCopy(locale)("valueOnDate", { date: valueDate(receipt.createdAt, locale) }) : undefined;
  const me: ReceiptEnd = { side: kind === "topup" ? w("To") : w("From"), name: self?.handle ? `@${self.handle}` : w("Your wallet"),
    photoUrl: pictures.self, you: self?.handle ? w("You") : undefined, mark: self?.handle ? undefined : <RiWalletLine size={16} /> };
  const them: ReceiptEnd = kind === "withdraw"
    ? { side: w("To"), name: `${w("Stellar wallet")} · ${receipt.counterparty ? shortAddress(receipt.counterparty) : ""}`, mark: <RiWalletLine size={16} /> }
    : { side: kind === "topup" ? w("From") : w("To"), name: peer, photoUrl: pictures.other };
  const heading = kind === "send" ? w("You sent {amount} to {name}", { amount, name: peer })
    : kind === "withdraw" ? w("Withdrawal on its way") : w("You added {amount}", { amount });
  const date = new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeStyle: "short" }).format(new Date(receipt.createdAt));
  const stellar = `https://stellar.expert/explorer/testnet/tx/${receipt.hash}`;
  // "Done" returns to where the flow started; a top up goes back to the screen that sent the person to add money.
  const done = () => kind === "topup" ? comeBack(router, "topup", null, "/") : goHome();
  // A transfer shares its poster with the sender's invite link (TransferShareSheet); a withdrawal or a top up still
  // shares its one line of text.
  const share = async () => {
    if (kind === "send") { setSharing(true); return; }
    const text = `${heading} · Salapi`;
    const touch = typeof matchMedia === "function" && matchMedia("(pointer: coarse)").matches;
    if (touch && typeof navigator.share === "function") {
      try { await navigator.share({ text }); return; }
      catch (error) { if (error instanceof DOMException && error.name === "AbortError") return; }
    }
    try { await navigator.clipboard.writeText(text); setStatus(w("Receipt copied")); }
    catch { setStatus(w("Couldn’t copy the receipt")); }
  };

  return <div className={kit.screen} data-wallet-receipt-kind={kind} data-wallet-flow="">
    <WalletReceipt heading={heading} sub={kind === "withdraw" ? w("Usually arrives within 5 minutes") : valueLine} pending={kind === "withdraw"}
      rowsLabel={w("Receipt details")} shareLabel={w("Share")} doneLabel={w("Done")} onShare={() => void share()} onDone={done} status={status || undefined}>
      <ReceiptRoute from={kind === "topup" ? them : me} to={kind === "topup" ? me : them} />
      <ListRow label={w("Date")} value={<time dateTime={receipt.createdAt}>{date}</time>} />
      {kind === "withdraw" ? <ListRow label={w("Amount")} value={amount} /> : null}
      {kind !== "withdraw" && receipt.counterparty ? <CopyRow label={kind === "send" ? w("Recipient wallet") : w("Sender wallet")} shown={shortAddress(receipt.counterparty)} text={receipt.counterparty}
        copyLabel={w("Copy wallet address")} copiedLabel={w("Copied")} failedLabel={w("Couldn’t copy")} /> : null}
      <CopyRow label={w("Receipt ID")} shown={`${receipt.hash.slice(0, 8)}…${receipt.hash.slice(-4)}`} text={receipt.hash}
        copyLabel={w("Copy receipt ID")} copiedLabel={w("Copied")} failedLabel={w("Couldn’t copy")} />
      <a className={kit.row} href={stellar} target="_blank" rel="noreferrer" style={{ color: "#335cff", textDecoration: "none" }}><span className={kit.labelSm}>{w("View on Stellar")}</span></a>
    </WalletReceipt>
    {kind === "send" ? <TransferShareSheet open={sharing} onClose={() => setSharing(false)} direction="sent" amount={transferShareAmount(valued, marketAmount, noValue)}
      name={other?.handle ? `@${other.handle}` : null} photoUrl={pictures.other} at={receipt.createdAt} /> : null}
  </div>;
}
