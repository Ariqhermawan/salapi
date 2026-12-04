"use client";

import { useEffect, useState } from "react";
import { readAccountSavedCauses } from "@/app/cause-saved-actions";
import { causeV1ReadOwnedCauses } from "@/app/cause-v1-actions";
import { causeV2ReadOwnedCauses } from "@/app/cause-v2-actions";

export type AccountCounts = { causes: number | null; saved: number | null };

/** The counts beside You's "Your causes" and "Saved causes" (You57). A count shows only when it is
 *  exact: saved causes from the account's own list (the same list /saved shows), and causes only when both deployments' owner
 *  history fits one page. Anything partial or failed shows no number rather than a wrong one. */
export function useAccountCounts(ownerId: string | null): AccountCounts {
  const [counts, setCounts] = useState<AccountCounts & { owner: string | null }>({ owner: null, causes: null, saved: null });
  useEffect(() => {
    if (!ownerId) return;
    let active = true;
    void readAccountSavedCauses(ownerId).then(result => {
      if (active) setCounts(current => ({ ...(current.owner === ownerId ? current : { causes: null }), owner: ownerId, saved: result.ok ? result.causeIds.length : null }));
    }).catch(() => {});
    void Promise.all([causeV1ReadOwnedCauses("0"), causeV2ReadOwnedCauses("0"), causeV2ReadOwnedCauses("0", "v3")]).then(([v1, v2, v3]) => {
      const exact = v1.ok && v2.ok && v3.ok && !v1.nextBefore && !v2.nextBefore && !v3.nextBefore;
      if (active) setCounts(current => ({ ...(current.owner === ownerId ? current : { saved: null }), owner: ownerId,
        causes: exact ? v1.causes.length + v2.causes.length + v3.causes.length : null }));
    }).catch(() => {});
    return () => { active = false; };
  }, [ownerId]);
  return counts.owner === ownerId ? { causes: counts.causes, saved: counts.saved } : { causes: null, saved: null };
}
