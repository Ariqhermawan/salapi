import test from "node:test";
import * as causeDeploymentIds from "../lib/cause-deployment.ts";
import * as donationReview from "../lib/cause-v2-donation-review.ts";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import ts from "typescript";
import React from "react";
import * as jsxRuntime from "react/jsx-runtime";
import { renderToStaticMarkup } from "react-dom/server";
import * as activity from "../lib/cause-v2-activity.ts";
import { readCauseV2TickerPage, type CauseV2TickerCampaign } from "../lib/cause-v2-recent-donations.ts";
import { causeCopy } from "../lib/i18n/cause-v42.ts";
import * as stroopsDisplay from "../lib/format-stroops-display.ts";
import * as usdcMoney from "../lib/usdc-money.ts";
import * as causeDate from "../lib/cause-date.ts";
import * as accountPhoto from "../lib/public-account-photo.ts";
import * as justDonated from "../lib/cause-v2-just-donated.ts";
import type { Locale } from "../lib/i18n/config.ts";
import * as causeSeedContent from "../lib/i18n/cause-seed-content.ts";
import { instantTapStub } from "./instant-taps-stubs.mts";

/*
 * How a donor appears on a Cause v2 donation (owner decision, 7 Dec 2026, replacing the 5 Dec "Anonymous by default"
 * rule): Review's "Donate anonymously" starts unticked, so a donor with a Salapi @username is shown by it; ticking it
 * makes them Anonymous. A donor without a username is Anonymous (the box disabled, with "Claim a username"), and
 * claiming one from Review never ticks or unticks the box. A ticked box is stored as Anonymous, and every donation
 * already stored as Anonymous stays Anonymous: no name, no photo, and no photo or username lookup for its wallet.
 *
 * The real Review component, Activity reader, LIVE strip reader and Activity feed run here with their network, Auth
 * and Supabase boundaries replaced by in-memory doubles. This is not browser or Testnet evidence.
 */

const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");
const transpile = (path: string) => ts.transpileModule(read(path), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true },
}).outputText;
/** Values built inside the VM have its own Array and Object, so they are compared as plain data. */
const plain = (value: unknown) => JSON.parse(JSON.stringify(value));
async function flush() { for (let n = 0; n < 20; n++) await Promise.resolve(); }
type Node = React.ReactElement<Record<string, unknown>>;
type Effect = { callback: () => void | (() => void); deps: readonly unknown[]; cleanup?: () => void };
const cssModule = { __esModule: true, default: new Proxy({}, { get: (_, key) => key }) };
const icons = new Proxy({ __esModule: true }, { get: (_, key) => key === "__esModule" ? true : () => null });
function nodes(value: unknown): Node[] {
  if (Array.isArray(value)) return value.flatMap(nodes);
  if (!React.isValidElement<Record<string, unknown>>(value)) return [];
  return [value, ...nodes(value.props.children)];
}
function text(value: unknown): string {
  if (typeof value === "string" || typeof value === "number") return String(value);
  if (Array.isArray(value)) return value.map(text).join("");
  return React.isValidElement<Record<string, unknown>>(value) ? text(value.props.children) : "";
}

// ---------------------------------------------------------------------------------------------------------------
// Review: the real CauseV2DonationScreen with a hooks double.
// ---------------------------------------------------------------------------------------------------------------

const reviewCode = transpile("../components/screens/CauseV2DonationScreen.tsx");
const INTENT = "intent-1";
const OWNER = "00000000-0000-4000-8000-0000000000aa";
const OTHER_OWNER = "00000000-0000-4000-8000-0000000000bb";
const PREVIEW = { ok: true, campaignId: "4", intentId: INTENT, title: "Roofs for Bantayan", amountUsd: "10.00", amountStroops: "400000000",
  netStroops: "372000000", vaultFeeStroops: "4000000", salapiFeeStroops: "4000000", organizerFeeStroops: "20000000", feeStroops: "100000" };
const expiry = () => new Date(Date.now() + 600_000).toISOString();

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
  const state = { sequence: 0, prepared: 1, intents: new Map<string, number>([[INTENT, 1]]), cancelled: [] as string[], sent: [] as string[] };
  return {
    state,
    /** The registration `invokeAs` sends from the same account (lib/server/usernameOnboarding.ts). */
    register() { state.sequence += 1; },
    prepare(amountUsd: string, result?: Record<string, unknown>) {
      if (result) return result;
      const intentId = `intent-${++state.prepared}`;
      state.intents.set(intentId, state.sequence + 1);
      return { ...PREVIEW, intentId, amountUsd, feeStroops: "120000", expiresAt: expiry() };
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

function review({ locale = "en" as Locale, handle = null as string | null | Promise<string | null>, step = "review", session = sessionStore(),
  account = stellarAccount(), owner = OWNER as string | null, prepareResult = undefined as Record<string, unknown> | undefined,
  organizerPhoto = null as string | null, ownPhoto = null as string | null, cause = null as { routeId: string; id: string; title: string } | null,
  check = null as ((hash: string) => Promise<unknown>) | null, address = null as string | null,
  serverPhoto = undefined as string | null | undefined, expiresAt = expiry() } = {}) {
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
    useEffect(callback: Effect["callback"], deps: readonly unknown[]) {
      const n = cursor++;
      const previous = effects.get(n);
      if (!previous || deps.some((value, index) => !Object.is(value, previous.deps[index]))) scheduled.set(n, { callback, deps });
    },
  };
  const calls = { confirms: [] as unknown[][], prepares: [] as string[], handleLookups: 0, routes: [] as string[], toasts: [] as string[], focused: [] as string[], checks: 0 };
  if (step === "review") session.setItem("salapi.cause-v2-donation-review.4.v1", JSON.stringify({ ...PREVIEW, expiresAt }));
  const t = causeCopy(locale);
  const router = { push: (path: string) => calls.routes.push(path), replace: (path: string) => calls.routes.push(path) };
  const named = (name: string) => Object.defineProperty(() => null, "name", { value: name });
  const stubs = { CauseSheet: named("CauseSheet"), UsernameOnboarding: named("UsernameOnboarding"), AccountAvatar: named("AccountAvatar") };
  const organizerLookups: (string | null)[] = [];
  // Timers the screen starts (Sending's 15 s line change, Review's refresh before its expiry) and their delays; a test runs them by hand.
  const timers: (() => void)[] = [];
  const delays: number[] = [];
  // The page's visibility: a test hides or shows the tab and fires what listens for it.
  const page = { visibilityState: "visible", listeners: new Set<() => void>() };
  const exports = {} as { default: (props: Record<string, unknown>) => React.ReactElement };
  runInNewContext(reviewCode, {
    exports, Date, JSON, Math, Number, BigInt, Object, Promise,
    sessionStorage: session, URL: { createObjectURL: () => "blob:poster", revokeObjectURL() {} },
    document: { getElementById: (id: string) => ({ focus: () => calls.focused.push(id) }), get visibilityState() { return page.visibilityState; },
      addEventListener: (_: string, listener: () => void) => page.listeners.add(listener), removeEventListener: (_: string, listener: () => void) => page.listeners.delete(listener) },
    window: { requestAnimationFrame(callback: () => void) { callback(); return 1; }, cancelAnimationFrame() {}, history: { state: null, replaceState() {} },
      setTimeout(callback: () => void, delay: number) { timers.push(callback); delays.push(delay); return timers.length; }, clearTimeout() {},
      location: { origin: "https://salapi.app" } },
    require(name: string) {
      if (name === "react") return hooks;
      if (name === "react/jsx-runtime") return jsxRuntime;
      if (name === "react-dom") return { createPortal: (node: unknown) => node };
      if (name === "next/link") return { __esModule: true, default: named("Link") };
      if (name === "next/navigation") { const url = new URL(address ?? `/donate/v2-4/${step}`, "https://salapi.app");
        return { useRouter: () => router, usePathname: () => url.pathname, useSearchParams: () => url.searchParams }; }
      if (name === "@remixicon/react") return icons;
      if (name === "@/app/cause-v1-actions") return { causeV1SignedInState: async () => ({ ok: true, available: true, signedIn: true }) };
      if (name === "@/app/cause-v2-actions") return {
        async causeV2CancelDonation(intentId: string) { account.cancel(intentId); return { ok: true }; },
        // What Success reads for the hash: the confirmed receipt (cause-v2-actions `causeV2CheckOperation`).
        causeV2CheckOperation: async (hash: string) => { calls.checks++; return check ? check(hash) : ({ ok: true, receipt: { campaignId: cause?.id ?? "4", action: "donate", transactionHash: hash, amountUsd: "10.00",
          grossStroops: "400000000", vaultFeeStroops: "4000000", salapiFeeStroops: "4000000", organizerFeeStroops: "20000000", netStroops: "372000000" } }); },
        async causeV2PrepareDonation(_id: string, amountUsd: string) { calls.prepares.push(amountUsd); return account.prepare(amountUsd, prepareResult); },
        causeV2ReadPendingOperation: async () => ({ ok: true, pending: null }),
        async causeV2ConfirmDonation(...args: unknown[]) { calls.confirms.push(args); return account.confirm(String(args[0])); },
      };
      if (name === "@/app/actions") return { async myHandle() { calls.handleLookups++; return handle; } };
      if (name === "@/components/UsernameOnboarding") return { __esModule: true, default: stubs.UsernameOnboarding };
      if (name === "@/lib/money") return { marketUsdToStroops: () => 40_000_000n };
      if (name === "@/lib/format-stroops-display") return { formatXlmDisplay: (value: string) => String(value) };
      if (name === "@/lib/ui/useSpendingBalance") return { useSpendingBalance: () => ({ status: "ready", value: { balance: { availableStroops: "100000000000" } }, refresh() {} }),
        spendingUsdc: () => null };
      if (name === "@/lib/spend-check") return { isInsufficientBalance: (result: { code?: string }) => result?.code === "insufficient_balance",
        limitAmount: () => "$250.00", NETWORK_FEE_ESTIMATE_STROOPS: 100_000n, spendLimit: () => 100_000_000_000n, spendShortfall: () => null, usdCentsFloor: () => 2_500_000n,
        xlmCeil2: () => "0.01" };
      if (name === "@/lib/i18n/insufficient-balance") return { balanceMessage: (_locale: string, error: string) => error, balanceText: (_locale: string, key: string) => key };
      if (name === "@/lib/ui/shortfall-line") return { shortfallLine: () => "That is more than your Salapi balance.", usdcShortfallLine: () => "USDC line" };
      // The USDC donate path (PR-09) is not taken for this XLM cause; these only have to load.
      if (name === "@/lib/usdc-spend-check") return { isUsdcShortfall: () => false, USDC_BALANCE_MESSAGES: {}, usdcSpendCheck: () => ({ ok: true }) };
      if (name === "@/lib/usdc-money") return { formatUsdcAvailable: String, formatUsdcExact: String, usdCentsToUsdcUnits: (cents: bigint) => cents * 100_000n,
        USDC_UNITS_PER_DOLLAR: 10_000_000n };
      if (name === "@/lib/cause-usdc-lines") return { ENABLE_USDC_HREF: "/topup?method=usdc-faucet&cur=usdc" };
      if (name === "@/lib/ui/useGoBack") return { useGoBack: () => () => {} };
      if (name === "@/lib/ui/useExitDelay") return { EXIT_MS: 200, useExitDelay: (open: boolean) => open, useExitValue: (value: unknown) => value };
      if (name === "@/lib/ui/useExitFlow") return { useExitFlow: () => () => {} };
      if (name === "@/lib/ui/come-back") return { topUpHref: (path: string) => path, useAddMoney: () => () => {} };
      if (name === "@/lib/flow-exit") return { FLOW_EXITS: { donate: () => ({}), donateAmount: () => ({}) } };
      if (name === "@/lib/cause-v2-view") return { causeV2FundingOpen: () => true, causeDonationShares: () => ({ organizer: "5%", vault: "1%", salapi: "1%", cause: "93%" }),
        causeDonationCents: () => ({ youPay: 1000, organizerFee: 50, vault: 10, salapi: 10, campaignReceives: 930 }) };
      if (name === "@/lib/cause-v2-route") return { causeV2DonatePath: (id: string, step = "amount") => `/donate/${id}/${step}` };
      if (name === "@/lib/cause-deployment") return causeDeploymentIds;
      if (name === "@/lib/cause-v2-donation-review") return donationReview;
      if (name === "@/lib/cause-gift-poster") return { drawGiftPoster: async (input: Record<string, unknown>) => { posters.push(input); return null; } };
      if (name === "@/lib/cause-v2-just-donated") return justDonated;
      if (name === "@/lib/ui/session-owner") return { sessionOwnerId: async () => owner };
      if (name === "@/lib/analytics") return { track() {}, trackOnce() {}, trackExpected() {}, expectConversion() {}, donationParams: () => ({}) };
      if (name === "@/components/cause/CausePosterSheet") return { __esModule: true, default: named("CausePosterSheet") };
      // Thank you's badge, shared with the tip's Thank you (components/cause/ThanksBadge.tsx).
      if (name === "@/components/cause/ThanksBadge") return { __esModule: true, default: named("ThanksBadge") };
      if (name === "@/components/cause/CauseDonorComments") return { CauseDonorCommentForm: named("CauseDonorCommentForm") };
      if (name === "@/components/ui/AmountTapArea") return { __esModule: true, default: named("AmountTapArea") };
      if (name === "@/components/AccountAvatar") return { __esModule: true, default: stubs.AccountAvatar };
      if (name === "@/components/ui/MediaImg") return { __esModule: true, default: named("MediaImg") };
      // The organizer lookup (/api/public/cause-organizers): records the wallet asked about, answers the given photo.
      // The donor's own photo (lib/ui/useOwnAccountPhoto): read on Thank you only.
      if (name === "@/lib/ui/useOwnAccountPhoto") return { useOwnAccountPhoto: (enabled: boolean) => enabled ? ownPhoto : null };
      if (name === "@/lib/ui/usePublicCauseOrganizer") return { usePublicCauseOrganizer: (wallet: string | null) => {
        organizerLookups.push(wallet);
        return wallet ? { handle: "maria_s", rating: null, photoUrl: organizerPhoto } : null;
      } };
      if (name === "@/components/cause/CauseParts") return { CauseSheet: stubs.CauseSheet, CauseToast: named("CauseToast"),
        useAppFrame: () => ({}), useCauseToast: () => ({ show: (message: string) => calls.toasts.push(message), message: null }) };
      if (name === "@/components/cause/useCauseCopy") return { useCauseCopy: () => t, useCauseLocale: () => locale };
      if (name === "@/components/cause/DonorFeeInfo") return { __esModule: true, default: named("DonorFeeInfo") };
      if (name === "@/components/wallet/SendingMark") return { SendingMark: named("SendingMark"), SendingDots: named("SendingDots"), sendingStyles: cssModule };
      if (name === "@/components/wallet/WalletKit") return { PoweredBy: named("PoweredBy") };
      // Thank you opens in place after Confirm: the address change is recorded like a route.
      if (name === "@/components/RouteMotion") return { replaceInPlace: (path: string) => calls.routes.push(path) };
      if (name.endsWith(".module.css")) return cssModule;
      if (name === "@/lib/i18n/cause-seed-content") return causeSeedContent;
      // A closed sheet leaves at once here (no slide-out timer in this harness).
      if (name === "@/lib/ui/useExitDelay") return { EXIT_MS: 200, useExitDelay: (open: boolean) => open, useExitValue: (value: unknown) => value };
      if (instantTapStub(name)) return instantTapStub(name);
      throw Error(`Unexpected dependency ${name}`);
    },
  });
  // The route id and contract the donate route passes down [C2]; the saved Review above predates them (legacy shape).
  const props = { routeId: cause?.routeId ?? "v2-4", contractId: "CABBME6VEIDBDUKDBRFIUMN7F2SP53LUR5MC5YALRVZVAMZTCEH2RD6Z",
    step, transactionHash: step === "success" ? TX : undefined, initialAmount: "10", xlmPriceUsd: 0.25, quoteFresh: true, now: "1800000000",
    display: { organizerUsername: "maria_s", media: [], coverSrc: null, goalUsdCents: null,
      ...(serverPhoto !== undefined ? { organizerPhotoUrl: serverPhoto } : {}) },
    campaign: { id: cause?.id ?? "4", title: cause?.title ?? "Roofs for Bantayan", state: "Funding", paused: false, goal: "0", netTotal: "0", stages: [],
      config: { creator: "GACDLQK73IU467WJDG62L56OPU7G7MW5O6YFJDMKOX44GTSVEKI5BMCY", organizerFeeBps: 500, recurring: false, fundingDeadline: "1900000000" } } };
  function render() {
    cursor = 0;
    const tree = exports.default(props);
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
  async function confirm() {
    const all = await settle();
    const button = find(all, node => node.props["data-testid"] === "cause-v2-confirm-donation", "Confirm donation");
    assert.equal(button.props.disabled, false, "Confirm is enabled");
    await (button.props.onClick as () => Promise<void>)();
    await flush();
    return calls.confirms.at(-1);
  }
  return { settle, toggle, row, claimLink, confirmButton, claimSheet, claimForm, openClaim, confirm, calls, account, t, stubs, organizerLookups, posters, timers, delays, page };
}

test("Review: \"Donate anonymously\" starts unticked, so Confirm sends showName = true; ticked, it sends Anonymous", async () => {
  const ui = review({ handle: "rina_p" });
  let all = await ui.settle();
  assert.equal(ui.calls.handleLookups, 1);
  const box = ui.toggle(all);
  assert.equal(box.props.checked, false, "unticked by default: the donor is shown by @username");
  assert.equal(box.props.disabled, false, "the donor can tick it");
  assert.match(text(ui.row(all)), /^Donate anonymously/);
  assert.match(text(ui.row(all)), /@rina_p and your profile photo show in this cause's activity\. Tick to appear as Anonymous\./);
  assert.equal(ui.claimLink(all), undefined, "a donor with a username is not asked to claim one");
  assert.deepEqual(plain(await ui.confirm()), [INTENT, true], "unticked sends showName = true");
  const anon = review({ handle: "rina_p" });
  all = await anon.settle();
  (anon.toggle(all).props.onChange as (event: { target: { checked: boolean } }) => void)({ target: { checked: true } });
  all = await anon.settle();
  assert.equal(anon.toggle(all).props.checked, true);
  assert.match(text(anon.row(all)), /You appear as Anonymous in this cause's activity, with no @username or photo\./);
  assert.doesNotMatch(text(anon.row(all)), /rina_p/, "a ticked box never names the donor");
  assert.deepEqual(plain(await anon.confirm()), [INTENT, false], "ticked sends the anonymous flag");
  assert.deepEqual(anon.calls.routes, ["/donate/v2-4/success"]);
  assert.deepEqual(ui.calls.routes, ["/donate/v2-4/success"]);
});

test("a Confirm in flight is Figma 48a Sending (owner decision 9 Dec 2026): no header, back or button; its lines change after 15 s", async () => {
  const answer = deferred<unknown>();
  const ui = review({ handle: "rina_p", account: { ...stellarAccount(), confirm: () => answer.promise } as unknown as ReturnType<typeof stellarAccount> });
  let all = await ui.settle();
  assert.ok(!all.some(node => node.props["data-testid"] === "cause-v2-donate-sending"), "Review before the press");
  void (ui.confirmButton(all)!.props.onClick as () => Promise<void>)();
  all = await ui.settle();
  const screen = all.find(node => node.props["data-testid"] === "cause-v2-donate-sending");
  assert.ok(screen, "Sending replaces Review at once");
  assert.equal(ui.confirmButton(all), undefined, "no Confirm button while it sends");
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

test("while the username lookup answers, Review says it is checking: no Claim link, no flip, and Confirm waits", async () => {
  const lookup = deferred<string | null>();
  const ui = review({ handle: lookup.promise });
  let all = await ui.settle();
  assert.match(text(ui.row(all)), /Checking your username…/);
  assert.doesNotMatch(text(ui.row(all)), /Anonymous|rina_p|hidden/);
  assert.equal(ui.claimLink(all), undefined);
  assert.equal(ui.toggle(all).props.checked, false);
  assert.equal(ui.toggle(all).props.disabled, true);
  assert.equal(ui.confirmButton(all)?.props.disabled, true, "Confirm waits for the answer");
  lookup.resolve("rina_p");
  all = await ui.settle();
  assert.equal(ui.toggle(all).props.checked, false);
  assert.equal(ui.toggle(all).props.disabled, false);
  assert.match(text(ui.row(all)), /@rina_p and your profile photo show/);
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

test("ticked then unticked again, Review is back to showing the name", async () => {
  const ui = review({ handle: "rina_p" });
  let all = await ui.settle();
  (ui.toggle(all).props.onChange as (event: unknown) => void)({ target: { checked: true } });
  all = await ui.settle();
  (ui.toggle(all).props.onChange as (event: unknown) => void)({ target: { checked: false } });
  all = await ui.settle();
  assert.equal(ui.toggle(all).props.checked, false);
  assert.match(text(ui.row(all)), /@rina_p and your profile photo show/);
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

test("Claim a username opens the claim sheet over Review; Cancel with nothing sent leaves the donor Anonymous", async () => {
  const ui = review({ handle: null });
  let all = await ui.openClaim();
  assert.equal(ui.claimSheet(all).props.open, true, "the sheet opens in place");
  assert.ok(all.some(node => node.props["data-testid"] === "cause-v2-donate-review"), "Review stays underneath");
  ui.claimForm(all).onCancel(false);
  all = await ui.settle();
  assert.equal(ui.claimSheet(all).props.open, false);
  assert.equal(ui.toggle(all).props.checked, false);
  assert.equal(ui.toggle(all).props.disabled, true);
  assert.deepEqual(ui.calls.routes, [], "nothing navigated, so the amount is kept");
  assert.deepEqual(ui.calls.prepares, [], "nothing was sent from the account: the reviewed intent still holds");
  assert.deepEqual(plain(await ui.confirm()), [INTENT, false]);
  assert.deepEqual(ui.calls.routes, ["/donate/v2-4/success"]);
});

test("a username registered in the sheet: Review is prepared again, the box stays unticked, and Confirm shows the new @name", async () => {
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
  assert.deepEqual(ui.account.state.cancelled, [INTENT], "the intent built before the claim is given up");
  assert.deepEqual(ui.calls.prepares, ["10.00"], "the same amount is prepared again");
  assert.deepEqual(ui.calls.toasts, [ui.t("Review updated after your username claim.")]);
  assert.equal(ui.toggle(all).props.checked, false, "claiming a username never ticks or unticks the box (owner, 7 Dec 2026)");
  assert.equal(ui.toggle(all).props.disabled, false);
  assert.match(text(ui.row(all)), /@new_name and your profile photo show in this cause's activity/);
  assert.equal(ui.claimLink(all), undefined);
  assert.ok(ui.calls.focused.includes("cause-v2-show-username"), "focus returns to the toggle, not the Claim link that is gone");
  assert.deepEqual(plain(await ui.confirm()), ["intent-2", true]);
  assert.deepEqual(ui.calls.routes, ["/donate/v2-4/success"], "accepted on Stellar: Success, not 'did not accept this transaction'");
});

// Testers #13, #20, #28 (19 Dec 2026): the reviewed intent and transaction live 120 s, and reading Review longer ended in
// "This review expired". Review now prepares the same amount again before that; only Confirm ever sends.
const REFRESHED = "Review refreshed. Check the amount and confirm again.";
const NEW_FIGURES = "Review refreshed with new figures. Check them before you confirm.";
const reviewShown = (all: Node[]) => text(all.find(node => node.props["data-testid"] === "cause-v2-donate-review"));
/** The timer Review set last for its refresh (the harness never clears one), run by hand. */
const runRefresh = (ui: ReturnType<typeof review>) => ui.timers[ui.delays.findLastIndex(delay => delay !== 15_000)]();
const showTab = (ui: ReturnType<typeof review>, state: "visible" | "hidden") => {
  ui.page.visibilityState = state;
  for (const listener of ui.page.listeners) listener();
};

test("Review prepares the same amount again 15 s before its intent expires: the choice stays, a hidden tab waits, nothing is sent", async () => {
  const ui = review({ handle: "rina_p" });
  let all = await ui.settle();
  // The saved Review here expires in 600 s: one timer, 15 s before that.
  const refresh = ui.delays.findIndex(delay => delay > 580_000 && delay <= 585_000);
  assert.ok(refresh >= 0, `a refresh timer before the expiry (${ui.delays.join(", ")})`);
  (ui.toggle(all).props.onChange as (event: { target: { checked: boolean } }) => void)({ target: { checked: true } });
  await ui.settle();
  ui.page.visibilityState = "hidden";
  ui.timers[refresh]();
  await ui.settle();
  assert.deepEqual(ui.calls.prepares, [], "a hidden tab prepares nothing until it shows again");
  ui.page.visibilityState = "visible";
  ui.timers[refresh]();
  all = await ui.settle();
  assert.deepEqual(ui.account.state.cancelled, [INTENT], "the expiring intent is given up once the new one is ready");
  assert.deepEqual(ui.calls.prepares, ["10.00"], "the same amount is prepared again");
  assert.deepEqual(ui.calls.confirms, [], "a refresh never confirms");
  assert.deepEqual(ui.calls.toasts, [ui.t(NEW_FIGURES)], "the network fee moved, so the donor is told to check");
  assert.equal(ui.toggle(all).props.checked, true, "Donate anonymously keeps its tick");
  assert.deepEqual(plain(await ui.confirm()), ["intent-2", false], "Confirm sends the refreshed intent, as chosen");
  // The same figures again: the swap is quiet.
  const quiet = review({ handle: "rina_p", prepareResult: { ...PREVIEW, intentId: "intent-9", expiresAt: expiry() } });
  await quiet.settle();
  runRefresh(quiet);
  await quiet.settle();
  assert.deepEqual(quiet.calls.prepares, ["10.00"]);
  assert.deepEqual(quiet.calls.toasts, [], "nothing changed, nothing to say");
  // Hidden while it ran out: no timer runs, and the tab coming back prepares it again at once.
  const hidden = review({ handle: "rina_p", expiresAt: new Date(Date.now() + 10_000).toISOString() });
  hidden.page.visibilityState = "hidden";
  await hidden.settle();
  assert.deepEqual(hidden.delays, [], "no timer in a hidden tab");
  showTab(hidden, "visible");
  assert.deepEqual(hidden.delays, [0], "due: at once");
  runRefresh(hidden);
  await hidden.settle();
  assert.deepEqual(hidden.calls.prepares, ["10.00"]);
  assert.deepEqual(hidden.calls.confirms, []);
  // Hidden as its Review arrived and back before it is due: the timer is set for what is left, not left unset.
  const back = review({ handle: "rina_p" });
  back.page.visibilityState = "hidden";
  await back.settle();
  assert.deepEqual(back.delays, []);
  showTab(back, "visible");
  assert.equal(back.delays.length, 1, "a timer once the tab shows");
  assert.ok(back.delays[0] > 580_000 && back.delays[0] <= 585_000, `15 s before the expiry (${back.delays[0]})`);
  assert.deepEqual(back.calls.prepares, [], "not due yet: nothing prepared");
});

test("an automatic refresh that fails keeps the Review it was replacing, quietly, and stops refreshing until the donor acts", async () => {
  const account = stellarAccount();
  const ui = review({ handle: "rina_p", account: { ...account,
    prepare: () => ({ ok: false, error: "Soroban RPC is busy. Try again." }) } as ReturnType<typeof stellarAccount> });
  await ui.settle();
  const armed = ui.delays.length;
  runRefresh(ui);
  const all = await ui.settle();
  assert.deepEqual(ui.calls.prepares, ["10.00"]);
  assert.equal(ui.delays.length, armed, "no new timer: it does not try again on its own");
  assert.deepEqual(account.state.cancelled, [], "the Review on screen is not given up for one that never came");
  assert.ok(ui.confirmButton(all), "the same Review, with its Confirm button");
  assert.doesNotMatch(reviewShown(all), /Soroban|This review expired/, "no error the donor did not cause");
  assert.deepEqual(ui.calls.toasts, []);
  assert.deepEqual(plain(await ui.confirm()), [INTENT, true], "time left: Confirm sends the Review on screen");
});

test("Confirm never sends an expired Review: at the expiry, or when the server finds it expired, the same amount comes back to confirm", async () => {
  // At the expiry on this device's clock: Confirm prepares again instead of sending.
  const late = review({ handle: "rina_p", expiresAt: new Date(Date.now() + 5_000).toISOString() });
  assert.equal(await late.confirm(), undefined, "nothing was confirmed");
  let all = await late.settle();
  assert.deepEqual(late.calls.prepares, ["10.00"]);
  assert.deepEqual(late.calls.toasts, [late.t(REFRESHED)]);
  assert.ok(late.confirmButton(all), "the refreshed Review, with its Confirm button");
  assert.deepEqual(plain(await late.confirm()), ["intent-2", true], "the donor's second press sends the fresh intent");
  // Confirm took past the expiry: the server refuses the intent; nothing was submitted and nothing is pending.
  const now = Date.now;
  try {
    const account = stellarAccount();
    const ui = review({ handle: "rina_p", account: { ...account, confirm(intentId: string) {
      if (intentId !== INTENT) return account.confirm(intentId);
      account.state.sent.push(intentId);
      const later = now() + 700_000;
      Date.now = () => later;
      return { ok: false, error: "This confirmation expired or was already used. Review the action again." };
    } } as ReturnType<typeof stellarAccount> });
    assert.deepEqual(plain(await ui.confirm()), [INTENT, true]);
    all = await ui.settle();
    assert.doesNotMatch(reviewShown(all), /This review expired/);
    assert.deepEqual(ui.calls.prepares, ["10.00"], "the same amount, prepared again");
    assert.deepEqual(ui.calls.toasts, [ui.t(REFRESHED)]);
    assert.deepEqual(ui.calls.confirms.length, 1, "never sent again by itself");
    assert.deepEqual(ui.calls.routes, []);
    assert.deepEqual(plain(await ui.confirm()), ["intent-2", true]);
    assert.deepEqual(ui.calls.routes, ["/donate/v2-4/success"]);
  } finally { Date.now = now; }
});

test("an intent refused with time left was used in another tab: Review says so and never offers a fresh one to confirm again", async () => {
  // Review 19 Dec 2026: a duplicated tab shares this tab's saved Review, so the other tab may have donated with it.
  const account = stellarAccount();
  const ui = review({ handle: "rina_p", account: { ...account, confirm(intentId: string) {
    account.state.sent.push(intentId);
    return { ok: false, error: "This confirmation expired or was already used. Review the action again." };
  } } as ReturnType<typeof stellarAccount> });
  assert.deepEqual(plain(await ui.confirm()), [INTENT, true]);
  const all = await ui.settle();
  assert.deepEqual(ui.calls.prepares, [], "no fresh Review");
  assert.deepEqual(ui.calls.toasts, [], "no \"confirm again\"");
  assert.match(reviewShown(all), /This review expired/);
  assert.equal(ui.confirmButton(all), undefined);
});

test("an account that already had its username: nothing was sent, so the reviewed intent is kept", async () => {
  const ui = review({ handle: null });
  let all = await ui.openClaim();
  ui.claimForm(all).onClaimed("had_name", false);
  all = await ui.settle();
  assert.deepEqual(ui.calls.prepares, []);
  assert.match(text(ui.row(all)), /@had_name and your profile photo show/);
  assert.equal(ui.toggle(all).props.checked, false);
  assert.deepEqual(plain(await ui.confirm()), [INTENT, true]);
  assert.deepEqual(ui.calls.routes, ["/donate/v2-4/success"]);
});

test("a claim sent but not finished (cancelled while pending or failed) also prepares Review again", async () => {
  const ui = review({ handle: null });
  let all = await ui.openClaim();
  const sheet = ui.claimForm(all);
  sheet.onBusy?.(true);
  ui.account.register();
  sheet.onBusy?.(false);
  sheet.onCancel(true);
  all = await ui.settle();
  assert.deepEqual(ui.calls.prepares, ["10.00"]);
  assert.equal(ui.toggle(all).props.checked, false, "still Anonymous");
  assert.deepEqual(plain(await ui.confirm()), ["intent-2", false]);
  assert.deepEqual(ui.calls.routes, ["/donate/v2-4/success"]);
});

test("if preparing again after the claim finds the balance short, Review says so and offers no Confirm", async () => {
  const ui = review({ handle: null, prepareResult: { ok: false, code: "insufficient_balance", error: "Not enough", reason: "balance",
    spendableStroops: "1000", limitStroops: "1000", reserveStroops: "10000000", feeStroops: "120000" } });
  let all = await ui.openClaim();
  const sheet = ui.claimForm(all);
  sheet.onBusy?.(true); ui.account.register(); sheet.onBusy?.(false);
  sheet.onClaimed("new_name", true);
  all = await ui.settle();
  assert.equal(ui.confirmButton(all), undefined, "no stale transaction can be confirmed");
  assert.ok(all.some(node => node.props.role === "alert" && /more than your Salapi balance/.test(text(node))));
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

test("Indonesian and Tagalog Review: the toggle's states and Claim read in the app language", async () => {
  for (const [locale, claim, on] of [
    ["id", "Klaim username untuk menampilkannya.", "Kamu tampil sebagai Anonim di aktivitas galang dana ini, tanpa @username atau foto."],
    ["tl", "Kumuha ng username para maipakita ito.", "Lalabas kang Anonymous sa activity ng fundraiser na ito, walang @username o larawan."],
  ] as const) {
    const without = review({ locale, handle: null });
    assert.equal(text(without.claimLink(await without.settle())), claim);
    const named = review({ locale, handle: "rina_p" });
    const all = await named.settle();
    (named.toggle(all).props.onChange as (event: unknown) => void)({ target: { checked: true } });
    assert.ok(text(named.row(await named.settle())).includes(on), locale);
  }
});

test("the Review box reads \"Donate anonymously\" in all 4 languages", async () => {
  const labels = { en: "Donate anonymously", tl: "Mag-donate bilang anonymous", id: "Donasi sebagai anonim", vi: "Quyên góp ẩn danh" } as const;
  for (const [locale, label] of Object.entries(labels) as Array<[Locale, string]>) {
    const t = causeCopy(locale);
    assert.equal(t("Donate anonymously"), label, locale);
    for (const key of ["You appear as Anonymous in this cause's activity, with no @username or photo.", "@{name} and your profile photo show in this cause's activity. Tick to appear as Anonymous."] as const) {
      const line = t(key, { name: "rina_p" });
      assert.ok(line.length > 0 && (locale === "en" || line !== key), `${locale}: ${key}`);
    }
    const ui = review({ locale, handle: "rina_p" });
    const all = await ui.settle();
    assert.ok(text(ui.row(all)).startsWith(label), locale);
    assert.match(text(ui.row(all)), /@rina_p/, `${locale}: unticked names the donor`);
  }
});

test("Arrives instantly is the Cause receives row's own line, not a pill floating over the page", async () => {
  const ui = review({ locale: "id", handle: "rina_p" });
  const all = await ui.settle();
  const receives = all.find(node => node.props.className === "rowMain" && text(node).startsWith("Diterima galang dana"));
  assert.ok(receives, "the Cause receives label");
  assert.deepEqual(plain(nodes(receives.props.children).map(node => [node.type, text(node)])),
    [["strong", "Diterima galang dana"], ["small", "Tiba seketika."]]);
  const bar = all.find(node => node.props.className === "ctaBar");
  assert.ok(bar);
  assert.ok(!nodes(bar.props.children).some(node => node.type === "p"), "the bar holds no floating note");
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
  const server = {} as {
    recordCauseV2DonorDisplay(input: { ownerId: string; contractId: string; campaignId: string; transactionHash: string; showUsername: boolean }): Promise<boolean>;
    publicCauseV2Donations(contractId: string, campaignId: string): Promise<{ ok: boolean; donations: activity.CauseV2ActivityDonation[] }>;
  };
  runInNewContext(transpile("../lib/server/causeV2Activity.ts"), { exports: server, AbortSignal, Promise, Map, Set, Date, JSON, URL,
    require(name: string) {
      if (name === "server-only") return {};
      if (name === "@/lib/cause-v2-activity") return activity;
      if (name === "@/lib/local-preview") return { isLocalPreview: false };
      if (name === "@/lib/supabase/admin") return { createSupabaseAdmin: () => admin };
      if (name === "@/lib/supabase/env") return { SUPABASE_URL: "https://fixture.supabase.co", supabaseAdminConfigured: () => true };
      if (name === "@/lib/server/e2eHarness") return { harnessCauseV2Activity: async () => null };
      if (name === "@/lib/server/publicAccountPhoto") return { async readPublicAccountPhotosByHandle(named: Map<string, string>) {
        photoLookups.push(new Map(named));
        return new Map([...named.keys()].map(handle => [handle, `/api/public/account-photo/${handle}?v=AAAAAAAAAAAAAAAA`]));
      } };
      if (name === "@/lib/i18n/cause-seed-content") return causeSeedContent;
      // A closed sheet leaves at once here (no slide-out timer in this harness).
      if (name === "@/lib/ui/useExitDelay") return { EXIT_MS: 200, useExitDelay: (open: boolean) => open, useExitValue: (value: unknown) => value };
      if (instantTapStub(name)) return instantTapStub(name);
      throw Error(`Unexpected dependency ${name}`);
    },
  });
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

const feedCode = transpile("../components/cause/CauseActivityFeed.tsx");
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
  };
  const Sheet = ({ open, children }: { open: boolean; children: React.ReactNode }) => open ? React.createElement("div", { "data-sheet": "" }, children) : null;
  const feed = {} as { default: (props: Record<string, unknown>) => React.ReactElement };
  runInNewContext(feedCode, { exports: feed, Date, Math, Number,
    window: { sessionStorage: session, requestAnimationFrame(callback: () => void) { frames.push(callback); return frames.length; }, cancelAnimationFrame() {} },
    require(name: string) {
      if (name === "react") return hooks;
      if (name === "react/jsx-runtime") return jsxRuntime;
      if (name === "next/navigation") return { useRouter: () => router };
      if (name === "@remixicon/react") return new Proxy({ __esModule: true }, { get: (_, key) => key === "__esModule" ? true
        : () => React.createElement("svg", { "data-icon": String(key) }) });
      if (name === "@/components/AccountAvatar") return { __esModule: true, default: ({ photoUrl, name: who }: { photoUrl: string; name: string }) =>
        React.createElement("img", { src: photoUrl, "data-avatar": who }) };
      if (name === "@/lib/public-account-photo") return accountPhoto;
      if (name === "@/lib/format-stroops-display") return stroopsDisplay;
      if (name === "@/lib/usdc-money") return usdcMoney;
      if (name === "@/lib/cause-date") return causeDate;
      if (name === "@/lib/cause-v2-activity") return activity;
      if (name === "@/lib/cause-v2-just-donated") return justDonated;
      if (name === "@/lib/ui/session-owner") return { sessionOwnerId: async () => viewer };
      if (name === "@/lib/analytics") return { track() {}, trackOnce() {}, trackExpected() {}, expectConversion() {}, donationParams: () => ({}) };
      if (name === "./CauseParts") return { CauseSheet: Sheet, useClientReady: () => true };
      // Donor comments under each row (option C) read through Server Actions; here no comments and no own rows.
      if (name === "./CauseDonorComments") return { CauseRowComment: () => null,
        useCauseRowComments: () => ({ byHash: new Map(), standing: { own: [], free: [] }, reload: async () => {} }) };
      if (name === "./useCauseCopy") return { useCauseCopy: () => causeCopy("en"), useCauseLocale: () => "en" };
      if (name.endsWith(".module.css")) return cssModule;
      if (name === "@/lib/i18n/cause-seed-content") return causeSeedContent;
      // A closed sheet leaves at once here (no slide-out timer in this harness).
      if (name === "@/lib/ui/useExitDelay") return { EXIT_MS: 200, useExitDelay: (open: boolean) => open, useExitValue: (value: unknown) => value };
      if (instantTapStub(name)) return instantTapStub(name);
      if (name === "@/components/ui/MediaImg") return { __esModule: true, default: (props: { src: string; alt?: string }) => React.createElement("img", { src: props.src, alt: props.alt ?? "" }) };
      throw Error(`Unexpected dependency ${name}`);
    },
  });
  const props = { causeId, donorCount, organizer: "@maria_s", onRefresh() {}, activity: activityRead, ...extra };
  function render() {
    cursor = 0;
    const tree = feed.default(props);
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
    const buttons = nodes(render()).filter(node => node.type === "button" && node.props["aria-haspopup"] === "dialog");
    (buttons[index].props.onClick as () => void)();
    const markup = renderToStaticMarkup(render());
    return markup.slice(markup.indexOf("data-sheet"));
  }
  return { html, items, details, refreshes };
}

const STALE = { donations: [], donationsAvailable: true, updates: [], updatesAvailable: true };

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
  read.resolve({ ok: false, pending: true, error: "Still settling." });
  all = await ui.settle();
  assert.match(status(all), /Thank you, @rina_p/);
  assert.doesNotMatch(status(all), /Still settling|Checking/);
});

test("Back then Forward to an in-place Thank you restores Review's screen at /success?tx=: it is Thank you, read from the status", async () => {
  const ui = review({ handle: "rina_p", step: "review", address: `/donate/v2-4/success?tx=${TX}` });
  const all = await ui.settle();
  assert.ok(all.some(node => node.props["data-testid"] === "cause-v2-donate-success"), "the address is Success");
  assert.equal(ui.confirmButton(all), undefined);
  assert.doesNotMatch(text(all.find(node => node.props["data-testid"] === "cause-v2-donate-success")), /review expired|No donation was submitted/i);
  assert.match(status(all), /Thank you, @rina_p/);
  assert.equal(ui.calls.checks, 1, "read from the status, as a reload would");
  // A Review address is still Review.
  const plainReview = review({ handle: "rina_p", step: "review", address: "/donate/v2-4/review" });
  assert.ok((await plainReview.settle()).some(node => node.props["data-testid"] === "cause-v2-donate-review"));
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
  const parts = {} as { CauseSheet: (props: Record<string, unknown>) => unknown };
  runInNewContext(transpile("../components/cause/CauseParts.tsx"), { exports: parts, HTMLElement: FakeElement,
    document: { activeElement: opener, getElementById: () => ({}), querySelectorAll: () => [container] },
    window: { requestAnimationFrame(callback: () => void) { frames.push(callback); return frames.length; }, cancelAnimationFrame() {},
      addEventListener(name: string, listener: (event: unknown) => void) { listeners.set(name, listener); }, removeEventListener(name: string) { listeners.delete(name); } },
    require(name: string) {
      if (name === "react") return hooks;
      if (name === "react/jsx-runtime") return jsxRuntime;
      if (name === "react-dom") return { createPortal: (node: unknown) => node };
      if (name === "@remixicon/react") return icons;
      if (name === "@/lib/cause-date") return causeDate;
      if (name.endsWith(".module.css")) return cssModule;
      if (name === "@/lib/i18n/cause-seed-content") return causeSeedContent;
      // A closed sheet leaves at once here (no slide-out timer in this harness).
      if (name === "@/lib/ui/useExitDelay") return { EXIT_MS: 200, useExitDelay: (open: boolean) => open, useExitValue: (value: unknown) => value };
      if (instantTapStub(name)) return instantTapStub(name);
      if (name === "@/components/ui/MediaImg") return { __esModule: true, default: (props: { src: string; alt?: string }) => React.createElement("img", { src: props.src, alt: props.alt ?? "" }) };
      throw Error(`Unexpected dependency ${name}`);
    },
  });
  const closes: number[] = [];
  const render = (open: boolean, n: number) => {
    cursor = 0;
    parts.CauseSheet({ open, title: "Choose a username", onClose: () => closes.push(n), children: null });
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
  assert.match(text(card.find(node => node.props.className === "giftFoot")), /^Organized by@maria_sDisaster VaultGets 1% of this gift$/);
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

// The web Activity's cause panel gives each side a tab of its own: `only` shows that side, with no User / Organizer switch.
test("the cause Activity feed shows one side without the switch when the web panel asks for it", async () => {
  const update = { id: "u1", title: "Lamps up", body: "Four of twelve.", media: [], createdAt: "2026-12-05T02:30:00.000Z" };
  const read = { ...STALE, donations: [donation(3, "@ben_g")], updates: [update] };
  const page = await causePage(sessionStore(), read, 1).html();
  assert.match(page, /aria-pressed="true">User</, "the cause page keeps its switch");
  const donors = await causePage(sessionStore(), read, 1, "4", OWNER, { only: "User" }).html();
  assert.doesNotMatch(donors, /aria-pressed/);
  assert.match(donors, /data-testid="cause-activity-donation"/);
  assert.doesNotMatch(donors, /cause-activity-update/);
  const news = await causePage(sessionStore(), read, 1, "4", OWNER, { only: "Organizer" }).html();
  assert.doesNotMatch(news, /aria-pressed/);
  assert.match(news, /data-testid="cause-activity-update"[\s\S]*Lamps up/);
  assert.doesNotMatch(news, /cause-activity-donation/);
});
