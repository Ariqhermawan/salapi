import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  MAX_I128_UNITS, MAX_I64_UNITS, MAX_USD_CENTS, USDC_UNITS_PER_CENT, USDC_UNITS_PER_DOLLAR,
  formatUsdcAvailable, formatUsdcExact, formatUsdcFees, formatUsdcList, formatUsdcLocal, formatXlmAvailableAmount, formatXlmList,
  usdCentsToUsdcUnits, usdTextToCents, usdTextToUsdcUnits, usdcUnitsToCents, usdcUnitsToCentsExact, usdcUnitsToXlmStroopsEstimate,
  localTextToUsdcCents, usdCentsToText, usdcUnitsToLocalText,
} from "../lib/usdc-money.ts";
import type { MarketPriceResult } from "../lib/market-prices.ts";

// money-path-integrity runs this suite on a bare checkout with no node_modules (test:money), so nothing here may
// import a package. Amounts are bigint units: one cent is 100,000 USDC units, one dollar 10,000,000.

const MAX_LIST = "$17,014,118,346,046,923,173,168,730,371,588.41";
const MAX_EXACT = "$17,014,118,346,046,923,173,168,730,371,588.4105727";

test("the unit constants are USDC's seven decimals and the Soroban/Stellar integer ranges", () => {
  assert.equal(USDC_UNITS_PER_CENT, 100_000n);
  assert.equal(USDC_UNITS_PER_DOLLAR, 10_000_000n);
  assert.equal(MAX_I128_UNITS, 2n ** 127n - 1n);
  assert.equal(MAX_I64_UNITS, 2n ** 63n - 1n);
  assert.equal(MAX_USD_CENTS, (2n ** 127n - 1n) / 100_000n);
});

test("USD cents become USDC units exactly, with no quote: cents × 100,000", () => {
  assert.equal(usdCentsToUsdcUnits(0n), 0n);
  assert.equal(usdCentsToUsdcUnits(1n), 100_000n);
  assert.equal(usdCentsToUsdcUnits(100n), 10_000_000n);
  assert.equal(usdCentsToUsdcUnits(1_250n), 125_000_000n);
  // $100M, the largest donation and contribution the actions accept.
  assert.equal(usdCentsToUsdcUnits(10_000_000_000n), 1_000_000_000_000_000n);
  // Past Number.MAX_SAFE_INTEGER the value stays exact.
  assert.equal(usdCentsToUsdcUnits(9_007_199_254_740_993n), 900_719_925_474_099_300_000n);
  assert.equal(usdCentsToUsdcUnits(MAX_USD_CENTS), MAX_USD_CENTS * 100_000n);
  assert.ok(usdCentsToUsdcUnits(MAX_USD_CENTS) <= MAX_I128_UNITS);
});

test("negative, past-i128 and non-bigint cents are refused, never clamped", () => {
  for (const bad of [-1n, -100n, MAX_USD_CENTS + 1n]) assert.throws(() => usdCentsToUsdcUnits(bad), RangeError, String(bad));
  for (const bad of [1, 1.5, "100", null, undefined]) assert.throws(() => usdCentsToUsdcUnits(bad as never), RangeError, String(bad));
});

test("cents and units round-trip exactly for whole cents", () => {
  for (const cents of [0n, 1n, 99n, 100n, 101n, 1_250n, 123_456_789n, 10_000_000_000n, 9_007_199_254_740_993n, MAX_USD_CENTS]) {
    const units = usdCentsToUsdcUnits(cents);
    assert.equal(usdcUnitsToCentsExact(units), cents);
    assert.equal(usdcUnitsToCents(units, "floor"), cents);
    assert.equal(usdcUnitsToCents(units, "half-up"), cents);
    assert.equal(usdcUnitsToCents(units.toString(), "half-up"), cents);
  }
});

test("units to cents: floor never rounds up, half-up rounds at exactly half a cent", () => {
  const cases: [bigint, bigint, bigint][] = [
    // units, floor, half-up
    [0n, 0n, 0n], [1n, 0n, 0n], [49_999n, 0n, 0n], [50_000n, 0n, 1n], [99_999n, 0n, 1n], [100_000n, 1n, 1n],
    [149_999n, 1n, 1n], [150_000n, 1n, 2n], [12_345_678n, 123n, 123n], [12_350_000n, 123n, 124n],
    [124_949_999n, 1_249n, 1_249n], [124_950_000n, 1_249n, 1_250n],
    // 2^127 - 1 ends in …05727 units: below half a cent, so both modes agree.
    [MAX_I128_UNITS, MAX_I128_UNITS / 100_000n, MAX_I128_UNITS / 100_000n],
  ];
  for (const [units, floor, halfUp] of cases) {
    assert.equal(usdcUnitsToCents(units, "floor"), floor, `floor ${units}`);
    assert.equal(usdcUnitsToCents(units, "half-up"), halfUp, `half-up ${units}`);
  }
  assert.equal(usdcUnitsToCentsExact(100_001n), null);
  assert.equal(usdcUnitsToCentsExact(1n), null);
  assert.throws(() => usdcUnitsToCents(1n, "ceil" as never), RangeError);
});

test("units are digits or a bigint in [0, i128 max]; anything else is refused", () => {
  for (const bad of [-1n, MAX_I128_UNITS + 1n, "-1", "01", "1.5", "1e3", " 1", "", "0x10", (MAX_I128_UNITS + 1n).toString(), 5, null]) {
    assert.throws(() => usdcUnitsToCents(bad as never, "floor"), RangeError, String(bad));
    assert.throws(() => usdcUnitsToCentsExact(bad as never), RangeError, String(bad));
    assert.throws(() => formatUsdcList(bad as never), RangeError, String(bad));
    assert.throws(() => formatUsdcAvailable(bad as never), RangeError, String(bad));
    assert.throws(() => formatUsdcExact(bad as never), RangeError, String(bad));
    assert.throws(() => formatXlmList(bad as never), RangeError, String(bad));
  }
});

test("typed dollar text becomes cents and units exactly; precision is refused, never rounded", () => {
  assert.equal(usdTextToCents("12"), 1_200n);
  assert.equal(usdTextToCents("12.5"), 1_250n);
  assert.equal(usdTextToCents("12.50"), 1_250n);
  assert.equal(usdTextToCents(" 1.00 "), 100n);
  assert.equal(usdTextToCents("0.01"), 1n);
  assert.equal(usdTextToCents("007"), 700n);
  assert.equal(usdTextToCents("90071992547409.93"), 9_007_199_254_740_993n);
  const max = `${MAX_USD_CENTS / 100n}.${(MAX_USD_CENTS % 100n).toString().padStart(2, "0")}`;
  assert.equal(usdTextToCents(max), MAX_USD_CENTS);
  assert.equal(usdTextToCents(`${MAX_USD_CENTS / 100n + 1n}`), null);
  for (const bad of ["", " ", "1.", ".5", "1.234", "0.001", "-1", "+1", "1e2", "1,000", "1 000", "$1", "NaN", "Infinity", "１", "1".repeat(49), 12, null, undefined, {}]) {
    assert.equal(usdTextToCents(bad), null, String(bad));
    assert.equal(usdTextToUsdcUnits(bad), null, String(bad));
  }
  assert.equal(usdTextToUsdcUnits("1"), 10_000_000n);
  assert.equal(usdTextToUsdcUnits("0.01"), 100_000n);
  assert.equal(usdTextToUsdcUnits("12.34"), 123_400_000n);
  assert.equal(usdTextToUsdcUnits(max), MAX_USD_CENTS * 100_000n);
});

test("a typed amount of zero is refused: a USDC SAC transfer of 0 succeeds on chain and moves nothing", () => {
  for (const zero of ["0", "0.0", "0.00", "00", " 0 ", "000.00"]) {
    assert.equal(usdTextToCents(zero), null, zero);
    assert.equal(usdTextToUsdcUnits(zero), null, zero);
  }
  // The smallest typed amount is one cent.
  assert.equal(usdTextToCents("0.01"), 1n);
  assert.equal(usdTextToUsdcUnits("0.01"), 100_000n);
});

test("list amounts round toward zero to the cent (never more than moved), and below one cent read < $0.01, never $0.00", () => {
  assert.equal(formatUsdcList(0n), "$0.00");
  assert.equal(formatUsdcList(1n), "< $0.01");
  assert.equal(formatUsdcList(50_000n), "< $0.01");
  assert.equal(formatUsdcList(99_900n), "< $0.01");
  assert.equal(formatUsdcList(100_000n), "$0.01");
  assert.equal(formatUsdcList(149_999n), "$0.01");
  // 0.015 USDC received reads $0.01, never $0.02.
  assert.equal(formatUsdcList(150_000n), "$0.01");
  assert.equal(formatUsdcList(199_900n), "$0.01");
  assert.equal(formatUsdcList(200_000n), "$0.02");
  assert.equal(formatUsdcList(125_000_000n), "$12.50");
  assert.equal(formatUsdcList("125000000"), "$12.50");
  assert.equal(formatUsdcList(124_950_000n), "$12.49");
  assert.equal(formatUsdcList(124_949_999n), "$12.49");
  // $999.995 raised is not $1,000.00.
  assert.equal(formatUsdcList(9_999_950_000n), "$999.99");
  assert.equal(formatUsdcList(9_999_999_900n), "$999.99");
  assert.equal(formatUsdcList(10_000_000_000n), "$1,000.00");
  // A contract's rounding dust, up to 99 units: the organizer's $4.46 of 23 Dec 2026 came out as 4.4599999 and read $4.45.
  assert.equal(formatUsdcList(44_599_999n), "$4.46");
  assert.equal(formatUsdcList(24_999_999n), "$2.50");
  assert.equal(formatUsdcList(99_901n), "$0.01");
  // Otherwise never more than the units: the list figure in units is at most the amount.
  for (const amount of [100_000n, 150_000n, 124_999_900n, 9_999_950_000n, MAX_I128_UNITS]) {
    const cents = BigInt(formatUsdcList(amount).replace(/[$,]/g, "").replace(".", ""));
    assert.ok(cents * 100_000n <= amount, `${amount}`);
  }
  assert.equal(formatUsdcList(12_345_678_900_000n), "$1,234,567.89");
  assert.equal(formatUsdcList(900_719_925_474_099_300_000n), "$90,071,992,547,409.93");
  assert.equal(formatUsdcList(MAX_I128_UNITS), MAX_LIST);
});

test("the fees of a withdrawal add up to what it took, on screen", () => {
  // Cause v5-1, 23 Dec 2026: $33.87 taken read $31.50 + $0.33 + $0.33 + $1.69, two cents short.
  assert.equal(formatUsdcList(338_709_677n), "$33.87");
  assert.deepEqual([formatUsdcList(315_000_003n), ...formatUsdcFees(315_000_003n, [3_387_096n, 3_387_096n, 16_935_482n])], ["$31.50", "$0.34", "$0.34", "$1.69"]);
  assert.deepEqual(formatUsdcFees(465_000_000n, [5_000_000n, 5_000_000n, 25_000_000n]), ["$0.50", "$0.50", "$2.50"]);
  assert.deepEqual(formatUsdcFees(490_000n, [5_000n, 5_000n, 0n]), ["$0.01", "< $0.01", "$0.00"]);
});

test("available amounts are floored to the cent, so a limit never names more than is held", () => {
  assert.equal(formatUsdcAvailable(0n), "$0.00");
  assert.equal(formatUsdcAvailable(1n), "$0.00");
  assert.equal(formatUsdcAvailable(99_999n), "$0.00");
  assert.equal(formatUsdcAvailable(100_000n), "$0.01");
  assert.equal(formatUsdcAvailable(124_999_999n), "$12.49");
  assert.equal(formatUsdcAvailable(125_000_000n), "$12.50");
  assert.equal(formatUsdcAvailable("1234567899999999"), "$123,456,789.99");
  // A list and "available" both floor; they differ below a cent, where a list reads "< $0.01" for a real movement, and in
  // a contract's rounding dust, which a limit never rounds up: that cent could not be paid.
  assert.equal(formatUsdcList(199_999n), "$0.02");
  assert.equal(formatUsdcAvailable(199_999n), "$0.01");
  assert.equal(formatUsdcList(99_900n), "< $0.01");
  assert.equal(formatUsdcAvailable(99_999n), "$0.00");
  assert.equal(formatUsdcAvailable(MAX_I128_UNITS), MAX_LIST);
});

test("exact amounts keep every significant unit, at least two decimals and at most seven", () => {
  assert.equal(formatUsdcExact(0n), "$0.00");
  assert.equal(formatUsdcExact(1n), "$0.0000001");
  assert.equal(formatUsdcExact(30_000n), "$0.003");
  assert.equal(formatUsdcExact(100_000n), "$0.01");
  assert.equal(formatUsdcExact(10_000_000n), "$1.00");
  assert.equal(formatUsdcExact(125_000_000n), "$12.50");
  assert.equal(formatUsdcExact("123456789"), "$12.3456789");
  assert.equal(formatUsdcExact(1_234_567_890_000_000n), "$123,456,789.00");
  assert.equal(formatUsdcExact(MAX_I64_UNITS), "$922,337,203,685.4775807");
  assert.equal(formatUsdcExact(MAX_I128_UNITS), MAX_EXACT);
});

test("the secondary XLM line on lists has two decimals, half-up, and < 0.01 XLM below a hundredth", () => {
  assert.equal(formatXlmList(0n), "0.00 XLM");
  assert.equal(formatXlmList(1n), "< 0.01 XLM");
  assert.equal(formatXlmList(99_999n), "< 0.01 XLM");
  assert.equal(formatXlmList(100_000n), "0.01 XLM");
  assert.equal(formatXlmList(123_456_789n), "12.35 XLM");
  assert.equal(formatXlmList("123449999"), "12.34 XLM");
  assert.equal(formatXlmList(12_345_678_901n), "1,234.57 XLM");
});

const nowSeconds = 1_800_000_000;
function quote(usdc: Partial<Record<"usd" | "php" | "idr" | "vnd", number>>, status: "fresh" | "stale" = "fresh", age = 0): MarketPriceResult {
  const at = nowSeconds - age;
  return { status, source: "CoinGecko", fetchedAt: at, assets: {
    xlm: { prices: { usd: 0.25, php: 14.5, idr: 4_000, vnd: 6_375 }, updatedAt: at },
    usdc: { prices: { usd: 1, php: 58, idr: 16_000, vnd: 25_500, ...usdc }, updatedAt: at },
  } };
}
const nowMs = nowSeconds * 1000;
const intl = (locale: string, currency: string, decimals: number, value: string) => new Intl.NumberFormat(locale,
  { style: "currency", currency, minimumFractionDigits: decimals, maximumFractionDigits: decimals }).format(value as `${number}`);

test("local currency is an estimate through the USDC quote, always marked ≈, in that currency's decimals", () => {
  const prices = quote({});
  assert.equal(formatUsdcLocal(125_000_000n, prices, "tl", nowMs), `≈ ${intl("en-PH", "PHP", 2, "725.00")}`);
  assert.equal(formatUsdcLocal(125_000_000n, prices, "id", nowMs), `≈ ${intl("id-ID", "IDR", 0, "200000")}`);
  assert.equal(formatUsdcLocal(125_000_000n, prices, "vi", nowMs), `≈ ${intl("vi-VN", "VND", 0, "318750")}`);
  assert.match(formatUsdcLocal(125_000_000n, prices, "tl", nowMs)!, /^≈ ₱725\.00$/);
  // A stale quote (under five minutes) still gives an estimate; it is marked ≈ either way.
  assert.equal(formatUsdcLocal(10_000_000n, quote({}, "stale", 200), "tl", nowMs), `≈ ${intl("en-PH", "PHP", 2, "58.00")}`);
});

test("local estimates round half-up in bigint math from the quote's exact decimal spelling", () => {
  // $12.50 × 58.123 = 726.5375 → 726.54
  assert.equal(formatUsdcLocal(125_000_000n, quote({ php: 58.123 }), "tl", nowMs), `≈ ${intl("en-PH", "PHP", 2, "726.54")}`);
  // $12.50 × 25,412.6 = 317,657.5 → 317,658 (exactly half rounds up)
  assert.equal(formatUsdcLocal(125_000_000n, quote({ vnd: 25_412.6 }), "vi", nowMs), `≈ ${intl("vi-VN", "VND", 0, "317658")}`);
  // $12.50 × 15,999.96 = 199,999.5 → 200,000
  assert.equal(formatUsdcLocal(125_000_000n, quote({ idr: 15_999.96 }), "id", nowMs), `≈ ${intl("id-ID", "IDR", 0, "200000")}`);
  // Exponent spellings: 1e-7 PHP per USDC, and 1e21 VND per USDC.
  assert.equal(formatUsdcLocal(10_000_000n, quote({ php: 1e-7 }), "tl", nowMs), `≈ ${intl("en-PH", "PHP", 2, "0.00")}`);
  assert.equal(formatUsdcLocal(10_000_000n, quote({ vnd: 1e21 }), "vi", nowMs), `≈ ${intl("vi-VN", "VND", 0, "1000000000000000000000")}`);
  // One unit and zero.
  assert.equal(formatUsdcLocal(1n, quote({}), "id", nowMs), `≈ ${intl("id-ID", "IDR", 0, "0")}`);
  assert.equal(formatUsdcLocal(0n, quote({}), "tl", nowMs), `≈ ${intl("en-PH", "PHP", 2, "0.00")}`);
});

test("a huge local estimate keeps every digit (no float on the way to Intl)", () => {
  const formatted = formatUsdcLocal(MAX_I128_UNITS, quote({}), "vi", nowMs)!;
  const expected = (MAX_I128_UNITS * 25_500n * 2n + 10_000_000n) / (10_000_000n * 2n);
  assert.equal(formatted.replace(/\D/g, ""), expected.toString());
  assert.equal(formatted, `≈ ${intl("vi-VN", "VND", 0, expected.toString())}`);
});

test("English shows $ (exact), so it has no local estimate; an unavailable or old quote gives none either", () => {
  assert.equal(formatUsdcLocal(125_000_000n, quote({}), "en", nowMs), null);
  assert.equal(formatUsdcLocal(125_000_000n, { status: "unavailable", source: "CoinGecko", reason: "provider-unavailable" }, "tl", nowMs), null);
  assert.equal(formatUsdcLocal(125_000_000n, quote({}, "fresh", 301), "tl", nowMs), null);
  assert.equal(formatUsdcLocal(125_000_000n, quote({ php: 0 }), "tl", nowMs), null);
  assert.equal(formatUsdcLocal(125_000_000n, quote({ php: -1 }), "tl", nowMs), null);
  assert.equal(formatUsdcLocal(125_000_000n, quote({ php: Number.NaN }), "tl", nowMs), null);
  // Units are checked before anything else: a negative amount is refused even in English.
  assert.throws(() => formatUsdcLocal(-1n, quote({}), "en", nowMs), RangeError);
  assert.throws(() => formatUsdcLocal("1.5", quote({}), "tl", nowMs), RangeError);
});

test("the USDC money module runs on a bare checkout: its only runtime imports are package-free local modules", () => {
  const runtimeImports = (path: string) => [...readFileSync(new URL(path, import.meta.url), "utf8")
    .matchAll(/^import\s+(?!type\b)[^;]*?from\s+"([^"]+)"/gm)].map(match => match[1]);
  assert.deepEqual(runtimeImports("../lib/usdc-money.ts"), ["./format-stroops-display.ts", "./market-prices.ts"]);
  assert.deepEqual(runtimeImports("../lib/format-stroops-display.ts"), []);
  assert.deepEqual(runtimeImports("../lib/market-prices.ts"), []);
});

test("the USDC money modules are inventoried by the money-path guard", () => {
  const guard = readFileSync(new URL("./check-money-path.mjs", import.meta.url), "utf8");
  for (const path of ["lib/usdc-money.ts", "lib/usdc-spend-check.ts", "lib/usdc.ts"]) assert.ok(guard.includes(`"${path}"`), path);
});

test("a USDC amount in XLM (Home's XLM choice for a USDC wallet) is units × USDC/USD ÷ XLM/USD, half-up, in bigint math", () => {
  // $12.50 at $1.00 per USDC and $0.25 per XLM = 50 XLM; units and stroops share seven decimals.
  assert.equal(usdcUnitsToXlmStroopsEstimate(125_000_000n, quote({}), nowMs), 500_000_000n);
  // 100 USDC × 0.9998 ÷ 0.2 = 499.9 XLM.
  const home = quote({ usd: 0.9998 });
  if (home.status !== "unavailable") home.assets.xlm.prices.usd = 0.2;
  assert.equal(usdcUnitsToXlmStroopsEstimate("1000000000", home, nowMs), 4_999_000_000n);
  // 1 unit × 1 ÷ 0.3 = 3.33… stroops → 3; 2 units → 6.67 → 7 (half-up on the stroop).
  const third = quote({});
  if (third.status !== "unavailable") third.assets.xlm.prices.usd = 0.3;
  assert.equal(usdcUnitsToXlmStroopsEstimate(1n, third, nowMs), 3n);
  assert.equal(usdcUnitsToXlmStroopsEstimate(2n, third, nowMs), 7n);
  assert.equal(usdcUnitsToXlmStroopsEstimate(0n, quote({}), nowMs), 0n);
  // No estimate without both quotes, or from an old one; bad input throws like every typed bigint here.
  assert.equal(usdcUnitsToXlmStroopsEstimate(125_000_000n, { status: "unavailable", source: "CoinGecko", reason: "preview" }, nowMs), null);
  assert.equal(usdcUnitsToXlmStroopsEstimate(125_000_000n, quote({}, "fresh", 301), nowMs), null);
  assert.equal(usdcUnitsToXlmStroopsEstimate(125_000_000n, quote({ usd: 0 }), nowMs), null);
  assert.throws(() => usdcUnitsToXlmStroopsEstimate(-1n, quote({}), nowMs), RangeError);
});

test("XLM available (a USDC wallet's network-fee balance) is rounded toward zero to the hundredth, never up", () => {
  assert.equal(formatXlmAvailableAmount(0n), "0.00");
  assert.equal(formatXlmAvailableAmount(99_999n), "0.00");
  assert.equal(formatXlmAvailableAmount(9_950_000n), "0.99", "0.995 XLM");
  assert.equal(formatXlmAvailableAmount(9_999_999n), "0.99", "0.9999999 XLM stays under the 1 XLM line");
  assert.equal(formatXlmAvailableAmount(10_000_000n), "1.00");
  assert.equal(formatXlmAvailableAmount("99985050000"), "9,998.50", "9,998.505 XLM");
  assert.equal(formatXlmAvailableAmount(99_985_099_999n), "9,998.50");
  assert.throws(() => formatXlmAvailableAmount(-1n), RangeError);
});

// K10 (Ariq, 20 Dec 2026): Send typed in the reader's Currency. The local text is only how the amount is typed; it
// becomes whole USDC cents at the CoinGecko USDC quote (half-up, bigint), and Review locks those exact units.
test("a typed local amount becomes whole USDC cents at the USDC quote, half-up, in bigint math", () => {
  // Rp 200.000 at Rp 18.420,81 per USDC = 1,085.73… cents → $10.86 (board R2 K10).
  assert.equal(localTextToUsdcCents("200000", quote({ idr: 18_420.81 }), "id", nowMs), 1086n);
  assert.equal(usdCentsToUsdcUnits(1086n), 108_600_000n);
  // ₱580.25 at ₱58 = 1,000.43… cents → $10.00; 255.000 ₫ at 25.500 ₫ = exactly $10.00.
  assert.equal(localTextToUsdcCents("580.25", quote({}), "tl", nowMs), 1000n);
  assert.equal(localTextToUsdcCents("255000", quote({}), "vi", nowMs), 1000n);
  // Exactly half a cent rounds up: ₱0.29 at ₱58 = 0.5 cents → 1 cent.
  assert.equal(localTextToUsdcCents("0.29", quote({}), "tl", nowMs), 1n);
  assert.equal(localTextToUsdcCents("0.28", quote({}), "tl", nowMs), 0n);
  // A huge amount keeps every digit; one past an i128 in units is refused.
  assert.equal(localTextToUsdcCents("16000000000000000000000000", quote({}), "id", nowMs), 100_000_000_000_000_000_000_000n * 100n / 100n);
  assert.equal(localTextToUsdcCents("9".repeat(40), quote({ idr: 1e-7 }), "id", nowMs), null);
});

test("local text that is not an amount, English and an unusable quote give no cents; a locked rate must be fresh", () => {
  for (const text of ["", "0", "0.00", "1.5", "1,000", "1.000", "-5", "1e5", " ", "Rp 200000", "12.345"]) {
    assert.equal(localTextToUsdcCents(text, quote({}), text === "1.5" || text === "0.00" || text === "12.345" ? "id" : "vi", nowMs), null, text);
  }
  assert.equal(localTextToUsdcCents("12.345", quote({}), "tl", nowMs), null, "pesos keep two decimals at most");
  assert.equal(localTextToUsdcCents(200000, quote({}), "id", nowMs), null);
  assert.equal(localTextToUsdcCents("200000", quote({}), "en", nowMs), null);
  assert.equal(localTextToUsdcCents("200000", { status: "unavailable", source: "CoinGecko", reason: "provider-unavailable" }, "id", nowMs), null);
  assert.equal(localTextToUsdcCents("200000", quote({}, "fresh", 301), "id", nowMs), null);
  assert.equal(localTextToUsdcCents("200000", quote({ idr: 0 }), "id", nowMs), null);
  // A stale quote (under five minutes) still shows the ≈ USDC line, but cannot be the rate a review locks.
  assert.equal(localTextToUsdcCents("16000", quote({}, "stale", 200), "id", nowMs), 100n);
  assert.equal(localTextToUsdcCents("16000", quote({}, "stale", 200), "id", nowMs, true), null);
  assert.equal(localTextToUsdcCents("16000", quote({}), "id", nowMs, true), 100n);
});

test("the locked USDC amount is a plain bigint: a later rate changes the estimate, never the locked units", () => {
  const locked = usdCentsToUsdcUnits(localTextToUsdcCents("200000", quote({ idr: 18_420.81 }), "id", nowMs, true)!);
  const later = localTextToUsdcCents("200000", quote({ idr: 20_000 }), "id", nowMs, true);
  assert.equal(later, 1000n);
  assert.equal(locked, 108_600_000n);
  assert.equal(formatUsdcExact(locked), "$10.86");
});

test("USDC flips back to plain local text, and cents print as the dollar text Send's server reads", () => {
  // $10.86 × 18,420.81 = 200,049.99… → 200050 rupiah; $10.00 at ₱58 = 580.00.
  assert.equal(usdcUnitsToLocalText(108_600_000n, quote({ idr: 18_420.81 }), "id", nowMs), "200050");
  assert.equal(usdcUnitsToLocalText(100_000_000n, quote({}), "tl", nowMs), "580.00");
  assert.equal(usdcUnitsToLocalText(100_000_000n, quote({}), "en", nowMs), null);
  assert.equal(usdCentsToText(1086n), "10.86");
  assert.equal(usdCentsToText(1000n), "10.00");
  assert.equal(usdCentsToText(5n), "0.05");
  assert.throws(() => usdCentsToText(-1n), RangeError);
});
