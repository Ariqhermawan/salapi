import { isOpen, rampOrderOf, readOpenRampOrders, readRampOrders } from "@/lib/server/rampOrders";
import { rampRead } from "@/lib/server/rampRead";

export const dynamic = "force-dynamic";
const RECENT = 10;

/** The signed-in person's open orders and their last finished ones, from Salapi's own table: nobody else is asked. */
export function GET(request: Request) {
  return rampRead(request, async ownerId => {
    const [open, rows] = await Promise.all([readOpenRampOrders(ownerId), readRampOrders(ownerId, RECENT + 5)]);
    return { open: open.map(rampOrderOf).filter(order => isOpen({ status: order.stage })), recent: rows.filter(row => !isOpen(row)).slice(0, RECENT).map(rampOrderOf) };
  });
}
