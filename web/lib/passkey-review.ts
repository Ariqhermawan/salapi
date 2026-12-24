import { Address, scValToNative, type Transaction, type xdr } from "@stellar/stellar-sdk/base";
import type { PasskeyCopyKey } from "./i18n/passkey-wallet.ts";
import { formatStroops } from "./format-stroops.ts";
import { tipRouterSplit } from "./organizer-tip.ts";
import { formatUsdcExact } from "./usdc-money.ts";

// What the passkey is about to approve, for wallet.salapi.app/sign (components/passkey-wallet/ApprovePayment.tsx): read
// from the transaction itself, never from a label the server sent. Not in lib/passkey-wallet.ts: proxy.ts loads that one.

/** Salapi's own contracts, pinned by the page that serves this one (app/passkey-wallet/sign/page.tsx). */
export type PasskeyContracts = { causeV2: string; causeV3: string; causeV4: string; causeV5: string; tipRouter: string; usdc: string; xlm: string;
  /** For a withdrawal, two classic payments: the issuer of the USDC it moves, and Salapi's wallet for its fee. */
  usdcIssuer: string; withdrawalFee: string };
export type ReviewWords = { key: PasskeyCopyKey; vars?: Record<string, string | number> };
/** In words, or `raw`: anything that is not exactly a payment Salapi makes from this wallet. */
export type ReviewText = { title: ReviewWords; rows: Array<{ label: PasskeyCopyKey; value: string | ReviewWords }> } | { raw: string[] };

/** A raw field as text; an object (a signer, an asset without a name) with what is in it. */
function show(value: unknown): string {
  const text = String(value);
  try { return text === "[object Object]" ? JSON.stringify(value) : text; } catch { return text; }
}
const read = (arg: xdr.ScVal): unknown => { try { return scValToNative(arg); } catch { return "…"; } };
const positive = (value: unknown): value is bigint => typeof value === "bigint" && value > 0n;
/** Long enough at both ends to compare with an address the reader knows. */
export const shortAddress = (value: string) => value.length > 16 ? `${value.slice(0, 6)}…${value.slice(-6)}` : value;

function words(contract: string, name: string, args: unknown[], wallet: string, known: PasskeyContracts): ReviewText | null {
  const usdc = (units: bigint) => `${formatUsdcExact(units)} USDC`, xlm = (units: bigint) => `${formatStroops(units)} XLM`;
  if (contract === known.usdc || contract === known.xlm || contract === known.tipRouter) {
    const [from, to, amount] = args, tip = contract === known.tipRouter;
    if (args.length !== 3 || name !== (tip ? "tip" : "transfer") || from !== wallet || typeof to !== "string" || !positive(amount)) return null;
    const rows = [{ label: "to" as const, value: shortAddress(to) }];
    return tip ? { title: { key: "doTip", vars: { amount: usdc(amount) } }, rows: [...rows, { label: "organizerGets", value: usdc(tipRouterSplit(amount).organizer) }] }
      : { title: { key: "doSend", vars: { amount: contract === known.xlm ? xlm(amount) : usdc(amount) } }, rows };
  }
  const v5 = contract === known.causeV5;
  if (!v5 && contract !== known.causeV2 && contract !== known.causeV3 && contract !== known.causeV4) return null;
  const [id, donor, value, tip] = args;
  if (typeof id !== "bigint" || donor !== wallet) return null;
  const cause = { label: "cause" as const, value: `#${id}` };
  if (name === "refund" && args.length === 2)
    return { title: { key: "doRefund" }, rows: [cause, { label: "refundAmount", value: { key: "refundWorked" } }] };
  if (name === "donate" && positive(value) && args.length === (v5 ? 4 : 3)) {
    if (!v5) return { title: { key: "doDonate", vars: { amount: contract === known.causeV2 ? xlm(value) : usdc(value) } }, rows: [cause] };
    if (typeof tip !== "bigint" || tip < 0n) return null;
    return { title: { key: "doDonate", vars: { amount: usdc(value) } }, rows: [cause, { label: "organizerTip", value: tip ? usdc(tip) : { key: "noTip" } }] };
  }
  if (!v5 && name === "rate" && args.length === 4 && typeof value === "number" && value >= 1 && value <= 5 && tip === null)
    return { title: { key: "doRate", vars: { stars: value } }, rows: [cause] };
  return null;
}

/** A USDC withdrawal (lib/server/stellar.ts prepareUsdcPaymentAs): the payment, Salapi's fee, and nothing beside them. */
function withdrawal({ operations, memo }: Transaction, known: PasskeyContracts): ReviewText | null {
  const [out, fee] = operations.map(operation => operation.type === "payment" && operation.source === undefined
    && operation.asset.code === "USDC" && operation.asset.issuer === known.usdcIssuer ? operation : null);
  if (operations.length !== 2 || !out || !fee || fee.destination !== known.withdrawalFee || out.destination === fee.destination
    || !["none", "text", "id"].includes(memo.type)) return null;
  // The SDK writes a classic amount with all seven decimals, and reads a text memo back as bytes.
  const units = (amount: string) => BigInt(amount.replace(".", "")), shown = (value: bigint) => `${formatUsdcExact(value)} USDC`;
  const text = memo.value instanceof Uint8Array ? new TextDecoder().decode(memo.value) : String(memo.value ?? "");
  return { title: { key: "doWithdraw", vars: { amount: shown(units(out.amount) + units(fee.amount)) } }, rows: [
    { label: "to", value: shortAddress(out.destination) }, ...(text ? [{ label: "memo" as const, value: text }] : []),
    { label: "withdrawalFee", value: shown(units(fee.amount)) }, { label: "arrives", value: shown(units(out.amount)) }] };
}

export function describeTransaction(transaction: Transaction, known: PasskeyContracts): ReviewText {
  const paidOut = withdrawal(transaction, known);
  if (paidOut) return paidOut;
  const raw: string[] = [];
  for (const operation of transaction.operations) {
    if (operation.type === "invokeHostFunction" && operation.func.type === "hostFunctionTypeInvokeContract") {
      const call = operation.func.invokeContract;
      const contract = Address.fromScAddress(call.contractAddress).toString(), name = call.functionName.toString();
      const args = call.args.map(read);
      const text = transaction.operations.length === 1 ? words(contract, name, args, transaction.source, known) : null;
      if (text) return text;
      raw.push(`${name} · ${contract}`);
      // Money is an i128 in every token and Salapi contract; an id or a time is a u64 and keeps its own digits.
      raw.push(...args.map((value, index) => positive(value) && call.args[index].type === "scvI128"
        ? `${formatStroops(value)} (i128, 7 decimals)` : show(value)));
    } else raw.push(operation.type, ...Object.entries(operation).filter(([field, value]) => field !== "type" && value !== undefined)
      .map(([field, value]) => `${field}: ${show(value)}`));
  }
  return { raw };
}
