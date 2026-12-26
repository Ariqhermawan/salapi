import { inboxCopy, type InboxPhrase } from "./i18n/inbox.ts";
import { withdrawalNoteText } from "./i18n/cause-v5-note.ts";
import { causeRouteId, type CauseV2RouteKey } from "./cause-deployment.ts";
import { seedCauseTitle } from "./i18n/cause-seed-content.ts";
import type { WalletActivityItem } from "./wallet-activity.ts";
import { formatCauseDate } from "./cause-date.ts";
import { formatUsdcList } from "./usdc-money.ts";
import type { Locale } from "./i18n/config.ts";

/** One round icon per kind of notice (source `FeedIcon`). */
export type InboxKind = "report" | "arisan" | "sent" | "received" | "donated" | "vault" | "room" | "topup" | "withdraw" | "payout" | "rate" | "live" | "proof" | "refund" | "identity";

/** A cause notice read from the chain for this wallet (`app/inbox-actions.ts`), as a { deployment, id } pair. Cause v5 has no
 *  "rate", and no stage or date to post proof by: `stage` then counts its proofs. "withdrawal" and "proved" are its news for
 *  the people who gave (lib/server/causeV5News.ts); neither says where the money went. "identity" is the result of this
 *  account's own identity check (lib/server/diditKyc.ts), which a cause needs before it starts; it names no cause. */
export type CauseNotice =
  | { kind: "identity"; result: "approved" | "retry" | "rejected"; type: "individual" | "company"; at: string }
  | { kind: "live"; deployment: CauseV2RouteKey | "v5"; campaignId: string; title: string; at: string }
  | { kind: "rate"; deployment: CauseV2RouteKey; campaignId: string; title: string; at: string; stage: number; stages: number }
  | { kind: "proof"; deployment: CauseV2RouteKey; campaignId: string; title: string; at: string; stage: number; due: string }
  | { kind: "proof"; deployment: "v5"; campaignId: string; title: string; at: string; stage: number; due: null }
  | { kind: "withdrawal"; deployment: "v5"; campaignId: string; title: string; at: string; index: number; amountUnits: string; note: string; /** Out of the cause, not with the organizer yet. */ underway: boolean; /** Salapi stopped it before that: its donors take it back. */ returned?: true }
  | { kind: "proved"; deployment: "v5"; campaignId: string; title: string; at: string; index: number }
  | { kind: "refund"; deployment: CauseV2RouteKey | "v5"; campaignId: string; title: string; at: string; amountUnits: string | null };

const IDENTITY_NEWS = {
  approved: ["Identity check passed", "You can start a cause now"],
  retry: ["Your identity check needs one more try", "Tap to see what to do"],
  rejected: ["Identity check not approved", "Tap to see what you can do"],
} as const satisfies Record<Extract<CauseNotice, { kind: "identity" }>["result"], readonly [InboxPhrase, InboxPhrase]>;

/** Its row: "Post your proof by" opens the organizer's proof form (for Cause v5, its Manage page), news of a Cause v5 its proof tab, "Refund open" the donor's refund review (for Cause v5, the card on the cause's page), "Rate the proof" opens the cause's proof and rating (source n0 → `/cause/<id>/feedback`), "is live" opens
 *  the cause (source `<title> is live` → `/cause/<id>`). A passed identity check opens Create, any other result the check. */
export function causeNoticeRow(notice: CauseNotice, locale: string): { title: string; subtitle: string; href: string; kind: InboxKind } {
  if (notice.kind === "identity") {
    const [title, subtitle] = IDENTITY_NEWS[notice.result];
    return { title: inboxCopy(locale, title), subtitle: inboxCopy(locale, subtitle), kind: "identity",
      href: notice.result === "approved" ? "/create" : `/you/kyc-tier?applicantType=${notice.type}` };
  }
  const routeId = causeRouteId(notice.deployment, notice.campaignId);
  const title = seedCauseTitle({ routeId }, notice.title, locale);
  if (notice.kind === "rate") return {
    title: inboxCopy(locale, "{title} posted proof. Rate it", { title }),
    subtitle: notice.stages > 1 ? inboxCopy(locale, "Stage {stage} of {stages} · You gave to this stage", { stage: String(notice.stage), stages: String(notice.stages) })
      : inboxCopy(locale, "You gave to this cause"),
    href: `/cause/${routeId}/feedback`, kind: "rate",
  };
  if (notice.kind === "withdrawal" && notice.returned) return {
    title: inboxCopy(locale, "{amount} goes back to the donors of {title}", { title, amount: formatUsdcList(notice.amountUnits) }),
    subtitle: inboxCopy(locale, "Salapi stopped it before it reached the organizer"), href: `/cause/${routeId}`, kind: "refund",
  };
  if (notice.kind === "withdrawal") return {
    title: inboxCopy(locale, notice.underway ? "{amount} on its way to the organizer of {title}" : "{amount} withdrawn from {title}", { title, amount: formatUsdcList(notice.amountUnits) }),
    subtitle: withdrawalNoteText(notice.note, locale), href: `/cause/${routeId}?tab=proof`, kind: "live",
  };
  if (notice.kind === "proved") return {
    title: inboxCopy(locale, "New photos of what {title} bought", { title }), subtitle: inboxCopy(locale, "You gave to this cause"),
    href: `/cause/${routeId}?tab=proof`, kind: "proof",
  };
  if (notice.kind === "proof" && notice.due === null) return {
    title: inboxCopy(locale, "Post photos of what the money bought"), subtitle: title, href: `/manage/${routeId}`, kind: "proof",
  };
  if (notice.kind === "proof") return {
    title: inboxCopy(locale, "Post your proof by {date}", { date: formatCauseDate(notice.due, locale as Locale, { withYear: false, withTime: true }) }),
    subtitle: title, href: `/manage/${routeId}/proof`, kind: "proof",
  };
  if (notice.kind === "refund") return {
    title: notice.amountUnits ? inboxCopy(locale, "Refund open: you can take back {amount}", { amount: formatUsdcList(notice.amountUnits) })
      : inboxCopy(locale, "Refund open: you can take back your gift"),
    subtitle: title, href: notice.deployment === "v5" ? `/cause/${routeId}` : `/manage/${routeId}/refund`, kind: "refund",
  };
  return { title: inboxCopy(locale, "{title} is live", { title }), subtitle: inboxCopy(locale, "Your cause is open for donations"),
    href: `/cause/${routeId}`, kind: "live" };
}

/** A notice's row id: Cause v2 keeps the id it had before v3 existed; a v3 notice names its deployment. */
export function causeNoticeEntryId(notice: CauseNotice): string {
  if (notice.kind === "identity") return `identity:${notice.type}:${notice.result}:${notice.at}`;
  const cause = notice.deployment === "v2" ? notice.campaignId : causeRouteId(notice.deployment, notice.campaignId);
  return `cause:${notice.kind}:${cause}:${"stage" in notice ? notice.stage : "index" in notice ? notice.index : 0}`;
}

/** The Cause v2-WASM route ids (`v2-5`, `v3-7`) this account gave to, from its confirmed donations, newest first.
 *  Activity names a gift by its route generation: `causeVersion` 2 (XLM), 3 or 4 (the USDC deployments). */
export function donatedCauseV2Ids(items: readonly Pick<WalletActivityItem, "direction" | "context">[]): string[] {
  const ids: string[] = [];
  for (const item of items) {
    const context = item.context;
    if (item.direction !== "sent" || context?.type !== "campaign-donation" || (context.causeVersion !== 2 && context.causeVersion !== 3 && context.causeVersion !== 4)
      || !context.referenceId || !/^[1-9]\d{0,19}$/.test(context.referenceId)) continue;
    const routeId = causeRouteId(`v${context.causeVersion}`, context.referenceId);
    if (!ids.includes(routeId)) ids.push(routeId);
  }
  return ids;
}

/** The notice line a confirmed wallet movement writes (source `state/store.ts`, `record`): what happened, in the
 *  movement's own words. Only verified contract context changes the words; anything else is a plain send or
 *  receipt. `amount` is the exact on-chain amount, already formatted; `handle` is the other side's username. */
export function walletNotice(item: Pick<WalletActivityItem, "direction" | "kind" | "context" | "tip" | "grant" | "topup" | "cashout">, amount: string, locale: string, handle: string | null, room: string | null): { title: string; kind: InboxKind } {
  const line = (phrase: InboxPhrase, kind: InboxKind, vars: Record<string, string> = {}) => ({ title: inboxCopy(locale, phrase, { amount, ...vars }), kind });
  const type = item.context?.type;
  // Salapi's USDC sign-up grant names Salapi, never a wallet.
  if (item.grant && !item.context && item.direction === "received") return line("Salapi added {amount} to your wallet", "received");
  // An organizer tip. An Anonymous tip received names nobody, whatever `handle` the caller found for its sender; no
  // handle does not make a tip Anonymous (the names may not have been read).
  if (item.tip && !item.context) {
    if (item.direction === "sent") return handle ? line("@{name} received your {amount} tip", "sent", { name: handle }) : line("You tipped {amount}", "sent");
    if (item.tip.anonymous) return line("Anonymous tipped you {amount}", "received");
    return handle ? line("@{name} tipped you {amount}", "received", { name: handle }) : line("You received a {amount} tip", "received");
  }
  if (item.direction === "sent") {
    if (type === "campaign-donation") return line("Your {amount} donation was confirmed", "donated");
    if (type === "disaster-contribution") return line("Your {amount} for disaster relief was confirmed", "vault");
    if ((type === "arisan-funding" || type === "paluwagan-funding") && room) return line("Your {amount} deposit is locked in {room}", "room", { room });
    if (item.cashout) return line("{amount} was sent to the payment partner", "withdraw");
    if (type === "wallet-withdrawal") return line("Your withdrawal of {amount} was confirmed", "withdraw");
    return handle ? line("@{name} received your {amount}", "sent", { name: handle }) : line("You sent {amount}", "sent");
  }
  if (type === "arisan-refund") return line("Your {amount} deposit is back in your balance", "room");
  if (type === "arisan-win" || type === "paluwagan-payout") return line("You received the {amount} pot", "room");
  if (type === "campaign-refund") return line("Your {amount} refund arrived", "payout");
  if (type === "campaign-payout") return line("{amount} released to you", "payout");
  if (type === "disaster-payout") return line("You received {amount} for disaster relief", "vault");
  if (item.topup) return line("You added {amount}", "topup");
  // A new wallet is funded by the Testnet faucet: the source's "Top up" (the Top up filter reads the same record).
  if (item.kind === "account-created") return line("Top up of {amount} credited", "topup");
  return handle ? line("@{name} sent you {amount}", "received", { name: handle }) : line("You received {amount}", "received");
}

// Its own file: the Home bell is in every page's first download and must not bring the notices' texts with it.
export * from "./inbox-mark.ts";
