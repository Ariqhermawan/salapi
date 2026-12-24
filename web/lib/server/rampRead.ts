import "server-only";

import { RampTableMissing, rampViewer } from "@/lib/server/rampOrders";

const headers = { "Cache-Control": "private, no-store", Vary: "Cookie", "X-Content-Type-Options": "nosniff" };
const refuse = (code: string, status: number) => Response.json({ ok: false, code }, { status, headers });

/** What both order reads share: only the signed-in person, only while the feature is open to them, never stored anywhere.
 *  `read` answers null for an order that is not theirs, the same as one that does not exist. */
export async function rampRead(request: Request, read: (ownerId: string) => Promise<object | null>): Promise<Response> {
  if (new URL(request.url).search) return refuse("invalid_input", 400);
  try {
    const viewer = await rampViewer();
    if (!viewer.ok) return viewer.problem === "signin" ? refuse("signin", 401) : viewer.problem === "off" ? refuse("off", 404) : refuse("unavailable", 503);
    const body = await read(viewer.ownerId);
    return body ? Response.json({ ok: true, ...body }, { headers }) : refuse("not_found", 404);
  } catch (error) { return error instanceof RampTableMissing ? refuse("off", 404) : refuse("unavailable", 503); }
}
