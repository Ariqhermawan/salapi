// Test stand-ins for the instant-taps caches (lib/ui/private-cache.ts, lib/ui/private-read.ts,
// lib/server/shortReadCache.ts) in the isolated-module tests that compile one file with a fixed dependency map. They
// keep nothing, so every read goes through as it did before the caches; scripts/private-cache.test.mts tests the real
// modules.
import * as passkeyWallet from "../lib/passkey-wallet.ts";

const PRIVATE_KEYS = {
  homeWallet: "home-wallet", homeHandle: "home-handle", activity: "/api/account/activity", spending: "/api/account/spending",
  receive: "/api/account/receive", you: "you-overview", yourCauses: "your-causes", photo: "account-photo", causeNotices: "inbox-cause-notices",
};
const privateCache = {
  PRIVATE_KEYS, vaultPoolKey: (vaultKey: string) => `vault-pool:${vaultKey}`, PRIVATE_CACHE_INVALIDATED: "salapi:private-read-invalidated", FRESH_READ_HEADER: "x-salapi-fresh",
  PRIVATE_CACHE_MAX_AGE_MS: 60 * 60_000,
  isMoneyKey: () => false,
  rememberOwner() {}, knownOwner: () => null, readCached: () => null, writeCached() {},
  revalidateCached: (_owner: string, _key: string, read: (fresh: boolean) => Promise<unknown>) => read(false),
  cacheGeneration: () => "0", invalidateCached() {}, invalidateMoneyReads() {}, clearPrivateCache() {},
  freshHeaders: () => ({}),
};
const privateRead = {
  ...privateCache,
  privateCacheOwner: async () => null,
  warmPrivateReads: async () => {},
  keepActivityAfterWrite: async () => {},
  readReceiveState: async () => { throw new Error("Receive reads are not part of this test"); },
};
const shortReadCache = {
  cachedRead: (_key: string, _ttl: number, read: () => Promise<unknown>) => read(),
  forgetReads() {}, freshRequested: () => false,
  READ_TTL: { account: 4_000, ledger: 15_000, network: 600_000, username: 60_000, activity: 5_000 },
};

const MONEY_SLOT = "⁣";
/** components/ui/MoneyFlow.tsx as plain text: a figure is its value, a MoneyLine is its line with the value in place. */
export const moneyFlowStub = {
  __esModule: true, MONEY_SLOT,
  default: ({ value }: { value: string }) => value,
  MoneyLine: ({ line, value }: { line: string; value: string }) => line.replace(MONEY_SLOT, value),
};

export const passkeyApprovalStub = {
  usePasskeyCustody() {}, primePasskeyCustody: async () => undefined,
  startPasskeyApproval: () => null, openPasskeyApproval: () => null, passkeyApprovalMessage: (outcome: string) => outcome,
};

/** The stand-in for one of the cache modules, or undefined for any other dependency. `resolve` gives the test's own
 *  stand-in for another module: the @username read (lib/server/walletUsername.ts) goes to its "@/lib/server/stellar". */
export function instantTapStub(name: string, resolve?: (name: string) => unknown): unknown {
  // Passkey wallets (lib/passkey-approval.ts): every wallet in these tests is a server wallet, so Confirm runs as before.
  if (name === "@/lib/passkey-approval") return passkeyApprovalStub;
  if (name === "@/lib/passkey-wallet") return passkeyWallet;
  if (name === "@/lib/server/walletUsername" && resolve) return {
    walletUsernameOf(address: string) {
      const stellar = resolve("@/lib/server/stellar") as { CONTRACTS: { usernameRegistry: string }; readContract(...args: unknown[]): Promise<unknown>; sc: { addr(value: string): unknown } };
      return stellar.readContract(stellar.CONTRACTS.usernameRegistry, "username_of", [stellar.sc.addr(address)]);
    },
    // The live-wallet check (a deleted account's name) is lib/recipient-review.ts's, tested in transfer-recipient.test.mts.
    resolveUsernameWallet(username: string) {
      const stellar = resolve("@/lib/server/stellar") as { CONTRACTS: { usernameRegistry: string }; readContract(...args: unknown[]): Promise<unknown>; sc: { str(value: string): unknown } };
      return stellar.readContract(stellar.CONTRACTS.usernameRegistry, "resolve", [stellar.sc.str(username)]);
    },
    forgetWalletUsername() {},
  };
  // A rolling money figure reads as its text here: the roll itself (NumberFlow) is tested in amount-field.test.mts.
  if (name === "@/components/ui/MoneyFlow") return moneyFlowStub;
  // Shallow harnesses keep the loading list as one element: its label is what they check.
  if (name === "@/components/ui/LoadingSkeleton") return { SkeletonLine: "SkeletonLine", SkeletonRows: "SkeletonRows" };
  // No account of its own in these tests, unless one names it: Send then keeps its marker under the plain key.
  if (name === "@/lib/ui/session-owner") return resolve?.(name) ?? { sessionCookieOwner: () => null, sessionOwnerId: async () => null };
  // The phone's Back needs a browser: e2e/back-closes-sheet.spec.ts and app-navigation.test.mts.
  if (name === "@/lib/ui/useBackCloses") return { useBackCloses() {} };
  // app/actions.ts reads one time bound with it; the file itself is tested in transaction-receipt.test.mts.
  if (name === "@/lib/transaction-receipt") return { preparedMaxTime: () => null };
  if (name === "@/lib/ui/private-cache" || name === "./private-cache") return privateCache;
  if (name === "@/lib/ui/private-read" || name === "./private-read") return privateRead;
  if (name === "@/lib/server/shortReadCache" || name === "./shortReadCache") return shortReadCache;
  return undefined;
}
