import "server-only";

import { causeDeployment } from "@/lib/server/causeDeployments";
import { publicCauseOrganizer } from "@/lib/server/causeOrganizer";
import { record } from "@/lib/server/causeV5Request";
import { causeV5Phase } from "@/lib/server/causeV5Rollout";
import { everyRow } from "@/lib/server/causeV5Withdrawals";
import { createSupabaseAdmin } from "@/lib/supabase/admin";

/*
 * The tips given together with a donation to a Cause v5, for its organizer's public tip history. Such a tip is part of its
 * gift's one payment and stays in the contract until the organizer posts photos, so `organizer_tips`, which holds money
 * that reached the organizer's wallet, never has a row for it.
 */

const timeout = () => AbortSignal.timeout(4_000);
/** The profile's causes are read on Stellar: the other tips, and the Tip button, never wait longer for these. */
const WAIT_MS = 6_000;

export type CauseV5Tips = { /** As `organizer_tips` rows, each with its cause. */ rows: Record<string, unknown>[]; /** False when some could not be read. */ complete: boolean };

/**
 * One row per gift that carried a tip, dated by the gift. Only for the causes the profile itself lists, each checked on
 * Stellar as this wallet's: a hidden cause stays hidden here too, and so does a stopped one, whose tips go back to its
 * donors. A donor is named only as on the cause's page, when they chose it for that gift; no saved choice is Anonymous. The
 * organizer's own gifts are left out: nobody tips themselves, as in `organizer_tips`.
 * ponytail: every tip of those causes is read each time; page them in the database once a cause has thousands.
 */
async function readTips(organizerWallet: string): Promise<CauseV5Tips> {
  const contractId = causeV5Phase() === "default" ? causeDeployment("v5")?.contractId : null;
  if (!contractId) return { rows: [], complete: true };
  const { profile } = await publicCauseOrganizer(organizerWallet);
  if (!profile) return { rows: [], complete: false };
  // Another version that could not be read has its own tips in `organizer_tips`, so nothing is missing here. A profile that
  // is partial without a failed read is over its cap of causes, and an older v5 cause may be among those left out.
  const complete = !profile.unread?.includes("v5") && (!profile.partial || !!profile.degraded);
  const titles = new Map(profile.causes.flatMap(cause => cause.version === "v5" ? [[cause.id, cause.title] as const] : []));
  if (!titles.size) return { rows: [], complete };
  const db = createSupabaseAdmin(), ids = [...titles.keys()];
  const [gifts, shown] = await Promise.all([
    everyRow((from, to) => db.from("cause_campaign_v2_operations").select("operation_id,owner_id,wallet_address,campaign_id,transaction_hash,payload,confirmed_at")
      .eq("contract_id", contractId).in("campaign_id", ids).eq("action", "donate").eq("status", "confirmed").neq("payload->>tipUnits", "0").neq("wallet_address", organizerWallet)
      .order("operation_id").range(from, to).abortSignal(timeout())),
    everyRow((from, to) => db.from("cause_v2_donor_display").select("transaction_hash,owner_id").eq("contract_id", contractId).in("campaign_id", ids)
      .eq("show_username", true).order("transaction_hash").range(from, to).abortSignal(timeout())).catch(() => []),
  ]);
  const chosen = new Map(shown.flatMap(row => record(row) ? [[row.transaction_hash, row.owner_id] as const] : []));
  return { complete, rows: gifts.flatMap(gift => {
    const tip = record(gift) && record(gift.payload) ? gift.payload.tipUnits : null, id = record(gift) ? String(gift.campaign_id) : "", title = titles.get(id);
    if (!record(gift) || typeof tip !== "string" || !/^[1-9]\d{0,18}$/.test(tip) || title === undefined || typeof gift.confirmed_at !== "string") return [];
    return [{ id: gift.operation_id, tipper_owner_id: gift.owner_id, tipper_wallet: gift.wallet_address, asset: "USDC", amount_units: tip,
      // What reaches the organizer, and when, depends on their photos: never a figure they already received.
      organizer_units: null, show_username: typeof gift.owner_id === "string" && chosen.get(gift.transaction_hash) === gift.owner_id,
      transaction_hash: gift.transaction_hash, confirmed_at: gift.confirmed_at, cause: { routeId: `v5-${id}`, title } }];
  }) };
}

/** Never throws, and never holds the page up: `complete` is false when these tips, or some of them, are missing. */
export async function readCauseV5Tips(organizerWallet: string): Promise<CauseV5Tips> {
  const missing: CauseV5Tips = { rows: [], complete: false };
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<CauseV5Tips>(resolve => { timer = setTimeout(resolve, WAIT_MS, missing); });
  return Promise.race([readTips(organizerWallet).catch(() => missing), late]).finally(() => clearTimeout(timer));
}
