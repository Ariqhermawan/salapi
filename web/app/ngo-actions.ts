"use server";

import { StrKey } from "@stellar/stellar-sdk";
import { disasterV4Proposals } from "@/app/disaster-v4-actions";
import { LEGACY_VAULT_KEY } from "@/lib/vault-key";

/*
 * Every payout the XLM Disaster Vault (`legacy-v4`) sent to one partner wallet, read from the vault contract's own
 * proposal storage (`proposals`), which keeps executed releases for good. The event feed only covers the RPC's
 * retention window, so an older payout would otherwise never appear on the NGO page. PR-10 reads both vaults and tags
 * each payout with its asset.
 */
const PAGES = 10;
const PAGE_SIZE = 20;

export type NgoVaultPayout = {
  proposalId: string; releaseId: string; amount: string;
  first: string; firstAmount: string; second: string; secondAmount: string;
};

export async function ngoVaultPayouts(addressValue: unknown) {
  if (typeof addressValue !== "string" || !StrKey.isValidEd25519PublicKey(addressValue))
    return { ok: false as const, error: "Invalid wallet.", payouts: [] as NgoVaultPayout[], complete: false };
  const payouts: NgoVaultPayout[] = [];
  let before = "0";
  for (let page = 0; page < PAGES; page += 1) {
    const result = await disasterV4Proposals(before, LEGACY_VAULT_KEY);
    if (!result.ok) return { ok: false as const, error: result.error, payouts, complete: false };
    for (const proposal of result.proposals) {
      if (proposal.kind !== "Release" || !proposal.executed || !proposal.releaseId || !proposal.first || !proposal.second
        || !proposal.firstAmount || !proposal.secondAmount) continue;
      if (proposal.first !== addressValue && proposal.second !== addressValue) continue;
      payouts.push({ proposalId: proposal.id, releaseId: proposal.releaseId,
        amount: proposal.first === addressValue ? proposal.firstAmount : proposal.secondAmount,
        first: proposal.first, firstAmount: proposal.firstAmount, second: proposal.second, secondAmount: proposal.secondAmount });
    }
    const last = result.proposals.at(-1)?.id;
    if (result.proposals.length < PAGE_SIZE || !last || last === "1") return { ok: true as const, payouts, complete: true };
    before = last;
  }
  return { ok: true as const, payouts, complete: false };
}
