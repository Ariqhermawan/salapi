import { isOpen, rampOrderOf, readLostWithdrawals, readOpenRampOrders } from "@/lib/server/rampOrders";
import { rampRead } from "@/lib/server/rampRead";

export const dynamic = "force-dynamic";
/** A withdrawal that lost its USDC is shown again this long: until then its owner may still have to write to Salapi. */
const SHOWN_AGAIN_MS = 14 * 24 * 60 * 60_000;

/** The signed-in person's open orders and their newest withdrawals that failed after the USDC left, from Salapi's own table:
 *  nobody else is asked. More than one: the newest may be settled by now while an older one is not. */
export function GET(request: Request) {
  return rampRead(request, async ownerId => {
    const [open, lost] = await Promise.all([readOpenRampOrders(ownerId), readLostWithdrawals(ownerId, SHOWN_AGAIN_MS, 5)]);
    return { open: open.map(rampOrderOf).filter(order => isOpen({ status: order.stage })), lost: lost.map(rampOrderOf) };
  });
}
