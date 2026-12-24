import type { Locale } from "./i18n/config";
import { activityCopy } from "./i18n/wallet-activity.ts";
import { receiptCopy, type ActivityReceiptKey } from "./i18n/activity-receipts.ts";
import { circleDisplayTitle } from "./i18n/circles-content.ts";
import { seedCauseTitle } from "./i18n/cause-seed-content.ts";
import type { WalletActivityItem } from "./wallet-activity";
import { RAMP_PARTNER_NAME } from "./ramp.ts";

// One confirmed movement as the prototype's Activity card and receipt name it (cardFace and
// ReceiptView): the kind word, the receipt's title, and the other side's name. Only the verified
// contract purpose and the movement's direction decide them; nothing is inferred from an address.

export type ReceiptKind = "transfer" | "donation" | "vault" | "roomDeposit" | "roomRefund" | "refund" | "payout"
  | "topup" | "withdrawal" | "savingsDeposit" | "savingsWithdrawal";

export function receiptKind(receipt: WalletActivityItem): ReceiptKind {
  switch (receipt.context?.type) {
    case "campaign-donation": return "donation";
    case "disaster-contribution": return "vault";
    case "arisan-funding": case "paluwagan-funding": return "roomDeposit";
    case "arisan-refund": return "roomRefund";
    case "campaign-refund": return "refund";
    case "campaign-payout": case "arisan-win": case "paluwagan-payout": case "disaster-payout": return "payout";
    case "savings-deposit": return "savingsDeposit";
    case "savings-withdrawal": return "savingsWithdrawal";
    case "wallet-withdrawal": return "withdrawal";
  }
  return receipt.direction === "received" && (receipt.kind === "account-created" || receipt.topup) ? "topup" : "transfer";
}

const CARD_KIND: Record<Exclude<ReceiptKind, "transfer">, ActivityReceiptKey> = {
  donation: "kindDonated", vault: "kindContributed", roomDeposit: "kindDeposit", roomRefund: "kindRefund", refund: "kindRefund",
  payout: "kindPayout", topup: "kindTopup", withdrawal: "kindWithdraw", savingsDeposit: "kindDeposit", savingsWithdrawal: "kindWithdraw",
};
const TITLE: Record<Exclude<ReceiptKind, "transfer">, ActivityReceiptKey> = {
  donation: "titleDonation", vault: "titleVault", roomDeposit: "titleRoomDeposit", roomRefund: "titleRoomRefund",
  refund: "titleRefund", payout: "titlePayout", topup: "titleTopup", withdrawal: "titleWithdrawal",
  savingsDeposit: "titleSavingsDeposit", savingsWithdrawal: "titleSavingsWithdrawal",
};

/** "Donated", "Sent", "Received", "Contributed", "Deposit", "Refund", "Payout", "Top up", "Add money", "Withdraw". */
export function cardKindLabel(receipt: WalletActivityItem, locale: Locale): string {
  const kind = receiptKind(receipt);
  const t = receiptCopy(locale);
  if (kind === "transfer" && receipt.grant) return t("kindGrant");
  if (kind === "transfer" && receipt.tip) return t("kindTip");
  if (kind === "transfer") return t(receipt.direction === "received" ? "kindReceived" : "kindSent");
  return t(kind === "topup" && receipt.topup ? "kindAddMoney" : CARD_KIND[kind]);
}

/** The receipt's top bar: "Received", "Sent", "Donation", "Vault contribution", "Room deposit", … A plain transfer is
 *  titled by its direction, as its Activity card (owner decision, 10 Dec 2026: no longer "Transfer"). */
export function receiptTitle(receipt: WalletActivityItem, locale: Locale): string {
  const kind = receiptKind(receipt);
  if (kind !== "transfer") return receiptCopy(locale)(kind === "topup" && receipt.topup ? "titleAddMoney" : TITLE[kind]);
  return receipt.tip && !receipt.grant ? receiptCopy(locale)("titleTip") : cardKindLabel(receipt, locale);
}

/** The sender every surface names for Salapi's USDC sign-up grant (`grant`). A name, not translated. */
export const SALAPI_GRANT_SENDER = "Salapi";

/** A tip received from someone who chose Anonymous: the organizer's view names and pictures nobody. */
export function anonymousTip(receipt: Pick<WalletActivityItem, "direction" | "tip">): boolean {
  return receipt.direction === "received" && receipt.tip?.anonymous === true;
}

/** The cause, vault, room or pool a movement is about, or null for a plain transfer, top up or
 *  withdrawal, whose other side is a wallet. A verified Circles link uses its translated title.
 *  Salapi's USDC sign-up grant is about Salapi, never the treasury's wallet; money added or withdrawn through the payment
 *  partner is about that partner, never its wallet. */
export function purposeName(receipt: WalletActivityItem, locale: Locale): string | null {
  if (receipt.grant && !receipt.context) return SALAPI_GRANT_SENDER;
  if (receipt.cashout || (receipt.topup && !receipt.context)) return RAMP_PARTNER_NAME;
  const context = receipt.context;
  if (!context || context.type === "wallet-withdrawal") return null;
  const h = activityCopy(locale);
  if (context.type.startsWith("disaster-")) return receiptCopy(locale)("disasterVault");
  const circleTitle = context.circleId && context.type.startsWith("campaign-") ? circleDisplayTitle(context.circleId, locale) : undefined;
  if (circleTitle) return circleTitle;
  if (context.title) return contextTitle(context, locale);
  if (context.referenceId) {
    if (context.type.startsWith("campaign-")) return context.referenceId.startsWith("r")
      ? h("recurringCampaignName", { id: context.referenceId.slice(1) }) : h("campaignName", { id: context.referenceId });
    if (context.type.startsWith("arisan-")) return h("arisanName", { id: context.referenceId });
  }
  return context.type.startsWith("savings-") ? h("savingsPool") : context.type.startsWith("campaign-") ? h("campaign-donation") : h("arisanPool");
}

/** A movement's on-chain cause or room title as shown: a seeded example cause in the viewer's language, any other as
 *  written. Activity rows, receipts and Notifications all read it here. */
export function contextTitle(context: Pick<NonNullable<WalletActivityItem["context"]>, "contractId" | "referenceId" | "title">, locale: Locale): string {
  const title = context.title ?? "";
  return context.contractId && context.referenceId ? seedCauseTitle({ contractId: context.contractId, id: context.referenceId }, title, locale) : title;
}

/** The word the card says before the other side: "for" a cause or the Disaster Vault (owner, 10 Dec 2026), else
 *  "to" or "from". */
export function cardSide(receipt: WalletActivityItem): "to" | "from" | "for" {
  const kind = receiptKind(receipt);
  if (kind === "donation" || kind === "vault") return "for";
  return receipt.direction === "received" ? "from" : "to";
}
