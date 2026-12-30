/**
 * Cause route ids (DESIGN.md §1.2 "Ids and routes"), client-safe and free of imports so pages, screens, server actions
 * and node tests all read them the same way.
 *
 * - `v1-N`: Cause v1 (XLM). `v2-N`: Cause v2 (XLM), forever (saved causes, reports, proof URIs, posters, notices).
 * - `v3-N`: the USDC Cause v2 deployment. "v3" is a route and API generation only: the contract still reports
 *   `version() = 2`, and users never see "v3" except in URLs.
 * - `v4-N`: Cause v3 · USDC (K14): the Cause v2 ABI with the organizer fee claimed apart, `version() = 3`.
 * - `v5-N`: Cause v5 · USDC (withdraw anytime), its own ABI and its own readers and actions. No Cause v2 helper below
 *   ever answers for it: `causeV5RouteId` does.
 * - [C18] A bare number is returned as `{ bare }`: each caller keeps its own legacy meaning. In `/cause/<n>` it is a D4
 *   campaign redirect, in saved-cause and report ids it is Cause v1, and in the Cause v2 server actions it is v2 for one
 *   grace release ([C2], `causeActionRouteId`). It never resolves to "current".
 */

export type CauseRouteKey = "v1" | "v2" | "v3" | "v4" | "v5";
/** The route generations the Cause v2 WASM serves (the Cause v2 actions, tables and API handlers). */
export type CauseV2RouteKey = "v2" | "v3" | "v4";
export type ParsedCauseRouteId = { key: CauseRouteKey; id: bigint } | { bare: bigint };
/** A prefixed Cause v2-WASM route id, split: `{ key: "v3", id: "12", routeId: "v3-12" }`. */
export type CauseV2RouteId = { key: CauseV2RouteKey; id: string; routeId: string };

const MAX_U64 = (1n << 64n) - 1n;
const ROUTE_ID = /^(?:(v[12345])-)?([1-9]\d{0,19})$/;

/** `"v3-12"` → `{ key: "v3", id: 12n }`; `"12"` → `{ bare: 12n }`; anything else (zero, padding, > u64) → null. */
export function parseCauseRouteId(value: unknown): ParsedCauseRouteId | null {
  if (typeof value !== "string") return null;
  const match = ROUTE_ID.exec(value);
  if (!match) return null;
  const id = BigInt(match[2]);
  if (id > MAX_U64) return null;
  return match[1] ? { key: match[1] as CauseRouteKey, id } : { bare: id };
}

/** The route id of a cause: `causeRouteId("v3", "12")` → `"v3-12"`. */
export function causeRouteId(key: CauseRouteKey, id: string | bigint): string {
  return `${key}-${id}`;
}

/** A prefixed `v2-N` / `v3-N` / `v4-N` id, or null (bare, Cause v1, Cause v5, malformed). */
export function causeV2RouteId(value: unknown): CauseV2RouteId | null {
  const parsed = parseCauseRouteId(value);
  if (!parsed || "bare" in parsed || parsed.key === "v1" || parsed.key === "v5") return null;
  return { key: parsed.key, id: parsed.id.toString(), routeId: causeRouteId(parsed.key, parsed.id) };
}

/** A `v5-N` id, or null. */
export function causeV5RouteId(value: unknown): { id: bigint; routeId: string } | null {
  const parsed = parseCauseRouteId(value);
  return parsed && !("bare" in parsed) && parsed.key === "v5" ? { id: parsed.id, routeId: causeRouteId("v5", parsed.id) } : null;
}

/** Whether a route generation holds USDC (v3, v4 and v5; every other one holds Testnet XLM). */
export function isUsdcCauseRouteKey(key: unknown): key is "v3" | "v4" | "v5" {
  return key === "v3" || key === "v4" || key === "v5";
}

/**
 * Whether a cause still has room for gifts, its state and deadline apart. A Cause v5 takes gifts until its deadline, past
 * its goal too: the goal is only what its page shows (contracts/cause-campaign-v5 `donate`). Every earlier one is full at it.
 */
export function causeHasRoom(routeId: string, netTotal: string, goal: string): boolean {
  return causeV5RouteId(routeId) !== null || BigInt(netTotal) < BigInt(goal);
}

/**
 * What "raised" is on every cause (owner, 26 Dec 2026): all donations in full, before Salapi's 2% and the organizer's fee,
 * exactly as the contract counts them (`total`). Every raised figure, percent, "to go" and closest-to-goal order starts
 * here. `netTotal`, what is left after the fees, is only the earlier contracts' closing rule (`causeHasRoom`) and the
 * lines that say "after the fee"; it is never shown as raised. With no readable total it throws: no other figure stands in.
 */
export function causeRaisedUnits(cause: { total: string }): string {
  if (typeof cause.total !== "string" || !/^\d{1,39}$/.test(cause.total)) throw new Error("The donations of this cause could not be read.");
  return cause.total;
}

/**
 * K14: organizer fees of released stages that are not claimed yet. The split-claims contract drops them from
 * `escrow` at release but keeps them until claim_fee, so every screen adds them back to what is held.
 */
export function causeHeldFeeStroops({ stages, feeClaims }: { stages: readonly { released: boolean; organizerFee: string }[]; feeClaims?: readonly (string | null)[] }): bigint {
  return stages.reduce((sum, stage, index) => stage.released && feeClaims?.[index] === null ? sum + BigInt(stage.organizerFee) : sum, 0n);
}

/**
 * Whether donors gave the whole goal while the contract still takes gifts, so a full bar says so in words. A Cause v5 stays
 * open past its goal; v3 and v4 close only once the goal is reached after the fees, a little later than donors reach it.
 * State, deadline and pause are the caller's. Never for v1 and v2: the app sends them no new gift.
 */
export function causeGoalMetStillOpen(cause: { id: string; total: string; netTotal: string; goal: string }): boolean {
  const route = parseCauseRouteId(cause.id);
  return route !== null && "key" in route && isUsdcCauseRouteKey(route.key) && BigInt(cause.goal) > 0n
    && BigInt(causeRaisedUnits(cause)) >= BigInt(cause.goal) && causeHasRoom(cause.id, cause.netTotal, cause.goal);
}

/** Whether a read failed because the contract has no cause with this number (its `Missing`, #1 in every Cause contract). After any
 *  other failure the cause is only unread, and is never said not to exist. */
export function isMissingCause(error: unknown): boolean {
  return error instanceof Error && /Error\(Contract, #1\)/.test(error.message);
}

/** The public API namespace a route generation is served from: `cause-campaign-v2` stays bound to the XLM contract. */
export function causeApiNamespace(key: CauseRouteKey): `cause-campaign-${CauseRouteKey}` {
  return `cause-campaign-${key}`;
}

/**
 * [C2] For one release a Cause v2 server action still accepts a bare campaign id, as Cause v2 (its meaning before the
 * full route id), so tabs opened before the deploy keep working. The release after this one sets it to false, and a
 * bare id is then refused. It never resolves to "current".
 */
export const CAUSE_ACTION_BARE_ID_GRACE = true;

/** The deployment and campaign a Cause v2 server action names: a full `v2-N` / `v3-N` id, or (grace only) a bare v2 id. */
export function causeActionRouteId(value: unknown, bareGrace: boolean = CAUSE_ACTION_BARE_ID_GRACE): CauseV2RouteId | null {
  const parsed = parseCauseRouteId(value);
  if (!parsed) return null;
  if ("bare" in parsed) return bareGrace ? { key: "v2", id: parsed.bare.toString(), routeId: causeRouteId("v2", parsed.bare) } : null;
  return parsed.key === "v1" || parsed.key === "v5" ? null : { key: parsed.key, id: parsed.id.toString(), routeId: causeRouteId(parsed.key, parsed.id) };
}

/**
 * The id a cause's browser storage keys carry (the just-donated note, the manage/edit/updates flash notes). Cause v2 keeps
 * the bare id its keys had before v3 existed, so a note saved by an open tab is still found after the deploy; v3 keys
 * carry the full route id, so a note kept for v2-5 is never read on v3-5.
 */
export function causeStorageId(routeId: string): string {
  const route = causeV2RouteId(routeId);
  if (!route) throw new Error("Invalid cause route id.");
  return route.key === "v2" ? route.id : route.routeId;
}

/**
 * The route id a cause link builder writes: a `v2-…` to `v5-…` id as given, and any other id behind `v2-` (a bare
 * id meant Cause v2 to every builder before v3 existed). The id part is URL-encoded as before, so a malformed id still
 * lands on "This cause doesn't exist" rather than on another cause.
 */
export function causeV2LinkId(value: string): string {
  if (/^v[2-5]-/.test(value)) return `${value.slice(0, 3)}${encodeURIComponent(value.slice(3))}`;
  return `v2-${encodeURIComponent(value)}`;
}
