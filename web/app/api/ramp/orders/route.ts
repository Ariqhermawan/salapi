import { isOpen, rampOrderOf, readLostWithdrawals, readOpenRampOrders } from "@/lib/server/rampOrders";
import { rampRead } from "@/lib/server/rampRead";

export const dynamic = "force-dynamic";
/** A withdrawal that lost its USDC is shown again this long: until then its owner may still have to write to Salapi. */
const SHOWN_AGAIN_MS = 14 * 24 * 60 * 60_000;

/** The signed-in person's open orders and the last withdrawal that failed after its USDC left, from Salapi's own table:
 *  nobody else is asked. */
export function GET(request: Request) {
  return rampRead(request, async ownerId => {
    const [open, [lost]] = await Promise.all([readOpenRampOrders(ownerId), readLostWithdrawals(ownerId, SHOWN_AGAIN_MS, 1)]);
    return { open: open.map(rampOrderOf).filter(order => isOpen({ status: order.stage })), lost: lost ? rampOrderOf(lost) : null };
  });
}
