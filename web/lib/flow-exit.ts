/**
 * Leaving a finished flow without leaving its steps behind the back button (prototype `navigate(…, { replace: true })`
 * at every hand-off, `comeBack` and `useBack` in src/lib/comeBack.ts and src/lib/back.ts).
 *
 * A flow is a run of history entries (Amount, Review, Success; a sign-in or Top up detour inside it). When it ends,
 * every one of those entries collapses into the destination:
 * - the destination is the screen just before the flow (the cause the person tapped Donate on): pop back to it;
 * - something else is before the flow (Home, the catalog): pop back to the flow's first entry and replace it with the
 *   destination, so Back from the destination returns to Home;
 * - nothing known is before the flow (a cold link): pop back to the flow's first known entry and replace it.
 * Pure, so the rule is tested without a browser; `useExitFlow` runs the plan against the Next router.
 */

import { causeV2LinkId } from "./cause-deployment.ts";

export type FlowExit = {
  /** Where the flow ends: an app path, with a query when it matters. */
  dest: string;
  /** True for a pathname that belongs to the flow (its steps and the detours it passes through). */
  inFlow: (pathname: string) => boolean;
  /** True when the destination's query only picks a view its screen reads in the browser (the vault's tabs): landing
   *  on that screen then switches the query in place, with no server round trip in between. */
  viewQuery?: boolean;
};

export type FlowExitPlan = {
  /** History entries to go back. 0: replace the current entry. */
  back: number;
  /** "arrive": the entry popped to is the destination's own screen; "replace": put the destination there. */
  then: "arrive" | "replace";
};

const pathOf = (href: string) => {
  try { return new URL(href, "https://salapi.invalid").pathname; } catch { return href.split(/[?#]/)[0]; }
};

const under = (pathname: string, prefixes: readonly string[]) =>
  prefixes.some(prefix => pathname === prefix || pathname.startsWith(`${prefix}/`));

/** The sign-in detour a gated step passes through (source SIGN_IN), and the Top up detour (source DETOUR). */
export const SIGN_IN_DETOUR = ["/signin", "/wallet/setup", "/wallet-setup", "/heard", "/you/heard", "/username", "/you/terms", "/you/privacy"] as const;
export const TOP_UP_DETOUR = ["/topup", "/receive"] as const;

/** `ancestors`: pathnames of the in-app entries behind the current one, nearest first. */
export function planFlowExit(ancestors: readonly string[], exit: FlowExit): FlowExitPlan {
  const destination = pathOf(exit.dest);
  const outside = ancestors.findIndex(pathname => !exit.inFlow(pathname));
  if (outside === -1) return { back: ancestors.length, then: "replace" };
  if (ancestors[outside] === destination) return { back: outside + 1, then: "arrive" };
  return { back: outside, then: "replace" };
}

export const FLOW_EXITS = {
  /** Cause v5 donate: its one screen and Thank you (and the sign-in or Top up detour) end on the cause (`v5-4`). */
  donateV5(routeId: string): FlowExit {
    return { dest: `/cause/${routeId}`, inFlow: pathname => under(pathname, [`/donate/${routeId}`, ...SIGN_IN_DETOUR, ...TOP_UP_DETOUR]) };
  },
  /** Cause v2/v3 donate: Amount → Review → Success (and the sign-in or Top up detour) end on the cause. `causeId` is
   *  its route id (`v2-4`, `v3-4`); a bare id is Cause v2. */
  donate(causeId: string): FlowExit {
    const routeId = causeV2LinkId(causeId);
    const steps = `/donate/${routeId}`;
    return { dest: `/cause/${routeId}`, inFlow: pathname => under(pathname, [steps, ...SIGN_IN_DETOUR, ...TOP_UP_DETOUR]) };
  },
  /** Review → Amount: back to the amount step the review was opened from. */
  donateAmount(causeId: string, amountPath: string): FlowExit {
    const routeId = causeV2LinkId(causeId);
    return { dest: amountPath, inFlow: pathname => pathname.startsWith(`/donate/${routeId}/`) };
  },
  /** Disaster Vault contribute (and its receipt) end on the vault, or on the screen that opened Contribute. */
  vault(dest: string): FlowExit {
    return { dest, viewQuery: true, inFlow: pathname => under(pathname, ["/vault/contribute", "/vault/success", ...SIGN_IN_DETOUR, ...TOP_UP_DETOUR]) };
  },
  /** Identity check (KYC tiers, Verify) returns to the screen that asked for it. */
  verify(dest: string): FlowExit {
    return { dest, inFlow: pathname => under(pathname, ["/you/kyc-tier", "/you/verify", ...SIGN_IN_DETOUR]) };
  },
  /** One form step (Manage: goal, update, proof, claim) saved: back to the screen that opened it. */
  step(dest: string, current: string): FlowExit {
    const here = pathOf(current);
    return { dest, inFlow: pathname => pathname === here };
  },
} as const;
