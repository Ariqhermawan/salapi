import "server-only";
import { isAuthSessionMissingError, type User } from "@supabase/supabase-js";
import { StrKey } from "@stellar/stellar-sdk";
import { createSupabaseServer } from "@/lib/supabase/server";
import { createSupabaseAdmin } from "@/lib/supabase/admin";
import { supabaseConfigured, supabaseAdminConfigured } from "@/lib/supabase/env";
import { isLocalPreview } from "@/lib/local-preview";
import { CONTRACTS, readContract, sc } from "@/lib/server/stellar";
import type { AccountDetailsResult } from "@/lib/account-details";

type Owner = { ok: true; user: User } | { ok: false; code: "unavailable" | "unauthenticated" | "account_changed" | "invalid_input" };
async function requestOwner(expectedOwner: unknown): Promise<Owner> {
  if (typeof expectedOwner !== "string" || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(expectedOwner))
    return { ok: false, code: "invalid_input" };
  if (isLocalPreview || !supabaseConfigured()) return { ok: false, code: "unavailable" };
  try {
    const supabase = await createSupabaseServer();
    const { data, error } = await supabase.auth.getUser();
    if (error) return { ok: false, code: data.user === null && isAuthSessionMissingError(error) ? "unauthenticated" : "unavailable" };
    if (data.user === null) return { ok: false, code: "unauthenticated" };
    if (!data.user || typeof data.user.id !== "string") return { ok: false, code: "unavailable" };
    if (data.user.id !== expectedOwner) return { ok: false, code: "account_changed" };
    return { ok: true, user: data.user };
  } catch (error) {
    return { ok: false, code: isAuthSessionMissingError(error) ? "unauthenticated" : "unavailable" };
  }
}

/** Reads only the authenticated owner's saved public wallet. Never provisions or signs. */
export async function readAccountDetails(expectedOwner: unknown): Promise<AccountDetailsResult> {
  const owner = await requestOwner(expectedOwner);
  if (!owner.ok) return owner;
  const account = {
    ownerId: owner.user.id, email: typeof owner.user.email === "string" ? owner.user.email.trim() : "",
    address: null as string | null, handle: null as string | null, identityUnavailable: false,
  };
  if (!supabaseAdminConfigured()) return { ok: true, account: { ...account, identityUnavailable: true } };
  try {
    const { data, error } = await createSupabaseAdmin().from("wallets").select("public_key").eq("user_id", owner.user.id).maybeSingle();
    if (error) throw new Error("Wallet identity unavailable");
    if (data === null) return { ok: true, account };
    if (typeof data?.public_key !== "string" || !StrKey.isValidEd25519PublicKey(data.public_key)) throw new Error("Invalid wallet identity");
    account.address = data.public_key;
    try {
      const handle = await readContract(CONTRACTS.usernameRegistry, "username_of", [sc.addr(data.public_key)]);
      if (typeof handle === "string" && /^[a-z0-9_]{3,32}$/.test(handle)) account.handle = handle;
      else account.identityUnavailable = true;
    } catch (error) {
      if (!(error instanceof Error && /Error\(Contract, #3\)/.test(error.message))) account.identityUnavailable = true;
    }
    return { ok: true, account };
  } catch { return { ok: true, account: { ...account, identityUnavailable: true } }; }
}

/**
 * The same guarded read for whoever this request is signed in as, for a page to start on the server while it renders
 * (perf round 4: Account details waited for the photo read, then a Server Action, one after the other). Null for a
 * guest or an unreadable session; the screen then reads through its Server Action as before.
 */
export async function readCurrentAccountDetails(): Promise<AccountDetailsResult | null> {
  if (isLocalPreview || !supabaseConfigured()) return null;
  try {
    const { data } = await (await createSupabaseServer()).auth.getUser();
    return data.user?.id ? await readAccountDetails(data.user.id) : null;
  } catch { return null; }
}
