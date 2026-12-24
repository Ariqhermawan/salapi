// Money of a Cause v5 withdrawal that was still in the cause's own wallet when Salapi stopped the cause: whose it is, to the
// unit (Ariq, 23 and 24 Dec 2026). It goes back to the donors whose money that withdrawal took, in proportion to their
// shares just before it; a later gift has no part. Pure: the reads and the writes are in lib/server/causeV5Returns.ts.
//
// The contract answers a donor's shares as they are now, and a withdrawal that empties the cause ends them all. So they are
// worked out again from every gift and withdrawal, in Stellar's own order, with the contract's own arithmetic
// (contracts/cause-campaign-v5: donate and withdraw). Nobody can take money back before a cause stops taking withdrawals, so
// no refund ever comes before one.

/** The contract's `DUST`: a withdrawal that leaves less ends every share. */
export const DUST = 100n;
/** The contract's `MAX_SHARES_PER_STROOP`: past it every share is halved until 1 to 2 are left per unit. */
export const MAX_SHARES_PER_UNIT = 1n << 40n;

export type CauseGift = { donor: string; amount: bigint; order: bigint };
export type CauseTakenOut = { gross: bigint; order: bigint };

/** Every donor's shares just before the last of `outs`, and what was in the cause then. `short`: how much more the earlier
 *  withdrawals took than these gifts had brought in by then, so at least that much came from others. */
export function sharesBeforeLast(gifts: CauseGift[], outs: CauseTakenOut[]): { shares: Map<string, bigint>; pool: bigint; short: bigint } {
  const inOrder = outs.toSorted((a, b) => a.order < b.order ? -1 : 1), last = inOrder.pop();
  if (!last) throw new Error("There is no withdrawal to give back.");
  const history = [...gifts, ...inOrder].filter(event => event.order < last.order).sort((a, b) => a.order < b.order ? -1 : 1);
  let shares = new Map<string, bigint>(), all = 0n, pool = 0n, short = 0n;
  for (const event of history) {
    if ("donor" in event) {
      const minted = all === 0n ? event.amount : event.amount * all / pool;
      shares.set(event.donor, (shares.get(event.donor) ?? 0n) + minted);
      all += minted; pool += event.amount;
      continue;
    }
    pool -= event.gross;
    if (pool < 0n) short -= pool;
    if (pool < DUST) { shares = new Map(); all = 0n; pool = 0n; continue; }
    if (all / pool <= MAX_SHARES_PER_UNIT) continue;
    const halvings = BigInt((all / pool).toString(2).length - 1);
    all >>= halvings;
    shares = new Map([...shares].map(([donor, held]) => [donor, held >> halvings]));
  }
  return { shares, pool, short };
}

/** Splits `units` by weight into whole units that add up to exactly `units`: each part is rounded down, and the units left
 *  over go one each to the parts that lost the most by it, the first by name on a tie. */
export function splitExactly(units: bigint, weights: ReadonlyMap<string, bigint>): Map<string, bigint> {
  const total = [...weights.values()].reduce((sum, weight) => sum + weight, 0n);
  if (total <= 0n || units < 0n) throw new Error("There is nobody to give this back to.");
  const parts = [...weights].map(([name, weight]) => ({ name, units: units * weight / total, lost: units * weight % total }));
  let left = parts.reduce((sum, part) => sum - part.units, units);
  for (const part of parts.toSorted((a, b) => a.lost === b.lost ? a.name < b.name ? -1 : 1 : a.lost > b.lost ? -1 : 1)) {
    if (left === 0n) break;
    part.units += 1n; left -= 1n;
  }
  return new Map(parts.map(part => [part.name, part.units]));
}

/** The name of the part no donor of the app can take: gifts the contract knows and Salapi has no record of. */
export const OUTSIDE = "";

/**
 * At most how much of the money the contract was given before the last of `outs` no saved gift explains. `donated`: all it
 * was ever given. `then`: the same, read right after that withdrawal landed, or null when nobody kept it. Money that came
 * later has no part, so the smaller answer counts: neither is ever less than what was really there.
 */
export function outsideBefore({ gifts, outs, donated, then }: { gifts: CauseGift[]; outs: CauseTakenOut[]; donated: bigint; then: bigint | null }): bigint {
  const given = (some: CauseGift[]) => some.reduce((sum, gift) => sum + gift.amount, 0n), all = donated - given(gifts);
  if (then === null) return all;
  const last = outs.reduce((order, out) => out.order > order ? out.order : order, 0n);
  const before = then - given(gifts.filter(gift => gift.order < last));
  return before < all ? before : all;
}

/**
 * Who gets what of `arrive`, the money the last of `outs` left in the cause wallet. The parts always add up to it.
 *
 * `outside`: money the contract was given that no saved gift explains, because someone called it without the app
 * (`outsideBefore`). Nobody knows when it came. So the earlier withdrawals are counted as paid by the saved gifts as far as
 * those went, and what is left of the outside money as if all of it was in this withdrawal. That can lower a donor's part
 * and never raise one, and the outside money's own part stays in the cause wallet.
 */
export function returnParts({ gifts, outs, outside, arrive }: { gifts: CauseGift[]; outs: CauseTakenOut[]; outside: bigint; arrive: bigint }): Map<string, bigint> {
  const { shares, pool, short } = sharesBeforeLast(gifts, outs), all = [...shares.values()].reduce((sum, held) => sum + held, 0n);
  const others = outside > short ? outside - short : 0n, taken = outs.reduce((last, out) => out.order > last.order ? out : last);
  // Dust counted as gone after an earlier withdrawal may have lived on in the contract, beside the outside money.
  const dust = outside > 0n ? DUST * BigInt(outs.length) : 0n;
  if (outside < 0n || arrive <= 0n || short > outside + dust || taken.gross > pool + others + dust) throw new Error("The saved gifts and the contract do not agree.");
  // One share is worth `pool / all`, so in shares the others' money is `others * all / pool`: both sides times `pool`.
  const weights = all === 0n ? new Map([[OUTSIDE, others]])
    : new Map([...[...shares].map(([donor, held]): [string, bigint] => [donor, held * pool]), [OUTSIDE, others * all]]);
  return new Map([...splitExactly(arrive, weights)].filter(([, units]) => units > 0n));
}
