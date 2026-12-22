// What a shared transfer receipt says and where its link points: the words on the transfer poster
// (drawTransferPoster) and the message and link that go with it. Pure, so the rules are unit-tested.
//
// Privacy: the picture, the message and the link carry only the amount, an @username and the date. A wallet
// address or a transaction hash never reaches them, and the link is never a receipt page; it is the sender's
// own invite link (/r/<CODE>) when they have one, and the app's address otherwise (always, while REFERRAL_HIDDEN).
import type { Locale } from "./i18n/config";
import { receiptCopy } from "./i18n/activity-receipts.ts";
import { referralCode } from "./referral.ts";
import { activityAmountText, type WalletActivityAsset, type WalletActivityUsdAtTime } from "./wallet-activity.ts";

export const SHARE_SITE = "https://salapi.app";
/** The small network line under the date. A proper name, the same in every language. */
export const TRANSFER_POSTER_NETWORK = "Stellar Testnet";

const USERNAME = /^@?([a-z0-9_]{3,32})$/;

/** The sender's invite link when the code is a real referral code, else the app's address. */
export function transferShareLink(code: unknown): string {
  const valid = typeof code === "string" ? referralCode(code) : null;
  return valid ? `${SHARE_SITE}/r/${valid}` : SHARE_SITE;
}

/** "@imam" for a registered username, else null: a wallet address, a shortened one or a label is never a name here. */
export function transferShareName(name: string | null | undefined): string | null {
  const match = typeof name === "string" ? USERNAME.exec(name.trim()) : null;
  return match ? `@${match[1]}` : null;
}

/** Two letters for the avatar circle when there is no photo to draw, as the receipt's own initials mark. */
export function transferShareInitials(name: string): string {
  const words = name.replace(/^@/, "").split(/[\s_.]+/).filter(Boolean);
  return (words.length > 1 ? words.map(word => word[0]).join("") : words[0] ?? "").slice(0, 2).toUpperCase();
}

/**
 * The amount a transfer poster and its message show, from the movement's own asset ([C16]):
 * - USDC is dollars to the cent, toward zero ("$10.00", formatUsdcList): never "10 USDC", never an estimate, never more than moved;
 * - XLM: the receipt's dollar figure ("≈ $10.00") when it has one, else the exact XLM. Until the USDC flip that figure is
 *   the current estimate; once the rollout phase is `default` it is only the value at the transaction time (PR-13), so a
 *   historic poster never shows today's price. A figure below a cent ("< $0.01") takes no "≈".
 * `marketAmount` is the XLM receipt's formatted dollar figure ("$10.00") or null; a USDC movement never reads it.
 * For a viewer whose money is USDC (the server valued the row, `usdAtTime` present) an XLM poster never shows XLM (owner
 * decision, 7 Dec 2026): with no dollars from its time it reads `unavailable` ("Value unavailable") instead.
 */
export function transferShareAmount(item: { amountStroops: string; asset: Pick<WalletActivityAsset, "code">; usdAtTime?: WalletActivityUsdAtTime | null },
  marketAmount: string | null, unavailable = "—"): string {
  if (item.asset.code === "USDC") return activityAmountText(item, "list");
  if (marketAmount) return marketAmount.startsWith("<") ? marketAmount : `≈ ${marketAmount}`;
  return item.usdAtTime !== undefined ? unavailable : activityAmountText(item, "exact");
}

export type TransferShareInput = {
  direction: "sent" | "received";
  /** The amount as the receipt shows it, already formatted ("$10.00", "≈ $10.00", "52.6 XLM"). */
  amount: string;
  /** The other person: an @username, or anything else, which is then left out. */
  name?: string | null;
};

export type TransferShareWords = {
  /** The poster's one headline: "You sent $10.00 to @imam" or "@x sent you $10.00". */
  headline: string;
  /** What is shared with the picture: "You sent $10.00 to @imam on Salapi". */
  message: string;
  /** The @username drawn beside the headline's avatar, or null when there is none. */
  name: string | null;
  /** The avatar's initials, empty when there is no name. */
  initials: string;
};

export function transferShareWords(locale: Locale | undefined, input: TransferShareInput): TransferShareWords {
  const t = receiptCopy(locale);
  const name = transferShareName(input.name);
  const amount = input.amount.trim();
  const sent = input.direction === "sent";
  const headline = name ? t(sent ? "transferPosterSent" : "transferPosterReceived", { amount, name })
    : t(sent ? "transferPosterSentAnon" : "transferPosterReceivedAnon", { amount });
  const message = name ? t(sent ? "transferShareSent" : "transferShareReceived", { amount, name })
    : t(sent ? "transferShareSentAnon" : "transferShareReceivedAnon", { amount });
  return { headline, message, name, initials: name ? transferShareInitials(name) : "" };
}

/** The organizer's public profile: where a tip poster's "Tip @x too" lands. */
export function tipShareLink(name: string): string {
  return `${SHARE_SITE}/organizer/${name.replace(/^@/, "")}`;
}

export type TipShareWords = {
  /** "I tipped @imam $1.00". */
  headline: string;
  /** The thank-you under it; it names no cause. */
  body: string;
  /** The poster's button: "Tip @imam too". */
  action: string;
  /** What is shared with the picture, before the link. */
  message: string;
  /** The organizer's profile (tipShareLink). */
  link: string;
  initials: string;
};

/**
 * A tipper's poster words (owner pick A4, 14 Dec 2026): written for the friends who see it, so they tip the organizer
 * too. Null without a registered @username, so the caller keeps the plain transfer poster.
 */
export function tipShareWords(locale: Locale | undefined, input: { amount: string; name?: string | null }): TipShareWords | null {
  const name = transferShareName(input.name);
  if (!name) return null;
  const t = receiptCopy(locale);
  return { headline: t("tipPosterHeadline", { amount: input.amount.trim(), name }), body: t("tipPosterBody"), action: t("tipPosterAction", { name }),
    message: t("tipShareMessage", { name }), link: tipShareLink(name), initials: transferShareInitials(name) };
}

/** The message and the link as one text, for a share sheet that takes a picture and words, or the clipboard. */
export function transferShareText(message: string, link: string): string {
  return `${message}\n${link}`;
}

/** The poster's date line, in the reader's language: "Dec 4, 2026". */
export function transferPosterDate(at: string | number | Date, locale: Locale | undefined): string {
  const date = new Date(at);
  if (!Number.isFinite(date.getTime())) return "";
  return new Intl.DateTimeFormat(locale === "tl" ? "fil" : locale ?? "en", { dateStyle: "medium" }).format(date);
}
