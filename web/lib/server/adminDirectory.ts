import "server-only";
import { StrKey } from "@stellar/stellar-sdk";
import { createSupabaseAdmin } from "@/lib/supabase/admin";
import { readSnapshotState } from "@/lib/server/adminSnapshot";
import { everyRow } from "@/lib/server/causeV5Withdrawals";
import { CONTRACTS, HORIZON, readContract, sc } from "@/lib/server/stellar";
import { USERNAME_PATTERN } from "@/lib/username-onboarding";
import { sentTransactionCount, storedRows, type AccountWallet, type AdminAccountRow, type AdminAuthUser, type Lookup, type SnapshotState } from "@/lib/admin-users";

const PER_PAGE = 1000;
// ponytail: every request lists all auth users and filters in memory. Fine for
// thousands of accounts; past MAX_PAGES move counting/search into a SQL RPC.
const MAX_PAGES = 20;
const LOOKUP_WORKERS = 6;
// One slow read never holds up the snapshot's other accounts for long.
const LOOKUP_TIMEOUT_MS = 5_000;
const NONE = { status: "none" } as const;
const ERROR = { status: "error" } as const;

/** `walletCount`: the saved wallets of every account, test accounts included; null = unread or not asked for. */
export interface AdminDirectory { users: AdminAuthUser[]; walletCount: number | null }

/** All auth accounts (service role), each with its saved wallet unless the caller has no use for wallets. Throws instead
 *  of returning a partial list; wallets that cannot be read are only left out of the accounts. */
export async function loadAdminDirectory({ wallets = true } = {}): Promise<AdminDirectory> {
  const [users, saved] = await Promise.all([listAuthUsers(), wallets ? readWallets().catch(() => null) : null]);
  return { users: saved ? users.map(user => ({ ...user, wallet: saved.get(user.id) ?? null })) : users, walletCount: saved?.size ?? null };
}

/** Every saved wallet by its account's id. Public columns only: secret_cipher never leaves the database here. */
async function readWallets(): Promise<Map<string, AccountWallet>> {
  const db = createSupabaseAdmin();
  const rows = await everyRow((from, to) => db.from("wallets").select("user_id, public_key, username").order("user_id").range(from, to)) as Record<string, unknown>[];
  return new Map(rows.map(row => [String(row.user_id), { address: String(row.public_key), username: typeof row.username === "string" && row.username ? row.username : null }]));
}

async function listAuthUsers(): Promise<AdminAuthUser[]> {
  const supabase = createSupabaseAdmin();
  // Keyed by ID: a signup between page reads shifts offsets and can repeat a user.
  const users = new Map<string, AdminAuthUser>();
  for (let page = 1; ; page++) {
    const { data, error } = await supabase.auth.admin.listUsers({ page, perPage: PER_PAGE });
    if (error) throw new Error("Auth accounts are unavailable.");
    // Keep only the fields the panel shows or segments on, not whole metadata.
    for (const { id, email, created_at, last_sign_in_at, app_metadata, user_metadata } of data.users) users.set(id, {
      id, email, created_at, last_sign_in_at,
      app_metadata: { provider: app_metadata?.provider, synthetic: app_metadata?.synthetic, salapi_segment: app_metadata?.salapi_segment },
      user_metadata: { is_load_test_user: user_metadata?.is_load_test_user },
    });
    if (data.users.length < PER_PAGE) return [...users.values()];
    if (page === MAX_PAGES) throw new Error("Too many accounts for the in-memory admin directory.");
  }
}

/** The rows of Pengguna and its Excel export, from what is stored: nothing is asked of Horizon or the registry. `snapshot`
 *  is the one the page already read; left out, it is read here. */
export async function loadAccountRows(users: readonly AdminAuthUser[], snapshot?: SnapshotState | null): Promise<AdminAccountRow[]> {
  return users.length ? storedRows(users, snapshot ?? await readSnapshotState().catch(() => undefined)) : [];
}

/** Wallet, on-chain username and sent-transaction count read from the chain, two reads an account: for the daily snapshot
 *  only. Takes the accounts of loadAdminDirectory(). */
export async function readAccountRows(users: readonly AdminAuthUser[]): Promise<AdminAccountRow[]> {
  const rows: AdminAccountRow[] = new Array(users.length);
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(LOOKUP_WORKERS, users.length) }, async () => {
    while (next < users.length) {
      const index = next++;
      rows[index] = await accountRow(users[index]);
    }
  }));
  return rows;
}

async function accountRow(user: AdminAuthUser): Promise<AdminAccountRow> {
  if (user.wallet === null) return { user, wallet: NONE, username: NONE, sentTx: NONE };
  const address = user.wallet?.address;
  if (!address || !StrKey.isValidEd25519PublicKey(address)) return { user, wallet: ERROR, username: ERROR, sentTx: ERROR };
  const [username, sentTx] = await Promise.all([readUsername(address), readSentTransactions(address)]);
  return { user, wallet: { status: "ok", value: address }, username, sentTx };
}

async function readUsername(address: string): Promise<Lookup<string>> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const handle = await Promise.race([
      readContract(CONTRACTS.usernameRegistry, "username_of", [sc.addr(address)]),
      new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new Error("timeout")), LOOKUP_TIMEOUT_MS); }),
    ]);
    return typeof handle === "string" && USERNAME_PATTERN.test(handle) ? { status: "ok", value: handle } : ERROR;
  } catch (error) {
    // Only the registry's NotFound proves the account has no username.
    return error instanceof Error && /Error\(Contract, #3\)/.test(error.message) ? NONE : ERROR;
  } finally { clearTimeout(timer); }
}

async function readSentTransactions(address: string): Promise<Lookup<number>> {
  try {
    const response = await fetch(new URL(`/accounts/${address}`, HORIZON), {
      method: "GET", cache: "no-store", redirect: "error", signal: AbortSignal.timeout(LOOKUP_TIMEOUT_MS), headers: { Accept: "application/json" },
    });
    // 404: the account is not on Testnet (never funded, or wiped by a reset).
    if (response.status === 404) return NONE;
    if (!response.ok) return ERROR;
    const account = await response.json() as { id?: unknown; sequence?: unknown };
    const count = account?.id === address ? sentTransactionCount(account.sequence) : null;
    return count === null ? ERROR : { status: "ok", value: count };
  } catch { return ERROR; }
}
