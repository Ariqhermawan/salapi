import "server-only";
import { createSupabaseAdmin } from "@/lib/supabase/admin";
import { HORIZON } from "@/lib/server/stellar";
import { loadAccountIdentity } from "@/lib/server/adminIdentity";
import { causeDeploymentByContract } from "@/lib/server/causeDeployments";
import { everyRow } from "@/lib/server/causeV5Withdrawals";
import { readWalletActivityPage } from "@/lib/server/walletActivity";
import { USDC_TESTNET_ISSUER } from "@/lib/wallet-activity";
import { accountMark, sentTransactionCount, type AdminAuthUser, type Lookup } from "@/lib/admin-users";
import type { AdminUserDetail, AdminDonation, AdminDonations } from "@/lib/admin-detail-view";

const NONE = { status: "none" } as const;
const RECENT_ACTIVITY = 15;
const RECENT_DONATIONS = 10;
const UNITS = /^\d{1,39}$/;
const newestFirst = (a: { createdAt: string }, b: { createdAt: string }) => b.createdAt.localeCompare(a.createdAt);
const HISTORY_DAYS = 30;

async function settle<T>(work: () => Promise<T>): Promise<Lookup<T>> {
  try { return { status: "ok", value: await work() }; }
  catch { return { status: "error" }; }
}

/** Everything the detail page shows for one account of loadAdminDirectory(); each part fails on its own. */
export async function loadAdminUserDetail(user: AdminAuthUser): Promise<AdminUserDetail> {
  const { wallet } = user, mark = accountMark(user);
  // A G-address (base32 only) or nothing, re-checked here because it is
  // interpolated into the PostgREST .or() filter below.
  const address = wallet && /^G[A-Z2-7]{55}$/.test(wallet.address) ? wallet.address : null;
  const noAddress = wallet === null ? NONE : { status: "error" } as const;
  if (!/^[0-9a-f-]{36}$/i.test(user.id)) throw new Error("Invalid user id.");
  const db = createSupabaseAdmin();
  const [account, activity, donations, campaigns, arisanRooms, history, identity, markedBy] = await Promise.all([
    address ? settle(() => readAccount(address)) : Promise.resolve(noAddress),
    address ? settle(async () => {
      // Without the outer fees: they cost one more read a transaction, and this page doesn't show them.
      const page = await readWalletActivityPage(address, null, { fees: false });
      if (!page.ok) throw new Error(page.error);
      return page.items.slice(0, RECENT_ACTIVITY);
    }) : Promise.resolve(noAddress),
    settle(async (): Promise<AdminDonations> => {
      // The campaigns from before the causes, and the causes as the daily digest reads them (v1; v2 to v5).
      const [old, ...causes] = await Promise.all([
        everyRow((from, to) => db.from("campaign_donors").select("campaign_id, amount_stroops, created_at, anonymous, transaction_hash")
          .or(address ? `owner_id.eq.${user.id},donor_wallet.eq.${address}` : `owner_id.eq.${user.id}`).order("id").range(from, to)),
        ...["cause_campaign_v1_operations", "cause_campaign_v2_operations"].map(table => everyRow((from, to) =>
          db.from(table).select("contract_id, campaign_id, amount_stroops, created_at, transaction_hash").eq("owner_id", user.id)
            .eq("action", "donate").eq("status", "confirmed").order("operation_id").range(from, to))),
      ]) as Record<string, unknown>[][];
      const donation = (item: Record<string, unknown>, asset: AdminDonation["asset"], campaignId: string): AdminDonation => ({
        campaignId, asset: UNITS.test(String(item.amount_stroops)) ? asset : null, amountStroops: String(item.amount_stroops),
        createdAt: String(item.created_at), anonymous: item.anonymous === true, hash: String(item.transaction_hash) });
      const rows = [...old.map(item => donation(item, "XLM", String(item.campaign_id))), ...causes.flat().map(item => {
        const deployment = causeDeploymentByContract(item.contract_id);
        return donation(item, deployment?.asset ?? null, `${deployment?.key ?? "?"}-${item.campaign_id}`);
      })].sort(newestFirst);
      const sum = (asset: "USDC" | "XLM") => rows.reduce((total, row) => row.asset === asset ? total + BigInt(row.amountStroops) : total, 0n).toString();
      return { count: rows.length, usdcUnits: sum("USDC"), totalStroops: sum("XLM"), unread: rows.filter(row => !row.asset).length,
        recent: rows.slice(0, RECENT_DONATIONS) };
    }),
    address ? settle(async () => {
      const [{ data, error }, ...causes] = await Promise.all([
        db.from("circles_testnet_campaigns").select("campaign_id, campaign_title, created_at, archived_at")
          .eq("creator_wallet", address).order("created_at", { ascending: false }),
        // The published causes (v1; v2 to v5), as lib/server/adminIdentity.ts tells who launched one.
        ...["cause_campaign_v1_drafts", "cause_campaign_v2_drafts"].map(table => everyRow((from, to) =>
          db.from(table).select("campaign_id, contract_id, metadata_json, published_at").eq("owner_id", user.id).eq("status", "published")
            .order("draft_id").range(from, to))),
      ]);
      if (error) throw new Error("Campaigns unavailable.");
      return [...(data ?? []).map(item => ({ campaignId: String(item.campaign_id), title: String(item.campaign_title), createdAt: String(item.created_at), archived: item.archived_at !== null })),
        ...(causes.flat() as Record<string, unknown>[]).map(item => {
          const campaignId = `${causeDeploymentByContract(item.contract_id)?.key ?? "?"}-${item.campaign_id}`;
          return { campaignId, title: publishedTitle(item.metadata_json) ?? `Kampanye #${campaignId}`, createdAt: String(item.published_at), archived: false };
        })].sort(newestFirst);
    }) : Promise.resolve(noAddress),
    address ? settle(async () => {
      const { data, error } = await db.from("arisan_member_notifications").select("room_name, room_kind, room_id")
        .eq("wallet", address).order("created_at", { ascending: false }).limit(200);
      if (error) throw new Error("Arisan rooms unavailable.");
      const rooms = new Map<string, string>();
      for (const item of data ?? []) rooms.set(`${item.room_kind}:${item.room_id}`, String(item.room_name));
      return [...rooms.values()];
    }) : Promise.resolve(noAddress),
    settle(async () => {
      const { data, error } = await db.from("admin_account_snapshots").select("captured_at, tx_sent")
        .eq("user_id", user.id).order("day", { ascending: false }).limit(HISTORY_DAYS + 1);
      if (error) throw new Error("Snapshot history unavailable.");
      return (data ?? []).map(item => ({ capturedAt: String(item.captured_at), txSent: Number(item.tx_sent) || 0 })).reverse();
    }),
    loadAccountIdentity(user.id),
    mark ? db.from("wallets").select("username").eq("user_id", mark.by).maybeSingle().then(({ data }) => typeof data?.username === "string" ? data.username : null, () => null) : null,
  ]);
  const part = <T>(pick: (value: AccountState) => T): Lookup<T> => account.status === "ok" ? { status: "ok", value: pick(account.value) } : account;
  return {
    row: { user, wallet: address ? { status: "ok", value: address } : noAddress,
      username: wallet?.username ? { status: "ok", value: wallet.username } : wallet ? NONE : noAddress,
      sentTx: account.status === "ok" && account.value.sentTx === null ? NONE : part(value => value.sentTx ?? 0) },
    balances: part(value => value.balances), activity, donations, campaigns, arisanRooms, history, identity, markedBy,
  };
}

/** The titles of the published causes by `contractId:campaignId`, for the money pages. The older causes are not in it: they
 *  never paid Salapi a fee, and one that is missing reads "Cause #N".
 *  ponytail: the metadata is read whole for its title, 0.3 MB for 84 causes on 25 Dec 2026. Store the title past about 1,000. */
export async function loadCauseTitles(): Promise<Map<string, string>> {
  const rows = await everyRow((from, to) => createSupabaseAdmin().from("cause_campaign_v2_drafts").select("contract_id, campaign_id, metadata_json")
    .eq("status", "published").order("draft_id").range(from, to).abortSignal(AbortSignal.timeout(4_000))) as Record<string, unknown>[];
  return new Map(rows.flatMap(row => { const title = publishedTitle(row.metadata_json); return title ? [[`${row.contract_id}:${row.campaign_id}`, title] as const] : []; }));
}

/** The title in the metadata a cause committed; null when it cannot be read. */
function publishedTitle(metadata: unknown): string | null {
  try { const { title } = JSON.parse(String(metadata)) as { title?: unknown }; return typeof title === "string" && title ? title : null; }
  catch { return null; }
}

/** `sentTx`: null when Testnet doesn't know the account. */
interface AccountState { balances: { asset: "XLM" | "USDC"; amount: string }[]; sentTx: number | null }
/** XLM and Testnet USDC balances and the sent-transaction count, from one Horizon answer; an account Testnet doesn't know has none. */
async function readAccount(address: string): Promise<AccountState> {
  const response = await fetch(new URL(`/accounts/${address}`, HORIZON), {
    method: "GET", cache: "no-store", redirect: "error", signal: AbortSignal.timeout(5_000), headers: { Accept: "application/json" },
  });
  if (response.status === 404) return { balances: [], sentTx: null };
  if (!response.ok) throw new Error("Horizon unavailable.");
  const account = await response.json() as { id?: unknown; sequence?: unknown; balances?: { asset_type?: unknown; asset_code?: unknown; asset_issuer?: unknown; balance?: unknown }[] };
  const sentTx = sentTransactionCount(account.sequence);
  if (account.id !== address || !Array.isArray(account.balances) || sentTx === null) throw new Error("Unexpected Horizon account.");
  return { sentTx, balances: account.balances.flatMap((balance): { asset: "XLM" | "USDC"; amount: string }[] => {
    if (typeof balance.balance !== "string" || !/^\d+(\.\d{1,7})?$/.test(balance.balance)) return [];
    if (balance.asset_type === "native") return [{ asset: "XLM" as const, amount: balance.balance }];
    if (balance.asset_code === "USDC" && balance.asset_issuer === USDC_TESTNET_ISSUER) return [{ asset: "USDC" as const, amount: balance.balance }];
    return [];
  }) };
}
