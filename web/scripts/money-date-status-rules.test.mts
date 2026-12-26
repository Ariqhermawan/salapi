import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import test from "node:test";
import { causeHeldFeeStroops, type CauseV2Campaign } from "../lib/cause-campaign-v2.ts";
import { campaignSplit } from "../lib/campaign-money.ts";
import { formatCauseDate } from "../lib/cause-date.ts";
import { causeGoalMetStillOpen, causeHasRoom, causeRaisedUnits } from "../lib/cause-deployment.ts";
import { causeUnitsPercent } from "../lib/cause-trending.ts";
import { causeV1ProgressPercent } from "../lib/cause-v1-detail.ts";
import { causeV1DonationSplit } from "../lib/cause-v1-money.ts";
import { withdrawSplit } from "../lib/cause-v5-money.ts";
import { causeProgressPercent } from "../lib/cause-v2-disaster-feed.ts";
import { causeV2DonateAmount, causeV2DonatePath, causeV2DonateTyped, donateAmountCents } from "../lib/cause-v2-route.ts";
import { causeDaysLeft, causeDonateScreenSplit, causeDonationCents, causeDonationShares, causeV2FundingOpen, causeV2ProgressPercent, causeV2Reach,
  causeV2StatusWord, preparedDonationMatches } from "../lib/cause-v2-view.ts";
import { homeCauseProgress, homeCausesClosestFirst, type HomeCause } from "../lib/home-campaigns.ts";
import { gasFeeWindowStart } from "../lib/admin-gas-fee.ts";
import { wibDay, wibMonth } from "../lib/admin-users.ts";
import { activityDayLabel } from "../lib/i18n/wallet-activity.ts";
import { groupLocalText, ungroupLocalText, type LocalCurrency } from "../lib/local-amount.ts";
import { hourBucketMs, parseUsdPerXlm, priceDecimal, stroopsToUsdUnits } from "../lib/market-price-history.ts";
import { isSupersededQuote, quoteTime, validateMarketPrices, type AvailableMarketPrices } from "../lib/market-prices.ts";
import { marketUsdToStroops, nativeBalanceToStroops } from "../lib/money.ts";
import { organizerTipTotals, tipRouterSplit, withJustTipped, type OrganizerTipRow } from "../lib/organizer-tip.ts";
import { parseXlmStroops } from "../lib/recurring-campaign.ts";
import { usdcSendDraft } from "../lib/send-asset.ts";
import { spendLimit, spendShortfall, usdCentsFloor, xlmCeil2, xlmFloor2 } from "../lib/spend-check.ts";
import { receiptMoveAllowed } from "../lib/transaction-receipt.ts";
import { usdcSpendCheck } from "../lib/usdc-spend-check.ts";
import { formatUsdcAvailable, formatUsdcExact, formatUsdcFees, formatUsdcList, formatXlmAvailableAmount, localTextToUsdcCents, usdCentsToText,
  usdcUnitsToLocalText, usdTextToCents, usdTextToUsdcUnits } from "../lib/usdc-money.ts";
import { rememberVaultContribution, steadyVaultMonths, withConfirmedVaultContributions } from "../lib/vault-confirmed-contributions.ts";
import { bucketVaultMonths, causeFeeStatus, mergeLedgerRows, vaultMonthsFrom, vaultMonthsSince, vaultOpening, type VaultLedgerRow,
  type VaultMonth } from "../lib/vault-ledger.ts";
import { activityStroopsToXlm, activityXlmToStroops, causeDonationSplit, USDC_ACTIVITY_ASSET, XLM_ACTIVITY_ASSET,
  type WalletActivityItem } from "../lib/wallet-activity.ts";
import { activityTotals, monthRange, monthTotalsFromJson, monthTotalsJson, outTotal } from "../lib/web-activity.ts";
import { newsTime } from "../lib/you-causes.ts";
import { amountField } from "./local-amount-stubs.mts";

/*
 * The money, date and status bugs fixed so far, as rules tried on many made-up inputs instead of one example each
 * (owner request, 22 Dec 2026). Every case is drawn from its own fixed seed, so a run is always the same and a failure
 * names the seed to run again.
 */

const DAY = 86_400_000;
const WEB = new URL("../", import.meta.url);
const LOCALES = ["en", "tl", "id", "vi"] as const;

/** A small seeded generator (mulberry32) and the draws the rules need. */
function draws(seed: number) {
  let state = Math.imul(seed, 0x9e3779b1) >>> 0;
  const next = () => {
    state = state + 0x6d2b79f5 | 0;
    let t = Math.imul(state ^ state >>> 15, 1 | state);
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
    return ((t ^ t >>> 14) >>> 0) / 4_294_967_296;
  };
  const int = (min: number, max: number) => min + Math.floor(next() * (max - min + 1));
  const chance = (percent: number) => int(1, 100) <= percent;
  const pick = <T,>(list: readonly T[]): T => list[int(0, list.length - 1)];
  /** An amount above zero of 1 to `digits` digits, so a dust amount is as likely as a huge one. */
  const amount = (digits: number) => {
    let text = String(int(1, 9));
    for (let left = int(1, digits) - 1; left > 0; left--) text += int(0, 9);
    return BigInt(text);
  };
  /** A time from 2026 to 2028; half of them within three hours of a midnight in Jakarta or UTC, where a day is lost. */
  const instant = () => {
    const at = Date.UTC(2026, 0, 1) + int(0, 1_095) * DAY + int(0, DAY - 1);
    if (chance(50)) return at;
    return Math.floor(at / DAY) * DAY - pick([0, 7]) * 3_600_000 + pick([-10_800_000, -1_000, -1, 0, 1, 1_000, 10_800_000]);
  };
  return { int, chance, pick, amount, instant };
}
type Draws = ReturnType<typeof draws>;

/** Tries a rule on `cases` seeds; a broken one says which seed broke it. */
function rule(name: string, cases: number, holds: (draw: Draws) => void) {
  test(`${name} (${cases} cases)`, () => {
    for (let seed = 1; seed <= cases; seed++) {
      try { holds(draws(seed)); } catch (error) {
        throw new Error(`Broken by seed ${seed}: ${error instanceof Error ? error.message : String(error)}`, { cause: error });
      }
    }
  });
}

/** A decimal text as an exact fraction, read digit by digit: the yardstick no money function shares. */
function exact(text: string): [bigint, bigint] {
  const [whole, fraction = ""] = text.replace(/[^\d.]/g, "").split(".");
  return [BigInt(whole + fraction), 10n ** BigInt(fraction.length)];
}
const sum = (parts: readonly (bigint | string)[]) => parts.reduce((total: bigint, part) => total + BigInt(part), 0n);
/** `value` is the nearest whole number to `numerator / denominator`. */
const nearest = (value: bigint, numerator: bigint, denominator: bigint) => {
  const off = 2n * (value * denominator - numerator);
  return off <= denominator && -off <= denominator;
};
/** Units (seven decimals) from a figure on screen: "$1,234.56", "12.3456789". */
const unitsShown = (text: string) => { const [value, scale] = exact(text); return value * 10_000_000n / scale; };

/* ---------- 1. The parts always add up to the whole ---------- */

rule("a donation's fees and what the cause receives add up to the gift, on every split the app shows", 4_000, draw => {
  const gross = draw.amount(18), feeBps = draw.int(0, 10) * 50;
  const nearestFee = (fee: bigint, bps: number) => assert.ok(nearest(fee, gross * BigInt(bps), 10_000n), `${fee} is not ${bps} bps of ${gross}`);
  const split = (() => { try { return causeV1DonationSplit(gross, feeBps); } catch { return null; } })();
  // Only a gift too small to split is refused: from one cent up there is always a split.
  assert.ok(split || gross < 100_000n, `${gross} was refused`);
  if (split) {
    assert.equal(sum([split.net, split.vault, split.salapi, split.organizer]), gross);
    assert.ok(split.net > 0n);
    nearestFee(split.vault, 100); nearestFee(split.salapi, 100); nearestFee(split.organizer, feeBps);
  }
  // The receipt in Activity works the same parts out from the chain's movement.
  const receipt = causeDonationSplit({ ...movement(draw), direction: "sent", amountStroops: gross.toString(), asset: USDC_ACTIVITY_ASSET,
    context: { type: "campaign-donation", contractId: "C", referenceId: "1", title: null, causeVersion: 3, organizerFeeBps: feeBps } });
  assert.deepEqual(receipt && [receipt.cause, receipt.vault, receipt.platform, receipt.organizer],
    split && [split.net, split.vault, split.salapi, split.organizer]);
  const tip = tipRouterSplit(gross);
  assert.equal(sum([tip.organizer, tip.vault, tip.salapi]), gross);
  assert.ok(tip.organizer > 0n);
  const older = campaignSplit(gross, BigInt(draw.int(0, 1_000)));
  assert.equal(older.creator + older.beneficiary, gross);
});

rule("Donate's lines add up to what the donor pays, in cents and in percent, in every language", 4_000, draw => {
  const cents = Number(draw.amount(9)), feeBps = draw.int(0, 10) * 50;
  const split = causeDonateScreenSplit(cents, feeBps)!;
  const lines = causeDonationCents(cents, split);
  assert.equal(lines.vault + lines.salapi + lines.organizerFee + lines.campaignReceives, cents);
  assert.ok(lines.campaignReceives > 0 && lines.vault >= 0 && lines.organizerFee >= 0);
  const shares = causeDonationShares(split, draw.pick(LOCALES));
  const bps = (label: string) => { const [value, scale] = exact(label.replace(",", ".")); return Number(value * 100n / scale); };
  assert.deepEqual([bps(shares.vault), bps(shares.salapi), bps(shares.organizer)], [100, 100, feeBps]);
  assert.equal(bps(shares.cause) + bps(shares.vault) + bps(shares.salapi) + bps(shares.organizer), 10_000);
});

rule("Donate confirms only the very split it showed: one unit moved between the parts is another donation", 2_000, draw => {
  const cents = Number(draw.amount(9)), organizerFeeBps = draw.int(0, 10) * 50;
  const split = causeDonateScreenSplit(cents, organizerFeeBps)!;
  const prepared = { amountUsd: usdCentsToText(BigInt(cents)), amountStroops: split.gross, vaultFeeStroops: split.vault,
    salapiFeeStroops: split.salapi, organizerFeeStroops: split.organizer, netStroops: split.net };
  const shown = { cents, organizerFeeBps, usdc: true };
  assert.equal(preparedDonationMatches(prepared, shown), true);
  const part = draw.pick(["vaultFeeStroops", "salapiFeeStroops", "organizerFeeStroops"] as const);
  const moved = { ...prepared, [part]: (BigInt(prepared[part]) + 1n).toString(), netStroops: (BigInt(prepared.netStroops) - 1n).toString() };
  assert.equal(preparedDonationMatches(moved, shown), false);
  assert.equal(preparedDonationMatches({ ...prepared, amountUsd: usdCentsToText(BigInt(cents) + 1n) }, shown), false);
});

rule("a cause whose organizer claims the fee apart still holds every unit it has not paid out", 1_000, draw => {
  let stages = Array.from({ length: draw.int(1, 6) }, () => ({ funded: draw.amount(12), organizerFee: "0", released: false }))
    .map(stage => ({ ...stage, organizerFee: (stage.funded * BigInt(draw.int(0, 500)) / 10_000n).toString() }));
  let feeClaims: (string | null)[] = stages.map(() => null), paid = 0n;
  const raised = sum(stages.map(stage => stage.funded));
  // The contract's escrow drops by a whole stage at release; its organizer fee leaves only when it is claimed.
  const claim = (index: number) => { if (feeClaims[index] === null) { paid += BigInt(stages[index].organizerFee); feeClaims = feeClaims.with(index, "1"); } };
  for (let index = 0; index < stages.length; index++) {
    stages = stages.with(index, { ...stages[index], released: true });
    paid += stages[index].funded - BigInt(stages[index].organizerFee);
    if (draw.chance(50)) claim(draw.int(0, index));
    const escrow = sum(stages.filter(stage => !stage.released).map(stage => stage.funded));
    assert.equal(escrow + causeHeldFeeStroops({ stages, feeClaims } as unknown as CauseV2Campaign), raised - paid);
  }
});

/** Money in and out of the Vault over the last `months`, oldest first, each with its own event id. */
function ledger(draw: Draws, now: number, count: number, months = 5): VaultLedgerRow[] {
  return Array.from({ length: count }, () => now - draw.int(0, months * 30) * DAY - draw.int(0, DAY)).sort((a, b) => a - b).map((at, index) => ({
    eventId: `${String(at).padStart(19, "0")}-${String(index).padStart(10, "0")}`, amountUnits: draw.amount(11), ledger: index + 1, txHash: null,
    kind: draw.pick(["gift", "gift", "gift", "cause_fee", "tip_fee", "payout"] as const), occurredAt: new Date(at).toISOString(),
  }));
}
const figures = (month: VaultMonth) => [month.collectedUnits, month.giftUnits, month.causeFeeUnits, month.tipFeeUnits, month.openingUnits,
  month.paidOutUnits, month.gifts].map(BigInt);
const collectedIsItsParts = (month: VaultMonth) =>
  assert.equal(BigInt(month.collectedUnits), sum([month.giftUnits, month.causeFeeUnits, month.tipFeeUnits, month.openingUnits]));

rule("the Vault's months hold every gift once: stored and live rows that overlap never count twice or go missing", 1_000, draw => {
  const now = draw.instant(), rows = ledger(draw, now, draw.int(0, 30));
  const cut = draw.int(0, rows.length), overlap = draw.int(0, cut);
  const { months, partial } = vaultMonthsFrom(rows.slice(0, cut), rows.slice(cut - overlap), new Date(now));
  assert.equal(partial, false);
  months.forEach(collectedIsItsParts);
  const out = (row: VaultLedgerRow) => row.kind === "payout";
  assert.equal(sum(months.map(month => month.collectedUnits)), sum(rows.filter(row => !out(row)).map(row => row.amountUnits)));
  assert.equal(sum(months.map(month => month.paidOutUnits)), sum(rows.filter(out).map(row => row.amountUnits)));
  assert.equal(months.reduce((total, month) => total + month.gifts, 0), rows.filter(row => row.kind === "gift").length);
  // The opening row is what the balance holds beyond the ledger, so ledger and balance agree once it is written.
  const held = rows.reduce((total, row) => out(row) ? total - row.amountUnits : total + row.amountUnits, 0n), earlier = draw.amount(11);
  assert.deepEqual(vaultOpening(rows, held + earlier, true), { action: "insert", units: earlier });
});

/** One confirmed movement of any kind Activity lists. */
function movement(draw: Draws): WalletActivityItem {
  const type = draw.pick(["campaign-donation", "disaster-contribution", "campaign-refund", "disaster-payout", "wallet-withdrawal", null, null, null] as const);
  return {
    id: String(draw.int(1, 1e9)), hash: "a".repeat(64), createdAt: new Date(draw.instant()).toISOString(), direction: draw.pick(["sent", "received"]),
    amountStroops: draw.amount(12).toString(), asset: draw.chance(80) ? USDC_ACTIVITY_ASSET : XLM_ACTIVITY_ASSET, fee: { status: "unavailable" },
    counterparty: "G", kind: draw.pick(["payment", "soroban-transfer", "account-created"]),
    ...(type === "wallet-withdrawal" ? { context: { type, referenceId: null, title: null } }
      : type ? { context: { type, contractId: "C", referenceId: "1", title: null } } : draw.chance(30) ? { tip: { anonymous: draw.chance(50) } } : {}),
  };
}

rule("Activity's month is its movements: in, and out by kind, add up, and two halves of a month make the whole", 1_000, draw => {
  const items = Array.from({ length: draw.int(1, 25) }, () => movement(draw));
  const { from, to } = monthRange(items[0].createdAt), middle = draw.int(from, to);
  const whole = activityTotals(items, from, to), first = activityTotals(items, from, middle), second = activityTotals(items, middle, to);
  const inside = items.filter(item => Date.parse(item.createdAt) >= from && Date.parse(item.createdAt) < to);
  const usdc = (direction: string) => sum(inside.filter(item => item.direction === direction && item.asset.code === "USDC").map(item => item.amountStroops));
  assert.deepEqual([whole.inUnits, outTotal(whole.out), whole.transfers], [usdc("received"), usdc("sent"), inside.length]);
  assert.deepEqual([first.inUnits + second.inUnits, outTotal(first.out) + outTotal(second.out), first.transfers + second.transfers, first.xlm + second.xlm],
    [whole.inUnits, outTotal(whole.out), whole.transfers, whole.xlm]);
  assert.deepEqual(monthTotalsFromJson(JSON.parse(JSON.stringify(monthTotalsJson(whole)))), whole);
});

rule("an organizer's tip total is every tip once, and a tip just sent is added once however often it is read", 1_000, draw => {
  const tips = Array.from({ length: draw.int(0, 12) }, () => ({ asset: draw.pick(["USDC", "XLM"] as const), amount_units: draw.amount(20).toString() }));
  const totals = organizerTipTotals(tips);
  for (const [asset, total] of [["USDC", totals.usdcUnits], ["XLM", totals.xlmStroops]])
    assert.equal(BigInt(total), sum(tips.filter(tip => tip.asset === asset).map(tip => tip.amount_units)));
  assert.equal(totals.count, tips.length);
  const sent: OrganizerTipRow = { id: "1", tipper: null, asset: "USDC", amountUnits: draw.amount(20).toString(), organizerUnits: null,
    confirmedAt: new Date(draw.instant()).toISOString(), transactionHash: "b".repeat(64) };
  const once = withJustTipped({ ok: true, tips: [], totals, nextCursor: null }, sent);
  assert.equal(BigInt(once.totals.usdcUnits), BigInt(totals.usdcUnits) + BigInt(sent.amountUnits));
  assert.deepEqual(withJustTipped(once, { ...sent, id: "2" }), once);
});

/* ---------- 2. Money never passes through a float, and a limit never names more than there is ---------- */

rule("a typed amount becomes the same money digit for digit, and reads back the same", 4_000, draw => {
  const cents = draw.amount(30), text = usdCentsToText(cents), short = text.replace(/\.?0+$/, "");
  assert.equal(usdTextToCents(text), cents);
  assert.equal(usdTextToUsdcUnits(text), cents * 100_000n);
  if (cents % 100n === 0n) assert.equal(usdTextToCents(text.slice(0, -3)), cents);
  else assert.equal(usdTextToCents(short), cents);
  const donation = draw.amount(11), typed = usdCentsToText(donation);
  assert.equal(donateAmountCents(typed), Number(donation));
  const units = draw.amount(36);
  assert.equal(unitsShown(formatUsdcExact(units)), units);
  const xlm = activityStroopsToXlm(units.toString());
  assert.equal(unitsShown(xlm), units);
  assert.deepEqual([activityXlmToStroops(xlm), nativeBalanceToStroops(xlm), parseXlmStroops(xlm)], [units.toString(), units, units]);
});

rule("a list or an available balance never shows more than there is, nor a cent less; a fee never shows less", 4_000, draw => {
  const units = draw.amount(20);
  // A list forgives a contract's rounding dust, up to 99 units (lib/usdc-money.ts); a limit never does.
  const downToTheCent = (text: string, dust = 0n) => { const gap = units - unitsShown(text); assert.ok(gap >= -dust && gap < 100_000n - dust, `${text} for ${units}`); };
  if (units > 99_900n) downToTheCent(formatUsdcList(units), 99n); else assert.equal(formatUsdcList(units), "< $0.01");
  downToTheCent(formatUsdcAvailable(units));
  downToTheCent(formatXlmAvailableAmount(units));
  downToTheCent(xlmFloor2(units));
  const over = unitsShown(xlmCeil2(units)) - units;
  assert.ok(over >= 0n && over < 100_000n);
});

rule("a withdrawal's breakdown adds up on screen, each fee within a cent of its own amount", 4_000, draw => {
  const gross = draw.amount(16), bps = draw.int(0, 10) * 50, { toCause, vault, salapi, organizer } = withdrawSplit(gross, bps), fees = [vault, salapi, organizer];
  const texts = formatUsdcFees(toCause, fees), shown = texts.map(text => text.startsWith("<") ? 0n : unitsShown(text));
  const kept = formatUsdcList(toCause), whole = formatUsdcList(gross);
  assert.equal((kept.startsWith("<") ? 0n : unitsShown(kept)) + shown.reduce((sum, value) => sum + value, 0n), whole.startsWith("<") ? 0n : unitsShown(whole), `${whole} is ${kept} + ${texts.join(" + ")}`);
  fees.forEach((fee, index) => { const gap = shown[index] - fee; assert.ok(gap > -100_000n && gap < 100_000n, `${texts[index]} for ${fee}`); });
});

/** A price as the feed sends it: up to seventeen decimals, as a number. */
/** A quote as the feed sends it, some of them far under 10 cents ($0.00001 and up). */
const price = (draw: Draws, whole: number) => Number(`${draw.int(0, whole)}.${draw.chance(30) ? "0".repeat(draw.int(1, 4)) : ""}${draw.amount(17)}`);

rule("the dollar limit of an XLM balance can always be paid, and one cent more cannot", 4_000, draw => {
  const balance = draw.amount(17), usdPerXlm = price(draw, 2), limit = usdCentsFloor(balance, usdPerXlm)!;
  assert.ok(marketUsdToStroops(usdCentsToText(limit), usdPerXlm)! <= balance, `$${usdCentsToText(limit)} at ${usdPerXlm} is more than ${balance}`);
  assert.ok(marketUsdToStroops(usdCentsToText(limit + 1n), usdPerXlm)! >= balance);
});

rule("an amount fits exactly when the balance covers it and the fee: XLM together, USDC each on its own", 4_000, draw => {
  const available = draw.amount(10), fee = draw.amount(7), balance = { availableStroops: available.toString() };
  const limit = spendLimit(balance, fee), amount = draw.chance(50) ? limit + BigInt(draw.int(0, 2)) : draw.amount(10);
  assert.equal(spendShortfall(amount, balance, fee) === null, amount + fee <= available);
  if (limit > 0n) assert.equal(limit + fee, available);
  const held = draw.amount(10), spend = draw.chance(50) ? held + BigInt(draw.int(0, 1)) : draw.amount(10);
  const check = usdcSpendCheck({ amountUnits: spend, usdc: { trustline: true, authorized: true, availableUnits: held.toString() }, xlm: balance, feeStroops: fee });
  assert.equal(check.ok, spend <= held && fee <= available);
});

const NOW = Date.UTC(2026, 11, 22, 12);
const quote = (usd: number, local: number, at = NOW / 1000): AvailableMarketPrices => {
  const asset = { prices: { usd, php: local, idr: local, vnd: local }, updatedAt: at };
  return { status: "fresh", source: "CoinGecko", fetchedAt: at, assets: { xlm: asset, usdc: asset } };
};

rule("a price turns one money into another to the nearest unit, exactly as its digits say", 4_000, draw => {
  const usdPerXlm = price(draw, 2), [value, scale] = exact(String(usdPerXlm)), cents = draw.amount(12), stroops = draw.amount(17);
  assert.ok(nearest(marketUsdToStroops(usdCentsToText(cents), usdPerXlm)!, cents * 100_000n * scale, value));
  const text = `${draw.int(0, 9)}.${String(draw.amount(10)).padStart(10, "0")}`, [stored, tenth] = exact(text);
  assert.equal(exact(priceDecimal(parseUsdPerXlm(text)!)!)[0] * tenth, stored * exact(priceDecimal(parseUsdPerXlm(text)!)!)[1]);
  assert.ok(nearest(stroopsToUsdUnits(stroops, parseUsdPerXlm(text)!), stroops * stored, tenth));
  // Send typed in pesos, rupiah or dong.
  const locale = draw.pick(["tl", "id", "vi"] as const), minorPerUnit = locale === "tl" ? 100n : 1n;
  const local = price(draw, 30_000) + 1, [rate, rateScale] = exact(String(local)), prices = quote(1, local), units = draw.amount(14);
  const shown = usdcUnitsToLocalText(units, prices, locale, NOW)!, [minor, minorScale] = exact(shown);
  assert.equal(minorScale, minorPerUnit);
  assert.ok(nearest(minor, units * rate * minorPerUnit, 10_000_000n * rateScale), `${shown} for ${units} at ${local}`);
  if (minor > 0n) assert.ok(nearest(localTextToUsdcCents(shown, prices, locale, NOW)!, minor * 100n * rateScale, minorPerUnit * rate));
});

/* An amount typed in pesos, rupiah or dong (Send, Donate, tips, the Vault; Ariq, 22 Dec 2026): the field itself
   (lib/ui/useLocalAmount.ts), at rates around the real ones. */
const RATES: Record<Exclude<LocalCurrency, "eur" | "sgd">, [number, number]> = { tl: [40, 80], id: [10_000, 20_000], vi: [20_000, 30_000] };
const NO_RATE = { status: "unavailable", source: "CoinGecko", reason: "provider-unavailable" };
/** A quote this many seconds old; from two minutes on it is stale. */
const rated = (rate: number, age = 0) => ({ ...quote(1, rate, Math.floor(Date.now() / 1000) - age), status: age > 120 ? "stale" as const : "fresh" as const });
function typing(draw: Draws) {
  const local = draw.pick(["tl", "id", "vi"] as const), [low, high] = RATES[local];
  const rate = () => Number(`${draw.int(low, high)}.${draw.int(0, 999)}`);
  const text = local === "tl" ? `${draw.amount(7)}${draw.pick(["", "", ".5", ".05", ".99"])}` : draw.amount(9).toString();
  return { local, rate, text };
}

rule("a local amount is one exact USDC amount on screen, at Review and in the payment, whatever the rate does next", 400, draw => {
  const { local, rate, text } = typing(draw), first = rate(), field = amountField(local, rated(first));
  field.now().edit(text);
  const shown = field.now().usd, [value, scale] = exact(text), [per, perScale] = exact(String(first));
  assert.ok(nearest(BigInt(donateAmountCents(shown)!), value * 100n * perScale, scale * per), `${text} at ${first} reads $${shown}`);
  assert.equal(field.now().settle(), shown, "Review takes the dollars on screen");
  field.now().hold();
  field.market.prices = draw.chance(50) ? rated(rate()) : NO_RATE;
  assert.equal(field.now().usd, shown, "no rate is read after Review");
  assert.equal(field.now().settle(), shown);
  // What leaves the wallet is what "You pay" says, to the last unit.
  const paid = usdcSendDraft(shown)?.units ?? 0n;
  assert.equal(paid, BigInt(donateAmountCents(shown)!) * 100_000n);
  assert.equal(unitsShown(formatUsdcExact(paid)), paid);
});

rule("typing in USD and back keeps the same cents, and the limit and the minimum shown can be typed", 400, draw => {
  const { local, rate, text } = typing(draw), field = amountField(local, rated(rate()));
  const cents = () => BigInt(donateAmountCents(field.now().usd) ?? 0);
  field.now().edit(text);
  const typed = cents();
  field.now().flip();
  assert.deepEqual([field.now().local, cents()], [null, typed]);
  field.now().flip();
  assert.deepEqual([field.now().local, cents()], [local, typed]);
  const digits = (line: string) => ungroupLocalText(line.replace(/[^\d.,]/g, ""), local);
  const held = BigInt(draw.int(1, 9)) * 1_000_000n + draw.amount(12), limit = digits(field.now().limit(held, ""));
  field.now().edit(limit);
  assert.equal(cents(), held / 100_000n, `${limit} for ${held} units`);
  field.now().edit(digits(field.now().minimum("$1")));
  assert.equal(field.now().usd, "1.00");
  assert.equal(ungroupLocalText(groupLocalText(text, local), local), text);
});

rule("a rate that comes, goes or ages never changes what typed digits mean, and is never guessed", 400, draw => {
  const { local, rate, text } = typing(draw), dollars = draw.int(1, 9_999).toString();
  // No rate: dollars, and a rate that comes later leaves them dollars.
  const without = amountField(local, NO_RATE);
  assert.equal(without.now().local, null);
  without.now().edit(dollars);
  without.market.prices = rated(rate());
  assert.deepEqual([without.now().local, without.now().usd, without.now().settle()], [null, dollars, dollars]);
  // Typed locally, then the rate is gone: no dollars at all, and nothing is reviewed.
  const field = amountField(local, rated(rate()));
  field.now().edit(text);
  field.market.prices = NO_RATE;
  assert.deepEqual([field.now().local, field.now().usd, field.now().settle(), field.now().needsRate], [local, "", null, true]);
  // An old rate shows an estimate, but Review waits for a fresh one, then for a tap on the new figure.
  field.market.prices = rated(rate(), draw.int(125, 290));
  const asked = field.asked.refreshes;
  assert.notEqual(field.now().usd, "");
  assert.equal(field.now().settle(), null);
  assert.equal(field.asked.refreshes, asked + 1);
  assert.equal(field.now().needsRate, true);
  field.market.prices = rated(rate());
  assert.equal(field.now().needsRate, false);
  assert.equal(field.now().settle(), field.now().usd);
});

rule("a link or a kept form brings a local amount back as typed, and no reader takes its digits for dollars", 400, draw => {
  const { local, rate, text } = typing(draw), prices = rated(rate()), field = amountField(local, prices);
  field.now().edit(text);
  const { usd, carried } = field.now(), link = new URL(causeV2DonatePath("v3-5", "amount", carried), "https://salapi.app").searchParams;
  const amount = causeV2DonateAmount(link.get("amount")) ?? "", typed = causeV2DonateTyped(link.get("typed")) ?? "";
  assert.equal(amount, usd, "the plain amount is the dollars");
  const back = amountField(local, prices, { amount, typed }).now();
  assert.deepEqual([back.local, back.text, back.usd], [local, text, usd]);
  // Currency changed on the way: the same dollars.
  const other = draw.pick(LOCALES.filter(code => code !== local));
  const elsewhere = amountField(other, prices, { amount, typed }).now();
  assert.deepEqual([elsewhere.local, elsewhere.usd], [null, usd]);
});

rule("a cause's bar is full only when the goal is reached, and every screen's bar agrees", 4_000, draw => {
  const goal = draw.amount(16), raised = draw.chance(50) ? goal - BigInt(draw.int(-2, 2)) : draw.amount(16), net = (raised < 0n ? 0n : raised).toString();
  const percent = causeUnitsPercent(net, goal.toString());
  assert.equal(percent === 100, BigInt(net) >= goal, `${net} of ${goal} reads ${percent}%`);
  assert.deepEqual([causeV2ProgressPercent({ total: net, goal: goal.toString() }), causeV1ProgressPercent(net, goal.toString()),
    causeProgressPercent(net, goal.toString())], [percent, percent, percent]);
  assert.ok(causeUnitsPercent((BigInt(net) + draw.amount(12)).toString(), goal.toString()) >= percent);
});

/** A cause as its contract counts it: each gift in full in `total`, and less its fees in `netTotal`. */
function givenCause(draw: Draws) {
  const fee = BigInt(draw.pick([0, 100, 300, 500, 1_000])), gifts = Array.from({ length: draw.int(0, 6) }, () => draw.amount(11));
  const total = gifts.reduce((sum, gift) => sum + gift, 0n);
  const netTotal = gifts.reduce((sum, gift) => sum + gift - gift * 200n / 10_000n - gift * fee / 10_000n, 0n);
  const goal = draw.chance(60) && netTotal > 2n ? draw.pick([netTotal, netTotal + 1n, netTotal - 1n, total, total + 1n]) : draw.amount(12);
  return { total: total.toString(), netTotal: netTotal.toString(), goal: goal.toString() };
}

rule("raised is every gift in full on each screen, and never says there is room, or none, against the contract", 4_000, draw => {
  const cause = givenCause(draw), key = draw.pick(["v3", "v4"]), id = `${key}-7`;
  const row = (id: string, change: Partial<HomeCause>): HomeCause => ({ id, title: id, category: "Medical", coverSrc: null, createdAt: "1", fundingDeadline: "9", recentDonorCount: 0, ...cause, ...change });
  assert.equal(causeRaisedUnits(cause), cause.total);
  const percent = causeUnitsPercent(cause.total, cause.goal);
  assert.deepEqual([causeV2ProgressPercent(cause), homeCauseProgress(row(id, {}))], [percent, percent]);
  // `donate` refuses once the goal is reached after the fees: by then the bar has been full for a while.
  const room = causeHasRoom(id, cause.netTotal, cause.goal);
  if (!room) assert.equal(percent, 100, "the contract refuses a gift and the bar still shows room");
  // A full bar on a cause that still takes gifts always says so.
  assert.equal(causeGoalMetStillOpen({ ...cause, id }), percent === 100 && room);
  assert.equal(causeGoalMetStillOpen({ ...cause, id: "v5-7" }), percent === 100);
  assert.equal(causeGoalMetStillOpen({ ...cause, id: "v2-7" }), false, "a cause that takes no gift in the app");
  // Two causes with the same donations stand level, whatever their fees: the newest is first.
  const level = homeCausesClosestFirst([row("v3-1", { netTotal: cause.total }), row("v3-2", { createdAt: "2" })]).map(item => item.id);
  assert.deepEqual(level, homeCausesClosestFirst([row("v3-1", {}), row("v3-2", { createdAt: "2", netTotal: cause.total })]).map(item => item.id));
});

test("donations that could not be read are an error, never the figure after the fees", () => {
  for (const total of [undefined, null, "", "-1", "1.5", 5]) assert.throws(() => causeRaisedUnits({ total, netTotal: "5" } as never));
});

/** Where the figure after the fees may be read. Anything else on a screen or in a list shows it as raised, which it is not. */
const AFTER_FEES: readonly RegExp[] = [
  /netTotal: (?:[\w.]+(?:\(\))?|"\d+"|String\([^;]*?\)\))(?=[,; }])/g, // carried along under its own name
  /"netTotal"/g, /(?<=\btotal, )netTotal(?=,)/g,
  /causeHasRoom\([^;]*?netTotal/g, // the contract's closing rule
  /(?:unsigned|amount)\(value\.netTotal\)/g, /cause\.netTotal(?=\]\.every\(digits\))/g, // checks of an answer's shape
];
const AFTER_FEES_IN: Record<string, readonly RegExp[]> = {
  "lib/cause-campaign-v1.ts": [/netTotal: amount\(raw\.net_total, "net donations"\)/g, /BigInt\(result\.netTotal\) > BigInt\(result\.total\)/g], // the contract's answer
  "lib/cause-v2-edit.ts": [/BigInt\(campaign\.netTotal\) < BigInt\(campaign\.goal\)/g], // still open, as the contract has it
  "lib/cause-v2-view.ts": [/BigInt\(campaign\.netTotal\) >= BigInt\(campaign\.goal\)/g],
  // "After the 2% fee · …" and the organizer's fee, under Confirmed contributions
  "components/screens/CauseV1DetailScreen.tsx": [/BigInt\(campaign\.netTotal\) > 0n/g, /amount: usd\(campaign\.netTotal, xlmPriceUsd\) \?\? \(dollarsOnly \? NO_VALUE : xlm\(campaign\.netTotal\)\)/g],
  "components/screens/CauseV2DetailScreen.tsx": [/BigInt\(campaign\.netTotal\) > 0n/g, /amount: lineAmount\(campaign\.netTotal\)/g],
};

test("no screen, list or answer reads the figure after the fees as raised", () => {
  const files = ["app", "lib", "components"].flatMap(folder => readdirSync(new URL(folder, WEB), { recursive: true, encoding: "utf8" })
    .map(path => `${folder}/${path.replaceAll("\\", "/")}`)).filter(path => /\.tsx?$/.test(path));
  assert.ok(files.length > 500);
  for (const path of files) {
    const source = readFileSync(new URL(path, WEB), "utf8");
    if (!/netTotal|net_total/.test(source)) continue;
    const left = [...AFTER_FEES, ...AFTER_FEES_IN[path] ?? []].reduce((text, allowed) => text.replace(allowed, ""), source.replace(/\/\*[\s\S]*?\*\/|^\s*\/\/.*$/gm, ""));
    const wrong = left.split("\n").filter(line => /\bnetTotal\b|net_total/.test(line)).map(line => line.trim());
    assert.deepEqual(wrong, [], `${path} reads netTotal: what a cause raised is causeRaisedUnits(cause) (lib/cause-deployment.ts)`);
  }
});

/* ---------- 3. A date never shifts with the zone of the machine that reads it ---------- */

const ZONES = ["UTC", "Asia/Jakarta", "Asia/Manila", "America/Los_Angeles", "America/St_Johns", "Europe/London", "Pacific/Kiritimati"];
function inZone<T>(zone: string, read: () => T): T {
  const before = process.env.TZ;
  process.env.TZ = zone;
  try { return read(); } finally { if (before === undefined) delete process.env.TZ; else process.env.TZ = before; }
}
const dayFormats = new Map(ZONES.map(zone => [zone, new Intl.DateTimeFormat("en-CA", { timeZone: zone, year: "numeric", month: "2-digit", day: "2-digit" })]));
const dayIn = (zone: string, at: number) => dayFormats.get(zone)!.format(at);

rule("a WIB day, month or window is Jakarta's own on any server", 700, draw => {
  const at = draw.instant(), iso = new Date(at).toISOString(), rows = ledger(draw, at, 6);
  const read = () => ({ day: wibDay(iso), month: wibMonth(iso), since: vaultMonthsSince(new Date(at), 6), gas: gasFeeWindowStart(new Date(at)),
    months: bucketVaultMonths(rows, new Date(at)) });
  const here = inZone(draw.pick(ZONES), read);
  assert.deepEqual(here, inZone("Asia/Jakarta", read));
  assert.equal(here.day, dayIn("Asia/Jakarta", at));
  assert.equal(here.month, here.day.slice(0, 7));
  // Each window opens at the first instant of its Jakarta day, and the Vault's on the 1st.
  const since = Date.parse(here.since);
  assert.ok(dayIn("Asia/Jakarta", since).endsWith("-01") && !dayIn("Asia/Jakarta", since - 1).endsWith("-01"));
  assert.notEqual(dayIn("Asia/Jakarta", here.gas), dayIn("Asia/Jakarta", here.gas - 1));
  assert.equal(Math.round((Date.parse(here.day) - Date.parse(dayIn("Asia/Jakarta", here.gas))) / DAY), 29);
  for (const row of rows) assert.ok(here.months.some(month => month.month === dayIn("Asia/Jakarta", Date.parse(row.occurredAt)).slice(0, 7)));
});

rule("a phone's Today, Yesterday and dates are its own calendar's, whoever writes the text", 700, draw => {
  const zone = draw.pick(ZONES), now = draw.instant(), at = now - draw.pick([0, 1, 1, 2, 3, 40]) * DAY - draw.int(0, DAY), locale = draw.pick(LOCALES);
  const iso = new Date(at).toISOString(), other = draw.pick(ZONES);
  const daysAgo = Math.round((Date.parse(dayIn(zone, now)) - Date.parse(dayIn(zone, at))) / DAY);
  for (const label of [activityDayLabel(iso, "en", new Date(now), zone), newsTime(iso, now, "en", zone).split(",")[0]]) {
    assert.equal(label === "Today", daysAgo === 0, `${label} for ${daysAgo} days ago in ${zone}`);
    assert.equal(label === "Yesterday", daysAgo === 1, `${label} for ${daysAgo} days ago in ${zone}`);
  }
  // The server names the viewer's zone, the phone uses its own: one text.
  assert.equal(inZone(other, () => activityDayLabel(iso, locale, new Date(now), zone)), inZone(zone, () => activityDayLabel(iso, locale, new Date(now))));
  assert.equal(inZone(other, () => newsTime(iso, now, locale, zone)), inZone(zone, () => newsTime(iso, now, locale)));
  const seconds = Math.floor(at / 1000);
  const date = inZone(zone, () => formatCauseDate(seconds, "en"));
  assert.equal(date, inZone(other, () => formatCauseDate(seconds, "en", { timeZone: zone })));
  assert.equal(Number(date.split(" ")[0]), Number(dayIn(zone, at).slice(8)));
});

rule("a viewer's calendar month holds its own movements, and months meet without a gap, across clock changes", 700, draw => {
  const zone = draw.pick(ZONES), at = draw.instant();
  const { from, to, next } = inZone(zone, () => { const month = monthRange(new Date(at).toISOString()); return { ...month, next: monthRange(new Date(month.to).toISOString()) }; });
  assert.ok(from <= at && at < to);
  assert.equal(next.from, to);
  assert.deepEqual([dayIn(zone, from), dayIn(zone, to - 1).slice(0, 7)], [`${dayIn(zone, at).slice(0, 7)}-01`, dayIn(zone, at).slice(0, 7)]);
});

rule("a price hour is the hour of the instant, however its time is written", 1_500, draw => {
  const at = draw.instant(), minutes = draw.pick([0, 420, 480, -480, 330]), hour = hourBucketMs(at)!;
  assert.ok(hour <= at && at - hour < 3_600_000 && new Date(hour).getUTCMinutes() === 0);
  const offset = `${minutes < 0 ? "-" : "+"}${String(Math.floor(Math.abs(minutes) / 60)).padStart(2, "0")}:${String(Math.abs(minutes) % 60).padStart(2, "0")}`;
  assert.equal(inZone(draw.pick(ZONES), () => hourBucketMs(`${new Date(at + minutes * 60_000).toISOString().slice(0, -1)}${offset}`)), hour);
});

const cause = (state: string, deadline: number) => ({ state, paused: false, config: { fundingDeadline: String(deadline) }, fundingClosedAt: null,
  donorCount: 0 }) as unknown as CauseV2Campaign;

rule("days left are whole days, one figure on every screen, and only count down", 3_000, draw => {
  const now = Math.floor(draw.instant() / 1000), left = draw.pick([draw.int(1, 90) * 86_400 + draw.int(-1, 1), draw.int(1, 90 * 86_400)]);
  const reach = causeV2Reach(cause("Funding", now + left), String(now)), days = causeDaysLeft(String(now + left), String(now));
  assert.ok(days * 86_400 <= left && left < (days + 1) * 86_400);
  assert.equal(reach.daysLeft, days);
  assert.equal(reach.lastDaySeconds, days === 0 ? left : null);
  assert.ok(causeDaysLeft(String(now + left), String(now + draw.int(0, 86_400))) <= days);
});

/* ---------- 4. A status or a shown total never goes back ---------- */

rule("a receipt only moves forward, and a confirmed, failed, expired or cancelled one stays that way", 2_000, draw => {
  const statuses = ["review", "submitting", "pending", "confirmed", "failed", "expired", "cancelled"] as const;
  const step = { review: 0, submitting: 1, pending: 2, confirmed: 3, failed: 3, expired: 3, cancelled: 3 };
  let status: (typeof statuses)[number] = "review";
  for (let answer = 0; answer < 20; answer++) {
    const heard = draw.pick(statuses);
    if (!receiptMoveAllowed(status, heard)) continue;
    assert.ok(step[status] < 3, `${status} became ${heard}`);
    assert.ok(step[heard] >= step[status] && (heard !== "cancelled" || status === "review"), `${status} became ${heard}`);
    status = heard;
  }
});

rule("a cause's status only moves forward as time passes and its stages are paid", 1_500, draw => {
  const start = Math.floor(draw.instant() / 1000), deadline = start + draw.int(1, 40) * 86_400;
  const order = ["Funding", "Awaiting proof", "In review", "Proof approved", "Released"], states = ["Funding", "AwaitingProof", "InReview", "Approved", "Released"];
  let now = start, state = 0, reached = 0, open = true;
  for (let step = 0; step < 15; step++) {
    now += draw.int(0, 6 * 86_400);
    if (state === 0 ? now >= deadline : draw.chance(30)) state = Math.min(state + (draw.chance(60) ? 1 : 0), 4);
    const campaign = cause(states[state], deadline), word = causeV2StatusWord(campaign, String(now)), rank = order.indexOf(word);
    assert.ok(rank >= reached, `${word} came after ${order[reached]}`);
    reached = rank;
    const stillOpen = causeV2FundingOpen(campaign, String(now));
    assert.ok(open || !stillOpen, "funding opened again");
    assert.equal(stillOpen, word === "Funding");
    open = stillOpen;
  }
});

rule("a cause fee on its way to the Vault arrives or goes back to the donor, once", 2_000, draw => {
  let stages = Array.from({ length: draw.int(1, 4) }, () => ({ vaultFee: draw.chance(80) ? draw.amount(9).toString() : "0", released: false }));
  let refundable = false, settled: string | null = null;
  for (let step = 0; step <= stages.length; step++) {
    const status = causeFeeStatus({ title: "", state: refundable ? "Refundable" : "Approved", refundStarted: false, stages }, false);
    if (settled) assert.equal(status, settled);
    if (status !== "on_the_way") settled = status;
    if (status === "arrived") assert.ok(stages.every(stage => stage.released || stage.vaultFee === "0"));
    if (stages.every(stage => stage.released)) return;
    refundable ||= draw.chance(20);
    if (!refundable) stages = stages.map((stage, index) => index === step ? { ...stage, released: true } : stage);
  }
});

rule("the Vault's months only grow while reads come back whole or in part, and none already shown disappears", 700, draw => {
  const start = draw.instant(), all = ledger(draw, start + 20 * DAY, draw.int(5, 40));
  type Shown = { ok: true; months: VaultMonth[]; partial: boolean };
  let shown: Shown | null = null, stored: VaultLedgerRow[] = [], written = 0;
  for (let now = start; now < start + 20 * DAY; now += draw.int(1, 6) * DAY / 2) {
    const happened = all.filter(row => Date.parse(row.occurredAt) <= now);
    const live = happened.filter(row => Date.parse(row.occurredAt) > now - 7 * DAY);
    // The job writes what the live window holds, well within its 7 days; either side of a read can fail, never both.
    if (draw.chance(60) || now - written > 3 * DAY) { stored = mergeLedgerRows(stored, written ? live : happened); written = now; }
    const failed = shown ? draw.pick(["none", "stored", "live"]) : "none";
    const read = { ok: true as const, ...vaultMonthsFrom(failed === "stored" ? null : stored, failed === "live" ? null : live, new Date(now)) };
    const next: Shown = steadyVaultMonths(shown, read);
    // A month that ended with nothing in it leaves the list; any other stays.
    for (const before of (shown?.months ?? []).filter(month => figures(month).some(figure => figure > 0n))) {
      const after = next.months.find(month => month.month === before.month);
      assert.ok(after, `${before.month} disappeared after the ${failed} side failed`);
      figures(after).forEach((figure, index) => assert.ok(figure >= figures(before)[index], `${before.month} went down after the ${failed} side failed`));
    }
    const truth = bucketVaultMonths(happened, new Date(now));
    for (const month of next.months) {
      collectedIsItsParts(month);
      const most = truth.find(row => row.month === month.month);
      assert.ok(figures(month).every((figure, index) => figure <= (most ? figures(most)[index] : 0n)), `${month.month} reads more than arrived`);
    }
    assert.deepEqual(next.months.map(month => month.month), next.months.map(month => month.month).sort().reverse());
    shown = next;
  }
});

let vaults = 0;
rule("a contribution this tab saw confirmed is in the Vault's list once, before and after the feed has it", 1_000, draw => {
  const vault = `rule-${vaults++}`, hashes = Array.from({ length: draw.int(1, 5) }, (_, index) => String(index).repeat(64));
  hashes.forEach(hash => rememberVaultContribution(vault, { hash, link: "", amount: "1", wallet: "G", contributor: null, at: NOW }));
  if (draw.chance(50)) rememberVaultContribution(vault, { hash: hashes[0], link: "", amount: "1", wallet: "G", contributor: null, at: NOW });
  const listed = [...hashes.filter(() => draw.chance(50)), "a".repeat(64)].map(hash => ({ hash }));
  const feed = withConfirmedVaultContributions(vault, { ok: true, events: listed, counts: { contributions: listed.length, payouts: 0 } }, NOW + 1_000);
  assert.deepEqual(feed.events.map(event => event.hash).sort(), [...hashes, "a".repeat(64)].sort());
  assert.equal(feed.counts.contributions, hashes.length + 1);
});

rule("a price shown never goes back to an older one while it is fresh, and a newer one always takes over", 2_000, draw => {
  let held: AvailableMarketPrices | null = null;
  for (let step = 0, now = NOW; step < 12; step++, now += draw.int(0, 90_000)) {
    const incoming = validateMarketPrices(quote(1, 1, Math.floor(now / 1000) - draw.int(0, 280)), now) as AvailableMarketPrices;
    const before = held && validateMarketPrices(held, now), kept = isSupersededQuote(incoming, held, now);
    if (held && before?.status === "fresh") assert.equal(kept, quoteTime(incoming) < quoteTime(held));
    if (!held || before?.status === "unavailable" || quoteTime(incoming) >= quoteTime(held)) assert.equal(kept, false);
    if (!kept) held = incoming;
  }
});
