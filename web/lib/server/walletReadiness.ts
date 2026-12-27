// Server-only Testnet account readiness. This never signs a transaction or
// replaces a saved wallet. A provider outage is not a zero balance or a 404.
import { StrKey } from "@stellar/stellar-sdk";
import { nativeBalanceToStroops } from "@/lib/money";

const HORIZON_TESTNET = "https://horizon-testnet.stellar.org";
const FRIENDBOT_TESTNET = "https://friendbot.stellar.org";
const REQUEST_TIMEOUT_MS = 4_000;
/** Friendbot answers only once its funding transaction is in a closed ledger: about 5 s, often more. */
const FRIENDBOT_TIMEOUT_MS = 15_000;
/** How long a new account has, from the faucet request on, to show up funded on Horizon. */
export const FUNDING_CONFIRMATION_MS = 20_000;
/** Waits between Horizon reads while funding is confirmed: soon at first, then backing off. */
const CONFIRMATION_BACKOFF_MS = [1_000, 1_000, 2_000, 2_000, 3_000, 3_000, 4_000] as const;
/** After a definite faucet refusal, an earlier or concurrent setup may still have activated the address. */
const REFUSAL_GRACE_MS = 4_000;
/** A read started near the deadline still gets a fair chance to answer. */
const LAST_READ_MS = 1_500;

export class WalletAccountMissingError extends Error {
  constructor() {
    super("Your saved wallet is not yet active on Stellar Testnet. Retry wallet setup.");
    this.name = "WalletAccountMissingError";
  }
}

function validAddress(address: string) {
  if (typeof address !== "string" || !StrKey.isValidEd25519PublicKey(address))
    throw new Error("Your saved wallet address is invalid. No transaction was submitted.");
}

/**
 * One Horizon account read: the native balance it was validated for, and the account JSON it came in. Horizon returns
 * every balance in that one answer, so a caller that also needs the Circle USDC line or the reserve inputs (Home,
 * PR-12) reads them from `account` instead of asking Horizon again. Only `nativeStroops` is validated here; anything
 * else read from `account` is the caller's to validate.
 */
export type TestnetAccountRead = { nativeStroops: bigint; account: Readonly<Record<string, unknown>> };

/** One fixed-host request, including its body, has a finite deadline. Reads only: null for an account that is not active. */
export async function accountRead(address: string, timeoutMs = REQUEST_TIMEOUT_MS): Promise<TestnetAccountRead | null> {
  validAddress(address);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(`${HORIZON_TESTNET}/accounts/${address}`, {
      cache: "no-store", redirect: "error", signal: controller.signal,
    });
    // Only an explicit not-found response authorizes account-creation funding.
    if (response.status === 404) return null;
    if (!response.ok) throw new Error("Horizon request failed");
    const raw: unknown = await response.json();
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw new Error("Invalid account response");
    const account = raw as { account_id?: unknown; balances?: unknown };
    if (account.account_id !== address || !Array.isArray(account.balances)) throw new Error("Invalid account identity");
    const native = account.balances.filter(value => value && typeof value === "object" && value.asset_type === "native");
    if (native.length !== 1 || typeof native[0].balance !== "string" ||
      !/^(?:0|[1-9]\d{0,12})(?:\.\d{1,7})?$/.test(native[0].balance)) throw new Error("Invalid native balance");
    const amount = nativeBalanceToStroops(native[0].balance);
    if (amount === null || amount > 9_223_372_036_854_775_807n) throw new Error("Invalid native amount");
    return { nativeStroops: amount, account: raw as Record<string, unknown> };
  } catch {
    throw new Error("Your Testnet wallet balance is unavailable. Retry when Horizon is reachable.");
  } finally {
    clearTimeout(timer);
  }
}

async function accountBalance(address: string, timeoutMs = REQUEST_TIMEOUT_MS): Promise<bigint | null> {
  const read = await accountRead(address, timeoutMs);
  return read === null ? null : read.nativeStroops;
}

/** Actual native balance only. Missing and unavailable are never fabricated 0. */
export async function getTestnetNativeBalance(address: string): Promise<bigint> {
  const balance = await accountBalance(address);
  if (balance === null) throw new WalletAccountMissingError();
  return balance;
}

type FaucetOutcome = "accepted" | "refused" | "unknown";

/** One faucet request for this address. Its answer only shapes the wait: Horizon alone says the account is ready. */
function askFriendbot(address: string) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), FRIENDBOT_TIMEOUT_MS);
  const outcome = (async (): Promise<FaucetOutcome> => {
    try {
      const response = await fetch(`${FRIENDBOT_TESTNET}/?addr=${encodeURIComponent(address)}`, {
        cache: "no-store", redirect: "error", signal: controller.signal,
      });
      // The body is not evidence of account readiness. Horizon is authoritative.
      await response.body?.cancel().catch(() => {});
      if (response.ok) return "accepted";
      // A 4xx is a definite answer (already funded, rate limited, refused). A 5xx or 408 is not: the
      // faucet's own submission may still land.
      return response.status >= 400 && response.status < 500 && response.status !== 408 ? "refused" : "unknown";
    } catch {
      // A lost or timed-out response does not establish whether Friendbot created the account.
      return "unknown";
    } finally {
      clearTimeout(timer);
    }
  })();
  return { outcome, cancel: () => controller.abort() };
}

const pause = (ms: number) => new Promise<void>(resolve => { setTimeout(resolve, Math.max(0, ms)); });

/**
 * Existing accounts (including zero/low balances) cost one Horizon read and never trigger the faucet. Only an
 * explicit Horizon 404 asks Friendbot, once, for the SAME address; then Horizon is read with backoff until the
 * account shows up funded or FUNDING_CONFIRMATION_MS has passed. Friendbot answers only after its transaction is
 * in a ledger, and Horizon can trail that, so a faucet reply that timed out, was lost or came before Horizon caught
 * up is not a failure: the account showing up on Horizon is the success, whatever the faucet said. A definite
 * faucet refusal ends the wait early, after a short grace for an earlier or concurrent setup's funding.
 * Idempotent: a retry reads the same address and never mints, replaces or double-funds a wallet.
 */
export async function ensureTestnetAccount(address: string, createAccount?: AccountCreator): Promise<bigint> {
  return (await ensureTestnetAccountRead(address, createAccount)).nativeStroops;
}

/** Creates the missing account some other way than Friendbot (the fee sponsor's sponsored-reserve account, with
 *  NETWORK_FEE_SPONSOR_MODE=on). Its answer only shapes the wait, exactly like the faucet's: Horizon decides. */
export type AccountCreator = () => Promise<FaucetOutcome>;

/** `ensureTestnetAccount` with the account JSON of the read that confirmed it (same requests, same rules). */
export async function ensureTestnetAccountRead(address: string, createAccount?: AccountCreator): Promise<TestnetAccountRead> {
  const current = await accountRead(address);
  if (current !== null) return current;

  const deadline = Date.now() + FUNDING_CONFIRMATION_MS;
  const faucet = createAccount
    ? { outcome: createAccount().catch((): FaucetOutcome => "unknown"), cancel: () => {} }
    : askFriendbot(address);
  // Set from the faucet's reply, which may arrive at any point of the wait (or never).
  let outcome = null as FaucetOutcome | null;
  let refusedAt = Infinity;
  void faucet.outcome.then(value => {
    outcome = value;
    if (value === "refused") refusedAt = Date.now();
  });
  let lastRead: "missing" | "unavailable" = "missing";
  try {
    for (let attempt = 0; ; attempt++) {
      const stopAt = Math.min(deadline, refusedAt + REFUSAL_GRACE_MS);
      const now = Date.now();
      if (now >= stopAt) break;
      await pause(Math.min(CONFIRMATION_BACKOFF_MS[Math.min(attempt, CONFIRMATION_BACKOFF_MS.length - 1)], stopAt - now));
      try {
        const confirmed = await accountRead(address, Math.min(REQUEST_TIMEOUT_MS, Math.max(LAST_READ_MS, deadline - Date.now())));
        if (confirmed !== null) return confirmed;
        lastRead = "missing";
      } catch {
        // A brief Horizon outage while funding is in flight is read again until the deadline. (The address itself
        // was validated by the first read.)
        lastRead = "unavailable";
      }
    }
  } finally {
    // Confirmed or out of time: a faucet reply still in flight no longer matters.
    faucet.cancel();
  }
  if (lastRead === "unavailable") throw new Error("Your Testnet wallet balance is unavailable. Retry when Horizon is reachable.");
  throw new Error(outcome === "accepted"
    ? "Testnet funding is not confirmed yet. Your wallet address is saved. Retry wallet setup."
    : "Testnet funding could not be confirmed. Your wallet address is saved. Retry wallet setup.");
}
