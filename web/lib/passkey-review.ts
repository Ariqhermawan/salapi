import { Address, scValToNative, type Transaction, type xdr } from "@stellar/stellar-sdk";
import { formatUsdcExact } from "./usdc-money.ts";

// What the passkey is about to approve, for wallet.salapi.app/sign (components/passkey-wallet/PasskeyWallet.tsx): read
// from the transaction itself, never from a label the server sent. Not in lib/passkey-wallet.ts: proxy.ts loads that one.

const read = (arg: xdr.ScVal): unknown => { try { return scValToNative(arg); } catch { return "…"; } };

/** A Cause v5 gift or refund in words. Anything that is not exactly that call, for this wallet, is null: it is shown raw. */
function causeV5Call(name: string, args: unknown[], wallet: string): string[] | null {
  const [cause, donor, amount, tip] = args;
  if (typeof cause !== "bigint" || donor !== wallet) return null;
  if (name === "refund" && args.length === 2) return [`Take back your refund from cause ${cause}`, "The cause contract works out the amount and pays it to this wallet"];
  if (name !== "donate" || args.length !== 4 || typeof amount !== "bigint" || typeof tip !== "bigint" || amount <= 0n || tip < 0n) return null;
  return [`Donate ${formatUsdcExact(amount)} USDC to cause ${cause}`, tip ? `Tip ${formatUsdcExact(tip)} USDC to its organizer` : "No tip"];
}

export function describeTransaction(transaction: Transaction, causeV5: string): string[] {
  const lines: string[] = [];
  for (const operation of transaction.operations) {
    if (operation.type === "invokeHostFunction" && operation.func.type === "hostFunctionTypeInvokeContract") {
      const call = operation.func.invokeContract;
      const contract = Address.fromScAddress(call.contractAddress).toString(), name = call.functionName.toString();
      const args = call.args.map(read);
      const known = contract === causeV5 ? causeV5Call(name, args, transaction.source) : null;
      if (known) { lines.push(...known, `Cause contract ${contract.slice(0, 4)}…${contract.slice(-4)}`); continue; }
      lines.push(`${name} on ${contract.slice(0, 8)}…`);
      lines.push(...args.map((value, index) => {
        // Money is an i128 in every token and Salapi contract; an id or a time is a u64 and keeps its own digits.
        if (typeof value === "bigint" && call.args[index].type === "scvI128") return `amount ${(Number(value) / 1e7).toLocaleString("en-US", { maximumFractionDigits: 7 })} (7-decimal units)`;
        const text = String(value);
        return text.length > 20 ? `${text.slice(0, 6)}…${text.slice(-4)}` : text;
      }));
    } else lines.push(operation.type);
  }
  return lines;
}
