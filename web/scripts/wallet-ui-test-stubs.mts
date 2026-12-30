// Shared isolated stand-ins for the wallet screens' v4.2 UI modules (components/wallet/*, the come-back helper and
// wallet copy) in the VM harnesses that compile SendScreen, ReceiveScreen and the Withdraw/Top up screens. UI pieces
// are plain element type names, so a harness walks their props and children without running React; copy and money
// formatting are the real modules. Navigation is recorded, never performed.
import * as walletParity from "../lib/i18n/wallet-parity.ts";
import { formatXlmDisplay } from "../lib/format-stroops-display.ts";
import * as spendCheck from "../lib/spend-check.ts";
import * as insufficientBalance from "../lib/i18n/insufficient-balance.ts";
import { usdShort } from "../lib/ui/usd-short.ts";
import * as usdcMoney from "../lib/usdc-money.ts";
import * as usdcSpend from "../lib/usdc-spend-check.ts";
import * as sendAsset from "../lib/send-asset.ts";

const names = ["WalletHeader", "WalletButton", "CtaBar", "Card", "Rows", "ListRow", "FieldHint", "SuccessMark", "SwapIcon", "Chip",
  "CopyRow", "MethodCard", "EmptyState", "Doodle", "WalletSheet", "StepsList", "CurrencyChoice", "PoweredBy", "Guarded"] as const;

/** What the isolated wallet harnesses answer for the person's own photo; a test sets it and resets it to null. */
export const walletUiState: { ownPhoto: string | null } = { ownPhoto: null };

export function walletUiModules(record: (path: string) => void = () => {}) {
  const kit: Record<string, unknown> = Object.fromEntries(names.map(name => [name, name]));
  kit.walletStyles = new Proxy({}, { get: (_target, key) => String(key) });
  kit.usePhoneLayer = () => null;
  kit.shortAddress = (address: string) => `${address.slice(0, 4)}…${address.slice(-4)}`.toLowerCase();
  kit.initials = (name: string) => name.replace(/^@/, "").slice(0, 2).toUpperCase();
  // The web version (two columns on a computer) is off in these harnesses: every screen draws its phone layout.
  kit.useWebMoney = () => undefined;
  // The wait before a press counts needs a page (e2e/send-recipient.spec.ts taps it).
  kit.usePressGuard = () => ({});
  return {
    "@remixicon/react": new Proxy({}, { get: () => () => null }),
    "@/lib/i18n/wallet-parity": walletParity,
    "@/lib/format-stroops-display": { formatXlmDisplay },
    "@/lib/spend-check": spendCheck,
    "@/lib/i18n/insufficient-balance": insufficientBalance,
    "@/lib/ui/shortfall-line": { shortfallLine: (_locale: unknown, gap: { reason: string }) => `shortfall:${gap.reason}`,
      // USDC Send's line, as lib/ui/shortfall-line.ts writes it (exact dollars, the fee in XLM, whose trustline).
      usdcShortfallLine: (locale: Parameters<typeof insufficientBalance.balanceText>[0], gap: Parameters<typeof usdcSpend.usdcShortfallCopy>[0],
        options: { recipient?: string; balanceLine?: (limit: string) => string } = {}) => {
        if (gap.reason === "balance" && options.balanceLine) return options.balanceLine(usdcMoney.formatUsdcAvailable(gap.availableUnits));
        const { key, vars } = usdcSpend.usdcShortfallCopy(gap, options.recipient);
        return insufficientBalance.balanceText(locale, key, vars);
      } },
    // USDC Send's money modules are the real ones: exact units, the spend rule and the tagged amount.
    "@/lib/usdc-money": usdcMoney,
    "@/lib/usdc-spend-check": usdcSpend,
    "@/lib/send-asset": sendAsset,
    "@/lib/ui/useSpendingBalance": { useSpendingBalance: () => ({ status: "guest", value: null, refresh() {} }), validSpendingResponse: () => false },
    "@/lib/ui/usd-short": { usdShort },
    // A closed sheet leaves at once here (no slide-out timer in these harnesses).
    "@/lib/ui/useExitDelay": { EXIT_MS: 200, useExitDelay: (open: boolean) => open, useExitValue: (value: unknown) => value },
    "@/lib/ui/come-back": {
      takeKept: () => undefined,
      useAddMoney: () => () => record("/topup?next=%2Fsend"),
      comeBack: (_router: unknown, _key: string, next: string | null) => record(next ?? "/"),
      comeBackPath: (value: string | null | undefined) => typeof value === "string" && value.startsWith("/") && !value.startsWith("//") ? value : null,
      topUpHref: (next: string) => `/topup?next=${encodeURIComponent(next)}`,
    },
    "@/components/wallet/WalletKit": kit,
    "@/components/WebView": { useWebView: () => false, useWebLayoutShown: () => false, WebColumn: ({ children }: { children?: unknown }) => children ?? null },
    "@/components/web/WebSendPreview": { __esModule: true, default: "WebSendPreview", WebSendSteps: "WebSendSteps", previewAmount: (text: string) => text },
    "@/components/web/WebMoneyPanel": { __esModule: true, default: "WebMoneyPanel", WebMoneyCover: "WebMoneyCover", WebUsdcCover: "WebUsdcCover", useWebSides: () => ({ web: false, root: { className: "screen" } }) },
    "@/components/wallet/AmountCard": { __esModule: true, default: "AmountCard", Equivalent: "Equivalent", isAmountDraft: (text: string) => /^\d{0,6}(\.\d{0,2})?$/.test(text) },
    "@/components/wallet/SendingMark": { SendingMark: "SendingMark", SendingDots: "SendingDots", useSendingArt: () => {} },
    "@/components/wallet/WalletReceipt": { __esModule: true, default: "WalletReceipt", ReceiptRoute: "ReceiptRoute" },
    "@/components/wallet/TransferShareSheet": { __esModule: true, default: "TransferShareSheet" },
    // Public profile photos (lib/ui/usePublicAccountPhotos): no photo is read in the isolated harnesses.
    "@/lib/ui/usePublicAccountPhotos": { usePublicAccountPhotos: () => new Map() },
    // The signed-in person's own photo (lib/ui/useOwnAccountPhoto): none in the isolated harnesses unless a test sets one.
    "@/lib/ui/useOwnAccountPhoto": {
      useOwnAccountPhoto: () => walletUiState.ownPhoto,
      useReceiptPhotos: (identities: { address: string; photoUrl: string | null }[], address: string | null, counterparty: string | null) => ({
        self: identities.find(identity => identity.address === address)?.photoUrl ?? walletUiState.ownPhoto,
        other: identities.find(identity => identity.address === counterparty)?.photoUrl ?? null }),
    },
    "@/components/wallet/BrandMarks": { BrandBadge: "BrandBadge", BrandMarks: "BrandMarks", BrandMark: "BrandMark", E_WALLETS: [], ID_BANKS: [], PH_BANKS: [], CARDS: [] },
  } as Record<string, unknown>;
}
