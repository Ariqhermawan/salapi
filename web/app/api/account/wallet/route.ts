import { readAccountWallet } from "@/lib/server/accountWallet";

export const dynamic = "force-dynamic";
// Private to the signed-in owner: never stored by a browser or the edge, and never keyed by anything but the cookie.
const headers = { "Cache-Control": "private, no-store", Vary: "Cookie" };

/** The signed-in owner's wallet address, which lib/ui/LiveBalance.tsx follows on the public ledger. No Horizon read and
 *  never a wallet created: `{ ok, ownerId, address }`, or `ok: false` with a code (guest, no_wallet, unavailable). */
export async function GET(request: Request) {
  if (new URL(request.url).search) return Response.json({ ok: false, code: "invalid_input" }, { status: 400, headers });
  return Response.json(await readAccountWallet(), { headers });
}
