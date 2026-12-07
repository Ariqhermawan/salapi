import "server-only";
import { CONTRACTS, readContract, sc } from "@/lib/server/stellar";
import { cachedRead, forgetReads, READ_TTL } from "@/lib/server/shortReadCache";

const key = (address: string) => `username:${address}`;

/**
 * The registry's `username_of` for a wallet, as `readContract` answers it (a string; it throws `Error(Contract, #3)`
 * when the wallet has none). A registered name is kept for a minute per server instance (shortReadCache), so the
 * wallet card, You and Receive do not each wait on a Soroban simulation; a wallet without a name is always read again,
 * so a name just claimed on another instance is never hidden. `fresh` reads again.
 */
export function walletUsernameOf(address: string, fresh = false): Promise<unknown> {
  const read = () => readContract(CONTRACTS.usernameRegistry, "username_of", [sc.addr(address)]);
  return cachedRead(key(address), READ_TTL.username, read, { fresh }).then(value => {
    if (typeof value !== "string" || !value) forgetReads(key(address));
    return value;
  });
}

/** After this wallet registers or renames its @username here. */
export function forgetWalletUsername(address: string) { forgetReads(key(address)); }
