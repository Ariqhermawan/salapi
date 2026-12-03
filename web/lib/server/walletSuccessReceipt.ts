import "server-only";
import { currentWalletActivity } from "./walletActivity";
import { USDC_WITHDRAWAL_FEE_WALLET } from "../usdc";
import { parseWalletActivityDetailId, type WalletActivityIdentity, type WalletActivityItem } from "../wallet-activity";

export type WalletSuccessKind = "send" | "withdraw" | "topup";
export type WalletSuccessReceipt =
  | { status: "ok"; receipt: WalletActivityItem; address: string | null; identities: WalletActivityIdentity[] }
  | { status: "unauthenticated" | "missing" | "unavailable" };

const HORIZON = "https://horizon-testnet.stellar.org";
const MAX_OPERATIONS = 5;

/** The movement a success route names, read for the signed-in wallet only. Its direction must fit the flow:
 *  a send or a withdrawal left this wallet, a top up arrived in it. Another wallet's movement is "missing". */
function fits(kind: WalletSuccessKind, item: WalletActivityItem) {
  if (item.context && item.context.type !== "wallet-withdrawal") return false;
  if (kind === "topup") return item.direction === "received";
  if (item.direction !== "sent") return false;
  // A USDC withdrawal also pays Salapi's fee wallet; the receipt is the payment to the person's destination.
  return kind === "send" ? item.context === undefined : item.counterparty !== USDC_WITHDRAWAL_FEE_WALLET;
}

/** A bare transaction hash names its payment operations through public Horizon; each is then read as the owner's. */
async function paymentOperations(hash: string): Promise<string[] | null> {
  try {
    const url = new URL(`/transactions/${hash}/operations`, HORIZON);
    url.searchParams.set("limit", String(MAX_OPERATIONS));
    const response = await fetch(url, { method: "GET", cache: "no-store", redirect: "error", signal: AbortSignal.timeout(8_000), headers: { Accept: "application/json" } });
    if (response.status === 404) return [];
    if (!response.ok) return null;
    const body = await response.json() as { _embedded?: { records?: unknown } };
    const records = Array.isArray(body?._embedded?.records) ? body._embedded.records as Record<string, unknown>[] : [];
    return records.filter(record => record?.type === "payment" && typeof record.id === "string" && record.transaction_hash === hash)
      .map(record => record.id as string).slice(0, MAX_OPERATIONS);
  } catch { return null; }
}

export async function readWalletSuccessReceipt(id: string, kind: WalletSuccessKind): Promise<WalletSuccessReceipt> {
  const direct = parseWalletActivityDetailId(id);
  const hash = /^[a-f0-9]{64}$/i.test(id) ? id.toLowerCase() : null;
  if (!direct && !hash) return { status: "missing" };
  const operations = direct ? [direct.operationId] : await paymentOperations(hash!);
  if (operations === null) return { status: "unavailable" };
  let unavailable = false;
  for (const operationId of operations) {
    const detail = direct ?? parseWalletActivityDetailId(`${hash}.${operationId}.payment`);
    if (!detail) continue;
    const result = await currentWalletActivity(null, detail);
    if (!result.ok && result.code === "unauthenticated") return { status: "unauthenticated" };
    if (!result.ok) { unavailable = true; continue; }
    const receipt = result.items.find(item => fits(kind, item));
    if (receipt) return { status: "ok", receipt, address: result.address, identities: result.identities ?? [] };
  }
  return { status: unavailable ? "unavailable" : "missing" };
}
