import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import React from "react";
import * as jsxRuntime from "react/jsx-runtime";
import { renderToStaticMarkup } from "react-dom/server";
import ts from "typescript";
import * as walletActivity from "../lib/wallet-activity.ts";
import * as walletActivityCopy from "../lib/i18n/wallet-activity.ts";
import * as receiptCopy from "../lib/i18n/activity-receipts.ts";
import * as moneyCopy from "../lib/i18n/revamp-money.ts";
import * as activityReceipt from "../lib/activity-receipt.ts";
import * as transferShare from "../lib/transfer-share.ts";
import * as causeView from "../lib/cause-v2-view.ts";
import * as causeCopy from "../lib/i18n/cause-v42.ts";
import type { WalletActivityItem } from "../lib/wallet-activity.ts";
import { appRequire } from "./app-require.ts";

// The app adds the year to a date from another year, so these 2026 dates read longer from 2027 on.
const yearIn = (timeZone: string) => new Intl.DateTimeFormat("en", { timeZone, year: "numeric" }).format(new Date()) === "2026" ? "" : " 2026,";

// Renders the actual receipt page (TransferActivityDetail) with real React SSR. Market prices, the
// poster canvas and the phone-layer portal are isolated; no network, auth or chain call is reachable.
const source = ts.transpileModule(readFileSync(new URL("../components/screens/TransferActivityDetail.tsx", import.meta.url), "utf8"),
  { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX } }).outputText;
const address = "GDWYDMY2WDL4MCKMYQ6CWZJP526K6YHLRK3EG6IF2IJTX3EHZU3RRB72";
const counterparty = "GCBKRBBNTQ2YA7U7SOC2NTZCCACFIIQCLKKO2FJYL5WJP5QVYH6UNDHL";
const contract = `C${"D".repeat(55)}`;
// The real donation-cover rule (lib/vault-campaign-cover.ts) with an empty Circles catalog.
const coverRule = {} as { donationRowCover(context: unknown): string | null };
runInNewContext(ts.transpileModule(readFileSync(new URL("../lib/vault-campaign-cover.ts", import.meta.url), "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText,
  { exports: coverRule, URL, require(name: string) { assert.equal(name, "./circles/seed"); return { SEED_CIRCLES: [] }; } });

type Prices = { status: "unavailable"; source: "CoinGecko"; reason: string } | { status: "fresh"; source: "CoinGecko"; fetchedAt: number;
  assets: { xlm: { updatedAt: number; prices: Record<string, number> }; usdc: { updatedAt: number; prices: Record<string, number> } } };
function render(receipt: WalletActivityItem | null, options: { unavailable?: boolean; locale?: "en" | "tl" | "id" | "vi"; identities?: walletActivity.WalletActivityIdentity[]; share?: (props: Record<string, unknown>) => void; info?: (props: Record<string, unknown>) => void; ownPhoto?: string | null; prices?: Prices; timeZone?: string; web?: boolean; tip?: walletActivity.GiftTip | null; onDone?: () => void } = {}) {
  const exports = {} as { default: React.ComponentType<Record<string, unknown>> };
  runInNewContext(source, { exports, URL, URLSearchParams, Intl, require(name: string) {
    if (name === "react") return React;
    if (name === "react/jsx-runtime") return jsxRuntime;
    if (name === "react-dom") return { createPortal: () => null };
    if (name === "@remixicon/react") return new Proxy({}, { get: (_, icon) => () => React.createElement("svg", { "data-icon": String(icon) }) });
    if (name === "next/link") return { default: (props: { href: string; children: React.ReactNode; className?: string; "data-cover"?: string }) => React.createElement("a", { href: props.href, className: props.className, "data-cover": props["data-cover"] }, props.children) };
    if (name === "@/components/AccountAvatar") return { default: (props: { name: string; photoUrl?: string | null }) => React.createElement("span", { "data-avatar": props.name, "data-photo": props.photoUrl ?? undefined }) };
    if (name === "@/components/ui/PersonLink") return { default: ({ handle }: { handle?: string | null }) => handle ? React.createElement("a", { "data-person": handle }) : null };
    if (name === "@/components/WebView") return { useWebLayoutShown: () => options.web ?? false };
    if (name === "@/components/I18nProvider") return { useT: () => ({ locale: options.locale ?? "en" }) };
    if (name === "@/components/MarketPricesProvider") return { useMarketPrices: () => ({ prices: options.prices ?? { status: "unavailable", source: "CoinGecko", reason: "provider-unavailable" } }) };
    if (name === "@/components/ui/VaultGift") return { VaultGiftShareSheet: () => null };
    if (name === "@/lib/ui/useGoBack") return { useGoBack: () => () => {} };
    if (name === "@/lib/i18n/wallet-activity") return walletActivityCopy;
    if (name === "@/lib/i18n/activity-receipts") return receiptCopy;
    if (name === "@/lib/i18n/revamp-money") return moneyCopy;
    if (name === "@/lib/activity-receipt") return activityReceipt;
    if (name === "@/lib/donation-gift-poster") return { drawDonationGiftPoster: async () => null };
    if (name === "@/lib/vault-campaign-cover") return { vaultCircleCover: () => null, donationRowCover: coverRule.donationRowCover };
    if (name === "@/components/ui/MediaImg") return { default: (props: { src: string; className?: string; loading?: string; sizes: string }) => React.createElement("img", { "data-media": "", src: props.src, className: props.className, loading: props.loading, sizes: props.sizes }) };
    if (name === "@/lib/wallet-activity") return walletActivity;
    if (name === "@/lib/transfer-share") return transferShare;
    if (name === "@/lib/cause-v2-view") return causeView;
    if (name === "@/lib/i18n/cause-v42") return causeCopy;
    // Review's info sheets (DonorFeeInfo), shown by the gift's info buttons: recorded, not drawn.
    if (name === "@/components/cause/DonorFeeInfo") return { default: (props: Record<string, unknown>) => { options.info?.(props); return null; } };
    if (name === "./ReceiptMissing") return { default: (props: { unavailable?: boolean }) => React.createElement("section", { "data-receipt-state": props.unavailable ? "unavailable" : "missing" }) };
    if (name === "./ReceiptPosterSheet") return { default: () => null };
    if (name === "@/components/wallet/TransferShareSheet") return { default: (props: Record<string, unknown>) => { options.share?.(props); return null; } };
    if (name === "./AccountKit") return { useToast: () => [null, () => {}] };
    if (name === "@/lib/ui/useOwnAccountPhoto") return { useReceiptPhotos: (ids: walletActivity.WalletActivityIdentity[], own: string | null, other: string | null) => ({
      self: ids.find(identity => identity.address === own)?.photoUrl ?? options.ownPhoto ?? null,
      other: ids.find(identity => identity.address === other)?.photoUrl ?? null }) };
    if (name.endsWith(".module.css")) return { default: new Proxy({}, { get: (_, key) => key }) };
    throw Error(`Unexpected receipt dependency ${name}`);
  } });
  return renderToStaticMarkup(React.createElement(exports.default, { receipt, address, identities: options.identities ?? [], unavailable: options.unavailable ?? false, timeZone: options.timeZone, tip: options.tip, onDone: options.onDone }));
}

const base = (overrides: Partial<WalletActivityItem> = {}): WalletActivityItem => ({
  id: "25791987282128897:sac-0", hash: "a".repeat(64), createdAt: "2026-11-28T09:41:00Z", direction: "sent", amountStroops: "100000000",
  counterparty: contract, kind: "soroban-transfer", asset: walletActivity.XLM_ACTIVITY_ASSET, fee: { status: "unavailable" }, ...overrides,
});
const text = (html: string) => html.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");

test("a Cause v2 donation is a full Donation receipt with the contract's exact fee split and its cause link", () => {
  const html = render(base({ context: { type: "campaign-donation", contractId: contract, referenceId: "4", title: "Clean water for Barangay 7", causeVersion: 2, organizerFeeBps: 500 } }));
  const words = text(html);
  assert.match(html, /data-receipt-kind="donation"/);
  assert.match(words, /<?Donation/);
  // Owner decision (9 Dec 2026): Review's cards, each part with its share of the gift under it; no Total (the top
  // amount is the gift), and the cause's own "To" row opens it.
  assert.match(words, /From Your wallet To Clean water for Barangay 7 Organizer fee 0\.5 XLM 5% Salapi Platform fee 0\.2 XLM 2% Cause receives 9\.3 XLM 93%/);
  assert.match(html, /data-receipt-split="cause"/);
  assert.doesNotMatch(words, /Total|View cause/);
  assert.match(html, /<a href="\/cause\/v2-4" class="row line causeLink">/);
  assert.match(html, /<img src="\/salapi-mark-prototype\.svg"/, "Salapi's mark, as on Review");
  assert.doesNotMatch(html, /tile-vault|disaster/i);
  assert.match(words, /View on Stellar/);
  assert.match(html, /href="https:\/\/stellar\.expert\/explorer\/testnet\/tx\/a{64}"/);
  assert.doesNotMatch(words, /Stellar contract|Sent/);
  // Owner decisions (9-10 Dec 2026): mockup R3 on Home's balance card (Testnet, the animated check, the Stellar mark),
  // an arrow from From to To, and Review's info button on every part of the split, opening Review's own sheets.
  assert.ok(html.includes('<section class="hero" aria-label="Amount"><div class="heroTop"><span class="testnet">Testnet</span><span class="badge" aria-hidden="true">'));
  assert.ok(html.includes('<span class="stellarMark" role="img" aria-label="Stellar"></span>'));
  assert.doesNotMatch(html, /data-receipt-asset/, "an XLM gift's unit is in its amount");
  assert.ok(html.includes('</section><span class="routeArrow" aria-hidden="true">'), "the arrow sits between From and To");
  assert.deepEqual([...html.matchAll(/aria-label="([^"]+)" aria-haspopup="dialog"/g)].map(match => match[1]),
    ["What is the organizer fee?", "What is the platform fee?", "What does the cause receive?"]);
  let info: Record<string, unknown> | undefined;
  render(base({ context: { type: "campaign-donation", contractId: contract, referenceId: "4", title: "Clean water", causeVersion: 2, organizerFeeBps: 500 } }), { info: props => { info = props; } });
  assert.equal(info?.open, null);
  assert.equal(info?.tip, undefined, "a gift's story, not a tip's");
  assert.equal(info?.inStages, undefined, "a receipt does not know the cause's payout route");
});

test("a donation whose fee terms were not read, or a legacy D4 gift, shows no invented split", () => {
  for (const context of [
    { type: "campaign-donation" as const, contractId: contract, referenceId: "4", title: "Clean water", causeVersion: 2 as const },
    { type: "campaign-donation" as const, contractId: contract, referenceId: "7", title: null },
  ]) {
    const html = render(base({ context }), { info: () => assert.fail("no split, no info sheets") });
    const words = text(html);
    assert.doesNotMatch(words, /Cause receives|Organizer fee|Platform fee/);
    assert.doesNotMatch(html, /aria-haspopup="dialog"/);
    assert.match(words, /Donation/);
  }
});

test("Vault, room and withdrawal receipts take their own titles and links; a transfer offers Send again", () => {
  // The Vault is hidden (24 Dec 2026): a gift made before keeps its receipt, with no way to the Vault.
  const vaultGift = render(base({ context: { type: "disaster-contribution", contractId: contract, referenceId: null, title: null } }));
  assert.match(text(vaultGift), /^ Disaster relief gift .* To Disaster relief Receipt ID/);
  assert.doesNotMatch(vaultGift, /Vault\b|href="\/vault/);
  const room = render(base({ context: { type: "arisan-funding", contractId: contract, referenceId: "9", title: "Neighborhood circle" } }));
  assert.match(text(room), /Room deposit.*Neighborhood circle.*View room/);
  assert.match(room, /href="\/arisan\/9"/);
  assert.match(text(render(base({ kind: "payment", counterparty, context: { type: "wallet-withdrawal", referenceId: null, title: null } }))), /Withdrawal/);
  const transfer = render(base({ kind: "payment", counterparty }));
  assert.match(text(transfer), /Sent.*Recipient wallet/);
  assert.match(text(render(base({ kind: "payment", counterparty, direction: "received" }))), /Received.*Sender wallet/);
});

// 25 Dec 2026: the web version drew a receipt's own page as a phone column in an empty window, its Share and Done at the
// window's foot. It is one card under the menu, with them inside; Activity's panel and a phone keep what they had.
test("on the web version a receipt's own page is a card with its buttons inside, a phone's is not", () => {
  const receipt = base({ kind: "payment", counterparty });
  const page = render(receipt, { web: true }), panel = render(receipt, { web: true, onDone: () => {} }), phone = render(receipt);
  assert.match(page, /^<div class="screen" data-receipt-kind="transfer" data-receipt-panel="" data-web-wide="" data-web-receipt="">/);
  assert.match(page, /<div class="dock">/);
  assert.match(panel, /^<div class="screen" data-receipt-kind="transfer" data-receipt-panel="">/);
  assert.match(panel, /<div class="dock">/);
  assert.doesNotMatch(phone, /data-receipt-panel|data-web|class="dock"/);
  // While the server reads it, the same card.
  assert.match(readFileSync(new URL("../app/activity/[id]/loading.tsx", import.meta.url), "utf8"), /<div data-web-wide="" data-web-receipt=""><ActivityReceiptLoading \/><\/div>/);
});

test("a missing receipt and an unavailable read are different honest states", () => {
  assert.match(render(null), /data-receipt-state="missing"/);
  assert.match(render(null, { unavailable: true }), /data-receipt-state="unavailable"/);
});

test("receipt words follow the language", () => {
  const words = text(render(base({ context: { type: "campaign-donation", contractId: contract, referenceId: "4", title: "Air bersih", causeVersion: 2, organizerFeeBps: 0 } }), { locale: "id" }));
  assert.match(words, /Donasi/);
  assert.match(words, /Bagian penggalang dana 0 XLM 0% Salapi Biaya platform 0\.2 XLM 2% Diterima galang dana 9\.8 XLM 98%/);
});

test("a plain transfer shares the transfer poster with only the amount, the @username, a consented photo and the date", () => {
  const shared: Record<string, unknown>[] = [];
  const identities = [{ address: counterparty, handle: "imam", photoUrl: "https://photos.example/imam.png" }];
  render(base({ counterparty, kind: "payment", direction: "received" }), { identities, share: props => shared.push(props) });
  assert.equal(shared.length, 1);
  assert.deepEqual({ direction: shared[0].direction, amount: shared[0].amount, name: shared[0].name, photoUrl: shared[0].photoUrl, at: shared[0].at, open: shared[0].open },
    { direction: "received", amount: "10 XLM", name: "@imam", photoUrl: "https://photos.example/imam.png", at: "2026-11-28T09:41:00Z", open: false });
  // No address or hash is handed to the poster, and a wallet with no username or no consented photo stays unnamed and drawn as initials.
  assert.doesNotMatch(JSON.stringify(shared[0]), new RegExp(`${counterparty}|${"a".repeat(64)}`));
  render(base({ counterparty, kind: "payment" }), { share: props => shared.push(props) });
  assert.deepEqual({ direction: shared[1].direction, name: shared[1].name, photoUrl: shared[1].photoUrl }, { direction: "sent", name: null, photoUrl: null });
  // A donation keeps its own poster; only plain transfers get this one.
  render(base({ context: { type: "campaign-donation", contractId: contract, referenceId: "4", title: "Clean water", causeVersion: 2, organizerFeeBps: 500 } }),
    { share: props => shared.push(props) });
  assert.equal(shared.length, 2);
});

// [C30] and [C16]: a receipt is written from its own asset. XLM receipts read exactly as before; USDC is exact dollars.
test("an XLM receipt is unchanged: exact XLM with its unit, the split in XLM and the poster in XLM without a quote", () => {
  const shared: Record<string, unknown>[] = [];
  const transfer = text(render(base({ counterparty, kind: "payment", amountStroops: "123456789" }), { share: props => shared.push(props) }));
  assert.match(transfer, /−12\.3456789 XLM/);
  assert.doesNotMatch(transfer, /\$|≈/, "no quote here (the market read is unavailable in this harness)");
  assert.equal(shared[0].amount, "12.3456789 XLM");
  const gift = text(render(base({ context: { type: "campaign-donation", contractId: contract, referenceId: "4", title: "Clean water", causeVersion: 2, organizerFeeBps: 500 } })));
  assert.match(gift, /Cause receives 9\.3 XLM 93%/);
  assert.match(gift, /−10 XLM/);
});

test("a USDC receipt is exact dollars: every unit, no unit after it, no ≈ and never an XLM figure", () => {
  const usdc = { asset: walletActivity.USDC_ACTIVITY_ASSET };
  const shared: Record<string, unknown>[] = [];
  const identities = [{ address: counterparty, handle: "imam", photoUrl: null }];
  // A received USDC transfer of 12.3456789 USDC: the receipt keeps every unit, the poster is to the cent.
  const transfer = render(base({ ...usdc, counterparty, kind: "payment", direction: "received", amountStroops: "123456789" }),
    { identities, share: props => shared.push(props) });
  assert.match(text(transfer), /\+\$12\.3456789/);
  assert.ok(transfer.includes('<span class="assetChip" data-receipt-asset="USDC">USDC</span>'), "the card says the dollars are USDC");
  assert.equal(text(transfer).match(/USDC/g)?.length, 1, "USDC is named once, by the card's chip");
  assert.doesNotMatch(text(transfer), /XLM|≈/, "the amount is dollars; the fee is not shown on this page");
  assert.equal(shared[0].amount, "$12.34", "the transfer poster is formatUsdcList (toward zero), never \"12.3456789 USDC\"");
  // The withdrawal and faucet rows people already have ([C30]).
  assert.match(text(render(base({ ...usdc, kind: "payment", counterparty, amountStroops: "102500000", context: { type: "wallet-withdrawal", referenceId: null, title: null } }))),
    /−\$10\.25(?!\d)/);
  assert.match(text(render(base({ ...usdc, kind: "payment", counterparty, direction: "received", amountStroops: "1000000000" }))), /\+\$100\.00(?!\d)/);
});

// Owner decision (9 Dec 2026): the gift card is gone so the receipt fits one screen; its one amount is the exact one.
test("a USDC gift receipt shows its one amount exactly, never more than given, and names the cause once", () => {
  const context = { type: "campaign-donation" as const, contractId: contract, referenceId: "4", title: "Clean water", causeVersion: 2 as const };
  const receipt = (amountStroops: string) => text(render(base({ asset: walletActivity.USDC_ACTIVITY_ASSET, amountStroops, context })));
  assert.match(receipt("150000"), /−\$0\.015(?!\d)/);
  assert.doesNotMatch(receipt("150000"), /\$0\.02/);
  assert.equal(receipt("150000").match(/Clean water/g)?.length, 1, "the cause is named in its To row only");
  assert.doesNotMatch(receipt("1"), /&lt; \$0\.01|\$0\.01(?!\d)/, "a sub-cent gift is never rounded up to a cent");
});

test("a USDC Cause donation splits in dollars with the contract's math, and its card and poster are to the cent", () => {
  const context = { type: "campaign-donation" as const, contractId: contract, referenceId: "4", title: "Clean water", causeVersion: 2 as const, organizerFeeBps: 500 };
  const html = render(base({ asset: walletActivity.USDC_ACTIVITY_ASSET, amountStroops: "100000000", context }));
  const words = text(html);
  assert.match(words, /Organizer fee \$0\.50 5% Salapi Platform fee \$0\.20 2% Cause receives \$9\.30 93%/);
  // Exact, never rounded to Review's cents: a $2.0874 gift with no organizer fee.
  const exact = text(render(base({ asset: walletActivity.USDC_ACTIVITY_ASSET, amountStroops: "20874000", context: { ...context, organizerFeeBps: 0 } })));
  assert.match(exact, /−\$2\.0874 .*Organizer fee \$0\.00 0% Salapi Platform fee \$0\.041748 2% Cause receives \$2\.045652 98%/);
  // A 2.5% organizer fee leaves the cause 95.5%, never the 95% a whole-percent label rounded to (Ariq's tester, $17).
  const half = text(render(base({ asset: walletActivity.USDC_ACTIVITY_ASSET, amountStroops: "170000000", context: { ...context, organizerFeeBps: 250 } })));
  assert.match(half, /Organizer fee \$0\.425 2\.5% Salapi Platform fee \$0\.34 2% Cause receives \$16\.235 95\.5%/);
  // USDC is named once, in the chip beside the amount (Home's balance card), and never as an estimate.
  assert.ok(html.includes('<span class="assetChip" data-receipt-asset="USDC">USDC</span>'));
  assert.equal(words.match(/USDC/g)?.length, 1);
  assert.doesNotMatch(words, /XLM|≈/);
  // The same figures as an XLM donation of the same units: one contract, one split.
  const xlm = walletActivity.causeDonationSplit(base({ amountStroops: "100000000", context }));
  const usd = walletActivity.causeDonationSplit(base({ asset: walletActivity.USDC_ACTIVITY_ASSET, amountStroops: "100000000", context }));
  assert.deepEqual(usd, xlm);
});

// Owner, 5 Dec 2026: a sent transfer's receipt showed the sender's initials ("KI") beside the recipient's photo.
test("a transfer receipt shows the person's own photo on their end, even when the receipt's identity has none", () => {
  const own = "https://lh3.googleusercontent.com/a/own-photo";
  const identities = [{ address, handle: "kingponzi69", photoUrl: null }, { address: counterparty, handle: "nonimaharani", photoUrl: "/api/public/account-photo/nonimaharani?v=AAAAAAAAAAAAAAAA" }];
  for (const direction of ["sent", "received"] as const) {
    const html = render(base({ kind: "payment", counterparty, direction }), { identities, ownPhoto: own });
    assert.match(html, new RegExp(`data-avatar="kingponzi69" data-photo="${own.replaceAll("/", "\\/").replaceAll(".", "\\.")}"`), `${direction}: own photo`);
    assert.match(html, /data-avatar="nonimaharani" data-photo="\/api\/public\/account-photo\/nonimaharani\?v=AAAAAAAAAAAAAAAA"/);
    // Their card opens their profile, never the viewer's own (owner, 27 Dec 2026).
    assert.deepEqual([...html.matchAll(/data-person="([^"]*)"/g)].map(match => match[1]), ["nonimaharani"], direction);
  }
  // Nobody to open: an anonymous tipper, Salapi's gift, a cause, an outside wallet.
  const received = { kind: "payment" as const, counterparty, direction: "received" as const };
  for (const [who, receipt] of Object.entries({ anonymous: base({ ...received, tip: { anonymous: true } }), salapi: base({ ...received, grant: true }),
    cause: base({ context: { type: "campaign-donation", contractId: contract, referenceId: "4", title: "Clean water", causeVersion: 3 } }) })) assert.doesNotMatch(render(receipt, { identities }), /data-person/, who);
  assert.doesNotMatch(render(base(received), { identities: [identities[0]] }), /data-person/, "outside wallet");
});

// PR-13 [C16]: for a viewer whose money is USDC the server attaches `usdAtTime`, and the receipt, its card and the
// historic transfer poster use only that; today's fresh quote is never read. Owner decision (7 Dec 2026): that viewer
// never sees the movement's XLM, only its dollars or "Value unavailable". Without `usdAtTime` (a viewer on XLM), unchanged.
const freshQuote = (): Prices => {
  const updatedAt = Math.floor(Date.now() / 1000);
  return { status: "fresh", source: "CoinGecko", fetchedAt: updatedAt, assets: {
    xlm: { updatedAt, prices: { usd: 0.5, php: 28, idr: 8000, vnd: 13000 } }, usdc: { updatedAt, prices: { usd: 1, php: 58, idr: 16000, vnd: 26000 } } } };
};

test("[C16] a historic XLM transfer for a USDC viewer: the receipt and poster show its value at the time, never XLM or today's quote", () => {
  const identities = [{ address: counterparty, handle: "imam", photoUrl: null }];
  const transfer = base({ counterparty, kind: "payment", amountStroops: "123456789" });
  // A viewer on XLM (no `usdAtTime`): exactly as today, the current estimate (12.3456789 XLM × $0.50) over the exact XLM.
  const shared: Record<string, unknown>[] = [];
  const today = text(render(transfer, { identities, prices: freshQuote(), share: props => shared.push(props) }));
  assert.match(today, /≈ −\$6\.17 −12\.3456789 XLM/); assert.equal(shared[0].amount, "≈ $6.17"); assert.doesNotMatch(today, /Value on/);
  // A USDC viewer, with a price at the time ($0.25 that hour): "≈ −$3.08" and the day it is for, and no XLM at all.
  const valued = { ...transfer, usdAtTime: { usdUnits: "30864197", source: "market" as const, pricedAt: "2026-11-28T09:00:00.000Z" } };
  const atTime = text(render(valued, { identities, prices: freshQuote(), share: props => shared.push(props) }));
  assert.match(atTime, /≈ −\$3\.08 Value on Nov 28, 2026 · CoinGecko/);
  assert.doesNotMatch(atTime, /6\.17|XLM/);
  assert.equal(shared[1].amount, "≈ $3.08");
  // With no price from that time: "Value unavailable", never the XLM, even with a fresh quote at hand.
  const unpriced = text(render({ ...transfer, usdAtTime: null }, { identities, prices: freshQuote(), share: props => shared.push(props) }));
  assert.match(unpriced, /Value unavailable/); assert.doesNotMatch(unpriced, /\$|≈|Value on|XLM|12\.34/);
  assert.equal(shared[2].amount, "Value unavailable");
});

test("[C16] a historic XLM gift for a USDC viewer reads its value at the time, its split in those dollars; Indonesian words follow", () => {
  const gift = base({ usdAtTime: { usdUnits: "25000000", source: "receipt", pricedAt: "2026-11-28T09:41:00Z" },
    context: { type: "campaign-donation", contractId: contract, referenceId: "4", title: "Clean water", causeVersion: 2, organizerFeeBps: 500 } });
  const html = text(render(gift, { prices: freshQuote() }));
  assert.match(html, /≈ −\$2\.50/); assert.doesNotMatch(html, /≈ −\$5\.00/, "today's $0.50 quote is not read");
  // 10 XLM worth $2.50 then: the cause's 9.3 XLM is $2.325, toward zero $2.32; 0.5 XLM is $0.125, so $0.12. Salapi's two
  // parts of $0.025 are added first: $0.05, never the $0.04 of two rounded ones.
  assert.match(html, /Organizer fee ≈ \$0\.12 5% Salapi Platform fee ≈ \$0\.05 2% Cause receives ≈ \$2\.32 93%/,
    "the split is its share of the dollars at the time");
  assert.doesNotMatch(html, /XLM/, "a USDC viewer sees no XLM amount on a gift receipt");
  // No price from that time: "Value unavailable" on the receipt and its card, no split, and still no XLM.
  const unpriced = text(render({ ...gift, usdAtTime: null }, { prices: freshQuote() }));
  assert.match(unpriced, /Value unavailable/); assert.doesNotMatch(unpriced, /XLM|\$|Cause receives/);
  assert.match(text(render(gift, { locale: "id" })), /Nilai pada 28 Nov 2026 · CoinGecko/);
  assert.match(text(render({ ...gift, usdAtTime: null }, { locale: "id" })), /Nilai tidak tersedia/);
});

test("a donation receipt's To row shows its cause's verified cover as the row's icon; without one, or on any other receipt, there is none", () => {
  const cover = "https://example.supabase.co/storage/v1/object/public/cause-media/drafts/a/cover.webp";
  const gift = { type: "campaign-donation" as const, contractId: contract, referenceId: "4", title: "Clean water for Barangay 7", causeVersion: 2 as const, organizerFeeBps: 500 };
  const html = render(base({ context: { ...gift, coverSrc: cover } }));
  assert.match(html, new RegExp(`<img data-media="" src="${cover.replace(/[.]/g, "\\.")}" class="causeCover" sizes="40px"/><span class="rowMain"><small class="side">To</small><strong class="clamp">Clean water for Barangay 7</strong>`));
  assert.doesNotMatch(html, /background-image|url\(/);
  for (const plain of [render(base({ context: gift })), render(base({ context: { ...gift, coverSrc: "javascript:alert(1)" } })),
    render(base({ context: { type: "disaster-contribution", contractId: contract, referenceId: null, title: null, coverSrc: cover } as never })),
    render(base({ kind: "payment", counterparty }))]) {
    assert.doesNotMatch(plain, /causeCover|data-media/);
  }
});

test("a receipt never scrolls: the bar's room is counted once, tighter on shorter screens, and drawn smaller only as a last resort", () => {
  const css = readFileSync(new URL("../components/screens/TransferActivityDetail.module.css", import.meta.url), "utf8");
  const tsx = readFileSync(new URL("../components/screens/TransferActivityDetail.tsx", import.meta.url), "utf8");
  // The home indicator's room is the scroller's (.sl-main): counted here too, a receipt that fit still scrolled.
  assert.match(css, /^\.screen \{ padding:8px 16px calc\(88px \/ var\(--fit, 1\)\); zoom:var\(--fit, 1\); \}/m);
  assert.match(tsx, /^const DOCK_ROOM = 88;$/m, "the component's room is the stylesheet's 88 px");
  for (const height of [843, 799, 729]) assert.ok(css.includes(`@media (max-height: ${height}px) {`), `a tier below ${height + 1} px`);
  assert.match(tsx, /setProperty\("--fit", String\(Math\.max\(0\.8,/, "never drawn under 80%");
});

test("every receipt opens on the gift's blue card, and a plain transfer reads Received or Sent with From and To as two cards (owner, mockup A)", () => {
  const identities = [{ address: counterparty, handle: "imam", photoUrl: null }];
  const sent = render(base({ kind: "payment", counterparty }), { identities });
  const received = render(base({ kind: "payment", counterparty, direction: "received" }), { identities });
  for (const html of [sent, received, render(base({ context: { type: "disaster-contribution", contractId: contract, referenceId: null, title: null } }))]) {
    assert.ok(html.includes('<section class="hero" aria-label="Amount"><div class="heroTop"><span class="testnet">Testnet</span><span class="badge" aria-hidden="true">'));
    assert.ok(html.includes('<span class="stellarMark" role="img" aria-label="Stellar"></span>'));
    assert.ok(html.includes('</section><span class="routeArrow" aria-hidden="true">'), "the arrow sits between From and To");
    assert.doesNotMatch(html, /data-receipt-asset/, "an XLM movement keeps its unit in the amount");
  }
  assert.match(text(sent), /^ Sent Testnet −10 XLM Confirmed · .* From Your wallet IM To @imam Recipient wallet .* Receipt ID View on Stellar .* Send again $/);
  assert.match(text(received), /^ Received Testnet \+10 XLM Confirmed · .* IM From @imam To Your wallet Sender wallet .* Receipt ID View on Stellar .* Send to @imam $/);
  assert.equal(sent.match(/View on Stellar/g)?.length, 1, "View on Stellar sits once, under the Receipt ID");
  for (const [locale, words] of [["id", ["Diterima", "Terkirim"]], ["tl", ["Natanggap", "Ipinadala"]], ["vi", ["Đã nhận", "Đã gửi"]]] as const) {
    assert.ok(text(render(base({ kind: "payment", counterparty, direction: "received" }), { locale })).startsWith(` ${words[0]} `), locale);
    assert.ok(text(render(base({ kind: "payment", counterparty }), { locale })).startsWith(` ${words[1]} `), locale);
  }
});

test("the Welcome USDC receipt names Salapi with its logo in the From card (owner, 10 Dec 2026)", () => {
  const html = render(base({ kind: "payment", counterparty, direction: "received", grant: true, asset: walletActivity.USDC_ACTIVITY_ASSET }));
  assert.match(text(html), /^ Welcome USDC .* From Salapi To /);
  assert.ok(html.includes('<img class="causeCover" src="/salapi-mark-prototype.svg" alt="" aria-hidden="true" width="40" height="40"/>'), html);
  assert.doesNotMatch(html, /RiGift2Line/);
});

test("a Disaster Vault receipt shows the vault's piggy bank in its To card, as on Thank you (owner, 10 Dec 2026)", () => {
  const html = render(base({ context: { type: "disaster-contribution", contractId: contract, referenceId: null, title: null } }));
  assert.ok(html.includes('<img class="vaultPig" src="/prototype-ui/disaster-vault-funded-288.webp" alt="" aria-hidden="true" width="40" height="40"/>'), html);
  assert.doesNotMatch(html, /RiSafe2Line/);
});

/** A Cause v3 gift of $3 and the $2 tip sent to its organizer ten seconds later, with their receipts' ids. */
function giftAndTip() {
  const usdc = { asset: walletActivity.USDC_ACTIVITY_ASSET, direction: "sent" as const };
  const gift = base({ ...usdc, amountStroops: "30000000", createdAt: "2026-12-26T07:25:00Z",
    context: { type: "campaign-donation", contractId: contract, referenceId: "4", title: "Clean water", causeVersion: 3, organizerFeeBps: 500, organizer: counterparty } });
  const tip = base({ ...usdc, id: "25791987282128999:sac-0", hash: "b".repeat(64), amountStroops: "20000000", createdAt: "2026-12-26T07:25:10Z", counterparty,
    tip: { anonymous: false, vaultUnits: "0", salapiUnits: "400000" } });
  const [giftId, tipId] = [gift, tip].map(item => walletActivity.walletActivityDetailHref(item)!.slice("/activity/".length));
  return { gift, tip, giftId, tipId };
}

test("a receipt opened from an Activity row is drawn from that row at once; any other waits in its frame", () => {
  const loading = ts.transpileModule(readFileSync(new URL("../app/activity/[id]/loading.tsx", import.meta.url), "utf8"),
    { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX } }).outputText;
  const row = base();
  const id = walletActivity.walletActivityDetailHref(row)!.slice("/activity/".length);
  const page = { ok: true, ownerId: "owner-a", address, items: [row], nextCursor: null, identities: [] };
  function draw(kept: unknown, owner: string | null, routeId = id, search = "") {
    const exports = {} as { default: React.ComponentType };
    runInNewContext(loading, { exports, require(name: string) {
      if (name === "react") return React;
      if (name === "react/jsx-runtime") return jsxRuntime;
      if (name === "next/navigation") return { useParams: () => ({ id: routeId }), useSearchParams: () => new URLSearchParams(search) };
      if (name === "@/components/route-loading/ActivityReceiptLoading") return { default: () => React.createElement("i", { "data-frame": "" }) };
      if (name === "@/components/screens/TransferActivityDetail") return { default: (props: { receipt: WalletActivityItem; address: string; fromRow?: boolean; tip: walletActivity.GiftTip | null }) =>
        React.createElement("b", { "data-receipt": props.receipt.id, "data-address": props.address, "data-from-row": String(props.fromRow), "data-tip": props.tip ? `${props.tip.href} ${props.tip.units}` : undefined }) };
      if (name === "@/lib/ui/private-cache") return { PRIVATE_KEYS: { activity: "/api/account/activity" }, knownOwner: () => owner,
        readCached: (asked: string, key: string) => kept && asked === owner && key === "/api/account/activity" ? { value: kept } : null };
      if (name === "@/lib/wallet-activity") return walletActivity;
      throw Error(`Unexpected loading dependency ${name}`);
    } });
    return renderToStaticMarkup(React.createElement(exports.default));
  }
  assert.equal(draw(page, "owner-a"), `<b data-receipt="${row.id}" data-address="${address}" data-from-row="true"></b>`);
  const { gift, tip, giftId, tipId } = giftAndTip(), both = { ...page, items: [tip, gift] };
  assert.ok(draw(both, "owner-a", giftId, `tip=${tipId}`).includes(`data-tip="/activity/${tipId} 20000000"`), "the tip's amount and receipt are there from the first frame");
  assert.ok(draw({ ...page, items: [gift] }, "owner-a", giftId, `tip=${tipId}`).includes(`data-tip="/activity/${tipId} null"`), "a tip the kept rows lack: no amount yet");
  assert.doesNotMatch(draw(both, "owner-a", giftId), /data-tip/);
  assert.doesNotMatch(draw(both, "owner-a", giftId, "tip=//evil.example"), /data-tip/);
  assert.doesNotMatch(draw({ ...page, items: [{ ...tip, counterparty: address }, gift] }, "owner-a", giftId, `tip=${tipId}`), /data-tip/, "a tip to someone else");
  assert.match(draw(page, null), /data-frame/, "a page load knows no account yet");
  assert.match(draw({ ...page, ownerId: "owner-b" }, "owner-a"), /data-frame/, "never another account's list");
  assert.match(draw({ ...page, ok: false }, "owner-a"), /data-frame/);
  assert.match(draw(page, "owner-a", `${"b".repeat(64)}.25791987282128897.sac-0`), /data-frame/, "a receipt the kept page does not hold");
});

test("a gift opened from the row that holds its tip says the tip's amount and links its own receipt; any other gift's receipt is as before", () => {
  const { gift } = giftAndTip();
  const href = `/activity/${"b".repeat(64)}.25791987282128999.sac-0`;
  assert.ok(render(gift, { tip: { href, units: "20000000" } }).includes(`<a href="${href}" class="row">Tip, sent separately<span class="linkEnd">$2.00<svg`));
  assert.ok(render(gift, { tip: { href, units: null } }).includes(`<a href="${href}" class="row">Tip, sent separately<span class="linkEnd"><svg`), "an unread amount is not written");
  assert.equal(render(gift, { tip: null }), render(gift));
  assert.doesNotMatch(render(gift), /sent separately/);
});

test("a Cause v5 gift's receipt says the donation and the tip inside its one payment", () => {
  const gift = (tipUnits?: string) => base({ asset: walletActivity.USDC_ACTIVITY_ASSET, amountStroops: "30000000", context: { type: "campaign-donation", contractId: contract, referenceId: "4", title: "Clean water", causeVersion: 5, tipUnits } });
  const parts = (html: string) => [...html.matchAll(/data-receipt-split="(\w+)".*?<strong>([^<]+)<\/strong>.*?<strong class="value">([^<]+)</g)].map(match => match.slice(1));
  assert.deepEqual(parts(render(gift("10000000"))), [["gift", "Donation", "$2.00"], ["tip", "Tip", "$1.00"]]);
  assert.deepEqual(parts(render(gift("10000000"), { locale: "vi" })), [["gift", "Quyên góp", "$2.00"], ["tip", "Tiền tip", "$1.00"]]);
  // No tip, or one that was not read, writes nothing; the computer's Activity panel stays as it was.
  for (const html of [render(gift("0")), render(gift()), render(gift("10000000"), { web: true, onDone: () => {} })]) assert.deepEqual(parts(html), []);
});

test("the server's own draw of a gift keeps its tip, read as this wallet's own movement", async () => {
  const { gift, tip, giftId, tipId } = giftAndTip();
  const open = async (search: string | string[] | undefined, tipAnswer: unknown = { ok: true, ownerId: "owner-a", address, items: [tip], nextCursor: null }) => {
    const reads: unknown[] = [];
    const page = appRequire({ stubs: {
      "next/headers": { cookies: async () => ({ get: () => undefined }) },
      "@/components/screens/TransferActivityDetail": { default: () => null },
      "@/components/screens/PrototypeActivityDetailScreen": { default: () => null },
      "@/lib/server/walletActivity": { currentWalletActivity: async (_: null, detail: { itemId: string }) => { reads.push(detail.itemId);
        return detail.itemId === gift.id ? { ok: true, ownerId: "owner-a", address, items: [gift], nextCursor: null } : tipAnswer; } },
    } })<{ default(props: unknown): Promise<React.ReactElement<{ receipt: unknown; tip: unknown }>> }>("@/app/activity/[id]/page").default;
    const drawn = await page({ params: Promise.resolve({ id: giftId }), searchParams: Promise.resolve({ tip: search }) });
    assert.equal(drawn.props.receipt, gift);
    return { tip: drawn.props.tip as unknown, reads: reads.length };
  };
  const href = `/activity/${tipId}`;
  assert.equal(JSON.stringify(await open(tipId)), JSON.stringify({ tip: { href, units: "20000000" }, reads: 2 }));
  assert.equal(JSON.stringify(await open(tipId, { ok: false, code: "unavailable" })), JSON.stringify({ tip: { href, units: null }, reads: 2 }), "a failed read keeps the link and says no amount");
  assert.equal((await open(tipId, { ok: true, ownerId: "owner-a", address, items: [], nextCursor: null })).tip, null, "not this wallet's movement");
  for (const search of [undefined, "//evil.example", [tipId]]) assert.deepEqual({ ...await open(search) }, { tip: null, reads: 1 });
});

test("the server writes the receipt's day and time in the viewer's zone, as the phone does (React #418, 11 Dec 2026)", () => {
  // 13:32 WIB on 12 Dec is 06:32 UTC: the server used to write "06:32" and the phone "13:32".
  const receipt = base({ createdAt: new Date(Date.now() - 60_000).toISOString().slice(0, 11) + "06:32:00Z" });
  assert.match(text(render(receipt, { timeZone: "Asia/Jakarta" })), /, 13:32 /);
  assert.match(text(render(receipt, { timeZone: "UTC" })), /, 06:32 /);
  // A late-night movement is that day in Jakarta, the day before in UTC.
  const late = base({ createdAt: "2026-11-28T20:15:00Z" });
  assert.match(text(render(late, { timeZone: "Asia/Jakarta" })), new RegExp(`Nov 29,${yearIn("Asia/Jakarta")} 03:15 `));
  assert.match(text(render(late, { timeZone: "UTC" })), new RegExp(`Nov 28,${yearIn("UTC")} 20:15 `));
});

test("the receipt bar reads Share then Done, Done in blue, as every Thank you and success screen (owner, 14 Dec 2026)", () => {
  const tsx = readFileSync(new URL("../components/screens/TransferActivityDetail.tsx", import.meta.url), "utf8");
  assert.match(tsx, /<button type="button" onClick=\{\(\) => void share\(\)\}><RiShareLine size=\{18\} aria-hidden \/>\{t\("share"\)\}<\/button>\s*<button type="button" onClick=\{goBack\} className=\{styles\.primary\}>\{t\("done"\)\}<\/button>/);
});
