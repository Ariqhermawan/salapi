import "server-only";
import type { Accounts, Person } from "@/lib/admin-money";
import { ACCOUNT_MARKS, accountSegment, markTeam, parseAdminIds, ruleSegment, type AccountMark } from "@/lib/admin-users";
import { isLocalPreview } from "@/lib/local-preview";
import { loadAdminDirectory } from "@/lib/server/adminDirectory";
import { everyRow } from "@/lib/server/causeV5Withdrawals";
import { createSupabaseAdmin } from "@/lib/supabase/admin";
import { supabaseAdminConfigured } from "@/lib/supabase/env";
import { SALAPI_SECOND_FEE_WALLET, USDC_WITHDRAWAL_FEE_WALLET } from "@/lib/usdc";

// What each account is, for every page of the admin panel. The segment itself is decided by accountSegment and who counts by
// isCounted (lib/admin-users.ts); this module gives it the server's team list, names the person behind a wallet, and writes the mark
// an admin gives an account.

/** Salapi's own wallets that can pay: a fee wallet emptied from the panel. The former one belongs to a team account. */
const OWN_WALLETS: ReadonlySet<string> = new Set([USDC_WITHDRAWAL_FEE_WALLET, SALAPI_SECOND_FEE_WALLET]);

/** Admins and the other internal accounts, by lowercase user id. The one place that reads this list. */
export function teamIds(): ReadonlySet<string> {
  return new Set([...parseAdminIds(process.env.SALAPI_ADMIN_USER_IDS), ...parseAdminIds(process.env.SALAPI_TEAM_USER_IDS)]);
}

/** Every account with its segment settled, and the person behind a wallet: its own, or that of a cause it created. Throws
 *  when the wallets cannot be read, because every payer would then look like someone without an account. */
export async function readAccounts(): Promise<Accounts> {
  const db = createSupabaseAdmin();
  const [directory, causes] = await Promise.all([
    loadAdminDirectory(),
    // Public columns only: secret_cipher never leaves the database here.
    everyRow((from, to) => db.from("cause_wallets").select("public_key, owner_id").order("public_key").range(from, to)) as Promise<{ public_key: string; owner_id: string }[]>,
  ]);
  if (directory.walletCount === null) throw new Error("Wallets are unavailable.");
  const users = markTeam(directory.users, teamIds()), people = new Map<string, Omit<Person, "wallet">>();
  const byId = new Map(users.map(user => [user.id, { userId: user.id, username: user.wallet?.username ?? null, segment: accountSegment(user) }]));
  for (const { public_key, owner_id } of causes) { const owner = byId.get(owner_id); if (owner) people.set(public_key, owner); }
  for (const user of users) if (user.wallet) people.set(user.wallet.address, byId.get(user.id)!);
  return { users, person: wallet => ({ wallet, ...people.get(wallet) ?? { userId: null, username: null, segment: OWN_WALLETS.has(wallet) ? "salapi" : "unknown" } }) };
}

/** The mark form's two fields, each exactly once and nothing else. Null: not a form this panel sent. */
export function parseAccountMark(fields: URLSearchParams): { userId: string; as: AccountMark } | null {
  const [userId] = parseAdminIds(fields.get("userId") ?? undefined), as = ACCOUNT_MARKS.find(mark => mark === fields.get("as"));
  return userId && userId === fields.get("userId")?.toLowerCase() && as && [...fields.keys()].sort().join() === "as,userId" ? { userId, as } : null;
}

/** Marks an account as team or test, or real again, with who did it and when. Nothing is written for an id nobody has, or for
 *  an account its own data or the server's settings already decide. The admin route checks its gate before calling this. */
export async function setAccountMark({ userId, as, actorId }: { userId: string; as: AccountMark; actorId: string }): Promise<{ ok: boolean }> {
  if (!parseAdminIds(process.env.SALAPI_ADMIN_USER_IDS).has(actorId.toLowerCase()) || !ACCOUNT_MARKS.includes(as)) return { ok: false };
  if (isLocalPreview || !supabaseAdminConfigured()) return { ok: false };
  try {
    const { auth: { admin } } = createSupabaseAdmin();
    const { data, error } = await admin.getUserById(userId);
    if (error || data.user?.id !== userId || ruleSegment(markTeam([data.user], teamIds())[0])) return { ok: false };
    // GoTrue merges app_metadata by key, so provider and the rest stay; a null value removes the key.
    const saved = await admin.updateUserById(userId, { app_metadata: { salapi_segment: as === "real" ? null : { as, by: actorId, at: new Date().toISOString() } } });
    return { ok: !saved.error };
  } catch { return { ok: false }; }
}
