import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import React from "react";
import * as jsxRuntime from "react/jsx-runtime";
import { renderToStaticMarkup } from "react-dom/server";
import * as activity from "../lib/cause-v2-activity.ts";
import { readCauseV2TickerPage, type CauseV2TickerCampaign } from "../lib/cause-v2-recent-donations.ts";
import { causeCopy } from "../lib/i18n/cause-v42.ts";
import * as justDonated from "../lib/cause-v2-just-donated.ts";
import { catalogFreshQuery } from "../lib/catalog-fresh.ts";
import type { Locale } from "../lib/i18n/config.ts";
import * as causeSeedContent from "../lib/i18n/cause-seed-content.ts";
import * as causeV2View from "../lib/cause-v2-view.ts";
import * as organizerTip from "../lib/organizer-tip.ts";
import * as sendAsset from "../lib/send-asset.ts";
import { appRequire } from "./app-require.ts";
import { instantTapStub, moneyFlowStub, passkeyApprovalStub } from "./instant-taps-stubs.mts";
import { localAmountStub } from "./local-amount-stubs.mts";

/*
 * How a donor appears on a Cause v2 donation (owner decision, 7 Dec 2026, replacing the 5 Dec "Anonymous by default"
 * rule): Donate's "Donate anonymously" starts unticked, so a donor with a Salapi @username is shown by it; ticking it
 * makes them Anonymous. A donor without a username is Anonymous (the box disabled, with "Claim a username"), and
 * claiming one from Donate never ticks or unticks the box. Since K2 (19 Dec 2026) Donate prepares and confirms in one
 * tap; K1's extra tip is its own payment after the donation. A ticked box is stored as Anonymous, and every donation
 * already stored as Anonymous stays Anonymous: no name, no photo, and no photo or username lookup for its wallet.
 *
 * The real Donate component, Activity reader, LIVE strip reader and Activity feed run here with their network, Auth
 * and Supabase boundaries replaced by in-memory doubles. This is not browser or Testnet evidence.
 */

const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");
/** "You pay" as its stand-in was given it (components/cause/YouPay.tsx). */
const youPay = (all: Node[]) => text(all.find(node => node.props.testId === "cause-v2-you-pay")?.props.value);
/** The app's answers as plain data: keys set to undefined are left out. */
const plain = (value: unknown) => JSON.parse(JSON.stringify(value));
async function flush() { for (let n = 0; n < 20; n++) await Promise.resolve(); }
const { TipSplitLine } = appRequire()<typeof import("../components/cause/DonateTipSheet.tsx")>("@/components/cause/DonateTipSheet");
type Node = React.ReactElement<Record<string, unknown>>;
type Effect = { callback: () => void | (() => void); deps: readonly unknown[]; cleanup?: () => void };
function nodes(value: unknown): Node[] {
  if (Array.isArray(value)) return value.flatMap(nodes);
  if (!React.isValidElement<Record<string, unknown>>(value)) return [];
  return [value, ...nodes(value.props.children)];
}
function text(value: unknown): string {
  if (typeof value === "string" || typeof value === "number") return String(value);
  if (Array.isArray(value)) return value.map(text).join("");
  if (!React.isValidElement<Record<string, unknown>>(value)) return "";
  // A money figure (MoneyFlow, its stub here) is a component that prints its value.
  if (value.type === moneyFlowStub.default) return String(value.props.value);
  // The tip's split: the real line, as it is drawn.
  if (value.type === TipSplitLine) return renderToStaticMarkup(value).replace(/<[^>]+>/g, "");
  return text(value.props.children);
}

// ---------------------------------------------------------------------------------------------------------------
// Donate: the real CauseV2DonationScreen with a hooks double.
// ---------------------------------------------------------------------------------------------------------------

const INTENT = "intent-1";
const OWNER = "00000000-0000-4000-8000-0000000000aa";
const OTHER_OWNER = "00000000-0000-4000-8000-0000000000bb";
const PREVIEW = { ok: true, campaignId: "4", intentId: INTENT, title: "Roofs for Bantayan", amountUsd: "10.00", amountStroops: "400000000",
  netStroops: "372000000", vaultFeeStroops: "4000000", salapiFeeStroops: "4000000", organizerFeeStroops: "20000000", feeStroops: "100000" };
const expiry = () => new Date(Date.now() + 120_000).toISOString();
const ORGANIZER = "GACDLQK73IU467WJDG62L56OPU7G7MW5O6YFJDMKOX44GTSVEKI5BMCY";
const TIP_TX = "d".repeat(64);
const OTHER_TX = "e".repeat(64);
/** A USDC cause's prepared donation: the contract's exact split of the typed dollars (lib/cause-v2-view.ts). */
function usdcPreview(amountUsd: string, organizerFeeBps: number) {
  const split = causeV2View.causeDonateScreenSplit(Math.round(Number(amountUsd) * 100), organizerFeeBps)!;
  return { ...PREVIEW, amountUsd, amountStroops: split.gross, vaultFeeStroops: split.vault, salapiFeeStroops: split.salapi,
    organizerFeeStroops: split.organizer, netStroops: split.net };
}
/** The tip actions (app/organizer-tip-actions.ts) as a test sets them; unset parts answer like a working Testnet. */
type Tips = { available?: boolean; prepare?: (usd: string, showUsername: boolean) => unknown; confirm?: (intentId: string) => unknown;
  check?: (intentId: string, hash: string) => unknown };

const TX = "c".repeat(64);
/** The tab's sessionStorage, shared by the donate steps and the cause page opened after them. */
function sessionStore(entries: Array<[string, string]> = []) {
  const map = new Map(entries);
  return { map, getItem: (key: string) => map.get(key) ?? null, setItem: (key: string, value: string) => { map.set(key, value); },
    removeItem: (key: string) => { map.delete(key); } };
}
function deferred<T>() { let resolve!: (value: T) => void; const promise = new Promise<T>(done => { resolve = done; }); return { promise, resolve }; }

/**
 * The donor's Stellar account as Prepare and Confirm see it (cause-v2-actions, lib/server/stellar.ts): a prepared intent
 * holds the transaction built for the account's next sequence; Confirm sends exactly that transaction, once. Any other
 * transaction from the account (the username registration) uses that sequence, and the held one is then refused.
 */
function stellarAccount(receipt: Record<string, unknown> = {}) {
  const state = { sequence: 0, prepared: 0, intents: new Map<string, number>(), cancelled: [] as string[], sent: [] as string[] };
  return {
    state,
    /** The registration `invokeAs` sends from the same account (lib/server/usernameOnboarding.ts). */
    register() { state.sequence += 1; },
    prepare(amountUsd: string, result?: Record<string, unknown>, shape: Record<string, unknown> = PREVIEW) {
      if (result) return result;
      const intentId = `intent-${++state.prepared}`;
      state.intents.set(intentId, state.sequence + 1);
      return { ...shape, intentId, amountUsd, feeStroops: "120000", expiresAt: expiry() };
    },
    confirm(intentId: string) {
      const sequence = state.intents.get(intentId);
      state.intents.delete(intentId);
      state.sent.push(intentId);
      if (sequence !== state.sequence + 1) return { ok: false, pending: false, hash: TX, link: `https://stellar.expert/explorer/testnet/tx/${TX}`,
        error: "Stellar Testnet did not accept this transaction." };
      state.sequence += 1;
      return { ...receipt, ok: true, hash: TX };
    },
    cancel(intentId: string) { state.intents.delete(intentId); state.cancelled.push(intentId); },
  };
}

type ClaimSheet = { onClaimed: (name: string, submitted: boolean) => void; onCancel: (submitted: boolean) => void; onBusy?: (busy: boolean) => void };

function review({ locale = "en" as Locale, handle = null as string | null | Promise<string | null>, step = "amount", session = sessionStore(),
  account = stellarAccount(), owner = OWNER as string | null, prepareResult = undefined as Record<string, unknown> | undefined,
  organizerPhoto = null as string | null, ownPhoto = null as string | null, cause = null as { routeId: string; id: string; title: string } | null,
  check = null as ((hash: string) => Promise<unknown>) | null, address = null as string | null,
  serverPhoto = undefined as string | null | undefined, usdc = false, organizerFeeBps = 500, organizerUsername = "maria_s" as string | null,
  tips = {} as Tips, ownCause = false, readDonation = null as ((intentId: string) => unknown) | null } = {}) {
  const posters: Array<Record<string, unknown>> = [];
  const cells: unknown[] = [];
  const setters: ((value: unknown) => void)[] = [];
  const effects = new Map<number, Effect>();
  const scheduled = new Map<number, Effect>();
  let cursor = 0;
  const memo = (factory: () => unknown, deps: readonly unknown[]) => {
    const n = cursor++;
    const previous = cells[n] as { value: unknown; deps: readonly unknown[] } | undefined;
    if (!previous || deps.some((value, index) => !Object.is(value, previous.deps[index]))) cells[n] = { value: factory(), deps };
    return (cells[n] as { value: unknown }).value;
  };
  const hooks = {
    useState(initial: unknown) {
      const n = cursor++;
      if (!(n in cells)) cells[n] = typeof initial === "function" ? (initial as () => unknown)() : initial;
      return [cells[n], setters[n] ??= (value: unknown) => { cells[n] = typeof value === "function" ? (value as (old: unknown) => unknown)(cells[n]) : value; }];
    },
    useRef(initial: unknown) { const n = cursor++; return cells[n] ?? (cells[n] = { current: initial }); },
    useMemo: memo,
    useCallback: (callback: unknown, deps: readonly unknown[]) => memo(() => callback, deps),
    useSyncExternalStore: (_subscribe: unknown, read: () => unknown) => read(),
    useEffect(callback: Effect["callback"], deps: readonly unknown[]) {
      const n = cursor++;
      const previous = effects.get(n);
      if (!previous || deps.some((value, index) => !Object.is(value, previous.deps[index]))) scheduled.set(n, { callback, deps });
    },
  };
  const calls = { confirms: [] as unknown[][], prepares: [] as string[], handleLookups: 0, routes: [] as string[], toasts: [] as string[], focused: [] as string[], checks: 0,
    tipPrepares: [] as unknown[][], tipConfirms: [] as unknown[][], tipChecks: 0, cancelledSends: [] as string[], order: [] as string[],
    donationReads: [] as string[], ahead: [] as string[] };
  const t = causeCopy(locale);
  const router = { push: (path: string) => calls.routes.push(path), replace: (path: string) => calls.routes.push(path) };
  const named = (name: string) => Object.defineProperty(() => null, "name", { value: name });
  const stubs = { CauseSheet: named("CauseSheet"), UsernameOnboarding: named("UsernameOnboarding"), AccountAvatar: named("AccountAvatar"),
    DonateTipBody: named("DonateTipBody") };
  const organizerLookups: (string | null)[] = [];
  // Timers the screen starts (Sending's 15 s line change) and their delays; a test runs them by hand.
  const timers: (() => void)[] = [];
  const delays: number[] = [];
  // The page's visibility: a test hides or shows the tab and fires what listens for it.
  const page = { visibilityState: "visible", listeners: new Set<() => void>() };
  const url = new URL(address ?? `/donate/v2-4/${step}`, "https://salapi.app");
  const { default: Screen } = appRequire({ globals: {
    sessionStorage: session, requestAnimationFrame() {},
    document: { getElementById: (id: string) => ({ focus: () => calls.focused.push(id) }), get visibilityState() { return page.visibilityState; },
      addEventListener: (_: string, listener: () => void) => page.listeners.add(listener), removeEventListener: (_: string, listener: () => void) => page.listeners.delete(listener) },
    window: { requestAnimationFrame(callback: () => void) { callback(); return 1; }, cancelAnimationFrame() {}, history: { state: null, replaceState() {} },
      setTimeout(callback: () => void, delay: number) { timers.push(callback); delays.push(delay); return timers.length; }, clearTimeout() {},
      location: { origin: "https://salapi.app" }, sessionStorage: session, addEventListener() {}, removeEventListener() {} },
  }, stubs: {
    react: hooks, "react/jsx-runtime": jsxRuntime, "react-dom": { createPortal: (node: unknown) => node },
    "next/navigation": { useRouter: () => router, usePathname: () => url.pathname, useSearchParams: () => url.searchParams },
    "@/app/cause-v1-actions": { causeV1SignedInState: async () => ({ ok: true, available: true, signedIn: true }) },
    "@/app/cause-v2-actions": {
      async causeV2CancelDonation(intentId: string) { account.cancel(intentId); return { ok: true }; },
      // What Success reads for the hash: the confirmed receipt (cause-v2-actions `causeV2CheckOperation`).
      causeV2CheckOperation: async (hash: string) => { calls.checks++; return check ? check(hash) : ({ ok: true, receipt: { campaignId: cause?.id ?? "4", action: "donate", transactionHash: hash, amountUsd: "10.00",
        grossStroops: "400000000", vaultFeeStroops: "4000000", salapiFeeStroops: "4000000", organizerFeeStroops: "20000000", netStroops: "372000000" } }); },
      async causeV2PrepareDonation(_id: string, amountUsd: string) { calls.prepares.push(amountUsd);
        return account.prepare(amountUsd, prepareResult, usdc ? usdcPreview(amountUsd, organizerFeeBps) : PREVIEW); },
      causeV2ReadPendingOperation: async () => ({ ok: true, pending: null }),
      // What a review this tab confirmed did, read back (cause-v2-actions `causeV2CheckDonation`): nothing, by default.
      async causeV2CheckDonation(intentId: string) { calls.donationReads.push(intentId); return readDonation ? readDonation(intentId) : { ok: true, donation: null }; },
      async causeV2ConfirmDonation(...args: unknown[]) { calls.confirms.push(args); calls.order.push(`donation ${args[0]}`); return account.confirm(String(args[0])); },
    },
    "@/app/actions": { async myHandle() { calls.handleLookups++; return handle; },
      async cancelUsernameSend(intentId: string) { calls.cancelledSends.push(intentId); return { ok: true }; } },
    // The tip's own Prepare → Confirm (K1): a second payment, through the tip router, after the donation.
    "@/app/organizer-tip-actions": {
      organizerTipsAvailable: async () => tips.available ?? true,
      async prepareOrganizerTip(to: string, amount: { usd: string }, wallet: string, showUsername: boolean) {
        calls.tipPrepares.push([to, amount.usd, wallet, showUsername]); calls.order.push(`tip prepare ${amount.usd}`);
        return tips.prepare ? tips.prepare(amount.usd, showUsername) : { ok: true, intentId: `tip-${calls.tipPrepares.length}`, asset: "USDC",
          amountUnits: sendAsset.donateTipDraft(amount.usd)!.units.toString(), recipient: wallet, showUsername, sender: "GDONORWALLET" };
      },
      async confirmOrganizerTip(intentId: string, asset: string, wallet: string, showUsername: boolean) {
        calls.tipConfirms.push([intentId, asset, wallet, showUsername]); calls.order.push(`tip ${intentId}`);
        return tips.confirm ? tips.confirm(intentId) : { ok: true, hash: TIP_TX, tipId: "tip-row-1", routed: true };
      },
      async checkSubmittedOrganizerTip(intentId: string, hash: string) { calls.tipChecks++; return tips.check ? tips.check(intentId, hash) : { ok: true }; },
    },
    "@/components/cause/DonateTipSheet": { default: stubs.DonateTipBody, TipSplitLine },
    "@/components/UsernameOnboarding": { default: stubs.UsernameOnboarding },
    // The rate, the balance and what it allows are tested on their own; here every gift fits.
    "@/lib/money": { marketUsdToStroops: () => 40_000_000n },
    "@/lib/ui/useSpendingBalance": { useSpendingBalance: () => ({ status: "ready", value: { balance: { availableStroops: "100000000000" } }, refresh() {} }),
      // A USDC cause's line: 100 USDC, enabled and authorized.
      spendingUsdc: () => usdc ? { trustline: true, authorized: true, availableUnits: "1000000000" } : null },
    "@/lib/spend-check": { spendLimit: () => 100_000_000_000n, spendShortfall: () => null },
    "@/lib/usdc-spend-check": { isUsdcShortfall: () => false, usdcSpendCheck: () => ({ ok: true }) },
    "@/lib/ui/useGoBack": { useGoBack: () => () => {} },
    "@/lib/ui/useExitFlow": { useExitFlow: () => () => {} },
    "@/lib/ui/come-back": { takeKept: () => undefined, useAddMoney: () => () => {} },
    "@/lib/cause-v2-route": { causeV2DonatePath: (id: string, step = "amount") => `/donate/${id}/${step}` },
    "@/lib/cause-gift-poster": { drawGiftPoster: async (input: Record<string, unknown>) => { posters.push(input); return null; } },
    "@/lib/ui/session-owner": { sessionOwnerId: async () => owner },
    "@/lib/analytics": { trackOnce() {}, trackExpected() {}, expectConversion() {} },
    "@/components/AccountAvatar": { default: stubs.AccountAvatar },
    // The donor's own photo (lib/ui/useOwnAccountPhoto): read on Thank you only.
    "@/lib/ui/useOwnAccountPhoto": { useOwnAccountPhoto: (enabled: boolean) => enabled ? ownPhoto : null },
    // The organizer lookup (/api/public/cause-organizers): records the wallet asked about, answers the given photo.
    "@/lib/ui/useCauseAhead": { readCauseV2: async () => null, useCauseAhead: (standing: boolean, id: string) => { if (standing && !calls.ahead.includes(id)) calls.ahead.push(id); } },
    "@/lib/ui/usePublicCauseOrganizer": { usePublicCauseOrganizer: (wallet: string | null) => {
      organizerLookups.push(wallet);
      return wallet ? { handle: "maria_s", rating: null, photoUrl: organizerPhoto } : null;
    } },
    "@/components/cause/CauseParts": { CauseSheet: stubs.CauseSheet,
      useAppFrame: () => ({}), useCauseToast: () => ({ show: (message: string) => calls.toasts.push(message), message: null }) },
    "@/components/cause/useCauseCopy": { useCauseCopy: () => t, useCauseLocale: () => locale },
    // Thank you opens in place after Confirm: the address change is recorded like a route.
    "@/components/RouteMotion": { replaceInPlace: (path: string) => calls.routes.push(path) },
    "@/components/WebView": { useWebLayoutShown: () => false },
    "@/components/cause/YouPay": { default: "YouPay" },
    "@/lib/ui/useLocalAmount": localAmountStub("@/lib/ui/useLocalAmount", hooks),
    "@/components/ui/MoneyFlow": moneyFlowStub,
    "@/lib/passkey-approval": passkeyApprovalStub,
    "@/lib/ui/private-cache": instantTapStub("@/lib/ui/private-cache"), "@/lib/ui/private-read": instantTapStub("@/lib/ui/private-read"),
  } })<{ default: (props: Record<string, unknown>) => React.ReactElement }>("@/components/screens/CauseV2DonationScreen");
  // The route id and contract the donate route passes down [C2]; the saved Review above predates them (legacy shape).
  const props = { routeId: cause?.routeId ?? "v2-4", contractId: "CABBME6VEIDBDUKDBRFIUMN7F2SP53LUR5MC5YALRVZVAMZTCEH2RD6Z",
    step, donor: ownCause ? { ownCause } : null, transactionHash: step === "success" ? TX : undefined, initialAmount: "10", xlmPriceUsd: 0.25, quoteFresh: true, now: "1800000000",
    asset: usdc ? "USDC" : "XLM",
    display: { organizerUsername, media: [], coverSrc: null, goalUsdCents: null,
      ...(serverPhoto !== undefined ? { organizerPhotoUrl: serverPhoto } : {}) },
    campaign: { id: cause?.id ?? "4", title: cause?.title ?? "Roofs for Bantayan", state: "Funding", paused: false, goal: "0", total: "0", netTotal: "0", stages: [],
      config: { creator: ORGANIZER, organizerFeeBps, recurring: false, fundingDeadline: "1900000000" } } };
  function render() {
    cursor = 0;
    const tree = Screen(props);
    const pending = [...scheduled.entries()];
    scheduled.clear();
    for (const [n, effect] of pending) { effects.get(n)?.cleanup?.(); effects.set(n, { ...effect, cleanup: effect.callback() || undefined }); }
    return tree;
  }
  async function settle() { for (let n = 0; n < 4; n++) { render(); await flush(); } return nodes(render()); }
  const find = (all: Node[], test: (node: Node) => boolean, what: string) => { const found = all.find(test); assert.ok(found, what); return found; };
  const toggle = (all: Node[]) => find(all, node => node.type === "input" && node.props.type === "checkbox", "the Activity toggle");
  const row = (all: Node[]) => find(all, node => node.props["data-testid"] === "cause-v2-show-username", "the Activity row");
  const claimLink = (all: Node[]) => all.find(node => node.props["data-testid"] === "cause-v2-claim-username");
  const confirmButton = (all: Node[]) => all.find(node => node.props["data-testid"] === "cause-v2-confirm-donation");
  const claimSheet = (all: Node[]) => find(all, node => node.type === stubs.CauseSheet && node.props.title === t("Choose a username"), "the claim sheet");
  const claimForm = (all: Node[]) => find(all, node => node.type === stubs.UsernameOnboarding, "the claim form").props.sheet as ClaimSheet;
  async function openClaim() {
    const all = await settle();
    (claimLink(all)!.props.onClick as () => void)();
    return settle();
  }
  /** One Donate tap (K2): it prepares the amount on screen and confirms it. Answers the last confirm sent. */
  async function confirm() {
    const all = await settle();
    const button = find(all, node => node.props["data-testid"] === "cause-v2-confirm-donation", "Donate");
    assert.equal(button.props.disabled, false, "Donate is enabled");
    (button.props.onClick as () => void)();
    for (let n = 0; n < 5; n++) await flush();
    return calls.confirms.at(-1);
  }
  const tipPill = (all: Node[]) => all.find(node => node.props["data-testid"] === "cause-v2-tip-pill");
  const tipSheet = (all: Node[]) => find(all, node => node.type === stubs.CauseSheet && node.props.title === t("Add an extra tip"), "the tip sheet");
  /** Opens the tip sheet from the pill and adds the tip the donor typed. */
  async function addTip(usd: string) {
    let all = await settle();
    (find(all, node => node.props["data-testid"] === "cause-v2-tip-pill", "the tip pill").props.onClick as () => void)();
    all = await settle();
    assert.equal(tipSheet(all).props.open, true, "the tip sheet opens over Donate");
    (find(all, node => node.type === stubs.DonateTipBody, "the tip form").props.onAdd as (tip: { amount: string; typed: string }) => void)({ amount: usd, typed: "" });
    return settle();
  }
  const tipStatus = (all: Node[]) => all.find(node => node.props["data-testid"] === "cause-v2-tip-status");
  return { settle, toggle, row, claimLink, confirmButton, claimSheet, claimForm, openClaim, confirm, calls, account, t, stubs, organizerLookups, posters,
    timers, delays, page, tipPill, tipSheet, addTip, tipStatus, session };
}

test("Donate: \"Donate anonymously\" starts unticked, so Donate sends showName = true; ticked, it sends Anonymous", async () => {
  const ui = review({ handle: "rina_p" });
  let all = await ui.settle();
  assert.equal(ui.calls.handleLookups, 1);
  const box = ui.toggle(all);
  assert.equal(box.props.checked, false, "unticked by default: the donor is shown by @username");
  assert.equal(box.props.disabled, false, "the donor can tick it");
  // R9: the box says what it does, the same either way.
  assert.equal(text(ui.row(all)), "Donate anonymouslyHide my name and photo.");
  assert.equal(ui.claimLink(all), undefined, "a donor with a username is not asked to claim one");
  assert.deepEqual(ui.calls.prepares, [], "nothing is prepared before Donate");
  assert.deepEqual(plain(await ui.confirm()), [INTENT, true], "unticked sends showName = true");
  assert.deepEqual(ui.calls.prepares, ["10.00"], "one tap: the amount on screen is prepared, then confirmed");
  const anon = review({ handle: "rina_p" });
  all = await anon.settle();
  (anon.toggle(all).props.onChange as (event: { target: { checked: boolean } }) => void)({ target: { checked: true } });
  all = await anon.settle();
  assert.equal(anon.toggle(all).props.checked, true);
  assert.doesNotMatch(text(anon.row(all)), /rina_p/, "the box never names the donor");
  assert.deepEqual(plain(await anon.confirm()), [INTENT, false], "ticked sends the anonymous flag");
  assert.deepEqual(anon.calls.routes, ["/donate/v2-4/success"]);
  assert.deepEqual(ui.calls.routes, ["/donate/v2-4/success"]);
});

test("Donate shows every fee at entry in the contract's split, and the pay panel says what the tap pays", async () => {
  const ui = review({ handle: "rina_p" });
  const all = await ui.settle();
  const fees = text(all.find(node => node.props["data-testid"] === "cause-v2-donate-fees"));
  // $10 at a 5% organizer fee: $0.50, then Salapi's one fee, the contract's $0.10 and $0.10 (Ariq, 25 Dec 2026).
  assert.equal(fees, "MA@maria_sOrganizer fee$0.505%SalapiPlatform fee$0.202%");
  assert.equal(youPay(all), "$10.00");
  assert.ok(all.some(node => node.type === "small" && text(node) === "From Salapi balance"));
  assert.equal(ui.tipPill(all), undefined, "an XLM cause has no tip pill: the tip router moves USDC");
  assert.ok(!all.some(node => node.props["data-testid"] === "cause-v2-donate-review"), "no Review step");
});

test("a Donate in flight is Figma 48a Sending (owner decision 9 Dec 2026): no header, back or button; its lines change after 15 s", async () => {
  const answer = deferred<unknown>();
  const ui = review({ handle: "rina_p", account: { ...stellarAccount(), confirm: () => answer.promise } as unknown as ReturnType<typeof stellarAccount> });
  let all = await ui.settle();
  assert.ok(!all.some(node => node.props["data-testid"] === "cause-v2-donate-sending"), "Donate before the press");
  void (ui.confirmButton(all)!.props.onClick as () => Promise<void>)();
  all = await ui.settle();
  const screen = all.find(node => node.props["data-testid"] === "cause-v2-donate-sending");
  assert.ok(screen, "Sending replaces Donate once the donation is prepared");
  assert.equal(ui.confirmButton(all), undefined, "no Donate button while it sends");
  assert.ok(!all.some(node => node.props["aria-label"] === "Back"), "no back while it sends");
  assert.ok(all.some(node => typeof node.type === "function" && node.type.name === "SendingMark"), "the source mark");
  assert.ok(all.some(node => typeof node.type === "function" && node.type.name === "PoweredBy"), "Powered by Stellar on top");
  assert.equal(text(screen), "Sending $10 to Roofs for BantayanKeep this page open.");
  assert.ok(!/Toggle|Donate anonymously/.test(text(screen)));
  assert.equal(ui.delays.filter(delay => delay === 15_000).length, 1, "one 15 s timer");
  ui.timers[ui.delays.indexOf(15_000)]();
  all = await ui.settle();
  const slow = all.find(node => node.props["data-testid"] === "cause-v2-donate-sending")!;
  assert.equal(text(slow), "Still sending to StellarThis is taking longer than usual. Keep this page open and don’t donate again.");
  // The answer opens Thank you in place (the address follows; no second page load).
  answer.resolve({ ok: true, hash: TX });
  all = await ui.settle();
  assert.ok(!all.some(node => node.props["data-testid"] === "cause-v2-donate-sending"));
  assert.ok(all.some(node => node.props["data-testid"] === "cause-v2-donate-success"), "Thank you in place");
  assert.deepEqual(ui.calls.routes, ["/donate/v2-4/success"]);
});

test("while the username lookup answers, Donate says it is checking: no Claim link, no flip, and Donate waits", async () => {
  const lookup = deferred<string | null>();
  const ui = review({ handle: lookup.promise });
  let all = await ui.settle();
  assert.match(text(ui.row(all)), /Checking your username…/);
  assert.doesNotMatch(text(ui.row(all)), /Anonymous|rina_p|Hide/);
  assert.equal(ui.claimLink(all), undefined);
  assert.equal(ui.toggle(all).props.checked, false);
  assert.equal(ui.toggle(all).props.disabled, true);
  assert.equal(ui.confirmButton(all)?.props.disabled, true, "Donate waits for the answer");
  lookup.resolve("rina_p");
  all = await ui.settle();
  assert.equal(ui.toggle(all).props.checked, false);
  assert.equal(ui.toggle(all).props.disabled, false);
  assert.match(text(ui.row(all)), /Hide my name and photo\./);
  assert.equal(ui.confirmButton(all)?.props.disabled, false);
  // Without a username the answer brings the Claim link, still without any flip of the toggle.
  const none = deferred<string | null>();
  const other = review({ handle: none.promise });
  assert.equal(other.claimLink(await other.settle()), undefined);
  none.resolve(null);
  const after = await other.settle();
  assert.ok(other.claimLink(after));
  assert.equal(other.toggle(after).props.checked, false);
});

test("ticked then unticked again, Donate is back to showing the name", async () => {
  const ui = review({ handle: "rina_p" });
  let all = await ui.settle();
  (ui.toggle(all).props.onChange as (event: unknown) => void)({ target: { checked: true } });
  all = await ui.settle();
  (ui.toggle(all).props.onChange as (event: unknown) => void)({ target: { checked: false } });
  all = await ui.settle();
  assert.equal(ui.toggle(all).props.checked, false);
  assert.deepEqual(plain(await ui.confirm()), [INTENT, true]);
});

test("a donor without a @username is Anonymous: the box is disabled, with Claim a username", async () => {
  const ui = review({ handle: null });
  const all = await ui.settle();
  const box = ui.toggle(all);
  assert.equal(box.props.checked, false);
  assert.equal(box.props.disabled, true);
  assert.match(text(ui.row(all)), /^Donate anonymously/);
  assert.match(text(ui.row(all)), /You appear as Anonymous\./);
  const link = ui.claimLink(all);
  assert.ok(link, "Claim a username is a button in the row");
  assert.equal(text(link), "Claim a username to show it.");
  assert.equal(ui.claimSheet(all).props.open, false);
  assert.deepEqual(plain(await ui.confirm()), [INTENT, false]);
});

test("Claim a username opens the claim sheet over Donate; Cancel with nothing sent leaves the donor Anonymous", async () => {
  const ui = review({ handle: null });
  let all = await ui.openClaim();
  assert.equal(ui.claimSheet(all).props.open, true, "the sheet opens in place");
  assert.ok(all.some(node => node.props["data-testid"] === "cause-v2-donate-amount"), "Donate stays underneath");
  assert.equal(ui.confirmButton(all)?.props.disabled, false, "the button is on screen, but a tap waits for the sheet (claiming)");
  ui.claimForm(all).onCancel(false);
  all = await ui.settle();
  assert.equal(ui.claimSheet(all).props.open, false);
  assert.equal(ui.toggle(all).props.checked, false);
  assert.equal(ui.toggle(all).props.disabled, true);
  assert.deepEqual(ui.calls.routes, [], "nothing navigated, so the amount is kept");
  assert.deepEqual(ui.calls.prepares, [], "nothing is prepared while the sheet is open");
  assert.deepEqual(plain(await ui.confirm()), [INTENT, false]);
  assert.deepEqual(ui.calls.routes, ["/donate/v2-4/success"]);
});

test("a username registered in the sheet: the box stays unticked, and Donate prepares after it so Stellar accepts it", async () => {
  const ui = review({ handle: null });
  let all = await ui.openClaim();
  const sheet = ui.claimForm(all);
  // The claim: UsernameOnboarding reports it is writing, the registration is sent from the donor's account, then the name.
  sheet.onBusy?.(true);
  ui.account.register();
  sheet.onBusy?.(false);
  sheet.onClaimed("new_name", true);
  all = await ui.settle();
  assert.equal(ui.claimSheet(all).props.open, false, "the sheet closes after the claim");
  assert.deepEqual(ui.calls.prepares, [], "nothing was prepared before the claim, so nothing is given up");
  assert.equal(ui.toggle(all).props.checked, false, "claiming a username never ticks or unticks the box (owner, 7 Dec 2026)");
  assert.equal(ui.toggle(all).props.disabled, false);
  assert.match(text(ui.row(all)), /Hide my name and photo\./);
  assert.equal(ui.claimLink(all), undefined);
  assert.ok(ui.calls.focused.includes("cause-v2-show-username"), "focus returns to the toggle, not the Claim link that is gone");
  assert.deepEqual(plain(await ui.confirm()), [INTENT, true]);
  assert.deepEqual(ui.calls.routes, ["/donate/v2-4/success"], "accepted on Stellar: Success, not 'did not accept this transaction'");
});

test("a confirm refused before submission (expired, or used in another tab) stays on Donate, and the next tap prepares a new intent", async () => {
  const account = stellarAccount();
  const ui = review({ handle: "rina_p", account: { ...account, confirm(intentId: string) {
    account.state.sent.push(intentId);
    return { ok: false, error: "This confirmation expired or was already used. Review the action again." };
  } } as ReturnType<typeof stellarAccount> });
  assert.deepEqual(plain(await ui.confirm()), [INTENT, true]);
  let all = await ui.settle();
  assert.ok(all.some(node => node.props.role === "alert" && /expired or was already used/.test(text(node))), "Donate says why");
  assert.deepEqual(ui.calls.routes, [], "nothing pending: no Success");
  assert.equal(ui.confirmButton(all)?.props.disabled, false);
  await ui.confirm();
  all = await ui.settle();
  assert.deepEqual(ui.calls.prepares, ["10.00", "10.00"]);
  assert.deepEqual(ui.calls.confirms.map(args => args[0]), [INTENT, "intent-2"], "an intent is never confirmed twice");
});

test("a prepared donation whose figures differ from the rows is given up, and nothing is sent", async () => {
  const ui = review({ handle: "rina_p", prepareResult: { ...PREVIEW, organizerFeeStroops: "40000000", netStroops: "352000000" } });
  await ui.confirm();
  const all = await ui.settle();
  assert.deepEqual(ui.calls.confirms, [], "never confirmed");
  assert.deepEqual(ui.account.state.cancelled, [INTENT], "the intent is given up");
  assert.ok(all.some(node => node.props.role === "alert" && text(node) === "The prepared donation does not match this screen. Nothing was sent."));
  assert.equal(ui.confirmButton(all)?.props.disabled, false, "the donor may try again");
});

test("an account that already had its username: nothing was sent, and Donate shows them by it", async () => {
  const ui = review({ handle: null });
  let all = await ui.openClaim();
  ui.claimForm(all).onClaimed("had_name", false);
  all = await ui.settle();
  assert.deepEqual(ui.calls.prepares, []);
  assert.match(text(ui.row(all)), /Hide my name and photo\./);
  assert.equal(ui.toggle(all).props.checked, false);
  assert.deepEqual(plain(await ui.confirm()), [INTENT, true]);
  assert.deepEqual(ui.calls.routes, ["/donate/v2-4/success"]);
});

test("a claim sent but not finished (cancelled while pending or failed): Donate prepares after it, still Anonymous", async () => {
  const ui = review({ handle: null });
  let all = await ui.openClaim();
  const sheet = ui.claimForm(all);
  sheet.onBusy?.(true);
  ui.account.register();
  sheet.onBusy?.(false);
  sheet.onCancel(true);
  all = await ui.settle();
  assert.deepEqual(ui.calls.prepares, []);
  assert.equal(ui.toggle(all).props.checked, false, "still Anonymous");
  assert.deepEqual(plain(await ui.confirm()), [INTENT, false]);
  assert.deepEqual(ui.calls.routes, ["/donate/v2-4/success"]);
});

test("if Donate's prepare finds the balance short, Donate says so under the amount and confirms nothing", async () => {
  const ui = review({ handle: null, prepareResult: { ok: false, code: "insufficient_balance", error: "Not enough", reason: "balance",
    spendableStroops: "1000", limitStroops: "1000", reserveStroops: "10000000", feeStroops: "120000" } });
  await ui.confirm();
  const all = await ui.settle();
  assert.ok(all.some(node => node.props.role === "status" && /more than your Salapi balance/.test(text(node))));
  assert.equal(ui.confirmButton(all)?.props.disabled, true, "no Donate until the amount fits");
  assert.deepEqual(ui.calls.confirms, []);
});

test("the claim sheet cannot be closed while a claim is being written", async () => {
  const ui = review({ handle: null });
  let all = await ui.openClaim();
  ui.claimForm(all).onBusy?.(true);
  (ui.claimSheet(all).props.onClose as () => void)();
  all = await ui.settle();
  assert.equal(ui.claimSheet(all).props.open, true, "overlay or Escape does not drop the claim's answer");
  ui.claimForm(all).onBusy?.(false);
  (ui.claimSheet(all).props.onClose as () => void)();
  all = await ui.settle();
  assert.equal(ui.claimSheet(all).props.open, false);
});

test("Indonesian and Tagalog Donate: the box's line and Claim read in the app language", async () => {
  for (const [locale, claim, line] of [
    ["id", "Klaim username untuk menampilkannya.", causeCopy("id")("Hide my name and photo.")],
    ["tl", "Kumuha ng username para maipakita ito.", causeCopy("tl")("Hide my name and photo.")],
  ] as const) {
    assert.notEqual(line, "Hide my name and photo.", locale);
    const without = review({ locale, handle: null });
    assert.equal(text(without.claimLink(await without.settle())), claim);
    const named = review({ locale, handle: "rina_p" });
    assert.ok(text(named.row(await named.settle())).endsWith(line), locale);
  }
});

test("the Donate box reads \"Donate anonymously\" in all 4 languages", async () => {
  const labels = { en: "Donate anonymously", tl: "Mag-donate bilang anonymous", id: "Donasi sebagai anonim", vi: "Quyên góp ẩn danh" } as const;
  for (const [locale, label] of Object.entries(labels) as Array<[Locale, string]>) {
    const t = causeCopy(locale);
    assert.equal(t("Donate anonymously"), label, locale);
    for (const key of ["Hide my name and photo.", "hide my name and photo"] as const) {
      const line = t(key);
      assert.ok(line.length > 0 && (locale === "en" || line !== key), `${locale}: ${key}`);
    }
    const ui = review({ locale, handle: "rina_p" });
    const all = await ui.settle();
    assert.equal(text(ui.row(all)), `${label}${t("Hide my name and photo.")}`, locale);
  }
});

test("Arrives instantly is the Cause receives row's own line, not a pill floating over the page", async () => {
  const ui = review({ locale: "id", handle: "rina_p" });
  const all = await ui.settle();
  const receives = all.find(node => node.props.className === "rowMain" && text(node).startsWith("Untuk galang dana"));
  assert.ok(receives, "the Cause receives label");
  assert.deepEqual(plain(nodes(receives.props.children).map(node => [node.type, text(node)])),
    [["strong", "Untuk galang dana"], ["small", "Tiba seketika."]]);
  const bar = all.find(node => String(node.props.className).startsWith("ctaBar"));
  assert.ok(bar);
  assert.ok(!nodes(bar.props.children).some(node => node.type === "p"), "the bar holds no floating note");
});

// ---------------------------------------------------------------------------------------------------------------
// K1 (Ariq, 19 Dec 2026, mockup R9): the donor's extra tip for the organizer, its own payment after the donation.
// ---------------------------------------------------------------------------------------------------------------

test("the tip pill: on a USDC cause, to a donor who is not the organizer, while tips work; hidden otherwise", async () => {
  const shown = review({ usdc: true, handle: "rina_p" });
  assert.equal(text(shown.tipPill(await shown.settle())), "Add an extra tip");
  const cases: Array<[string, Parameters<typeof review>[0]]> = [
    ["an XLM cause", { usdc: false, handle: "rina_p" }],
    ["tips unavailable", { usdc: true, handle: "rina_p", tips: { available: false } }],
    ["the donor is the organizer", { usdc: true, handle: "maria_s" }],
    ["an organizer without a @username", { usdc: true, handle: "rina_p", organizerUsername: null }],
    ["an earlier tip to this organizer still unresolved in this tab", { usdc: true, handle: "rina_p",
      session: sessionStore([[organizerTip.unresolvedTipKey(OWNER, ORGANIZER), JSON.stringify({ intentId: "tip-0", hash: null })]]) }],
  ];
  for (const [label, options] of cases) {
    const ui = review(options);
    const all = await ui.settle();
    assert.equal(ui.tipPill(all), undefined, label);
    assert.ok(ui.confirmButton(all), `${label}: Donate still works`);
  }
});

test("the tip's line is there from the first paint: the button waits, off, then a short line takes its place when no tip can be offered", async () => {
  const lookup = deferred<string | null>();
  const ui = review({ usdc: true, handle: lookup.promise });
  let all = await ui.settle();
  assert.equal(text(ui.tipPill(all)), "Add an extra tip");
  assert.equal(ui.tipPill(all)?.props.disabled, true, "off until the answers are here");
  lookup.resolve("rina_p");
  all = await ui.settle();
  assert.equal(ui.tipPill(all)?.props.disabled, false);
  const note = (nodesOf: Node[]) => text(nodesOf.find(node => node.props["data-testid"] === "cause-v2-tip-note"));
  assert.equal(note(await review({ usdc: true, handle: "maria_s" }).settle()), "You run this cause");
  assert.equal(note(await review({ usdc: true, handle: "rina_p", tips: { available: false } }).settle()), "Tips unavailable right now");
  // The route knows an organizer opening their own cause before the first paint: no line at all, so no hole.
  all = await review({ usdc: true, handle: "maria_s", ownCause: true }).settle();
  assert.equal(note(all), "");
  assert.equal(all.find(node => node.props["data-tall"] !== undefined), undefined);
});

test("a cause with no organizer fee reads \"No organizer fee\" $0.00, and still offers the tip", async () => {
  const ui = review({ usdc: true, handle: "rina_p", organizerFeeBps: 0 });
  const all = await ui.settle();
  const fees = text(all.find(node => node.props["data-testid"] === "cause-v2-donate-fees"));
  assert.ok(fees.startsWith("MA@maria_sNo organizer feeAdd an extra tip$0.00SalapiPlatform fee"), fees);
  assert.ok(ui.tipPill(all), "the pill stays");
  assert.deepEqual(plain(await ui.confirm()), [INTENT, true], "the exact USDC split matches the rows: sent");
});

test("a tip chosen on the sheet: the pay panel adds it; Donate sends the donation first, then the tip on its own through the router", async () => {
  const ui = review({ usdc: true, handle: "rina_p" });
  let all = await ui.addTip("1.50");
  assert.equal(ui.tipSheet(all).props.open, false, "the sheet closes");
  assert.equal(text(ui.tipPill(all)), "Extra tip $1.50");
  assert.equal(youPay(all), "$11.50", "donation and tip");
  assert.ok(all.some(node => node.type === "small" && text(node) === "incl. $1.50 tip"));
  // Its 2% is under the tip, and the fee row is the $10 donation's alone, and says so (owner, 26 Dec 2026).
  assert.equal(text(all.find(node => node.props["data-testid"] === "cause-v2-donate-fees")),
    "MA@maria_sOrganizer feeExtra tip $1.50Edit$0.505%$1.47 to @maria_s, $0.03 to Salapi (2%)SalapiPlatform fee on your donation$0.202%");
  assert.deepEqual(plain(await ui.confirm()), [INTENT, true]);
  all = await ui.settle();
  assert.deepEqual(ui.calls.prepares, ["10.00"], "the donation is the amount alone");
  assert.deepEqual(ui.calls.order, [`donation ${INTENT}`, "tip prepare 1.50", "tip tip-1"], "the tip only after the donation confirmed");
  assert.deepEqual(plain(ui.calls.tipPrepares), [["maria_s", "1.50", ORGANIZER, true]], "shown by name, as on the donation");
  assert.deepEqual(plain(ui.calls.tipConfirms), [["tip-1", "USDC", ORGANIZER, true]]);
  const status = ui.tipStatus(all);
  assert.equal(status?.props["data-state"], "sent");
  assert.equal(text(status), "Tip sent$1.47 to @maria_s, $0.03 to Salapi (2%)");
  assert.equal(ui.session.map.get(organizerTip.unresolvedTipKey(OWNER, ORGANIZER)), undefined, "no unresolved marker left");
  // Ticked, the tip follows: Anonymous on the donation and on the tip.
  const anon = review({ usdc: true, handle: "rina_p" });
  all = await anon.addTip("1.00");
  (anon.toggle(all).props.onChange as (event: unknown) => void)({ target: { checked: true } });
  assert.deepEqual(plain(await anon.confirm()), [INTENT, false]);
  await anon.settle();
  assert.deepEqual(plain(anon.calls.tipPrepares), [["maria_s", "1.00", ORGANIZER, false]]);
  // "No tip" clears it: the donation goes alone.
  const none = review({ usdc: true, handle: "rina_p" });
  await none.addTip("2");
  all = await none.settle();
  (none.tipPill(all)!.props.onClick as () => void)();
  all = await none.settle();
  (all.find(node => node.type === none.stubs.DonateTipBody)!.props.onNoTip as () => void)();
  all = await none.settle();
  assert.equal(text(none.tipPill(all)), "Add an extra tip");
  await none.confirm();
  await none.settle();
  assert.deepEqual(none.calls.tipPrepares, []);
});

test("a tip that fails leaves the donation confirmed and offers Send tip for the tip alone; the donation is never sent again", async () => {
  let refused = 1;
  const ui = review({ usdc: true, handle: "rina_p", tips: { confirm: () => refused-- > 0
    ? { ok: false, pending: false, error: "Stellar Testnet did not accept this transaction." }
    : { ok: true, hash: TIP_TX, tipId: "tip-row-1", routed: true } } });
  await ui.addTip("1");
  await ui.confirm();
  let all = await ui.settle();
  assert.ok(all.some(node => node.props["data-testid"] === "cause-v2-donate-success"), "Thank you: the donation stands");
  let status = ui.tipStatus(all);
  assert.equal(status?.props["data-state"], "failed");
  assert.equal(text(status), "Tip not sentStellar Testnet did not accept this transaction.Send tip");
  const retry = all.find(node => node.props["data-testid"] === "cause-v2-tip-retry");
  assert.ok(retry, "Send tip, for the tip alone");
  (retry.props.onClick as () => void)();
  all = await ui.settle();
  status = ui.tipStatus(all);
  assert.equal(status?.props["data-state"], "sent");
  assert.deepEqual(ui.calls.prepares, ["10.00"], "the donation was prepared once");
  assert.deepEqual(ui.calls.confirms.length, 1, "and confirmed once");
  assert.deepEqual(ui.account.state.sent, [INTENT]);
  assert.deepEqual(plain(ui.calls.tipConfirms.map(args => args[0])), ["tip-1", "tip-2"], "a fresh tip intent for the retry");
});

test("a tip whose answer is pending is only checked, never sent again, until Stellar says how it went", async () => {
  // Stellar is asked once at once (a Confirm sent again answers with its earlier submission, 20 Dec 2026): still settling.
  let checks = 0;
  const ui = review({ usdc: true, handle: "rina_p", tips: { confirm: () => ({ ok: false, pending: true, hash: TIP_TX, error: "Still settling." }),
    check: () => checks++ === 0 ? { ok: false, pending: true, hash: TIP_TX, error: "Still settling." } : { ok: true } } });
  await ui.addTip("1");
  await ui.confirm();
  let all = await ui.settle();
  let status = ui.tipStatus(all);
  assert.equal(status?.props["data-state"], "pending");
  assert.equal(all.find(node => node.props["data-testid"] === "cause-v2-tip-retry"), undefined, "no Send tip while it may still land");
  assert.deepEqual(plain(JSON.parse(ui.session.map.get(organizerTip.unresolvedTipKey(OWNER, ORGANIZER))!)), { intentId: "tip-1", hash: TIP_TX },
    "the marker keeps the organizer's profile from offering another tip meanwhile");
  (all.find(node => node.props["data-testid"] === "cause-v2-tip-check")!.props.onClick as () => void)();
  all = await ui.settle();
  status = ui.tipStatus(all);
  assert.equal(status?.props["data-state"], "sent");
  assert.equal(ui.calls.tipChecks, 2);
  assert.deepEqual(ui.calls.tipConfirms.length, 1, "checked, never confirmed again");
  assert.equal(ui.session.map.get(organizerTip.unresolvedTipKey(OWNER, ORGANIZER)), undefined);
});

// salapi.app, 20 Dec 2026: a $2 tip went through while its Confirm was answered again with "already used". Confirm now
// answers that with the earlier submission; the screen asks Stellar at once and the tip reads as sent, with no Send tip.
test("a tip whose Confirm answers with an earlier submission reads as sent after one check, and is never sent again", async () => {
  const ui = review({ usdc: true, handle: "rina_p", tips: { confirm: () => ({ ok: false, pending: true, hash: TIP_TX, receiptId: "tip-1",
    error: `Transaction status is unknown. Do not resubmit. Check Testnet hash ${TIP_TX}.` }) } });
  await ui.addTip("1");
  await ui.confirm();
  const all = await ui.settle();
  assert.equal(ui.tipStatus(all)?.props["data-state"], "sent");
  assert.equal(all.find(node => node.props["data-testid"] === "cause-v2-tip-retry"), undefined, "no Send tip");
  assert.equal(ui.calls.tipChecks, 1); assert.equal(ui.calls.tipConfirms.length, 1);
  assert.equal(ui.session.map.get(organizerTip.unresolvedTipKey(OWNER, ORGANIZER)), undefined);
});

test("a tip whose status could not be read (pending, no hash) is unknown: no Send tip, the marker stays", async () => {
  const ui = review({ usdc: true, handle: "rina_p", tips: { confirm: () => ({ ok: false, pending: true, hash: null, link: null, receiptId: null,
    error: "The status check is unavailable. The original transaction remains unresolved; do not submit again." }) } });
  await ui.addTip("1");
  await ui.confirm();
  const all = await ui.settle();
  const status = ui.tipStatus(all);
  assert.equal(status?.props["data-state"], "unknown");
  assert.match(text(status), /Tip status unknown/); assert.doesNotMatch(text(status), /Tip not sent/);
  assert.equal(all.find(node => node.props["data-testid"] === "cause-v2-tip-retry"), undefined, "no Send tip while it may have gone");
  assert.equal(ui.calls.tipChecks, 0);
  assert.notEqual(ui.session.map.get(organizerTip.unresolvedTipKey(OWNER, ORGANIZER)), undefined, "the marker blocks another tip");
});

test("a submitted tip that never landed reads as not sent once Stellar says so, and may be sent again", async () => {
  let checks = 0;
  const ui = review({ usdc: true, handle: "rina_p", tips: { confirm: () => ({ ok: false, pending: true, hash: TIP_TX, error: "Still settling." }),
    check: () => checks++ === 0 ? { ok: false, pending: true, hash: TIP_TX, error: "Still settling." }
      : { ok: false, expired: true, error: "This transaction expired before it reached Testnet. Nothing was sent." } } });
  await ui.addTip("1");
  await ui.confirm();
  let all = await ui.settle();
  assert.equal(ui.tipStatus(all)?.props["data-state"], "pending");
  (all.find(node => node.props["data-testid"] === "cause-v2-tip-check")!.props.onClick as () => void)();
  all = await ui.settle();
  assert.equal(text(ui.tipStatus(all)), "Tip not sentThis transaction expired before it reached Testnet. Nothing was sent.Send tip");
  assert.equal(ui.session.map.get(organizerTip.unresolvedTipKey(OWNER, ORGANIZER)), undefined);
});

// 26 Dec 2026: Review refuses a new tip while an earlier one to the same organizer has no known result. The screen said only
// "failed" with Send tip, which was refused again each time.
test("an earlier tip whose result nobody knows is checked here first, and its result is never the new tip's", async () => {
  const receiptId = "33333333-3333-4333-8333-333333333333", held = { ok: false, pending: true, hash: OTHER_TX, receiptId, error: "An earlier transfer is still being checked. Nothing new was sent." };
  const tipTx = { ok: true, hash: OTHER_TX }, expired = { ok: false, expired: true, error: "This transaction expired before it reached Testnet. Nothing was sent." };
  for (const [answer, said] of [[tipTx, "Your earlier tip went through. This $1 tip was not sent."], [expired, "Your earlier tip was not sent. This $1 tip was not sent either."]] as const) {
    let known = false;
    const ui = review({ usdc: true, handle: "rina_p", tips: { check: (...asked) => { assert.deepEqual(asked, [receiptId, OTHER_TX]); return known ? answer : { ok: false, pending: true, hash: OTHER_TX, error: "Unknown" }; },
      prepare: (_usd, showUsername) => known ? { ok: true, intentId: "tip-new", asset: "USDC", amountUnits: "10000000", recipient: ORGANIZER, showUsername, sender: "GDONORWALLET" } : held } });
    const marker = () => ui.session.map.get(organizerTip.unresolvedTipKey(OWNER, ORGANIZER));
    const press = async (id: string) => { (nodes(ui.tipStatus(await ui.settle()) as React.ReactElement).find(node => node.props["data-testid"] === id)!.props.onClick as () => void)(); return ui.settle(); };
    await ui.addTip("1");
    await ui.confirm();
    const waiting = "Tip not sentAn earlier tip is still being checked. This $1 tip was not sent.Check earlier tip";
    assert.equal(text(ui.tipStatus(await ui.settle())), waiting);
    assert.deepEqual(plain(JSON.parse(marker()!)), { intentId: receiptId, hash: OTHER_TX }, "the organizer's profile offers the same check");
    // Still unknown: nothing changes, and there is no Send tip.
    assert.equal(text(ui.tipStatus(await press("cause-v2-tip-check"))), waiting);
    known = true;
    assert.equal(text(ui.tipStatus(await press("cause-v2-tip-check"))), `Tip not sent${said}Send tip`);
    assert.equal(marker(), undefined);
    assert.deepEqual(ui.calls.tipConfirms, [], "nothing was sent for the new tip yet");
    assert.equal(ui.tipStatus(await press("cause-v2-tip-retry"))?.props["data-state"], "sent");
    assert.deepEqual(plain(ui.calls.tipConfirms.map(args => args[0])), ["tip-new"]);
  }
});

test("a prepared tip that is not the one chosen is given up and never confirmed", async () => {
  const ui = review({ usdc: true, handle: "rina_p", tips: { prepare: (usd, showUsername) => ({ ok: true, intentId: "tip-1", asset: "USDC",
    amountUnits: "20000000", recipient: ORGANIZER, showUsername, sender: "GDONORWALLET" }) } });
  await ui.addTip("1");
  await ui.confirm();
  const all = await ui.settle();
  assert.equal(ui.tipStatus(all)?.props["data-state"], "failed");
  assert.match(text(ui.tipStatus(all)), /The prepared tip does not match this screen\. Nothing was sent\./);
  assert.deepEqual(ui.calls.cancelledSends, ["tip-1"]);
  assert.deepEqual(ui.calls.tipConfirms, []);
});

test("a donation still settling holds its tip: nothing is sent for the tip until the donation is known", async () => {
  const account = stellarAccount();
  const ui = review({ usdc: true, handle: "rina_p", check: async () => ({ ok: false, pending: true, error: "Still settling." }),
    account: { ...account, confirm(intentId: string) { account.state.sent.push(intentId);
      return { ok: false, pending: true, hash: TX, link: "", error: "Still settling." }; } } as ReturnType<typeof stellarAccount> });
  await ui.addTip("1");
  await ui.confirm();
  const all = await ui.settle();
  assert.deepEqual(ui.calls.routes, ["/donate/v2-4/success"], "the donation's status opens");
  assert.equal(text(all.find(node => node.props["data-testid"] === "cause-v2-tip-held")),
    "Your $1 tip is not sent. You can send it once the donation confirms.");
  assert.deepEqual(ui.calls.tipPrepares, [], "nothing prepared for the tip");
  assert.deepEqual(ui.calls.ahead, [], "and the cause is not read as if the gift were counted");
});

// ---------------------------------------------------------------------------------------------------------------
// Stored rows: the real Activity reader (lib/server/causeV2Activity.ts) over an in-memory Supabase.
// ---------------------------------------------------------------------------------------------------------------

const CONTRACT = "CD6BAEMDNX7DMIGPSVMQTRXB6UHP45JG7BIICBK73P75QESBW6D5TPIA";
const hash = (n: number) => n.toString(16).padStart(64, "0");
const owner = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const WALLETS = ["GBNLHGO5OMUC32EQYVU5NQBS5MHTO63VJWZU7UJV4G2R3ZSSLMC47SAT", "GAKZLTZFGSSM372XUKW2ZIJ5GSHVVIW5BYZIKIXRW2BW4MM6TUI5536Y",
  "GDWYDMY2WDL4MCKMYQ6CWZJP526K6YHLRK3EG6IF2IJTX3EHZU3RRB72", "GCUBT6T7SMQKJE5L2TJLUQQPSBBU5GVHALGLWWECEJUIV2YFFCSXGHY7"];
const NOW = 1_796_352_267n;
function operation(n: number, campaignId: string, minutes: number) {
  return { contract_id: CONTRACT, owner_id: owner(n), wallet_address: WALLETS[n - 1], campaign_id: campaignId, action: "donate", status: "confirmed",
    transaction_hash: hash(n), confirmed_at: new Date((Number(NOW) - minutes * 60) * 1000).toISOString(),
    receipt: { campaignId, action: "donate", amountUsd: "10.00", grossStroops: "400000000" } };
}

function store() {
  // Cause 4: donation 1 confirmed today with the toggle turned OFF, donation 2 with it left ON.
  // Cause 5: donations made before 4 Dec: 3 has no display row at all, 4 was stored with show_username false (old default).
  const db: Record<string, Record<string, unknown>[]> = {
    cause_campaign_v2_operations: [operation(1, "4", 1), operation(2, "4", 2), operation(3, "5", 3), operation(4, "5", 4)],
    cause_v2_donor_display: [{ contract_id: CONTRACT, transaction_hash: hash(4), campaign_id: "5", owner_id: owner(4), show_username: false }],
    wallets: [1, 2, 3, 4].map(n => ({ user_id: owner(n), public_key: WALLETS[n - 1], username: ["rina_p", "ben_g", "cora_l", "dani_v"][n - 1] })),
  };
  const queries: Array<{ table: string; filters: Array<[string, unknown]> }> = [];
  const photoLookups: Array<Map<string, string>> = [];
  const admin = {
    from(table: string) {
      const filters: Array<[string, (row: Record<string, unknown>) => boolean, unknown]> = [];
      let order: string | null = null;
      const answer = () => {
        queries.push({ table, filters: filters.map(([column, , value]) => [column, value]) });
        const rows = (db[table] ?? []).filter(row => filters.every(([, keep]) => keep(row)));
        if (order) rows.sort((a, b) => String(b[order!]).localeCompare(String(a[order!])));
        return Promise.resolve({ data: rows, error: null });
      };
      const builder = {
        select: () => builder,
        eq(column: string, value: unknown) { filters.push([column, row => row[column] === value, value]); return builder; },
        in(column: string, values: unknown[]) { filters.push([column, row => values.includes(row[column]), values]); return builder; },
        order(column: string) { order = column; return builder; },
        limit: () => builder,
        abortSignal: answer,
        upsert(row: Record<string, unknown>) {
          const rows = db[table] ??= [];
          const at = rows.findIndex(old => old.contract_id === row.contract_id && old.transaction_hash === row.transaction_hash);
          if (at >= 0) rows[at] = row; else rows.push(row);
          return { abortSignal: () => Promise.resolve({ error: null }) };
        },
      };
      return builder;
    },
  };
  const server = appRequire({ stubs: {
    "@/lib/local-preview": { isLocalPreview: false },
    "@/lib/supabase/admin": { createSupabaseAdmin: () => admin },
    "@/lib/supabase/env": { SUPABASE_URL: "https://fixture.supabase.co", supabaseAdminConfigured: () => true },
    "@/lib/server/e2eHarness": { harnessCauseV2Activity: async () => null },
    "@/lib/server/publicAccountPhoto": { async readPublicAccountPhotosByHandle(named: Map<string, string>) {
      photoLookups.push(new Map(named));
      return new Map([...named.keys()].map(handle => [handle, `/api/public/account-photo/${handle}?v=AAAAAAAAAAAAAAAA`]));
    } },
  } })<{
    recordCauseV2DonorDisplay(input: { ownerId: string; contractId: string; campaignId: string; transactionHash: string; showUsername: boolean }): Promise<boolean>;
    publicCauseV2Donations(contractId: string, campaignId: string): Promise<{ ok: boolean; donations: activity.CauseV2ActivityDonation[] }>;
    causeV2DonorShown(input: { ownerId: string; contractId: string; transactionHash: string }): Promise<boolean | null>;
  }>("@/lib/server/causeV2Activity");
  return { db, queries, photoLookups, server };
}

test("an explicit OFF is stored as Anonymous: no name, no photo, and no username or photo lookup for that donor", async () => {
  const s = store();
  // What Confirm stores for each Review answer (cause-v2-actions passes `showUsernameValue === true`).
  assert.equal(await s.server.recordCauseV2DonorDisplay({ ownerId: owner(1), contractId: CONTRACT, campaignId: "4", transactionHash: hash(1), showUsername: false }), true);
  assert.equal(await s.server.recordCauseV2DonorDisplay({ ownerId: owner(2), contractId: CONTRACT, campaignId: "4", transactionHash: hash(2), showUsername: true }), true);
  assert.equal(s.db.cause_v2_donor_display.find(row => row.transaction_hash === hash(1))?.show_username, false);

  const result = await s.server.publicCauseV2Donations(CONTRACT, "4");
  assert.equal(result.ok, true);
  assert.deepEqual(plain(result.donations.map(row => [row.transactionHash, row.donor, row.donorPhotoUrl ?? null])), [
    [hash(1), null, null],
    [hash(2), "@ben_g", "/api/public/account-photo/ben_g?v=AAAAAAAAAAAAAAAA"],
  ]);
  // Only opted-in owners' wallets are read, and only a shown donor's photo is looked up.
  const walletReads = s.queries.filter(query => query.table === "wallets");
  assert.deepEqual(plain(walletReads.map(query => query.filters)), [[["user_id", [owner(2)]]]]);
  assert.deepEqual(plain(s.photoLookups.map(lookup => [...lookup])), [[["ben_g", WALLETS[1]]]]);
  // The confirm action stores a name only for an explicit true.
  assert.match(read("../app/cause-v2-actions.ts"), /const showUsername = showUsernameValue === true;/);
});

// K15 (Ariq, 20 Dec 2026): Thank you opened by a reload asks the stored choice, so the gift card and poster say Anonymous.
test("the donor's own stored choice reads back for Thank you: shown only for an explicit ON of that owner", async () => {
  const s = store();
  await s.server.recordCauseV2DonorDisplay({ ownerId: owner(2), contractId: CONTRACT, campaignId: "4", transactionHash: hash(2), showUsername: true });
  assert.equal(await s.server.causeV2DonorShown({ ownerId: owner(2), contractId: CONTRACT, transactionHash: hash(2) }), true);
  assert.equal(await s.server.causeV2DonorShown({ ownerId: owner(4), contractId: CONTRACT, transactionHash: hash(4) }), false, "stored OFF");
  assert.equal(await s.server.causeV2DonorShown({ ownerId: owner(3), contractId: CONTRACT, transactionHash: hash(3) }), false, "no row is Anonymous");
  assert.equal(await s.server.causeV2DonorShown({ ownerId: owner(1), contractId: CONTRACT, transactionHash: hash(2) }), false, "another owner's row");
});

test("donations stored as Anonymous before 4 Dec still read Anonymous, with no photo lookup", async () => {
  const s = store();
  const result = await s.server.publicCauseV2Donations(CONTRACT, "5");
  assert.equal(result.ok, true);
  assert.deepEqual(plain(result.donations.map(row => [row.transactionHash, row.donor, row.donorPhotoUrl ?? null])), [[hash(3), null, null], [hash(4), null, null]]);
  assert.equal(s.queries.filter(query => query.table === "wallets").length, 0, "no wallet or username is read for Anonymous rows");
  assert.deepEqual(s.photoLookups, []);
  // Nothing rewrites stored rows: the migration keeps show_username default false and no code backfills it.
  assert.match(read("../supabase/migrations/20261203110000_cause_v2_activity.sql"), /show_username boolean not null default false/);
});

test("Home's LIVE strip shows the @username only for the donation left ON; OFF and older Anonymous rows stay Anonymous", async () => {
  const s = store();
  await s.server.recordCauseV2DonorDisplay({ ownerId: owner(1), contractId: CONTRACT, campaignId: "4", transactionHash: hash(1), showUsername: false });
  await s.server.recordCauseV2DonorDisplay({ ownerId: owner(2), contractId: CONTRACT, campaignId: "4", transactionHash: hash(2), showUsername: true });
  const asked = { usernameOf: [] as string[], photos: [] as string[][] };
  const open = (id: string): CauseV2TickerCampaign => ({ id, state: "Funding", paused: false, unlisted: false, createdAt: String(NOW - 86_400n),
    goal: "100000000000", netTotal: "1000000000", config: { fundingDeadline: String(NOW + 86_400n) } });
  const page = await readCauseV2TickerPage(["4", "5"], {
    campaigns: async ids => ({ now: NOW, campaigns: ids.map(open) }),
    operations: async id => s.db.cause_campaign_v2_operations.filter(row => row.campaign_id === id),
    // As lib/server/causeV2Ticker.ts asks: only show_username = true rows.
    displays: async hashes => s.db.cause_v2_donor_display.filter(row => row.show_username === true && hashes.includes(String(row.transaction_hash))),
    wallets: async owners => s.db.wallets.filter(row => owners.includes(String(row.user_id))),
    usernameOf: async wallet => { asked.usernameOf.push(wallet); return s.db.wallets.find(row => row.public_key === wallet)?.username ?? null; },
    photos: async wallets => { asked.photos.push([...wallets]); return new Map(wallets.map(wallet => [wallet, "AAAAAAAAAAAAAAAA"])); },
  });
  assert.deepEqual(page.causes.map(cause => [cause.id, cause.recentDonors.map(row => row.display)]), [
    ["4", [{ kind: "anonymous" }, { kind: "public_handle", handle: "ben_g", photoUrl: "/api/public/account-photo/ben_g?v=AAAAAAAAAAAAAAAA" }]],
    ["5", [{ kind: "anonymous" }, { kind: "anonymous" }]],
  ]);
  assert.deepEqual(asked.usernameOf, [WALLETS[1]]);
  assert.deepEqual(asked.photos, [[WALLETS[1]]]);
});

// ---------------------------------------------------------------------------------------------------------------
// The cause page's Activity feed (the real CauseActivityFeed, with a hooks double so its effects run).
// ---------------------------------------------------------------------------------------------------------------

const donation = (n: number, donor: string | null, photo?: string) => ({ id: hash(n), transactionHash: hash(n), donor, grossStroops: "400000000",
  amountUsd: "10.00", confirmedAt: `2026-12-0${n}T02:30:00.000Z`, ...(photo ? { donorPhotoUrl: photo } : {}) });

function causePage(session: ReturnType<typeof sessionStore>, activityRead: activity.CauseV2Activity, donorCount = 0, causeId = "4",
  viewer: string | null = OWNER, extra: Record<string, unknown> = {}) {
  const cells: unknown[] = [];
  const effects = new Map<number, Effect>();
  const scheduled = new Map<number, Effect>();
  const frames: Array<() => void> = [];
  let cursor = 0;
  const refreshes: number[] = [];
  const router = { refresh: () => refreshes.push(1) };
  const hooks = {
    useState(initial: unknown) {
      const n = cursor++;
      if (!(n in cells)) cells[n] = initial;
      return [cells[n], (value: unknown) => { cells[n] = typeof value === "function" ? (value as (old: unknown) => unknown)(cells[n]) : value; }];
    },
    useEffect(callback: Effect["callback"], deps: readonly unknown[]) {
      const n = cursor++;
      const previous = effects.get(n);
      if (!previous || deps.some((value, index) => !Object.is(value, previous.deps[index]))) scheduled.set(n, { callback, deps });
    },
    startTransition: (callback: () => void) => callback(),
    useMemo: (make: () => unknown) => make(), memo: (component: unknown) => component,
  };
  const Sheet = ({ open, children }: { open: boolean; children: React.ReactNode }) => open ? React.createElement("div", { "data-sheet": "" }, children) : null;
  const { default: Feed } = appRequire({ globals: {
    window: { innerHeight: 844, sessionStorage: session, requestAnimationFrame(callback: () => void) { frames.push(callback); return frames.length; }, cancelAnimationFrame() {} },
  }, stubs: {
    react: hooks, "react/jsx-runtime": jsxRuntime, "next/navigation": { useRouter: () => router },
    "@remixicon/react": new Proxy({}, { get: (_, key) => () => React.createElement("svg", { "data-icon": String(key) }) }),
    "@/components/AccountAvatar": { default: ({ photoUrl, name: who }: { photoUrl: string; name: string }) =>
      React.createElement("img", { src: photoUrl, "data-avatar": who }) },
    "@/components/ui/MediaImg": { default: (props: { src: string; alt?: string }) => React.createElement("img", { src: props.src, alt: props.alt ?? "" }) },
    "@/lib/ui/session-owner": { sessionOwnerId: async () => viewer },
    "@/components/cause/CauseParts": { CauseSheet: Sheet, useClientReady: () => true },
    // Donor comments under each row (option C) read through Server Actions; here no comments and no own rows.
    "@/components/cause/CauseDonorComments": { CauseRowComment: (row: { transactionHash: string; comment?: { text: string }; free: boolean; who: { anonymous?: boolean } }) =>
        row.comment || row.free ? React.createElement("q", { "data-anonymous": String(row.who.anonymous) }, row.comment?.text ?? `Add to ${row.transactionHash}`) : null,
      useCauseRowComments: () => ({ byHash: new Map(), standing: { own: [], free: [] }, reload: async () => {}, ...extra.comments as object }) },
    "@/components/cause/useCauseCopy": { useCauseCopy: () => causeCopy("en"), useCauseLocale: () => "en" },
    "@/components/I18nProvider": { useT: () => ({ locale: "en" }) },
  } })<{ default: (props: Record<string, unknown>) => React.ReactElement }>("@/components/cause/CauseActivityFeed");
  const props = { only: "User", causeId, donorCount, organizer: "@maria_s", onRefresh() {}, activity: activityRead, ...extra };
  function render() {
    cursor = 0;
    const tree = Feed(props);
    const pending = [...scheduled.entries()];
    scheduled.clear();
    for (const [n, effect] of pending) { effects.get(n)?.cleanup?.(); effects.set(n, { ...effect, cleanup: effect.callback() || undefined }); }
    return tree;
  }
  /** The page as it reads once mounted (effects, the next frame and the session read have run). */
  async function html() {
    render();
    while (frames.length) frames.shift()!();
    await flush();
    return renderToStaticMarkup(render());
  }
  const items = async () => (await html()).split('data-testid="cause-activity-donation"').slice(1);
  /** Opens the Details sheet of the donation at `index` and returns the sheet's markup. */
  async function details(index: number) {
    await html();
    // A donation is a component of its own (DonationRow): what it draws is where its Details stands.
    const buttons = nodes(render()).flatMap(node => typeof node.type === "function" && node.type.name === "DonationRow"
      ? nodes((node.type as (props: object) => unknown)(node.props)) : node).filter(node => node.type === "button" && node.props["aria-haspopup"] === "dialog");
    (buttons[index].props.onClick as () => void)();
    const markup = renderToStaticMarkup(render());
    return markup.slice(markup.indexOf("data-sheet"));
  }
  return { html, items, details, refreshes };
}

const STALE = { donations: [], donationsAvailable: true, updates: [], updatesAvailable: true };

test("the newest 50 donations are called the latest, never every record", async () => {
  const many = (count: number) => Array.from({ length: count }, (_, index) => ({ ...donation(1, null), id: `gift-${index}` }));
  const shown = async (count: number, donorCount: number) => /(\d+ records? shown|Latest \d+ donations)/.exec(await causePage(sessionStore(), { ...STALE, donations: many(count) }, donorCount).html())?.[0];
  assert.equal(await shown(50, 120), "Latest 50 donations");
  assert.equal(await shown(49, 49), "49 records shown");
  // The viewer's own gifts past those 50 have no row, so their comment, and the newest that can take one, stand below.
  const comments = { byHash: new Map([[hash(7), { id: "mine", transactionHash: hash(7), text: "Well done" }], [hash(8), { id: "other", transactionHash: hash(8), text: "Not mine" }]]),
    standing: { own: ["mine"], free: [hash(6), hash(5)] } };
  const below = async (count: number, more: object = comments) => (await causePage(sessionStore(), { ...STALE, donations: many(count) }, 120, "4", OWNER, { routeId: "v3-4", comments: more }).html())
    .split('data-testid="cause-activity-older-comment"')[1]?.match(/<q[^>]*>[^<]+/g) ?? [];
  assert.deepEqual(await below(50), ['<q data-anonymous="undefined">Well done', `<q data-anonymous="undefined">Add to ${hash(6)}`], "never told it is Anonymous when that is not known");
  assert.deepEqual([await below(49), await below(50, {}), await below(50, { ...comments, standing: { own: [], free: [hash(1)] } })], [[], [], []], "a gift with its own row keeps its comment there");
});

test("while the page comes in the feed draws a window of donations and still says how many there are", async () => {
  const donations = Array.from({ length: 50 }, (_, index) => ({ ...donation(1, null), id: `gift-${index}` }));
  const drawn = async (extra: object) => { const markup = await causePage(sessionStore(), { ...STALE, donations }, 120, "4", OWNER, { ...extra }).html();
    return [markup.split('data-testid="cause-activity-donation"').length - 1, /Latest \d+ donations/.exec(markup)?.[0]]; };
  assert.deepEqual(await drawn({ whole: false }), [9, "Latest 50 donations"], "844 px hold no more than nine of at least 98 px");
  assert.deepEqual(await drawn({}), [50, "Latest 50 donations"]);
});

test("the cause Activity feed renders an Anonymous donation as Anonymous with no photo and no receipt link", async () => {
  const page = causePage(sessionStore(), { ...STALE,
    donations: [donation(3, "@ben_g", "/api/public/account-photo/ben_g?v=AAAAAAAAAAAAAAAA"), donation(2, null)] }, 2);
  const items = await page.items();
  assert.equal(items.length, 2);
  assert.match(items[0], /@ben_g/);
  assert.match(items[0], /<img src="\/api\/public\/account-photo\/ben_g\?v=AAAAAAAAAAAAAAAA"/);
  assert.match(items[1], />Anonymous</);
  assert.match(items[1], /data-icon="RiUser3Line"/);
  assert.doesNotMatch(items[1], /<img|account-photo|ben_g/);
  // The donor shown by name opens their profile; the anonymous one has no link and no trace of one (PersonLink).
  assert.match(items[0], /<a [^>]*aria-label="Open @ben_g&#x27;s profile"[^>]*href="\/organizer\/ben_g"/);
  assert.doesNotMatch(items[1], /<a |data-name|organizer/);
  assert.deepEqual(page.refreshes, [], "nothing was just donated here: no extra read");
  // Details: a shown donor links to the Stellar receipt; an Anonymous donation has no receipt link (Privacy).
  const shown = await causePage(sessionStore(), { ...STALE, donations: [donation(3, "@ben_g"), donation(2, null)] }, 2).details(0);
  assert.match(shown, new RegExp(`stellar\\.expert/explorer/testnet/tx/${hash(3)}`));
  const anonymous = await causePage(sessionStore(), { ...STALE, donations: [donation(3, "@ben_g"), donation(2, null)] }, 2).details(1);
  assert.match(anonymous, />Anonymous</);
  assert.doesNotMatch(anonymous, /stellar\.expert|Transaction/);
});

// Owner decision (7 Dec 2026): a viewer on USDC sees no XLM amount on a cause's Activity; an XLM viewer's is unchanged.
test("the cause Activity feed: XLM viewer unchanged, USDC viewer in dollars only, a USDC cause in exact dollars", async () => {
  const rows = { ...STALE, donations: [donation(3, "@ben_g"), { ...donation(2, null), amountUsd: null }] };
  // An XLM viewer on an XLM cause: today's display, XLM first with the receipt's dollar value.
  const xlm = await causePage(sessionStore(), rows, 2).items();
  assert.match(xlm[0], /40\.00 XLM/);
  assert.match(xlm[0], /≈ \$10\.00/);
  assert.match(xlm[1], /40\.00 XLM/);
  assert.match(await causePage(sessionStore(), rows, 2).details(0), /In XLM/);
  // A USDC viewer on the same XLM cause: the dollar value at the time, or "Value unavailable", never XLM.
  const viewer = causePage(sessionStore(), rows, 2, "4", OWNER, { dollarsOnly: true });
  const dollars = await viewer.items();
  assert.match(dollars[0], /Donated <b[^>]*>≈ \$10\.00<\/b>/);
  assert.match(dollars[1], /Donated <b[^>]*>Value unavailable<\/b>/);
  for (const item of dollars) assert.doesNotMatch(item, /XLM/);
  const sheet = await causePage(sessionStore(), rows, 2, "4", OWNER, { dollarsOnly: true }).details(0);
  assert.match(sheet, /≈ \$10\.00/);
  assert.doesNotMatch(sheet, /XLM/);
  // A USDC (v3) cause: the units are dollars exactly, for every viewer ($2 is 20,000,000 units, not "2.00 XLM").
  const usdcRows = { ...STALE, donations: [{ ...donation(3, null), grossStroops: "20000000", amountUsd: "2.00" }] };
  const usdc = await causePage(sessionStore(), usdcRows, 1, "v3-1", OWNER, { asset: "USDC" }).items();
  assert.match(usdc[0], /Donated <b[^>]*>\$2\.00<\/b>/);
  assert.doesNotMatch(usdc[0], /XLM|≈/);
  const usdcSheet = await causePage(sessionStore(), usdcRows, 1, "v3-1", OWNER, { asset: "USDC" }).details(0);
  assert.match(usdcSheet, /\$2\.00/);
  assert.doesNotMatch(usdcSheet, /XLM/);
});

/** Review → Confirm (mocked) → Success reads the confirmed receipt, in one tab. */
test("the share card and its caption name a seeded cause in the donor's language; another cause keeps its own title", async () => {
  const seeded = { routeId: "v3-12", id: "12", title: "Morning porridge and eggs for 45 toddlers in Cianjur" };
  const translated = causeSeedContent.SEED_CAUSE_CONTENT["cianjur-toddler-breakfast"].id.title;
  const ui = review({ locale: "id", step: "success", cause: seeded });
  const all = await ui.settle();
  const caption = text(all.find(node => node.type === "figcaption"));
  assert.match(caption, /^Aku berdonasi /);
  assert.ok(caption.includes(translated), caption);
  assert.ok(!caption.includes(seeded.title), "no English title in the Indonesian caption");
  // Share draws the 9:16 card when its sheet opens.
  const share = (found: Node[]) => (found.find(node => typeof node.props.draw === "function")!.props.draw as () => Promise<unknown>)();
  await share(all);
  assert.equal(ui.posters.length, 1, "the share card is drawn");
  for (const poster of ui.posters) {
    assert.equal(poster.title, translated);
    assert.equal(poster.destinationLine, ui.t("to {title}", { title: translated }));
  }
  // The same id with other text (a cause created later) keeps its own title, untranslated.
  const other = review({ locale: "id", step: "success", cause: { ...seeded, title: "Clean water for Sumba" } });
  const otherAll = await other.settle();
  assert.ok(text(otherAll.find(node => node.type === "figcaption")).includes("Clean water for Sumba"));
  await share(otherAll);
  assert.ok(other.posters.every(poster => poster.title === "Clean water for Sumba"));
  // English keeps the on-chain title.
  const english = review({ locale: "en", step: "success", cause: seeded });
  assert.ok(text((await english.settle()).find(node => node.type === "figcaption")).includes(seeded.title));
});

/** What Confirm answers for a confirmed gift (cause-v2-actions): the receipt it recorded, then the hash and link. */
const CONFIRMED = { campaignId: "4", title: "Roofs for Bantayan", action: "donate", amountUsd: "10.00", grossStroops: "400000000",
  vaultFeeStroops: "4000000", salapiFeeStroops: "4000000", organizerFeeStroops: "20000000", netStroops: "372000000", transactionHash: TX };
const KEPT = `salapi.cause-v2-donation-receipt.${TX}.v1`;
const status = (all: Node[]) => text(all.find(node => node.props["data-testid"] === "cause-v2-donation-status"));

test("Confirm opens Thank you in place with its own receipt: no Confirm button left, the status read runs quietly behind it", async () => {
  const read = deferred<unknown>();
  const ui = review({ handle: "rina_p", account: stellarAccount(CONFIRMED), check: () => read.promise });
  await ui.confirm();
  assert.deepEqual(ui.calls.routes, ["/donate/v2-4/success"], "the address follows");
  let all = await ui.settle();
  assert.ok(all.some(node => node.props["data-testid"] === "cause-v2-donate-success"));
  assert.equal(ui.confirmButton(all), undefined, "the used intent cannot be sent again");
  assert.match(status(all), /Thank you, @rina_p/);
  assert.equal(ui.calls.checks, 1, "the status read still runs");
  assert.deepEqual(ui.calls.ahead, ["v2-4"], "where Done goes is fetched while Thank you stands");
  read.resolve({ ok: false, pending: true, error: "Still settling." });
  all = await ui.settle();
  assert.match(status(all), /Thank you, @rina_p/);
  assert.doesNotMatch(status(all), /Still settling|Checking/);
});

test("Back then Forward to an in-place Thank you restores Donate's screen at /success?tx=: it is Thank you, read from the status", async () => {
  const ui = review({ handle: "rina_p", step: "amount", address: `/donate/v2-4/success?tx=${TX}` });
  const all = await ui.settle();
  assert.ok(all.some(node => node.props["data-testid"] === "cause-v2-donate-success"), "the address is Success");
  assert.equal(ui.confirmButton(all), undefined);
  assert.doesNotMatch(text(all.find(node => node.props["data-testid"] === "cause-v2-donate-success")), /review expired|No donation was submitted/i);
  assert.match(status(all), /Thank you, @rina_p/);
  assert.equal(ui.calls.checks, 1, "read from the status, as a reload would");
  // A Donate address is still Donate.
  const plainDonate = review({ handle: "rina_p", step: "amount", address: "/donate/v2-4" });
  assert.ok((await plainDonate.settle()).some(node => node.props["data-testid"] === "cause-v2-donate-amount"));
});

test("Success shows Confirm's own receipt at once, named as on Review, while the status read runs behind it", async () => {
  const session = sessionStore();
  const ui = review({ handle: "rina_p", session, account: stellarAccount(CONFIRMED) });
  await ui.confirm();
  assert.deepEqual(ui.calls.routes, ["/donate/v2-4/success"]);
  assert.deepEqual(plain(JSON.parse(session.map.get(KEPT)!)), { ownerId: OWNER, routeId: "v2-4", handle: "rina_p", receipt: { ...CONFIRMED, ok: true, hash: TX }, anonymous: false });
  // A reload of Success: the name lookup and the status read have not answered, yet Thank you is up with the confirmed receipt.
  const read = deferred<unknown>();
  const success = review({ handle: new Promise<string | null>(() => {}), step: "success", session, check: () => read.promise });
  let all = await success.settle();
  assert.match(status(all), /Thank you, @rina_p/);
  assert.equal(session.map.has(KEPT), false, "read once: a reload waits for the status read");
  assert.equal(success.calls.checks, 1, "the status read still runs");
  // Quiet: an answer that is not a confirmed receipt never takes Thank you away.
  read.resolve({ ok: false, pending: true, error: "Still settling." });
  all = await success.settle();
  assert.match(status(all), /Thank you, @rina_p/);
  assert.doesNotMatch(status(all), /Still settling|Checking/);
});

for (const [label, owner, cause] of [
  ["another account", OTHER_OWNER, null],
  ["another cause with the same number", OWNER, { routeId: "v3-4", id: "4", title: "Roofs for Bantayan" }],
] as const) test(`a receipt kept for ${label} is not shown: Success waits for the status read as before`, async () => {
  const session = sessionStore();
  const ui = review({ handle: "rina_p", session, account: stellarAccount(CONFIRMED) });
  await ui.confirm();
  const read = deferred<unknown>();
  const success = review({ handle: "rina_p", step: "success", session, owner, cause, check: () => read.promise });
  let all = await success.settle();
  assert.match(status(all), /Checking donation/);
  assert.doesNotMatch(status(all), /Thank you/);
  read.resolve({ ok: true, routeId: cause?.routeId ?? "v2-4", receipt: { ...CONFIRMED, campaignId: "4" } });
  all = await success.settle();
  assert.match(status(all), /Thank you/);
});

async function donate(session: ReturnType<typeof sessionStore>, { handle, show }: { handle: string | null; show: boolean }) {
  const ui = review({ handle, session });
  let all = await ui.settle();
  // Review starts named (owner decision, 7 Dec 2026): a donor who wants to be Anonymous ticks "Donate anonymously".
  if (!show && handle) {
    (ui.toggle(all).props.onChange as (event: unknown) => void)({ target: { checked: true } });
    all = await ui.settle();
  }
  assert.deepEqual(plain(await ui.confirm()), [INTENT, show && !!handle]);
  assert.deepEqual(ui.calls.routes, ["/donate/v2-4/success"]);
  // Success: the receipt for the hash is read and confirmed before anything is listed.
  const success = review({ handle, step: "success", session });
  await success.settle();
}

for (const [label, handle, show, donor] of [
  ["a donor shown by @username", "rina_p", true, "@rina_p"],
  ["a donor who ticked Donate anonymously", "rina_p", false, null],
  ["a donor without a username", null, true, null],
] as const) test(`right after donating, the cause page lists the new donation (${label})`, async () => {
  const session = sessionStore();
  await donate(session, { handle, show });
  // The cause page the router shows after Done can be its copy from before the donation: no rows, no donors.
  const page = causePage(session, STALE, 0);
  const html = await page.html();
  const items = html.split('data-testid="cause-activity-donation"').slice(1);
  assert.equal(items.length, 1, "the confirmed donation is listed, not \"No donations yet\"");
  assert.doesNotMatch(html, /No donations yet/);
  if (donor) {
    assert.match(items[0], new RegExp(`>${donor}<`));
  } else {
    assert.match(items[0], />Anonymous</);
    assert.doesNotMatch(items[0], /rina_p|<img/);
  }
  assert.match(items[0], /40\.00 XLM/);
  assert.equal(page.refreshes.length, 1, "the page is read again from the server");
  // Taken once: the next visit shows only the server's rows.
  assert.equal((await causePage(session, STALE, 0).items()).length, 0);
});

test("once the server read has the donation it is listed once, and another cause never shows it", async () => {
  const session = sessionStore();
  await donate(session, { handle: "rina_p", show: true });
  const record = session.map.get(justDonated.JUST_DONATED_KEY);
  assert.ok(record);
  assert.equal(JSON.parse(record).ownerId, OWNER, "the record belongs to the account that donated");
  // Another cause's page leaves it alone.
  const other = causePage(session, STALE, 0, "5");
  assert.equal((await other.items()).length, 0);
  assert.deepEqual(other.refreshes, []);
  assert.equal(session.map.get(justDonated.JUST_DONATED_KEY), record);
  const fresh = causePage(session, { ...STALE, donations: [{ ...donation(1, "@rina_p"), id: TX, transactionHash: TX }] }, 1);
  assert.equal((await fresh.items()).length, 1);
});

test("a Cause v5 donation is remembered for its own cause only, never for the same number of another contract", () => {
  const session = sessionStore() as unknown as Storage, at = new Date();
  justDonated.rememberCauseV2Donation(session, { ownerId: OWNER, campaignId: "v5-7", transactionHash: TX, donor: "@rina_p", grossStroops: "250000000", amountUsd: null });
  assert.equal(justDonated.takeCauseV2Donation(session, "v5-7", OWNER, at.getTime()), null, "not before it is confirmed");
  justDonated.confirmCauseV2Donation(session, "v5-7", TX, { grossStroops: "250000000", amountUsd: null }, at);
  assert.equal(catalogFreshQuery(session, at.getTime()), `&fresh=${TX.slice(0, 8)}`, "the lists read past their warm copies");
  for (const other of ["7", "v3-7", "v4-7", "v5-70"]) assert.equal(justDonated.takeCauseV2Donation(session, other, OWNER, at.getTime()), null, other);
  assert.deepEqual(justDonated.takeCauseV2Donation(session, "v5-7", OWNER, at.getTime()), { id: TX, transactionHash: TX, donor: "@rina_p", grossStroops: "250000000", amountUsd: null, confirmedAt: at.toISOString() });
  assert.equal(justDonated.takeCauseV2Donation(session, "v5-7", OWNER, at.getTime()), null, "taken once");
});

test("the remembered donation is shown only to the account that made it, and signing out clears it", async () => {
  const session = sessionStore();
  await donate(session, { handle: "rina_p", show: true });
  // No readable account (a guest view of the page): not shown, and kept for its owner.
  const guest = causePage(session, STALE, 0, "4", null);
  assert.equal((await guest.items()).length, 0);
  assert.ok(session.map.has(justDonated.JUST_DONATED_KEY));
  // Another account signed in in this tab: not shown, and dropped.
  const someoneElse = causePage(session, STALE, 0, "4", OTHER_OWNER);
  assert.equal((await someoneElse.items()).length, 0);
  assert.deepEqual(someoneElse.refreshes, []);
  assert.equal(session.map.has(justDonated.JUST_DONATED_KEY), false);
  // Without an account to tie it to, Review keeps nothing.
  const anonymousTab = sessionStore();
  const ui = review({ handle: "rina_p", session: anonymousTab, owner: null });
  await ui.confirm();
  assert.equal(anonymousTab.map.has(justDonated.JUST_DONATED_KEY), false);
  // Sign out (Settings) removes it from the tab.
  const settings = read("../components/screens/SettingsScreen.tsx");
  assert.ok(settings.includes(`removeItem("${justDonated.JUST_DONATED_KEY}")`));
  assert.ok(settings.indexOf(`removeItem("${justDonated.JUST_DONATED_KEY}")`) > settings.indexOf("auth.signOut("));
});

test("a donation that Success has not confirmed is never listed", async () => {
  const session = sessionStore();
  const ui = review({ handle: "rina_p", session });
  await ui.settle();
  await ui.confirm();
  // Success has not read a confirmed receipt yet.
  const page = causePage(session, STALE, 0);
  const html = await page.html();
  assert.equal(html.split('data-testid="cause-activity-donation"').length - 1, 0);
  assert.deepEqual(page.refreshes, []);
  assert.match(html, /No donations yet/);
});

// ---------------------------------------------------------------------------------------------------------------
// The sheet itself (CauseSheet): a re-render of Review never moves focus, and Escape closes with the latest handler.
// ---------------------------------------------------------------------------------------------------------------

test("a re-render of Review never moves focus out of the sheet (the username field keeps the keyboard)", () => {
  class FakeElement { isConnected = true; focused = 0; focus() { this.focused++; } contains(other: unknown) { return other === this || other === box; } }
  const box = new FakeElement();
  const opener = new FakeElement();
  const container = new FakeElement();
  const cells: unknown[] = [];
  const effects = new Map<number, Effect>();
  let cursor = 0;
  const frames: Array<() => void> = [];
  const listeners = new Map<string, (event: unknown) => void>();
  const hooks = {
    useState(initial: unknown) { const n = cursor++; if (!(n in cells)) cells[n] = initial; return [cells[n], () => {}]; },
    useRef(initial: unknown) { const n = cursor++; return cells[n] ?? (cells[n] = { current: initial }); },
    useCallback: (callback: unknown) => callback,
    useSyncExternalStore: () => true,
    useEffect(callback: Effect["callback"], deps?: readonly unknown[]) {
      const n = cursor++;
      const previous = effects.get(n);
      if (previous && deps && !deps.some((value, index) => !Object.is(value, previous.deps[index]))) return;
      previous?.cleanup?.();
      effects.set(n, { callback, deps: deps ?? [], cleanup: callback() || undefined });
    },
  };
  const { CauseSheet } = appRequire({ globals: { HTMLElement: FakeElement,
    document: { activeElement: opener, getElementById: () => ({}), querySelectorAll: () => [container] },
    window: { requestAnimationFrame(callback: () => void) { frames.push(callback); return frames.length; }, cancelAnimationFrame() {},
      addEventListener(name: string, listener: (event: unknown) => void) { listeners.set(name, listener); }, removeEventListener(name: string) { listeners.delete(name); } },
  }, stubs: { react: hooks, "react/jsx-runtime": jsxRuntime, "react-dom": { createPortal: (node: unknown) => node },
    // A closed sheet leaves at once here (no slide-out timer in this harness).
    "@/lib/ui/useExitDelay": { useExitDelay: (open: boolean) => open },
  } })<{ CauseSheet: (props: Record<string, unknown>) => unknown }>("@/components/cause/CauseParts");
  const closes: number[] = [];
  const render = (open: boolean, n: number) => {
    cursor = 0;
    CauseSheet({ open, title: "Choose a username", onClose: () => closes.push(n), children: null });
    // The sheet's own element (the ref React would fill).
    const sheetRef = cells.find(cell => !!cell && typeof cell === "object" && "current" in cell && (cell as { current: unknown }).current === null) as { current: unknown } | undefined;
    if (sheetRef) sheetRef.current = box;
  };
  // Review re-renders three times while the sheet is open, each with a new inline onClose.
  render(true, 1); render(true, 2); render(true, 3);
  assert.equal(frames.length, 1, "focus is moved to the sheet once, when it opens, not on every re-render");
  listeners.get("keydown")!({ key: "Escape", defaultPrevented: false, preventDefault() {} });
  assert.deepEqual(closes, [3], "Escape closes with the latest handler");
  // Closing returns focus to the opener while it is still on the page, and never to one that is gone.
  opener.isConnected = false;
  render(false, 4);
  assert.equal(opener.focused, 0);
});

// Owner, 5 Dec 2026: Review's "To" row showed the organizer's initials ("MI") although they have a profile photo.
test("Review's organizer row shows the organizer's public photo from the organizer lookup, initials without one", async () => {
  const photo = "/api/public/account-photo/GACDLQK73IU467WJDG62L56OPU7G7MW5O6YFJDMKOX44GTSVEKI5BMCY?v=AAAAAAAAAAAAAAAA";
  const ui = review({ handle: "rina_p", organizerPhoto: photo });
  const all = await ui.settle();
  const slot = all.find(node => node.props["data-testid"] === "cause-v2-review-organizer-avatar");
  assert.ok(slot, "the organizer's picture slot");
  const avatar = nodes(slot.props.children).find(node => node.type === ui.stubs.AccountAvatar);
  assert.equal(avatar?.props.photoUrl, photo);
  // Only the organizer's wallet is looked up; the donor's own identity never is.
  assert.deepEqual([...new Set(ui.organizerLookups.filter(Boolean))], ["GACDLQK73IU467WJDG62L56OPU7G7MW5O6YFJDMKOX44GTSVEKI5BMCY"]);

  const plainUi = review({ handle: "rina_p" });
  const plainAll = await plainUi.settle();
  const initials = plainAll.find(node => node.props["data-testid"] === "cause-v2-review-organizer-avatar");
  assert.equal(nodes(initials?.props.children).some(node => node.type === plainUi.stubs.AccountAvatar), false);
  assert.equal(text(initials), "MA");
});

// The donate route reads the organizer's photo with the page (lib/server/causeCampaignV2 publicCauseV2Display): Review
// draws it on its first render and never looks the organizer up again. Without one (none, or that read failed) it asks.
test("Review draws the organizer's photo the page read on the server, with no organizer lookup", async () => {
  const photo = "/api/public/account-photo/GACDLQK73IU467WJDG62L56OPU7G7MW5O6YFJDMKOX44GTSVEKI5BMCY?v=BBBBBBBBBBBBBBBB";
  const ui = review({ handle: "rina_p", serverPhoto: photo, organizerPhoto: "/not-this-one" });
  const all = await ui.settle();
  const slot = all.find(node => node.props["data-testid"] === "cause-v2-review-organizer-avatar");
  assert.equal(nodes(slot?.props.children).find(node => node.type === ui.stubs.AccountAvatar)?.props.photoUrl, photo);
  assert.deepEqual(ui.organizerLookups.filter(Boolean), []);

  const fallback = review({ handle: "rina_p", serverPhoto: null, organizerPhoto: "/looked-up" });
  const looked = (await fallback.settle()).find(node => node.props["data-testid"] === "cause-v2-review-organizer-avatar");
  assert.equal(nodes(looked?.props.children).find(node => node.type === fallback.stubs.AccountAvatar)?.props.photoUrl, "/looked-up");
  assert.equal(fallback.organizerLookups.filter(Boolean).length > 0, true);
});

test("Thank you's gift card shows the donor's own photo and the organizer's public photo, the amount in a chip, and Share draws the same", async () => {
  const photo = "/api/public/account-photo/GACDLQK73IU467WJDG62L56OPU7G7MW5O6YFJDMKOX44GTSVEKI5BMCY?v=AAAAAAAAAAAAAAAA";
  const mine = "https://salapi.app/api/account/photo?v=1";
  const ui = review({ handle: "rina_p", step: "success", organizerPhoto: photo, ownPhoto: mine });
  const all = await ui.settle();
  const card = nodes(all.find(node => node.type === "figure"));
  assert.deepEqual(card.filter(node => node.type === ui.stubs.AccountAvatar).map(node => node.props.photoUrl), [mine, photo], "donor, then organizer");
  assert.equal(text(card.find(node => node.props.className === "giftName")), "@rina_p");
  assert.equal(text(card.find(node => node.props.className === "giftChip")), "$10");
  assert.equal(text(card.find(node => node.props.className === "giftAmount")), "gave $10");
  assert.match(text(card.find(node => node.props.className === "giftFoot")), /^Organized by@maria_sSalapiGets 2% of this gift$/);
  // The doodle, light and dark, sits after the link.
  assert.deepEqual(nodes(all.find(node => node.props.className === "successDoodle")).filter(node => node.type === "img").map(node => node.props.src),
    ["/prototype-causes/doodle-share.png", "/prototype-causes/doodle-share-dark.png"]);
  await (all.find(node => typeof node.props.draw === "function")!.props.draw as () => Promise<unknown>)();
  assert.deepEqual(plain(ui.posters.map(poster => [poster.donor, poster.amount, poster.amountLine, poster.organizer])), [[{ name: "@rina_p", photoUrl: mine }, "$10", "gave $10",
    { label: "Organized by", name: "@maria_s", photoUrl: photo }]]);
  // Without a username: no name or photo, and the line is "I gave".
  const nameless = review({ step: "success", organizerPhoto: photo, ownPhoto: mine });
  const bare = nodes((await nameless.settle()).find(node => node.type === "figure"));
  assert.equal(bare.some(node => node.props.className === "giftName"), false);
  assert.deepEqual(bare.filter(node => node.type === nameless.stubs.AccountAvatar).map(node => node.props.photoUrl), [photo]);
  assert.equal(text(bare.find(node => node.props.className === "giftAmount")), "I gave $10");
});

// K15 (Ariq, 20 Dec 2026, replacing the 9 Dec card): a gift given anonymously reads Anonymous with the heart on the card and
// the poster, with the badge under the line; the greeting keeps the donor's own @username. A reload learns it from the check.
test("Thank you for an anonymous gift: Anonymous with the heart, the badge, and the poster drawn the same", async () => {
  const mine = "https://salapi.app/api/account/photo?v=1";
  const receipt = (hash: string) => ({ ok: true, shown: false, receipt: { campaignId: "4", action: "donate", transactionHash: hash, amountUsd: "10.00",
    grossStroops: "400000000", vaultFeeStroops: "4000000", salapiFeeStroops: "4000000", organizerFeeStroops: "20000000", netStroops: "372000000" } });
  const ui = review({ handle: "rina_p", step: "success", ownPhoto: mine, check: async (hash: string) => receipt(hash) });
  const all = await ui.settle();
  assert.match(text(all.find(node => node.type === "h2")), /@rina_p/, "the greeting keeps the name");
  assert.equal(text(all.find(node => node.props["data-testid"] === "cause-v2-anon-badge")), "Given anonymously · others see Anonymous");
  const card = nodes(all.find(node => node.type === "figure"));
  assert.equal(text(card.find(node => node.props.className === "giftName")), "Anonymous");
  assert.equal(text(card.find(node => node.props.className === "giftAmount")), "gave $10");
  assert.ok(card.some(node => node.props.className === "giftHeart"), "the heart");
  assert.ok(!card.some(node => node.type === ui.stubs.AccountAvatar && node.props.photoUrl === mine), "no donor photo");
  await (all.find(node => typeof node.props.draw === "function")!.props.draw as () => Promise<unknown>)();
  assert.deepEqual(plain(ui.posters.map(poster => poster.donor)), [{ name: "Anonymous", anonymous: true }]);
  // Shown (or a check that cannot say): the card keeps the name and photo, with no badge.
  const named = review({ handle: "rina_p", step: "success", ownPhoto: mine, check: async (hash: string) => ({ ...receipt(hash), shown: true }) });
  const shown = await named.settle();
  assert.equal(shown.some(node => node.props["data-testid"] === "cause-v2-anon-badge"), false);
  assert.equal(text(nodes(shown.find(node => node.type === "figure")).find(node => node.props.className === "giftName")), "@rina_p");
});

// The web Activity's cause panel gives each side a tab of its own: `only` shows that side, with no User / Organizer switch.
test("the cause Activity feed shows one side: donations for Activity, the organizer's updates for Proof, never a switch", async () => {
  const update = { id: "u1", title: "Lamps up", body: "Four of twelve.", media: [], createdAt: "2026-12-05T02:30:00.000Z" };
  const read = { ...STALE, donations: [donation(3, "@ben_g")], updates: [update] };
  const donors = await causePage(sessionStore(), read, 1, "4", OWNER, { only: "User" }).html();
  assert.doesNotMatch(donors, /aria-pressed/);
  assert.match(donors, /data-testid="cause-activity-donation"/);
  assert.doesNotMatch(donors, /cause-activity-update/);
  const news = await causePage(sessionStore(), read, 1, "4", OWNER, { only: "Organizer" }).html();
  assert.doesNotMatch(news, /aria-pressed/);
  assert.match(news, /data-testid="cause-activity-update"[\s\S]*Lamps up/);
  assert.doesNotMatch(news, /cause-activity-donation/);
  assert.match(news, /Updates from the organizer/);
  // It sits under the Proof tab's card, which says when nothing was shown yet: with no update it draws nothing, and an unread one is said.
  assert.equal(await causePage(sessionStore(), { ...read, updates: [] }, 1, "4", OWNER, { only: "Organizer" }).html(), "");
  assert.match(await causePage(sessionStore(), { ...read, updates: [], updatesAvailable: false }, 1, "4", OWNER, { only: "Organizer" }).html(), /Updates couldn(?:'|&#x27;)t be loaded right now\./);
  assert.match(readFileSync(new URL("../components/screens/CauseV2DetailScreen.tsx", import.meta.url), "utf8"), /\{tab === "Proof" && <div className=\{styles\.proofNews\}><ActivitySection only="Organizer"/);
});

// salapi.app, 20 Dec 2026: an answer lost after the gift went through must never leave Donate offering a second gift. The
// review this tab confirmed is marked until an answer comes; a lost answer, or a reload, reads it back (never sent again).
const DONATING = "salapi:testnet:donating:v1:v2-4";
const confirmedDonation = { ok: true, campaignId: "4", action: "donate", transactionHash: TX, amountUsd: "10.00", grossStroops: "400000000",
  vaultFeeStroops: "4000000", salapiFeeStroops: "4000000", organizerFeeStroops: "20000000", netStroops: "372000000", hash: TX,
  link: `https://stellar.expert/explorer/testnet/tx/${TX}` };

test("Confirm's answer lost after the gift confirmed: its review is read back and opens Thank you; Donate is not offered again", async () => {
  const session = sessionStore();
  const marks: Array<string | null> = [];
  const ui = review({ handle: "rina_p", session, readDonation: () => ({ ok: true, donation: confirmedDonation }),
    account: { ...stellarAccount(), confirm: () => { marks.push(session.map.get(DONATING) ?? null); throw new Error("Failed to fetch"); } } as unknown as ReturnType<typeof stellarAccount> });
  await (ui.confirmButton(await ui.settle())!.props.onClick as () => Promise<void>)();
  const all = await ui.settle();
  assert.deepEqual(marks, ["intent-1"], "the review is marked before Confirm is sent");
  assert.deepEqual(ui.calls.donationReads, ["intent-1"]);
  assert.equal(ui.calls.confirms.length, 1, "Confirm is never sent again");
  assert.ok(all.some(node => node.props["data-testid"] === "cause-v2-donate-success"), "Thank you");
  assert.equal(ui.confirmButton(all), undefined, "no Donate");
  assert.equal(session.map.has(DONATING), false, "the answer clears the marker");
});

test("Confirm's answer lost while the gift settles: its hash opens the status to check, and an unreadable one holds Donate", async () => {
  const settling = review({ handle: "rina_p", readDonation: () => ({ ok: true, donation: { ok: false, pending: true, hash: TX, link: "", error: "Donation status is unknown." } }),
    account: { ...stellarAccount(), confirm: () => { throw new Error("Failed to fetch"); } } as unknown as ReturnType<typeof stellarAccount> });
  await (settling.confirmButton(await settling.settle())!.props.onClick as () => Promise<void>)();
  assert.ok((await settling.settle()).some(node => node.props["data-testid"] === "cause-v2-donate-success"), "its status");
  // The read-back cannot be read either: Donate stays held, and the marker stays for the next look.
  const session = sessionStore();
  const unread = review({ handle: "rina_p", session, readDonation: () => ({ ok: false, error: "Donation status could not be verified. Check it before trying again." }),
    account: { ...stellarAccount(), confirm: () => { throw new Error("Failed to fetch"); } } as unknown as ReturnType<typeof stellarAccount> });
  await (unread.confirmButton(await unread.settle())!.props.onClick as () => Promise<void>)();
  const all = await unread.settle();
  assert.equal(unread.confirmButton(all)!.props.disabled, true, "Donate is held");
  assert.equal(session.map.get(DONATING), "intent-1");
});

test("a Confirm the server answers keeps no marker, and one it cannot resolve holds Donate with the marker kept", async () => {
  const session = sessionStore();
  const ui = review({ handle: "rina_p", session });
  await (ui.confirmButton(await ui.settle())!.props.onClick as () => Promise<void>)();
  await ui.settle();
  assert.equal(session.map.has(DONATING), false);
  const held = sessionStore();
  const unresolved = review({ handle: "rina_p", session: held, account: { ...stellarAccount(),
    confirm: () => ({ ok: false, pending: true, hash: null, link: null, error: "Donation status could not be verified. Check it before trying again." }) } as unknown as ReturnType<typeof stellarAccount> });
  await (unresolved.confirmButton(await unresolved.settle())!.props.onClick as () => Promise<void>)();
  const all = await unresolved.settle();
  assert.equal(unresolved.confirmButton(all)!.props.disabled, true, "Donate is held");
  assert.ok(text(all.find(node => node.props.role === "alert")).includes("could not be verified"));
  assert.equal(held.map.get(DONATING), "intent-1");
  assert.deepEqual(unresolved.calls.donationReads, [], "an answer is not read back");
});

test("a reload with a marked review reads it back first: a gift it sent opens its Thank you, one that sent nothing frees Donate", async () => {
  const session = sessionStore([[DONATING, "intent-9"]]);
  const ui = review({ handle: "rina_p", session, readDonation: () => ({ ok: true, donation: confirmedDonation }) });
  await ui.settle();
  assert.deepEqual(ui.calls.donationReads, ["intent-9"]);
  assert.deepEqual(ui.calls.routes, ["/donate/v2-4/success"]);
  assert.equal(session.map.has(DONATING), false);
  const none = sessionStore([[DONATING, "intent-9"]]);
  const free = review({ handle: "rina_p", session: none });
  const all = await free.settle();
  assert.deepEqual(free.calls.routes, []);
  assert.equal(free.confirmButton(all)!.props.disabled, false, "nothing was sent: Donate is offered");
  assert.equal(none.map.has(DONATING), false);
  // The read itself fails: Donate waits, and the marker stays.
  const kept = sessionStore([[DONATING, "intent-9"]]);
  const wait = review({ handle: "rina_p", session: kept, readDonation: () => ({ ok: false, error: "down" }) });
  assert.equal(wait.confirmButton(await wait.settle())!.props.disabled, true);
  assert.equal(kept.map.get(DONATING), "intent-9");
});
