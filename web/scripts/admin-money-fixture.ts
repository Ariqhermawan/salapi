// Made-up accounts and a made-up ledger for the admin's money pages (lib/admin-money-view.ts): one account of every kind, and
// each of the seven pays one fee and gets one network fee paid. Used by scripts/admin-money-view.test.mts and, in a real
// browser, e2e/admin-money-view.spec.ts. The ones that must not count move more than the real one, so a leak shows in a scale.
import type { FeeLedger, FeeRow, Person, Segment } from "../lib/admin-money.ts";
import type { MoneyData } from "../lib/admin-money-view.ts";
import type { AdminAuthUser } from "../lib/admin-users.ts";
import { appRequire } from "./app-require.ts";

const load = appRequire();
export const view = load<typeof import("../lib/admin-money-view.ts")>("@/lib/admin-money-view");
const { renderAdminDocument } = load<typeof import("../lib/admin-view.ts")>("@/lib/admin-view");
const { FEE_WALLETS } = load<typeof import("../lib/admin-fee-wallets.ts")>("@/lib/admin-fee-wallets");
const { accountSegment } = load<typeof import("../lib/admin-users.ts")>("@/lib/admin-users");

export const NOW = new Date("2026-12-25T03:00:00Z");
/** 56 characters like a wallet address, and readable in a failure. */
export const wallet = (name: string) => `G${name.toUpperCase().replace(/[^A-Z]/g, "")}`.padEnd(56, "A");
export const [MAIN, SECOND, FORMER] = FEE_WALLETS.map(item => item.address), SPONSOR = wallet("sponsor");
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const user = (n: number, over: Partial<AdminAuthUser> = {}): AdminAuthUser => ({ id: id(n), created_at: `2026-12-${String(10 + n).padStart(2, "0")}T05:00:00Z`, ...over });

/** Every kind of payer. `unknown` has no account, `salapi` is a fee wallet of ours. */
export const CAST: Record<Segment, { name: string | null; wallet: string; user: AdminAuthUser | null }> = {
  real: { name: "wening", wallet: wallet("wening"), user: user(1) },
  team: { name: "timsatu", wallet: wallet("timsatu"), user: user(2, { team: true }) },
  qa: { name: "ujisatu", wallet: wallet("ujisatu"), user: user(3, { email: "x.test" }) },
  simulation: { name: "contohsatu", wallet: wallet("contohsatu"), user: user(4, { app_metadata: { synthetic: true } }) },
  load_test: { name: "bebansatu", wallet: wallet("bebansatu"), user: user(5, { user_metadata: { is_load_test_user: true } }) },
  salapi: { name: null, wallet: MAIN, user: null },
  unknown: { name: null, wallet: wallet("tanpaakun"), user: null },
};
export const SEGMENTS = Object.keys(CAST) as Segment[];
const ORGANIZER = { name: "penggalang", wallet: wallet("penggalang"), user: user(6) };

let event = 0;
export const row = (over: Partial<FeeRow>): FeeRow => ({
  account: FORMER, eventId: String(27_000_000_000_000_000n + BigInt(++event)), leg: 0, kind: "tip", action: null, units: 1n, amountUnits: null, tipUnits: null,
  payerWallet: null, toWallet: null, contractId: null, campaignId: null, hash: event.toString(16).padStart(64, "0"), at: "2026-12-20T05:00:00Z", ...over,
});
export const gas = (payerWallet: string, units: bigint, over: Partial<FeeRow> = {}) => row({ account: SPONSOR, kind: "network_fee", action: "donate", units: -units, payerWallet, ...over });

/** What each of the seven paid (USDC) and was paid for (XLM). Only the first is real. */
export const FEE_UNITS: Record<Segment, bigint> = { real: 200_000n, team: 50_000_001n, qa: 60_000_002n, simulation: 70_000_003n, load_test: 80_000_004n, salapi: 90_000_005n, unknown: 11_000_006n };
export const GAS_UNITS: Record<Segment, bigint> = { real: 1_234_567n, team: 31_000_001n, qa: 32_000_002n, simulation: 33_000_003n, load_test: 34_000_004n, salapi: 35_000_005n, unknown: 36_000_006n };
export const seven = (): FeeRow[] => [
  row({ account: SPONSOR, kind: "other", units: 100_000_000_000n, at: "2026-12-10T05:00:00Z" }),
  ...SEGMENTS.flatMap(segment => [
    row({ units: FEE_UNITS[segment], amountUnits: FEE_UNITS[segment] * 100n, payerWallet: CAST[segment].wallet, toWallet: ORGANIZER.wallet }),
    gas(CAST[segment].wallet, GAS_UNITS[segment], { contractId: "CCAUSE", campaignId: "7", amountUnits: 25_000_000n, ...(segment === "salapi" && { action: "send", toWallet: ORGANIZER.wallet, contractId: null, campaignId: null }) }),
  ]),
];

/** Every wallet holds exactly what its rows add up to, unless `over` says otherwise. */
export function ledger(rows: readonly FeeRow[], over: Partial<FeeLedger> = {}): FeeLedger {
  const accounts = [...FEE_WALLETS.map(item => item.address), SPONSOR].map(address => ({ address, gap: 0n, held: rows.reduce((sum, item) => item.account === address ? sum + item.units : sum, 0n) }));
  return { rows, accounts, caughtUp: true, readAt: NOW.toISOString(), ...over };
}
export const LIMITS: NonNullable<MoneyData["limits"]> = { mode: "on", capStroops: 1_000_000_000n, dailyLimit: 200, floorStroops: 1_000_000_000n, signupFloorStroops: 10_000_000_000n, unlanded: 0,
  account: { nativeStroops: 99_000_000_000n, availableStroops: 98_000_000_000n, sponsoring: 200, baseReserveStroops: 5_000_000n } };
export const MOVES: NonNullable<MoneyData["moves"]> = { wallets: FEE_WALLETS.map(item => ({ wallet: item, key: item.secretEnv ? "ready" : "view_only" })), moves: [], sponsored: true, now: NOW };

export function data(rows: readonly FeeRow[] = seven(), over: Partial<MoneyData> = {}, more: { name: string; wallet: string; user: AdminAuthUser }[] = []): MoneyData {
  const everyone = [...Object.values(CAST), ORGANIZER, ...more], users = everyone.flatMap(item => item.user ?? []);
  const person = (address: string): Person => {
    const found = everyone.find(item => item.wallet === address);
    return { wallet: address, userId: found?.user?.id ?? null, username: found?.name ?? null, segment: found?.user ? accountSegment(found.user) : found?.wallet === MAIN ? "salapi" : "unknown" };
  };
  const latest = new Map(users.map(item => [item.id, { wallet: null, username: "x", txSent: item.id === id(1) ? 9 : 1 }]));
  return { ledger: ledger(rows), accounts: { users, person }, causes: new Map([["CCAUSE:7", "Buku untuk <b>desa</b>"]]), now: NOW, limits: LIMITS, moves: MOVES,
    snapshot: { day: "2026-12-25", capturedAt: "2026-12-24T17:20:00Z", latest, weekAgoDay: null, weekAgoAt: null, weekAgo: null }, ...over };
}
/** More real people, `real(3)` is @orang3. */
export const real = (n: number) => ({ name: `orang${n}`, wallet: wallet(`orang${"abcdefghij"[n]}`), user: user(10 + n) });

export function open(query = "", from: MoneyData = data()) {
  const page = view.renderMoneyPage({ viewerId: id(2), viewerEmail: null, appUrl: "https://salapi.app" }, from, new URLSearchParams(query));
  return { ...page, main: /<\/style>([\s\S]*)<\/main>/.exec(page.body.value)![1], document: () => renderAdminDocument(page.title, page.body) };
}
