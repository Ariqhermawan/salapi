import { rampOrderOf, readRampOrder, readReturn, settleRampOrder } from "@/lib/server/rampOrders";
import { rampRead } from "@/lib/server/rampRead";
import { cachedRead } from "@/lib/server/shortReadCache";

export const dynamic = "force-dynamic";
// Signing in to the partner and three looks at it and Stellar, each with its own time-out.
export const maxDuration = 60;
/** The partner and Stellar are asked about one order at most this often, however many tabs watch it. */
const ASK_EVERY_MS = 1_000;

/** One order of the signed-in person, moved on by what the partner and Stellar say now. It never sends anything. */
export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return rampRead(request, ownerId => cachedRead(`ramp:${ownerId}:${id}`, ASK_EVERY_MS, async () => {
    const row = await readRampOrder(id, ownerId);
    if (!row) return null;
    const now = await settleRampOrder(row).catch(() => row), order = rampOrderOf(now), returned = await readReturn(now);
    // The table never changes a failed order, so one the partner paid out later is done only here.
    return { order: returned === "paid" ? { ...order, stage: "done", returned: undefined } : { ...order, returned } };
  }));
}
