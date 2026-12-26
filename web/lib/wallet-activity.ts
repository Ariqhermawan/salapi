import type { MarketPriceResult } from "./market-prices";
import { isLocalPreview } from "./local-preview.ts";
import { formatUsdcExact, formatUsdcList } from "./usdc-money.ts";
import { VAULT_HIDDEN } from "./vault-key.ts";

/** Network-specific identities, verified against Circle's issuer documentation.
 * The SAC is Asset("USDC", issuer).contractId(Networks.TESTNET), not a code-only
 * token match. This history allowlist does not change the app's transfer rail.
 */
export const USDC_TESTNET_ISSUER = "GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5";
export const USDC_TESTNET_SAC = "CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA";
export type WalletActivityAsset = { code: "XLM" | "USDC"; issuer: string | null; contractId: string | null; decimals: 7; network: "testnet" };
export const XLM_ACTIVITY_ASSET: WalletActivityAsset = { code: "XLM", issuer: null, contractId: null, decimals: 7, network: "testnet" };
export const USDC_ACTIVITY_ASSET: WalletActivityAsset = { code: "USDC", issuer: USDC_TESTNET_ISSUER, contractId: USDC_TESTNET_SAC, decimals: 7, network: "testnet" };
export type WalletActivityFee =
  | { status: "unavailable" }
  | { status: "available"; amountStroops: string; payer: string; paidByWallet: boolean; transactionHash: string; feeBump: boolean };

/** Optional purpose. Contract purposes are corroborated by successful invocations and movement;
 * wallet withdrawals come from Salapi's reviewed Testnet submission. None supplies balance data. */
type ContractActivityContextType = "campaign-donation" | "campaign-refund" | "campaign-payout" | "arisan-funding" | "arisan-win" | "arisan-refund" | "paluwagan-funding" | "paluwagan-payout" | "disaster-contribution" | "disaster-payout" | "savings-deposit" | "savings-withdrawal";
export type WalletActivityContext = {
  type: ContractActivityContextType;
  contractId: string;
  referenceId: string | null;
  title: string | null;
  circleId?: string;
  /** The campaign's Cause deployment, from the verified invocation's contract, and its route prefix (`/cause/v3-1`):
   *  1 and 2 are the XLM deployments (Cause v1, Cause v2), 3 and 4 the USDC ones (route prefixes `v3` and `v4`, K14),
   *  5 is Cause v5 (withdraw anytime, USDC). */
  causeVersion?: 1 | 2 | 3 | 4 | 5;
  /** Cause v5 only: the tip inside this gift's amount. The row is the whole payment, its two fee transfers included. */
  tipUnits?: string;
  /** Immutable organizer fee read from that campaign's on-chain config (0–500 bps). Never set for Cause v5, which takes
   *  its fees when the organizer withdraws: a v5 gift has no split of its own. */
  organizerFeeBps?: number;
  /** The campaign's on-chain category, for its mark on the card. */
  category?: string;
  /** The cover of the Cause this donation, refund or payout belongs to, set by the server only when the cause's
   *  published row verifies against the campaign on-chain (the catalog's own check). Never inferred. */
  coverSrc?: string;
  /** The Cause's creator wallet, from its public on-chain record: a tip sent to it right after the gift is written inside
   *  the gift (foldGiftTipRows). */
  organizer?: string;
  /** Set by the server on a CB76 (XLM) Disaster Vault row only once this viewer's current vault is the USDC one, so the
   *  row opens CB76's archive instead of `/vault`. Absent while the rollout is off (every row exactly as before). */
  archivedVault?: "legacy-v4";
} | {
  /** Set from a reviewed Testnet submission hash; the activity feed still requires Horizon confirmation. */
  type: "wallet-withdrawal";
  contractId?: undefined;
  referenceId: null;
  title: null;
  circleId?: undefined;
  causeVersion?: undefined;
  tipUnits?: undefined;
  organizerFeeBps?: undefined;
  category?: undefined;
  coverSrc?: undefined;
  organizer?: undefined;
  archivedVault?: undefined;
};

/** Internal routes are constructed from typed purposes, never provider URLs.
 * D4/D5 campaigns open their archive page (`/campaigns?id=N`), where a donor can still claim a refund.
 * The Circles examples are closed outside local preview, so a mapped Circles slug only names the
 * title and cover there; local preview still opens the example screen.
 * Disaster Vault rows open `/vault`; a CB76 row the server marked `archivedVault` (the viewer's `/vault` is the USDC
 * vault now) opens CB76's archive, `/vault/legacy-v4`. While the Vault is hidden they open nothing but the receipt. */
export function activityContextHref(context: WalletActivityContext | undefined, preview: boolean = isLocalPreview, vaultHidden: boolean = VAULT_HIDDEN): string | null {
  if (!context) return null;
  if (context.type === "wallet-withdrawal") return null;
  const recurringId = context.referenceId && /^r[1-9]\d{0,19}$/.test(context.referenceId) ? context.referenceId : null;
  const id = context.referenceId && /^[1-9]\d{0,19}$/.test(context.referenceId) ? context.referenceId : null;
  if (context.type.startsWith("campaign-") && context.causeVersion) return id ? `/cause/v${context.causeVersion}-${id}` : "/causes";
  if (context.type.startsWith("campaign-")) {
    if (preview && context.circleId && /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(context.circleId) && context.circleId.length <= 80)
      return `/circles/${context.circleId}`;
    return recurringId ? `/campaigns?id=${recurringId}` : id ? `/campaigns?id=${id}` : preview ? "/campaigns" : "/campaigns?mode=testnet";
  }
  // Arisan is closed to new rooms in production: a room id still opens its room; the bare fallback is Activity.
  if (context.type.startsWith("arisan-")) return id ? `/arisan/${id}` : preview ? "/arisan" : "/activity";
  if (context.type.startsWith("disaster-")) return vaultHidden && !preview ? null : context.archivedVault === "legacy-v4" ? "/vault/legacy-v4" : "/vault";
  if (context.type.startsWith("paluwagan-")) return preview ? "/paluwagan" : "/activity";
  if (context.type.startsWith("savings-")) return "/savings";
  return null;
}

/** Public, confirmed allowlisted asset movements. No fiat or balance guesses. */
export type WalletActivityItem = {
  id: string;
  hash: string;
  createdAt: string;
  direction: "sent" | "received";
  amountStroops: string;
  asset: WalletActivityAsset;
  fee: WalletActivityFee;
  counterparty: string | null;
  /** Protocol 30 contract routing ID; the base C address stays in counterparty. */
  counterpartyMuxedId?: string;
  kind: "payment" | "soroban-transfer" | "account-created" | "path-payment";
  context?: WalletActivityContext;
  /** A confirmed organizer tip (organizer_tips, matched to both ends of this movement). `anonymous`: the tipper chose
   *  not to be named, so the organizer's view names and pictures nobody. A tipper's tip through the tip router is one row:
   *  `amountStroops` is the whole tip, and `salapiUnits` is Salapi's fee; `vaultUnits` is the Disaster Vault's 1% of a tip before 25 Dec 2026, else 0. */
  tip?: { anonymous: boolean; vaultUnits?: string; salapiUnits?: string };
  /** An XLM movement's dollars at its transaction time (PR-13, DESIGN.md §1.4), set by the server only when this
   *  viewer's money is USDC (the server's per-viewer rollout rule: a preview owner, or everyone once the phase is `default`): the value, or null
   *  when no price from that time is known. Owner decision (Farrel, 7 Dec 2026): such a viewer sees XLM only as the
   *  network fee, so the row shows its dollars alone, or "Value unavailable", never its XLM. Absent for a viewer still
   *  on XLM, whose row reads exactly as before. Never today's quote ([C16]). */
  usdAtTime?: WalletActivityUsdAtTime | null;
  /** Salapi's 100 USDC sign-up grant (or its backfill), set by the server only when this received USDC movement's
   *  transaction is this owner's `paid` row in `usdc_grants` for this wallet, sent by that row's treasury. Every surface
   *  then names it "Welcome USDC" from Salapi, never a generic Stellar wallet. */
  grant?: true;
  /** Add money through the payment partner (lib/ramp.ts), set by the server only when this received USDC movement's
   *  transaction and sender are those of this owner's finished order for this wallet. It reads as a top up. */
  topup?: true;
  /** Withdraw through that partner, set the same way for the sent payment: it went to the partner, not to a wallet of the
   *  user's choice. */
  cashout?: true;
};

/** The dollars of an XLM movement at its transaction time, from the server (lib/server/marketPriceHistory.ts). */
export type WalletActivityUsdAtTime = {
  /** Dollars in seven-decimal units ("$" is one USDC, so the USDC formatters apply): this movement's stroops × the
   *  XLM/USD price at the time, half-up in bigint math, or a Cause donation's own receipt amount. */
  usdUnits: string;
  /** "receipt": Salapi's own receipt for this transaction; "market": the CoinGecko price of the UTC hour it is in. */
  source: "receipt" | "market";
  /** The time the price is for: the transaction's own time for a receipt, the start of its UTC hour for a market price. */
  pricedAt: string;
};

export type WalletActivityFilter = "all" | "donated" | "sent" | "received" | "topup" | "withdraw";

/** Categories use only confirmed movement direction and verified contract context. */
export function filterWalletActivity(items: WalletActivityItem[], filter: WalletActivityFilter): WalletActivityItem[] {
  if (filter === "all") return items;
  if (filter === "donated") return items.filter(item => item.direction === "sent"
    && (item.context?.type === "campaign-donation" || item.context?.type === "disaster-contribution"));
  if (filter === "sent") return items.filter(item => item.direction === "sent"
    && item.context?.type !== "campaign-donation" && item.context?.type !== "disaster-contribution"
    && item.context?.type !== "wallet-withdrawal");
  if (filter === "topup") return items.filter(item => item.direction === "received" && (item.kind === "account-created" || item.topup));
  if (filter === "withdraw") return items.filter(item => item.direction === "sent" && item.context?.type === "wallet-withdrawal");
  return items.filter(item => item.direction === "received" && item.kind !== "account-created" && !item.topup);
}

export type WalletActivityErrorCode = "unauthenticated" | "unavailable" | "invalid-cursor" | "invalid-wallet" | "local-preview";
/** Only verified public handles and the participants' profile photos (custom, else Google), as same-origin public photo URLs. */
export type WalletActivityIdentity = { address: string; handle: string | null; photoUrl: string | null };
/** Public provider output cannot establish a Supabase session identity. */
export type WalletActivityPageResult =
  | { ok: true; address: string; items: WalletActivityItem[]; nextCursor: string | null }
  | { ok: false; address: string | null; error: string; code: WalletActivityErrorCode };

/** Every session result identifies the verified owner, never the caller's hint. */
export type WalletActivityResult =
  | { ok: true; ownerId: string; address: string | null; items: WalletActivityItem[]; nextCursor: string | null; identities?: WalletActivityIdentity[];
    /** The payment partner's orders could not be read: a top up or withdrawal here may read as a plain movement. */ labelsUnread?: true }
  | { ok: false; ownerId: string | null; address: string | null; error: string; code: WalletActivityErrorCode };

export const WALLET_ACTIVITY_PAGE_SIZE = 30;

export function parseWalletActivityDetailId(id: string) {
  const match = /^([a-f0-9]{64})\.(\d{1,20})\.(payment|sac-\d{1,2})$/.exec(id);
  // Horizon operation IDs contain the ledger sequence in the high 32 bits.
  if (!match || !isWalletActivityCursor(match[2]) || BigInt(match[2]) < (1n << 32n)) return null;
  const [, hash, operationId, suffix] = match;
  return { hash, operationId, itemId: `${operationId}:${suffix}` };
}

/** Use the operation and the movement index as well as the transaction hash. Every confirmed
 * movement, a donation or a room deposit as much as a transfer, opens its own receipt page. */
export function walletActivityDetailHref(receipt: WalletActivityItem): string | null {
  const id = `${receipt.hash}.${receipt.id.replace(":", ".")}`;
  return parseWalletActivityDetailId(id) ? `/activity/${id}` : null;
}

/** How long after its gift a tip given at Donate can land: it is sent once the gift confirms (10 seconds on every one of
 *  them so far, read on 26 Dec 2026). */
const GIFT_TIP_MS = 60_000;
const followsGift = (tip: WalletActivityItem, gift: WalletActivityItem) => {
  const after = Date.parse(tip.createdAt) - Date.parse(gift.createdAt);
  return after > 0 && after <= GIFT_TIP_MS;
};
const sentGift = (item: WalletActivityItem) => item.direction === "sent" && item.context?.type === "campaign-donation";
const sentTip = (item: WalletActivityItem) => item.direction === "sent" && Boolean(item.tip) && !item.context;

/** The gifts to a cause that a tip follows closely enough to be the one given with them. */
export function giftsBeforeTips(items: readonly WalletActivityItem[]): WalletActivityItem[] {
  const tips = items.filter(sentTip);
  return items.filter(gift => sentGift(gift) && tips.some(tip => followsGift(tip, gift)));
}

/** A row of the phone's Activity: a gift may hold the tip given with it, whose own receipt is `/activity/<tipReceiptId>`. */
export type GiftTipRow = WalletActivityItem & { tipReceiptId?: string };

/**
 * A tip given at Donate to a Cause v3 or v4 is its own transaction. Here it joins its gift, in the shape a Cause v5 gift
 * already has (`amountStroops` the whole payment, `context.tipUnits` the tip), so a list can write "incl. $2.00 tip".
 * Nothing stored links the two, so they are joined only when there is no other way to read them: the tip's whole amount is
 * known (`salapiUnits`), it went to that cause's organizer within a minute after the gift, no other gift in that minute
 * could be meant (one whose organizer was not read counts), and no other tip to that organizer follows the gift. `more`:
 * an earlier page exists, so a tip near the oldest row waits for it. Any other tip stays its own row. The sum of the rows
 * never changes, and the items given are never changed.
 */
export function foldGiftTipRows(items: readonly WalletActivityItem[], more: boolean): GiftTipRow[] {
  const oldest = items.length ? Date.parse(items[items.length - 1].createdAt) : 0;
  const joined = new Map<string, GiftTipRow>();
  const inside = new Set<string>();
  for (const tip of items) {
    if (!sentTip(tip) || tip.asset.code !== "USDC" || tip.tip?.salapiUnits === undefined || !tip.counterparty
      || (more && Date.parse(tip.createdAt) - oldest <= GIFT_TIP_MS)) continue;
    const gifts = items.filter(item => sentGift(item) && followsGift(tip, item) && [undefined, tip.counterparty].includes(item.context?.organizer));
    const [gift] = gifts, context = gift?.context;
    if (gifts.length !== 1 || gift.asset.code !== "USDC" || context?.type !== "campaign-donation" || !context.organizer
      || (context.causeVersion !== 3 && context.causeVersion !== 4)
      || items.filter(item => sentTip(item) && item.counterparty === tip.counterparty && followsGift(item, gift)).length !== 1) continue;
    const receipt = walletActivityDetailHref(tip);
    if (!receipt || !walletActivityDetailHref(gift)) continue;
    joined.set(gift.id, { ...gift, amountStroops: (BigInt(gift.amountStroops) + BigInt(tip.amountStroops)).toString(),
      context: { ...context, tipUnits: tip.amountStroops }, tipReceiptId: receipt.slice("/activity/".length) });
    inside.add(tip.id);
  }
  return items.flatMap(item => inside.has(item.id) ? [] : [joined.get(item.id) ?? item]);
}

/** The tip a gift's receipt links to: its own receipt, and its amount, or null units when that could not be read. */
export type GiftTip = { href: string; units: string | null };
/**
 * The tip named by a gift's own address (`/activity/<gift>?tip=<tip>`, written by the phone's list), checked again by the
 * list's own rule: an address alone proves nothing. `tip` is that movement as this wallet's own read has it, or undefined
 * when it could not be read. The link then stands without an amount, as it does when the tip's or the cause's own labels
 * were not read: a failed read never says there was no tip. A movement that is not this gift's tip gives null.
 */
export function giftTip(id: unknown, gift: WalletActivityItem | null | undefined, tip: WalletActivityItem | undefined): GiftTip | null {
  if (typeof id !== "string" || !parseWalletActivityDetailId(id) || !gift || !sentGift(gift) || ![3, 4].includes(gift.context?.causeVersion ?? 0)) return null;
  const href = `/activity/${id}`;
  if (!tip) return { href, units: null };
  if (walletActivityDetailHref(tip) !== href || tip.direction !== "sent" || tip.context || !followsGift(tip, gift)) return null;
  const [row, apart] = foldGiftTipRows([tip, gift], false);
  if (!apart) return { href, units: row.context?.tipUnits ?? null };
  const organizer = gift.context?.organizer;
  return !organizer || (organizer === tip.counterparty && tip.tip?.salapiUnits === undefined) ? { href, units: null } : null;
}
const MAX_CURSOR = 18_446_744_073_709_551_615n;

/** Cause v1/v2 donation split, computed exactly as the contracts do (`rounded_fee`: amount × bps,
 * plus 5,000, divided by 10,000, in the token's seven-decimal units): 1% Vault, 1% Salapi, the campaign's
 * locked organizer fee, and the rest for the cause. The figures are in the donation's own asset (XLM stroops
 * or USDC units; the USDC Cause deployment runs the same contract). Only a donation whose campaign config
 * was read has a split. */
export type CauseDonationSplit = { gross: bigint; cause: bigint; organizer: bigint; vault: bigint; platform: bigint; organizerFeeBps: number };
export function causeDonationSplit(receipt: WalletActivityItem): CauseDonationSplit | null {
  const context = receipt.context;
  if (receipt.direction !== "sent" || (receipt.asset.code !== "XLM" && receipt.asset.code !== "USDC")
    || context?.type !== "campaign-donation" || !context.causeVersion) return null;
  const bps = context.organizerFeeBps;
  if (bps === undefined || !Number.isInteger(bps) || bps < 0 || bps > 500 || bps % 50 !== 0 || !/^[1-9]\d{0,39}$/.test(receipt.amountStroops)) return null;
  const gross = BigInt(receipt.amountStroops);
  const fee = (share: number) => (gross * BigInt(share) + 5_000n) / 10_000n;
  const vault = fee(100), platform = fee(100), organizer = fee(bps);
  const cause = gross - vault - platform - organizer;
  return cause > 0n ? { gross, cause, organizer, vault, platform, organizerFeeBps: bps } : null;
}

/** Cursors are data, never caller-supplied URLs or additional query strings. */
export function isWalletActivityCursor(value: unknown): value is string {
  return typeof value === "string" && /^[1-9]\d{0,19}$/.test(value) && BigInt(value) <= MAX_CURSOR;
}

/** Horizon uses seven decimals for Stellar classic assets and SAC events. */
export function activityXlmToStroops(value: unknown): string | null {
  if (typeof value !== "string" || !/^(?:0|[1-9]\d{0,31})(?:\.\d{1,7})?$/.test(value)) return null;
  const [whole, fraction = ""] = value.split(".");
  const amount = BigInt(whole) * 10_000_000n + BigInt(fraction.padEnd(7, "0"));
  return amount > 0n ? amount.toString() : null;
}

/** Exact token display; retain even one stroop without floating-point rounding. */
export function activityStroopsToXlm(value: string): string {
  if (!/^\d{1,40}$/.test(value)) return "0";
  const amount = BigInt(value), whole = amount / 10_000_000n;
  const fraction = (amount % 10_000_000n).toString().padStart(7, "0").replace(/0+$/, "");
  return fraction ? `${whole}.${fraction}` : whole.toString();
}

/** A movement's amount as a person reads it, from its own asset, split into the figure and the unit written after it.
 *  - USDC is dollars ("$" is one Circle Testnet USDC, owner rule): exact, with no "≈", no unit after it and never an
 *    XLM figure or a market quote. `"list"` (Activity rows, the Inbox, cards, posters) is to the cent, toward zero
 *    (never more than moved), always two decimals ("$12.50", "< $0.01" for less than a cent); `"exact"` (receipts)
 *    keeps every unit ("$0.0000001").
 *  - XLM is unchanged: the exact figure and its unit ("12.5", "XLM"), on lists and receipts alike.
 *  The sign is the caller's ("+" received, "−" sent), through `signedAmountFigure`. Display only; the units stay an
 *  integer string. */
export type ActivityAmountParts = { figure: string; unit: string | null };
export function activityAmountParts(item: { amountStroops: string; asset: Pick<WalletActivityAsset, "code"> },
  mode: "list" | "exact" = "list"): ActivityAmountParts {
  if (item.asset.code === "USDC") {
    // An unreadable amount reads as nothing moved, as activityStroopsToXlm does ("0"); it never falls back to XLM.
    const units = /^\d{1,40}$/.test(item.amountStroops) ? BigInt(item.amountStroops) : 0n;
    try { return { figure: mode === "exact" ? formatUsdcExact(units) : formatUsdcList(units), unit: null }; }
    catch { return { figure: mode === "exact" ? formatUsdcExact(0n) : formatUsdcList(0n), unit: null }; }
  }
  return { figure: activityStroopsToXlm(item.amountStroops), unit: item.asset.code };
}

/** A figure with its direction sign: "+$12.50", "−10.5". A sub-cent list figure ("< $0.01") takes no sign, because
 *  "+< $0.01" does not read as an amount; the row's kind ("Received", "Sent") already says the direction. */
export function signedAmountFigure(sign: "+" | "−", figure: string): string {
  return figure.startsWith("<") ? figure : `${sign}${figure}`;
}

/** A sub-cent figure ("< $0.01") as words for a screen reader, given the locale's "less than {amount}"; any other
 *  figure is returned as it is. */
export function spokenAmountFigure(figure: string, lessThan: (amount: string) => string): string {
  return figure.startsWith("< ") ? lessThan(figure.slice(2)) : figure;
}

/** `activityAmountParts` as one string: "$12.50" for USDC, "12.5 XLM" for XLM. */
export function activityAmountText(item: { amountStroops: string; asset: Pick<WalletActivityAsset, "code"> },
  mode: "list" | "exact" = "list"): string {
  const { figure, unit } = activityAmountParts(item, mode);
  return unit ? `${figure} ${unit}` : figure;
}

/**
 * How an XLM row reads for a viewer whose money is USDC: the server attached `usdAtTime` (PR-13). Undefined otherwise
 * (USDC rows, and every row of a viewer still on XLM), and the caller keeps today's display. When defined, the caller
 * shows dollars only: never the current market quote for this row ([C16]), and never the row's XLM (owner decision,
 * 7 Dec 2026: for a USDC viewer XLM appears only as the network fee).
 * - `usd`: the list figure of the dollars at the time ("$1.23", toward zero; "< $0.01" below a cent), or null when no
 *   price from that time is known: the caller then says the value is unavailable, with no "$" and no XLM.
 */
export function activityValueAtTime(item: { amountStroops: string; asset: Pick<WalletActivityAsset, "code">; usdAtTime?: WalletActivityUsdAtTime | null }):
  { usd: string | null } | undefined {
  if (item.asset.code !== "XLM" || item.usdAtTime === undefined) return undefined;
  const units = activityUsdUnitsAtTime(item);
  let usd: string | null = null;
  // A real movement worth less than half a unit rounds to 0 units; it still reads "< $0.01", never "$0.00".
  try { usd = units === null ? null : formatUsdcList(units === 0n ? 1n : units); } catch { usd = null; }
  return { usd };
}

/** The dollars at the time of a valued XLM movement, in seven-decimal units; null when none is known, or for any other
 *  row. Display only. */
export function activityUsdUnitsAtTime(item: { asset: Pick<WalletActivityAsset, "code">; usdAtTime?: WalletActivityUsdAtTime | null }): bigint | null {
  const value = item.usdAtTime;
  return item.asset.code === "XLM" && value && typeof value === "object" && typeof value.usdUnits === "string"
    && /^(?:0|[1-9]\d{0,38})$/.test(value.usdUnits) ? BigInt(value.usdUnits) : null;
}

/**
 * A part of a valued XLM movement (a Cause donation's split) for a USDC viewer, in that movement's dollars at its time:
 * the part's share of them, toward zero, as a list figure ("$1.91"). Null when the movement has no dollars from its
 * time or the part is not a part of it. Display only: the stroops are untouched.
 */
export function activityDollarShare(item: { amountStroops: string; asset: Pick<WalletActivityAsset, "code">; usdAtTime?: WalletActivityUsdAtTime | null },
  part: bigint): string | null {
  const units = activityUsdUnitsAtTime(item);
  if (units === null || !/^[1-9]\d{0,39}$/.test(item.amountStroops)) return null;
  const gross = BigInt(item.amountStroops);
  if (part < 0n || part > gross) return null;
  try { return formatUsdcList((units * part) / gross); } catch { return null; }
}

/** "≈ $1.23" for a dollar figure at the time; a sub-cent figure ("< $0.01") takes no "≈". */
export function approximateFigure(figure: string): string {
  return figure.startsWith("<") ? figure : `≈ ${figure}`;
}

/** "≈ +$1.23" for a dollar figure at the time; a sub-cent figure ("< $0.01") takes neither "≈" nor a sign. */
export function approximateSignedFigure(sign: "+" | "−", figure: string): string {
  return figure.startsWith("<") ? figure : `≈ ${sign}${figure}`;
}

/** Display-only current XLM/USDC equivalent. Never used to send/convert tokens.
 * Recheck the shared quote's age here so an open receipt cannot retain a price
 * forever. A USDC movement stays actual USDC and needs no synthetic equivalent.
 */
export function activityUsdcEquivalent(amountStroops: string, asset: WalletActivityAsset, quote: MarketPriceResult, nowMs = Date.now()): { amount: number; status: "fresh" | "stale"; updatedAt: number } | null {
  if (asset.code !== "XLM" || (quote.status !== "fresh" && quote.status !== "stale") || quote.source !== "CoinGecko"
    || !/^(?:0|[1-9]\d{0,39})$/.test(amountStroops) || !Number.isFinite(nowMs)) return null;
  const timestamps = [quote.fetchedAt, quote.assets?.xlm?.updatedAt, quote.assets?.usdc?.updatedAt];
  if (timestamps.some(value => !Number.isSafeInteger(value) || value <= 0 || value * 1000 > nowMs + 60_000)) return null;
  const updatedAt = Math.min(...timestamps), age = Math.max(0, nowMs - updatedAt * 1000);
  if (age > 300_000) return null;
  const xlmPrice = quote.assets.xlm.prices?.usd, usdcPrice = quote.assets.usdc.prices?.usd;
  if (![xlmPrice, usdcPrice].every(value => Number.isFinite(value) && value > 0)) return null;
  const units = BigInt(amountStroops);
  const native = Number(units / 10_000_000n) + Number(units % 10_000_000n) / 10_000_000;
  const amount = native * xlmPrice / usdcPrice;
  return Number.isFinite(amount) ? { amount, updatedAt, status: quote.status === "stale" || age > 120_000 ? "stale" : "fresh" } : null;
}

type RecordValue = Record<string, unknown>;
const object = (value: unknown): value is RecordValue => !!value && typeof value === "object" && !Array.isArray(value);
const publicAddress = (value: unknown): value is string => typeof value === "string" && /^[GC][A-Z2-7]{55}$/.test(value);
const transactionHash = (value: unknown): value is string => typeof value === "string" && /^[a-f0-9]{64}$/i.test(value);
const MAX_MUXED_ID = 18_446_744_073_709_551_615n;

function muxedId(value: unknown): string | undefined {
  if (value === undefined || value === null) return undefined;
  if (typeof value !== "string" || !/^(?:0|[1-9]\d{0,19})$/.test(value) || BigInt(value) > MAX_MUXED_ID) {
    throw new Error("Invalid muxed contract ID");
  }
  return value;
}

function assetOf(raw: RecordValue, prefix = ""): WalletActivityAsset | null {
  if (raw[`${prefix}asset_type`] === "native") return XLM_ACTIVITY_ASSET;
  const code = raw[`${prefix}asset_code`], issuer = raw[`${prefix}asset_issuer`];
  if (raw[`${prefix}asset_type`] === "credit_alphanum4" && code === "USDC" && issuer === USDC_TESTNET_ISSUER) {
    if (!prefix && raw.contract_id !== undefined && raw.contract_id !== USDC_TESTNET_SAC) return null;
    return USDC_ACTIVITY_ASSET;
  }
  // A verified SAC is sufficient only when no contradictory classic identity
  // is supplied. An arbitrary contract or spoofed USDC issuer is never USDC.
  if (!prefix && raw.contract_id === USDC_TESTNET_SAC && code === undefined && issuer === undefined) return USDC_ACTIVITY_ASSET;
  return null;
}

/** Horizon fee_charged is the finalized transaction fee, including Soroban
 * resource fees/refunds. Never add resource_fee or sum inner + fee-bump fees.
 * A fee belongs to a transaction, not each operation or balance-change event.
 */
export function normalizeWalletActivityFee(raw: unknown, expectedHash: string, address: string): WalletActivityFee {
  const unavailable: WalletActivityFee = { status: "unavailable" };
  if (!object(raw) || raw.successful !== true || !transactionHash(raw.hash) || !transactionHash(expectedHash)) return unavailable;
  if (raw.inner_transaction !== undefined && (!object(raw.inner_transaction) || !transactionHash(raw.inner_transaction.hash))) return unavailable;
  if (raw.fee_bump_transaction !== undefined && (!object(raw.fee_bump_transaction) || !transactionHash(raw.fee_bump_transaction.hash))) return unavailable;
  const inner = object(raw.inner_transaction) && transactionHash(raw.inner_transaction.hash) ? raw.inner_transaction.hash.toLowerCase() : null;
  if (raw.hash.toLowerCase() !== expectedHash.toLowerCase() && inner !== expectedHash.toLowerCase()) return unavailable;
  const bump = object(raw.fee_bump_transaction) && transactionHash(raw.fee_bump_transaction.hash) ? raw.fee_bump_transaction.hash.toLowerCase() : null;
  // The inner lookup can report zero: that is not evidence of a free transfer.
  // Read the outer receipt instead before assigning a sponsored fee.
  if (bump && bump !== raw.hash.toLowerCase()) return unavailable;
  const charged = typeof raw.fee_charged === "number" && Number.isSafeInteger(raw.fee_charged) ? String(raw.fee_charged) : raw.fee_charged;
  if (typeof charged !== "string" || !/^(?:0|[1-9]\d{0,18})$/.test(charged) || BigInt(charged) > 9_223_372_036_854_775_807n ||
      typeof raw.fee_account !== "string" || !/^G[A-Z2-7]{55}$/.test(raw.fee_account)) return unavailable;
  return { status: "available", amountStroops: charged, payer: raw.fee_account, paidByWallet: raw.fee_account === address,
    transactionHash: raw.hash.toLowerCase(), feeBump: Boolean(bump || inner) };
}

/**
 * Normalize the account payments feed, which includes classic payments and
 * invoke_host_function SAC transfers. Use proven from/to events, never infer a
 * recipient from source_account, XDR arguments, or a before/after balance.
 */
export function normalizeWalletActivity(records: unknown, address: string): WalletActivityItem[] {
  if (!Array.isArray(records) || records.length > WALLET_ACTIVITY_PAGE_SIZE || !publicAddress(address)) throw new Error("Invalid wallet activity data");
  const items: WalletActivityItem[] = [];
  const seen = new Set<string>();
  for (const raw of records) {
    if (!object(raw)) throw new Error("Invalid wallet activity record");
    // Failed operations never moved the amounts requested in their arguments.
    if (raw.transaction_successful === false) continue;
    if (raw.transaction_successful !== true) throw new Error("Unconfirmed wallet activity record");
    const { id, transaction_hash: hash, created_at: createdAt } = raw;
    if (!isWalletActivityCursor(id) || typeof hash !== "string" || !/^[a-f0-9]{64}$/i.test(hash) ||
        typeof createdAt !== "string" || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?Z$/.test(createdAt) || !Number.isFinite(Date.parse(createdAt))) {
      throw new Error("Invalid wallet activity receipt");
    }
    const fee = normalizeWalletActivityFee(raw.transaction, hash as string, address);
    function add(from: unknown, to: unknown, amount: unknown, kind: WalletActivityItem["kind"], suffix: string, asset: WalletActivityAsset, selfSwap = false, fromMuxedId?: unknown, toMuxedId?: unknown) {
      if (from !== address && to !== address) return;
      if (from === to && !selfSwap) return;
      const amountStroops = activityXlmToStroops(amount);
      if (!amountStroops || !publicAddress(from) || !publicAddress(to)) throw new Error("Invalid native-XLM movement");
      const itemId = `${id}:${suffix}`;
      if (seen.has(itemId)) return;
      seen.add(itemId);
      const direction = selfSwap && suffix === "destination" ? "received" : from === address ? "sent" : "received";
      const counterparty = direction === "sent" ? to : from;
      const counterpartyMuxedId = counterparty.startsWith("C") ? muxedId(direction === "sent" ? toMuxedId : fromMuxedId) : undefined;
      items.push({ id: itemId, hash: (hash as string).toLowerCase(), createdAt: createdAt as string, direction, amountStroops,
        counterparty, ...(counterpartyMuxedId === undefined ? {} : { counterpartyMuxedId }), kind, asset, fee });
    }
    if (raw.type === "payment") {
      const asset = assetOf(raw);
      if (asset) add(raw.from, raw.to, raw.amount, "payment", "payment", asset);
    } else if (raw.type === "create_account") {
      // A fee-sponsored wallet is created with 0 XLM (sponsored reserves): nothing moved, so it is no row. Any other
      // amount still has to be a valid movement.
      if (typeof raw.starting_balance === "string" && /^0(?:\.0{1,7})?$/.test(raw.starting_balance)) continue;
      add(raw.funder, raw.account, raw.starting_balance, "account-created", "creation", XLM_ACTIVITY_ASSET);
    } else if (raw.type === "invoke_host_function") {
      if (!Array.isArray(raw.asset_balance_changes)) throw new Error("Missing Stellar Asset Contract events");
      if (raw.asset_balance_changes.length > 100) throw new Error("Too many Stellar Asset Contract events");
      raw.asset_balance_changes.forEach((change, index) => {
        if (!object(change)) throw new Error("Invalid Stellar Asset Contract event");
        const asset = assetOf(change);
        if (asset && change.type === "transfer") {
          add(change.from, change.to, change.amount, "soroban-transfer", `sac-${index}`, asset, false,
            change.from_muxed_id, change.to_muxed_id);
        }
      });
    } else if (raw.type === "path_payment_strict_receive" || raw.type === "path_payment_strict_send") {
      // The source and destination assets/amounts can differ after a swap.
      const source = assetOf(raw, "source_"), destination = assetOf(raw);
      const selfSwap = raw.from === address && raw.to === address && source?.code !== destination?.code;
      if (raw.from === address && source) add(raw.from, raw.to, raw.source_amount, "path-payment", "source", source, selfSwap);
      if (raw.to === address && destination) add(raw.from, raw.to, raw.amount, "path-payment", "destination", destination, selfSwap);
    }
  }
  return items;
}

/** What one confirmed transaction moved, as its public receipt shows it (/tx/<hash>, components/screens/TxDetailScreen.tsx). */
export type PublicTransaction = { createdAt: string; memo: string | null; moves: { from: string; to: string; amountStroops: string; asset: WalletActivityAsset }[] };

/**
 * Horizon's operations of one transaction (`/transactions/<hash>/operations?join=transactions`) as its USDC and XLM
 * transfers, in order. Null when it failed, is another transaction's, or moved neither: the receipt then shows no figure.
 * A token that only calls itself USDC is never one of them (assetOf).
 */
export function publicTransaction(records: unknown, hash: string): PublicTransaction | null {
  if (!Array.isArray(records) || !records.length) return null;
  const moves: PublicTransaction["moves"] = [];
  for (const raw of records) {
    if (!object(raw) || raw.transaction_hash !== hash || raw.transaction_successful !== true) return null;
    const found: unknown[] = raw.type === "payment" ? [raw]
      : raw.type === "invoke_host_function" && Array.isArray(raw.asset_balance_changes) ? raw.asset_balance_changes.filter(change => object(change) && change.type === "transfer") : [];
    for (const move of found as RecordValue[]) {
      const asset = assetOf(move), amountStroops = activityXlmToStroops(move.amount);
      if (asset && amountStroops && publicAddress(move.from) && publicAddress(move.to)) moves.push({ from: move.from, to: move.to, amountStroops, asset });
    }
  }
  const [first] = records as RecordValue[], transaction = object(first.transaction) ? first.transaction : {};
  if (!moves.length || typeof first.created_at !== "string" || !Number.isFinite(Date.parse(first.created_at))) return null;
  const memo = (transaction.memo_type === "id" || transaction.memo_type === "text") && typeof transaction.memo === "string" && transaction.memo ? transaction.memo : null;
  return { createdAt: first.created_at, memo, moves };
}
