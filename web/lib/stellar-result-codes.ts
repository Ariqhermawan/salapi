import type { xdr } from "@stellar/stellar-sdk";

/**
 * The result-code names in a decoded Stellar TransactionResult, outer first: "txInsufficientBalance", or for a
 * failed transaction "txFailed" and each operation's own code ("opUnderfunded", "invokeHostFunctionTrapped",
 * "invokeHostFunctionInsufficientRefundableFee"). A fee-bump's inner result is read too. Names only; never XDR.
 */
export function transactionResultCodes(result: xdr.TransactionResult | null | undefined): string[] {
  if (!result) return [];
  try {
    const outer = result.result();
    const codes: string[] = [outer.switch().name];
    const inner = outer.switch().name === "txFeeBumpInnerSuccess" || outer.switch().name === "txFeeBumpInnerFailed"
      ? outer.innerResultPair().result().result() : null;
    if (inner) codes.push(inner.switch().name);
    const holder = inner ?? outer;
    const name = holder.switch().name;
    if (name === "txFailed" || name === "txSuccess") {
      for (const operation of holder.results()) {
        const code = operation.switch().name;
        // opInner wraps the operation's own result union, whose arm name is the specific code.
        codes.push(code === "opInner" ? (operation.tr().value() as { switch(): { name: string } }).switch().name : code);
      }
    }
    return codes;
  } catch { return []; }
}
