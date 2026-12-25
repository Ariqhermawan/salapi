"use client";

// Figma v4.2 · 51a Top up, choose a currency; 51 (IDR), 51e (PHP) and 51f (USDC): src/screens/TopUp51.tsx.
// Fiat providers are not connected in Salapi, so their rows stay visible and disabled ("Coming soon") until a
// provider checkout exists. USDC comes from another Stellar wallet (Receive) or Circle's public Testnet faucet.
import type { ReactNode } from "react";
import { useRouter } from "next/navigation";
import { RiBankCardLine, RiBankLine, RiDropLine } from "@remixicon/react";
import { useT } from "@/components/I18nProvider";
import { walletCopy } from "@/lib/i18n/wallet-parity";
import { comeBack, comeBackPath } from "@/lib/ui/come-back";
import { isLocalPreview } from "@/lib/local-preview";
import { CurrencyChoice, Doodle, ListRow, MethodCard, PoweredBy, Rows, WalletHeader, useWebMoney, walletStyles as kit } from "@/components/wallet/WalletKit";
import { WebUsdcCover, useWebSides } from "@/components/web/WebMoneyPanel";
import { BrandBadge, BrandMarks, CARDS, E_WALLETS, GLOBAL_CARDS, ID_BANKS, PH_BANKS } from "@/components/wallet/BrandMarks";

type Currency = "IDR" | "PHP" | "USDC" | "Global";

export default function PrototypeTopUpScreen({ onFaucet, initialCurrency, initialAmount, localPreview = isLocalPreview, next, choice, onBack }: { onFaucet: () => void; initialCurrency?: Currency; initialAmount?: string; localPreview?: boolean; next?: string;
  /** The currencies of components/ramp in place of these, and Back to them (USDC is one of its choices). */ choice?: ReactNode; onBack?: () => void }) {
  const router = useRouter();
  const { locale } = useT();
  const w = walletCopy(locale);
  const webMoney = useWebMoney(), { web, root } = useWebSides(), sides = web && !!choice;
  const currency = initialCurrency ?? null;
  const back = comeBackPath(next);
  const amountQuery = initialAmount ? `&amount=${Math.round(Number(initialAmount) * 100)}` : "";
  const nextQuery = back ? `&next=${encodeURIComponent(back)}` : "";
  // The choice changes this screen and is not a step of its own, so Back still leaves the flow.
  const chooseCurrency = (choice: Currency) => router.replace(`/topup?cur=${choice.toLowerCase()}${amountQuery}${nextQuery}`);
  const openProvider = (via: "qris" | "card" | "va", cur: Currency) =>
    router.push(`/topup?method=provider&channel=${via}&cur=${cur.toLowerCase()}${amountQuery}${nextQuery}`);
  const leave = () => comeBack(router, "topup", back, "/");
  const live = localPreview;
  const soon = live ? undefined : w("Coming soon");
  const disconnected = w("Payment provider not connected yet");
  const options = [
    { id: "IDR" as const, name: w("Indonesian rupiah"), description: w("QRIS, virtual account or card") },
    { id: "PHP" as const, name: w("Philippine peso"), description: w("Bank transfer or card") },
    { id: "USDC" as const, name: "USDC", description: w("From a crypto wallet on Stellar") },
    // Owner decision 10 Dec 2026 (plan-v42): cards for other countries, Coming soon until a card partner is connected.
    { id: "Global" as const, name: w("Other countries"), icon: "/prototype-money/global.png", extra: <BrandMarks brands={GLOBAL_CARDS} label={w("Card networks:")} /> },
  ];

  // "Choose a currency" is one page (source TopUp51); a currency's methods below it may scroll.
  return <div {...(sides ? root : { className: kit.screen, ...webMoney })} data-topup-screen="true" data-one-page={currency === null ? "" : undefined}>
    {sides ? <WebUsdcCover /> : null}
    <WalletHeader title={w("Add money")} backLabel={w("Back")} onBack={onBack ?? leave} />
    {currency === null ? <div className={kit.shortBody}>
      <CurrencyChoice value={null} options={options} onChange={chooseCurrency} title={w("Choose a currency")} groupLabel={w("Currency")} />
      <Doodle />
    </div> : <>
      {choice ?? <CurrencyChoice value={currency} options={options} onChange={chooseCurrency} title={w("Choose a currency")} groupLabel={w("Currency")} />}
      <div className={kit.methods}>
        {currency === "IDR" && <>
          <MethodCard badge={<BrandBadge name="QRIS" />} bare name="QRIS" note={live ? w("Instant · No fee") : disconnected} tag={soon} disabled={!live}
            extra={<><BrandMarks brands={E_WALLETS} label={w("E-wallets:")} /><BrandMarks brands={ID_BANKS} label={w("Bank apps:")} /></>}
            onClick={() => openProvider("qris", currency)} />
          <MethodCard badge={<RiBankLine size={18} aria-hidden />} name={w("Virtual account")} note={live ? w("Bank transfer to a virtual account number") : disconnected} tag={soon} disabled={!live}
            extra={<BrandMarks brands={ID_BANKS} label={w("Banks:")} />} onClick={() => openProvider("va", currency)} />
          <MethodCard badge={<RiBankCardLine size={18} aria-hidden />} name={w("Debit or credit card")} note={live ? w("Visa or Mastercard") : disconnected} tag={soon} disabled={!live}
            extra={<BrandMarks brands={CARDS} label={w("Card networks:")} />} onClick={() => openProvider("card", currency)} />
        </>}
        {currency === "PHP" && <>
          {/* GCash is not live yet (Imam, 2026-11-26), so it is greyed and does not open. */}
          <MethodCard badge={<BrandBadge name="GCash" />} bare name="GCash" tag={w("Coming soon")} disabled />
          <MethodCard badge={<RiBankLine size={18} aria-hidden />} name={w("Bank transfer")} note={live ? w("From a Philippine bank account") : disconnected} tag={soon} disabled={!live}
            extra={<BrandMarks brands={PH_BANKS} label={w("Banks:")} />} onClick={() => openProvider("va", currency)} />
          <MethodCard badge={<RiBankCardLine size={18} aria-hidden />} name={w("Debit or credit card")} note={live ? w("Visa or Mastercard") : disconnected} tag={soon} disabled={!live}
            extra={<BrandMarks brands={CARDS} label={w("Card networks:")} />} onClick={() => openProvider("card", currency)} />
        </>}
        {currency === "Global" && <MethodCard badge={<RiBankCardLine size={18} aria-hidden />} name={w("Debit or credit card")} note={disconnected}
          tag={w("Coming soon")} disabled extra={<BrandMarks brands={GLOBAL_CARDS} label={w("Card networks:")} />} />}
        {currency === "USDC" && <>
          {/* The crypto path: one network, who pays its fee, and the memo. The row opens Receive, which holds the address. */}
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <MethodCard badge={<img src="/prototype-money/xlm.svg" alt="" />} bare name={w("From another wallet")} note={w("Send Circle-issued USDC to your Stellar address")} onClick={() => router.push("/receive")} />
          <Rows>
            <ListRow label={w("Network")} value="Stellar Testnet" />
            <ListRow label={w("Network fee")} value={w("Paid by the sending wallet")} />
            <ListRow label={w("Memo")} value={w("Not required for your personal wallet")} />
          </Rows>
          <MethodCard badge={<RiDropLine size={18} aria-hidden />} name={live ? w("Faucet") : w("Testnet faucet")}
            note={live ? w("Adds $10 to your balance") : w("Get 20 Circle-issued USDC from Circle’s public faucet")} onClick={onFaucet} />
        </>}
      </div>
      <div className={kit.powered}><PoweredBy /></div>
    </>}
  </div>;
}
