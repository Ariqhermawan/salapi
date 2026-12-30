import "server-only";
import { CONTRACTS, readContract, sc } from "@/lib/server/stellar";
import { dropNameSnapshots } from "@/lib/server/publicCatalogSnapshot";
import { cachedRead, forgetReads, READ_TTL } from "@/lib/server/shortReadCache";

import { createSupabaseAdmin } from "@/lib/supabase/admin";

import { supabaseAdminConfigured } from "@/lib/supabase/env";

import { liveUsernameWallet } from "@/lib/recipient-review";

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

/** The wallet's @username; null only when the registry says it has none. Throws when that cannot be read. */
export async function walletHandle(address: string, fresh = false): Promise<string | null> {
  let handle: unknown;
  try { handle = await walletUsernameOf(address, fresh); }
  // username-registry::Error::NotFound = 3.
  catch (error) { if (error instanceof Error && /Error\(Contract, #3\)/.test(error.message)) return null; throw error; }
  if (typeof handle !== "string" || !handle) throw new Error("The username could not be read.");
  return handle;
}

/** After this wallet registers or renames its @username here. */
export function forgetWalletUsername(address: string) { forgetReads(key(address)); dropNameSnapshots(); }

/** The registry's `resolve` for a @username that money is sent to: a name whose wallet no Salapi account holds any more
 *  (a deleted account) fails as not registered (`liveUsernameWallet`). */
export function resolveUsernameWallet(username: string, timeout?: number): Promise<unknown> {
  return liveUsernameWallet(username, name => readContract(CONTRACTS.usernameRegistry, "resolve", [sc.str(name)], timeout), async address => {
    // ponytail: without the admin client there is nothing to check against, and such a server cannot send either.
    if (!supabaseAdminConfigured()) return true;
    const { data, error } = await createSupabaseAdmin().from("wallets").select("user_id").eq("public_key", address).limit(1);
    if (error) throw new Error(`Wallet lookup failed: ${error.message}`);
    return (data ?? []).length > 0;
  });
}
