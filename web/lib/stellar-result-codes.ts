import type { xdr } from "@stellar/stellar-sdk";

/**
 * The result-code names in a decoded Stellar TransactionResult, outer first: "txInsufficientBalance", or for a
 * failed transaction "txFailed" and each operation's own code ("opUnderfunded", "invokeHostFunctionTrapped",
 * "invokeHostFunctionInsufficientRefundableFee"). A fee-bump's inner result is read too. Names only; never XDR.
 */
export function transactionResultCodes(result: xdr.TransactionResult | null | undefined): string[] {
  if (!result) return [];
  try {
    const outer = result.result;
    const codes: string[] = [outer.type];
    const inner = outer.type === "txFeeBumpInnerSuccess" || outer.type === "txFeeBumpInnerFailed"
      ? outer.innerResultPair.result.result : null;
    if (inner) codes.push(inner.type);
    const holder = inner ?? outer;
    if (holder.type === "txFailed" || holder.type === "txSuccess") {
      for (const operation of holder.results) {
        // opInner wraps the operation's own result union, whose arm name is the specific code.
        codes.push(operation.type === "opInner" ? operation.tr.value.type : operation.type);
      }
    }
    return codes;
  } catch { return []; }
}
