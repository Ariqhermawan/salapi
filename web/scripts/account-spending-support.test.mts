import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import ts from "typescript";
import React from "react";
import * as jsx from "react/jsx-runtime";
import { renderToStaticMarkup } from "react-dom/server";
import { StrKey } from "@stellar/stellar-sdk";
import { AuthSessionMissingError, isAuthSessionMissingError } from "@supabase/supabase-js";
import * as money from "../lib/money.ts";
import { formatStroops } from "../lib/format-stroops.ts";
import { formatXlmDisplay } from "../lib/format-stroops-display.ts";
import { formatMarketValue, validateMarketPrices, type MarketPriceResult } from "../lib/market-prices.ts";
import * as support from "../lib/campaign-support.ts";
import type { AvailableBalance } from "../lib/available-balance.ts";
import type { Locale } from "../lib/i18n/config.ts";
import * as usdcMoney from "../lib/usdc-money.ts";
import * as usdcSpend from "../lib/usdc-spend-check.ts";
import { moneyFlowStub } from "./instant-taps-stubs.mts";

/** AvailableWalletBalance's USDC mode (USDC Send) reads the same response's Circle USDC line and prints exact dollars. */
const usdcBalanceModules = { "@/lib/usdc-money": usdcMoney, "@/lib/usdc-spend-check": usdcSpend, "@/components/XlmDisplayProvider": { useXlmDollarsOnly: () => false } };

const ownerId = "00000000-0000-4000-8000-000000000001";
const address = StrKey.encodeEd25519PublicKey(Buffer.alloc(32, 7));
function marketQuote(price: number, status: "fresh" | "stale" = "fresh"): MarketPriceResult {
  const timestamp = Math.floor(Date.now() / 1000);
  return { status, source: "CoinGecko", fetchedAt: timestamp, assets: {
    xlm: { prices: { usd: price, php: price * 58, idr: price * 16000, vnd: price * 25500 }, updatedAt: timestamp },
    usdc: { prices: { usd: 1, php: 58, idr: 16000, vnd: 25500 }, updatedAt: timestamp },
  } };
}
function load<T>(path: string, dependencies: Record<string, unknown>, extra: Record<string, unknown> = {}) {
  const exports = {} as T;
  const code = ts.transpileModule(readFileSync(new URL(path, import.meta.url), "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true },
  }).outputText;
  runInNewContext(code, { exports, Date, URL, BigInt, AbortSignal, setTimeout, clearTimeout,
    require(name: string) { if (name === "server-only") return {}; assert.ok(name in dependencies, `Unexpected ${name}`); return dependencies[name]; }, ...extra });
  return exports;
}
const balanceModule = load<{ availableBalanceFromHorizon(a: unknown, l: unknown, w: string): AvailableBalance | null }>("../lib/available-balance.ts", { "./money": money });
const account = (extra = {}) => ({ account_id: address, subentry_count: 0, num_sponsoring: 0, num_sponsored: 0,
  balances: [{ asset_type: "native", balance: "100.1234567", selling_liabilities: "0.0000000" }], ...extra });
const ledger = { base_reserve_in_stroops: 5_000_000 };
test("available XLM subtracts the live ledger reserve, with exact seven-decimal integers", () => {
  const result = balanceModule.availableBalanceFromHorizon(account(), ledger, address)!;
  assert.equal(result.nativeStroops, "1001234567"); assert.equal(result.reserveStroops, "10000000"); assert.equal(result.availableStroops, "991234567");
});
test("sponsorship and selling liabilities reduce available balance separately", () => {
  const a = account({ subentry_count: 3, num_sponsoring: 2, num_sponsored: 1,
    balances: [{ asset_type: "native", balance: "10.0000000", selling_liabilities: "2.1234567" }] });
  const result = balanceModule.availableBalanceFromHorizon(a, ledger, address)!;
  assert.equal(result.reserveStroops, "30000000"); assert.equal(result.liabilitiesStroops, "21234567"); assert.equal(result.availableStroops, "48765433");
});
test("fully sponsored and low accounts clamp to zero without inventing usable money", () => {
  assert.equal(balanceModule.availableBalanceFromHorizon(account({ num_sponsored: 2 }), ledger, address)?.reserveStroops, "0");
  assert.equal(balanceModule.availableBalanceFromHorizon(account({ balances: [{ asset_type: "native", balance: "0.1", selling_liabilities: "0" }] }), ledger, address)?.availableStroops, "0");
});
for (const invalid of [null, account({ account_id: "other" }), account({ subentry_count: -1 }), account({ num_sponsored: 3 }),
  account({ balances: [] }), account({ balances: [{ asset_type: "native", balance: "1e3", selling_liabilities: "0" }] }),
  account({ balances: [{ asset_type: "native", balance: "10", selling_liabilities: "" }] }), account({ num_sponsoring: 1.5 })]) {
  test(`malformed Horizon account cannot become a usable balance: ${JSON.stringify(invalid)}`, () => assert.equal(balanceModule.availableBalanceFromHorizon(invalid, ledger, address), null));
}
test("invalid ledger reserve fails closed instead of assuming today's 0.5 XLM", () => {
  for (const l of [null, {}, { base_reserve_in_stroops: "5000000" }, { base_reserve_in_stroops: 0 }]) assert.equal(balanceModule.availableBalanceFromHorizon(account(), l, address), null);
});

function ownerHarness(options: { user?: { id: string; is_anonymous?: boolean } | null; authError?: unknown; authThrows?: boolean; row?: unknown; dbError?: unknown } = {}) {
  const calls = { db: 0, columns: "", owner: "" };
  const query = { select(c: string) { calls.columns = c; return query; }, eq(c: string, id: string) { assert.equal(c, "user_id"); calls.owner = id; return query; }, abortSignal() { return query; }, async maybeSingle() { return { data: options.row === undefined ? { public_key: address } : options.row, error: options.dbError }; } };
  const api = load<{ readAccountWallet(): Promise<Record<string, unknown>> }>("../lib/server/accountWallet.ts", {
    "@supabase/supabase-js": { isAuthSessionMissingError }, "@stellar/stellar-sdk": { StrKey },
    "@/lib/local-preview": { isLocalPreview: false }, "@/lib/supabase/env": { supabaseConfigured: () => true, supabaseAdminConfigured: () => true },
    "@/lib/supabase/server": { createSupabaseServer: async () => ({ auth: { async getUser() { if (options.authThrows) throw Error("Unavailable"); return { data: { user: options.user === undefined ? { id: ownerId, is_anonymous: false } : options.user }, error: options.authError }; } } }) },
    "@/lib/supabase/admin": { createSupabaseAdmin: () => ({ from(table: string) { assert.equal(table, "wallets"); calls.db++; return query; } }) },
  });
  return { ...api, calls };
}
test("spending/support owner read selects only public key and custody, and never decrypts, creates or funds a wallet", async () => {
  const h = ownerHarness(), r = await h.readAccountWallet();
  assert.equal(r.ok, true); assert.equal(r.ownerId, ownerId); assert.equal(r.address, address); assert.equal(h.calls.columns, "public_key, custody"); assert.equal(h.calls.owner, ownerId);
  // Only a wallet that has moved to a passkey says so (lib/server/confirmationIntent.ts reads it before every review).
  assert.equal("passkey" in r, false);
  assert.equal("passkey" in await ownerHarness({ row: { public_key: address, custody: "server" } }).readAccountWallet(), false);
  assert.equal((await ownerHarness({ row: { public_key: address, custody: "turnkey" } }).readAccountWallet()).passkey, true);
});
for (const options of [{ user: null }, { user: null, authError: new AuthSessionMissingError() }, { authError: {} }, { authThrows: true }, { user: { id: ownerId, is_anonymous: true } }, { user: { id: "invalid", is_anonymous: false } }]) {
  test(`unverified auth cannot access private wallet data: ${JSON.stringify(options)}`, async () => { const h = ownerHarness(options); assert.equal((await h.readAccountWallet()).ok, false); assert.equal(h.calls.db, 0); });
}
test("missing wallet and DB outage stay distinct from an available zero wallet", async () => {
  assert.equal((await ownerHarness({ row: null }).readAccountWallet()).code, "no_wallet");
  assert.equal((await ownerHarness({ dbError: {} }).readAccountWallet()).code, "unavailable");
});

test("personal badge reads confirmed D4 contributions for the server owner's wallet with bounded concurrency", async () => {
  let active = 0, max = 0;
  const targets: string[] = [];
  const api = load<{ readCampaignSupport(ids: unknown): Promise<support.CampaignSupportResult> }>("../lib/server/campaignSupport.ts", {
    "./accountWallet": { readAccountWallet: async () => ({ ok: true, ownerId, address }) },
    "@/lib/campaign-support": support, "@/lib/circles/testnet": { circleTestnetSlugs: () => null }, "./circlesTestnet": { readCircleDiscoveryMappings: async () => [] },
    "./stellar": { CONTRACTS: { tokenXlmSac: "native" }, donationCampaignId: () => "d4", sc: { u64: (v: bigint) => v, addr: (v: string) => v },
      async readContract(_c: string, method: string, args: unknown[]) {
        if (method === "version") return 4; if (method === "token") return "native";
        assert.equal(method, "contribution"); assert.equal(args[1], address); targets.push(String(args[0])); active++; max = Math.max(max, active); await Promise.resolve(); active--;
        if (args[0] === 4n) throw Error("Provider outage");
        return { amount: args[0] === 3n ? 0n : 100n, refunded: args[0] === 2n };
      } },
  });
  const result = await api.readCampaignSupport("1,2,3,4,5,6");
  assert.equal(result.ownerId, ownerId); assert.ok(max <= 4); assert.equal(targets.length, 6);
  assert.equal(result.contributions["1"].status, "donated"); assert.equal(result.contributions["2"].status, "refunded");
  assert.equal(result.contributions["3"].status, "none"); assert.equal(result.contributions["4"].status, "unavailable");
});
for (const input of [null, "", "0", "1,1", "01", "-1", "1e2", "18446744073709551616", Array.from({ length: 41 }, (_, i) => i + 1).join(",")]) {
  test(`personal support rejects malformed/unbounded campaign IDs: ${String(input)}`, () => assert.equal(support.campaignSupportIds(input), null));
}
test("badge validation cannot label zero/pending/malformed results as donated", () => {
  for (const c of [{ amount: "0", status: "donated" }, { amount: "1", status: "pending" }, { amount: "1e3", status: "donated" }])
    assert.equal(support.validCampaignSupport({ ok: true, ownerId, contributions: { "1": c } }), false);
});
test("actual badge is visible only for confirmed donations/refunds, in all four locales", () => {
  for (const locale of ["en", "id", "tl", "vi"]) {
    const component = load<{ default: React.FC<{ support?: support.CampaignSupport }> }>("../components/CampaignDonationBadge.tsx", {
      "react/jsx-runtime": jsx, "@/components/I18nProvider": { useT: () => ({ locale }) }, "./CampaignDonationBadge.module.css": { default: {} },
    }).default;
    for (const status of ["donated", "refunded", "none", "unavailable"] as const) {
      const html = renderToStaticMarkup(React.createElement(component, { support: { amount: "100", status } }));
      assert.equal(html.includes('data-testid="campaign-donated-badge"'), status === "donated" || status === "refunded");
    }
  }
});
test("actual balance component shows exact XLM, reserve and over-limit warning, never a fake fiat available amount", () => {
  const balance = balanceModule.availableBalanceFromHorizon(account(), ledger, address)!;
  const component = load<{ default: React.FC<{ amountStroops: bigint }> }>("../components/AvailableWalletBalance.tsx", {
    "react/jsx-runtime": jsx, "@/components/I18nProvider": { useT: () => ({ locale: "id" }) },
    "@/lib/ui/useOwnedAccountRead": { useOwnedAccountRead: () => ({ status: "ready", value: { ok: true, ownerId, balance } }) },
    "@/lib/format-stroops": { formatStroops }, "@/lib/format-stroops-display": { formatXlmDisplay }, react: React, "@/lib/market-prices": { formatMarketValue, validateMarketPrices }, "@/lib/local-preview": { isLocalPreview: false }, "./AvailableWalletBalance.module.css": { default: {} }, "@/components/ui/MoneyFlow": moneyFlowStub, ...usdcBalanceModules,
  }).default;
  const html = renderToStaticMarkup(React.createElement(component, { amountStroops: 1_000_000_000n }));
  assert.match(html, /Saldo tersedia/); assert.match(html, /99.1234567/); assert.match(html, /Cadangan jaringan/); assert.match(html, /melebihi XLM/); assert.doesNotMatch(html, /USD|\$/);
});

function balanceUi(options: { locale?: Locale; status?: "ready" | "loading" | "unavailable" | "guest"; balance?: AvailableBalance | null; marketPrices?: MarketPriceResult; showUsdEstimate?: boolean; sendForm?: boolean; dollarsOnly?: boolean } = {}) {
  const status = options.status ?? "ready", balance = options.balance === undefined
    ? balanceModule.availableBalanceFromHorizon(account(), ledger, address)! : options.balance;
  let refreshes = 0;
  const component = load<{ default: React.FC<{ amountStroops?: bigint | null; compact?: boolean; detailsOpen?: boolean; marketPrices?: MarketPriceResult; showUsdEstimate?: boolean; sendForm?: boolean }> }>("../components/AvailableWalletBalance.tsx", {
    "react/jsx-runtime": jsx, "@/components/I18nProvider": { useT: () => ({ locale: options.locale ?? "en" }) },
    "@/lib/ui/useOwnedAccountRead": { useOwnedAccountRead: () => ({ status, value: balance ? { ok: true, ownerId, balance } : null, refresh: () => { refreshes++; } }) },
    "@/lib/format-stroops": { formatStroops }, "@/lib/format-stroops-display": { formatXlmDisplay }, react: React, "@/lib/market-prices": { formatMarketValue, validateMarketPrices }, "@/lib/local-preview": { isLocalPreview: false }, "./AvailableWalletBalance.module.css": { default: {} }, "@/components/ui/MoneyFlow": moneyFlowStub, ...usdcBalanceModules,
    "@/components/XlmDisplayProvider": { useXlmDollarsOnly: () => options.dollarsOnly === true },
  }).default;
  return { component, refreshes: () => refreshes, html: (compact = false, amountStroops: bigint | null = null, detailsOpen = false) => renderToStaticMarkup(React.createElement(component, { compact, amountStroops, detailsOpen, marketPrices: options.marketPrices, showUsdEstimate: options.showUsdEstimate, sendForm: options.sendForm })) };
}

test("Send balance follows the USD prototype only while the validated XLM quote is fresh", () => {
  const fresh = balanceUi({ marketPrices: marketQuote(.2), showUsdEstimate: true, sendForm: true }).html();
  assert.match(fresh, /Available \$19\.82/); assert.match(fresh, /99\.1234567/); assert.match(fresh, /Network reserve: 1 XLM/);
  assert.match(fresh, /Testnet XLM, after reserve and liabilities\. Leave room for network fees\./);
  const stale = balanceUi({ marketPrices: marketQuote(.2, "stale"), showUsdEstimate: true, sendForm: true }).html();
  assert.match(stale, /Available balance/); assert.match(stale, /99\.1234567/); assert.match(stale, /Network reserve: 1 XLM/);
  assert.match(stale, /Testnet XLM, after reserve and liabilities\. Leave room for network fees\./);
  assert.doesNotMatch(stale, /Available \$19\.82/);
});

test("Send's estimate of the amount in XLM is a browse figure with two decimals, never seven", () => {
  const html = balanceUi({ marketPrices: marketQuote(.2), showUsdEstimate: true, sendForm: true }).html(false, 76_923_077n);
  assert.match(html, /≈ 7\.69 XLM/); assert.doesNotMatch(html, /≈ 7\.6923077/);
});

test("a viewer whose money is USDC sees no plain XLM balance card at all, not even a network fee balance (owner decision, 7 Dec 2026)", () => {
  assert.equal(balanceUi({ dollarsOnly: true, marketPrices: marketQuote(.2), showUsdEstimate: true }).html(false, null, true), "");
  for (const locale of ["id", "tl", "vi"] as const) assert.equal(balanceUi({ dollarsOnly: true, locale }).html(), "", locale);
  // A form that checks an XLM amount against the balance keeps its exact figures, and a viewer on XLM reads as before.
  assert.match(balanceUi({ dollarsOnly: true }).html(false, 1_000_000_000n), /Available balance[\s\S]*exceeds your available XLM/);
  assert.match(balanceUi().html(), /Available balance/); assert.doesNotMatch(balanceUi().html(), /Network fee balance/);
});

test("expanded wallet balance keeps the real network reserve visible for payment review", () => {
  const html = balanceUi().html(false, null, true);
  assert.match(html, /<details open="">/);
  assert.match(html, /Network reserve: 1 XLM/);
});

for (const [locale, longNote, compactNote] of [
  ["en", "Testnet XLM, after reserve and liabilities. Leave room for network fees.", "After reserve and liabilities. Network fees extra."],
  ["id", "XLM Testnet, setelah dikurangi cadangan dan kewajiban. Sisakan sedikit untuk biaya jaringan.", "Setelah cadangan dan kewajiban. Biaya jaringan terpisah."],
  ["tl", "Testnet XLM, bawas na ang reserve at liabilities. Magtira para sa network fees.", "Bawas na ang reserve at liabilities. Hiwalay ang network fees."],
  ["vi", "XLM Testnet, đã trừ dự trữ và các khoản đang giữ. Nhớ chừa lại một ít cho phí mạng.", "Đã trừ dự trữ và các khoản đang giữ. Phí mạng tính riêng."],
] as const) test(`${locale}: compact wallet balance shortens only its note and keeps exact available XLM`, () => {
  const h = balanceUi({ locale }), normal = h.html(), compact = h.html(true);
  assert.ok(normal.includes(longNote)); assert.ok(!normal.includes(compactNote));
  assert.ok(compact.includes(compactNote)); assert.ok(!compact.includes(longNote));
  for (const html of [normal, compact]) { assert.match(html, /99\.1234567/); assert.match(html, /<small>XLM<\/small>/); assert.doesNotMatch(html, /USD|\$/); }
  assert.match(normal, /<details>/); assert.doesNotMatch(compact, /<details>/);
  assert.equal(h.refreshes(), 0, "Changing density must not refresh or mutate the wallet");
});

for (const compact of [false, true]) test(`${compact ? "compact" : "default"} wallet balance retains exact over-limit alert boundary`, () => {
  const h = balanceUi();
  for (const amount of [null, 0n, 991_234_567n]) assert.doesNotMatch(h.html(compact, amount), /role="alert"/);
  const html = h.html(compact, 991_234_568n);
  assert.match(html, /<p[^>]*role="alert">This amount exceeds your available XLM\.<\/p>/);
  assert.match(html, /99\.1234567/); assert.equal(h.refreshes(), 0);
});

for (const compact of [false, true]) for (const status of ["loading", "unavailable"] as const) test(`${compact ? "compact" : "default"} ${status} balance never invents usable XLM or hides read status`, () => {
  const h = balanceUi({ status, balance: null }), html = h.html(compact, 100_000_000n);
  assert.match(html, status === "loading" ? /role="status">Checking your wallet…/ : /role="status">Balance unavailable/);
  assert.match(html, /aria-label="Refresh balance"/);
  assert.equal(html.includes('disabled=""'), status === "loading");
  assert.doesNotMatch(html, /<strong>|<small>XLM<\/small>|role="alert"|After reserve|Leave room|<details>/);
  assert.equal(h.refreshes(), 0);
});

for (const compact of [false, true]) test(`${compact ? "compact" : "default"} guest balance remains absent`, () => {
  const h = balanceUi({ status: "guest", balance: null }); assert.equal(h.html(compact), ""); assert.equal(h.refreshes(), 0);
});

test("private display routes are cookie-scoped, no-store, and expose no user selector", () => {
  for (const path of ["spending", "campaign-support"]) {
    const code = readFileSync(new URL(`../app/api/account/${path}/route.ts`, import.meta.url), "utf8");
    assert.match(code, /private, no-store/); assert.match(code, /Vary: "Cookie"/); assert.doesNotMatch(code, /query.get\("(?:owner|address|wallet|user)/);
  }
});

// USDC Send (DESIGN.md §2 PR-11): the same read's Circle USDC line, in exact dollars; the XLM callers keep the default.
function usdcBalanceUi(options: { locale?: Locale; status?: "ready" | "loading" | "unavailable" | "guest"; usdc?: unknown } = {}) {
  const status = options.status ?? "ready", balance = balanceModule.availableBalanceFromHorizon(account(), ledger, address)!;
  const value = status === "ready" ? { ok: true, ownerId, balance, ...(options.usdc === undefined ? {} : { usdc: options.usdc }) } : null;
  const modules = (react: unknown) => ({
    "react/jsx-runtime": jsx, "@/components/I18nProvider": { useT: () => ({ locale: options.locale ?? "en" }) },
    "@/lib/ui/useOwnedAccountRead": { useOwnedAccountRead: () => ({ status, value, refresh() {} }) },
    "@/lib/format-stroops": { formatStroops }, "@/lib/format-stroops-display": { formatXlmDisplay }, react, "@/lib/market-prices": { formatMarketValue, validateMarketPrices },
    "@/lib/local-preview": { isLocalPreview: false }, "./AvailableWalletBalance.module.css": { default: {} }, "@/components/ui/MoneyFlow": moneyFlowStub, ...usdcBalanceModules,
  });
  type Props = { asset?: "XLM" | "USDC"; headless?: boolean; onUsdc?: (usdc: unknown) => void; onBalance?: (balance: unknown) => void };
  const component = load<{ default: React.FC<Props> }>("../components/AvailableWalletBalance.tsx", modules(React)).default;
  // Effects run at once here, so the reported lines can be read without a browser.
  const eager = load<{ default: (props: Props) => unknown }>("../components/AvailableWalletBalance.tsx", modules({ useEffect: (effect: () => void) => effect() })).default;
  return { html: (props: Props = { asset: "USDC" }) => renderToStaticMarkup(React.createElement(component, props)), eager };
}

test("USDC mode shows the USDC available as exact dollars, floored to the cent, and names no XLM", () => {
  const html = usdcBalanceUi({ usdc: { trustline: true, authorized: true, availableUnits: "123456789" } }).html();
  assert.match(html, /data-balance-asset="USDC"/); assert.match(html, /Available balance/); assert.match(html, /\$12\.34/);
  assert.match(html, /Testnet USDC you can send\./);
  assert.doesNotMatch(html, /99\.1234567|Network reserve|XLM/);
  for (const [locale, note] of [["id", "USDC Testnet yang bisa kamu kirim."], ["tl", "Testnet USDC na maipapadala mo."],
    ["vi", "USDC Testnet bạn có thể gửi."]] as const) {
    const localized = usdcBalanceUi({ locale, usdc: { trustline: true, authorized: true, availableUnits: "1" } }).html();
    assert.ok(localized.includes(note), locale); assert.doesNotMatch(localized, /XLM/, locale);
  }
  // A line that could not be read is "unavailable", never $0.00 or "no trustline"; a guest sees nothing.
  assert.match(usdcBalanceUi().html(), /Balance unavailable/); assert.doesNotMatch(usdcBalanceUi().html(), /\$0\.00/);
  assert.match(usdcBalanceUi({ status: "loading" }).html(), /Checking your wallet…/);
  assert.equal(usdcBalanceUi({ status: "guest" }).html(), "");
  // Without `asset`, the same read renders the XLM balance exactly as before.
  assert.match(usdcBalanceUi({ usdc: { trustline: true, authorized: true, availableUnits: "1" } }).html({}), /99\.1234567/);
});

test("USDC mode reports the parsed USDC line (or null) beside the XLM balance; the XLM default never reports one", () => {
  const seen: unknown[] = [];
  const ui = usdcBalanceUi({ usdc: { trustline: true, authorized: true, availableUnits: "50000000" } });
  assert.equal(ui.eager({ headless: true, asset: "USDC", onUsdc: usdc => seen.push(JSON.parse(JSON.stringify(usdc))) }), null);
  assert.deepEqual(seen, [{ trustline: true, authorized: true, availableUnits: "50000000" }]);
  // A malformed line fails closed to null, so the screen says "could not be confirmed".
  const malformed: unknown[] = [];
  usdcBalanceUi({ usdc: { trustline: false, authorized: true, availableUnits: "5" } }).eager({ headless: true, asset: "USDC", onUsdc: usdc => malformed.push(usdc) });
  assert.deepEqual(malformed, [null]);
  const xlm: unknown[] = [];
  ui.eager({ headless: true, onUsdc: usdc => xlm.push(usdc) });
  assert.deepEqual(xlm, []);
});
